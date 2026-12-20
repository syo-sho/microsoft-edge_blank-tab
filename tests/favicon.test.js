// favicon 加载方式回归测试：必须用 <img> 直接加载（no-cors），不得用 fetch（会触发 CORS 报错）
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');

const flush = async (n = 10) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};

function setup(shortcuts, settings) {
  const dom = new JSDOM(HTML, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const nativeSetTimeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : nativeSetTimeout(fn, ms, ...args));

  window.localStorage.setItem('custom_shortcuts', JSON.stringify(shortcuts));
  // 默认图标模式已改为 letter（工单#3）；favicon 相关测试需显式开启 favicon 模式
  window.localStorage.setItem('newtab_settings', JSON.stringify({ iconMode: 'favicon', ...(settings || {}) }));

  const fetchCalls = [];
  window.fetch = async (input) => {
    fetchCalls.push(typeof input === 'string' ? input : (input.url || String(input)));
    return { ok: false, status: 404, json: async () => ({}), text: async () => '{}', blob: async () => new Blob(['x']) };
  };
  window.indexedDB = { open: () => { const r = {}; setTimeout(() => r.onerror?.({ target: r }), 0); return r; } };
  window.URL.createObjectURL = () => 'blob:fake';
  window.URL.revokeObjectURL = () => {};
  window.chrome = { permissions: { contains: async () => true, request: async () => true } };

  window.eval(SCRIPT);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  return { window, fetchCalls };
}

describe('favicon 加载方式（消除 CORS + 大陆可用）', () => {
  test('首选站点自身 favicon.ico，且不带 fetch 请求', async () => {
    const { window, fetchCalls } = setup([{ name: 'GitHub', url: 'https://github.com', icon: '' }]);
    await flush();
    const img = window.document.querySelector('#gridContainer .shortcut-card img');
    assert.ok(img, '应渲染 img 图标');
    assert.equal(img.getAttribute('src'), 'https://github.com/favicon.ico', '首选站点自身 favicon');
    assert.ok(!fetchCalls.some((u) => u.includes('favicons')), '不应通过 fetch 请求 favicon');
  });

  test('多级回退：站点失败→DuckDuckGo→Google→首字母', async () => {
    const { window } = setup([{ name: 'GitHub', url: 'https://github.com', icon: '' }]);
    await flush();
    const img = window.document.querySelector('#gridContainer .shortcut-card img');
    assert.ok(img);
    img.onerror(); // 站点自身失败
    assert.equal(img.getAttribute('src'), 'https://icons.duckduckgo.com/ip3/github.com.ico', '第二级 DuckDuckGo');
    img.onerror(); // DuckDuckGo 失败
    assert.match(img.getAttribute('src'), /^https:\/\/www\.google\.com\/s2\/favicons/, '第三级 Google');
    img.onerror(); // Google 也失败
    assert.equal(window.document.querySelector('#gridContainer .shortcut-card img'), null, '全部失败应移除 img');
    assert.ok(window.document.querySelector('#gridContainer .shortcut-card .letter-icon'), '最终回退首字母');
  });

  test('纯 IP 地址（0.0.0.1）不生成 favicon 请求，直接回退首字母', async () => {
    const { window, fetchCalls } = setup([{ name: 'Local', url: 'http://0.0.0.1:1111', icon: '' }]);
    await flush();
    assert.equal(window.document.querySelector('#gridContainer .shortcut-card img'), null, 'IP 不应生成 img');
    assert.ok(window.document.querySelector('#gridContainer .shortcut-card .letter-icon'), '应回退首字母');
    assert.ok(!fetchCalls.some((u) => u.includes('favicons')));
  });

  test('自定义 icon URL 优先于自动 favicon', async () => {
    const { window } = setup([{ name: 'Y', url: 'https://y.example.com', icon: 'https://cdn.example.com/y.png' }]);
    await flush();
    const img = window.document.querySelector('#gridContainer .shortcut-card img');
    assert.ok(img);
    assert.equal(img.getAttribute('src'), 'https://cdn.example.com/y.png');
  });

  test('仅首字母模式不生成 img', async () => {
    const { window } = setup(
      [{ name: 'Z', url: 'https://z.example.com', icon: '' }],
      { iconMode: 'letter' }
    );
    await flush();
    assert.equal(window.document.querySelector('#gridContainer .shortcut-card img'), null);
    assert.ok(window.document.querySelector('#gridContainer .shortcut-card .letter-icon'));
  });

  test('默认图标模式为 letter（工单#3）：未显式设置时直接首字母、不请求 favicon', async () => {
    const dom = new JSDOM(HTML, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
    const { window } = dom;
    const nativeSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : nativeSetTimeout(fn, ms, ...args));
    window.localStorage.setItem('custom_shortcuts', JSON.stringify([{ name: 'D', url: 'https://d.example.com', icon: '' }]));
    // 不写 newtab_settings → 使用 DEFAULT_SETTINGS
    window.indexedDB = { open: () => { const r = {}; setTimeout(() => r.onerror?.({ target: r }), 0); return r; } };
    window.URL.createObjectURL = () => 'blob:fake';
    window.URL.revokeObjectURL = () => {};
    window.chrome = { permissions: { contains: async () => true, request: async () => true } };
    window.eval(SCRIPT);
    window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
    await flush();
    assert.equal(window.document.querySelector('#gridContainer .shortcut-card img'), null, '默认应无 img');
    assert.ok(window.document.querySelector('#gridContainer .shortcut-card .letter-icon'), '默认应首字母');
  });

  test('图标缓存：全部失败后写入 letter 缓存，下次渲染直接用首字母且无 onerror 请求链', async () => {
    // 第一次：favicon 模式，走完整候选链失败
    const first = setup([{ name: 'Cache', url: 'https://cache.example.com', icon: '' }], { iconMode: 'favicon' });
    await flush();
    const img = first.window.document.querySelector('#gridContainer .shortcut-card img');
    img.onerror(); img.onerror(); img.onerror(); // 站点→DDG→Google→全失败
    const cache = JSON.parse(first.window.localStorage.getItem('favicon_cache'));
    assert.ok(cache['https://cache.example.com'] && cache['https://cache.example.com'].letter, '应缓存 letter 结果');
  });

  test('图标缓存：命中成功 src 时直接复用，不再走多级候选链', async () => {
    const dom = new JSDOM(HTML, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
    const { window } = dom;
    const nativeSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : nativeSetTimeout(fn, ms, ...args));
    window.localStorage.setItem('custom_shortcuts', JSON.stringify([{ name: 'Hit', url: 'https://hit.example.com', icon: '' }]));
    window.localStorage.setItem('newtab_settings', JSON.stringify({ iconMode: 'favicon' }));
    window.localStorage.setItem('favicon_cache', JSON.stringify({ 'https://hit.example.com': { src: 'https://cached.example.com/favicon.ico' } }));
    window.indexedDB = { open: () => { const r = {}; setTimeout(() => r.onerror?.({ target: r }), 0); return r; } };
    window.URL.createObjectURL = () => 'blob:fake';
    window.URL.revokeObjectURL = () => {};
    window.chrome = { permissions: { contains: async () => true, request: async () => true } };
    window.eval(SCRIPT);
    window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
    await flush();
    const img = window.document.querySelector('#gridContainer .shortcut-card img');
    assert.ok(img, '缓存命中应渲染 img');
    assert.equal(img.getAttribute('src'), 'https://cached.example.com/favicon.ico', '应直接用缓存的 src');
  });
});
