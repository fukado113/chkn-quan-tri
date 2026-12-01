#!/usr/bin/env node
/**
 * Đồng bộ 1 nguồn sự thật duy nhất (Root Web App) vào 2 vỏ App riêng biệt:
 *   - apps/desktop-tauri/dist-web/   (Windows .exe — Tauri v2)
 *   - apps/mobile-capacitor/www/     (Android .apk — Capacitor)
 *
 * Tự động nhúng ./native-bridge.js riêng của từng nền tảng vào bản index.html copy
 * mà KHÔNG làm thay đổi index.html gốc (GitHub Pages / PWA vẫn sạch 100%).
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const COPY_DIRS = ['css', 'js', 'icons'];
const COPY_FILES = ['index.html', 'manifest.webmanifest', 'version.json'];

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function syncTarget(targetDir, bridgeFile) {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  for (const dir of COPY_DIRS) {
    const src = path.join(ROOT, dir);
    if (fs.existsSync(src)) copyDirRecursive(src, path.join(targetDir, dir));
  }
  for (const file of COPY_FILES) {
    const src = path.join(ROOT, file);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(targetDir, file));
  }

  // Copy native-bridge.js của shell đó và nhúng ngay trước 01-core-state.js trong bản copy
  if (fs.existsSync(bridgeFile)) {
    fs.copyFileSync(bridgeFile, path.join(targetDir, 'native-bridge.js'));
    const htmlPath = path.join(targetDir, 'index.html');
    let html = fs.readFileSync(htmlPath, 'utf8');
    html = html.replace(
      '<script src="./js/01-core-state.js"></script>',
      '<script src="./native-bridge.js"></script>\n<script src="./js/01-core-state.js"></script>'
    );
    fs.writeFileSync(htmlPath, html, 'utf8');
  }
}

const tauriOut = path.join(ROOT, 'apps', 'desktop-tauri', 'dist-web');
const tauriBridge = path.join(ROOT, 'apps', 'desktop-tauri', 'native-bridge.js');
syncTarget(tauriOut, tauriBridge);

const capOut = path.join(ROOT, 'apps', 'mobile-capacitor', 'www');
const capBridge = path.join(ROOT, 'apps', 'mobile-capacitor', 'native-bridge.js');
syncTarget(capOut, capBridge);

console.log('✅ Đã đồng bộ mã nguồn Web gốc vào:');
console.log('   - apps/desktop-tauri/dist-web/ (Windows Tauri)');
console.log('   - apps/mobile-capacitor/www/   (Android Capacitor)');
