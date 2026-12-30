/* ==========================================================================
   20. DUYỆT NHIỀU MÔN THEO TỪNG NHÂN SỰ & SOI ẢNH CHỤP 1-1 (TAB 6 — CHÍNH THỨC v3.0.0)
       - Không sửa 1 byte nào của js/09-ocr-import-export.js (11 tệp lõi đóng băng).
       - Bọc mỏng renderOcrMatchesTable & commitOcrResultsToDb hoàn toàn trong file này:
         1) Thanh chọn nhanh 4–5 môn trong 1 Quyết định + thêm nhanh môn mới ngay tại chỗ.
         2) Gắn chip chọn môn riêng cho từng nhân sự (người 3 môn, người 1 môn...) + cảnh báo Giáo viên.
         3) Nút "👁️ Tr.X" ngay từng dòng nhân sự -> mở đối chiếu Kiểu A:
            2 khung song song trên PC (trái: ảnh trang PDF đã chụp 1-1 có xoay/lật trang;
            phải: đoạn chữ OCR tô vàng tên/MNV + tiêu đề môn học gần nhất) / 2 tab trên Android.
   ========================================================================== */
'use strict';

let ocrMultiSelectedCourseStts = []; // Danh sách STT môn đang mở trong Quyết định này
let ocrRowSubjectMap = new Map();    // mnv -> Set<stt>
let ocrVerifyState = {
  matchIdx: -1,
  pageNum: 1,
  totalPages: 1,
  rotation: 0,
  pdfDoc: null,
  fileRef: null,
  mobilePane: 'pdf' // 'pdf' | 'text'
};

