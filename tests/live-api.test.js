// 真实容器端到端 API 测试（凭据从环境变量读取，不写入文件）
// 运行：BLINKO_URL=http://192.168.16.5:1111 BLINKO_TOKEN=xxx BLINKO_USER=test BLINKO_PASS=xxx node tests/live-api.test.js
const BASE = (process.env.BLINKO_URL || '').replace(/\/$/, '');
const TOKEN = process.env.BLINKO_TOKEN || '';
const USER = process.env.BLINKO_USER || '';
const PASS = process.env.BLINKO_PASS || '';

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}${detail ? ' | ' + detail : ''}`);
}
function authHeaders(json = true) {
  const h = {};
  if (json) h['Content-Type'] = 'application/json';
  if (TOKEN) h.Authorization = `Bearer ${TOKEN}`;
  return h;
}
async function req(path, method = 'GET', body, token = TOKEN) {
  const headers = { ...authHeaders(method !== 'GET'), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000)
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch (_) { data = text.slice(0, 200); }
  return { status: res.status, ok: res.ok, data };
}

async function main() {
  if (!BASE) { console.error('BLINKO_URL 未设置'); process.exit(1); }
  console.log(`TARGET: ${BASE}`);
  console.log('='.repeat(60));

  // 1. 服务器版本（公开）
  {
    const r = await req('/api/v1/public/server-version');
    record('GET /api/v1/public/server-version', r.ok, `status=${r.status} data=${JSON.stringify(r.data).slice(0, 120)}`);
  }

  // 2. Token 有效性：tags/list
  {
    const r = await req('/api/v1/tags/list');
    record('GET /api/v1/tags/list (Token)', r.ok, `status=${r.status} count=${Array.isArray(r.data) ? r.data.length : 'n/a'}`);
    if (r.ok && Array.isArray(r.data) && r.data.length) {
      console.log('  tags sample:', JSON.stringify(r.data[0]).slice(0, 200));
    }
  }

  // 3. 登录端点（正确路径）
  let loginToken = null;
  {
    const r = await req('/api/auth/login', 'POST', { username: USER, password: PASS }, null);
    const ok = r.ok && !!(r.data && r.data.token);
    record('POST /api/auth/login (账密)', ok, `status=${r.status} hasToken=${!!(r.data && r.data.token)} error=${r.data?.error || ''}`);
    if (ok) loginToken = r.data.token;
  }

  // 4. 登录端点（老路径兼容测试）
  {
    const r = await req('/api/v1/auth/login', 'POST', { username: USER, password: PASS }, null);
    record('POST /api/v1/auth/login (老路径)', r.ok, `status=${r.status}`);
  }

  // 5. 用登录获得的 token 调 tags/list
  if (loginToken) {
    const r = await req('/api/v1/tags/list', 'GET', undefined, loginToken);
    record('GET /api/v1/tags/list (登录token)', r.ok, `status=${r.status}`);
  }

  // 6. note/list（核心读取）
  let notes = [];
  {
    const r = await req('/api/v1/note/list', 'POST', {
      page: 1, size: 10, type: -1, isArchived: false, isRecycle: false, tagId: null
    });
    record('POST /api/v1/note/list (type=-1)', r.ok, `status=${r.status} rawType=${Array.isArray(r.data) ? 'array' : typeof r.data}`);
    console.log('  raw response shape:', JSON.stringify(r.data).slice(0, 300));
    notes = Array.isArray(r.data) ? r.data : (r.data?.data || r.data?.list || []);
    if (notes.length) console.log('  note sample:', JSON.stringify(notes[0]).slice(0, 400));
  }

  // 7. note/list 带 hasTodo
  {
    const r = await req('/api/v1/note/list', 'POST', {
      page: 1, size: 10, type: -1, isArchived: false, isRecycle: false, tagId: null, hasTodo: true
    });
    record('POST /api/v1/note/list (hasTodo)', r.ok, `status=${r.status} count=${Array.isArray(r.data) ? r.data.length : 'n/a'}`);
  }

  // 8. note/detail（若有笔记）
  if (notes.length && notes[0].id) {
    const r = await req('/api/v1/note/detail', 'POST', { id: notes[0].id });
    record('POST /api/v1/note/detail', r.ok, `status=${r.status} id=${notes[0].id}`);
  }

  const pass = results.filter((r) => r.ok).length;
  console.log('='.repeat(60));
  console.log(`读取类结果: ${pass}/${results.length} 通过`);
  require('fs').writeFileSync(
    require('path').join(__dirname, '..', 'artifacts', 'live-read-results.json'),
    JSON.stringify(results, null, 2)
  );
}

main().catch((e) => { console.error('FATAL:', e.message); process.exit(1); });
