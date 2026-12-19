// 真实浏览器全链路验证：待办(类型/内容/数据范围)、图片灯箱关闭、系统标签备份
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = (process.env.BLINKO_URL || '').replace(/\/$/, '');
const TOKEN = process.env.BLINKO_TOKEN || '';
const SHOT = path.join(ROOT, 'artifacts', 'screenshots');
const PROFILE = path.join(ROOT, 'artifacts', 'edge-todo-fix-profile');
const PREFIX = '【E2E-待办修复】';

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

async function main() {
  if (!BASE || !TOKEN) { console.error('缺少 BLINKO_URL / BLINKO_TOKEN'); process.exit(1); }
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  fs.mkdirSync(SHOT, { recursive: true });

  const ids = [];
  // 1) 造三种数据：type=2 待办、type=0 含 - [ ] 内容待办、type=0 普通闪念
  const n1 = await api('/api/v1/note/upsert', 'POST', { content: `${PREFIX}type2待办`, type: 2, attachments: [] });
  const n2 = await api('/api/v1/note/upsert', 'POST', { content: `${PREFIX}内容待办\n- [ ] 买牛奶\n- [x] 已完成`, type: 0, attachments: [] });
  const n3 = await api('/api/v1/note/upsert', 'POST', { content: `${PREFIX}普通闪念`, type: 0, attachments: [] });
  [n1, n2, n3].forEach((r) => { if (r.data && r.data.id) ids.push(r.data.id); });
  log('创建 3 条测试笔记', ids.length === 3, `ids=${JSON.stringify(ids)}`);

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

    // 配置：limit 9，全选类型，dataScope all
    await page.evaluate(({ url, token }) => {
      localStorage.setItem('blinko_config', JSON.stringify({ url, token, user: '', pass: '', limit: 9 }));
      localStorage.setItem('newtab_settings', JSON.stringify({ showAdd: true, dataScope: 'all', showBlinko: true }));
      localStorage.setItem('note_type_filter', JSON.stringify([0, 1, 2]));
    }, { url: BASE, token: TOKEN });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    const cardCount = () => page.locator('.blinko-card').count();
    const cardTexts = () => page.locator('.blinko-card').allTextContents();

    // A) 全选：三条都应显示
    const allCount = await cardCount();
    const allTexts = (await cardTexts()).join(' | ');
    log('全选：3 条测试笔记都显示', allTexts.includes('type2待办') && allTexts.includes('内容待办') && allTexts.includes('普通闪念'),
      `cards=${allCount}`);

    // B) 点掉闪念、笔记，只剩待办（模拟真实点击）
    await page.click('.type-chip[data-type="0"]');
    await page.waitForTimeout(600);
    await page.click('.type-chip[data-type="1"]');
    await page.waitForTimeout(800);
    const todoOnly = (await cardTexts()).join(' | ');
    log('只选待办：显示 type=2 待办笔记', todoOnly.includes('type2待办'),
      `cards=${await cardCount()} active=${JSON.stringify(await page.locator('.type-chip.active').allTextContents())}`);
    log('只选待办：type=0 笔记被过滤（含 - [ ] 的闪念也按闪念算）', !todoOnly.includes('普通闪念') && !todoOnly.includes('内容待办'),
      `cards=${await cardCount()}`);

    // C) 待办 + 闪念 一起选（点击闪念 chip 重新加入）
    await page.click('.type-chip[data-type="0"]');
    await page.waitForTimeout(800);
    const mixed = (await cardTexts()).join(' | ');
    log('待办+闪念一起选：三类都显示', mixed.includes('type2待办') && mixed.includes('内容待办') && mixed.includes('普通闪念'),
      `cards=${await cardCount()}`);

    // D) 勾选内容待办的复选框 → 服务端回写
    const cb = page.locator(`.blinko-card:has-text("${PREFIX}内容待办") .todo-line input[type=checkbox]`).first();
    log('内容待办复选框存在', await cb.count() > 0, `count=${await cb.count()}`);
    if (await cb.count()) {
      const before = await cb.isChecked();
      await cb.click();
      await page.waitForTimeout(1500);
      const list = await api('/api/v1/note/list', 'POST', { page: 1, size: 100, type: -1, isArchived: false, isRecycle: false, tagId: null });
      const arr = Array.isArray(list.data) ? list.data : (list.data?.data || []);
      const cur = arr.find((n) => n.id === Number(ids[1]));
      const nowChecked = String(cur?.content || '').includes('- [x] 买牛奶');
      log('勾选待办回写服务端', nowChecked && before === false, `content=${JSON.stringify(cur?.content)}`);
    }

    // E) 数据范围 = 仅待办（dataScope=todo）
    await page.evaluate(() => {
      localStorage.setItem('note_type_filter', JSON.stringify([0, 1, 2]));
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.dataScope = 'todo';
      localStorage.setItem('newtab_settings', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);
    const scopeTexts = (await cardTexts()).join(' | ');
    log('数据范围=仅待办：显示 type=2 待办', scopeTexts.includes('type2待办') && !scopeTexts.includes('普通闪念'),
      `cards=${await cardCount()} texts=${scopeTexts.slice(0, 120)}`);

    // 恢复 dataScope=all
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.dataScope = 'all';
      localStorage.setItem('newtab_settings', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);

    // F) 图片灯箱：用容器已有的带图笔记（Welcome/Attachment）验证
    const expandBtn = page.locator('.tool-btn[title="展开图片"]').first();
    log('存在带图笔记的展开按钮', await expandBtn.count() > 0, `count=${await expandBtn.count()}`);
    if (await expandBtn.count()) { await expandBtn.click(); await page.waitForTimeout(1500); }
    const thumb = page.locator('.blinko-img').first();
    log('图片附件缩略图存在', await thumb.count() > 0, `count=${await thumb.count()}`);
    if (await thumb.count()) {
      await thumb.click();
      await page.waitForTimeout(1200);
      const lightboxOpen = await page.locator('#imgLightbox.open').count();
      log('点击图片打开灯箱', lightboxOpen === 1, `open=${lightboxOpen}`);
      await page.screenshot({ path: path.join(SHOT, '11-lightbox-open.png') });
      // ESC 关闭
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      log('ESC 关闭灯箱', (await page.locator('#imgLightbox.open').count()) === 0);
      // 再打开 → 点遮罩关闭
      await thumb.click();
      await page.waitForTimeout(800);
      await page.locator('#imgLightbox').click({ position: { x: 10, y: 10 } });
      await page.waitForTimeout(500);
      log('点击遮罩关闭灯箱', (await page.locator('#imgLightbox.open').count()) === 0);
      // 再打开 → 点 × 关闭
      await thumb.click();
      await page.waitForTimeout(800);
      await page.click('#imgLightboxClose');
      await page.waitForTimeout(500);
      log('点击 × 关闭灯箱', (await page.locator('#imgLightbox.open').count()) === 0);
    }

    // G) 系统标签：导出/导入
    await page.click('#openSettingsBtn');
    await page.waitForTimeout(400);
    const sysTab = page.locator('.settings-tab[data-tab="system"]');
    log('设置面板存在"系统"标签', await sysTab.count() === 1);
    await sysTab.click();
    await page.waitForTimeout(300);
    log('导出/导入按钮位于系统标签', await page.locator('#sec-system #exportSitesBtn').count() === 1 &&
      await page.locator('#sec-system #importSitesBtn').count() === 1);
    const exportText = await page.locator('#exportSitesBtn').textContent();
    log('导出按钮已改名为整理备份', exportText.includes('整理备份'), `text=${exportText}`);
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#exportSitesBtn')]);
    const dlPath = await download.path();
    const backup = JSON.parse(fs.readFileSync(dlPath, 'utf8'));
    log('整理备份内容完整', backup.format === 'custom-newtab-backup' && backup.settings && backup.blinkoConfig && Array.isArray(backup.shortcuts) && Array.isArray(backup.typeFilter),
      `keys=${Object.keys(backup).join(',')}`);

    log('无 pageerror / console.error', jsErrors.length === 0, jsErrors.join(' | ') || '无');
  } finally {
    await ctx.close();
    for (const id of ids) { try { await api('/api/v1/note/batch-delete', 'POST', { ids: [id] }); } catch (_) {} }
    console.log(`已清理测试笔记 ${ids.length} 条`);
  }

  const pass = results.every((r) => r.ok);
  console.log('='.repeat(60));
  console.log(pass ? 'LIVE_TODO_FIX_PASS' : 'LIVE_TODO_FIX_FAIL');
  fs.writeFileSync(path.join(SHOT, 'live-todo-fix-results.json'), JSON.stringify(results, null, 2));
  if (!pass) process.exitCode = 1;
}
main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
