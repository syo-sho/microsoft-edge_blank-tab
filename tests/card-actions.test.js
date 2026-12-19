// 卡片操作与备份回归测试：归档图标、待办内容判定、删除按钮条件、完整备份导出/导入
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

function setup(opts = {}) {
  const dom = new JSDOM(HTML, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const nativeSetTimeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : nativeSetTimeout(fn, ms, ...args));

  if (opts.settings) window.localStorage.setItem('newtab_settings', JSON.stringify(opts.settings));
  if (opts.blinko !== undefined) window.localStorage.setItem('blinko_config', JSON.stringify(opts.blinko));
  if (opts.shortcutsRaw !== undefined) window.localStorage.setItem('custom_shortcuts', opts.shortcutsRaw);
  if (opts.typeFilter !== undefined) window.localStorage.setItem('note_type_filter', JSON.stringify(opts.typeFilter));

  const alerts = [];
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

  // 捕获导出：createObjectURL 记录 blob，<a>.click 记录 download
  const downloads = [];
  let lastBlob = null;
  window.URL.createObjectURL = (blob) => { lastBlob = blob; return 'blob:fake'; };
  window.URL.revokeObjectURL = () => {};
  const origClick = window.HTMLAnchorElement.prototype.click;
  window.HTMLAnchorElement.prototype.click = function () {
    if (this.download) downloads.push({ name: this.download, blob: lastBlob });
    else origClick.call(this);
  };
  window.open = () => null;
  window.chrome = { permissions: { contains: async () => true, request: async () => true } };
  window.fetch = async (input) => {
    const url = typeof input === 'string' ? input : (input.url || String(input));
    if (url.includes('/s2/favicons')) return resp({}, false, 404);
    if (url.includes('/auth/login')) return resp({ token: 'fake' });
    if (url.includes('/note/list')) return resp({ data: opts.notes || [] });
    if (url.includes('/tags/list')) return resp([]);
    return resp({});
  };

  window.eval(SCRIPT);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  return { dom, window, alerts, downloads };
}

