// 真实容器图片展开测试：验证点击箭头后加载真实图片附件
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = (process.env.BLINKO_URL || '').replace(/\/$/, '');
const TOKEN = process.env.BLINKO_TOKEN || '';
const SHOT_DIR = path.join(ROOT, 'artifacts', 'screenshots');
const PROFILE = path.join(ROOT, 'artifacts', 'edge-image-profile');

async function main() {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  const context = await chromium.launchPersistentContext(PROFILE, {
    executablePath: EDGE, headless: true,
    args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`, '--no-first-run', '--hide-scrollbars'],
    viewport: { width: 1280, height: 800 }
  });
  try {
    const page = await context.newPage();
    await page.goto('chrome://newtab', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(1000);
    const extPage = context.pages().find((p) => p.url().startsWith('chrome-extension://'));
    if (!extPage) throw new Error('扩展未加载');

    await extPage.route('**/s2/favicons**', (r) =>
      r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64') })
    );
    await extPage.evaluate(({ url, token }) => {
      localStorage.setItem('blinko_config', JSON.stringify({ url, token, user: '', pass: '', limit: 9 }));
    }, { url: BASE, token: TOKEN });
    await extPage.reload({ waitUntil: 'domcontentloaded' });
    await extPage.waitForTimeout(2500);

    // 找到带图片展开按钮的卡片（tool-btn title="展开图片"）
    const expandBtns = extPage.locator('.tool-btn[title="展开图片"]');
    const btnCount = await expandBtns.count();
    console.log(`展开按钮数量: ${btnCount}`);

    if (btnCount > 0) {
      await expandBtns.first().click();
      await extPage.waitForTimeout(3000);
      const imgs = extPage.locator('.blinko-images img');
      const imgCount = await imgs.count();
      let loaded = 0;
      for (let i = 0; i < imgCount; i++) {
        const src = await imgs.nth(i).getAttribute('src');
        if (src && src.startsWith('blob:')) loaded++;
      }
      const display = await extPage.locator('.blinko-images').first().evaluate((el) => getComputedStyle(el).display);
      console.log(`图片元素: ${imgCount}，已加载blob: ${loaded}，容器display=${display}`);
      await extPage.screenshot({ path: path.join(SHOT_DIR, '07-live-images-expanded.png') });
      console.log('SHOT: 07-live-images-expanded.png');
      console.log(loaded > 0 && display === 'flex' ? 'PASS: 真实图片展开加载成功' : 'FAIL: 图片未加载');
    } else {
      console.log('FAIL: 未找到图片展开按钮');
    }
  } finally {
    await context.close();
  }
}
main().catch((e) => { console.error('FATAL:', e.message); process.exit(1); });
