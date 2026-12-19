// 逻辑测试：用 jsdom 加载真实 index.html + script.js，mock 网络/IDB/权限
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');

const flush = async (n = 12) => {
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

function makeFetch(notes) {
  return async (input) => {
    const url = typeof input === 'string' ? input : (input.url || String(input));
    if (url.includes('/s2/favicons')) return resp({}, false, 404);
    if (url.includes('/auth/login')) return resp({ token: 'fake-token' });
    if (url.includes('/note/list')) return resp({ data: notes });
    if (url.includes('/tags/list')) return resp([]);
    if (url.includes('/note/upsert')) return resp({ result: {} });
    return resp({});
  };
}

function setup(opts = {}) {
  const dom = new JSDOM(HTML, {
    url: 'http://localhost/',
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  const { window } = dom;

  // 拦截 1 秒时钟定时器，避免测试进程无法退出；其余定时器正常
  const nativeSetTimeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : nativeSetTimeout(fn, ms, ...args));

  if (opts.shortcutsRaw !== undefined) {
    window.localStorage.setItem('custom_shortcuts', opts.shortcutsRaw);
  }
  if (opts.blinko !== undefined) {
    window.localStorage.setItem('blinko_config', JSON.stringify(opts.blinko));
  }

  const alerts = [];
  window.alert = (m) => alerts.push(String(m));

  // IndexedDB mock：始终未命中缓存，put 静默成功
  const fakeStore = {
    get: () => {
      const req = {};
      setTimeout(() => { req.result = null; req.onsuccess?.({ target: req }); }, 0);
      return req;
    },
    put: () => {}
  };
  const fakeDB = {
    objectStoreNames: { contains: () => true },
    transaction: () => ({ objectStore: () => fakeStore })
  };
  window.indexedDB = {
    open: () => {
      const req = {};
      setTimeout(() => { req.result = fakeDB; req.onsuccess?.({ target: req }); }, 0);
      return req;
    }
  };

  window.URL.createObjectURL = () => 'blob:fake-object-url';
  window.URL.revokeObjectURL = () => {};
  window.open = () => null;
  window.chrome = {
    permissions: { contains: async () => true, request: async () => true }
  };
  window.fetch = makeFetch(opts.notes || []);

  window.eval(SCRIPT);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));

  return { dom, window, alerts };
}

