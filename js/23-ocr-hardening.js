/* ==========================================================================
   23. HỆ THỐNG CHỐNG LỖI OCR 4 LỚP (ZERO-API-KEY)
       - Lớp 1: Tự lọc con dấu đỏ, chuẩn hóa tương phản Canvas, cắt dải bảng dày
       - Lớp 2: Điều phối Google Drive OCR v2.6 (lấy cấu trúc bảng tables + text)
       - Lớp 3: Khớp mờ 37 nhân sự Đội CHKN, sửa lỗi ký tự theo ngữ cảnh cột,
                gắn cờ suspect & nối tiêu đề bảng nhiều trang
   ========================================================================== */
'use strict';

function ocrNormText(s) {
  if (typeof infoHubNorm === 'function') return infoHubNorm(s);
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/* --------------------------------------------------------------------------
   1. TIỀN XỬ LÝ ẢNH CANVAS (TỰ ĐỘNG LỌC DẤU ĐỎ + TĂNG TƯƠNG PHẢN + CẮT DẢI BẢNG)
   -------------------------------------------------------------------------- */
function removeRedStampOnCanvas(canvas) {
  if (!canvas || !canvas.width || !canvas.height) return { applied: false, redRatio: 0 };
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || typeof ctx.getImageData !== 'function') return { applied: false, redRatio: 0 };

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;
  const totalPixels = canvas.width * canvas.height;
  if (!totalPixels) return { applied: false, redRatio: 0 };

  let redCount = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (r > 130 && (r - g) > 45 && (r - b) > 45) redCount++;
  }
  const redRatio = redCount / totalPixels;
  if (redRatio <= 0.003) {
    return { applied: false, redRatio };
  }

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (r > 130 && (r - g) > 45 && (r - b) > 45) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return { applied: true, redRatio };
}

function enhanceCanvasForOcr(srcCanvas, opts = {}) {
  if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) return srcCanvas;
  const minW = opts.minWidth || 1400;
  const maxW = opts.maxWidth || 2400;
  let scale = 1;
  if (srcCanvas.width < minW) {
    scale = Math.min(maxW / srcCanvas.width, Math.max(1.25, minW / srcCanvas.width));
  } else if (srcCanvas.width > maxW) {
    scale = maxW / srcCanvas.width;
  }

  const out = document.createElement('canvas');
  out.width = Math.round(srcCanvas.width * scale);
  out.height = Math.round(srcCanvas.height * scale);
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, 0, 0, out.width, out.height);

  // 1. Tự lọc con dấu đỏ nếu ảnh có dấu đỏ (> 0.3% pixel)
  removeRedStampOnCanvas(out);

  // 2. Kéo nhẹ tương phản để khử nền xám bóng đổ mà vẫn giữ nét chữ mảnh
  try {
    const imgData = ctx.getImageData(0, 0, out.width, out.height);
    const d = imgData.data;
    let minL = 255, maxL = 0;
    for (let i = 0; i < d.length; i += 16) {
      const lum = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
      if (lum < minL) minL = lum;
      if (lum > maxL) maxL = lum;
    }
    const span = maxL - minL;
    if (span >= 35 && (minL > 15 || maxL < 238)) {
      const factor = 255 / span;
      for (let i = 0; i < d.length; i += 4) {
        const lum = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
        let v = Math.round((lum - minL) * factor);
        if (v > 232) v = 255;
        else if (v < 0) v = 0;
        d[i] = v; d[i + 1] = v; d[i + 2] = v;
      }
      ctx.putImageData(imgData, 0, 0);
    }
  } catch (_) {}

  return out;
}

