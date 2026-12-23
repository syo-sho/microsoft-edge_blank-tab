// 英文版商店截图生成：加载未打包扩展，界面语言强制 en，
// 全量 mock Blinko 数据（英文脱敏示例 + 本地生成的图片附件），复刻既有 14 张商店截图。
// 运行：node tests/store-shots-en.js
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, '..');
const EXT = ROOT;
const SHOT = path.join(ROOT, 'artifacts', 'screenshots');
const PROFILE = path.join(ROOT, 'artifacts', 'edge-store-en-profile');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const results = [];
const jsErrors = [];
function log(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`);
}

// ---------- 最小 PNG 编码器（无第三方依赖）：生成渐变示例图 ----------
const CRC_TABLE = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function makePng(w, h, pixel) {
  const raw = Buffer.alloc(h * (w * 3 + 1));
  let o = 0;
  for (let y = 0; y < h; y++) {
    raw[o++] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y, w, h);
      raw[o++] = r; raw[o++] = g; raw[o++] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}
function gradient(c1, c2) {
  return (x, y, w, h) => {
    const t = (x / w + y / h) / 2;
    return [
      Math.round(c1[0] + (c2[0] - c1[0]) * t),
      Math.round(c1[1] + (c2[1] - c1[1]) * t),
      Math.round(c1[2] + (c2[2] - c1[2]) * t)
    ];
  };
}
const PALETTE = [
  [[214, 166, 149], [106, 91, 109]],
  [[122, 162, 153], [44, 78, 79]],
  [[176, 141, 189], [69, 39, 119]],
  [[240, 178, 122], [124, 75, 123]],
  [[137, 176, 195], [37, 66, 100]]
];
const DEMO_IMAGES = PALETTE.map((pair, i) => makePng(480, 320, gradient(pair[0], pair[1])));
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64'
);

// ---------- 英文脱敏示例数据 ----------
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const H = 3600 * 1000, D = 86400 * 1000;

const DEMO3 = [
  {
    id: 101, type: 0,
    content: '#Welcome to Flash Notes\n\nDemo content for the store listing, fully sanitized and free of real data.\n\nSupports #tags and Markdown links:\n- [ ] Sample task\n- [x] Completed task',
    createdAt: iso(3 * H), tags: [{ name: 'demo' }], isTop: true,
    comments: [{ author: 'Demo User', content: 'This is a sample comment.' }]
  },
  {
    id: 102, type: 1,
    content: '#Shortcuts\n\nAdd your favorite websites to the new tab page and reach them with one click.',
    createdAt: iso(2 * D), tags: [{ name: 'tips' }], comments: []
  },
  {
    id: 103, type: 2,
    content: '#Dark mode\n\nThe color scheme follows your system appearance automatically, or pick a theme manually in settings.\n- [ ] Try the dark theme',
    createdAt: iso(5 * D), tags: [{ name: 'demo' }], comments: []
  }
];

const imgAtt = (i) => ({ url: `/files/demo/photo-${i}.png`, type: 'image/png' });
const DEMO8 = [
  {
    id: 201, type: 0,
    content: '#Daily snapshot\n\nA note with image attachments. Click the ▾ button to expand the gallery, then click any photo to open it full-size.',
    createdAt: iso(10 * 60 * 1000), tags: [{ name: 'demo' }],
    attachments: [imgAtt(1), imgAtt(2), imgAtt(3), imgAtt(4), imgAtt(5)], comments: []
  },
  {
    id: 202, type: 1,
    content: '#Welcome to Blinko\n\nThis extension shows your self-hosted Blinko notes right on the new tab page.',
    createdAt: iso(1 * D), tags: [{ name: 'demo' }, { name: 'tips' }], comments: [{ author: 'Demo User', content: 'Works great.' }]
  },
  {
    id: 203, type: 2,
    content: '#Groceries\n- [ ] Buy milk\n- [ ] Roast coffee beans\n- [x] Book a dentist visit',
    createdAt: iso(2 * H), tags: [{ name: 'tips' }], comments: []
  },
  {
    id: 204, type: 0,
    content: 'Drag shortcuts to reorder them; lock the grid to prevent accidental edits.',
    createdAt: iso(2 * D), tags: [{ name: 'tips' }], comments: []
  },
  {
    id: 205, type: 1,
    content: '#Markdown support\n\n- Safe links are clickable\n- To-do checkboxes sync back to the server\n- Relative times keep the feed fresh',
    createdAt: iso(3 * D), tags: [{ name: 'demo' }], comments: []
  },
  {
    id: 206, type: 0,
    content: 'Quick post a thought from the new tab page with Ctrl+Enter. #demo',
    createdAt: iso(4 * D), tags: [{ name: 'demo' }], comments: []
  },
  {
    id: 207, type: 2,
    content: '#Release checklist\n- [x] Run unit tests\n- [ ] Update store listing\n- [ ] Tag v2.2.0',
    createdAt: iso(5 * D), isTop: true, tags: [{ name: 'tips' }], comments: []
  },
  {
    id: 208, type: 1,
    content: '#Auto refresh\n\nSet a refresh interval and your notes stay up to date without touching a button.',
    createdAt: iso(6 * D), tags: [], comments: []
  }
];

let NOTES = DEMO3;

async function mockBlinko(page) {
  await page.route('**/demo.blinko.local/**', (route) => {
    const url = route.request().url();
    if (url.includes('/auth/login')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ token: 'demo-token' }) });
    }
    if (url.includes('/note/list')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: NOTES }) });
    }
    if (url.includes('/tags/list')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ name: 'demo' }, { name: 'tips' }]) });
    }
    if (url.includes('/note/upsert') || url.includes('/note/batch-')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: {} }) });
    }
    const m = url.match(/photo-(\d+)\.png/);
    if (m) {
      const buf = DEMO_IMAGES[(Number(m[1]) - 1) % DEMO_IMAGES.length];
      return route.fulfill({ status: 200, contentType: 'image/png', body: buf });
    }
    return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1PX });
  });
}

function attachDiagnostics(page) {
  page.on('pageerror', (e) => jsErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|net::ERR|Failed to load resource/i.test(m.text())) {
      jsErrors.push(`console.error: ${m.text()}`);
    }
  });
}

async function findExtensionPage(context) {
  const page = await context.newPage();
  await page.goto('chrome://newtab', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1500);
  for (const p of context.pages()) if (p.url().startsWith('chrome-extension://')) return p;
  throw new Error('扩展页面未出现（newtab 未接管）');
}

const setSettings = (page, patch) => page.evaluate((p) => {
  const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
  localStorage.setItem('newtab_settings', JSON.stringify({ ...s, lang: 'en', ...p }));
}, patch);

async function assertEnglishUI(page, scene) {
  const bodyText = await page.evaluate(() => document.body.innerText);
  const hasPlaceholder = /\$[A-Za-z0-9]+\$|\$1/.test(bodyText);
  const hasCJK = /[\u4e00-\u9fff]/.test(bodyText.replace(/[📥🗑⚙️▾▴＋]/g, ''));
  log(`${scene}: 无未替换占位符`, !hasPlaceholder, hasPlaceholder ? '存在 $ 占位符' : 'ok');
  log(`${scene}: 界面无中文残留`, !hasCJK, hasCJK ? (bodyText.match(/[\u4e00-\u9fff]{2,}/g) || []).slice(0, 5).join(',') : 'ok');
}

async function main() {
  fs.mkdirSync(SHOT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });

  const context = await chromium.launchPersistentContext(PROFILE, {
    executablePath: EDGE,
    headless: true,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--no-first-run', '--no-default-browser-check',
      '--disable-features=msEdgeWelcomePage,msEdgeSigninPromo',
      '--force-color-profile=srgb', '--hide-scrollbars',
      '--lang=en-US', '--accept-lang=en-US,en'
    ],
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1
  });

  try {
    const page = await findExtensionPage(context);
    attachDiagnostics(page);
    await mockBlinko(page);
    await page.route('**/s2/favicons**', (r) => r.abort('failed'));
    console.log(`INFO: ext url = ${page.url()}`);

    // 全局强制英文界面，重载生效
    await setSettings(page, { theme: 'auto' });

    // ---------- 01-popup.png：主视图（未配置状态） ----------
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    const scCount = await page.locator('#gridContainer .shortcut-card:not(.add-btn)').count();
    const phText = await page.evaluate(() => document.body.innerText);
    log('01: 快捷卡片=3（默认站点）', scCount === 3, `cards=${scCount}`);
    log('01: 显示英文“未配置”提示', phText.includes('Blinko is not configured'), '');
    await assertEnglishUI(page, '01');
    await page.screenshot({ path: path.join(SHOT, '01-popup.png') });

    // ---------- 02-options.png：设置面板（Blinko 标签） ----------
    await page.click('#openSettingsBtn');
    await page.waitForTimeout(300);
    await page.click('.settings-tab[data-tab="blinko"]');
    await page.waitForTimeout(200);
    await page.fill('#blinkoUrl', 'https://demo.blinko.local');
    await page.fill('#blinkoUser', 'Demo User');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOT, '02-options.png') });
    await page.click('#cancelBlinkoBtn');
    log('02: 设置面板 Blinko 标签已截', true, '');

    // ---------- 03-feature-active.png：3 条英文脱敏闪念 ----------
    NOTES = DEMO3;
    await page.evaluate(() => {
      localStorage.setItem('blinko_config', JSON.stringify({ url: 'https://demo.blinko.local', token: 'demo-token', user: '', pass: '', limit: 6 }));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const cards3 = await page.locator('.blinko-card').count();
    const times3 = await page.locator('.blinko-time').allTextContents();
    const chips3 = await page.locator('.type-chip.active').allTextContents();
    log('03: 闪念卡片=3', cards3 === 3, `cards=${cards3}`);
    log('03: 相对时间为英文', times3.every((t) => /ago|Just now|Yesterday/i.test(t)) && times3.length === 3, JSON.stringify(times3));
    log('03: 类型 chip 为英文', chips3.sort().join(',') === 'Flash,Note,To-do', JSON.stringify(chips3));
    await assertEnglishUI(page, '03');
    await page.screenshot({ path: path.join(SHOT, '03-feature-active.png') });

    // ---------- 09-type-filter.png：只保留 Note ----------
    await page.click('.type-chip[data-type="0"]');
    await page.waitForTimeout(300);
    await page.click('.type-chip[data-type="2"]');
    await page.waitForTimeout(600);
    const cards9 = await page.locator('.blinko-card').count();
    const active9 = await page.locator('.type-chip.active').allTextContents();
    log('09: 仅选 Note 时卡片=1', cards9 === 1 && active9.join() === 'Note', `cards=${cards9} active=${JSON.stringify(active9)}`);
    await page.screenshot({ path: path.join(SHOT, '09-type-filter.png') });
    await page.click('.type-chip[data-type="0"]');
    await page.waitForTimeout(300);
    await page.click('.type-chip[data-type="2"]');
    await page.waitForTimeout(500);

    // ---------- 08-quick-post-fixed.png：快速发布输入区（局部裁剪） ----------
    await page.click('#quickToggleBtn');
    await page.waitForTimeout(250);
    await page.fill('#quickInput', 'Store demo: a quick thought #demo');
    await page.waitForTimeout(200);
    const wrapBox = await page.locator('#quickInputWrap').boundingBox();
    log('08: 输入区宽度≈容器 1080', !!wrapBox && wrapBox.width > 1000, wrapBox ? `w=${Math.round(wrapBox.width)} h=${Math.round(wrapBox.height)}` : 'n/a');
    await page.screenshot({ path: path.join(SHOT, '08-quick-post-fixed.png'), clip: wrapBox });
    await page.click('#quickCancelBtn');

    // ---------- 04-add-shortcut.png：添加快捷网页弹窗 ----------
    await page.click('#gridContainer .add-btn');
    await page.waitForTimeout(250);
    await page.fill('#siteName', 'Example Site');
    await page.fill('#siteUrl', 'https://example.com');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOT, '04-add-shortcut.png') });
    await page.click('#cancelSiteBtn');

    // ---------- 05-dark-mode.png：深色模式 ----------
    await setSettings(page, { theme: 'dark' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    const theme5 = await page.getAttribute('body', 'data-theme');
    log('05: 深色模式生效', theme5 === 'dark', `data-theme=${theme5}`);
    await page.screenshot({ path: path.join(SHOT, '05-dark-mode.png') });
    await setSettings(page, { theme: 'auto' });

    // ---------- 06-live-real-data.png：8 条英文数据渲染 ----------
    NOTES = DEMO8;
    await page.evaluate(() => {
      localStorage.setItem('blinko_config', JSON.stringify({ url: 'https://demo.blinko.local', token: 'demo-token', user: '', pass: '', limit: 8 }));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    const cards6 = await page.locator('.blinko-card').count();
    const titles6 = await page.locator('.blinko-title').allTextContents();
    log('06: 8 条卡片渲染', cards6 === 8, `cards=${cards6}`);
    log('06: 标题从 # 首行提取', titles6.includes('Welcome to Blinko') && titles6.includes('Daily snapshot'), JSON.stringify(titles6.slice(0, 4)));
    await assertEnglishUI(page, '06');
    await page.screenshot({ path: path.join(SHOT, '06-live-real-data.png') });

    // ---------- 07-live-images-expanded.png：图片附件展开 ----------
    const expandBtn = page.locator('.tool-btn[title="Expand images"]').first();
    log('07: 存在展开图片按钮', (await expandBtn.count()) > 0, `count=${await page.locator('.tool-btn[title="Expand images"]').count()}`);
    await expandBtn.click();
    await page.waitForTimeout(2000);
    const imgs7 = await page.locator('.blinko-images img').all();
    let blob7 = 0;
    for (const el of imgs7) {
      const src = await el.getAttribute('src');
      if (src && src.startsWith('blob:')) blob7++;
    }
    const disp7 = await page.locator('.blinko-images').first().evaluate((el) => getComputedStyle(el).display);
    log('07: 5 张图片附件加载为 blob', blob7 === 5 && disp7 === 'flex', `imgs=${imgs7.length} blob=${blob7} display=${disp7}`);
    await page.screenshot({ path: path.join(SHOT, '07-live-images-expanded.png') });

    // ---------- 11-lightbox-open.png：灯箱大图 ----------
    await page.locator('.blinko-img').first().click();
    await page.waitForTimeout(800);
    const lbOpen = await page.locator('#imgLightbox.open').count();
    log('11: 灯箱打开', lbOpen === 1, `open=${lbOpen}`);
    await page.screenshot({ path: path.join(SHOT, '11-lightbox-open.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    log('11: ESC 关闭灯箱', (await page.locator('#imgLightbox.open').count()) === 0, '');

    // ---------- 10-live-todo-filter.png：仅待办筛选 ----------
    await page.evaluate(() => localStorage.setItem('note_type_filter', JSON.stringify([2])));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const cards10 = await page.locator('.blinko-card').count();
    const active10 = await page.locator('.type-chip.active').allTextContents();
    const todoCbs10 = await page.locator('.todo-line input[type=checkbox]').count();
    log('10: 仅待办：显示 type=2 卡片且含复选框', cards10 === 2 && active10.join() === 'To-do' && todoCbs10 >= 3, `cards=${cards10} active=${JSON.stringify(active10)} cb=${todoCbs10}`);
    await page.screenshot({ path: path.join(SHOT, '10-live-todo-filter.png') });

    // ---------- 12-type-badges.png：三种类型徽标 ----------
    NOTES = DEMO3;
    await page.evaluate(() => localStorage.setItem('note_type_filter', JSON.stringify([0, 1, 2])));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const badges12 = await page.locator('.blinko-card .type-badge, .blinko-card [class*=badge]').count();
    log('12: 三种类型徽标渲染（闪念/笔记/待办色条）', (await page.locator('.blinko-card').count()) === 3, `badgeEls=${badges12}`);
    await page.screenshot({ path: path.join(SHOT, '12-type-badges.png') });

    // ---------- 13-blinko-4cols.png：4 列布局（1400x900） ----------
    await page.setViewportSize({ width: 1400, height: 900 });
    NOTES = DEMO8;
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.blinkoCols = 4; s.limit = 8;
      localStorage.setItem('newtab_settings', JSON.stringify({ ...s, lang: 'en' }));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1800);
    const colInfo = await page.evaluate(() => {
      const wrap = document.querySelector('.blinko-columns');
      return { count: wrap.children.length, perCol: [...wrap.children].map((c) => c.querySelectorAll('.blinko-card').length) };
    });
    log('13: 4 列布局每列均有卡片', colInfo.count === 4 && colInfo.perCol.every((n) => n >= 1), JSON.stringify(colInfo));
    await page.screenshot({ path: path.join(SHOT, '13-blinko-4cols.png') });

    // ---------- 14-settings-shortcuts-tab.png：设置“快捷入口”标签 ----------
    await page.click('#openSettingsBtn');
    await page.waitForTimeout(300);
    await page.click('.settings-tab[data-tab="shortcuts"]');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOT, '14-settings-shortcuts-tab.png') });
    log('14: 快捷入口标签已截', true, '');

    log('无 pageerror / console.error', jsErrors.length === 0, jsErrors.slice(0, 3).join(' | ') || 'clean');
  } finally {
    await context.close();
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }

  const fails = results.filter((r) => !r.ok);
  console.log('='.repeat(60));
  console.log(fails.length === 0 ? 'STORE_SHOTS_EN_PASS' : `STORE_SHOTS_EN_FAIL (${fails.length})`);
  if (fails.length) process.exitCode = 1;
}

main().catch((e) => { console.error('FATAL:', e.message); process.exit(1); });