describe('核心逻辑与边界', () => {
  test('默认状态：渲染 3 个快捷卡片 + 添加按钮，闪念区显示未配置提示', async () => {
    const { window } = setup();
    await flush();
    const d = window.document;
    assert.equal(d.querySelectorAll('#gridContainer .shortcut-card:not(.add-btn)').length, 3);
    assert.equal(d.querySelectorAll('#gridContainer .add-btn').length, 1);
    assert.match(d.getElementById('blinkoCol1').textContent, /未配置 Blinko/);
  });

  test('损坏的 localStorage JSON 不会导致崩溃，回退到默认卡片', async () => {
    const { window } = setup({ shortcutsRaw: 'not-a-json{' });
    await flush();
    assert.equal(window.document.querySelectorAll('#gridContainer .shortcut-card:not(.add-btn)').length, 3);
  });

  test('localStorage 中错误类型（对象而非数组）回退到默认卡片', async () => {
    const { window } = setup({ shortcutsRaw: '{"foo":"bar"}' });
    await flush();
    assert.equal(window.document.querySelectorAll('#gridContainer .shortcut-card:not(.add-btn)').length, 3);
  });

  test('添加快捷网址：自动补全 https:// 并写入 localStorage', async () => {
    const { window } = setup();
    await flush();
    window.document.getElementById('siteName').value = 'Example';
    window.document.getElementById('siteUrl').value = 'example.com';
    window.document.getElementById('saveSiteBtn').click();
    await flush();

    const stored = JSON.parse(window.localStorage.getItem('custom_shortcuts'));
    const added = stored.find((s) => s.name === 'Example');
    assert.ok(added, '新卡片未写入存储');
    assert.equal(added.url, 'https://example.com');
    assert.equal(window.document.querySelectorAll('#gridContainer .shortcut-card:not(.add-btn)').length, 4);
  });

  test('空名称或空网址：不添加，弹出提示', async () => {
    const { window, alerts } = setup();
    await flush();
    window.document.getElementById('siteName').value = '';
    window.document.getElementById('siteUrl').value = 'example.com';
    window.document.getElementById('saveSiteBtn').click();
    await flush();
    assert.equal(window.document.querySelectorAll('#gridContainer .shortcut-card:not(.add-btn)').length, 3);
    assert.ok(alerts.some((a) => a.includes('请输入名称和网址')));
  });

  test('无效 URL（http://）被拒绝，不写入存储', async () => {
    const { window, alerts } = setup();
    await flush();
    window.document.getElementById('siteName').value = 'Bad';
    window.document.getElementById('siteUrl').value = 'http://';
    window.document.getElementById('saveSiteBtn').click();
    await flush();
    assert.equal(window.document.querySelectorAll('#gridContainer .shortcut-card:not(.add-btn)').length, 3);
    assert.ok(alerts.some((a) => a.includes('网址格式不正确')));
  });

  test('删除快捷方式：点击 × 后存储与 DOM 同步更新', async () => {
    const { window } = setup();
    await flush();
    const before = JSON.parse(window.localStorage.getItem('custom_shortcuts') || 'null');
    window.document.querySelector('.delete-btn').click();
    await flush();
    const after = JSON.parse(window.localStorage.getItem('custom_shortcuts'));
    assert.equal(after.length, (before ? before.length : 3) - 1);
    assert.equal(window.document.querySelectorAll('#gridContainer .shortcut-card:not(.add-btn)').length, 2);
  });

  test('Blinko 正常配置：渲染标题/正文/时间/评论', async () => {
    const notes = [{
      title: '测试标题',
      content: '测试正文',
      createdAt: '2026-12-19T10:30:00Z',
      comments: [{ author: 'Alice', content: '你好' }]
    }];
    const { window } = setup({
      blinko: { url: 'https://blinko.example.com', token: 'fake', user: '', pass: '', limit: 6 },
      notes
    });
    await flush();
    const d = window.document;
    assert.equal(d.querySelectorAll('.blinko-card').length, 1);
    assert.equal(d.querySelector('.blinko-title').textContent, '测试标题');
    assert.equal(d.querySelector('.blinko-text').textContent, '测试正文');
    assert.match(d.querySelector('.blinko-comment').textContent, /Alice.*你好/);
  });

  test('XSS 防护：恶意作者名/正文不生成元素、不执行脚本', async () => {
    const payload = '<img src=x onerror="window.__xss=1">';
    const { window } = setup({
      blinko: { url: 'https://blinko.example.com', token: 'fake', user: '', pass: '', limit: 6 },
      notes: [{ title: 'XSS', content: payload, comments: [{ author: payload, content: payload }] }]
    });
    await flush();
    assert.equal(window.document.querySelector('.blinko-card img'), null, '不应注入 img 元素');
    assert.equal(window.__xss, undefined, '不应执行注入脚本');
    assert.ok(window.document.querySelector('.blinko-comment-author').textContent.includes('<img'));
  });

  test('非法日期不原样输出为 HTML（XSS 防护）', async () => {
    const payload = '<svg onload="window.__xss2=1">';
    const { window } = setup({
      blinko: { url: 'https://blinko.example.com', token: 'fake', user: '', pass: '', limit: 6 },
      notes: [{ title: 'T', content: 'C', createdAt: payload }]
    });
    await flush();
    // 卡片类型徽标本身含合法 <svg>，这里断言恶意载荷的 svg[onload] 未被注入
    assert.equal(window.document.querySelector('.blinko-card svg[onload]'), null, '不应注入恶意 svg');
    assert.equal(window.document.querySelector('.blinko-time').textContent, '');
  });

  test('密码不落盘：保存配置后 blinko_config.pass 为空字符串', async () => {
    const { window } = setup();
    await flush();
    window.document.getElementById('openSettingsBtn').click();
    window.document.getElementById('blinkoUrl').value = 'https://blinko.example.com';
    window.document.getElementById('blinkoToken').value = '';
    window.document.getElementById('blinkoUser').value = 'alice';
    window.document.getElementById('blinkoPass').value = 'super-secret';
    window.document.getElementById('blinkoLimit').value = '6';
    window.document.getElementById('saveBlinkoBtn').click();
    await flush();
    const cfg = JSON.parse(window.localStorage.getItem('blinko_config'));
    assert.equal(cfg.pass, '', '密码字段必须为空');
    assert.equal(cfg.token, 'fake-token', '应保存换取到的令牌');
    assert.equal(cfg.user, 'alice');
  });

  test('limit 边界：配置 999 时请求与渲染均被钳制到 30', async () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ title: `N${i}`, content: 'x' }));
    const { window } = setup({
      blinko: { url: 'https://blinko.example.com', token: 'fake', user: '', pass: '', limit: 999 },
      notes: many
    });
    await flush();
    assert.equal(window.document.querySelectorAll('.blinko-card').length, 30);
  });

  test('limit 非法值回退到默认 6', async () => {
    const notes = Array.from({ length: 10 }, (_, i) => ({ title: `N${i}`, content: 'x' }));
    const { window } = setup({
      blinko: { url: 'https://blinko.example.com', token: 'fake', user: '', pass: '', limit: 'abc' },
      notes
    });
    await flush();
    assert.equal(window.document.querySelectorAll('.blinko-card').length, 6);
  });

  test('空笔记列表显示"暂无闪念动态"', async () => {
    const { window } = setup({
      blinko: { url: 'https://blinko.example.com', token: 'fake', user: '', pass: '', limit: 6 },
      notes: []
    });
    await flush();
    assert.match(window.document.getElementById('blinkoCol1').textContent, /暂无闪念动态/);
  });
});
