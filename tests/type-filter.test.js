// 类型多选筛选测试：闪念/笔记/待办，可多选，至少选一个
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

const CFG = { url: 'https://blinko.example.com', token: 'fake', user: '', pass: '', limit: 30 };
const NOTES = [
  { id: 1, content: '闪念A', type: 0, createdAt: new Date().toISOString() },
  { id: 2, content: '闪念B', type: 0, createdAt: new Date().toISOString() },
  { id: 3, content: '笔记A', type: 1, createdAt: new Date().toISOString() },
  { id: 4, content: '待办A', type: 2, createdAt: new Date().toISOString() },
  { id: 5, content: '无类型', createdAt: new Date().toISOString() } // type 缺失 → 归为闪念
];

function setup(opts = {}) {
  const dom = new JSDOM(HTML, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const nativeSetTimeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : nativeSetTimeout(fn, ms, ...args));

  window.localStorage.setItem('blinko_config', JSON.stringify(CFG));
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
  window.URL.createObjectURL = () => 'blob:fake';
  window.URL.revokeObjectURL = () => {};
  window.open = () => null;
  window.chrome = { permissions: { contains: async () => true, request: async () => true } };
  const listBodies = [];
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : (input.url || String(input));
    if (url.includes('/s2/favicons')) return resp({}, false, 404);
    if (url.includes('/auth/login')) return resp({ token: 'fake' });
    if (url.includes('/note/list')) {
      if (init && init.body) {
        try { listBodies.push(JSON.parse(init.body)); } catch (_) { /* ignore */ }
      }
      return resp(opts.notes || NOTES);
    }
    if (url.includes('/tags/list')) return resp([]);
    return resp({});
  };

  window.eval(SCRIPT);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  return { dom, window, alerts, listBodies };
}

describe('类型多选筛选', () => {
  test('默认全选：显示所有类型（含无类型笔记归为闪念）', async () => {
    const { window } = setup();
    await flush();
    assert.equal(window.document.querySelectorAll('.blinko-card').length, 5);
    const chips = [...window.document.querySelectorAll('.type-chip')];
    assert.equal(chips.length, 3);
    assert.ok(chips.every((c) => c.classList.contains('active')));
  });

  test('取消"笔记"：显示 4 条（闪念3+待办1）', async () => {
    const { window } = setup();
    await flush();
    window.document.querySelector('.type-chip[data-type="1"]').click();
    await flush();
    assert.equal(window.document.querySelectorAll('.blinko-card').length, 4);
    assert.ok(!window.document.querySelector('.type-chip[data-type="1"]').classList.contains('active'));
  });

  test('只选"待办"：显示 1 条', async () => {
    const { window } = setup({ typeFilter: [2] });
    await flush();
    assert.equal(window.document.querySelectorAll('.blinko-card').length, 1);
    assert.ok(window.document.querySelector('.blinko-card').textContent.includes('待办A'));
  });

  test('多选：闪念+待办 同时选中，显示 4 条', async () => {
    const { window } = setup({ typeFilter: [0, 2] });
    await flush();
    assert.equal(window.document.querySelectorAll('.blinko-card').length, 4);
  });

  test('多选：按类型交错合并，闪念与待办交替出现（不会被单一类型占满）', async () => {
    const { window } = setup({ typeFilter: [0, 2] });
    await flush();
    // 卡片按 index%列数 分配到列：第 1 张进 col1，第 2 张进 col2 → col2 首张应为待办（与闪念交错）
    const col2Badge = window.document.querySelector('#blinkoCol2 .type-badge');
    assert.ok(col2Badge, '第 2 列应有卡片');
    assert.equal(col2Badge.textContent, '待办', '第 2 张应是待办，与闪念交替出现');
  });

  test('至少选一个：最后一个不允许取消，且显示抖动提示', async () => {
    const { window } = setup({ typeFilter: [2] });
    await flush();
    const chip = window.document.querySelector('.type-chip[data-type="2"]');
    chip.click(); // 试图取消最后一个
    await flush();
    assert.ok(chip.classList.contains('active'), '最后一个选中项不应被取消');
    assert.ok(chip.classList.contains('shake'), '应有抖动提示');
  });

  test('选择状态写入 localStorage（note_type_filter）', async () => {
    const { window } = setup();
    await flush();
    window.document.querySelector('.type-chip[data-type="0"]').click();
    await flush();
    const stored = JSON.parse(window.localStorage.getItem('note_type_filter'));
    assert.deepEqual(stored.sort(), [1, 2]);
  });

  test('损坏的筛选值回退到全选', async () => {
    const { window } = setup({ typeFilter: [] });
    await flush();
    assert.equal(window.document.querySelectorAll('.blinko-card').length, 5);
  });

  test('只选一个类型：请求体 type 传该类型值，让服务端返回足量该类型笔记', async () => {
    const { listBodies } = setup({ typeFilter: [0] });
    await flush();
    assert.ok(listBodies.length >= 1, '应发起 note/list 请求');
    const last = listBodies[listBodies.length - 1];
    assert.equal(last.type, 0, '单选闪念时 type 应为 0');
    assert.equal(last.size, CFG.limit, '单选时 size 应为设定条数');
  });

  test('多选类型：按每个选中类型分别请求（type 0/1/2），不再用 type:-1 单次请求', async () => {
    const { listBodies } = setup({ typeFilter: [0, 2] });
    await flush();
    const types = [...new Set(listBodies.map((b) => b.type))].sort((a, b) => a - b);
    assert.deepEqual(types, [0, 2], '应分别请求 type=0 与 type=2');
    assert.ok(listBodies.every((b) => b.size === CFG.limit), '每类请求 size 为设定条数');
  });

  test('只选待办：服务端 type 传 2（Blinko NoteType.TODO），size 为设定条数', async () => {
    const todo = setup({ typeFilter: [2] });
    await flush();
    const last = todo.listBodies[todo.listBodies.length - 1];
    assert.equal(last.type, 2, '待办对应 Blinko NoteType.TODO = 2');
    assert.equal(last.size, CFG.limit, '单选时 size 应为设定条数');
  });

  test('只选笔记：type 为 1', async () => {
    const note = setup({ typeFilter: [1] });
    await flush();
    assert.equal(note.listBodies[note.listBodies.length - 1].type, 1);
  });
});
