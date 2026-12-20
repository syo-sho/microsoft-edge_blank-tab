// 工单 #1：闪念标签筛选修复
// 根因：下拉只从已加载笔记提取（后端有多个标签但下拉只有"全部标签"）；
//       筛选只在客户端按名称过滤（note/list 传 tagId:null）。
// 修复：下拉优先取官方 tags/list（含 id），选中后把名称映射为 tagId 下推服务端过滤。
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');

const flush = async (n = 18) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
function resp(obj, ok = true, status = 200) {
  return { ok, status, json: async () => obj, text: async () => JSON.stringify(obj), blob: async () => new Blob(['x']) };
}

const CFG = { url: 'https://blinko.example.com', token: 'fake', user: '', pass: '', limit: 30 };
// 后端 tags/list 返回的真实标签结构（官方 tagSchema: {id, name, ...}）
const TAGS = [
  { id: 11, name: '工作' },
  { id: 22, name: '生活' },
  { id: 33, name: '阅读' }
];
// 服务端按 tagId 过滤后返回的笔记（与下拉名称无关，验证以服务端结果为准）
const NOTES = [
  { id: 1, content: '工作笔记', type: 0, tags: [{ tag: { id: 11, name: '工作' } }], createdAt: new Date().toISOString() },
  { id: 2, content: '生活笔记', type: 0, tags: [{ tag: { id: 22, name: '生活' } }], createdAt: new Date().toISOString() }
];

function setup(opts = {}) {
  const dom = new JSDOM(HTML, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const nativeSetTimeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => (ms === 1000 ? 0 : nativeSetTimeout(fn, ms, ...args));
  window.localStorage.setItem('blinko_config', JSON.stringify(CFG));

  const fakeStore = { get: () => { const r = {}; setTimeout(() => { r.result = null; r.onsuccess?.({ target: r }); }, 0); return r; }, put: () => {} };
  window.indexedDB = { open: () => { const r = {}; setTimeout(() => {
    r.result = { objectStoreNames: { contains: () => true }, transaction: () => ({ objectStore: () => fakeStore }) };
    r.onsuccess?.({ target: r });
  }, 0); return r; } };
  window.URL.createObjectURL = () => 'blob:fake';
  window.URL.revokeObjectURL = () => {};
  window.open = () => null;
  window.alert = () => {};
  window.confirm = () => true;
  window.chrome = { permissions: { contains: async () => true, request: async () => true } };

  const listBodies = [];
  let tagListCalls = 0;
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : (input.url || String(input));
    if (url.includes('/s2/favicons')) return resp({}, false, 404);
    if (url.includes('/auth/login')) return resp({ token: 'fake' });
    if (url.includes('/tags/list')) {
      tagListCalls++;
      if (opts.tagsError) throw new Error('network');
      return resp(opts.tags || TAGS);
    }
    if (url.includes('/note/list')) {
      if (init && init.body) { try { listBodies.push(JSON.parse(init.body)); } catch (_) {} }
      return resp({ data: opts.notes || NOTES });
    }
    return resp({});
  };

  window.eval(SCRIPT);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  return { dom, window, listBodies, getTagListCalls: () => tagListCalls };
}

describe('工单#1 标签筛选', () => {
  test('标签下拉来自后端 tags/list，包含后端全部标签（不止已加载笔记的标签）', async () => {
    const { window } = setup();
    await flush();
    const sel = window.document.getElementById('tagFilter');
    const opts = [...sel.options].map((o) => o.value);
    assert.ok(opts.includes(''), '应有"全部标签"选项');
    assert.ok(opts.includes('工作'), '应含后端标签"工作"');
    assert.ok(opts.includes('生活'), '应含后端标签"生活"');
    assert.ok(opts.includes('阅读'), '应含后端标签"阅读"（当前笔记无此标签，只能来自 tags/list）');
  });

  test('选中标签后，note/list 请求带 tagId（服务端精确过滤），不再传 null', async () => {
    const { window, listBodies } = setup();
    await flush();
    const sel = window.document.getElementById('tagFilter');
    sel.value = '生活';
    sel.dispatchEvent(new window.Event('change'));
    await flush();
    const last = listBodies[listBodies.length - 1];
    assert.equal(last.tagId, 22, '应把"生活"映射为 tagId=22 下推服务端');
    // 服务端按 tagId 返回全部笔记，客户端不再按名称二次过滤
    assert.equal(window.document.querySelectorAll('.blinko-card').length, 2);
  });

  test('tags/list 不可用时回退：从已加载笔记提取标签，且仍可客户端过滤', async () => {
    const { window, listBodies } = setup({ tagsError: true });
    await flush();
    const sel = window.document.getElementById('tagFilter');
    const opts = [...sel.options].map((o) => o.value);
    assert.ok(opts.includes('工作') && opts.includes('生活'), '回退应含笔记里的标签');
    assert.ok(!opts.includes('阅读'), '回退不含未加载笔记的标签');
    sel.value = '工作';
    sel.dispatchEvent(new window.Event('change'));
    await flush();
    const last = listBodies[listBodies.length - 1];
    assert.equal(last.tagId, null, '无 id 映射时 tagId 为 null，走客户端过滤');
    assert.equal(window.document.querySelectorAll('.blinko-card').length, 1);
  });
});
