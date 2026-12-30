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
    if ((r > 130 && (r - g) > 45 && (r - b) > 45) || (r > 108 && (r - g) > 38 && (r - b) > 38 && g < 95 && b < 95)) {
      redCount++;
    }
  }
  const redRatio = redCount / totalPixels;
  if (redRatio <= 0.003) {
    return { applied: false, redRatio };
  }

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if ((r > 130 && (r - g) > 45 && (r - b) > 45) || (r > 108 && (r - g) > 38 && (r - b) > 38 && g < 95 && b < 95)) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return { applied: true, redRatio };
}

/**
 * Cân bằng nền giấy bị bóng đổ / sáng tối lệch góc khi chụp bằng điện thoại.
 * Chia lưới 8×8, ước lượng độ sáng nền trắng cục bộ (88th percentile mỗi ô),
 * nội suy song tuyến tính để nâng vùng bóng mờ lên nền trắng sạch mà giữ nguyên nét mực đen.
 */
function normalizeUnevenLightingOnCanvas(canvas, gridSize = 8) {
  if (!canvas || !canvas.width || !canvas.height) return { applied: false, spread: 0 };
  const w = canvas.width, h = canvas.height;
  if (w < 64 || h < 64) return { applied: false, spread: 0 };
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || typeof ctx.getImageData !== 'function') return { applied: false, spread: 0 };

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const cols = Math.max(4, Math.min(12, Number(gridSize) || 8));
  const rows = cols;
  const rawBg = new Float32Array(cols * rows);

  for (let gy = 0; gy < rows; gy++) {
    const y0 = Math.floor((gy * h) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * h) / rows));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 24));
    for (let gx = 0; gx < cols; gx++) {
      const x0 = Math.floor((gx * w) / cols);
      const x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * w) / cols));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 24));
      const hist = new Uint16Array(256);
      let cnt = 0;
      for (let y = y0; y < y1; y += stepY) {
        const rowOff = y * w * 4;
        for (let x = x0; x < x1; x += stepX) {
          const idx = rowOff + x * 4;
          const lum = (d[idx] * 77 + d[idx + 1] * 150 + d[idx + 2] * 29) >> 8;
          hist[lum]++;
          cnt++;
        }
      }
      const target = Math.floor(cnt * 0.88);
      let acc = 0, p88 = 240;
      for (let v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= target) { p88 = v; break; }
      }
      rawBg[gy * cols + gx] = Math.max(85, p88);
    }
  }

  // Làm mượt 3×3 giữa các ô lưới để vùng đậm mực lớn không kéo tụt điểm trắng cục bộ
  const bg = new Float32Array(cols * rows);
  let minBg = 255, maxBg = 0;
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      let sum = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= rows) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= cols) continue;
          sum += rawBg[ny * cols + nx];
          n++;
        }
      }
      const val = sum / Math.max(1, n);
      bg[gy * cols + gx] = val;
      if (val < minBg) minBg = val;
      if (val > maxBg) maxBg = val;
    }
  }

  const spread = maxBg - minBg;
  if (spread < 22) {
    return { applied: false, spread };
  }

  for (let y = 0; y < h; y++) {
    const fy = ((y + 0.5) / h) * rows - 0.5;
    const gy0 = Math.max(0, Math.min(rows - 1, Math.floor(fy)));
    const gy1 = Math.min(rows - 1, gy0 + 1);
    const ty = Math.max(0, Math.min(1, fy - gy0));
    const rowOff = y * w * 4;

    for (let x = 0; x < w; x++) {
      const fx = ((x + 0.5) / w) * cols - 0.5;
      const gx0 = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
      const gx1 = Math.min(cols - 1, gx0 + 1);
      const tx = Math.max(0, Math.min(1, fx - gx0));

      const top = bg[gy0 * cols + gx0] * (1 - tx) + bg[gy0 * cols + gx1] * tx;
      const bot = bg[gy1 * cols + gx0] * (1 - tx) + bg[gy1 * cols + gx1] * tx;
      const localWhite = Math.max(85, top * (1 - ty) + bot * ty);
      const gain = 250 / localWhite;

      const idx = rowOff + x * 4;
      d[idx] = Math.min(255, Math.round(d[idx] * gain));
      d[idx + 1] = Math.min(255, Math.round(d[idx + 1] * gain));
      d[idx + 2] = Math.min(255, Math.round(d[idx + 2] * gain));
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return { applied: true, spread };
}

/**
 * Tự phát hiện & chỉnh thẳng ảnh chụp bị nghiêng nhẹ (-6° .. +6°) bằng phương sai chiếu ngang.
 * Chỉ xoay khi góc nghiêng >= 0.75° và độ sắc nét dòng ngang tăng >= 12% để không chạm vào bản scan đã thẳng.
 */
function deskewCanvasSmallAngle(canvas, maxDeg = 6) {
  if (!canvas || !canvas.width || !canvas.height || typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return { canvas, angle: 0, applied: false };
  }
  const w = canvas.width, h = canvas.height;
  if (w < 180 || h < 180) return { canvas, angle: 0, applied: false };
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || typeof ctx.getImageData !== 'function') return { canvas, angle: 0, applied: false };

  // Lấy vùng trung tâm 80% để tránh viền bàn / bóng mép tờ giấy làm nhiễu góc nghiêng
  const xStart = Math.floor(w * 0.1), xEnd = Math.ceil(w * 0.9);
  const yStart = Math.floor(h * 0.1), yEnd = Math.ceil(h * 0.9);
  const cropW = xEnd - xStart, cropH = yEnd - yStart;
  const step = Math.max(1, Math.floor(Math.max(cropW, cropH) / 340));
  const sw = Math.ceil(cropW / step), sh = Math.ceil(cropH / step);
  if (sw < 40 || sh < 40) return { canvas, angle: 0, applied: false };

  const imgData = ctx.getImageData(xStart, yStart, cropW, cropH).data;
  const inkPts = [];
  for (let sy = 0; sy < sh; sy++) {
    const py = sy * step;
    const rowOff = py * cropW * 4;
    for (let sx = 0; sx < sw; sx++) {
      const px = sx * step;
      const idx = rowOff + px * 4;
      const lum = (imgData[idx] * 77 + imgData[idx + 1] * 150 + imgData[idx + 2] * 29) >> 8;
      if (lum < 168) {
        inkPts.push(sx, sy);
      }
    }
  }
  const numPts = inkPts.length >> 1;
  if (numPts < 120 || numPts > sw * sh * 0.65) {
    return { canvas, angle: 0, applied: false };
  }

  const bucketOffset = sw + sh;
  const bucketLen = (sw + sh) * 2 + 4;
  const counts = new Int32Array(bucketLen);

  const scoreAngle = deg => {
    counts.fill(0);
    const rad = (deg * Math.PI) / 180;
    const sinA = Math.sin(rad), cosA = Math.cos(rad);
    let minR = bucketLen, maxR = 0;
    for (let i = 0; i < inkPts.length; i += 2) {
      const r = Math.round(-inkPts[i] * sinA + inkPts[i + 1] * cosA) + bucketOffset;
      if (r >= 0 && r < bucketLen) {
        counts[r]++;
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
      }
    }
    if (maxR <= minR) return 0;
    let sumSq = 0;
    for (let r = minR; r <= maxR; r++) {
      const c = counts[r];
      if (c > 1) sumSq += c * c;
    }
    return sumSq;
  };

  const zeroScore = scoreAngle(0);
  if (!zeroScore) return { canvas, angle: 0, applied: false };

  let bestAngle = 0;
  let bestScore = zeroScore;
  const lim = Math.max(2, Math.min(10, Number(maxDeg) || 6));
  for (let deg = -lim; deg <= lim; deg += 1) {
    if (deg === 0) continue;
    const sc = scoreAngle(deg);
    if (sc > bestScore) { bestScore = sc; bestAngle = deg; }
  }
  // Tinh chỉnh bước 0.5° quanh đỉnh tốt nhất
  for (const delta of [-0.5, 0.5]) {
    const cand = bestAngle + delta;
    if (cand === 0 || Math.abs(cand) > lim) continue;
    const sc = scoreAngle(cand);
    if (sc > bestScore) { bestScore = sc; bestAngle = cand; }
  }

  if (Math.abs(bestAngle) < 0.75 || bestScore < zeroScore * 1.12) {
    return { canvas, angle: 0, applied: false };
  }

  const rotated = document.createElement('canvas');
  rotated.width = w;
  rotated.height = h;
  const rctx = rotated.getContext('2d', { willReadFrequently: true });
  rctx.fillStyle = '#FFFFFF';
  rctx.fillRect(0, 0, w, h);
  rctx.save();
  rctx.translate(w / 2, h / 2);
  rctx.rotate((-bestAngle * Math.PI) / 180);
  rctx.imageSmoothingEnabled = true;
  rctx.imageSmoothingQuality = 'high';
  rctx.drawImage(canvas, -w / 2, -h / 2);
  rctx.restore();
  return { canvas: rotated, angle: bestAngle, applied: true };
}

