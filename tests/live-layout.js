// 真实浏览器验证：闪念列数 4 列生效、设置面板"快捷入口"不再显示重复的快捷方式列表
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = (process.env.BLINKO_URL || '').replace(/\/$/, '');
const TOKEN = process.env.BLINKO_TOKEN || '';
const SHOT = path.join(ROOT, 'artifacts', 'screenshots');
const PROFILE = path.join(ROOT, 'artifacts', 'edge-layout-profile');
const PREFIX = '【E2E-布局】';

const results = [];
function log(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`);
}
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
  fs.mkdirSync(SHOT, { recursive: true });

  const ids = [];
  for (let i = 0; i < 8; i++) {
    const r = await api('/api/v1/note/upsert', 'POST', { content: `${PREFIX}卡片${i + 1}`, type: 0, attachments: [] });
    if (r.data && r.data.id) ids.push(r.data.id);
  }
  log('创建 8 条测试笔记', ids.length === 8, `ids=${ids.length}`);

  const ctx = await chromium.launchPersistentContext(PROFILE, {
    executablePath: EDGE, headless: true,
    args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`, '--no-first-run', '--hide-scrollbars'],
    viewport: { width: 1400, height: 900 }
  });
  try {
    let page = await ctx.newPage();
    await page.goto('chrome://newtab', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(1200);
    page = ctx.pages().find((p) => p.url().startsWith('chrome-extension://')) || page;
    await page.route('**/s2/favicons**', (r) => r.abort('failed'));

    await page.evaluate(({ url, token }) => {
      localStorage.setItem('blinko_config', JSON.stringify({ url, token, user: '', pass: '', limit: 8 }));
      localStorage.setItem('newtab_settings', JSON.stringify({ showAdd: true, dataScope: 'all', showBlinko: true, blinkoCols: 4 }));
      localStorage.setItem('note_type_filter', JSON.stringify([0, 1, 2]));
    }, { url: BASE, token: TOKEN });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    const col4 = await page.evaluate(() => {
      const wrap = document.querySelector('.blinko-columns');
      return {
        count: wrap.children.length,
        perCol: [...wrap.children].map((c) => c.querySelectorAll('.blinko-card').length),
        gridCols: getComputedStyle(wrap).gridTemplateColumns.split(' ').length
      };
    });
    log('4 列设置：生成 4 个列容器且每列有卡片', col4.count === 4 && col4.perCol.every((n) => n >= 1),
      `columns=${col4.count} perCol=${JSON.stringify(col4.perCol)} gridCols=${col4.gridCols}`);
    await page.screenshot({ path: path.join(SHOT, '13-blinko-4cols.png') });

    // 切回 2 列：应只有 2 个列容器
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.blinkoCols = 2;
      localStorage.setItem('newtab_settings', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    const col2 = await page.evaluate(() => document.querySelector('.blinko-columns').children.length);
    log('2 列设置：只保留 2 个列容器', col2 === 2, `columns=${col2}`);

    // 设置面板：快捷入口不应再有重复的快捷方式列表
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.blinkoCols = 3;
      localStorage.setItem('newtab_settings', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await page.click('#openSettingsBtn');
    await page.waitForTimeout(300);
    await page.click('.settings-tab[data-tab="shortcuts"]');
    await page.waitForTimeout(300);
    const noList = await page.evaluate(() => ({
      sitesList: !!document.querySelector('#sec-shortcuts #sitesList'),
      siteRows: document.querySelectorAll('#sec-shortcuts .site-row').length
    }));
    log('设置面板快捷入口不再有重复的快捷方式列表', !noList.sitesList && noList.siteRows === 0,
      `sitesList=${noList.sitesList} siteRows=${noList.siteRows}`);
    await page.screenshot({ path: path.join(SHOT, '14-settings-shortcuts-tab.png') });
  } finally {
    await ctx.close();
    for (const id of ids) { try { await api('/api/v1/note/batch-delete', 'POST', { ids: [id] }); } catch (_) {} }
    console.log(`已清理 ${ids.length} 条`);
  }
  const pass = results.every((r) => r.ok);
  console.log('='.repeat(60));
  console.log(pass ? 'LIVE_LAYOUT_PASS' : 'LIVE_LAYOUT_FAIL');
  if (!pass) process.exitCode = 1;
}
main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
