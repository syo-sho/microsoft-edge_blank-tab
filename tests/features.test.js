// 新功能测试：相对时间、Markdown/待办、莫兰迪色、写操作、设置面板、时钟信息栏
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
  return {
    ok, status,
    json: async () => obj,
    text: async () => JSON.stringify(obj),
    blob: async () => new Blob(['x'])
  };
}

function setup(opts = {}) {
  const dom = new JSDOM(HTML, {
    url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true
  });
  const { window } = dom;
  const nativeSetTimeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : nativeSetTimeout(fn, ms, ...args));

  if (opts.settings) window.localStorage.setItem('newtab_settings', JSON.stringify(opts.settings));
  if (opts.blinko) window.localStorage.setItem('blinko_config', JSON.stringify(opts.blinko));
  if (opts.shortcutsRaw !== undefined) window.localStorage.setItem('custom_shortcuts', opts.shortcutsRaw);

  const alerts = [];
  const calls = [];
  window.alert = (m) => alerts.push(String(m));
  window.confirm = () => true;

  const fakeStore = {
    get: () => { const r = {}; setTimeout(() => { r.result = null; r.onsuccess?.({ target: r }); }, 0); return r; },
    put: () => {}
  };
  window.indexedDB = {
    open: () => {
      const r = {};
      setTimeout(() => {
        r.result = { objectStoreNames: { contains: () => true }, transaction: () => ({ objectStore: () => fakeStore }) };
        r.onsuccess?.({ target: r });
      }, 0);
      return r;
    }
  };
  window.URL.createObjectURL = () => 'blob:fake';
  window.URL.revokeObjectURL = () => {};
  window.open = () => null;
  window.chrome = { permissions: { contains: async () => true, request: async () => true } };

  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : (input.url || String(input));
    calls.push({ url, init });
    if (url.includes('/s2/favicons')) return resp({}, false, 404);
    if (url.includes('/auth/login')) return resp({ token: 'fake-token' });
    if (url.includes('/note/list')) return resp({ data: opts.notes || [] });
    if (url.includes('/tags/list')) return resp([]);
    if (url.includes('/note/upsert')) return resp({ result: {} });
    if (url.includes('/note/batch-')) return resp({});
    return resp({});
  };

  window.eval(SCRIPT);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  return { dom, window, alerts, calls };
}

const CFG = { url: 'https://blinko.example.com', token: 'fake-token', user: '', pass: '', limit: 6 };

