// 待办功能真实浏览器诊断：创建待办笔记 → 渲染 → 勾选回写 → 类型筛选 → 数据范围
const { chromium } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = (process.env.BLINKO_URL || '').replace(/\/$/, '');
const TOKEN = process.env.BLINKO_TOKEN || '';
const PROFILE = path.join(ROOT, 'artifacts', 'edge-diagnose-todo');
const PREFIX = '【E2E-待办诊断】';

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

  // 1) 创建一条带待办项的笔记（type=0）
  const created = await api('/api/v1/note/upsert', 'POST', {
    content: `${PREFIX}待办诊断\n- [ ] 未完成项\n- [x] 已完成项`, type: 0, attachments: []
  });
  const noteId = created.data && created.data.id;
  console.log('创建笔记:', JSON.stringify(created.data).slice(0, 160), 'id=', noteId);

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
    page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/favicon|net::ERR|Failed to load resource/i.test(m.text())) {
        console.log('CONSOLE.ERROR:', m.text().slice(0, 300));
      }
    });
    await page.route('**/s2/favicons**', (r) => r.abort('failed'));

    // 配置：全选类型 + limit 9
    await page.evaluate(({ url, token }) => {
      localStorage.setItem('blinko_config', JSON.stringify({ url, token, user: '', pass: '', limit: 9 }));
      localStorage.setItem('newtab_settings', JSON.stringify({ showAdd: true, dataScope: 'all' }));
      localStorage.setItem('note_type_filter', JSON.stringify([0, 1, 2]));
    }, { url: BASE, token: TOKEN });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);

    // A) 全选时待办笔记是否渲染复选框
    const allCards = await page.locator('.blinko-card').count();
    const cbs = await page.locator('.todo-line input[type=checkbox]').count();
    const hasTodoCard = await page.locator('.blinko-card.todo').count();
    console.log(`[A] 全选: 卡片=${allCards} 复选框=${cbs} .todo卡片=${hasTodoCard}`);

    // 找到诊断笔记卡片
    const cardInfo = await page.evaluate((prefix) => {
      const cards = [...document.querySelectorAll('.blinko-card')];
      for (const c of cards) {
        if (c.textContent.includes(prefix)) {
          const cb = c.querySelector('.todo-line input[type=checkbox]');
          return {
            id: c.dataset.id,
            cls: c.className,
            cbCount: c.querySelectorAll('.todo-line input[type=checkbox]').length,
            cbChecked: cb ? cb.checked : null,
            cbLine: cb ? cb.dataset.line : null,
            html: c.innerHTML.slice(0, 400)
          };
        }
      }
      return null;
    }, PREFIX);
    console.log('[A] 诊断卡片:', JSON.stringify(cardInfo, null, 2));

    // B) 勾选待办 → 是否调用 upsert 成功
    let upsertReq = null;
    page.on('request', (r) => {
      if (r.url().includes('/note/upsert')) upsertReq = { url: r.url(), method: r.method(), body: r.postData() };
    });
    const cbLoc = page.locator(`.blinko-card[data-id="${cardInfo?.id}"] .todo-line input[type=checkbox]`).first();
    if (await cbLoc.count()) {
      const before = await cbLoc.isChecked();
      await cbLoc.click();
      await page.waitForTimeout(1500);
      console.log(`[B] 点击复选框: before=${before} upsert请求=${upsertReq ? 'YES ' + String(upsertReq.body).slice(0, 120) : 'NO'}`);
      // 检查服务端实际内容
      const list = await api('/api/v1/note/list', 'POST', { page: 1, size: 100, type: -1, isArchived: false, isRecycle: false, tagId: null });
      const arr = Array.isArray(list.data) ? list.data : (list.data?.data || []);
      const cur = arr.find((n) => n.id === Number(noteId));
      console.log('[B] 服务端内容:', JSON.stringify(cur?.content));
    } else {
      console.log('[B] 找不到复选框，无法测试勾选');
    }

    // C) 只选待办类型
    await page.evaluate(() => localStorage.setItem('note_type_filter', JSON.stringify([2])));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    const todoCards = await page.locator('.blinko-card').count();
    const todoTitles = await page.locator('.blinko-title').allTextContents();
    console.log(`[C] 只选待办: 卡片=${todoCards} 标题=${JSON.stringify(todoTitles)}`);

    // D) 数据范围"仅待办"（hasTodo=true）
    await page.evaluate(() => {
      localStorage.setItem('note_type_filter', JSON.stringify([0, 1, 2]));
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.dataScope = 'todo';
      localStorage.setItem('newtab_settings', JSON.stringify(s));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2200);
    const scopeCards = await page.locator('.blinko-card').count();
    console.log(`[D] 数据范围=仅待办(hasTodo): 卡片=${scopeCards}`);

    // 恢复设置
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('newtab_settings') || '{}');
      s.dataScope = 'all';
      localStorage.setItem('newtab_settings', JSON.stringify(s));
    });
  } finally {
    await ctx.close();
    if (noteId) {
      try { await api('/api/v1/note/batch-delete', 'POST', { ids: [noteId] }); } catch (_) {}
      console.log('已清理测试笔记 id=', noteId);
    }
  }
}
main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
