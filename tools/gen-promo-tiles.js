// 生成 Microsoft Edge 商店用促销磁贴（小 440x280 / 大 1400x560）
// 用 Playwright + 系统 Edge 截图，保证文字清晰、尺寸精确。
// 运行：node tools/gen-promo-tiles.js [--lang=en|zh]（默认 en，与商店英文素材一致）
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'artifacts', 'promo');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const LANG = ((process.argv.find((a) => a.startsWith('--lang=')) || '--lang=en').split('=')[1] || 'en').toLowerCase();

// 文案字典：术语与 _locales 保持一致（Flash/Note/To-do、Flashes、Shortcuts）
const COPY = {
  zh: {
    fontFirst: '"Microsoft YaHei", "PingFang SC"',
    badge: 'MICROSOFT EDGE 扩展',
    brand: '自定义新标签页',
    smallHead1: '常用网址 &amp; 闪念', smallHead2: '一屏掌控',
    smallSub: '快捷入口 · Blinko 闪念 · 三种主题',
    smallChips: ['⚡ 闪念速记', '🔒 锁定防误删', '🎨 自由定制'],
    title1: '新标签页，', title2: '从此<em>井井有条</em>',
    desc: '把常用网址和你的想法放在同一屏。<br>快捷入口、Blinko 闪念、待办与笔记，随开随用。',
    features: ['🔗', '常用网址快捷入口', '⚡', 'Blinko 闪念速记', '🎨', '三种主题随心换', '🔒', '一键锁定防误删'],
    mockDate: '2026年12月20日 周日',
    lblShortcuts: '快捷入口', lblFlashes: '闪念', addLabel: '添加',
    tags: ['笔记', '闪念', '待办']
  },
  en: {
    fontFirst: '"Segoe UI"',
    badge: 'MICROSOFT EDGE EXTENSION',
    brand: 'Custom New Tab',
    smallHead1: 'Your sites &amp; flashes', smallHead2: 'in one view',
    smallSub: 'Quick shortcuts · Blinko Flashes · 3 themes',
    smallChips: ['⚡ Flash notes', '🔒 Lock guard', '🎨 Your themes'],
    title1: 'A new tab,', title2: 'finally <em>organized</em>',
    desc: 'Favorite sites and passing thoughts on one screen.<br>Shortcuts, Blinko Flashes, to-dos and notes — ready when you open a tab.',
    features: ['🔗', 'Favorite shortcuts', '⚡', 'Blinko flash capture', '🎨', 'Three themes to match', '🔒', 'One-click lock guard'],
    mockDate: '12/20/2026 Sun',
    lblShortcuts: 'Shortcuts', lblFlashes: 'Flashes', addLabel: 'Add',
    tags: ['Note', 'Flash', 'To-do']
  }
};
const T = COPY[LANG] || COPY.en;

// 扩展图标：蓝色圆角方块 + 四个白色圆角块（复刻 icons/icon128.png）
const ICON_SVG = `<svg width="100%" height="100%" viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg">
  <rect width="128" height="128" rx="30" fill="#4A90D9"/>
  <rect x="30" y="30" width="28" height="28" rx="7" fill="#fff"/>
  <rect x="70" y="30" width="28" height="28" rx="7" fill="#fff"/>
  <rect x="30" y="70" width="28" height="28" rx="7" fill="#fff"/>
  <rect x="70" y="70" width="28" height="28" rx="7" fill="#fff"/>
</svg>`;

