// 复现：多选类型（闪念+待办）时，待办笔记是否被较新的闪念挤出请求窗口
// 运行：BLINKO_URL=... BLINKO_TOKEN=... node tests/repro-multitype.js
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = (process.env.BLINKO_URL || '').replace(/\/$/, '');
const TOKEN = process.env.BLINKO_TOKEN || '';
const PROFILE = path.join(ROOT, 'artifacts', 'edge-repro-multitype');
const PREFIX = '【E2E-多选复现】';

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
  if (!BASE || !TOKEN) { console.error('缺少 BLINKO_URL / BLINKO_TOKEN'); process.exit(1); }
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });

  const ids = [];
  // 先创建 2 条待办（较早），再创建 30 条闪念（较新），模拟真实数据里待办被更新的闪念挤到后面
  const todoIds = [];
  for (let i = 0; i < 2; i++) {
    const r = await api('/api/v1/note/upsert', 'POST', { content: `${PREFIX}待办${i + 1}`, type: 2, attachments: [] });
    if (r.data && r.data.id) { ids.push(r.data.id); todoIds.push(r.data.id); }
  }
  for (let i = 0; i < 30; i++) {
    const r = await api('/api/v1/note/upsert', 'POST', { content: `${PREFIX}闪念${i + 1}`, type: 0, attachments: [] });
    if (r.data && r.data.id) ids.push(r.data.id);
  }
  console.log(`created: ${todoIds.length} todos + 30 notes (ids total ${ids.length})`);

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
    await page.route('**/s2/favicons**', (r) => r.abort('failed'));
    const listBodies = [];
    page.on('request', (r) => {
      if (r.url().includes('/note/list')) { try { listBodies.push(JSON.parse(r.postData() || '{}')); } catch (_) {} }
    });

    // 配置：limit=6，只选 闪念(0) + 待办(2)
    await page.evaluate(({ url, token }) => {
      localStorage.setItem('blinko_config', JSON.stringify({ url, token, user: '', pass: '', limit: 6 }));
      localStorage.setItem('newtab_settings', JSON.stringify({ showAdd: true, dataScope: 'all', showBlinko: true }));
      localStorage.setItem('note_type_filter', JSON.stringify([0, 2]));
    }, { url: BASE, token: TOKEN });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    const badges = await page.locator('.blinko-card .type-badge').allTextContents();
    const todoCards = await page.locator('.blinko-card.todo').count();
    const noteCards = await page.locator('.blinko-card').count();
    console.log(`请求体: ${JSON.stringify(listBodies.slice(-2))}`);
    console.log(`卡片总数=${noteCards} 待办卡片=${todoCards} 徽标=${JSON.stringify(badges)}`);
    console.log(todoCards >= 1 ? 'REPRO: 待办已出现（当前代码正常）' : 'REPRO_BUG: 待办未出现（已复现）');
  } finally {
    await ctx.close();
    for (const id of ids) { try { await api('/api/v1/note/batch-delete', 'POST', { ids: [id] }); } catch (_) {} }
    console.log(`已清理 ${ids.length} 条`);
  }
}
main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
