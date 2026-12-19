// 真实浏览器诊断 type=2 待办笔记在扩展中的表现
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = (process.env.BLINKO_URL || '').replace(/\/$/, '');
const TOKEN = process.env.BLINKO_TOKEN || '';
const PROFILE = path.join(ROOT, 'artifacts', 'edge-diagnose-type2');

async function api(pathname, method = 'GET', body) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000)
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = text.slice(0, 200); }
  return { status: res.status, ok: res.ok, data };
}

async function main() {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  // 创建 type=2 待办
  const c = await api('/api/v1/note/upsert', 'POST', { content: '【E2E-type2】买牛奶', type: 2, attachments: [] });
  const id = c.data && c.data.id;
  console.log('创建 type=2:', id, JSON.stringify(c.data).slice(0, 160));

  const ctx = await chromium.launchPersistentContext(PROFILE, {
    executablePath: EDGE, headless: true,
    args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`, '--no-first-run', '--hide-scrollbars'],
    viewport: { width: 1280, height: 800 }
  });
  try {
    let page = await ctx.newPage();
    await page.goto('chrome://newtab', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(1200);
    page = ctx.pages().find((p) => p.url().startsWith('chrome-extension://')) || page;
    page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR|Failed to load resource/i.test(m.text())) console.log('CONSOLE.ERROR:', m.text().slice(0, 200)); });
    await page.route('**/s2/favicons**', (r) => r.abort('failed'));

    await page.evaluate(({ url, token }) => {
      localStorage.setItem('blinko_config', JSON.stringify({ url, token, user: '', pass: '', limit: 9 }));
      localStorage.setItem('newtab_settings', JSON.stringify({ showAdd: true, dataScope: 'all' }));
      localStorage.setItem('note_type_filter', JSON.stringify([0, 1, 2]));
    }, { url: BASE, token: TOKEN });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    // 全选时 type=2 是否显示
    const all = await page.evaluate((prefix) => {
      const cards = [...document.querySelectorAll('.blinko-card')];
      const hit = cards.find((c) => c.textContent.includes(prefix));
      return {
        total: cards.length,
        found: !!hit,
        cls: hit ? hit.className : null,
        text: hit ? hit.textContent.slice(0, 80) : null,
        hasCheckbox: hit ? !!hit.querySelector('.todo-line input[type=checkbox]') : null
      };
    }, '【E2E-type2】');
    console.log('[全选] type=2 待办:', JSON.stringify(all));

    // 只选待办
    await page.evaluate(() => localStorage.setItem('note_type_filter', JSON.stringify([2])));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    const todoOnly = await page.evaluate((prefix) => {
      const cards = [...document.querySelectorAll('.blinko-card')];
      return { total: cards.length, found: cards.some((c) => c.textContent.includes(prefix)) };
    }, '【E2E-type2】');
    console.log('[只选待办] type=2:', JSON.stringify(todoOnly));

    // 数据范围=仅待办
    await page.evaluate(() => {
      localStorage.setItem('note_type_filter', JSON.stringify([0, 1, 2]));
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.dataScope = 'todo';
      localStorage.setItem('newtab_settings', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    const scope = await page.evaluate((prefix) => {
      const cards = [...document.querySelectorAll('.blinko-card')];
      return { total: cards.length, found: cards.some((c) => c.textContent.includes(prefix)) };
    }, '【E2E-type2】');
    console.log('[数据范围=仅待办] type=2:', JSON.stringify(scope));
  } finally {
    await ctx.close();
    if (id) { try { await api('/api/v1/note/batch-delete', 'POST', { ids: [id] }); } catch (_) {} console.log('已清理', id); }
  }
}
main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