describe('卡片操作与备份', () => {
  test('归档按钮图标为 📥，标题为归档', async () => {
    const { window } = setup({ blinko: { url: 'https://x.example.com', token: 't', limit: 6 }, notes: [{ id: 1, content: 'hi', type: 0, createdAt: new Date().toISOString() }] });
    await flush();
    const archive = window.document.querySelector('.tool-btn[title="归档"]');
    assert.ok(archive, '应存在归档按钮');
    assert.equal(archive.textContent, '📥');
  });

  test('关闭"显示添加框"时，首页快捷卡片不显示删除叉叉', async () => {
    const { window } = setup({ settings: { showAdd: false } });
    await flush();
    assert.equal(window.document.querySelectorAll('#gridContainer .delete-btn').length, 0);
    assert.equal(window.document.querySelectorAll('#gridContainer .add-btn').length, 0);
  });

  test('开启"显示添加框"时，首页快捷卡片显示删除叉叉', async () => {
    const { window } = setup({ settings: { showAdd: true } });
    await flush();
    assert.ok(window.document.querySelectorAll('#gridContainer .delete-btn').length > 0);
  });

  test('待办筛选：严格按 Blinko NoteType.TODO(type=2)，不把内容含 - [ ] 的闪念算作待办', async () => {
    const notes = [
      { id: 1, content: '纯待办类型', type: 2, createdAt: new Date().toISOString() },
      { id: 2, content: '# 笔记\n- [ ] 待办项', type: 0, createdAt: new Date().toISOString() },
      { id: 3, content: '* 普通列表', type: 0, createdAt: new Date().toISOString() }
    ];
    const { window } = setup({ blinko: { url: 'https://x.example.com', token: 't', limit: 6 }, notes, typeFilter: [2] });
    await flush();
    const cards = window.document.querySelectorAll('.blinko-card');
    assert.equal(cards.length, 1, '待办只显示 type=2 的笔记');
    assert.ok(cards[0].textContent.includes('纯待办类型'));
  });

  test('卡片类型徽标：闪念/笔记/待办分别显示对应图标与标签，卡片带对应类名', async () => {
    const notes = [
      { id: 1, content: '闪念内容', type: 0, createdAt: new Date().toISOString() },
      { id: 2, content: '笔记内容', type: 1, createdAt: new Date().toISOString() },
      { id: 3, content: '待办内容', type: 2, createdAt: new Date().toISOString() }
    ];
    const { window } = setup({ blinko: { url: 'https://x.example.com', token: 't', limit: 6 }, notes, typeFilter: [0, 1, 2] });
    await flush();
    const badges = [...window.document.querySelectorAll('.type-badge')].map((b) => ({
      cls: b.className, text: b.textContent, hasSvg: !!b.querySelector('svg')
    }));
    assert.equal(badges.length, 3);
    assert.ok(badges.some((b) => b.cls.includes('blinko') && b.text.includes('闪念') && b.hasSvg), '应有闪念徽标');
    assert.ok(badges.some((b) => b.cls.includes('note') && b.text.includes('笔记') && b.hasSvg), '应有笔记徽标');
    assert.ok(badges.some((b) => b.cls.includes('todo') && b.text.includes('待办') && b.hasSvg), '应有待办徽标');
    const cards = [...window.document.querySelectorAll('.blinko-card')];
    assert.ok(cards.some((c) => c.classList.contains('note')));
    assert.ok(cards.some((c) => c.classList.contains('todo')));
  });

  test('闪念列数设置：4 列时生成 4 个列容器且每列都有卡片；2 列时只保留 2 个', async () => {
    const notes = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, content: 'N' + i, type: 0, createdAt: new Date().toISOString() }));
    const four = setup({ settings: { blinkoCols: 4 }, blinko: { url: 'https://x.example.com', token: 't', limit: 8 }, notes, typeFilter: [0, 1, 2] });
    await flush();
    const wrap4 = four.window.document.querySelector('.blinko-columns');
    assert.equal(wrap4.children.length, 4, '4 列设置应生成 4 个列容器');
    assert.ok([...wrap4.children].every((c) => c.children.length === 2), '8 张卡片应均分到 4 列，每列 2 张（第 4 列不空）');

    const two = setup({ settings: { blinkoCols: 2 }, blinko: { url: 'https://x.example.com', token: 't', limit: 8 }, notes, typeFilter: [0, 1, 2] });
    await flush();
    const wrap2 = two.window.document.querySelector('.blinko-columns');
    assert.equal(wrap2.children.length, 2, '2 列设置应只保留 2 个列容器');
  });

  test('导出备份包含全部设置：快捷方式、外观、Blinko 配置、类型筛选', async () => {
    const { window, downloads } = setup({
      settings: { theme: 'dark', shortcutCols: 5, showAdd: false },
      blinko: { url: 'https://x.example.com', token: 'secret-token', user: 'u', pass: '', limit: 9 },
      typeFilter: [0, 2]
    });
    await flush();
    window.document.getElementById('exportSitesBtn').click();
    await flush();
    assert.equal(downloads.length, 1, '应触发一次下载');
    assert.match(downloads[0].name, /^newtab-backup-\d+\.json$/);
    const blob = downloads[0].blob;
    const text = await new Promise((resolve) => {
      const reader = new window.FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(blob);
    });
    const backup = JSON.parse(text);
    assert.equal(backup.format, 'custom-newtab-backup');
    assert.ok(Array.isArray(backup.shortcuts));
    assert.equal(backup.settings.theme, 'dark');
    assert.equal(backup.settings.shortcutCols, 5);
    assert.equal(backup.blinkoConfig.token, 'secret-token');
    assert.equal(backup.blinkoConfig.pass, '', '密码不应写入备份');
    assert.deepEqual(backup.typeFilter, [0, 2]);
  });
});