function omNorm(s) {
  if (typeof strip === 'function') return strip(s);
  return String(s ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function omCleanMnv(m) {
  return typeof extractCleanMnv === 'function' ? extractCleanMnv(m) : String(m || '').trim();
}

function omGetActiveSourceFile() {
  if (typeof window !== 'undefined' && window.__lastUniversalOcrFile) {
    return window.__lastUniversalOcrFile;
  }
  try {
    if (typeof lastScanSource !== 'undefined' && lastScanSource) {
      if (lastScanSource.file) return lastScanSource.file;
      if (Array.isArray(lastScanSource.files) && lastScanSource.files.length) return lastScanSource.files[0];
    }
  } catch (_) {}
  return null;
}

function omGetScannedPagesText() {
  try {
    if (typeof lastScannedPages !== 'undefined' && Array.isArray(lastScannedPages) && lastScannedPages.length) {
      return lastScannedPages;
    }
  } catch (_) {}
  try {
    const rawPreview = document.getElementById('ocrRawTextPreview');
    const rawTa = document.getElementById('rawOcrTextarea');
    const rawText = (rawTa && rawTa.value) || (rawPreview && rawPreview.textContent) || '';
    if (rawText.trim()) return [{ page: 1, text: rawText }];
  } catch (_) {}
  return [];
}

/**
 * Đảm bảo có khung chọn nhiều môn ngay phía trên bảng duyệt #ocrMatchesBody.
 */
function ensureOcrMultiSubjectToolbar() {
  const tbody = document.getElementById('ocrMatchesBody');
  if (!tbody) return null;
  const tableWrap = tbody.closest('.table-wrap') || tbody.parentElement;
  if (!tableWrap || !tableWrap.parentElement) return null;

  let bar = document.getElementById('ocrMultiSubjectBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'ocrMultiSubjectBar';
    bar.className = 'panel-band';
    bar.style.marginBottom = '10px';
    tableWrap.parentElement.insertBefore(bar, tableWrap);
  }
  return bar;
}

function renderOcrMultiSubjectToolbar() {
  const bar = ensureOcrMultiSubjectToolbar();
  if (!bar) return;

  const catalog = (typeof subjectCatalog !== 'undefined' && Array.isArray(subjectCatalog)) ? subjectCatalog : [];
  const activeSet = new Set(ocrMultiSelectedCourseStts.map(Number));

  const chipsHtml = catalog.map(s => {
    const on = activeSet.has(Number(s.stt));
    return `<button type="button" class="btn sm ${on ? 'teal' : 'ghost'}" onclick="toggleOcrDecisionSubject(${Number(s.stt)})" style="font-size:12px">
      ${on ? '✓ ' : '+ '}${esc(s.name)}
    </button>`;
  }).join('');

  bar.innerHTML = `
    <div class="row center between" style="gap:8px;flex-wrap:wrap;margin-bottom:6px">
      <div class="small" style="font-weight:700;color:var(--teal)">
        🎓 Chế độ nhiều môn trong 1 Quyết định (${activeSet.size ? `đang bật ${activeSet.size} môn` : 'tắt — đang dùng 1 môn chung ở trên'})
      </div>
      <div class="row center" style="gap:6px;flex-wrap:wrap">
        ${activeSet.size ? `<button type="button" class="btn sm" onclick="applyAllDecisionSubjectsToAllRows()" title="Gắn tất cả môn đang bật cho mọi nhân sự được tick">⚡ Gắn tất cả môn cho mọi người</button>
        <button type="button" class="btn sm ghost" onclick="clearOcrMultiSubjects()" title="Tắt chế độ nhiều môn để quay về 1 môn chung">✕ Tắt nhiều môn</button>` : ''}
      </div>
    </div>
    <div class="row center" style="gap:5px;flex-wrap:wrap;max-height:110px;overflow-y:auto;padding:2px 0">
      ${chipsHtml || '<span class="small muted">Chưa có danh mục môn đào tạo — dùng ô bên dưới để thêm nhanh.</span>'}
    </div>
    <div class="row center" style="gap:6px;flex-wrap:wrap;margin-top:8px;padding-top:8px;border-top:1px dashed var(--ln)">
      <input type="text" id="omNewSubName" placeholder="➕ Thêm nhanh môn mới chưa có trong danh mục..." style="flex:1;min-width:200px" />
      <input type="number" id="omNewSubCycle" value="1" min="0" max="10" style="width:76px" title="Chu kỳ đào tạo lại (năm, 0 = không định kỳ)" />
      <span class="small muted">năm</span>
      <button type="button" class="btn sm primary" onclick="quickAddOcrMultiSubject()">➕ Thêm &amp; Chọn môn</button>
    </div>
  `;
}

function toggleOcrDecisionSubject(stt) {
  const num = Number(stt);
  if (!num) return;
  const idx = ocrMultiSelectedCourseStts.indexOf(num);
  if (idx >= 0) {
    ocrMultiSelectedCourseStts.splice(idx, 1);
    for (const set of ocrRowSubjectMap.values()) set.delete(num);
  } else {
    ocrMultiSelectedCourseStts.push(num);
    // Nếu nhân sự chưa gắn môn nào, tự gợi ý gắn môn mới thêm vào
    if (typeof currentOcrMatches !== 'undefined' && Array.isArray(currentOcrMatches)) {
      for (const m of currentOcrMatches) {
        if (!ocrRowSubjectMap.has(m.mnv)) ocrRowSubjectMap.set(m.mnv, new Set([num]));
      }
    }
  }
  renderOcrMultiSubjectToolbar();
  enhanceOcrMatchesRowsUi();
}

function clearOcrMultiSubjects() {
  ocrMultiSelectedCourseStts = [];
  ocrRowSubjectMap.clear();
  renderOcrMultiSubjectToolbar();
  enhanceOcrMatchesRowsUi();
}

function applyAllDecisionSubjectsToAllRows() {
  if (!ocrMultiSelectedCourseStts.length) return;
  if (typeof currentOcrMatches !== 'undefined' && Array.isArray(currentOcrMatches)) {
    for (const m of currentOcrMatches) {
      ocrRowSubjectMap.set(m.mnv, new Set(ocrMultiSelectedCourseStts));
    }
  }
  enhanceOcrMatchesRowsUi();
  if (typeof showToast === 'function') {
    showToast(`⚡ Đã gắn sẵn ${ocrMultiSelectedCourseStts.length} môn cho tất cả nhân sự trong bảng (anh có thể bấm tắt bớt từng môn cho từng người).`, 'ok');
  }
}

function quickAddOcrMultiSubject() {
  const nameInp = document.getElementById('omNewSubName');
  const cycInp = document.getElementById('omNewSubCycle');
  const rawName = String(nameInp ? nameInp.value : '').trim();
  if (!rawName) {
    if (typeof showToast === 'function') showToast('⚠️ Nhập tên môn học mới trước khi bấm Thêm.', 'warn');
    return null;
  }
  const cycle = Math.max(0, Number(cycInp ? cycInp.value : 1) || 0);
  const fullName = (cycle > 0 && !rawName.includes('(')) ? `${rawName} (ĐK ${cycle} năm)` : rawName;
  if (typeof subjectCatalog === 'undefined' || !Array.isArray(subjectCatalog)) return null;

  const existing = subjectCatalog.find(s => omNorm(s.name) === omNorm(fullName));
  let target = existing;
  if (!target) {
    const nextStt = subjectCatalog.reduce((mx, s) => Math.max(mx, Number(s.stt) || 0), 0) + 1;
    target = { stt: nextStt, name: fullName, cycle };
    subjectCatalog.push(target);
    if (typeof initBatchSubjects === 'function') {
      try { initBatchSubjects(); } catch (_) {}
    }
    if (typeof populateOcrCourseSelect === 'function') {
      try { populateOcrCourseSelect(); } catch (_) {}
    }
  }
  if (!ocrMultiSelectedCourseStts.includes(target.stt)) {
    ocrMultiSelectedCourseStts.push(target.stt);
  }
  if (nameInp) nameInp.value = '';
  renderOcrMultiSubjectToolbar();
  enhanceOcrMatchesRowsUi();
  if (typeof showToast === 'function') {
    showToast(`✅ Đã thêm môn "${target.name}" vào danh mục & chọn sẵn cho Quyết định này!`, 'ok');
  }
  return target;
}

function toggleOcrRowSubject(mnv, stt) {
  const num = Number(stt);
  if (!mnv || !num) return;
  if (!ocrRowSubjectMap.has(mnv)) ocrRowSubjectMap.set(mnv, new Set());
  const set = ocrRowSubjectMap.get(mnv);
  if (set.has(num)) set.delete(num);
  else set.add(num);
  enhanceOcrMatchesRowsUi();
}

function getOcrRowSelectedSubjects(mnv) {
  if (!ocrMultiSelectedCourseStts.length) return [];
  const set = ocrRowSubjectMap.get(mnv);
  if (!set) return [];
  return Array.from(set).filter(stt => ocrMultiSelectedCourseStts.includes(Number(stt)));
}

/**
 * Nâng cấp giao diện từng dòng trong #ocrMatchesBody sau khi hàm gốc render xong:
 * - Biến cột "Tr.X" thành nút bấm "👁️ Xem Tr.X" mở đối chiếu trang PDF + OCR.
 * - Thêm hàng chip chọn môn riêng cho từng nhân sự khi bật chế độ nhiều môn.
 */
function enhanceOcrMatchesRowsUi() {
  renderOcrMultiSubjectToolbar();
  const tbody = document.getElementById('ocrMatchesBody');
  if (!tbody || typeof currentOcrMatches === 'undefined' || !Array.isArray(currentOcrMatches) || !currentOcrMatches.length) return;

  const catalog = (typeof subjectCatalog !== 'undefined' && Array.isArray(subjectCatalog)) ? subjectCatalog : [];
  const subByStt = new Map(catalog.map(s => [Number(s.stt), s]));

  const rows = tbody.querySelectorAll('tr');
  rows.forEach((tr, idx) => {
    const m = currentOcrMatches[idx];
    if (!m) return;
    const tds = tr.querySelectorAll('td');
    if (tds.length < 4) return;

    // 1. Nâng cấp cột Trang (td[1]) thành nút bấm "👁️ Xem Tr.X"
    const pageTd = tds[1];
    pageTd.innerHTML = `<button type="button" class="btn sm ghost" onclick="openOcrPageVerifyModal(${idx})" title="Mở đối chiếu trang gốc PDF & đoạn chữ OCR của ${esc(m.hoTen)}" style="white-space:nowrap;padding:3px 7px">👁️ Tr.${Number(m.page) || 1}</button>`;

    // 1b. Cảnh báo ngay nếu dòng khớp là "Giáo viên / Giảng viên" (không phải học viên)
    const nameTd = tds[3];
    const isTeacher = /\b(?:gi[áa]o\s*vi[êe]n|gi[ảa]ng\s*vi[êe]n|c[áa]n\s*b[ộo]\s*coi\s*thi)\b/i.test(String(m.rawLine || ''));
    if (isTeacher && !nameTd.querySelector('.om-teacher-warn')) {
      const warn = document.createElement('div');
      warn.className = 'om-teacher-warn';
      warn.innerHTML = `<span class="pill soon" style="font-size:11px;margin-top:3px">⚠️ Ghi nhận là Giáo viên (kiểm tra lại)</span>`;
      nameTd.appendChild(warn);
    }

    // 2. Gắn chip chọn môn riêng cho từng nhân sự ngay dưới họ tên (td[3])
    let chipWrap = nameTd.querySelector('.om-row-sub-wrap');
    if (ocrMultiSelectedCourseStts.length) {
      if (!chipWrap) {
        chipWrap = document.createElement('div');
        chipWrap.className = 'om-row-sub-wrap';
        chipWrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;margin-top:5px';
        nameTd.appendChild(chipWrap);
      }
      const chosen = ocrRowSubjectMap.get(m.mnv) || new Set();
      chipWrap.innerHTML = ocrMultiSelectedCourseStts.map(stt => {
        const sub = subByStt.get(Number(stt));
        if (!sub) return '';
        const on = chosen.has(Number(stt));
        const shortName = sub.name.length > 26 ? sub.name.slice(0, 25) + '…' : sub.name;
        return `<button type="button" class="btn sm ${on ? 'teal' : 'ghost'}" data-mnv="${esc(m.mnv)}" data-stt="${Number(stt)}" onclick="toggleOcrRowSubject(this.dataset.mnv, Number(this.dataset.stt))" style="font-size:11px;padding:2px 6px" title="${esc(sub.name)}">${on ? '✓ ' : ''}${esc(shortName)}</button>`;
      }).join('');
    } else if (chipWrap) {
      chipWrap.remove();
    }
  });
}

/* ==========================================================================
   CỬA SỔ SOI TRANG GỐC KIỂU A (2 KHUNG SONG SONG PC / 2 TAB ANDROID)
   ========================================================================== */

/**
 * Tìm đoạn chữ OCR quanh tên/MNV nhân sự và tự trích tiêu đề môn học / số QĐ gần nhất phía trên.
 */
function extractOcrContextForMatch(matchObj) {
  const pages = omGetScannedPagesText();
  // Ưu tiên tìm NGAY TRONG ĐÚNG TRANG matchObj.page (khớp 1-1 với ảnh chụp bên trái)
  const exactPageObj = pages.find(p => Number(p.page) === Number(matchObj.page));
  const targetText = (exactPageObj && exactPageObj.text)
    ? String(exactPageObj.text)
    : pages.map(p => p.text || '').join('\n\n--- TRANG ---\n\n');
  const lines = targetText.split(/\r?\n/);
  const cleanMnv = omCleanMnv(matchObj.mnv).replace(/^0+/, '');
  const normName = omNorm(matchObj.hoTen);

  let hitLineIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if ((cleanMnv && cleanMnv.length >= 4 && ln.includes(cleanMnv)) || (normName && normName.length >= 6 && omNorm(ln).includes(normName))) {
      hitLineIdx = i;
      break;
    }
  }

  // Tìm tiêu đề môn học / khóa học / Quyết định gần nhất phía trên dòng trúng
  let detectedHeading = '';
  if (hitLineIdx >= 0) {
    for (let i = hitLineIdx; i >= Math.max(0, hitLineIdx - 45); i--) {
      const ln = lines[i].trim();
      if (/(?:tên khóa học|khóa học|môn học|chuyên đề|bồi dưỡng|huấn luyện|quyết định\s*số|về việc\s*công nhận)/i.test(ln) && ln.length >= 12) {
        detectedHeading = ln;
        break;
      }
    }
  }

  const start = hitLineIdx >= 0 ? Math.max(0, hitLineIdx - 8) : 0;
  const end = hitLineIdx >= 0 ? Math.min(lines.length, hitLineIdx + 10) : Math.min(lines.length, 25);
  const snippetLines = lines.slice(start, end).map((ln, offset) => ({
    text: ln,
    isHit: (start + offset) === hitLineIdx
  }));

  return {
    hitLineIdx,
    totalLines: lines.length,
    detectedHeading,
    snippetLines
  };
}

function setOcrVerifyMobilePane(paneKey) {
  ocrVerifyState.mobilePane = paneKey === 'text' ? 'text' : 'pdf';
  const pdfPane = document.getElementById('omVerifyPdfPane');
  const txtPane = document.getElementById('omVerifyTextPane');
  const btnPdf = document.getElementById('omBtnTabPdf');
  const btnTxt = document.getElementById('omBtnTabText');
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  if (btnPdf) btnPdf.classList.toggle('active', ocrVerifyState.mobilePane === 'pdf');
  if (btnTxt) btnTxt.classList.toggle('active', ocrVerifyState.mobilePane === 'text');
  if (pdfPane && txtPane) {
    if (isMobile) {
      pdfPane.hidden = ocrVerifyState.mobilePane !== 'pdf';
      txtPane.hidden = ocrVerifyState.mobilePane !== 'text';
    } else {
      pdfPane.hidden = false;
      txtPane.hidden = false;
    }
  }
}

async function ensureOcrVerifyPdfDocLoaded() {
  const file = ocrVerifyState.fileRef;
  if (!file || !/\.pdf$/i.test(String(file.name || ''))) return null;
  if (ocrVerifyState.pdfDoc) return ocrVerifyState.pdfDoc;
  const pdfLib = typeof ensureLib === 'function' ? await ensureLib('pdfjsLib') : window.pdfjsLib;
  if (!pdfLib) throw new Error('Chưa tải thư viện PDF.js');
  const buf = await file.arrayBuffer();
  ocrVerifyState.pdfDoc = await pdfLib.getDocument({ data: buf }).promise;
  ocrVerifyState.totalPages = ocrVerifyState.pdfDoc.numPages || 1;
  return ocrVerifyState.pdfDoc;
}

async function renderOcrVerifyPdfPage() {
  const canvas = document.getElementById('omVerifyCanvas');
  const imgEl = document.getElementById('omVerifyImg');
  const msgEl = document.getElementById('omVerifyPdfMsg');
  const pageLbl = document.getElementById('omVerifyPageLabel');
  const pageInp = document.getElementById('omVerifyPageInput');

  // ƯU TIÊN SỐ 1 (Phương án 1): Show thẳng ảnh chụp JPEG đã gắn chết 1-1 với đúng trang OCR này!
  const snaps = (typeof window !== 'undefined' && window.__chknOcrPageSnapshots) ? window.__chknOcrPageSnapshots : null;
  const snapUrl = snaps && snaps[ocrVerifyState.pageNum];
  if (snapUrl) {
    const snapTotal = Math.max(Number(window.__chknOcrTotalPages) || 0, Object.keys(snaps).length, ocrVerifyState.totalPages);
    ocrVerifyState.totalPages = snapTotal;
    if (pageLbl) pageLbl.textContent = `/ ${ocrVerifyState.totalPages}`;
    if (pageInp) {
      pageInp.value = String(ocrVerifyState.pageNum);
      pageInp.max = String(ocrVerifyState.totalPages);
    }
    if (canvas) canvas.hidden = true;
    if (msgEl) msgEl.hidden = true;
    if (imgEl) {
      imgEl.hidden = false;
      imgEl.src = snapUrl;
      imgEl.style.transform = ocrVerifyState.rotation ? `rotate(${ocrVerifyState.rotation}deg)` : '';
    }
    return;
  }

  if (pageLbl) pageLbl.textContent = `/ ${ocrVerifyState.totalPages}`;
  if (pageInp) {
    pageInp.value = String(ocrVerifyState.pageNum);
    pageInp.max = String(ocrVerifyState.totalPages);
  }

  const file = ocrVerifyState.fileRef;
  if (!file) {
    if (canvas) canvas.hidden = true;
    if (imgEl) imgEl.hidden = true;
    if (msgEl) {
      msgEl.hidden = false;
      msgEl.textContent = 'Không còn tệp PDF/Ảnh gốc trong phiên hiện tại — anh xem đoạn chữ OCR tô sáng ở khung bên cạnh.';
    }
    return;
  }

  const ext = String(file.name || '').split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(ext)) {
    if (canvas) canvas.hidden = true;
    if (msgEl) msgEl.hidden = true;
    if (imgEl) {
      if (ocrVerifyState.objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try { URL.revokeObjectURL(ocrVerifyState.objectUrl); } catch (_) {}
      }
      ocrVerifyState.objectUrl = URL.createObjectURL(file);
      imgEl.hidden = false;
      imgEl.src = ocrVerifyState.objectUrl;
      imgEl.style.transform = `rotate(${ocrVerifyState.rotation}deg)`;
    }
    return;
  }

  if (ext === 'pdf') {
    try {
      if (imgEl) imgEl.hidden = true;
      if (msgEl) { msgEl.hidden = false; msgEl.textContent = '⏳ Đang hiển thị trang PDF gốc...'; }
      await ensureOcrVerifyPdfDocLoaded();
      if (ocrVerifyState.pageNum > ocrVerifyState.totalPages) ocrVerifyState.pageNum = ocrVerifyState.totalPages;
      if (pageLbl) pageLbl.textContent = `/ ${ocrVerifyState.totalPages}`;
      if (pageInp) {
        pageInp.value = String(ocrVerifyState.pageNum);
        pageInp.max = String(ocrVerifyState.totalPages);
      }
      const page = await ocrVerifyState.pdfDoc.getPage(ocrVerifyState.pageNum);
      const viewport = page.getViewport({ scale: 1.45, rotation: (page.rotate + ocrVerifyState.rotation) % 360 });
      if (canvas) {
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.hidden = false;
        const ctx = canvas.getContext('2d');
        await page.render({ canvasContext: ctx, viewport }).promise;
      }
      if (msgEl) msgEl.hidden = true;
    } catch (err) {
      if (canvas) canvas.hidden = true;
      if (msgEl) {
        msgEl.hidden = false;
        msgEl.textContent = 'Không hiển thị được ảnh PDF: ' + (err.message || err);
      }
    }
  }
}

