#!/usr/bin/env node
/**
 * Công cụ kiểm tra toàn vẹn mã nguồn & đồng bộ phiên bản PWA CHKN.
 * Cách dùng:
 *   node scripts/bump-version.mjs --check
 *   node scripts/bump-version.mjs 1.4.0 "Mô tả ngắn tính năng mới"
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const write = (rel, txt) => fs.writeFileSync(path.join(ROOT, rel), txt, 'utf8');

function fail(msg) {
  console.error('❌ LỖI:', msg);
  process.exit(1);
}

function bumpFiles(newVer, notes) {
  if (!/^\d+\.\d+\.\d+$/.test(newVer)) {
    fail(`Số phiên bản không hợp lệ "${newVer}" (đúng định dạng: x.y.z, VD: 1.4.1).`);
  }
  const curVerObj = JSON.parse(read('version.json'));
  const today = new Date().toISOString().slice(0, 10);
  let seq = 1;
  const mBuild = /^(\d{4}-\d{2}-\d{2})\.(\d+)$/.exec(String(curVerObj.build || ''));
  if (mBuild && mBuild[1] === today) seq = Number(mBuild[2]) + 1;
  const newBuild = `${today}.${seq}`;

  // 1. version.json
  const nextVerObj = {
    version: newVer,
    build: newBuild,
    notes: notes || curVerObj.notes || `Cập nhật phiên bản v${newVer}.`
  };
  write('version.json', JSON.stringify(nextVerObj, null, 2) + '\n');

  // 2. sw.js
  let sw = read('sw.js');
  sw = sw
    .replace(/\/\* Service Worker — CHKN Offline-Ready PWA \(v[^)]+\) \*\//, `/* Service Worker — CHKN Offline-Ready PWA (v${newVer}) */`)
    .replace(/const SW_VERSION = '[^']+';/, `const SW_VERSION = '${newVer}';`)
    .replace(/const CACHE_NAME = '[^']+';/, `const CACHE_NAME = 'chkn-pwa-v${newVer}';`);
  write('sw.js', sw);

  // 3. js/12-dashboard-pwa.js
  let pwaJs = read('js/12-dashboard-pwa.js');
  pwaJs = pwaJs
    .replace(/const APP_VERSION = '[^']+';/, `const APP_VERSION = '${newVer}';`)
    .replace(/const APP_BUILD = '[^']+';/, `const APP_BUILD = '${newBuild}';`);
  write('js/12-dashboard-pwa.js', pwaJs);

  // 4. index.html static badges
  let html = read('index.html');
  html = html
    .replace(/Phiên bản: v\d+\.\d+\.\d+/g, `Phiên bản: v${newVer}`)
    .replace(/Phiên bản v\d+\.\d+\.\d+/g, `Phiên bản v${newVer}`);
  write('index.html', html);

  console.log(`✅ Đã đồng bộ phiên bản lên v${newVer} (build ${newBuild})`);
}

function runChecks() {
  // 1. Validate JSON files & manifest icons
  const ver = JSON.parse(read('version.json'));
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const iconSrcs = new Set();
  for (const ic of (Array.isArray(manifest.icons) ? manifest.icons : [])) {
    if (ic && ic.src) iconSrcs.add(String(ic.src).replace(/^\.\//, ''));
  }
  for (const sc of (Array.isArray(manifest.shortcuts) ? manifest.shortcuts : [])) {
    for (const ic of (Array.isArray(sc?.icons) ? sc.icons : [])) {
      if (ic && ic.src) iconSrcs.add(String(ic.src).replace(/^\.\//, ''));
    }
  }
  for (const icRel of iconSrcs) {
    if (!fs.existsSync(path.join(ROOT, icRel))) fail(`Thiếu tệp icon trong manifest.webmanifest: ${icRel}`);
  }

  // 2. Parse HTML references
  const html = read('index.html');
  const cssRefs = [...html.matchAll(/<link\s+rel=["']stylesheet["']\s+href=["'](\.\/css\/[^"']+)["']/gi)].map(m => m[1]);
  const jsRefs = [...html.matchAll(/<script\s+src=["'](\.\/js\/[^"']+)["']><\/script>/gi)].map(m => m[1]);
  if (!cssRefs.length || !jsRefs.length) fail('Không tìm thấy thẻ nạp ./css/* hoặc ./js/* trong index.html.');
  if (jsRefs[jsRefs.length - 1] !== './js/12-dashboard-pwa.js') {
    fail(`js/12-dashboard-pwa.js phải được nạp CUỐI CÙNG trong index.html (hiện tại cuối cùng là ${jsRefs[jsRefs.length - 1]}).`);
  }

  // 3. Verify every referenced file exists & check JS syntax with vm.Script
  let allJsText = '';
  for (const rel of cssRefs) {
    const clean = rel.replace(/^\.\//, '');
    if (!fs.existsSync(path.join(ROOT, clean))) fail(`Thiếu tệp CSS: ${clean}`);
  }
  for (const rel of jsRefs) {
    const clean = rel.replace(/^\.\//, '');
    if (!fs.existsSync(path.join(ROOT, clean))) fail(`Thiếu tệp JS: ${clean}`);
    const code = read(clean);
    try {
      new vm.Script(code, { filename: clean });
    } catch (err) {
      fail(`Lỗi cú pháp trong ${clean}: ${err.message}`);
    }
    allJsText += '\n;\n' + code;
  }
  try {
    new vm.Script(allJsText, { filename: 'combined-global-scope.js' });
  } catch (err) {
    fail(`Xung đột biến toàn cục giữa các tệp js/*.js: ${err.message}`);
  }

  // 3b. Syntax-check CHKN_Drive_Bridge.gs if present
  if (fs.existsSync(path.join(ROOT, 'CHKN_Drive_Bridge.gs'))) {
    const bridgeCode = read('CHKN_Drive_Bridge.gs');
    try {
      new vm.Script(bridgeCode, { filename: 'CHKN_Drive_Bridge.gs' });
    } catch (err) {
      fail(`Lỗi cú pháp trong CHKN_Drive_Bridge.gs: ${err.message}`);
    }
  }

  // 4. Verify sw.js syntax & APP_SHELL completeness (parse APP_SHELL array specifically)
  const sw = read('sw.js');
  try {
    new vm.Script(sw, { filename: 'sw.js' });
  } catch (err) {
    fail(`Lỗi cú pháp trong sw.js: ${err.message}`);
  }
  const shellMatch = /const\s+APP_SHELL\s*=\s*(\[[\s\S]*?\]);/.exec(sw);
  if (!shellMatch) fail('Không tìm thấy mảng APP_SHELL trong sw.js.');
  let appShellList;
  try {
    appShellList = vm.runInNewContext(shellMatch[1]);
  } catch (err) {
    fail(`Không parse được mảng APP_SHELL trong sw.js: ${err.message}`);
  }
  if (!Array.isArray(appShellList)) fail('APP_SHELL trong sw.js không phải là mảng hợp lệ.');
  const shellSet = new Set(appShellList);
  for (const ref of [...cssRefs, ...jsRefs]) {
    if (!shellSet.has(ref)) {
      fail(`Tệp ${ref} chưa có trong APP_SHELL của sw.js (sẽ thiếu khi chạy offline!).`);
    }
  }

  // 5. Verify version consistency across version.json, sw.js, js/12-dashboard-pwa.js
  if (!sw.includes(`const SW_VERSION = '${ver.version}'`)) fail('SW_VERSION trong sw.js không khớp version.json');
  if (!sw.includes(`const CACHE_NAME = 'chkn-pwa-v${ver.version}'`)) fail('CACHE_NAME trong sw.js không khớp version.json');
  const pwaJs = read('js/12-dashboard-pwa.js');
  if (!pwaJs.includes(`const APP_VERSION = '${ver.version}'`)) fail('APP_VERSION trong js/12-dashboard-pwa.js không khớp version.json');
  if (!pwaJs.includes(`const APP_BUILD = '${ver.build}'`)) fail('APP_BUILD trong js/12-dashboard-pwa.js không khớp version.json');

  // 6. Verify inline HTML event handler functions exist across js/*.js (stripping comments)
  const allJsNoComments = allJsText.replace(/\/\*[\s\S]*?\*\/|(^|[^:\\])\/\/[^\n]*/gm, '$1');
  const handlerMatches = [...html.matchAll(/\son(?:click|change|input|submit|keydown|keyup|focus|blur)=["']([^"']+)["']/gi)];
  const fnNames = new Set();
  for (const m of handlerMatches) {
    for (const fm of m[1].matchAll(/\b([a-zA-Z_$][\w$]*)\s*\(/g)) {
      const name = fm[1];
      if (!['if', 'for', 'while', 'switch', 'return', 'Number', 'String', 'Boolean', 'alert', 'confirm', 'close', 'open'].includes(name)) {
        fnNames.add(name);
      }
    }
  }
  const missingFns = [];
  for (const fn of fnNames) {
    const pat = new RegExp(`(?:function\\s+${fn}\\b|\\b(?:const|let|var)\\s+${fn}\\s*=|window\\.${fn}\\s*=)`);
    // Bỏ qua phương thức gọi trên đối tượng như event.stopPropagation() hoặc this.closest()
    const isDirectCall = new RegExp(`(?:^|[;\\s({!])${fn}\\s*\\(`);
    const hasDirect = handlerMatches.some(m => isDirectCall.test(m[1]));
    if (hasDirect && !pat.test(allJsNoComments)) missingFns.push(fn);
  }
  if (missingFns.length) {
    fail(`Các hàm gọi từ HTML nhưng không tìm thấy định nghĩa trong js/*.js: ${missingFns.join(', ')}`);
  }

  console.log(`✅ Kiểm tra hoàn tất: ${cssRefs.length} CSS, ${jsRefs.length} JS, sw.js APP_SHELL đầy đủ, ${iconSrcs.size} icon manifest, ${fnNames.size} handler HTML hợp lệ, phiên bản v${ver.version} (${ver.build}).`);
}

const args = process.argv.slice(2);
if (args[0] && args[0] !== '--check') {
  bumpFiles(args[0], args.slice(1).join(' ').trim());
}
runChecks();
