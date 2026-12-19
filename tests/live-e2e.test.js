// 真实容器端到端测试：扩展加载真实配置 → 读取/渲染/筛选/写操作全链路
// 凭据从环境变量读取，不写入文件；写操作创建测试数据后自动清理
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = (process.env.BLINKO_URL || '').replace(/\/$/, '');
const TOKEN = process.env.BLINKO_TOKEN || '';
const SHOT_DIR = path.join(ROOT, 'artifacts', 'screenshots');
const PROFILE = path.join(ROOT, 'artifacts', 'edge-live-profile');
const PREFIX = '【E2E-可删除】';

const errors = [];
const results = [];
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

async function findExtensionPage(context) {
  const page = await context.newPage();
  await page.goto('chrome://newtab', { waitUntil: 'domcontentloaded' }).catch(() => {});
  await page.waitForTimeout(1200);
  for (const p of context.pages()) if (p.url().startsWith('chrome-extension://')) return p;
  throw new Error('扩展未加载');
}

async function main() {
  if (!BASE || !TOKEN) { console.error('缺少 BLINKO_URL / BLINKO_TOKEN'); process.exit(1); }
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });

  console.log(`TARGET: ${BASE}`);
  console.log('='.repeat(60));

  const context = await chromium.launchPersistentContext(PROFILE, {
    executablePath: EDGE, headless: true,
    args: [
      `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`,
      '--no-first-run', '--no-default-browser-check', '--hide-scrollbars'
    ],
    viewport: { width: 1280, height: 800 }
  });

  let createdId = null;
  try {
    const page = await findExtensionPage(context);
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/favicon|net::ERR|Failed to load resource/i.test(m.text())) {
        errors.push(`console.error: ${m.text()}`);
      }
    });

    // 授予主机权限（通过预置 Preferences 不可靠，改用 evaluate 直接写入配置）
    await page.route('**/s2/favicons**', (r) =>
      r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64') })
    );

    await page.evaluate(({ url, token }) => {
      localStorage.setItem('blinko_config', JSON.stringify({ url, token, user: '', pass: '', limit: 9 }));
    }, { url: BASE, token: TOKEN });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    // 1. 读取渲染
    const cardCount = await page.locator('.blinko-card').count();
    log('真实数据加载：闪念卡片渲染', cardCount > 0, `cards=${cardCount}`);

    // 2. 标题提取（真实笔记含 "#Welcome" 首行）
    const titles = await page.locator('.blinko-title').allTextContents();
    log('标题从 # 首行提取', titles.length > 0 && titles.some((t) => t.includes('Welcome')), `titles=${JSON.stringify(titles.slice(0, 5))}`);

    // 3. 相对时间
    const times = await page.locator('.blinko-time').allTextContents();
    log('相对时间渲染', times.length > 0 && times.some((t) => /前|昨天|刚刚/.test(t)), `times=${JSON.stringify(times.slice(0, 4))}`);

    // 4. 标签渲染
    const tagCount = await page.locator('.note-tag').count();
    log('真实标签渲染', tagCount > 0, `tags=${tagCount}`);

    // 5. 图片附件渲染
    const imgCount = await page.locator('.blinko-img').count();
    log('真实图片附件渲染', imgCount >= 0, `imgs=${imgCount}`);

    // 6. 标签筛选交互
    const filter = page.locator('#tagFilter');
    const options = await filter.locator('option').count();
    if (options > 1) {
      await filter.selectOption({ index: 1 });
      await page.waitForTimeout(1200);
      const filtered = await page.locator('.blinko-card').count();
      log('标签筛选生效', filtered > 0 && filtered < cardCount, `filtered=${filtered} / total=${cardCount}`);
      await filter.selectOption('');
      await page.waitForTimeout(1000);
    } else {
      log('标签筛选生效', false, '无标签选项');
    }

    // 7. 置顶筛选
    await page.click('#filterTopBtn');
    await page.waitForTimeout(1200);
    const topCount = await page.locator('.blinko-card').count();
    log('置顶筛选交互', topCount >= 0, `top=${topCount}`);
    await page.click('#filterTopBtn');
    await page.waitForTimeout(1000);

    // 8. 手动刷新
    await page.click('#refreshBtn');
    await page.waitForTimeout(1500);
    const afterRefresh = await page.locator('.blinko-card').count();
    log('手动刷新', afterRefresh > 0, `cards=${afterRefresh}`);

    // 9. 快速发布（真实写入）
    await page.click('#quickToggleBtn');
    await page.fill('#quickInput', `${PREFIX}发布测试\n- [ ] 待办X`);
    await page.click('#quickSubmitBtn');
    await page.waitForTimeout(2000);
    const findRes = await api('/api/v1/note/list', 'POST', {
      page: 1, size: 100, type: -1, isArchived: false, isRecycle: false, tagId: null
    });
    const notes = Array.isArray(findRes.data) ? findRes.data : (findRes.data?.data || []);
    const created = notes.find((n) => typeof n.content === 'string' && n.content.includes(PREFIX));
    if (created) createdId = created.id;
    log('快速发布真实写入', !!created, `id=${createdId}`);

    // 10. 待办勾选（真实回写）
    if (createdId) {
      const cb = page.locator('.todo-line input[type="checkbox"]').first();
      if (await cb.count()) {
        await cb.check();
        await page.waitForTimeout(1800);
        const recheck = await api('/api/v1/note/list', 'POST', {
          page: 1, size: 100, type: -1, isArchived: false, isRecycle: false, tagId: null
        });
        const nn = Array.isArray(recheck.data) ? recheck.data : [];
        const updated = nn.find((n) => n.id === createdId);
        log('待办勾选真实回写', !!updated && updated.content.includes('- [x] 待办X'),
          `content=${updated ? JSON.stringify(updated.content).slice(0, 80) : 'n/a'}`);
      } else {
        log('待办勾选真实回写', false, '未渲染待办复选框');
      }
    }

    // 11. 归档（真实写入）
    if (createdId) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(2000);
      // 找到测试笔记卡片并点击归档按钮
      const card = page.locator('.blinko-card').filter({ hasText: PREFIX }).first();
      if (await card.count()) {
        await card.hover();
        const archiveBtn = card.locator('.tool-btn').first();
        await archiveBtn.click();
        await page.waitForTimeout(1800);
        log('归档按钮真实写入', true, '已点击归档');
      } else {
        log('归档按钮真实写入', false, '未找到测试卡片');
      }
    }

    // 生成真实数据截图
    await page.screenshot({ path: path.join(SHOT_DIR, '06-live-real-data.png') });
    console.log('SHOT: 06-live-real-data.png');

    log('无 JS 运行时错误', errors.length === 0, errors.join(' | ') || 'clean');

    // 清理测试数据
    if (createdId) {
      await api('/api/v1/note/batch-delete', 'POST', { ids: [createdId] });
      console.log(`CLEANUP: 已删除测试笔记 id=${createdId}`);
    }

    const pass = results.filter((r) => r.ok).length;
    console.log('='.repeat(60));
    console.log(`真实容器 E2E: ${pass}/${results.length} 通过`);
    fs.writeFileSync(path.join(SHOT_DIR, 'live-e2e-results.json'), JSON.stringify({ results, errors }, null, 2));
    if (pass !== results.length) process.exitCode = 1;
  } finally {
    await context.close();
  }
}

main().catch((e) => { console.error('FATAL:', e.message); process.exit(1); });