function detectHorizontalTableBands(canvas) {
  if (!canvas || !canvas.width || !canvas.height) {
    return { isDenseTable: false, headerYEnd: 0, rowLines: [] };
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || typeof ctx.getImageData !== 'function') {
    return { isDenseTable: false, headerYEnd: 0, rowLines: [] };
  }
  const w = canvas.width, h = canvas.height;
  const data = ctx.getImageData(0, 0, w, h).data;

  // Quét mật độ pixel tối theo từng hàng ngang để phát hiện các vạch kẻ ngang bảng
  const lineYs = [];
  const stepX = Math.max(1, Math.floor(w / 400));
  const sampledCols = Math.ceil(w / stepX);
  for (let y = 0; y < h; y++) {
    let dark = 0;
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x += stepX) {
      const idx = rowOff + x * 4;
      const lum = (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
      if (lum < 155) dark++;
    }
    if (dark / sampledCols >= 0.52) {
      if (!lineYs.length || y - lineYs[lineYs.length - 1] > 8) {
        lineYs.push(y);
      }
    }
  }

  if (lineYs.length < 13) {
    return { isDenseTable: false, headerYEnd: 0, rowLines: lineYs };
  }

  // Tìm vùng tiêu đề (thường nằm trong 1–3 đường kẻ đầu tiên, tối đa 22% chiều cao ảnh)
  let headerYEnd = lineYs[1] || Math.round(h * 0.12);
  for (let i = 1; i < Math.min(4, lineYs.length - 2); i++) {
    const gap = lineYs[i + 1] - lineYs[i];
    const nextGap = lineYs[i + 2] - lineYs[i + 1];
    if (lineYs[i] <= h * 0.24 && gap > nextGap * 1.15) {
      headerYEnd = lineYs[i + 1];
    }
  }
  const dataLines = lineYs.filter(y => y >= headerYEnd);
  return {
    isDenseTable: dataLines.length >= 12,
    headerYEnd,
    rowLines: dataLines
  };
}

function sliceDenseTableToStrips(canvas, maxRowsPerStrip = 9) {
  const info = detectHorizontalTableBands(canvas);
  if (!info.isDenseTable || info.rowLines.length < 12) return [];
  const w = canvas.width;
  const h = canvas.height;
  const headerH = Math.max(20, Math.min(Math.round(h * 0.25), info.headerYEnd + 2));
  const strips = [];
  const lines = info.rowLines;

  for (let i = 0; i < lines.length - 1; i += maxRowsPerStrip) {
    const yStart = Math.max(0, lines[i] - 2);
    const endIdx = Math.min(lines.length - 1, i + maxRowsPerStrip);
    const yEnd = Math.min(h, (endIdx === lines.length - 1 ? h : lines[endIdx] + 2));
    const bodyH = yEnd - yStart;
    if (bodyH < 20) continue;

    const strip = document.createElement('canvas');
    strip.width = w;
    strip.height = headerH + bodyH;
    const sctx = strip.getContext('2d');
    sctx.fillStyle = '#FFFFFF';
    sctx.fillRect(0, 0, strip.width, strip.height);
    sctx.drawImage(canvas, 0, 0, w, headerH, 0, 0, w, headerH);
    sctx.drawImage(canvas, 0, yStart, w, bodyH, 0, headerH, w, bodyH);
    strips.push(strip);
  }
  return strips;
}

/* --------------------------------------------------------------------------
   2. KHỚP MỜ NHÂN SỰ ĐỘI CHKN & CHUẨN HÓA GIÁ TRỊ THEO NGỮ CẢNH CỘT
   -------------------------------------------------------------------------- */
function ocrLevenshtein(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (s1 === s2) return 0;
  const m = s1.length, n = s2.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const c1 = s1.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = c1 === s2.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev; prev = curr; curr = tmp;
  }
  return prev[n];
}