async function stepOcrVerifyPage(delta) {
  const next = Math.max(1, Math.min(ocrVerifyState.totalPages, ocrVerifyState.pageNum + delta));
  if (next === ocrVerifyState.pageNum) return;
  ocrVerifyState.pageNum = next;
  await renderOcrVerifyPdfPage();
}

async function jumpOcrVerifyPage(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return;
  const clamped = Math.max(1, Math.min(ocrVerifyState.totalPages, Math.round(num)));
  ocrVerifyState.pageNum = clamped;
  await renderOcrVerifyPdfPage();
}

async function rotateOcrVerifyPage() {
  ocrVerifyState.rotation = (ocrVerifyState.rotation + 90) % 360;
  await renderOcrVerifyPdfPage();
}

async function openOcrPageVerifyModal(matchIdx) {
  if (typeof currentOcrMatches === 'undefined' || !currentOcrMatches[matchIdx]) return;
  const m = currentOcrMatches[matchIdx];
  const bd = document.getElementById('ocrVerifyPageModal');
  if (!bd) return;

  const srcFile = omGetActiveSourceFile();
  const sameFile = srcFile && ocrVerifyState.fileRef === srcFile;
  ocrVerifyState.matchIdx = matchIdx;
  ocrVerifyState.pageNum = Math.max(1, Number(m.page) || 1);
  ocrVerifyState.rotation = 0;
  if (!sameFile) {
    if (ocrVerifyState.objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try { URL.revokeObjectURL(ocrVerifyState.objectUrl); } catch (_) {}
      ocrVerifyState.objectUrl = '';
    }
    if (ocrVerifyState.pdfDoc && typeof ocrVerifyState.pdfDoc.destroy === 'function') {
      try { await ocrVerifyState.pdfDoc.destroy(); } catch (_) {}
    }
    ocrVerifyState.fileRef = srcFile;
    ocrVerifyState.pdfDoc = null;
    ocrVerifyState.totalPages = Math.max(1, Number(m.page) || 1);
  }

  const snaps = (typeof window !== 'undefined' && window.__chknOcrPageSnapshots) ? window.__chknOcrPageSnapshots : null;
  const hasDirectSnap = !!(snaps && snaps[ocrVerifyState.pageNum]);
  if (hasDirectSnap) {
    ocrVerifyState.totalPages = Math.max(Number(window.__chknOcrTotalPages) || 0, Object.keys(snaps).length, ocrVerifyState.pageNum);
  }

  const ctx = extractOcrContextForMatch(m);

  // Chỉ chạy dò PDF dự phòng nếu KHÔNG có ảnh chụp 1-1 sẵn
  if (!hasDirectSnap) {
    try {
      const doc = await ensureOcrVerifyPdfDocLoaded();
      if (doc && ocrVerifyState.totalPages > 1) {
        const cleanMnv = omCleanMnv(m.mnv).replace(/^0+/, '');
        const normName = omNorm(m.hoTen);
        let exactTextPage = 0;
        const scanLimit = Math.min(ocrVerifyState.totalPages, 30);
        for (let p = 1; p <= scanLimit; p++) {
          try {
            const pg = await doc.getPage(p);
            const tc = await pg.getTextContent();
            const pTxt = (tc.items || []).map(it => it.str || '').join(' ');
            if (!pTxt || pTxt.length < 15) continue;
            if ((cleanMnv && cleanMnv.length >= 4 && pTxt.includes(cleanMnv)) || (normName && normName.length >= 6 && omNorm(pTxt).includes(normName))) {
              exactTextPage = p;
              break;
            }
          } catch (_) {}
        }
        if (exactTextPage > 0) ocrVerifyState.pageNum = exactTextPage;
      }
    } catch (_) {}
  }

  const titleEl = document.getElementById('omVerifyTitle');
  if (titleEl) {
    titleEl.textContent = `👁️ Đối chiếu: ${m.hoTen} (${omCleanMnv(m.mnv)}) — Trang ${ocrVerifyState.pageNum}/${ocrVerifyState.totalPages}`;
  }

  const headEl = document.getElementById('omVerifyHeadingHint');
  if (headEl) {
    headEl.innerHTML = ctx.detectedHeading
      ? `<b>📌 Khóa học / Môn phát hiện phía trên:</b> ${esc(ctx.detectedHeading)}`
      : `<span class="muted">Không trích được dòng tiêu đề khóa học phía trên — anh xem trực tiếp ảnh chụp trang gốc bên trái.</span>`;
  }

  const txtEl = document.getElementById('omVerifyTextSnippet');
  if (txtEl) {
    txtEl.innerHTML = ctx.snippetLines.length
      ? ctx.snippetLines.map(ln =>
          `<div style="padding:3px 6px;border-radius:5px;${ln.isHit ? 'background:#fef08a;color:#1e293b;font-weight:700' : ''}">${esc(ln.text) || '&nbsp;'}</div>`
        ).join('')
      : `<div class="muted small">${esc(m.rawLine || 'Không có đoạn văn bản trích xuất.')}</div>`;
  }

  bd.classList.add('open');
  setOcrVerifyMobilePane('pdf');
  await renderOcrVerifyPdfPage();
}

