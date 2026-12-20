// 工单 #4：快捷入口标题锁定功能（防误删/误拖，非删除确认弹窗）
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
const DEFAULT_SITES = [
  { name: 'A', url: 'https://a.example.com', icon: '' },
  { name: 'B', url: 'https://b.example.com', icon: '' }
];

function setup(opts = {}) {
  const dom = new JSDOM(HTML, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const nativeSetTimeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : nativeSetTimeout(fn, ms, ...args));

  window.localStorage.setItem('custom_shortcuts', JSON.stringify(opts.sites || DEFAULT_SITES));
  window.localStorage.setItem('newtab_settings', JSON.stringify({ iconMode: 'letter', showAdd: true, ...(opts.settings || {}) }));

  window.alert = () => {};
  window.confirm = () => true;
  window.indexedDB = { open: () => { const r = {}; setTimeout(() => r.onerror?.({ target: r }), 0); return r; } };
  window.URL.createObjectURL = () => 'blob:fake';
  window.URL.revokeObjectURL = () => {};
  window.open = () => null;
  window.chrome = { permissions: { contains: async () => true, request: async () => true } };
  window.fetch = async (input) => {
    const url = typeof input === 'string' ? input : (input.url || String(input));
    if (url.includes('/s2/favicons')) return resp({}, false, 404);
    if (url.includes('/note/list')) return resp({ data: [] });
    if (url.includes('/tags/list')) return resp([]);
    return resp({});
  };

  window.eval(SCRIPT);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  return { window };
}

const cards = (w) => [...w.document.querySelectorAll('#gridContainer .shortcut-card:not(.add-btn)')];
const delBtns = (w) => w.document.querySelectorAll('#gridContainer .delete-btn');

describe('工单#4 快捷入口锁定', () => {
  test('默认未锁定：有删除叉叉、可拖拽、有添加框，按钮显示「解锁」', async () => {
    const { window } = setup();
    await flush();
    assert.equal(delBtns(window).length, 2, '默认显示删除叉叉');
    assert.ok(cards(window).every((c) => c.draggable === true), '默认可拖拽');
    assert.ok(window.document.querySelector('#gridContainer .add-btn'), '默认有添加框');
    const btn = window.document.getElementById('lockShortcutsBtn');
    assert.match(btn.textContent, /解锁/);
    assert.ok(!btn.classList.contains('active'));
  });

  test('点击锁定：隐藏删除叉叉、禁用拖拽、隐藏添加框，按钮变「已锁定」', async () => {
    const { window } = setup();
    await flush();
    const btn = window.document.getElementById('lockShortcutsBtn');
    btn.click();
    await flush();
    assert.equal(delBtns(window).length, 0, '锁定后无删除叉叉');
    assert.ok(cards(window).every((c) => c.draggable === false), '锁定后不可拖拽');
    assert.equal(window.document.querySelector('#gridContainer .add-btn'), null, '锁定后无添加框');
    assert.match(btn.textContent, /已锁定/);
    assert.ok(btn.classList.contains('active'));
  });

  test('锁定状态持久化到 newtab_settings，刷新后仍锁定', async () => {
    const first = setup();
    await flush();
    first.window.document.getElementById('lockShortcutsBtn').click();
    await flush();
    const saved = JSON.parse(first.window.localStorage.getItem('newtab_settings'));
    assert.equal(saved.shortcutsLocked, true, '锁定状态应写入设置');

    const second = setup({ settings: { shortcutsLocked: true } });
    await flush();
    assert.equal(delBtns(second.window).length, 0, '刷新后仍锁定：无删除叉叉');
    assert.match(second.window.document.getElementById('lockShortcutsBtn').textContent, /已锁定/);
  });

  test('再次点击解锁：恢复删除/拖拽/添加框', async () => {
    const { window } = setup({ settings: { shortcutsLocked: true } });
    await flush();
    const btn = window.document.getElementById('lockShortcutsBtn');
    assert.equal(delBtns(window).length, 0);
    btn.click();
    await flush();
    assert.equal(delBtns(window).length, 2, '解锁后恢复删除叉叉');
    assert.ok(cards(window).every((c) => c.draggable === true), '解锁后恢复拖拽');
    assert.ok(window.document.querySelector('#gridContainer .add-btn'), '解锁后恢复添加框');
    const saved = JSON.parse(window.localStorage.getItem('newtab_settings'));
    assert.equal(saved.shortcutsLocked, false);
  });

  test('锁定时即使 showAdd=true 也不显示删除（优先级：锁定 > showAdd）', async () => {
    const { window } = setup({ settings: { shortcutsLocked: true, showAdd: true } });
    await flush();
    assert.equal(delBtns(window).length, 0);
    assert.equal(window.document.querySelector('#gridContainer .add-btn'), null);
  });
});
