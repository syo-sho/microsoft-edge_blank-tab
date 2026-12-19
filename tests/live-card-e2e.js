// 真实浏览器 + 真实容器 E2E：归档图标、待办筛选、删除按钮条件、完整备份导入导出
// 运行：BLINKO_URL=... BLINKO_TOKEN=... node tests/live-card-e2e.js
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = (process.env.BLINKO_URL || '').replace(/\/$/, '');
const TOKEN = process.env.BLINKO_TOKEN || '';
const SHOT = path.join(ROOT, 'artifacts', 'screenshots');
const PROFILE = path.join(ROOT, 'artifacts', 'edge-live-card-profile');
const PREFIX = '【E2E-可删除】';

const results = [];
const jsErrors = [];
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
function unwrap(d) { return Array.isArray(d) ? d : (d.data || d.list || d.result || []); }

async function main() {
  if (!BASE || !TOKEN) { console.error('缺少 BLINKO_URL / BLINKO_TOKEN'); process.exit(1); }
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  fs.mkdirSync(SHOT, { recursive: true });

  const createdIds = [];
  console.log(`TARGET: ${BASE}`);
  console.log('='.repeat(60));

  // 1) 造测试数据：一条真待办(type=2，Blinko NoteType.TODO，内容含待办项)，一条普通闪念(type=0)
  try {
    const todo = await api('/api/v1/note/upsert', 'POST', {
      content: `${PREFIX}待办项笔记\n- [ ] 买牛奶\n- [x] 已完成事项`, type: 2, attachments: []
    });
    if (todo.ok && todo.data && todo.data.id) createdIds.push(todo.data.id);
    const plain = await api('/api/v1/note/upsert', 'POST', {
      content: `${PREFIX}普通闪念`, type: 0, attachments: []
    });
    if (plain.ok && plain.data && plain.data.id) createdIds.push(plain.data.id);
    log('创建测试笔记', createdIds.length === 2, `ids=${JSON.stringify(createdIds)}`);
  } catch (e) { log('创建测试笔记', false, e.message); }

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
    page.on('pageerror', (e) => jsErrors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/favicon|net::ERR|Failed to load resource/i.test(m.text())) {
        jsErrors.push(`console.error: ${m.text()}`);
      }
    });
    await page.route('**/s2/favicons**', (r) => r.abort('failed'));

    // 配置：limit=9，默认设置
    await page.evaluate(({ url, token }) => {
      localStorage.setItem('blinko_config', JSON.stringify({ url, token, user: '', pass: '', limit: 9 }));
      localStorage.setItem('newtab_settings', JSON.stringify({ showAdd: true }));
      localStorage.setItem('note_type_filter', JSON.stringify([0, 1, 2]));
    }, { url: BASE, token: TOKEN });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    // 2) 归档图标
    const archiveBtns = await page.locator('.tool-btn[title="归档"]').allTextContents();
    log('归档图标渲染为 📥', archiveBtns.length > 0 && archiveBtns.every((t) => t === '📥'), `按钮数=${archiveBtns.length} 样例=${JSON.stringify(archiveBtns.slice(0, 2))}`);

    // 3) 待办项复选框渲染（真待办笔记应渲染 - [ ] 复选框）
    const todoCheckboxCount = await page.locator('.todo-line input[type=checkbox]').count();
    log('待办笔记复选框渲染', todoCheckboxCount >= 1, `复选框数=${todoCheckboxCount}`);

    // 4) 只选待办：应显示含 - [ ] 的待办笔记
    await page.evaluate(() => localStorage.setItem('note_type_filter', JSON.stringify([2])));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    const todoCards = await page.locator('.blinko-card').count();
    log('只选待办：显示待办笔记', todoCards >= 1, `卡片数=${todoCards}`);
    await page.screenshot({ path: path.join(SHOT, '10-live-todo-filter.png') });

    // 5) 待办 + 闪念一起选：两种都能显示
    await page.evaluate(() => localStorage.setItem('note_type_filter', JSON.stringify([0, 2])));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    const mixCards = await page.locator('.blinko-card').count();
    log('待办+闪念一起选：卡片数≥只选待办', mixCards >= todoCards, `卡片数=${mixCards}`);

    // 6) 关闭添加框：删除叉叉应消失
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.showAdd = false;
      localStorage.setItem('newtab_settings', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const delCount = await page.locator('#gridContainer .delete-btn').count();
    const addCount = await page.locator('#gridContainer .add-btn').count();
    log('关闭添加框后删除叉叉消失', delCount === 0 && addCount === 0, `删除按钮=${delCount} 添加按钮=${addCount}`);

    // 7) 导出备份：拦截下载，读取内容
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.showAdd = true; s.theme = 'dark';
      localStorage.setItem('newtab_settings', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    // 导出/导入按钮在"系统"设置面板内，需先打开设置面板并切到"系统"标签
    await page.click('#openSettingsBtn');
    await page.waitForTimeout(300);
    await page.click('.settings-tab[data-tab="system"]');
    await page.waitForTimeout(300);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#exportSitesBtn')
    ]);
    const dlPath = await download.path();
    const backup = JSON.parse(fs.readFileSync(dlPath, 'utf8'));
    log('导出备份含全部设置', backup.format === 'custom-newtab-backup' &&
      backup.settings && backup.settings.theme === 'dark' &&
      backup.blinkoConfig && backup.blinkoConfig.token === TOKEN &&
      Array.isArray(backup.shortcuts) && Array.isArray(backup.typeFilter),
    `keys=${Object.keys(backup).join(',')} theme=${backup.settings?.theme} typeFilter=${JSON.stringify(backup.typeFilter)}`);
    log('备份不含密码', !backup.blinkoConfig || backup.blinkoConfig.pass === '', `pass=${backup.blinkoConfig?.pass}`);

    // 8) 快捷方式打开方式设置：切回"快捷入口"标签再改，改成当前标签页(_self)应生效
    await page.click('.settings-tab[data-tab="shortcuts"]');
    await page.waitForTimeout(300);
    await page.selectOption('#cfgOpenTarget', '_self');
    await page.click('#saveBlinkoBtn');
    await page.waitForTimeout(800);
    const targets = await page.locator('#gridContainer .shortcut-card:not(.add-btn)').evaluateAll(
      (els) => els.map((e) => e.getAttribute('target'))
    );
    log('打开方式设置可改且生效(当前标签页)', targets.length > 0 && targets.every((t) => t === '_self'),
      `targets=${JSON.stringify(targets)}`);
    // 恢复默认新标签页
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.openTarget = '_blank';
      localStorage.setItem('newtab_settings', JSON.stringify(s));
    });

    // 9) 无 JS 错误
    log('无 pageerror / console.error', jsErrors.length === 0, jsErrors.join(' | ') || '无');
  } finally {
    await ctx.close();
    // 清理测试数据
    for (const id of createdIds) {
      try { await api('/api/v1/note/batch-delete', 'POST', { ids: [id] }); } catch (_) {}
    }
    console.log(`已清理测试笔记: ${createdIds.length} 条`);
  }

  const pass = results.every((r) => r.ok);
  console.log('='.repeat(60));
  console.log(pass ? 'LIVE_CARD_E2E_PASS' : 'LIVE_CARD_E2E_FAIL');
  fs.writeFileSync(path.join(SHOT, 'live-card-e2e-results.json'), JSON.stringify(results, null, 2));
  if (!pass) process.exitCode = 1;
}
main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
