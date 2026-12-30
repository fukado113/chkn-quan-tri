#!/usr/bin/env node
/**
 * Đóng gói toàn bộ Hệ thống Quản trị Đội CHKN thành 1 tệp HTML ngoại tuyến duy nhất:
 *   dist/CHKN_QuanTri_v<version>_Offline.html
 *
 * Chạy được trực tiếp bằng Chrome/Edge/Firefox trên PC hoặc điện thoại kể cả khi mất mạng hoàn toàn.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const ver = JSON.parse(read('version.json'));
let html = read('index.html');

// 1. Nhúng trực tiếp toàn bộ tệp CSS cục bộ
html = html.replace(/<link\s+rel=["']stylesheet["']\s+href=["'](\.\/css\/[^"']+)["']\s*\/?>/gi, (_m, href) => {
  const rel = href.replace(/^\.\//, '');
  const css = read(rel).replace(/<\/style(?=\s|>)/gi, '<\\/style');
  return `<style data-bundled="${rel}">\n${css}\n</style>`;
});

// 2. Nhúng trực tiếp toàn bộ tệp JS cục bộ (và kiểm tra cú pháp trước khi nhúng)
let combinedJs = '';
html = html.replace(/<script\s+src=["'](\.\/js\/[^"']+)["']><\/script>/gi, (_m, src) => {
  const rel = src.replace(/^\.\//, '');
  const code = read(rel);
  new vm.Script(code, { filename: rel });
  combinedJs += '\n;\n' + code;
  // Tránh chuỗi </script> (kể cả có khoảng trắng trước >) nằm bên trong literal làm vỡ thẻ HTML
  const safeCode = code.replace(/<\/script(?=\s|>)/gi, '<\\/script');
  return `<script data-bundled="${rel}">\n${safeCode}\n</script>`;
});
new vm.Script(combinedJs, { filename: 'offline-bundle-combined.js' });

// 3. Nhúng icon PNG dạng data:image/png;base64 để hiển thị biểu tượng cả khi mở file:// cục bộ
const iconPath = path.join(ROOT, 'icons/icon-192.png');
if (fs.existsSync(iconPath)) {
  const iconB64 = fs.readFileSync(iconPath).toString('base64');
  const dataUri = `data:image/png;base64,${iconB64}`;
  html = html.replace(/href=["'](?:\.\/)?icons\/icon-192\.png["']/g, `href="${dataUri}"`);
}

// 4. Gỡ liên kết manifest ngoài để tránh cảnh báo CORS khi mở qua file://
html = html.replace(/<link\s+rel=["']manifest["'][^>]*>\s*/i, '');

const distDir = path.join(ROOT, 'dist');
fs.mkdirSync(distDir, { recursive: true });
const outFile = `CHKN_QuanTri_v${ver.version}_Offline.html`;
const outPath = path.join(distDir, outFile);
fs.writeFileSync(outPath, html, 'utf8');

const kb = Math.round(fs.statSync(outPath).size / 1024);
console.log(`✅ Đã đóng gói bản Offline 1 tệp: dist/${outFile} (${kb} KB)`);
