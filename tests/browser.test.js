// 浏览器端自动化：加载未打包 MV3 扩展，采集错误，生成商店截图
// 运行：node tests/browser.test.js
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EXT = ROOT;
const SHOT_DIR = path.join(ROOT, 'artifacts', 'screenshots');
const PROFILE = path.join(ROOT, 'artifacts', 'edge-profile');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const VIEWPORT = { width: 1280, height: 800 };

// 脱敏测试数据：展示相对时间、标签、待办、评论、置顶等新特性
const DEMO_NOTES = [
  {
    id: 101, title: '欢迎使用闪念', type: 0,
    content: '这是一条用于商店展示的示例内容，已做脱敏处理，不含任何真实信息。\n\n支持 #标签 与 Markdown 链接：\n- [ ] 待办示例\n- [x] 已完成示例',
    createdAt: new Date(Date.now() - 3600 * 1000 * 3).toISOString(),
    tags: [{ name: '示例' }], isTop: true,
    comments: [{ author: '示例用户', content: '这是一条示例评论。' }]
  },
  {
    id: 102, title: '常用网址', type: 1,
    content: '把常用网站添加到新标签页，一键即可到达。',
    createdAt: new Date(Date.now() - 86400 * 1000 * 2).toISOString(),
    tags: [{ name: '技巧' }], comments: []
  },
  {
    id: 103, title: '深色模式', type: 2,
    content: '页面配色会跟随系统外观自动切换，也可在设置中手动指定。',
    createdAt: new Date(Date.now() - 86400 * 1000 * 5).toISOString(),
    tags: [{ name: '示例' }], comments: []
  }
];

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64'
);

const errors = [];
const logs = [];
const corsErrors = [];

function attachDiagnostics(page, tag) {
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // CORS 错误单独记录：favicon 改为 <img> 加载后不应再出现 fetch CORS 报错
      if (/Access-Control-Allow-Origin|CORS policy/i.test(text)) {
        corsErrors.push(`[${tag}] CORS: ${text}`);
      }
      if (/favicon|net::ERR|Failed to load resource/i.test(text)) {
        logs.push(`[${tag}] console.warn(ignored): ${text}`);
        return;
      }
      errors.push(`[${tag}] console.error: ${text}`);
    }
  });
}

async function findExtensionPage(context) {
  let page = await context.newPage();
  await page.goto('chrome://newtab', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1200);
  for (const p of context.pages()) {
    if (p.url().startsWith('chrome-extension://')) return p;
  }
  const extPage = await context.newPage();
  await extPage.goto('chrome://extensions/', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await extPage.waitForTimeout(1000);
  const id = await extPage.evaluate(() => {
    const mgr = document.querySelector('extensions-manager');
    const list = mgr?.shadowRoot?.querySelector('extensions-item-list');
    const items = list?.shadowRoot?.querySelectorAll('extensions-item') || [];
    for (const it of items) {
      const name = it.shadowRoot?.querySelector('#name')?.textContent?.trim() || '';
      if (name.includes('自定义新标签页')) return it.id;
    }
    return null;
  }).catch(() => null);
  if (id) {
    const p = await context.newPage();
    await p.goto(`chrome-extension://${id}/index.html`, { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(800);
    return p;
  }
  throw new Error('未能定位扩展页面');
}

async function mockBlinko(page) {
  await page.route('**/demo.blinko.local/**', (route) => {
    const url = route.request().url();
    if (url.includes('/auth/login')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ token: 'demo-token' }) });
    }
    if (url.includes('/note/list')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: DEMO_NOTES }) });
    }
    if (url.includes('/tags/list')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ name: '示例' }, { name: '技巧' }]) });
    }
    if (url.includes('/note/upsert') || url.includes('/note/batch-')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: {} }) });
    }
    return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1PX });
  });
}