const COMMON_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; }
  body {
    font-family: ${T.fontFirst}, "Microsoft YaHei", "PingFang SC", sans-serif;
    background: linear-gradient(135deg, #eef3fb 0%, #f3eefb 55%, #fdf1f4 100%);
    color: #2b2f3a; overflow: hidden; position: relative;
  }
  body::before {
    content: ''; position: absolute; width: 520px; height: 520px; border-radius: 50%;
    background: radial-gradient(circle, rgba(74,144,217,.16), rgba(74,144,217,0) 70%);
    top: -220px; right: -120px;
  }
  body::after {
    content: ''; position: absolute; width: 420px; height: 420px; border-radius: 50%;
    background: radial-gradient(circle, rgba(150,110,210,.14), rgba(150,110,210,0) 70%);
    bottom: -200px; left: -100px;
  }
  .wrap { position: relative; z-index: 2; width: 100%; height: 100%; }
  .icon { display: block; }
  .badge {
    display: inline-flex; align-items: center; gap: 7px;
    background: rgba(255,255,255,.75); border: 1px solid rgba(74,144,217,.25);
    border-radius: 999px; padding: 5px 13px; color: #3a6ea5; font-weight: 600;
    letter-spacing: .5px;
  }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: #4A90D9; }
`;

// ---------- 小促销磁贴 440x280 ----------
const SMALL_HTML = `<!doctype html><meta charset="utf-8"><style>
${COMMON_CSS}
  .wrap { padding: 26px 28px; display: flex; flex-direction: column; }
  .top { display: flex; align-items: center; gap: 13px; }
  .top .icon { width: 54px; height: 54px; filter: drop-shadow(0 6px 12px rgba(74,144,217,.28)); }
  .brand { font-size: 21px; font-weight: 800; letter-spacing: .5px; color: #243b53; }
  .brand small { display:block; font-size: 11px; font-weight: 600; color:#8a94a6; letter-spacing: 2px; margin-top:3px; }
  .headline { margin-top: 20px; font-size: 27px; font-weight: 800; line-height: 1.35; color:#1f2d3d; }
  .headline em { font-style: normal; color: #4A90D9; }
  .sub { margin-top: 9px; font-size: 13px; color: #6b7688; line-height: 1.5; }
  .chips { margin-top: auto; display: flex; gap: 8px; }
  .chip { background:#fff; border:1px solid #e4e9f2; border-radius: 9px; padding: 7px 11px; font-size: 12px; font-weight:600; color:#4a5568; box-shadow: 0 3px 8px rgba(60,80,120,.06); white-space: nowrap; }
  .chip b { color:#4A90D9; }
</style><div class="wrap">
  <div class="top">
    <span class="icon">${ICON_SVG}</span>
    <div class="brand">${T.brand}<small>EDGE ADD-ONS</small></div>
  </div>
  <div class="headline">${T.smallHead1}<br><em>${T.smallHead2}</em></div>
  <div class="sub">${T.smallSub}</div>
  <div class="chips">
    <span class="chip">${T.smallChips[0]}</span>
    <span class="chip">${T.smallChips[1]}</span>
    <span class="chip">${T.smallChips[2]}</span>
  </div>
</div>`;

// ---------- 大型促销磁贴 1400x560 ----------
const LARGE_HTML = `<!doctype html><meta charset="utf-8"><style>
${COMMON_CSS}
  .wrap { display: flex; align-items: center; padding: 0 72px; }
  .left { width: 46%; position: relative; z-index: 3; }
  .badge { font-size: 13px; }
  .title { margin-top: 22px; font-size: 52px; font-weight: 800; line-height: 1.18; color:#1f2d3d; letter-spacing: .5px; }
  .title em { font-style: normal; color:#4A90D9; }
  .desc { margin-top: 18px; font-size: 18px; color:#667185; line-height: 1.65; max-width: 540px; }
  .features { margin-top: 28px; display: grid; grid-template-columns: 1fr 1fr; gap: 14px 26px; max-width: 560px; }
  .feature { display:flex; align-items:center; gap:11px; font-size:16px; font-weight:600; color:#3c4759; white-space: nowrap; }
  .fi { width:34px; height:34px; border-radius:10px; background:#fff; border:1px solid #e4e9f2; display:flex; align-items:center; justify-content:center; font-size:17px; box-shadow:0 3px 8px rgba(60,80,120,.06); flex:none; }
  .right { width: 54%; position: relative; height: 100%; display:flex; align-items:center; justify-content:flex-end; }
  .mock {
    width: 600px; background: rgba(255,255,255,.9); border:1px solid rgba(255,255,255,.9);
    border-radius: 20px; padding: 26px 28px; box-shadow: 0 24px 60px rgba(60,80,130,.18);
    transform: rotate(-1.5deg);
  }
  .mock-hd { display:flex; align-items:center; justify-content:space-between; margin-bottom:18px; }
  .mock-clock { font-size:26px; font-weight:300; color:#3a4a5e; }
  .mock-clock span{ font-size:14px; color:#9aa5b5; }
  .mock-date{ font-size:12px; color:#9aa5b5; }
  .mk-label{ font-size:12px; font-weight:600; color:#8a94a6; margin:4px 0 10px; }
  .mk-grid{ display:flex; gap:12px; margin-bottom:20px; }
  .mk-site{ flex:1; height:74px; border-radius:12px; border:1px solid #eef1f6; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; font-size:11px; color:#6b7688; }
  .mk-fav{ width:28px; height:28px; border-radius:9px; display:flex; align-items:center; justify-content:center; color:#fff; font-weight:700; font-size:13px; }
  .mk-cards{ display:flex; gap:12px; }
  .mk-card{ flex:1; border-radius:12px; padding:13px 14px; border:1px solid #eef1f6; border-left-width:4px; background:#fff; }
  .mk-card.b{ border-left-color:#4A90D9; }
  .mk-card.y{ border-left-color:#e0a83a; }
  .mk-card.g{ border-left-color:#4aa06d; }
  .mk-tag{ display:inline-block; font-size:10px; font-weight:700; padding:2px 7px; border-radius:5px; margin-bottom:7px; }
  .mk-tag.b{ background:#e8f1fb; color:#3a6ea5; } .mk-tag.y{ background:#fbf2dc; color:#a67c1a; } .mk-tag.g{ background:#e6f4ec; color:#2f7a52; }
  .mk-line{ height:7px; border-radius:4px; background:#eef1f6; margin:6px 0; }
  .mk-line.s{ width:70%; }
</style><div class="wrap">
  <div class="left">
    <span class="badge"><span class="dot"></span> ${T.badge}</span>
    <div class="title">${T.title1}<br>${T.title2}</div>
    <div class="desc">${T.desc}</div>
    <div class="features">
      <div class="feature"><span class="fi">${T.features[0]}</span>${T.features[1]}</div>
      <div class="feature"><span class="fi">${T.features[2]}</span>${T.features[3]}</div>
      <div class="feature"><span class="fi">${T.features[4]}</span>${T.features[5]}</div>
      <div class="feature"><span class="fi">${T.features[6]}</span>${T.features[7]}</div>
    </div>
  </div>
  <div class="right">
    <div class="mock">
      <div class="mock-hd"><div class="mock-clock">10:24 <span>:36</span></div><div class="mock-date">${T.mockDate}</div></div>
      <div class="mk-label">${T.lblShortcuts}</div>
      <div class="mk-grid">
        <div class="mk-site"><span class="mk-fav" style="background:#7b8794">B</span>Bilibili</div>
        <div class="mk-site"><span class="mk-fav" style="background:#6a8f6e">G</span>GitHub</div>
        <div class="mk-site"><span class="mk-fav" style="background:#8a7fa8">V</span>V2EX</div>
        <div class="mk-site"><span class="mk-fav" style="background:#dfe5ee;color:#9aa5b5">＋</span>${T.addLabel}</div>
      </div>
      <div class="mk-label">${T.lblFlashes}</div>
      <div class="mk-cards">
        <div class="mk-card b"><span class="mk-tag b">${T.tags[0]}</span><div class="mk-line"></div><div class="mk-line s"></div></div>
        <div class="mk-card y"><span class="mk-tag y">${T.tags[1]}</span><div class="mk-line"></div><div class="mk-line s"></div></div>
        <div class="mk-card g"><span class="mk-tag g">${T.tags[2]}</span><div class="mk-line"></div><div class="mk-line s"></div></div>
      </div>
    </div>
  </div>
</div>`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--hide-scrollbars'] });
  console.log('LANG =', LANG);
  try {
    const shots = [
      { name: 'edge-promo-small-440x280.png', width: 440, height: 280, html: SMALL_HTML },
      { name: 'edge-promo-large-1400x560.png', width: 1400, height: 560, html: LARGE_HTML }
    ];
    for (const s of shots) {
      const page = await browser.newPage({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: 1 });
      await page.setContent(s.html, { waitUntil: 'load' });
      await page.screenshot({ path: path.join(OUT, s.name) });
      await page.close();
      console.log('SHOT', s.name, `${s.width}x${s.height}`);
    }
  } finally {
    await browser.close();
  }
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