function fuzzyMatchChknStaff({ mnv, cccd, hoTen }, recList = null) {
  const list = Array.isArray(recList) ? recList : (typeof records !== 'undefined' && Array.isArray(records) ? records : []);
  if (!list.length) return null;

  // 1. Khớp MNV chính xác hoặc tách MNV bị dính STT (VD: "481009871" chứa "009871")
  const rawMnvDigits = String(mnv || '')
    .replace(/[Oo]/g, '0')
    .replace(/[lI|]/g, '1')
    .replace(/\D+/g, '');
  if (rawMnvDigits.length >= 4) {
    const normIn = rawMnvDigits.replace(/^0+/, '');
    const exactHit = list.find(r => {
      const rm = String(r.mnv || '').replace(/\D+/g, '');
      return rm && (rm === rawMnvDigits || rm.replace(/^0+/, '') === normIn);
    });
    if (exactHit) return { record: exactHit, via: 'MNV', isFuzzyMatch: false };

    // Thử tìm chuỗi con khớp MNV >= 5 chữ số bị dính STT/ký tự phía trước
    if (rawMnvDigits.length >= 7) {
      const subHits = list.filter(r => {
        const rm = String(r.mnv || '').replace(/\D+/g, '');
        return rm.length >= 5 && rawMnvDigits.includes(rm);
      });
      if (subHits.length === 1) {
        return { record: subHits[0], via: 'MNV (tách dính)', isFuzzyMatch: false };
      }
    }
  }

  // 2. Khớp CCCD chính xác
  const cCccd = String(cccd || '').replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').replace(/\D+/g, '');
  if (cCccd.length >= 9) {
    const hit = list.find(r => String(r.cccd || '').replace(/\D+/g, '') === cCccd);
    if (hit) return { record: hit, via: 'CCCD', isFuzzyMatch: false };
  }

  // 3. Khớp Họ tên chính xác hoặc mờ (Levenshtein <= 2, tương đồng >= 85%, duy nhất 1 ứng viên)
  const cName = ocrNormText(hoTen);
  if (cName.length >= 6) {
    const exactName = list.find(r => ocrNormText(r.hoTen) === cName);
    if (exactName) return { record: exactName, via: 'Họ tên', isFuzzyMatch: false };

    let bestDist = Infinity;
    let bestCandidates = [];
    for (const r of list) {
      const rn = ocrNormText(r.hoTen);
      if (rn.length < 6) continue;
      if (Math.abs(rn.length - cName.length) > 2) continue;
      const dist = ocrLevenshtein(cName, rn);
      const maxLen = Math.max(cName.length, rn.length);
      const similarity = 1 - dist / maxLen;
      if (dist <= 2 && similarity >= 0.85) {
        if (dist < bestDist) {
          bestDist = dist;
          bestCandidates = [r];
        } else if (dist === bestDist) {
          bestCandidates.push(r);
        }
      }
    }
    if (bestCandidates.length === 1) {
      return { record: bestCandidates[0], via: 'Khớp gần đúng (cần kiểm)', isFuzzyMatch: true };
    }
  }

  return null;
}

