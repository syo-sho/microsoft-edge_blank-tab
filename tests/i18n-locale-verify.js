// Real Edge i18n verification: load the unpacked MV3 extension with different --lang
// and confirm chrome.i18n auto-locale + default_locale=en fallback works.
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EXT = ROOT;
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
if (!fs.existsSync(EDGE)) { console.error('EDGE not found at', EDGE); process.exit(2); }

// expected substrings per browser UI language
const CASES = [
  { lang: 'en-US',  title: 'New Tab',  shortcuts: 'Shortcuts', chip: 'Flash', notConfigured: 'Blinko is not configured' },
  { lang: 'zh-CN',  title: '新标签页', shortcuts: '快捷入口', chip: '闪念', notConfigured: '未配置 Blinko' },
  { lang: 'zh-TW',  title: '新分頁',   shortcuts: '快速入口', chip: '閃念', notConfigured: '尚未設定 Blinko' },
  { lang: 'ja',     title: '新規タブ', shortcuts: 'ショートカット', chip: 'メモ', notConfigured: 'Blinko が未設定' },
  { lang: 'ko',     title: '새 탭',   shortcuts: '바로가기', chip: '메모', notConfigured: 'Blinko가 설정되지' },
  { lang: 'fr',     title: 'New Tab',  shortcuts: 'Shortcuts', chip: 'Flash', notConfigured: 'Blinko is not configured' }, // -> fallback en
];

async function getExtensionId(context) {
  // Primary: opening the newtab override redirects to chrome-extension://<id>/...
  const p1 = await context.newPage();
  await p1.goto('chrome://newtab', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await p1.waitForTimeout(1500);
  const urls = context.pages().map((p) => p.url());
  const extUrl = urls.find((u) => u.startsWith('chrome-extension://'));
  if (extUrl) { try { return new URL(extUrl).host; } catch (_) {} }
  // Fallback: chrome://extensions shadow scan
  const page = await context.newPage();
  await page.goto('chrome://extensions/', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1500);
  const id = await page.evaluate(() => {
    const mgr = document.querySelector('extensions-manager');
    const list = mgr?.shadowRoot?.querySelector('extensions-item-list');
    const items = list?.shadowRoot?.querySelectorAll('extensions-item') || [];
    return items.length ? items[0].id : null;
  }).catch(() => null);
  await page.close().catch(() => {});
  console.log('   (debug) page urls after newtab:', JSON.stringify(urls), '| extId:', id || 'NONE');
  return id;
}

async function runCase(c) {
  const profile = path.join(ROOT, 'artifacts', 'i18n-profile-' + c.lang.replace(/[^a-z]/gi, ''));
  fs.rmSync(profile, { recursive: true, force: true });
  fs.mkdirSync(profile, { recursive: true });
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: EDGE,
    headless: true,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      `--lang=${c.lang}`,
      '--no-first-run', '--no-default-browser-check',
      '--disable-features=msEdgeWelcomePage,msEdgeSigninPromo',
      '--force-color-profile=srgb', '--hide-scrollbars'
    ]
  });
  const problems = [];
  try {
    const id = await getExtensionId(context);
    if (!id) throw new Error('extension id not found');
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
    await page.goto(`chrome-extension://${id}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    const actual = await page.evaluate(() => {
      const sec = document.querySelector('.section-title span');
      const chip = document.querySelector('.type-chip[data-type="0"]');
      const col1 = document.getElementById('blinkoCol1');
      const lockBtn = document.getElementById('lockShortcutsBtn');
      const themeLabel = document.querySelector('#sec-appearance label');
      const addBtnSpan = document.querySelector('#gridContainer .add-btn span');
      return {
        title: document.title,
        shortcuts: sec ? sec.textContent.trim() : null,
        chip: chip ? chip.textContent.trim() : null,
        notConfigured: col1 ? col1.textContent.trim() : null,
        lockBtn: lockBtn ? lockBtn.textContent.trim() : null,
        themeLabel: themeLabel ? themeLabel.textContent.trim() : null,
        addBtn: addBtnSpan ? addBtnSpan.textContent.trim() : null,
        tagOpt: (document.querySelector('#tagFilter option') || {}).textContent || ''
      };
    });

    const checks = [];
    const eq = (name, got, exp) => checks.push({ name, ok: String(got).includes(exp), got, exp });
    eq('title', actual.title, c.title);
    eq('secShortcuts', actual.shortcuts, c.shortcuts);
    eq('typeFlash chip', actual.chip, c.chip);
    eq('notConfigured(dynamic)', actual.notConfigured, c.notConfigured);

    return { lang: c.lang, ok: checks.every((x) => x.ok) && problems.length === 0, checks, actual, problems };
  } finally {
    await context.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

(async () => {
  let allOk = true;
  for (const c of CASES) {
    let r;
    try { r = await runCase(c); }
    catch (e) { console.log(`[${c.lang}] LAUNCH ERROR: ${e.message}`); allOk = false; continue; }
    console.log(`\n[${c.lang}] ${r.ok ? 'PASS' : 'FAIL'}`);
    console.log('  sample:', JSON.stringify(r.actual));
    for (const ck of r.checks) console.log(`   - ${ck.name}: ${ck.ok ? 'ok' : 'MISMATCH'} got="${ck.got}" expected~"${ck.exp}"`);
    if (r.problems.length) { console.log('   ! problems:', r.problems); }
    if (!r.ok) allOk = false;
  }
  console.log('\n=== RESULT:', allOk ? 'ALL PASS' : 'SOME FAIL', '===');
  process.exit(allOk ? 0 : 1);
})();