async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });

  const context = await chromium.launchPersistentContext(PROFILE, {
    executablePath: EDGE,
    headless: true,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=msEdgeWelcomePage,msEdgeSigninPromo',
      '--force-color-profile=srgb',
      '--hide-scrollbars'
    ],
    viewport: VIEWPORT,
    deviceScaleFactor: 1
  });

  try {
    const sws = context.serviceWorkers();
    console.log(`INFO: Service Worker 数量 = ${sws.length}（本项目无 background script，预期 0）`);

    const page = await findExtensionPage(context);
    attachDiagnostics(page, 'newtab');
    console.log(`INFO: 扩展页面 URL = ${page.url()}`);

    // favicon 走 <img> 加载，这里故意让其失败，以验证 onerror 回退首字母且无 CORS 报错
    await page.route('**/s2/favicons**', (route) => route.abort('failed'));

    // ---------- 01-popup.png：主视图（居中布局 + 信息栏 + 莫兰迪色首字母） ----------
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(SHOT_DIR, '01-popup.png') });
    console.log('SHOT: 01-popup.png');

    // ---------- 02-options.png：设置面板（三 tab） ----------
    await page.click('#openSettingsBtn');
    await page.waitForTimeout(300);
    // 展示 Blinko tab
    await page.click('.settings-tab[data-tab="blinko"]');
    await page.fill('#blinkoUrl', 'https://demo.blinko.local');
    await page.fill('#blinkoUser', '示例用户');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SHOT_DIR, '02-options.png') });
    console.log('SHOT: 02-options.png');
    await page.click('#cancelBlinkoBtn');

    // ---------- 03-feature-active.png：核心功能（脱敏数据 + mock 接口） ----------
    await mockBlinko(page);
    await page.evaluate(() => {
      localStorage.setItem('blinko_config', JSON.stringify({
        url: 'https://demo.blinko.local', token: 'demo-token', user: '', pass: '', limit: 6
      }));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);

    const cardCount = await page.locator('.blinko-card').count();
    const shortcutCount = await page.locator('#gridContainer .shortcut-card:not(.add-btn)').count();
    const clockText = await page.locator('#infoClock').textContent();
    const relativeTimes = await page.locator('.blinko-time').allTextContents();
    const tagCount = await page.locator('.note-tag').count();
    const todoCount = await page.locator('.todo-line input').count();
    console.log(`INFO: 闪念卡片=${cardCount}，快捷卡片=${shortcutCount}，时钟=${clockText}`);
    console.log(`INFO: 相对时间=${JSON.stringify(relativeTimes)}，标签=${tagCount}，待办=${todoCount}`);

    await page.screenshot({ path: path.join(SHOT_DIR, '03-feature-active.png') });
    console.log('SHOT: 03-feature-active.png');

    // 回归验证：auto 主题 + 浅色系统下，评论背景应为浅色（曾被写死为深色导致"全黑"）
    const commentAuto = await page.locator('.blinko-comment').first().evaluate((el) => {
      const s = getComputedStyle(el).backgroundColor;
      const m = s.match(/[\d.]+/g);
      return { rgb: s, r: m ? +m[0] : 0 };
    });
    console.log(`INFO: 评论背景(auto/浅色系统)=${commentAuto.rgb}`);

    // ---------- 09-type-filter.png：类型多选筛选（只保留"笔记"） ----------
    await page.click('.type-chip[data-type="0"]'); // 取消"闪念"
    await page.waitForTimeout(200);
    await page.click('.type-chip[data-type="2"]'); // 取消"待办"
    await page.waitForTimeout(500);
    const filteredCount = await page.locator('.blinko-card').count();
    const activeChips = await page.locator('.type-chip.active').allTextContents();
    console.log(`INFO: 类型筛选后卡片=${filteredCount}，选中类型=${JSON.stringify(activeChips)}`);
    await page.screenshot({ path: path.join(SHOT_DIR, '09-type-filter.png') });
    console.log('SHOT: 09-type-filter.png');
    // 恢复全选，避免影响后续截图
    await page.click('.type-chip[data-type="0"]');
    await page.waitForTimeout(200);
    await page.click('.type-chip[data-type="2"]');
    await page.waitForTimeout(400);

    // 验证快速发布交互（不实际留下数据：mock 接口）
    await page.click('#quickToggleBtn');
    await page.fill('#quickInput', '商店截图演示：一条闪念 #示例');
    await page.locator('#quickInput').press('Control+Enter');
    await page.waitForTimeout(400);
    console.log('INFO: 快速发布交互已执行');

    // ---------- 04-add-shortcut.png：添加弹窗 ----------
    await page.click('#gridContainer .add-btn');
    await page.waitForTimeout(250);
    await page.fill('#siteName', '示例网站');
    await page.fill('#siteUrl', 'https://example.com');
    await page.screenshot({ path: path.join(SHOT_DIR, '04-add-shortcut.png') });
    console.log('SHOT: 04-add-shortcut.png');
    await page.click('#cancelSiteBtn');

    // ---------- 05-dark-mode.png：深色模式（设置 theme=dark） ----------
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.theme = 'dark';
      localStorage.setItem('newtab_settings', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    const themeAttr = await page.getAttribute('body', 'data-theme');
    console.log(`INFO: body data-theme=${themeAttr}`);
    await page.screenshot({ path: path.join(SHOT_DIR, '05-dark-mode.png') });
    console.log('SHOT: 05-dark-mode.png');

    // 回归验证：深色主题下评论背景应为深色
    const commentDark = await page.locator('.blinko-comment').first().evaluate((el) => {
      const s = getComputedStyle(el).backgroundColor;
      const m = s.match(/[\d.]+/g);
      return { rgb: s, r: m ? +m[0] : 255 };
    });
    console.log(`INFO: 评论背景(dark 主题)=${commentDark.rgb}`);

    // ---------- 断言 ----------
    const summary = {
      extensionLoaded: page.url().startsWith('chrome-extension://'),
      serviceWorkers: sws.length,
      shortcutCount, cardCount, tagCount, todoCount, relativeTimes,
      typeFilterCardCount: filteredCount, activeChips,
      commentAuto, commentDark,
      themeAttr, corsErrors, errors, ignoredNetworkLogs: logs
    };
    fs.writeFileSync(path.join(SHOT_DIR, 'automation-result.json'), JSON.stringify(summary, null, 2));

    if (!summary.extensionLoaded) errors.push('扩展未成功加载');
    if (cardCount !== 3) errors.push(`闪念卡片应为 3，实际 ${cardCount}`);
    if (shortcutCount !== 3) errors.push(`快捷卡片应为 3，实际 ${shortcutCount}`);
    if (themeAttr !== 'dark') errors.push('深色模式未生效');
    if (filteredCount !== 1) errors.push(`类型筛选后卡片应为 1，实际 ${filteredCount}`);
    if (tagCount < 1) errors.push('标签未渲染');
    // auto 主题须跟随系统（测试机为浅色系统）：评论背景应为浅色，r >= 150
    if (commentAuto.r < 150) errors.push(`auto 主题浅色系统下评论背景应为浅色，实际 ${commentAuto.rgb}`);
    // dark 主题下评论背景应为深色，r <= 100
    if (commentDark.r > 100) errors.push(`dark 主题下评论背景应为深色，实际 ${commentDark.rgb}`);
    if (corsErrors.length) errors.push(`检测到 CORS 报错（favicon 不应再触发 fetch CORS）: ${corsErrors.join(' | ')}`);
    if (todoCount < 1) errors.push('待办未渲染');

    if (errors.length) {
      console.error('BROWSER_TEST_FAIL');
      errors.forEach((e) => console.error('  - ' + e));
      process.exitCode = 1;
    } else {
      console.log('BROWSER_TEST_PASS: 无 pageerror / console.error，新功能渲染正常');
    }
  } finally {
    await context.close();
  }
}

main().catch((e) => {
  console.error('BROWSER_TEST_ERROR:', e.message);
  process.exitCode = 1;
});