function sanitizeOcrFieldValue(rawVal, fieldKey = '', fieldLabel = '') {
  const original = String(rawVal ?? '').trim();
  if (!original) return { value: '', suspect: false, reason: '' };

  const hint = ocrNormText(`${fieldKey} ${fieldLabel}`);
  const isDateField =
    fieldKey === 'ngaySinh' ||
    fieldKey === 'ngayCap' ||
    /(ngay|date|dob|sinh|vao\s*nganh|tuyen\s*dung|vao\s*dang|het\s*han|hieu\s*luc)/.test(hint);
  const isPhoneField = fieldKey === 'sdt' || /\b(sdt|dien\s*thoai|phone|mobile|di\s*dong)\b/.test(hint);
  const isCccdField = fieldKey === 'cccd' || /\b(cccd|cmnd|dinh\s*danh)\b/.test(hint);

  if (isDateField) {
    // Sửa lỗi ký tự OCR hay gặp trong ngày: O/o -> 0, l/I/| -> 1
    let fixed = original
      .replace(/[Oo]/g, '0')
      .replace(/[lI|]/g, '1')
      .replace(/\s+/g, '');
    const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/.exec(fixed);
    if (m) {
      const d = Number(m[1]);
      const mo = Number(m[2]);
      let y = Number(m[3]);
      if (m[3].length === 2) y += (y >= 50 ? 1900 : 2000);
      const normStr = `${String(d).padStart(2, '0')}/${String(mo).padStart(2, '0')}/${y}`;
      if (d < 1 || d > 31 || mo < 1 || mo > 12 || y < 1945 || y > 2035) {
        return { value: original, suspect: true, reason: `Ngày không hợp lệ (${original})` };
      }
      return { value: normStr, suspect: false, reason: '' };
    }
    // Nếu là ngày dạng Excel serial hợp lệ thì để normalizeExcelDateStr xử lý
    if (/^\d{5}(?:\.\d+)?$/.test(fixed) && Number(fixed) >= 10000 && Number(fixed) <= 70000) {
      const converted = typeof normalizeExcelDateStr === 'function' ? normalizeExcelDateStr(fixed, fieldLabel || fieldKey) : fixed;
      return { value: converted, suspect: false, reason: '' };
    }
    // Chuỗi ngày nhiều khoảng (VD kế hoạch nghỉ "07 26/02/2026 đến 05/03/2026") -> giữ nguyên
    if (/\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4}/.test(original)) {
      return { value: original, suspect: false, reason: '' };
    }
    return { value: original, suspect: true, reason: `Định dạng ngày chưa rõ (${original})` };
  }

  if (isPhoneField) {
    const digits = original.replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').replace(/\D+/g, '');
    if (/^0\d{9}$/.test(digits)) {
      return { value: digits, suspect: false, reason: '' };
    }
    return { value: digits || original, suspect: true, reason: `SĐT cần đủ 10 số bắt đầu bằng 0 (${original})` };
  }

  if (isCccdField) {
    const digits = original.replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').replace(/\D+/g, '');
    if (/^\d{9}$/.test(digits) || /^\d{12}$/.test(digits)) {
      return { value: digits, suspect: false, reason: '' };
    }
    return { value: digits || original, suspect: true, reason: `CCCD/CMND cần đủ 12 hoặc 9 số (${original})` };
  }

  return { value: original, suspect: false, reason: '' };
}

function mergeMultiPageTables(tables) {
  if (!Array.isArray(tables) || tables.length <= 1) return Array.isArray(tables) ? tables : [];
  const hasHeaderSignature = row => {
    if (!Array.isArray(row)) return false;
    const joined = ocrNormText(row.join(' '));
    return /(ho\s*va\s*ten|ho\s*ten|ma\s*nv|mnv|chuc\s*vu|cccd)/.test(joined);
  };

  const out = [];
  for (const tbl of tables) {
    if (!Array.isArray(tbl) || !tbl.length) continue;
    const colCount = Math.max(...tbl.map(r => (Array.isArray(r) ? r.length : 0)));
    if (out.length > 0 && !hasHeaderSignature(tbl[0])) {
      const prev = out[out.length - 1];
      const prevCols = Math.max(...prev.map(r => (Array.isArray(r) ? r.length : 0)));
      if (Math.abs(prevCols - colCount) <= 1) {
        for (const row of tbl) prev.push(row);
        continue;
      }
    }
    out.push(tbl.map(r => (Array.isArray(r) ? r.slice() : [])));
  }
  return out;
}

/* --------------------------------------------------------------------------
   3. BỘ ĐIỀU PHỐI OCR DÙNG CHUNG (BRIDGE v2.6 TABLES + CẮT DẢI BẢNG + TESSERACT)
   -------------------------------------------------------------------------- */
