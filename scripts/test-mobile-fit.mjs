#!/usr/bin/env node
/**
 * Kiểm thử hiển thị Mobile-Fit thực tế trên Google Chrome Headless (360x800 & 412x915):
 *  - Kiểm tra tất cả 10 tab đều có scrollWidth <= innerWidth (0px tràn ngang)
 *  - Chỉ ra chính xác phần tử nào gây tràn nếu thất bại
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json'
};
const TABS = ['dash', 'hr', 'sched', 'att', 'exp', 'search', 'ocr', 'batch', 'radar', 'sync', 'equip', 'annual'];
const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 412, height: 915 }
];

async function waitForDevTools(port, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (r.ok) {
        const list = await r.json();
        const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch (_) {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Chrome DevTools không khởi động kịp.');
}

async function main() {
  const server = http.createServer((req, res) => {
    const u = (req.url || '/').split('?')[0];
    const rel = u === '/' ? 'index.html' : u.replace(/^\/+/, '');
    const fp = path.join(ROOT, rel);
    if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('Content-Type', MIME[path.extname(fp)] || 'application/octet-stream');
    fs.createReadStream(fp).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const httpPort = server.address().port;
  const debugPort = 9300 + Math.floor(Math.random() * 500);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chkn-chrome-'));

  const chrome = spawn('/usr/bin/google-chrome', [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${debugPort}`,
    'about:blank'
  ], { stdio: 'ignore' });

  let ws;
  let failed = false;
  try {
    const wsUrl = await waitForDevTools(debugPort);
    ws = new WebSocket(wsUrl);
    let seq = 0;
    const pending = new Map();
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m);
        pending.delete(m.id);
      }
    };
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });

    const send = (method, params = {}) => new Promise(resolve => {
      const id = ++seq;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evalJs = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
      return r.result && r.result.result ? r.result.result.value : null;
    };

    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 3, mobile: true });
    await send('Page.navigate', { url: `http://127.0.0.1:${httpPort}/` });
    await new Promise(r => setTimeout(r, 1400));
    await evalJs('if (typeof loadSampleCHKN === "function") loadSampleCHKN();');
    await new Promise(r => setTimeout(r, 350));

    for (const vp of VIEWPORTS) {
      await send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 3, mobile: true });
      await new Promise(r => setTimeout(r, 150));

      for (const t of TABS) {
        await evalJs(`if (typeof switchTab === "function") switchTab("${t}");`);
        await new Promise(r => setTimeout(r, 120));
        const rep = await evalJs(`(() => {
          const vw = window.innerWidth;
          const docSw = document.documentElement.scrollWidth;
          const bodySw = document.body.scrollWidth;
          const offenders = [];
          const squished = [];
          for (const el of document.querySelectorAll('*')) {
            const st = getComputedStyle(el);
            if (st.display === 'none' || st.visibility === 'hidden') continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (r.right > vw + 1) {
              let inScroll = false;
              let p = el.parentElement;
              while (p && p !== document.body && p !== document.documentElement) {
                const ps = getComputedStyle(p);
                if ((ps.overflowX === 'auto' || ps.overflowX === 'scroll' || ps.overflowX === 'hidden' || ps.overflowX === 'clip') && p.getBoundingClientRect().right <= vw + 1) {
                  inScroll = true;
                  break;
                }
                p = p.parentElement;
              }
              if (!inScroll) {
                offenders.push({
                  tag: el.tagName,
                  id: el.id || '',
                  cls: String(el.className || '').slice(0, 48),
                  right: Math.round(r.right),
                  w: Math.round(r.width)
                });
              }
            }
            // Phát hiện lỗi ép chữ thành cột dọc bất thường (như <summary> hay .badge dùng flex)
            if (el.matches('summary, .badge, .drive-status-banner, .msg')) {
              const txtLen = (el.textContent || '').trim().length;
              if (txtLen >= 25 && (st.display === 'flex' || st.display === 'inline-flex') && st.flexWrap === 'nowrap') {
                squished.push({ tag: el.tagName, cls: String(el.className || '').slice(0, 40), display: st.display, txt: (el.textContent || '').trim().slice(0, 40) });
              }
              if (el.matches('summary') && r.height > 110 && txtLen < 120) {
                squished.push({ tag: 'SUMMARY_TALL', h: Math.round(r.height), w: Math.round(r.width), txt: (el.textContent || '').trim().slice(0, 40) });
              }
            }
          }
          return { vw, docSw, bodySw, offenders: offenders.slice(0, 6), squished: squished.slice(0, 6) };
        })()`);

        const ok = rep && rep.docSw <= rep.vw && rep.bodySw <= rep.vw && rep.offenders.length === 0 && rep.squished.length === 0;
        if (!ok) {
          failed = true;
          console.error(`❌ [${vp.width}x${vp.height}] Tab "${t}" LỖI HIỂN THỊ: vw=${rep?.vw}, docSw=${rep?.docSw}, bodySw=${rep?.bodySw}`);
          if (rep?.offenders?.length) console.error('   Tràn ngang:', JSON.stringify(rep.offenders));
          if (rep?.squished?.length) console.error('   Ép cột dọc:', JSON.stringify(rep.squished));
        }
      }
      // Kiểm tra thêm hộp thoại Cổng Nạp & Chụp Nhanh 360° (#universalIntakeModal)
      await evalJs('if (typeof openUniversalIntakeModal === "function") openUniversalIntakeModal();');
      await new Promise(r => setTimeout(r, 150));
      const modalRep = await evalJs(`(() => {
        const vw = window.innerWidth;
        const box = document.querySelector('#universalIntakeModal .cmd-modal-box');
        const dz = document.getElementById('universalIntakeDropzone');
        const inp = document.getElementById('universalIntakeFileInput');
        if (!box || !dz || !inp) return { ok: false, reason: 'missing_dom' };
        const boxRect = box.getBoundingClientRect();
        const dzRect = dz.getBoundingClientRect();
        const inpSt = getComputedStyle(inp);
        return {
          ok: boxRect.right <= vw + 1 && box.scrollWidth <= box.clientWidth + 1 && dz.scrollWidth <= dz.clientWidth + 1 && dzRect.right <= vw + 1 && inpSt.display === 'none',
          vw,
          boxRight: Math.round(boxRect.right),
          boxOverflow: box.scrollWidth - box.clientWidth,
          dzOverflow: dz.scrollWidth - dz.clientWidth,
          inpDisplay: inpSt.display
        };
      })()`);
      await evalJs('if (typeof closeUniversalIntakeModal === "function") closeUniversalIntakeModal();');
      if (!modalRep || !modalRep.ok) {
        failed = true;
        console.error(`❌ [${vp.width}x${vp.height}] Hộp thoại #universalIntakeModal TRÀN NGANG:`, JSON.stringify(modalRep));
      }
      // Kiểm tra thêm Thẻ Giám sát Đồng bộ & Sao lưu (#syncHealthModal)
      await evalJs('if (typeof openSyncHealthModal === "function") openSyncHealthModal();');
      await new Promise(r => setTimeout(r, 120));
      const syncModalRep = await evalJs(`(() => {
        const vw = window.innerWidth;
        const box = document.querySelector('#syncHealthModal .cmd-modal-box');
        if (!box) return { ok: false, reason: 'missing_dom' };
        const r = box.getBoundingClientRect();
        return { ok: r.right <= vw + 1 && box.scrollWidth <= box.clientWidth + 1, vw, boxRight: Math.round(r.right), boxOverflow: box.scrollWidth - box.clientWidth };
      })()`);
      await evalJs('if (typeof closeSyncHealthModal === "function") closeSyncHealthModal();');
      if (!syncModalRep || !syncModalRep.ok) {
        failed = true;
        console.error(`❌ [${vp.width}x${vp.height}] Hộp thoại #syncHealthModal TRÀN NGANG:`, JSON.stringify(syncModalRep));
      }
      // Kiểm tra Hộp thư Quyết định Drive OCR (#inboxModal) — tiêu đề không bị ép cột dọc & thẻ duyệt không tràn ngang
      await evalJs(`
        pendingInboxItems = [{
          id: "t1", name: "QD_2072_HuanLuyen_PCCC_2026.pdf", url: "https://drive.google.com/",
          decisionNo: "2072/QĐ", signDate: "25/05/2026", year: "2026", retrain: "25/05/2029",
          detectedCycle: 3, isNewSubject: false, matchedSubjectStt: 1, proposedSubjectName: "PCCC",
          matches: [{ mnv: "10012", hoTen: "Hồ Văn Tâm", chucVu: "Tổ trưởng", prevYear: "2023", isDowngrade: false, courseCode: "2026/01", confidence: "Khớp 100%", checked: true }]
        }];
        if (typeof openInboxModal === "function") openInboxModal();
      `);
      await new Promise(r => setTimeout(r, 150));
      const inboxRep = await evalJs(`(() => {
        const vw = window.innerWidth;
        const box = document.querySelector('#inboxModal .cmd-modal-box');
        const hd = document.querySelector('#inboxModal .cmd-modal-hd');
        const title = document.querySelector('#inboxModal .modal-hd-title');
        if (!box || !hd || !title) return { ok: false, reason: 'missing_dom' };
        const br = box.getBoundingClientRect();
        const hr = hd.getBoundingClientRect();
        const tr = title.getBoundingClientRect();
        return {
          ok: br.right <= vw + 1 && box.scrollWidth <= box.clientWidth + 1 && hr.height <= 260 && tr.width >= 180,
          vw,
          boxOverflow: box.scrollWidth - box.clientWidth,
          hdHeight: Math.round(hr.height),
          titleWidth: Math.round(tr.width)
        };
      })()`);
      await evalJs('pendingInboxItems = []; if (typeof closeInboxModal === "function") closeInboxModal();');
      if (!inboxRep || !inboxRep.ok) {
        failed = true;
        console.error(`❌ [${vp.width}x${vp.height}] Hộp thoại Drive OCR #inboxModal LỖI HIỂN THỊ:`, JSON.stringify(inboxRep));
      }
      // Kiểm tra #trainingHistoryModal & #ocrVerifyPageModal không tràn ngang / không ép cột dọc
      for (const mId of ['trainingHistoryModal', 'ocrVerifyPageModal']) {
        await evalJs(`document.getElementById("${mId}")?.classList.add("open");`);
        await new Promise(r => setTimeout(r, 100));
        const mRep = await evalJs(`(() => {
          const vw = window.innerWidth;
          const box = document.querySelector('#${mId} .cmd-modal-box');
          const hd = document.querySelector('#${mId} .cmd-modal-hd');
          if (!box || !hd) return { ok: false, reason: 'missing_dom' };
          const br = box.getBoundingClientRect();
          const hr = hd.getBoundingClientRect();
          return { ok: br.right <= vw + 1 && box.scrollWidth <= box.clientWidth + 1 && hr.height <= 220, hdHeight: Math.round(hr.height), boxOverflow: box.scrollWidth - box.clientWidth };
        })()`);
        await evalJs(`document.getElementById("${mId}")?.classList.remove("open");`);
        if (!mRep || !mRep.ok) {
          failed = true;
          console.error(`❌ [${vp.width}x${vp.height}] Hộp thoại #${mId} LỖI HIỂN THỊ:`, JSON.stringify(mRep));
        }
      }
      if (!failed) {
        console.log(`✅ [${vp.width}x${vp.height}] Đủ 12/12 tab + Hộp thư Drive OCR + Cổng Nạp 360° + Soi trang OCR + Thẻ Giám sát Drive vừa khít 100%`);
      }
    }
  } finally {
    try { ws && ws.close(); } catch (_) {}
    try { chrome.kill('SIGKILL'); } catch (_) {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }

  if (failed) process.exit(1);
}

main().catch(err => {
  console.error('❌ Lỗi chạy kiểm thử Mobile-Fit:', err);
  process.exit(1);
});