/**
 * Tăng độ sắc nét nhẹ (mild 3×3 unsharp) cho biên chữ mờ mà không làm đứt dấu tiếng Việt.
 */
function sharpenTextOnCanvas(canvas) {
  if (!canvas || !canvas.width || !canvas.height) return false;
  const w = canvas.width, h = canvas.height;
  if (w < 80 || h < 80) return false;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || typeof ctx.getImageData !== 'function') return false;

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const lum = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    lum[p] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
  }

  for (let y = 1; y < h - 1; y++) {
    const rowOff = y * w;
    for (let x = 1; x < w - 1; x++) {
      const p = rowOff + x;
      const c = lum[p];
      if (c >= 245 || c <= 10) continue;
      const sharp = Math.max(0, Math.min(255, Math.round(
        c * 1.8 - 0.2 * (lum[p - 1] + lum[p + 1] + lum[p - w] + lum[p + w])
      )));
      const idx = p * 4;
      d[idx] = sharp;
      d[idx + 1] = sharp;
      d[idx + 2] = sharp;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return true;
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

  let out = document.createElement('canvas');
  out.width = Math.round(srcCanvas.width * scale);
  out.height = Math.round(srcCanvas.height * scale);
  let ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, 0, 0, out.width, out.height);

  // 1. Tự lọc con dấu đỏ nếu ảnh có dấu đỏ (> 0.3% pixel) trước khi chuyển xám
  try { removeRedStampOnCanvas(out); } catch (_) {}

  // 2. Cân bằng bóng đổ cục bộ (chụp điện thoại bị bóng tay/đèn lệch góc)
  if (opts.normalizeLighting !== false) {
    try { normalizeUnevenLightingOnCanvas(out, 8); } catch (_) {}
  }

  // 3. Tự xoay thẳng góc nghiêng nhỏ (-6° .. +6°) giúp giữ chuẩn hàng ngang bảng biểu
  if (opts.deskew !== false) {
    try {
      const dk = deskewCanvasSmallAngle(out, 6);
      if (dk && dk.applied && dk.canvas && dk.canvas !== out) {
        const oldOut = out;
        out = dk.canvas;
        oldOut.width = 0;
        oldOut.height = 0;
        ctx = out.getContext('2d', { willReadFrequently: true });
      }
    } catch (_) {}
  }

  // 4. Kéo nhẹ tương phản toàn cục để khử nền xám mà vẫn giữ nét chữ mảnh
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

  // 5. Tăng nét nhẹ cho chữ chụp hơi rung/mờ
  if (opts.sharpen !== false) {
    try { sharpenTextOnCanvas(out); } catch (_) {}
  }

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

function ocrBuildUnifiedStaffPool(recList = null) {
  if (Array.isArray(recList)) return recList;
  const pool = [];
  const seenMnv = new Set();
  const seenName = new Set();
  if (typeof records !== 'undefined' && Array.isArray(records)) {
    for (const r of records) {
      if (!r) continue;
      pool.push(r);
      const cm = String(r.mnv || '').replace(/\D+/g, '').replace(/^0+/, '');
      if (cm) seenMnv.add(cm);
      const cn = ocrNormText(r.hoTen);
      if (cn) seenName.add(cn);
    }
  }
  if (typeof state !== 'undefined' && state && Array.isArray(state.staff)) {
    for (const p of state.staff) {
      if (!p || p.active === false) continue;
      const cm = String(p.code || '').replace(/\D+/g, '').replace(/^0+/, '');
      const cn = ocrNormText(p.name);
      if ((cm && seenMnv.has(cm)) || (cn && seenName.has(cn))) continue;
      if (cm) seenMnv.add(cm);
      if (cn) seenName.add(cn);
      pool.push({
        mnv: String(p.code || '').trim(),
        hoTen: String(p.name || '').trim(),
        cccd: '',
        chucVu: String(p.title || p.role || '').trim(),
        _fromScheduleStaff: true
      });
    }
  }
  return pool;
}

function ocrRepairPersonNameTypos(rawName) {
  return String(rawName || '')
    .replace(/([a-zA-ZÀ-ỹ])0([a-zA-ZÀ-ỹ])/g, '$1o$2')
    .replace(/([a-zA-ZÀ-ỹ])1([a-zA-ZÀ-ỹ])/g, '$1i$2');
}

function fuzzyMatchChknStaff({ mnv, cccd, hoTen }, recList = null) {
  const list = ocrBuildUnifiedStaffPool(recList);
  if (!list.length) return null;

  // 1. Khớp MNV chính xác hoặc tách MNV bị dính STT (VD: "481009871" chứa "009871")
  const rawMnvDigits = String(mnv || '')
    .replace(/[OoQqDd]/g, '0')
    .replace(/[lI|]/g, '1')
    .replace(/\D+/g, '');
  if (rawMnvDigits.length >= 4) {
    const normIn = rawMnvDigits.replace(/^0+/, '');
    const exactHit = list.find(r => {
      const rm = String(r.mnv || '').replace(/\D+/g, '');
      return rm && (rm === rawMnvDigits || rm.replace(/^0+/, '') === normIn);
    });
    if (exactHit) return { record: exactHit, via: 'MNV', isFuzzyMatch: false };

    // Thử tìm chuỗi con khớp MNV >= 5 chữ số bị dính STT/ký tự phía trước (giới hạn <= 10 chữ số để tránh dính dãy số dài)
    if (rawMnvDigits.length >= 7 && rawMnvDigits.length <= 10) {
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
  const cCccd = String(cccd || '').replace(/[OoQq]/g, '0').replace(/[lI|]/g, '1').replace(/\D+/g, '');
  if (cCccd.length >= 9) {
    const hit = list.find(r => String(r.cccd || '').replace(/\D+/g, '') === cCccd);
    if (hit) return { record: hit, via: 'CCCD', isFuzzyMatch: false };
  }

  // 3. Khớp Họ tên chính xác hoặc mờ (Levenshtein <= 2, tương đồng >= 85%, duy nhất 1 ứng viên)
  const rawCleanName = ocrNormText(hoTen);
  const repairedName = ocrNormText(ocrRepairPersonNameTypos(hoTen));
  const cName = repairedName || rawCleanName;
  if (cName.length >= 6) {
    if (rawCleanName.length >= 6) {
      const exactNames = list.filter(r => ocrNormText(r.hoTen) === rawCleanName);
      if (exactNames.length === 1) return { record: exactNames[0], via: 'Họ tên', isFuzzyMatch: false };
    }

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

/**
 * Chuẩn hóa & sửa lỗi ký tự OCR cho Biển kiểm soát xe chữa cháy / phương tiện chuyên dùng.
 * Ví dụ: "43A-OOl.23" -> "43A-001.23", "434-00123" -> "43A-001.23", "4BA-012.34" -> "48A-012.34".
 */
function repairOcrPlateNo(rawInput) {
  const src = String(rawInput || '').trim();
  if (!src) return { plateNo: '', normPlate: '', valid: false, wasRepaired: false };

  const digitMap = { O: '0', Q: '0', D: '0', I: '1', L: '1', '|': '1', Z: '2', S: '5', G: '6', B: '8' };
  const letterMap = { '0': 'D', '1': 'I', '2': 'Z', '4': 'A', '5': 'S', '6': 'G', '8': 'B' };
  const toDigits = str => String(str || '').split('').map(ch => digitMap[ch] || ch).join('');
  const validVnSeriesLetters = new Set('ABCDEFGHKLMNPRSTUVXYZ'.split(''));

  const upper = src.toUpperCase();
  // Mẫu 1: Biển số xe cơ giới Việt Nam (ưu tiên token sau nhãn BKS/Biển số hoặc có dấu -/.)
  const rxVn = /(?:^|[^A-Z0-9])([0-9OQILZSBG]{2})\s*([A-Z0124568]{1,2}[0-9]?)\s*([-–.\s]?)\s*([0-9OQILD|ZSBG]{3})\s*([.\s]?)\s*([0-9OQILD|ZSBG]{1,2})(?=$|[^A-Z0-9])/g;
  let bestCandidate = null;
  for (const m of upper.matchAll(rxVn)) {
    const provRaw = m[1];
    const seriesRaw = m[2];
    const sep1 = m[3] || '';
    const serialPart1 = m[4];
    const sep2 = m[5] || '';
    const serialPart2 = m[6];

    // Không biến chuỗi số thuần (VD "2025 1234", "2026 00123") thành biển số xe giả
    if (/^\d{2,}$/.test(seriesRaw)) continue;

    const fullMatch = m[0].replace(/^[^A-Z0-9]+/, '');
    const matchStart = (m.index || 0) + (m[0].length - fullMatch.length);
    const prefixCtx = upper.slice(Math.max(0, matchStart - 24), matchStart);
    const hasPlateLabel = /(?:BKS|BI[ỂE]N\s*(?:S[ỐO]|KI[ỂE]M\s*SO[ÁA]T)|BS)\s*[:.\-]?\s*$/.test(prefixCtx);
    const hasSep = /[-–.]/.test(sep1) || sep2 === '.';

    let series = seriesRaw;
    if (/^\d$/.test(seriesRaw)) {
      if (!hasSep && !hasPlateLabel) continue;
      if (letterMap[seriesRaw]) series = letterMap[seriesRaw];
      else continue;
    } else if (/^\d[A-Z0-9]/.test(seriesRaw)) {
      if (letterMap[seriesRaw[0]]) series = letterMap[seriesRaw[0]] + seriesRaw.slice(1);
    }

    // Chữ cái seri phải thuộc tập ký tự biển số VN hợp lệ
    if (!validVnSeriesLetters.has(series[0])) continue;
    if (series.length >= 2 && /[A-Z]/.test(series[1]) && !validVnSeriesLetters.has(series[1])) continue;

    const prov = toDigits(provRaw);
    const serial = toDigits(serialPart1 + serialPart2);
    if (!(/^\d{2}$/.test(prov) && Number(prov) >= 10 && /^[A-Z][A-Z0-9]{0,2}$/.test(series) && /^\d{4,5}$/.test(serial))) {
      continue;
    }

    const formatted = serial.length === 5
      ? `${prov}${series}-${serial.slice(0, 3)}.${serial.slice(3)}`
      : `${prov}${series}-${serial}`;
    const normPlate = `${prov}${series}${serial}`;
    const origCompact = fullMatch.replace(/[^A-Z0-9]/g, '');
    const priority = (hasPlateLabel ? 4 : 0) + (hasSep ? 2 : 0) + (/^[A-Z]/.test(seriesRaw) ? 1 : 0);
    const cand = {
      plateNo: formatted,
      normPlate,
      valid: true,
      wasRepaired: origCompact !== normPlate,
      priority
    };
    if (!bestCandidate || cand.priority > bestCandidate.priority) {
      bestCandidate = cand;
    }
  }
  if (bestCandidate) {
    return {
      plateNo: bestCandidate.plateNo,
      normPlate: bestCandidate.normPlate,
      valid: true,
      wasRepaired: bestCandidate.wasRepaired
    };
  }

  // Mẫu 2: Mã phương tiện sân bay nội bộ (VD: DAD-01, CHKN-02, PCCC-01)
  const rxInternal = /\b(DAD|CHK[A-Z]*|PCCC)\s*[-–]\s*([0-9OQIL|]{1,4})\b/;
  const mi = rxInternal.exec(upper);
  if (mi) {
    const num = toDigits(mi[2]);
    if (/^\d{1,4}$/.test(num)) {
      const formatted = `${mi[1]}-${num}`;
      const normPlate = `${mi[1]}${num}`;
      return {
        plateNo: formatted,
        normPlate,
        valid: true,
        wasRepaired: mi[2] !== num
      };
    }
  }

  return { plateNo: '', normPlate: '', valid: false, wasRepaired: false };
}

/**
 * Khớp phương tiện / thiết bị từ kết quả OCR vào danh mục Kho Tab 10 hiện có.
 * Bảo vệ tuyệt đối số hiệu xe (Panther 1 != Panther 2).
 */
function fuzzyMatchEquipOcrItem(candidate, existingList = null) {
  const pool = Array.isArray(existingList)
    ? existingList
    : (typeof equipItems !== 'undefined' && Array.isArray(equipItems) ? equipItems : []);
  if (!candidate || !pool.length) return null;

  const rep = repairOcrPlateNo(candidate.plateNo || `${candidate.name || ''} ${candidate.specsShort || ''}`);
  const cPlate = rep.valid
    ? rep.normPlate
    : String(candidate.plateNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  if (cPlate && cPlate.length >= 5) {
    const exactPlate = pool.find(it => String(it.plateNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === cPlate);
    if (exactPlate) {
      return { item: exactPlate, via: 'Biển số', isExact: true, repairedPlate: rep.plateNo || exactPlate.plateNo };
    }
    // Chỉ khớp mờ khi khác đúng 1 ký tự THUỘC CẶP HAY NHẦM OCR (không coi 43A-001.21 == 43A-001.22!)
    const ocrConfusablePairs = [
      new Set(['O', '0', 'Q', 'D']),
      new Set(['I', '1', 'L']),
      new Set(['Z', '2']),
      new Set(['S', '5']),
      new Set(['G', '6']),
      new Set(['B', '8']),
      new Set(['4', 'A'])
    ];
    const isOcrConfusable = (a, b) => ocrConfusablePairs.some(s => s.has(a) && s.has(b));
    const nearPlates = pool.filter(it => {
      const ep = String(it.plateNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (ep.length < 6 || ep.length !== cPlate.length) return false;
      let diffs = 0;
      let confusable = true;
      for (let i = 0; i < ep.length; i++) {
        if (ep[i] !== cPlate[i]) {
          diffs++;
          if (!isOcrConfusable(ep[i], cPlate[i])) confusable = false;
          if (diffs > 1) return false;
        }
      }
      return diffs === 1 && confusable;
    });
    if (nearPlates.length === 1) {
      return { item: nearPlates[0], via: 'Biển số (sửa OCR)', isExact: false, repairedPlate: nearPlates[0].plateNo };
    }
  }

  const cAsset = String(candidate.assetCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cAsset.length >= 4) {
    const assetHit = pool.find(it => String(it.assetCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === cAsset);
    if (assetHit) {
      return { item: assetHit, via: 'Mã tài sản', isExact: true, repairedPlate: rep.plateNo || '' };
    }
  }

  // Khớp theo tên phương tiện / số hiệu xe (Panther 1, Panther 2, Titan...) — bắt buộc trùng khớp mọi chữ số định danh
  const stop = new Set(['xe', 'chua', 'chay', 'cuu', 'hoa', 'pccc', 'cnch', 'chiec', 'cai', 'bo', 'binh']);
  const tokenize = s => ocrNormText(s).split(' ').filter(t => t && !stop.has(t));
  const extractNums = tokens => tokens.filter(t => /^\d+$/.test(t)).join(',');

  const cToks = tokenize(candidate.name);
  if (cToks.length >= 1) {
    const cNums = extractNums(cToks);
    const matches = [];
    for (const it of pool) {
      const eToks = tokenize(it.name);
      if (!eToks.length) continue;
      const eNums = extractNums(eToks);
      if (cNums !== eNums) continue; // Không bao giờ gộp nhầm Panther 1 với Panther 2
      const eSet = new Set(eToks);
      const allIn = cToks.every(t => eSet.has(t));
      const revIn = eToks.every(t => cToks.includes(t));
      if (allIn || revIn) {
        matches.push({ item: it, exactLen: cToks.length === eToks.length, lenDiff: Math.abs(cToks.length - eToks.length) });
      }
    }
    if (matches.length === 1) {
      return {
        item: matches[0].item,
        via: 'Tên phương tiện',
        isExact: matches[0].lenDiff <= 1,
        repairedPlate: rep.plateNo || ''
      };
    }
  }

  return null;
}

function sanitizeOcrFieldValue(rawVal, fieldKey = '', fieldLabel = '') {
  const original = String(rawVal ?? '').trim();
  if (!original) return { value: '', suspect: false, reason: '' };

  const hint = ocrNormText(`${fieldKey} ${fieldLabel}`);
  const isPlateField = fieldKey === 'plateNo' || /\b(bien\s*so|bien\s*kiem\s*soat|bks)\b/.test(hint);
  if (isPlateField) {
    const rep = repairOcrPlateNo(original);
    if (rep.valid) {
      return { value: rep.plateNo, suspect: false, reason: '' };
    }
    return { value: original.toUpperCase(), suspect: true, reason: `Biển số chưa đúng chuẩn (${original})` };
  }

  const isDateField =
    fieldKey === 'ngaySinh' ||
    fieldKey === 'ngayCap' ||
    fieldKey === 'expiry' ||
    fieldKey === 'insuranceExpiry' ||
    /(ngay|date|dob|sinh|vao\s*nganh|tuyen\s*dung|vao\s*dang|het\s*han|hieu\s*luc|dang\s*kiem|kiem\s*dinh|bao\s*hiem)/.test(hint);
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
    return /(ho\s*va\s*ten|ho\s*ten|ma\s*nv|mnv|chuc\s*vu|cccd|ten\s*thiet\s*bi|ten\s*phuong\s*tien|bien\s*so|han\s*kiem\s*dinh)/.test(joined);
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

  let rawCanvas = await ocrLoadImageFileToCanvas(file);
  let enhanced = enhanceCanvasForOcr(rawCanvas, opts);
  if (rawCanvas && enhanced && rawCanvas !== enhanced) {
    rawCanvas.width = 0;
    rawCanvas.height = 0;
    rawCanvas = null;
  }

  try {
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

      // Fallback Lớp 1.3: Nếu Google Docs làm phẳng ảnh bảng dày thành chữ, tự cắt dải ngang giữ tiêu đề và chạy song song (2 trên mobile, 3 trên desktop)
      const strips = sliceDenseTableToStrips(enhanced, 9);
      if (strips.length >= 2) {
        const stripResults = new Array(strips.length);
        let cursor = 0;
        const isMobileUa = typeof navigator !== 'undefined' && /Mobi|Android|iPhone|iPad|iPod/i.test(String(navigator.userAgent || ''));
        const maxConn = isMobileUa ? 2 : 3;
        const concurrency = Math.min(maxConn, strips.length);
        try {
          await Promise.all(Array.from({ length: concurrency }, async () => {
            while (cursor < strips.length) {
              const i = cursor++;
              try {
                stripResults[i] = await ocrCallDriveImageTemp(strips[i], `strip_${i + 1}_${name.replace(/\.[^.]+$/, '.jpg')}`);
              } catch (_) {
                stripResults[i] = null;
              } finally {
                if (strips[i]) { strips[i].width = 0; strips[i].height = 0; }
              }
            }
          }));
        } finally {
          for (const sc of strips) {
            if (sc) { sc.width = 0; sc.height = 0; }
          }
        }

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
    if (typeof recognizeCanvasSimple === 'function') {
      const r = await recognizeCanvasSimple(enhanced);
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
  } finally {
    if (enhanced) { enhanced.width = 0; enhanced.height = 0; enhanced = null; }
    if (rawCanvas) { rawCanvas.width = 0; rawCanvas.height = 0; rawCanvas = null; }
  }
}