function ocrLoadImageFileToCanvas(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const cvs = document.createElement('canvas');
        cvs.width = img.naturalWidth || img.width;
        cvs.height = img.naturalHeight || img.height;
        cvs.getContext('2d').drawImage(img, 0, 0);
        resolve(cvs);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = err => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function ocrCanvasToBase64Jpeg(canvas, quality = 0.9) {
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : '';
}

async function ocrCallDriveImageTemp(canvas, fileName) {
  if (typeof callDriveBridge !== 'function' || typeof uiCanUseGoogleDriveOcr !== 'function' || !uiCanUseGoogleDriveOcr()) {
    return null;
  }
  const base64 = ocrCanvasToBase64Jpeg(canvas, 0.9);
  if (!base64) return null;
  const res = await callDriveBridge('ocrImageTemp', {
    fileName: fileName || `chkn_ocr_${Date.now()}.jpg`,
    mimeType: 'image/jpeg',
    base64
  });
  if (!res || !res.ok) return null;
  return {
    ok: true,
    method: res.method || 'drive_ocr_vi',
    text: String(res.text || ''),
    tables: Array.isArray(res.tables) ? res.tables : [],
    bridgeVersion: res.bridgeVersion || ''
  };
}

async function runHardenedOcrForFile(file, opts = {}) {
  const name = (file && file.name) || 'image.jpg';
  const isImage = /\.(png|jpe?g|webp|bmp)$/i.test(name) || (file && file.type && file.type.startsWith('image/'));
  if (!isImage) {
    return { ok: false, text: '', tables: [], method: 'unsupported', usedSlicing: false };
  }

  const rawCanvas = await ocrLoadImageFileToCanvas(file);
  const enhanced = enhanceCanvasForOcr(rawCanvas, opts);

  // Ưu tiên 1: Google Drive OCR v2.6 (ocrImageTemp trả cả tables lẫn text, không chạm kho lưu gốc)
  let firstRes = null;
  try {
    firstRes = await ocrCallDriveImageTemp(enhanced, name.replace(/\.[^.]+$/, '.jpg'));
  } catch (_) {}

  if (firstRes && firstRes.ok) {
    const hasUsableTables = Array.isArray(firstRes.tables) && firstRes.tables.some(t => t.length >= 2 && (t[0]?.length || 0) >= 2);
    if (hasUsableTables) {
      return {
        ok: true,
        text: firstRes.text,
        tables: mergeMultiPageTables(firstRes.tables),
        method: firstRes.method,
        usedSlicing: false
      };
    }

    // Fallback Lớp 1.3: Nếu Google Docs làm phẳng ảnh bảng dày thành chữ, tự cắt dải ngang giữ tiêu đề và chạy song song tối đa 5 luồng
    const strips = sliceDenseTableToStrips(enhanced, 9);
    if (strips.length >= 2) {
      const stripResults = new Array(strips.length);
      let cursor = 0;
      const concurrency = Math.min(5, strips.length);
      await Promise.all(Array.from({ length: concurrency }, async () => {
        while (cursor < strips.length) {
          const i = cursor++;
          try {
            stripResults[i] = await ocrCallDriveImageTemp(strips[i], `strip_${i + 1}_${name.replace(/\.[^.]+$/, '.jpg')}`);
          } catch (_) {
            stripResults[i] = null;
          }
        }
      }));

      const collectedTables = [];
      const collectedTexts = [];
      for (const sr of stripResults) {
        if (!sr || !sr.ok) continue;
        if (Array.isArray(sr.tables) && sr.tables.length) collectedTables.push(...sr.tables);
        if (sr.text) collectedTexts.push(sr.text);
      }
      if (collectedTables.length || collectedTexts.length) {
        return {
          ok: true,
          text: collectedTexts.join('\n') || firstRes.text,
          tables: mergeMultiPageTables(collectedTables),
          method: `${firstRes.method}+strip_slice`,
          usedSlicing: true
        };
      }
    }

    return {
      ok: true,
      text: firstRes.text,
      tables: [],
      method: firstRes.method,
      usedSlicing: false
    };
  }

  // Fallback offline: Tesseract trên canvas đã tiền xử lý (đã tẩy dấu đỏ & tăng tương phản)
  let ocrTxt = '';
  if (typeof recognizeCanvasSmart === 'function') {
    const r = await recognizeCanvasSmart(enhanced);
    ocrTxt = (r && r.text) || (typeof r === 'string' ? r : '');
  } else {
    if (typeof ensureLib === 'function') await ensureLib('Tesseract');
    if (typeof Tesseract !== 'undefined') {
      const r = await Tesseract.recognize(enhanced, 'vie');
      ocrTxt = r?.data?.text || '';
    }
  }
  return {
    ok: !!ocrTxt.trim(),
    text: ocrTxt,
    tables: [],
    method: 'tesseract_hardened',
    usedSlicing: false
  };
}