function closeOcrPageVerifyModal() {
  const bd = document.getElementById('ocrVerifyPageModal');
  if (bd) bd.classList.remove('open');
  if (ocrVerifyState.objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try { URL.revokeObjectURL(ocrVerifyState.objectUrl); } catch (_) {}
    ocrVerifyState.objectUrl = '';
  }
}

/* ==========================================================================
   LƯU NHIỀU MÔN CHO TỪNG NHÂN SỰ (BỌC MỎNG commitOcrResultsToDb)
   ========================================================================== */

async function commitMultiSubjectOcrResults() {
  if (!records.length) return alert('Hãy nạp danh sách nhân sự gốc (ở Tab 5) trước khi lưu kết quả khóa học.');
  const selectedRows = [];
  document.querySelectorAll('.ocr-row-chk').forEach(chk => {
    if (chk.checked) {
      const idx = Number(chk.dataset.idx);
      const codeInput = document.querySelector(`.ocr-row-code[data-idx="${idx}"]`);
      const m = currentOcrMatches[idx];
      if (!m) return;
      selectedRows.push({
        ...m,
        code: codeInput ? codeInput.value.trim() : '',
        subjectStts: getOcrRowSelectedSubjects(m.mnv)
      });
    }
  });

  if (!selectedRows.length) return alert('Chưa có nhân sự nào được tích chọn để lưu.');

  const rowsWithSubs = selectedRows.filter(r => r.subjectStts.length > 0);
  if (!rowsWithSubs.length) {
    return alert('Bạn đang bật chế độ nhiều môn nhưng chưa tick môn nào cho nhân sự được chọn. Hãy bấm chọn chip môn dưới tên từng nhân sự hoặc bấm "⚡ Gắn tất cả môn cho mọi người"!');
  }

  const year = document.getElementById('ocrYear')?.value.trim() || '';
  const retrain = document.getElementById('ocrRetrain')?.value.trim() || '';
  const decision = document.getElementById('ocrDecision')?.value.trim() || '';
  const subByStt = new Map(subjectCatalog.map(s => [Number(s.stt), s]));

  // Gom lịch sử cập nhật theo từng môn để giữ 100% tính năng Hoàn tác gốc!
  const historyByStt = new Map(); // stt -> entries[]
  let totalPairsSaved = 0;
  const affectedPeople = new Set();

  records = records.map(r => {
    const shaped = typeof ensureRecordShape === 'function' ? ensureRecordShape(r) : r;
    const row = rowsWithSubs.find(x => x.mnv === shaped.mnv);
    if (!row) return shaped;

    const canCu = row.code ? `${decision} (Mã: ${row.code})` : (decision || 'Đã hoàn thành');
    for (const stt of row.subjectStts) {
      const targetSub = subByStt.get(Number(stt));
      if (!targetSub) continue;
      if (!historyByStt.has(targetSub.stt)) historyByStt.set(targetSub.stt, []);
      const tIdx = shaped.trainings.findIndex(t => Number(t.stt) === Number(targetSub.stt));
      if (tIdx >= 0) {
        const oldT = shaped.trainings[tIdx];
        historyByStt.get(targetSub.stt).push({
          mnv: shaped.mnv,
          hoTen: shaped.hoTen,
          newYear: year,
          newRetrain: retrain,
          newCanCu: canCu,
          prev: { namHoc: oldT.namHoc || '', daoTaoLai: oldT.daoTaoLai || '', canCu: oldT.canCu || '' },
          undone: false
        });
        shaped.trainings[tIdx] = {
          stt: targetSub.stt,
          chuyenDe: targetSub.name,
          namHoc: year || oldT.namHoc,
          daoTaoLai: retrain || oldT.daoTaoLai,
          canCu
        };
      } else {
        historyByStt.get(targetSub.stt).push({
          mnv: shaped.mnv,
          hoTen: shaped.hoTen,
          newYear: year,
          newRetrain: retrain,
          newCanCu: canCu,
          prev: null,
          undone: false
        });
        shaped.trainings.push({
          stt: targetSub.stt,
          chuyenDe: targetSub.name,
          namHoc: year,
          daoTaoLai: retrain,
          canCu
        });
      }
      totalPairsSaved++;
      affectedPeople.add(shaped.hoTen);
    }
    return shaped;
  });

  const hasSaveDb = typeof saveAllToDB === 'function';
  if (hasSaveDb) await saveAllToDB(records);
  if (typeof recordTrainingUpdateHistory === 'function') {
    for (const [stt, entries] of historyByStt.entries()) {
      const sub = subByStt.get(Number(stt));
      if (!sub || !entries.length) continue;
      recordTrainingUpdateHistory({
        source: 'Quét Quyết định (Nhiều môn)',
        subjectStt: sub.stt,
        subjectName: sub.name,
        isNewSubject: false,
        year,
        retrain,
        decision,
        entries
      });
    }
  }
  if (!hasSaveDb) {
    if (typeof renderMainTable === 'function') renderMainTable();
    if (typeof renderDashboardTab === 'function') renderDashboardTab();
  }
  if (typeof renderRadar === 'function') renderRadar();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
  if (typeof markDirty === 'function') {
    markDirty(`Đã lưu ${totalPairsSaved} lượt môn cho ${affectedPeople.size} nhân sự`);
  }

  if (typeof showToast === 'function') {
    showToast(`✅ Đã lưu ${totalPairsSaved} lượt môn đào tạo cho ${affectedPeople.size} nhân sự (${historyByStt.size} môn khác nhau)!`, 'ok');
  }
  return { ok: true, totalPairsSaved, peopleCount: affectedPeople.size, subjectCount: historyByStt.size };
}

function installOcrMultiSubjectHook() {
  const g = typeof globalThis !== 'undefined' ? globalThis : window;
  if (!g || g.__chknOcrMultiSubjectHooked) return;

  if (typeof g.renderOcrMatchesTable === 'function') {
    const origRender = g.renderOcrMatchesTable;
    g.renderOcrMatchesTable = function wrappedRenderOcrMatchesTable() {
      const res = origRender();
      enhanceOcrMatchesRowsUi();
      return res;
    };
  }

  if (typeof g.commitOcrResultsToDb === 'function') {
    const origCommit = g.commitOcrResultsToDb;
    g.commitOcrResultsToDb = async function wrappedCommitOcrResultsToDb() {
      if (ocrMultiSelectedCourseStts.length > 0) {
        return commitMultiSubjectOcrResults();
      }
      return origCommit();
    };
  }

  g.__chknOcrMultiSubjectHooked = true;
}

installOcrMultiSubjectHook();

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', installOcrMultiSubjectHook);
  window.addEventListener('resize', () => {
    const bd = document.getElementById('ocrVerifyPageModal');
    if (bd && bd.classList.contains('open')) setOcrVerifyMobilePane(ocrVerifyState.mobilePane);
  });
}
