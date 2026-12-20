// 工单 #2：删除卡片内"在 Blinko 中打开"小标签，把打开主页功能移到「闪念」标题右侧
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');

const flush = async (n = 15) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
function resp(obj, ok = true, status = 200) {
  return { ok, status, json: async () => obj, text: async () => JSON.stringify(obj), blob: async () => new Blob(['x']) };
}
const CFG = { url: 'https://blinko.example.com', token: 'fake', user: '', pass: '', limit: 6 };
const NOTES = [{ id: 7, content: '测试笔记', type: 0, createdAt: new Date().toISOString() }];

function setup(opts = {}) {
  const dom = new JSDOM(HTML, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const nativeSetTimeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : nativeSetTimeout(fn, ms, ...args));
  window.localStorage.setItem('blinko_config', JSON.stringify(opts.blinko === undefined ? CFG : opts.blinko));
  const fakeStore = { get: () => { const r = {}; setTimeout(() => { r.result = null; r.onsuccess?.({ target: r }); }, 0); return r; }, put: () => {} };
  window.indexedDB = { open: () => { const r = {}; setTimeout(() => {
    r.result = { objectStoreNames: { contains: () => true }, transaction: () => ({ objectStore: () => fakeStore }) };
    r.onsuccess?.({ target: r });
  }, 0); return r; } };
  window.URL.createObjectURL = () => 'blob:fake';
  window.URL.revokeObjectURL = () => {};
  window.alert = () => {};
  window.confirm = () => true;
  const opened = [];
  window.open = (u) => { opened.push(u); return null; };
  window.chrome = { permissions: { contains: async () => true, request: async () => true } };
  window.fetch = async (input) => {
    const url = typeof input === 'string' ? input : (input.url || String(input));
    if (url.includes('/s2/favicons')) return resp({}, false, 404);
    if (url.includes('/auth/login')) return resp({ token: 'fake' });
    if (url.includes('/note/list')) return resp({ data: NOTES });
    if (url.includes('/tags/list')) return resp([]);
    return resp({});
  };
  window.eval(SCRIPT);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  return { dom, window, opened };
}

describe('工单#2 打开主页按钮位置', () => {
  test('卡片内不再有"在 Blinko 中打开"按钮（工具仅归档+删除）', async () => {
    const { window } = setup();
    await flush();
    const tools = [...window.document.querySelectorAll('.card-tools .tool-btn')];
    assert.equal(tools.length, 2);
    const titles = tools.map((b) => b.title || b.getAttribute('title') || '');
    assert.ok(!titles.some((t) => t.includes('打开')), '不应再有卡片内打开按钮');
  });

  test('「闪念」标题右侧有主页按钮，点击打开 Blinko 主页（不是笔记详情）', async () => {
    const { window, opened } = setup();
    await flush();
    const btn = window.document.getElementById('openBlinkoHomeBtn');
    assert.ok(btn, '标题区应存在 openBlinkoHomeBtn');
    // 确认按钮位于「闪念」标题容器内，而非工具栏
    const title = [...window.document.querySelectorAll('.section-title')].find((t) => t.textContent.includes('闪念'));
    assert.ok(title && title.contains(btn), '按钮应在「闪念」标题内');
    btn.click();
    await flush();
    assert.equal(opened.length, 1);
    assert.equal(opened[0], 'https://blinko.example.com', '应打开主页而非 /note/7');
  });

  test('未配置 Blinko 时点击主页按钮给出提示且不打开窗口', async () => {
    const { window, opened } = setup({ blinko: { url: '', token: '', user: '', pass: '', limit: 6 } });
    await flush();
    const btn = window.document.getElementById('openBlinkoHomeBtn');
    btn.click();
    await flush();
    assert.equal(opened.length, 0);
  });
});
