// End-to-end verify the in-app language switcher (Settings > System).
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const ROOT = path.join(__dirname, '..');
const EXT = ROOT;
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

// Launch with browser UI = English, then switch the app language via the System tab.
const TARGETS = [
  { lang: 'ja',    title: '新規タブ',   shortcuts: 'ショートカット', chip: 'メモ',  langLabel: '言語' },
  { lang: 'zh_TW', title: '新分頁',     shortcuts: '快速入口',   chip: '閃念',  langLabel: '語言' },
  { lang: 'ko',    title: '새 탭',     shortcuts: '바로가기',   chip: '메모',  langLabel: '언어' }
];

async function extId(context) {
  const p = await context.newPage();
  await p.goto('chrome://newtab').catch(() => {});
  await p.waitForTimeout(1000);
  const u = context.pages().map(x => x.url()).find(x => x.startsWith('chrome-extension://'));
  await p.close().catch(() => {});
  return u ? new URL(u).host : null;
}

(async () => {
  let allOk = true;
  const profile = path.join(ROOT, 'artifacts', 'i18n-switch-profile');
  fs.rmSync(profile, { recursive: true, force: true }); fs.mkdirSync(profile, { recursive: true });
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: EDGE, headless: true, acceptDownloads: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--lang=en-US',
      '--no-first-run', '--no-default-browser-check']
  });
  const problems = [];
  try {
    const id = await extId(context);
    if (!id) throw new Error('extension id not found');
    for (const t of TARGETS) {
      // fresh page each iteration; reset stored settings first
      const page = await context.newPage();
      page.on('pageerror', e => problems.push(t.lang + ' pageerror: ' + e.message));
      await page.goto(`chrome-extension://${id}/index.html`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => localStorage.removeItem('newtab_settings'));
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(700);

      // open settings -> System tab -> pick language -> save
      await page.click('#openSettingsBtn');
      await page.waitForTimeout(150);
      await page.click('.settings-tab[data-tab="system"]');
      await page.waitForTimeout(100);
      await page.selectOption('#cfgLang', t.lang);
      await page.click('#saveBlinkoBtn');
      await page.waitForTimeout(900); // save triggers location.reload() on lang change

      // read localized UI after reload
      const a = await page.evaluate(() => ({
        title: document.title,
        shortcuts: (document.querySelector('.section-title span') || {}).textContent || '',
        chip: (document.querySelector('.type-chip[data-type="0"]') || {}).textContent || '',
        langLabel: (() => { const l = document.querySelector('#sec-system .field-row label'); return l ? l.textContent : ''; })(),
        stored: (() => { try { return JSON.parse(localStorage.getItem('newtab_settings') || '{}').lang; } catch (_) { return null; } })()
      }));
      const uiPass = a.title.includes(t.title) && a.shortcuts.includes(t.shortcuts)
        && a.chip.includes(t.chip) && a.langLabel.includes(t.langLabel) && a.stored === t.lang;

      // reopen settings -> System tab -> confirm select reflects stored lang -> export
      await page.click('#openSettingsBtn');
      await page.waitForTimeout(200);
      await page.click('.settings-tab[data-tab="system"]');
      await page.waitForTimeout(100);
      const optVals = await page.$$eval('#cfgLang option', els => els.map(e => e.value));
      const optsOk = ['auto', 'en', 'zh_CN', 'zh_TW', 'ja', 'ko'].every(v => optVals.includes(v));
      const cfgLangVal = await page.$eval('#cfgLang', el => el.value);
      console.log(`[switch->${t.lang}] ${uiPass && optsOk && cfgLangVal === t.lang ? 'PASS' : 'FAIL'} | title="${a.title}" shortcuts="${a.shortcuts}" chip="${a.chip}" langLabel="${a.langLabel}" stored=${a.stored} cfgLang=${cfgLangVal} opts=${optsOk}`);
      if (!(uiPass && optsOk && cfgLangVal === t.lang)) allOk = false;

      // Export backup and confirm it carries settings.lang
      const dlPromise = page.waitForEvent('download', { timeout: 4000 }).catch(() => null);
      await page.click('#exportSitesBtn');
      const download = await dlPromise;
      if (download) {
        const fp = path.join(ROOT, 'artifacts', 'i18n-backup-' + t.lang + '.json');
        await download.saveAs(fp);
        const bk = JSON.parse(fs.readFileSync(fp, 'utf8'));
        const hasLang = bk && bk.settings && bk.settings.lang === t.lang;
        console.log(`   export backup settings.lang=${bk && bk.settings && bk.settings.lang} -> ${hasLang ? 'ok' : 'MISSING'}`);
        if (!hasLang) allOk = false;
        fs.rmSync(fp, { force: true });
      } else {
        console.log('   export download NOT captured'); allOk = false;
      }
      await page.close().catch(() => {});
    }
  } finally {
    await context.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
  }
  if (problems.length) { console.log('PROBLEMS:', problems); allOk = false; }
  console.log('\n=== LANGUAGE SWITCHER RESULT:', allOk ? 'ALL PASS' : 'SOME FAIL', '===');
  process.exit(allOk ? 0 : 1);
})();
