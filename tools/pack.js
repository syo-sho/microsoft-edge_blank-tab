// 发布打包：白名单打包 + 反向解压校验（纯 Node 实现，无第三方依赖）
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

// 唯一允许进入发布包的运行时文件
const WHITELIST = [
  'manifest.json',
  'index.html',
  'script.js',
  'i18n.js',
  'icons/icon16.png',
  'icons/icon48.png',
  'icons/icon128.png',
  // MV3 i18n：default_locale=en 要求 _locales 语言目录随包发布
  '_locales/en/messages.json',
  '_locales/zh_CN/messages.json',
  '_locales/zh_TW/messages.json',
  '_locales/ja/messages.json',
  '_locales/ko/messages.json'
];

// 明确禁止的敏感/垃圾文件特征
const BANNED = [
  /\.git[\/\\]/i, /node_modules[\/\\]/i, /tests?[\/\\]/i, /artifacts[\/\\]/i,
  /docs?[\/\\]/i, /\.workbuddy-ai[\/\\]/i, /tools[\/\\]/i,
  /\.map$/i, /\.ts$/, /package(-lock)?\.json$/i,
  /fixed\./i, /Thumbs\.db$/i, /\.DS_Store$/i, /^\./, /desktop\.ini$/i
];

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(d) {
  const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() / 2) & 31);
  const date = (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
  return { time, date };
}

function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const { name, data, date } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const { time, date: dosDate } = dosDateTime(date);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(0, 8);      // store
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);

    offset += local.length + nameBuf.length + data.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralBuf, eocd]);
}

// 反向解压：只解析 central directory，列出真实条目
function inspectZip(buf) {
  const names = [];
  let i = 0;
  while (i < buf.length - 4) {
    if (buf.readUInt32LE(i) === 0x02014b50) {
      const nameLen = buf.readUInt16LE(i + 28);
      const extraLen = buf.readUInt16LE(i + 30);
      const commentLen = buf.readUInt16LE(i + 32);
      const name = buf.subarray(i + 46, i + 46 + nameLen).toString('utf8');
      names.push(name);
      i += 46 + nameLen + extraLen + commentLen;
    } else {
      i++;
    }
  }
  return names;
}

// ---------- 执行 ----------
const problems = [];

for (const rel of WHITELIST) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) problems.push(`白名单文件缺失: ${rel}`);
  if (BANNED.some((re) => re.test(rel))) problems.push(`白名单含禁止项: ${rel}`);
}

if (problems.length) {
  console.error('PACK_CHECK_FAIL');
  problems.forEach((p) => console.error('  - ' + p));
  process.exit(1);
}

const entries = WHITELIST.map((rel) => ({
  name: rel,
  data: fs.readFileSync(path.join(ROOT, rel)),
  date: fs.statSync(path.join(ROOT, rel)).mtime
}));

fs.mkdirSync(DIST, { recursive: true });
const zipName = `空白页与Blinko闪念-v${manifest.version}.zip`;
const zipPath = path.join(DIST, zipName);
const zipBuf = buildZip(entries);
fs.writeFileSync(zipPath, zipBuf);

// 反向校验
const actual = inspectZip(zipBuf);
const unexpected = actual.filter((n) => !WHITELIST.includes(n));
const missing = WHITELIST.filter((n) => !actual.includes(n));
const bannedFound = actual.filter((n) => BANNED.some((re) => re.test(n)));

const report = {
  zipPath: path.relative(ROOT, zipPath),
  zipName,
  sizeBytes: zipBuf.length,
  sizeKB: +(zipBuf.length / 1024).toFixed(2),
  expectedCount: WHITELIST.length,
  actualCount: actual.length,
  actualFiles: actual,
  unexpected,
  missing,
  bannedFound,
  pass: unexpected.length === 0 && missing.length === 0 && bannedFound.length === 0
};

fs.writeFileSync(path.join(ROOT, 'artifacts', 'pack-report.json'), JSON.stringify(report, null, 2));

console.log('ZIP:', report.zipPath);
console.log('SIZE:', report.sizeKB, 'KB');
console.log('FILES:', actual.join(', '));
console.log('CHECK:', report.pass ? 'PASS' : 'FAIL');
if (!report.pass) {
  console.error(JSON.stringify({ unexpected, missing, bannedFound }, null, 2));
  process.exit(1);
}
