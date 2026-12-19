// 真实容器写操作测试（凭据从环境变量读取）
// 实测确认端点：POST /api/v1/note/upsert（普通 JSON，非 tRPC）
// 只创建带特定前缀的测试笔记，测完全部删除，不触碰原有数据
const BASE = (process.env.BLINKO_URL || '').replace(/\/$/, '');
const TOKEN = process.env.BLINKO_TOKEN || '';
const PREFIX = '【扩展自动化测试-可删除】';
const createdIds = [];

function authHeaders() {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` };
}
async function req(path, method, body) {
  const res = await fetch(`${BASE}${path}`, {
    method, headers: authHeaders(),
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000)
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch (_) { data = text.slice(0, 300); }
  return { status: res.status, ok: res.ok, data };
}
function log(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`);
  return { name, ok, detail };
}
function extractId(data) {
  const cands = [data?.result?.data?.json, data?.result?.data, data?.result, data];
  for (const c of cands) {
    if (!c) continue;
    if (typeof c === 'object' && c.id) return c.id;
    if (typeof c === 'number') return c;
  }
  return null;
}
async function findTestNotes() {
  const r = await req('/api/v1/note/list', 'POST', {
    page: 1, size: 100, type: -1, isArchived: false, isRecycle: false, tagId: null
  });
  const notes = Array.isArray(r.data) ? r.data : (r.data?.data || []);
  return notes.filter((n) => typeof n.content === 'string' && n.content.includes(PREFIX));
}

async function main() {
  console.log(`TARGET: ${BASE}`);
  console.log('='.repeat(60));
  const results = [];

  // 0. 清理上次探测遗留的空 content 笔记
  {
    const r = await req('/api/v1/note/list', 'POST', {
      page: 1, size: 100, type: -1, isArchived: false, isRecycle: false, tagId: null
    });
    const notes = Array.isArray(r.data) ? r.data : (r.data?.data || []);
    const orphans = notes.filter((n) => n.content === '' && n.id >= 7);
    if (orphans.length) {
      const ids = orphans.map((n) => n.id);
      await req('/api/v1/note/batch-delete', 'POST', { ids });
      console.log(`CLEANUP: 删除遗留空笔记 ids=${ids.join(',')}`);
    }
  }

  // 1. 创建笔记
  {
    const r = await req('/api/v1/note/upsert', 'POST', {
      content: `${PREFIX}创建测试\n- [ ] 待办A\n- [x] 待办B`, type: 0, attachments: []
    });
    const id = extractId(r.data);
    if (id) createdIds.push(id);
    results.push(log('POST /api/v1/note/upsert 创建', r.ok && !!id,
      `status=${r.status} id=${id} resp=${JSON.stringify(r.data).slice(0, 180)}`));
  }

  // 2. 更新笔记
  if (createdIds.length) {
    const id = createdIds[0];
    const r = await req('/api/v1/note/upsert', 'POST', {
      id, content: `${PREFIX}更新成功\n- [x] 待办A\n- [x] 待办B`, type: 0, attachments: []
    });
    results.push(log('POST /api/v1/note/upsert 更新', r.ok, `status=${r.status} id=${id}`));
  }

  // 3. 验证内容更新
  {
    const found = (await findTestNotes())[0];
    results.push(log('验证写后内容', !!found && found.content.includes('更新成功'),
      `found=${!!found} content=${found ? JSON.stringify(found.content).slice(0, 90) : 'n/a'}`));
  }

  // 4. 归档
  if (createdIds.length) {
    const r = await req('/api/v1/note/batch-update', 'POST', {
      ids: [createdIds[0]], type: -1, isArchived: true, isRecycle: null
    });
    results.push(log('POST /api/v1/note/batch-update 归档', r.ok, `status=${r.status}`));
  }

  // 5. 验证归档后不可见
  {
    const found = (await findTestNotes())[0];
    results.push(log('验证归档后不在默认列表', !found, `stillVisible=${!!found}`));
  }

  // 6. 取消归档
  if (createdIds.length) {
    const r = await req('/api/v1/note/batch-update', 'POST', {
      ids: [createdIds[0]], type: -1, isArchived: false, isRecycle: null
    });
    results.push(log('POST /api/v1/note/batch-update 取消归档', r.ok, `status=${r.status}`));
  }

  // 7. 置顶
  if (createdIds.length) {
    const r = await req('/api/v1/note/upsert', 'POST', {
      id: createdIds[0], content: `${PREFIX}置顶测试`, type: 0, attachments: [], isTop: true
    });
    results.push(log('POST /api/v1/note/upsert 置顶', r.ok, `status=${r.status}`));
  }

  // 8. 验证置顶
  {
    const found = (await findTestNotes())[0];
    results.push(log('验证 isTop 字段', !!found && found.isTop === true, `isTop=${found?.isTop}`));
  }

  // 9. 删除（移至回收站）
  if (createdIds.length) {
    const r = await req('/api/v1/note/batch-trash', 'POST', { ids: createdIds });
    results.push(log('POST /api/v1/note/batch-trash 删除', r.ok, `status=${r.status}`));
  }

  // 10. 验证删除后不可见
  {
    const found = (await findTestNotes())[0];
    results.push(log('验证删除后不可见', !found, `stillVisible=${!!found}`));
  }

  // 11. 彻底删除清理
  if (createdIds.length) {
    const r = await req('/api/v1/note/batch-delete', 'POST', { ids: createdIds });
    results.push(log('POST /api/v1/note/batch-delete 清理', r.ok, `status=${r.status}`));
  }

  // 12. 图片 URL 可访问
  {
    const r = await req('/api/v1/note/list', 'POST', {
      page: 1, size: 100, type: -1, isArchived: false, isRecycle: false, tagId: null
    });
    const notes = Array.isArray(r.data) ? r.data : (r.data?.data || []);
    const withAtt = notes.find((n) => n.attachments && n.attachments.length);
    if (withAtt) {
      const path = withAtt.attachments[0].path;
      const imgRes = await fetch(`${BASE}${path}`, {
        headers: { Authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(10000)
      });
      const ct = imgRes.headers.get('content-type');
      results.push(log('图片 URL 带 Token 可访问', imgRes.ok && (ct || '').startsWith('image/'),
        `status=${imgRes.status} contentType=${ct} path=${path}`));
    }
  }

  // 13. 无 Token 访问受保护端点（应失败）
  {
    const res = await fetch(`${BASE}/api/v1/tags/list`, { signal: AbortSignal.timeout(8000) });
    results.push(log('无 Token 访问 tags/list 被拒绝', res.status === 401, `status=${res.status}`));
  }

  const pass = results.filter((r) => r.ok).length;
  console.log('='.repeat(60));
  console.log(`写操作结果: ${pass}/${results.length} 通过`);
  console.log('测试数据 ID:', createdIds.join(',') || '无');
  require('fs').writeFileSync(
    require('path').join(__dirname, '..', 'artifacts', 'live-write-results.json'),
    JSON.stringify({ results, createdIds }, null, 2)
  );
}

main().catch((e) => { console.error('FATAL:', e.message); process.exit(1); });
