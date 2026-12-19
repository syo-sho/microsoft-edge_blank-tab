// 静态校验：manifest 合法性、图标、权限声明、语法、远程代码检查
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(ROOT, p));

describe('静态校验', () => {
  test('manifest.json 是合法 JSON 且 MV3 必填字段正确', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.equal(m.manifest_version, 3, '必须是 Manifest V3');
    assert.ok(m.name && m.name.trim(), 'name 不能为空');
    assert.match(m.version, /^\d+(\.\d+){1,3}$/, 'version 格式应为 1.3.0');
    assert.ok(m.description && m.description.length <= 132, 'description 应 <=132 字符');
    assert.equal(m.chrome_url_overrides.newtab, 'index.html', 'newtab 覆盖页必须存在');
  });

  test('newtab 指向的 HTML 文件存在', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.ok(exists(m.chrome_url_overrides.newtab), 'index.html 缺失');
  });

  test('图标文件存在且为合法 PNG，尺寸与声明一致', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.ok(m.icons, 'manifest 缺少 icons 字段');
    for (const [size, rel] of Object.entries(m.icons)) {
      assert.ok(exists(rel), `图标 ${rel} 不存在`);
      const buf = fs.readFileSync(path.join(ROOT, rel));
      assert.deepEqual(
        Array.from(buf.subarray(0, 8)),
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        `${rel} PNG 签名错误`
      );
      assert.equal(buf.readUInt32BE(16), Number(size), `${rel} 实际宽度与声明的 ${size} 不符`);
      assert.equal(buf.readUInt32BE(20), Number(size), `${rel} 实际高度与声明的 ${size} 不符`);
    }
  });

  test('权限最小化：permissions 为空，仅可选主机权限', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.deepEqual(m.permissions || [], [], '不应申请任何 API 权限');
    assert.deepEqual(m.optional_host_permissions, ['<all_urls>'], '仅声明 <all_urls> 可选主机权限');
    assert.equal(m.host_permissions, undefined, '不应使用强制 host_permissions');
  });

  test('无远程代码加载：无 eval/远程 script/远程 HTML 注入', () => {
    const html = read('index.html');
    const js = read('script.js');
    assert.doesNotMatch(html, /<script[^>]+src\s*=\s*["']https?:/i, 'HTML 不应引用远程脚本');
    assert.doesNotMatch(js, /\beval\s*\(|new\s+Function\s*\(/, '脚本不应使用 eval/Function');
    assert.doesNotMatch(js, /document\.write\s*\(/, '不应使用 document.write 注入内容');
  });

  test('脚本语法合法（node --check 等价：new Function 编译）', () => {
    const js = read('script.js');
    assert.doesNotThrow(() => new Function(js), 'script.js 存在语法错误');
  });

  test('HTML 引用的本地脚本存在', () => {
    const html = read('index.html');
    const refs = [...html.matchAll(/<script[^>]+src\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
    assert.ok(refs.length > 0, 'HTML 未引用任何脚本');
    for (const ref of refs) {
      assert.ok(exists(ref), `HTML 引用的 ${ref} 不存在`);
    }
  });

  test('无后台脚本/内容脚本声明（本项目不需要）', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.equal(m.background, undefined, '不应声明 background');
    assert.equal(m.content_scripts, undefined, '不应声明 content_scripts');
  });
});