describe('新功能', () => {
  test('信息栏：显示日期与时钟（无搜索框）', async () => {
    const { window } = setup();
    await flush();
    assert.match(window.document.getElementById('infoDate').textContent, /年.*月.*日/);
    assert.match(window.document.getElementById('infoClock').textContent, /^\d{2}:\d{2}/);
    assert.equal(window.document.querySelector('input[type="search"]'), null);
  });

  test('相对时间：最近笔记显示"刚刚/分钟前"，title 为精确时间', async () => {
    const now = new Date().toISOString();
    const { window } = setup({
      blinko: CFG,
      notes: [{ id: 1, content: 'X', createdAt: now }]
    });
    await flush();
    const time = window.document.querySelector('.blinko-time');
    assert.ok(time);
    assert.match(time.textContent, /刚刚|分钟前/);
    assert.match(time.title, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  test('绝对时间模式：按设置显示 YYYY-MM-DD HH:mm', async () => {
    const { window } = setup({
      settings: { timeFormat: 'absolute' },
      blinko: CFG,
      notes: [{ id: 1, content: 'X', createdAt: '2026-12-18T10:30:00Z' }]
    });
    await flush();
    const time = window.document.querySelector('.blinko-time');
    assert.match(time.textContent, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  test('标题提取：从 content 首行 # 提取标题且不重复显示', async () => {
    const { window } = setup({
      blinko: CFG,
      notes: [{ id: 1, content: '# 真实标题\n这是正文内容', createdAt: new Date().toISOString() }]
    });
    await flush();
    const title = window.document.querySelector('.blinko-title');
    assert.ok(title, '应渲染标题');
    assert.equal(title.textContent, '真实标题');
    const text = window.document.querySelector('.blinko-text');
    assert.ok(text && text.textContent.includes('这是正文内容'));
    assert.ok(!text.textContent.includes('真实标题'), '正文不应重复标题');
  });

  test('标题提取：Blinko 风格 # 后无空格也能提取', async () => {
    const { window } = setup({
      blinko: CFG,
      notes: [{ id: 2, content: '#Welcome/Attachment\n正文内容', createdAt: new Date().toISOString() }]
    });
    await flush();
    const title = window.document.querySelector('.blinko-title');
    assert.ok(title, '应渲染标题');
    assert.equal(title.textContent, 'Welcome/Attachment');
  });

  test('Markdown 待办：渲染复选框，勾选后调用 note/upsert 回写', async () => {
    const { window, calls } = setup({
      blinko: CFG,
      notes: [{ id: 42, content: '- [ ] 待办事项', createdAt: new Date().toISOString() }]
    });
    await flush();
    const cb = window.document.querySelector('.todo-line input[type="checkbox"]');
    assert.ok(cb, '应渲染待办复选框');
    assert.equal(cb.checked, false);
    cb.checked = true;
    cb.dispatchEvent(new window.Event('change'));
    await flush();
    const upsert = calls.find((c) => c.url.includes('/note/upsert'));
    assert.ok(upsert, '应调用 note/upsert');
    const body = JSON.parse(upsert.init.body);
    assert.equal(body.id, 42);
    assert.match(body.content, /- \[x\] 待办事项/);
  });

  test('Markdown 链接：仅 http(s) 生成可点击 <a>，无脚本注入', async () => {
    const { window } = setup({
      blinko: CFG,
      notes: [{ id: 1, content: '看这里 [示例](https://example.com) 和 [坏链](javascript:alert(1))', createdAt: new Date().toISOString() }]
    });
    await flush();
    const links = [...window.document.querySelectorAll('.blinko-text a')];
    assert.equal(links.length, 1);
    assert.equal(links[0].href, 'https://example.com/');
    assert.equal(window.document.querySelector('.blinko-text script'), null);
  });

  test('莫兰迪色：首字母图标使用哈希色而非统一灰底', async () => {
    const { window } = setup({
      settings: { iconMode: 'letter' },
      shortcutsRaw: JSON.stringify([
        { name: 'A', url: 'https://aaa.example.com', icon: '' },
        { name: 'B', url: 'https://bbb.example.com', icon: '' }
      ])
    });
    await flush();
    const icons = [...window.document.querySelectorAll('.letter-icon')];
    assert.equal(icons.length, 2);
    const colors = icons.map((i) => i.style.background);
    assert.ok(colors[0]);
    // 不同域名大概率不同色；至少都是有效 hex 色值
    colors.forEach((c) => assert.match(c, /^#|rgb/));
  });

  test('快捷方式 draggable 与 tooltip（title 属性）', async () => {
    const { window } = setup();
    await flush();
    const cards = [...window.document.querySelectorAll('#gridContainer .shortcut-card:not(.add-btn)')];
    assert.ok(cards.every((c) => c.draggable === true));
    assert.equal(cards[0].title, 'Bilibili');
  });

  test('写操作：归档调用 batch-update，删除调用 batch-trash', async () => {
    const { window, calls } = setup({
      blinko: CFG,
      notes: [{ id: 7, content: '待归档', createdAt: new Date().toISOString() }]
    });
    await flush();
    const btns = [...window.document.querySelectorAll('.card-tools .tool-btn')];
    assert.equal(btns.length, 2, '卡片工具仅归档与删除（工单#2 已移除卡片内"在 Blinko 中打开"）');
    btns[0].click(); // 归档
    await flush();
    assert.ok(calls.some((c) => c.url.includes('/note/batch-update')));
    btns[1].click(); // 删除
    await flush();
    assert.ok(calls.some((c) => c.url.includes('/note/batch-trash')));
  });

  test('快速发布：调用 note/upsert 且 body 为普通 JSON', async () => {
    const { window, calls } = setup({ blinko: CFG });
    await flush();
    window.document.getElementById('quickToggleBtn').click();
    const input = window.document.getElementById('quickInput');
    assert.ok(window.document.getElementById('quickInputWrap').classList.contains('open'));
    input.value = '一条新闪念 #测试';
    window.document.getElementById('quickSubmitBtn').click();
    await flush();
    const upsert = calls.find((c) => c.url.includes('/note/upsert'));
    assert.ok(upsert);
    const body = JSON.parse(upsert.init.body);
    assert.equal(body.content, '一条新闪念 #测试');
    assert.equal(body.type, 0);
    assert.equal(input.value, '');
  });

  test('标签筛选：从笔记标签构建下拉框并可按标签过滤', async () => {
    const { window } = setup({
      blinko: CFG,
      notes: [
        { id: 1, content: 'A', tags: [{ name: '工作' }], createdAt: new Date().toISOString() },
        { id: 2, content: 'B', tags: [{ name: '生活' }], createdAt: new Date().toISOString() }
      ]
    });
    await flush();
    const sel = window.document.getElementById('tagFilter');
    assert.ok(sel);
    assert.ok(sel.innerHTML.includes('工作'));
    assert.ok(sel.innerHTML.includes('生活'));
    sel.value = '工作';
    sel.dispatchEvent(new window.Event('change'));
    await flush();
    assert.equal(window.document.querySelectorAll('.blinko-card').length, 1);
  });

  test('设置面板：四个 tab（外观/快捷入口/Blinko/系统）可切换，设置写入 newtab_settings', async () => {
    const { window } = setup();
    await flush();
    window.document.getElementById('openSettingsBtn').click();
    const tabs = [...window.document.querySelectorAll('.settings-tab')];
    assert.equal(tabs.length, 4);
    tabs[2].click();
    assert.ok(window.document.getElementById('sec-blinko').classList.contains('active'));
    tabs[3].click();
    assert.ok(window.document.getElementById('sec-system').classList.contains('active'));
    tabs[0].click();
    assert.ok(window.document.getElementById('sec-appearance').classList.contains('active'));
    window.document.getElementById('cfgTheme').value = 'dark';
    window.document.getElementById('blinkoUrl').value = 'https://b.example.com';
    window.document.getElementById('saveBlinkoBtn').click();
    await flush();
    const st = JSON.parse(window.localStorage.getItem('newtab_settings'));
    assert.equal(st.theme, 'dark');
    assert.equal(window.document.body.dataset.theme, 'dark');
  });

  test('XSS：恶意标签名与评论作者均不注入元素', async () => {
    const payload = '<img src=x onerror="window.__x=1">';
    const { window } = setup({
      blinko: CFG,
      notes: [{
        id: 1, content: 'ok', tags: [{ name: payload }],
        comments: [{ author: payload, content: payload }],
        createdAt: new Date().toISOString()
      }]
    });
    await flush();
    assert.equal(window.document.querySelector('.blinko-card img'), null);
    assert.equal(window.__x, undefined);
    assert.ok(window.document.querySelector('.blinko-comment-author').textContent.includes('<img'));
  });
});
