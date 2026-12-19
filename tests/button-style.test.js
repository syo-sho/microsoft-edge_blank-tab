// 按钮样式一致性测试：验证 btn-submit/btn-cancel 在不同容器中样式一致
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PROFILE = path.join(ROOT, 'artifacts', 'edge-style-profile');

const PROPS = ['paddingTop', 'paddingLeft', 'borderRadius', 'borderTopWidth', 'fontSize', 'fontFamily', 'cursor'];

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
    const ext = context.pages().find((p) => p.url().startsWith('chrome-extension://'));
    if (!ext) throw new Error('扩展未加载');

    // 打开快速发布区
    await ext.click('#quickToggleBtn');
    await ext.waitForTimeout(200);

    const quickSubmit = await ext.locator('#quickSubmitBtn').evaluate((el, props) => {
      const s = getComputedStyle(el);
      return Object.fromEntries(props.map((p) => [p, s[p]]));
    }, PROPS);
    const quickCancel = await ext.locator('#quickCancelBtn').evaluate((el, props) => {
      const s = getComputedStyle(el);
      return Object.fromEntries(props.map((p) => [p, s[p]]));
    }, PROPS);

    // 弹窗里的按钮（添加快捷网页）
    await ext.click('#gridContainer .add-btn');
    await ext.waitForTimeout(200);
    const modalSubmit = await ext.locator('#saveSiteBtn').evaluate((el, props) => {
      const s = getComputedStyle(el);
      return Object.fromEntries(props.map((p) => [p, s[p]]));
    }, PROPS);
    const modalCancel = await ext.locator('#cancelSiteBtn').evaluate((el, props) => {
      const s = getComputedStyle(el);
      return Object.fromEntries(props.map((p) => [p, s[p]]));
    }, PROPS);

    console.log('快速发布区 发布:', JSON.stringify(quickSubmit));
    console.log('弹窗       保存:', JSON.stringify(modalSubmit));
    console.log('快速发布区 取消:', JSON.stringify(quickCancel));
    console.log('弹窗       取消:', JSON.stringify(modalCancel));

    let pass = true;
    for (const p of PROPS) {
      if (quickSubmit[p] !== modalSubmit[p]) {
        console.error(`FAIL 发布按钮 ${p}: 快速区="${quickSubmit[p]}" 弹窗="${modalSubmit[p]}"`);
        pass = false;
      }
      if (quickCancel[p] !== modalCancel[p]) {
        console.error(`FAIL 取消按钮 ${p}: 快速区="${quickCancel[p]}" 弹窗="${modalCancel[p]}"`);
        pass = false;
      }
    }
    // 字体不能是浏览器默认（应继承页面 sans-serif）
    if (/Times|serif/i.test(quickSubmit.fontFamily) && !/system|sans/i.test(quickSubmit.fontFamily)) {
      console.error('FAIL 发布按钮使用了默认衬线字体:', quickSubmit.fontFamily);
      pass = false;
    }

    console.log(pass ? 'BUTTON_STYLE_PASS: 所有按钮样式一致' : 'BUTTON_STYLE_FAIL');
    if (!pass) process.exitCode = 1;
  } finally {
    await context.close();
  }
}
main().catch((e) => { console.error('FATAL:', e.message); process.exit(1); });
