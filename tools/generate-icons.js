// 开发工具：生成扩展图标（不随发布包打包）
// 纯 Node 实现，无第三方依赖：手写 PNG 编码 + 圆角方块网格图案
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function pixel(x, y, s) {
  const r = s * 0.22;
  const cx = Math.min(Math.max(x, r), s - r);
  const cy = Math.min(Math.max(y, r), s - r);
  if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) return [0, 0, 0, 0];

  let col = [49, 130, 206, 255]; // #3182ce 蓝底
  const pad = s * 0.26;
  const gap = s * 0.08;
  const cell = (s - 2 * pad - gap) / 2;

  const gx = (x - pad) / (cell + gap);
  const gy = (y - pad) / (cell + gap);
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  if (ix >= 0 && ix < 2 && iy >= 0 && iy < 2) {
    const lx = x - pad - ix * (cell + gap);
    const ly = y - pad - iy * (cell + gap);
    const ratio = cell / (cell + gap);
    if (gx - ix <= ratio && gy - iy <= ratio) {
      const ir = cell * 0.25;
      const ccx = Math.min(Math.max(lx, ir), cell - ir);
      const ccy = Math.min(Math.max(ly, ir), cell - ir);
      if ((lx - ccx) ** 2 + (ly - ccy) ** 2 <= ir * ir) {
        col = [255, 255, 255, 255]; // 白色圆角方块 = 快捷方式网格
      }
    }
  }
  return col;
}

function makePNG(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const i = rowStart + 1 + x * 4;
      const [r, g, b, a] = pixel(x, y, size);
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const outDir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  const file = path.join(outDir, `icon${size}.png`);
  fs.writeFileSync(file, makePNG(size));
  console.log(`generated ${file} (${fs.statSync(file).size} bytes)`);
}
