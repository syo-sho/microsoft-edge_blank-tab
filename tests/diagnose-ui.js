// 真实浏览器 + 真实容器 UI 诊断：归档图标、待办卡片、类型筛选表现
// 运行：BLINKO_URL=... BLINKO_TOKEN=... node tests/diagnose-ui.js
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = (process.env.BLINKO_URL || '').replace(/\/$/, '');
const TOKEN = process.env.BLINKO_TOKEN || '';
const SHOT = path.join(ROOT, 'artifacts', 'screenshots');
const PROFILE = path.join(ROOT, 'artifacts', 'edge-diagnose-profile');

async function main() {
  if (!BASE || !TOKEN) { console.error('缺少 BLINKO_URL / BLINKO_TOKEN'); process.exit(1); }
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  fs.mkdirSync(SHOT, { recursive: true });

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

    // 全选类型 + limit=9，加载真实数据
    await page.evaluate(({ url, token }) => {
      localStorage.setItem('blinko_config', JSON.stringify({ url, token, user: '', pass: '', limit: 9 }));
      localStorage.setItem('note_type_filter', JSON.stringify([0, 1, 2]));
    }, { url: BASE, token: TOKEN });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    const cardCount = await page.locator('.blinko-card').count();
    console.log(`卡片总数=${cardCount}`);
    console.log('每张卡片: class / 归档按钮符号 / 标题');
    const cards = await page.locator('.blinko-card').evaluateAll((els) => els.map((el) => ({
      cls: el.className,
      archiveBtn: [...el.querySelectorAll('.tool-btn')].map((b) => `${b.textContent}(${b.title})`),
      title: el.querySelector('.blinko-title')?.textContent || '',
      hasTodoCheckbox: el.querySelectorAll('.todo-line input[type=checkbox]').length
    })));
    cards.forEach((c, i) => console.log(`  [${i}] ${c.cls} | 按钮=${JSON.stringify(c.archiveBtn)} | 待办框=${c.hasTodoCheckbox} | 标题=${c.title}`));

    await page.screenshot({ path: path.join(SHOT, 'diag-01-all-types.png') });

    // 只选"待办"
    await page.evaluate(() => {
      localStorage.setItem('note_type_filter', JSON.stringify([2]));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    const todoOnly = await page.locator('.blinko-card').count();
    console.log(`只选"待办"：卡片数=${todoOnly}`);
    await page.screenshot({ path: path.join(SHOT, 'diag-02-todo-only.png') });
  } finally {
    await ctx.close();
  }
}
main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
