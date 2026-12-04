let lastScanSource = null;

const VIET_OCR_DICT = new Set([
  'cong','hoa','xa','hoi','chu','nghia','viet','nam','doc','lap','tu','do','hanh','phuc',
  'quyet','dinh','tong','ty','cang','hang','khong','quoc','te','noi','bai','da','nang',
  'tan','son','nhat','cam','ranh','phu','cat','lien','khuong','can','tho','vinh','hai','phong',
  'khoa','hoc','huan','luyen','dao','tao','boi','duong','nghiep','vu','van','khai','thac',
  'thiet','bi','cuu','ho','tau','bay','chua','chay','khan','nguy','danh','sach','bang','diem',
  'ket','qua','va','ten','ngay','sinh','thang','nam','don','vi','chuc','ma','nhan','vien',
  'ly','thuyet','thuc','trung','binh','xep','loai','dat','gioi','kha','ghi','chu','kem','theo',
  'dieu','phong','tam','doi','tram','giam','ban','quan','tri','bao','cao','can','bo','lop',
  'nguyen','tran','le','pham','hoang','huynh','phan','vu','vo','dang','bui','do','ngo','duong',
  'dinh','doan','truong','nghiem','bien','cao','tong','trang','luu','trinh','ha','mai','lam',
  'thanh','minh','quang','hung','duc','tuan','anh','huy','bao','long','tho','boi','quy','tung'
]);

function togglePasteRawBox() {
  const box = document.getElementById('pasteRawBox');
  box.style.display = box.style.display === 'none' ? 'block' : 'none';
}

function reanalyzeRawTextarea() {
  const raw = document.getElementById('rawOcrTextarea').value;
  if (!raw.trim()) return alert('Hãy dán nội dung văn bản vào khung trước.');
  const parts = raw.split(/---\s*TRANG\s+(\d+)(?:\s*\[[^\]]*\])?\s*---/i);
  if (parts.length > 2) {
    const pages = [];
    for (let i = 1; i < parts.length; i += 2) {
      const cleaned = postCleanVietnameseOcrText(parts[i + 1] || '');
      pages.push({ page: Number(parts[i]) || 1, text: cleaned, angle: 0, score: scoreVietnameseOcr(cleaned, 75), source: 'manual' });
    }
    analyzeScannedPages(pages);
  } else {
    const cleaned = postCleanVietnameseOcrText(raw);
    analyzeScannedPages([{ page: 1, text: cleaned, angle: 0, score: scoreVietnameseOcr(cleaned, 75), source: 'manual' }]);
  }
}

function updateOcrProgress(pct, text) {
  const wrap = document.getElementById('ocrProgressWrap');
  wrap.style.display = 'block';
  document.getElementById('ocrProgressPct').textContent = `${pct}%`;
  document.getElementById('ocrProgressBar').style.width = `${pct}%`;
  document.getElementById('ocrProgressText').textContent = text;
}

function rotateCanvas(srcCanvas, deg) {
  const d = ((Number(deg) || 0) % 360 + 360) % 360;
  const swap = d === 90 || d === 270;
  const out = document.createElement('canvas');
  out.width = swap ? srcCanvas.height : srcCanvas.width;
  out.height = swap ? srcCanvas.width : srcCanvas.height;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (d === 0) {
    ctx.drawImage(srcCanvas, 0, 0);
  } else {
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate((d * Math.PI) / 180);
    ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
  }
  return out;
}

function scaleCanvasMaxEdge(srcCanvas, maxEdge) {
  const curMax = Math.max(srcCanvas.width, srcCanvas.height);
  if (curMax <= maxEdge) return rotateCanvas(srcCanvas, 0);
  const ratio = maxEdge / curMax;
  const out = document.createElement('canvas');
  out.width = Math.max(64, Math.round(srcCanvas.width * ratio));
  out.height = Math.max(64, Math.round(srcCanvas.height * ratio));
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, 0, 0, out.width, out.height);
  return out;
}

// Phân tích nhanh (<5ms) trục dòng chữ ngang hay dọc để phát hiện trang Bảng điểm ngang bị scan dọc
function detectPageTextAxis(canvas) {
  const maxSide = 680;
  const scale = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
  const w = Math.max(48, Math.round(canvas.width * scale));
  const h = Math.max(48, Math.round(canvas.height * scale));
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(canvas, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    let lum = (r * 77 + g * 150 + b * 29) >> 8;
    const redEx = r - Math.max(g, b);
    if (redEx > 28 && r > 125 && (g + b) > 75) lum = 255;
    gray[p] = lum;
  }

  // Bỏ qua các đường kẻ bảng dài liên tục để chỉ đo nhịp dòng chữ
  const hLine = new Uint8Array(w * h);
  const vLine = new Uint8Array(w * h);
  const minRunH = Math.max(35, Math.floor(w * 0.12));
  const minRunV = Math.max(35, Math.floor(h * 0.12));

  for (let y = 0; y < h; y++) {
    const off = y * w;
    let x = 0;
    while (x < w) {
      if (gray[off + x] < 175) {
        const s = x;
        while (x < w && gray[off + x] < 175) x++;
        if (x - s >= minRunH) for (let k = s; k < x; k++) hLine[off + k] = 1;
      } else x++;
    }
  }
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (gray[y * w + x] < 175) {
        const s = y;
        while (y < h && gray[y * w + x] < 175) y++;
        if (y - s >= minRunV) for (let k = s; k < y; k++) vLine[k * w + x] = 1;
      } else y++;
    }
  }

  const rowEnergy = new Float32Array(h);
  const colEnergy = new Float32Array(w);
  const mx = Math.floor(w * 0.04), my = Math.floor(h * 0.04);

  for (let y = my + 2; y < h - my - 2; y++) {
    const off = y * w;
    for (let x = mx + 2; x < w - mx - 2; x++) {
      const p = off + x;
      if (hLine[p] || vLine[p]) continue;
      const dx = Math.abs(gray[p + 1] - gray[p - 1]);
      const dy = Math.abs(gray[p + w] - gray[p - w]);
      if (dx > 24) rowEnergy[y] += dx;
      if (dy > 24) colEnergy[x] += dy;
    }
  }

  let rowMod = 0, colMod = 0;
  for (let y = my + 4; y < h - my - 2; y++) rowMod += Math.abs(rowEnergy[y] - rowEnergy[y - 2]);
  for (let x = mx + 4; x < w - mx - 2; x++) colMod += Math.abs(colEnergy[x] - colEnergy[x - 2]);
  tmp.width = 0;
  tmp.height = 0;

  const normRow = rowMod / Math.max(1, w);
  const normCol = colMod / Math.max(1, h);
  return {
    normRow,
    normCol,
    likelySideways: normCol > normRow * 1.05
  };
}

// Tiền xử lý ảnh tối ưu riêng cho chữ Tiếng Việt có dấu + khử dấu mộc đỏ + xóa khung kẻ bảng
function preprocessVietnamScan(canvas, opts = { removeGrid: true }) {
  if (typeof removeRedStampOnCanvas === 'function') {
    try { removeRedStampOnCanvas(canvas); } catch (_) {}
  }
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const len = w * h;
  const gray = new Uint8Array(len);
  const hist = new Uint32Array(256);

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const alpha = d[i + 3];
    if (alpha < 16) {
      gray[p] = 255;
      hist[255]++;
      continue;
    }
    const r = d[i], g = d[i + 1], b = d[i + 2];
    let lum = (r * 77 + g * 150 + b * 29) >> 8;
    const maxGB = g > b ? g : b;
    const redExcess = r - maxGB;
    // Khử mực dấu đỏ / dấu giáp lai nhưng giữ nguyên nét chữ đen nằm dưới con dấu
    if (redExcess > 26 && r > 120 && (g + b) > 72) {
      const lifted = Math.min(255, Math.round(r * 0.96 + redExcess * 0.58));
      if (lifted > lum) lum = lifted;
    }
    gray[p] = lum;
    hist[lum]++;
  }

  let acc = 0, blackPt = 18, whitePt = 235;
  const lowTarget = len * 0.008;
  const highTarget = len * 0.90;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc <= lowTarget) blackPt = v;
    if (acc <= highTarget) whitePt = v;
  }
  const span = Math.max(42, whitePt - blackPt);
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    if (v >= whitePt) {
      lut[v] = 255;
    } else if (v <= blackPt) {
      lut[v] = 0;
    } else {
      const ratio = (v - blackPt) / span;
      // Đường cong mượt bảo toàn nét thanh và dấu mũ/dấu hỏi Tiếng Việt (không cắt ngưỡng cứng)
      const curved = ratio > 0.93 ? 1 : Math.pow(ratio, 0.87);
      lut[v] = Math.max(0, Math.min(255, Math.round(curved * 255)));
    }
  }

  const buf = new Uint8Array(len);
  for (let p = 0; p < len; p++) buf[p] = lut[gray[p]];

  if (opts && opts.removeGrid && w >= 400 && h >= 400) {
    const DARK = 175;
    const minHRun = Math.max(85, Math.floor(w / 14));
    const minVRun = Math.max(85, Math.floor(h / 14));
    const hMask = new Uint8Array(len);
    const vMask = new Uint8Array(len);

    for (let y = 0; y < h; y++) {
      const rowOff = y * w;
      let x = 0;
      while (x < w) {
        if (buf[rowOff + x] < DARK) {
          const start = x;
          while (x < w && buf[rowOff + x] < DARK) x++;
          if (x - start >= minHRun) {
            for (let k = start; k < x; k++) hMask[rowOff + k] = 1;
          }
        } else x++;
      }
    }

    for (let x = 0; x < w; x++) {
      let y = 0;
      while (y < h) {
        if (buf[y * w + x] < DARK) {
          const start = y;
          while (y < h && buf[y * w + x] < DARK) y++;
          if (y - start >= minVRun) {
            for (let k = start; k < y; k++) vMask[k * w + x] = 1;
          }
        } else y++;
      }
    }

    for (let y = 3; y < h - 3; y++) {
      const rowOff = y * w;
      for (let x = 3; x < w - 3; x++) {
        const idx = rowOff + x;
        if (hMask[idx] || hMask[idx - w] || hMask[idx + w]) {
          const aboveDark = buf[(y - 3) * w + x] < 150;
          const belowDark = buf[(y + 3) * w + x] < 150;
          if (!(aboveDark && belowDark)) d[idx * 4] = d[idx * 4 + 1] = d[idx * 4 + 2] = 255, buf[idx] = 255;
        }
      }
    }
    for (let y = 3; y < h - 3; y++) {
      const rowOff = y * w;
      for (let x = 3; x < w - 3; x++) {
        const idx = rowOff + x;
        if (vMask[idx] || vMask[idx - 1] || vMask[idx + 1]) {
          const leftDark = buf[rowOff + x - 3] < 150;
          const rightDark = buf[rowOff + x + 3] < 150;
          if (!(leftDark && rightDark)) buf[idx] = 255;
        }
      }
    }
  }

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const val = buf[p];
    d[i] = d[i + 1] = d[i + 2] = val;
    d[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
}

// Chấm điểm chất lượng ngôn ngữ Tiếng Việt để chọn đúng chiều xoay (0° / 90° / 180° / 270°) & phát hiện PDF lỗi font
function scoreVietnameseOcr(text, tessConf = 68) {
  const raw = String(text || '').trim();
  if (!raw) return 0;
  const nonSpace = raw.replace(/\s+/g, '');
  if (nonSpace.length < 12) return 0;

  const garbageChars = (raw.match(/[¬¦šžœŒØøßðþÏËŸ§©®™«»±÷×|<>=~^_`\\{}\[\]]/g) || []).length;
  const garbageRatio = garbageChars / nonSpace.length;

  const vietDiacritics = (raw.match(/[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐ]/g) || []).length;

  const dynamicStaffTokens = new Set();
  for (const r of records) {
    cleanForMatch(r.hoTen).split(' ').forEach(w => { if (w.length >= 2) dynamicStaffTokens.add(w); });
  }

  const tokens = raw.split(/\s+/).filter(Boolean);
  let dictHits = 0;
  let upsideDownHits = 0;

  for (const tok of tokens) {
    const clean = norm(tok).replace(/[^a-z0-9]/g, '');
    if (clean.length >= 2) {
      if (VIET_OCR_DICT.has(clean) || dynamicStaffTokens.has(clean)) dictHits++;
      if (/[0-9]/.test(clean) && /[a-z]/.test(clean) && !/^(20\d{2}|19\d{2}|ctcp|hkqt|chkn|chknb|chkqtdn|hdqt|tcns|ktvhtb|sms\d?|hnh|pccc|resqtec|qd|bc|tb|gcn)/.test(clean)) {
        upsideDownHits++;
      }
    }
  }

  const validDates = (raw.match(/\b(0?[1-9]|[12]\d|3[01])[\/\-](0?[1-9]|1[0-2])[\/\-](19\d{2}|20\d{2})\b/g) || []).length
    + (raw.match(/năm\s+20\d{2}/gi) || []).length;

  const wordCount = Math.max(1, tokens.length);
  const dictRatio = Math.min(1, dictHits / Math.max(5, wordCount * 0.30));
  const confScore = Math.max(0, Math.min(100, Number(tessConf) || 60));

  let score = confScore * 0.34 + dictRatio * 54 + Math.min(14, validDates * 4) + Math.min(10, (vietDiacritics / nonSpace.length) * 65);
  score -= garbageRatio * 95;
  score -= Math.min(26, (upsideDownHits / wordCount) * 85);
  if (dictHits < 3 && validDates === 0) score = Math.min(score, 26);
  return Math.max(0, Math.min(100, Math.round(score)));
}

// Ghép từ theo đúng tọa độ hàng ngang (y0..y1, x0) để không bị vỡ cột bảng
function reconstructLinesFromBlocks(data) {
  const words = [];
  for (const blk of (data.blocks || [])) {
    for (const par of (blk.paragraphs || [])) {
      for (const ln of (par.lines || [])) {
        for (const w of (ln.words || [])) {
          const txt = (w.text || '').trim();
          if (!txt || !w.bbox) continue;
          if (txt.length === 1 && /^[|=\[\]{}_~¬¦\\]$/.test(txt)) continue;
          if (txt.length <= 2 && (w.confidence || 0) < 28 && !/^\d+$/.test(txt)) continue;
          const h = Math.max(6, w.bbox.y1 - w.bbox.y0);
          const wid = Math.max(4, w.bbox.x1 - w.bbox.x0);
          // Bỏ các mảnh chữ dọc trong tiêu đề cột hẹp khi trang đã xoay ngang đúng chuẩn
          if (h > wid * 2.8 && txt.length <= 2 && (w.confidence || 0) < 60 && !/^\d+$/.test(txt)) continue;
          words.push({
            text: txt,
            x0: w.bbox.x0,
            x1: w.bbox.x1,
            cy: (w.bbox.y0 + w.bbox.y1) / 2,
            h
          });
        }
      }
    }
  }
  if (!words.length) return data.text || '';

  const heights = words.map(w => w.h).sort((a, b) => a - b);
  const medH = heights[Math.floor(heights.length / 2)] || 18;
  const rowTol = Math.max(8, medH * 0.58);

  words.sort((a, b) => a.cy - b.cy || a.x0 - b.x0);
  const rows = [];
  for (const w of words) {
    let bestRow = null, bestDist = Infinity;
    for (let i = rows.length - 1; i >= 0 && i >= rows.length - 12; i--) {
      const d = Math.abs(rows[i].cy - w.cy);
      if (d <= rowTol && d < bestDist) {
        bestDist = d;
        bestRow = rows[i];
      }
    }
    if (!bestRow) {
      rows.push({ cy: w.cy, items: [w] });
    } else {
      const n = bestRow.items.length;
      bestRow.cy = (bestRow.cy * n + w.cy) / (n + 1);
      bestRow.items.push(w);
    }
  }
  rows.sort((a, b) => a.cy - b.cy);
  return rows.map(r => r.items.sort((a, b) => a.x0 - b.x0).map(x => x.text).join(' ')).join('\n');
}

// Hậu xử lý sửa lỗi dấu & ký tự thường gặp trong văn bản hành chính hàng không Tiếng Việt
function postCleanVietnameseOcrText(rawText) {
  let s = String(rawText || '');
  if (!s.trim()) return '';

  s = s
    .replace(/[¬¦]/g, ' ')
    .replace(/\bTỎNG\s+CÔNG\s+TY\b/g, 'TỔNG CÔNG TY')
    .replace(/\bTông\s+công\s+ty\b/g, 'Tổng công ty')
    .replace(/\bCÁNG\s+HÀNG\s+KHÔNG\b/g, 'CẢNG HÀNG KHÔNG')
    .replace(/\bQUÓC\s+TÉ\b/g, 'QUỐC TẾ')
    .replace(/\bGIÁM\s+ĐÓC\b/g, 'GIÁM ĐỐC')
    .replace(/\bTỔ\s+chức\b/g, 'Tổ chức')
    .replace(/\bhuần\s+luyện\b/gi, 'huấn luyện')
    .replace(/\/0Đ-/g, '/QĐ-')
    .replace(/\bIIĐỌT\b|\bIIĐQT\b|\bHĐỌT\b/g, 'HĐQT')
    .replace(/(Số|SỐ)\s*[:\.]?\s*(\d{1,6})\s*\/\s*(QĐ|QD|BC|TB|GCN)/g, '$1: $2/$3')
    .replace(/\b(\d{1,2})\s*\/\s*(\d)\s+(\d)\s*\/\s*(19\d{2}|20\d{2})\b/g, '$1/$2$3/$4')
    .replace(/\b(\d)\s+(\d)\s*\/\s*(\d{1,2})\s*\/\s*(19\d{2}|20\d{2})\b/g, '$1$2/$3/$4');

  const cleanedLines = s.split(/\r?\n/).map(line => {
    return line
      .replace(/^[\s\\|_.,:;`'"~^<>=\-]+/, '')
      .replace(/[\s\\|_~^<>=\-]+$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }).filter(line => {
    if (!line) return false;
    if (line.length <= 2 && !/^\d+$/.test(line)) return false;
    return true;
  });

  return cleanedLines.join('\n');
}

function reconstructPdfLines(textContent) {
  const linesMap = [];
  for (const item of textContent.items) {
    const str = item.str;
    if (!str || !str.trim()) continue;
    const x = item.transform[4];
    const y = item.transform[5];
    let line = linesMap.find(l => Math.abs(l.y - y) <= 6);
    if (!line) {
      line = { y, parts: [] };
      linesMap.push(line);
    }
    line.parts.push({ x, str });
  }
  linesMap.sort((a, b) => b.y - a.y);
  return linesMap
    .map(l => l.parts.sort((a, b) => a.x - b.x).map(p => p.str).join(' '))
    .join('\n');
}

async function createVietnameseOcrWorker(tessLib) {
  const worker = await tessLib.createWorker('vie', 1);
  await worker.setParameters({
    tessedit_pageseg_mode: '6',
    preserve_interword_spaces: '1'
  });
  return worker;
}

async function runOcrAtAngle(rawCanvas, angleDeg, worker, maxEdge, removeGrid = true) {
  const rotated = rotateCanvas(rawCanvas, angleDeg);
  const workCanvas = maxEdge ? scaleCanvasMaxEdge(rotated, maxEdge) : rotated;
  if (workCanvas !== rotated) {
    rotated.width = 0;
    rotated.height = 0;
  }
  preprocessVietnamScan(workCanvas, { removeGrid });
  const ret = await worker.recognize(workCanvas, {}, { blocks: true, text: true, hocr: false, tsv: false });
  workCanvas.width = 0;
  workCanvas.height = 0;

  const rawJoined = reconstructLinesFromBlocks(ret.data);
  const cleanedText = postCleanVietnameseOcrText(rawJoined);
  const score = scoreVietnameseOcr(cleanedText, ret.data.confidence);
  return {
    angle: angleDeg,
    text: cleanedText,
    confidence: Math.round(ret.data.confidence || 0),
    score
  };
}

// Nhận diện thông minh 1 trang: tự phát hiện bảng ngang (±90°/180°), nhớ chiều xoay cho các trang kế tiếp
async function recognizeCanvasSmart(rawCanvas, pageNum, totalPages, worker, sessionState, pct) {
  const rotateMode = document.getElementById('ocrRotateMode')?.value || 'auto';
  if (rotateMode !== 'auto') {
    const fixedAngle = Number(rotateMode) || 0;
    updateOcrProgress(pct, `Trang ${pageNum}/${totalPages}: Đang khử nhiễu & đọc Tiếng Việt (góc ${fixedAngle}°)...`);
    return await runOcrAtAngle(rawCanvas, fixedAngle, worker, 2850, true);
  }

  const axis = detectPageTextAxis(rawCanvas);
  const QUALITY_PASS = 48;

  // Trường hợp 1: Trang dọc bình thường (như Trang 1 Quyết định)
  if (!axis.likelySideways) {
    updateOcrProgress(pct, `Trang ${pageNum}/${totalPages}: Đang đọc Tiếng Việt chuẩn 300 DPI...`);
    const res0 = await runOcrAtAngle(rawCanvas, 0, worker, 2850, true);
    if (res0.score >= QUALITY_PASS) return res0;

    // Nếu 0° điểm thấp (ví dụ trang bị ngược 180° hoặc bảng ngang thưa), dò nhanh các góc còn lại
    updateOcrProgress(pct, `Trang ${pageNum}/${totalPages}: Phát hiện trang xoay nghiêng/ngược, đang tự động dò góc chuẩn...`);
    const probeOrder = sessionState.preferredSidewaysAngle != null
      ? [sessionState.preferredSidewaysAngle, sessionState.preferredSidewaysAngle === 90 ? 270 : 90, 180]
      : [90, 270, 180];

    let bestProbe = res0;
    for (const ang of probeOrder) {
      const pr = await runOcrAtAngle(rawCanvas, ang, worker, 1450, true);
      if (pr.score > bestProbe.score) bestProbe = pr;
      if (pr.score >= 68) break;
    }
    if (bestProbe.angle === 0) return res0;
    if (bestProbe.angle === 90 || bestProbe.angle === 270) sessionState.preferredSidewaysAngle = bestProbe.angle;
    updateOcrProgress(pct, `Trang ${pageNum}/${totalPages}: Đã xoay +${bestProbe.angle}° & quét nét cao...`);
    return await runOcrAtAngle(rawCanvas, bestProbe.angle, worker, 2850, true);
  }

  // Trường hợp 2: Trang Bảng điểm khổ ngang bị scan dọc (như Trang 2–11)
  if (sessionState.preferredSidewaysAngle != null) {
    const pref = sessionState.preferredSidewaysAngle;
    updateOcrProgress(pct, `Trang ${pageNum}/${totalPages}: Tự xoay bảng ngang (+${pref}°) & đọc Tiếng Việt...`);
    const resPref = await runOcrAtAngle(rawCanvas, pref, worker, 2850, true);
    if (resPref.score >= QUALITY_PASS) return resPref;
  }

  updateOcrProgress(pct, `Trang ${pageNum}/${totalPages}: Phát hiện bảng ngang, đang dò chiều xoay chuẩn (+90° / -90°)...`);
  const candidates = sessionState.preferredSidewaysAngle === 270 ? [270, 90, 0, 180] : [90, 270, 0, 180];
  let bestAngle = 90;
  let bestScore = -1;

  for (const ang of candidates) {
    const pr = await runOcrAtAngle(rawCanvas, ang, worker, 1450, true);
    if (pr.score > bestScore) {
      bestScore = pr.score;
      bestAngle = ang;
    }
    if (pr.score >= 70) break;
  }

  if (bestAngle === 90 || bestAngle === 270) {
    sessionState.preferredSidewaysAngle = bestAngle;
  }
  updateOcrProgress(pct, `Trang ${pageNum}/${totalPages}: Đã tự xoay +${bestAngle}° & đọc chi tiết 300 DPI...`);
  return await runOcrAtAngle(rawCanvas, bestAngle, worker, 2850, true);
}

async function renderPdfPageHighDpi(page, targetLongEdge = 2850) {
  const baseVp = page.getViewport({ scale: 1 });
  const maxPt = Math.max(baseVp.width, baseVp.height, 1);
  const scale = Math.max(2.6, Math.min(4.0, targetLongEdge / maxPt));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

async function renderImageFileHighDpi(file) {
  const imgBitmap = await createImageBitmap(file);
  const curMax = Math.max(imgBitmap.width, imgBitmap.height, 1);
  const ratio = curMax < 1800 ? Math.min(2.2, 2400 / curMax) : (curMax > 3200 ? 3000 / curMax : 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(imgBitmap.width * ratio);
  canvas.height = Math.round(imgBitmap.height * ratio);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(imgBitmap, 0, 0, canvas.width, canvas.height);
  if (imgBitmap.close) imgBitmap.close();
  return canvas;
}

document.getElementById('scanPdfInput').addEventListener('change', async function(e) {
  const file = e.target.files[0];
  if (!file) return;
  const pdfLib = await ensureLib('pdfjsLib');
  if (!pdfLib) {
    handleMissingLibAlert('PDF.js');
    e.target.value = '';
    return;
  }

  lastScanSource = { type: 'pdf', file };
  const pdfTextMode = document.getElementById('ocrPdfTextMode')?.value || 'auto';
  let tesseractWorker = null;

  try {
    updateOcrProgress(2, `Đang mở tệp PDF "${file.name}"...`);
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfLib.getDocument({ data: arrayBuffer }).promise;
    const totalPages = pdf.numPages;
    const pagesData = [];
    const sessionState = { preferredSidewaysAngle: null };

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const pct = Math.round(((pageNum - 1) / totalPages) * 90) + 5;
      updateOcrProgress(pct, `Đang kiểm tra trang ${pageNum}/${totalPages}...`);

      const page = await pdf.getPage(pageNum);
      let usedEmbeddedText = false;

      if (pdfTextMode === 'auto') {
        const textContent = await page.getTextContent();
        const rawPdfText = reconstructPdfLines(textContent);
        const cleanedPdfText = postCleanVietnameseOcrText(rawPdfText);
        const pdfScore = scoreVietnameseOcr(cleanedPdfText, 82);
        // Chỉ dùng lớp chữ có sẵn nếu thực sự là chữ Tiếng Việt chuẩn (bỏ qua ngay nếu lớp chữ bị lỗi font / ngược chiều)
        if (cleanedPdfText.replace(/\s+/g, '').length >= 50 && pdfScore >= 62) {
          pagesData.push({
            page: pageNum,
            text: cleanedPdfText,
            angle: 0,
            score: pdfScore,
            source: 'pdf-text'
          });
          usedEmbeddedText = true;
        }
      }

      if (!usedEmbeddedText) {
        const tessLib = await ensureLib('Tesseract');
        if (!tessLib) throw new Error('Chưa tải được thư viện OCR Tesseract.js.');
        if (!tesseractWorker) {
          updateOcrProgress(pct, 'Đang nạp mô hình nhận diện Tiếng Việt chất lượng cao (LSTM)...');
          tesseractWorker = await createVietnameseOcrWorker(tessLib);
        }
        const rawCanvas = await renderPdfPageHighDpi(page, 2850);
        const ocrRes = await recognizeCanvasSmart(rawCanvas, pageNum, totalPages, tesseractWorker, sessionState, pct);
        rawCanvas.width = 0;
        rawCanvas.height = 0;

        pagesData.push({
          page: pageNum,
          text: ocrRes.text,
          angle: ocrRes.angle,
          score: ocrRes.score,
          confidence: ocrRes.confidence,
          source: 'ocr'
        });
      }

      await new Promise(r => setTimeout(r, 15));
    }

    if (tesseractWorker) await tesseractWorker.terminate();
    const rotatedCount = pagesData.filter(p => p.angle && p.angle !== 0).length;
    updateOcrProgress(
      100,
      `Hoàn tất đọc ${totalPages} trang${rotatedCount ? ` (đã tự động xoay chuẩn ${rotatedCount} trang bảng ngang)` : ''}!`
    );
    analyzeScannedPages(pagesData);
  } catch (err) {
    if (tesseractWorker) { try { await tesseractWorker.terminate(); } catch (_) {} }
    console.error(err);
    alert('Lỗi khi quét văn bản PDF: ' + err.message);
  }
  e.target.value = '';
});

document.getElementById('scanImagesInput').addEventListener('change', async function(e) {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  const tessLib = await ensureLib('Tesseract');
  if (!tessLib) {
    handleMissingLibAlert('OCR Tesseract.js');
    e.target.value = '';
    return;
  }

  lastScanSource = { type: 'images', files };
  let worker = null;

  try {
    updateOcrProgress(4, 'Đang nạp mô hình nhận diện Tiếng Việt chất lượng cao (LSTM)...');
    worker = await createVietnameseOcrWorker(tessLib);
    const pagesData = [];
    const sessionState = { preferredSidewaysAngle: null };

    for (let i = 0; i < files.length; i++) {
      const pct = Math.round((i / files.length) * 90) + 6;
      const rawCanvas = await renderImageFileHighDpi(files[i]);
      const ocrRes = await recognizeCanvasSmart(rawCanvas, i + 1, files.length, worker, sessionState, pct);
      rawCanvas.width = 0;
      rawCanvas.height = 0;

      pagesData.push({
        page: i + 1,
        text: ocrRes.text,
        angle: ocrRes.angle,
        score: ocrRes.score,
        confidence: ocrRes.confidence,
        source: 'ocr'
      });
    }
    await worker.terminate();
    const rotatedCount = pagesData.filter(p => p.angle && p.angle !== 0).length;
    updateOcrProgress(
      100,
      `Hoàn tất quét ${files.length} ảnh${rotatedCount ? ` (đã tự xoay chuẩn ${rotatedCount} ảnh ngang)` : ''}!`
    );
    analyzeScannedPages(pagesData);
  } catch (err) {
    if (worker) { try { await worker.terminate(); } catch (_) {} }
    alert('Lỗi quét ảnh: ' + err.message);
  }
  e.target.value = '';
});

function openOcrRawModal(focusPage = null) {
  const modal = document.getElementById('ocrRawModal');
  const bar = document.getElementById('ocrModalRotateBar');
  const sel = document.getElementById('ocrModalPageSelect');
  if (lastScanSource && lastScannedPages.length) {
    bar.style.display = 'flex';
    sel.innerHTML = lastScannedPages.map(p => {
      const rotTxt = p.angle ? `đang xoay +${p.angle}°` : 'góc 0°';
      return `<option value="${p.page}">Trang ${p.page} (${rotTxt})</option>`;
    }).join('');
    if (focusPage) sel.value = String(focusPage);
  } else {
    bar.style.display = 'none';
  }
  modal.style.display = 'flex';
  if (focusPage) {
    const pre = document.getElementById('ocrRawTextPreview');
    const marker = `--- TRANG ${focusPage}`;
    const idx = pre.textContent.indexOf(marker);
    if (idx >= 0) {
      const ratio = idx / Math.max(1, pre.textContent.length);
      pre.scrollTop = Math.max(0, Math.floor(pre.scrollHeight * ratio) - 20);
    }
  }
}

function copyRawOcrText() {
  navigator.clipboard.writeText(document.getElementById('ocrRawTextPreview').textContent || '');
  alert('Đã copy toàn bộ văn bản Tiếng Việt vào bộ nhớ tạm.');
}

async function rescanSinglePageWithAngle(deltaOrZero) {
  if (!lastScanSource || !lastScannedPages.length) return;
  const pageNum = Number(document.getElementById('ocrModalPageSelect').value || 1);
  const statusEl = document.getElementById('ocrModalRescanStatus');
  const existing = lastScannedPages.find(p => p.page === pageNum);
  const currentAngle = existing ? (Number(existing.angle) || 0) : 0;
  const targetAngle = deltaOrZero === 0 ? 0 : ((currentAngle + deltaOrZero) % 360 + 360) % 360;

  let worker = null;
  try {
    statusEl.textContent = `Đang xoay Trang ${pageNum} → +${targetAngle}° và đọc lại Tiếng Việt...`;
    const tessLib = await ensureLib('Tesseract');
    if (!tessLib) throw new Error('Chưa tải được thư viện Tesseract.js.');
    worker = await createVietnameseOcrWorker(tessLib);

    let rawCanvas = null;
    if (lastScanSource.type === 'pdf') {
      const pdfLib = await ensureLib('pdfjsLib');
      const buf = await lastScanSource.file.arrayBuffer();
      const pdf = await pdfLib.getDocument({ data: buf }).promise;
      const page = await pdf.getPage(pageNum);
      rawCanvas = await renderPdfPageHighDpi(page, 2850);
    } else if (lastScanSource.type === 'images' && lastScanSource.files[pageNum - 1]) {
      rawCanvas = await renderImageFileHighDpi(lastScanSource.files[pageNum - 1]);
    }
    if (!rawCanvas) throw new Error('Không tìm thấy dữ liệu gốc của trang này.');

    const ocrRes = await runOcrAtAngle(rawCanvas, targetAngle, worker, 2850, true);
    rawCanvas.width = 0;
    rawCanvas.height = 0;
    await worker.terminate();

    const idx = lastScannedPages.findIndex(p => p.page === pageNum);
    const updatedPage = {
      page: pageNum,
      text: ocrRes.text,
      angle: targetAngle,
      score: ocrRes.score,
      confidence: ocrRes.confidence,
      source: 'ocr'
    };
    if (idx >= 0) lastScannedPages[idx] = updatedPage;
    analyzeScannedPages(lastScannedPages);
    openOcrRawModal(pageNum);
    statusEl.textContent = `Đã cập nhật Trang ${pageNum} (góc +${targetAngle}°, điểm TV: ${ocrRes.score}%)!`;
  } catch (err) {
    if (worker) { try { await worker.terminate(); } catch (_) {} }
    statusEl.textContent = 'Lỗi: ' + err.message;
  }
}

function renderOcrPagesSummary(pagesData) {
  const wrap = document.getElementById('ocrPagesSummaryWrap');
  const box = document.getElementById('ocrPagesSummary');
  if (!wrap || !box || !pagesData.length) return;
  wrap.style.display = 'block';
  box.innerHTML = pagesData.map(p => {
    const ang = Number(p.angle) || 0;
    const sc = p.score != null ? p.score : 75;
    const cls = sc < 42 ? 'low' : (ang !== 0 ? 'rotated' : '');
    const srcLabel = p.source === 'pdf-text' ? 'Chữ PDF gốc' : (ang !== 0 ? `Đã xoay +${ang}°` : '0°');
    return `<span class="page-chip ${cls}" onclick="openOcrRawModal(${p.page})" title="Bấm để xem văn bản Trang ${p.page} hoặc xoay lại">
      <strong>Tr.${p.page}</strong> · ${srcLabel} · TV ${sc}%
    </span>`;
  }).join('');
}

function matchStaffInWindow(cleanWin, compactWin, rawWin, staff) {
  const cName = cleanForMatch(staff.hoTen);
  if (!cName) return null;
  const compactName = cName.replace(/\s+/g, '');
  const mnvFull = extractCleanMnv(staff.mnv);
  const mnvShort = mnvFull.replace(/^0+/, '');

  if (mnvFull && /^\d{5,6}$/.test(mnvFull)) {
    const mnvRegex = new RegExp(`(?:^|\\D)0?${mnvShort}(?:\\D|$)`);
    if (mnvRegex.test(rawWin)) {
      const nameWords = cName.split(' ');
      const lastWord = nameWords[nameWords.length - 1];
      const firstWord = nameWords[0];
      if (cleanWin.includes(lastWord) || cleanWin.includes(firstWord) || rawWin.includes(mnvFull)) {
        return { tier: 1, label: 'Khớp MNV + Tên' };
      }
    }
  }

  if (cleanWin.includes(cName)) {
    const hasDob = staff.ngaySinh && rawWin.includes(staff.ngaySinh);
    return { tier: 2, label: hasDob ? 'Khớp Tên + Ngày sinh' : 'Khớp Họ tên chuẩn' };
  }

  if (compactName.length >= 9 && compactWin.includes(compactName)) {
    return { tier: 3, label: 'Khớp Tên (nối dòng/dính chữ)' };
  }

  const nameWords = cName.split(' ');
  const winWords = cleanWin.split(' ');
  const wCount = nameWords.length;
  if (wCount >= 2 && winWords.length >= Math.max(2, wCount - 1) && cName.length >= 9) {
    const targetFirst = nameWords[0];
    const targetLast = nameWords[wCount - 1];
    const maxTotalDist = cName.length >= 15 ? 2 : 1;
    const hasDob = staff.ngaySinh && rawWin.includes(staff.ngaySinh);

    // Dò cả cửa sổ wCount, wCount+1 (khi dấu mộc đỏ làm tách chữ VD "T anh") và wCount-1 (dính chữ)
    for (const spanLen of [wCount, wCount + 1, wCount - 1]) {
      if (spanLen < 2 || spanLen > winWords.length) continue;
      for (let s = 0; s <= winWords.length - spanLen; s++) {
        const sliceWords = winWords.slice(s, s + spanLen);
        if (levenshtein(targetFirst, sliceWords[0]) > 1) continue;
        if (levenshtein(targetLast, sliceWords[sliceWords.length - 1]) > 1) continue;

        const candSpaced = sliceWords.join(' ');
        const candCompact = sliceWords.join('');
        const dist = Math.min(levenshtein(cName, candSpaced), levenshtein(compactName, candCompact));
        if (dist <= maxTotalDist || (hasDob && dist <= maxTotalDist + 1)) {
          return {
            tier: hasDob ? 2 : 4,
            label: hasDob ? `Khớp Tên + Ngày sinh (${candSpaced})` : `Khớp gần đúng (${candSpaced})`
          };
        }
      }
    }
  }

  return null;
}

function matchSubjectSmart(detectedCourseName, fullHeaderText) {
  const combined = cleanForMatch(`${detectedCourseName} ${fullHeaderText}`);
  if (!combined) return null;

  const keywordRules = [
    { stt: 11, must: ['cuu ho tau bay'], any: ['thiet bi', 'resqtec', 'khai thac', 'van hanh'] },
    { stt: 1, must: ['ly thuyet', 'chua chay san bay'] },
    { stt: 2, must: ['thuc hanh', 'chua chay san bay'] },
    { stt: 3, must: ['kien thuc chung', 'hang khong'] },
    { stt: 4, must: ['an toan ve sinh lao dong'] },
    { stt: 5, must: ['hang hoa nguy hiem'] },
    { stt: 6, must: ['an toan san do'] },
    { stt: 7, must: ['an ninh hang khong'] },
    { stt: 8, must: ['dieu khien xe o to'] },
    { stt: 9, must: ['dieu khien xe chua chay'] },
    { stt: 10, must: ['he thong quan ly an toan'] },
    { stt: 12, must: ['kiem tra pccc co so'] }
  ];

  const nCourse = cleanForMatch(detectedCourseName);
  for (const rule of keywordRules) {
    const sub = subjectCatalog.find(s => s.stt === rule.stt);
    if (!sub) continue;
    const hitCourse = nCourse && rule.must.every(k => nCourse.includes(k));
    const hitHeader = rule.must.every(k => combined.includes(k)) && (!rule.any || rule.any.some(a => combined.includes(a)));
    if (hitCourse || hitHeader) return sub;
  }

  if (nCourse) {
    return subjectCatalog.find(s => {
      const baseSubName = cleanForMatch(s.name.replace(/\(.*?\)/g, '').split('-')[0]);
      return baseSubName.length >= 8 && (nCourse.includes(baseSubName) || baseSubName.includes(nCourse));
    }) || null;
  }
  return null;
}

function analyzeScannedPages(pagesData) {
  lastScannedPages = pagesData;
  const fullRawText = pagesData.map(p => {
    const meta = p.angle ? ` [Đã tự xoay +${p.angle}°]` : '';
    return `--- TRANG ${p.page}${meta} ---\n${p.text}`;
  }).join('\n\n');
  document.getElementById('ocrRawTextPreview').textContent = fullRawText;
  document.getElementById('rawOcrTextarea').value = fullRawText;

  const noRosterBanner = document.getElementById('ocrNoRosterBanner');
  if (noRosterBanner) noRosterBanner.style.display = records.length ? 'none' : 'block';
  renderOcrPagesSummary(pagesData);

  const headerText = pagesData.slice(0, 2).map(p => p.text).join('\n');
  // Cắt phần đầu trước "Căn cứ" để tránh lấy nhầm Số Quyết định / Ngày ký của các văn bản Căn cứ cũ
  const preCanCu = headerText.split(/\bCăn\s+cứ\b/i)[0] || headerText;

  let decisionStr = '';
  const qdRegex = /(?:Số|SỐ|kèm theo Quyết định số)\s*[:\.]?\s*(\d{1,6}\s*\/\s*(?:QĐ|QD|GCN|TB)[0-9A-ZĐ\/\-]*)/i;
  const qdMatch = preCanCu.match(qdRegex) || headerText.match(qdRegex);
  const cleanQdCode = qdMatch ? qdMatch[1].replace(/\s+/g, '') : '';

  const fullDateRegex = /ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(20\d{2})/i;
  const slashDateRegex = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/;
  const dateMatch = preCanCu.match(fullDateRegex) || preCanCu.match(slashDateRegex)
    || headerText.match(/\(Kèm theo[^\n]*?ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(20\d{2})/i);

  let signDate = '';
  let signYear = '';
  if (dateMatch) {
    signDate = `${dateMatch[1].padStart(2, '0')}/${dateMatch[2].padStart(2, '0')}/${dateMatch[3]}`;
    signYear = dateMatch[3];
  } else {
    const headerYearMatch = preCanCu.match(/năm\s+(20\d{2})/i) || headerText.match(/năm\s+(20\d{2})/i);
    signYear = headerYearMatch ? headerYearMatch[1] : String(new Date().getFullYear());
  }

  if (cleanQdCode) decisionStr = signDate ? `${cleanQdCode} ngày ${signDate}` : cleanQdCode;
  else if (signDate) decisionStr = `Quyết định ngày ${signDate}`;

  // Bóc tách tên khóa học nhiều dòng (VD "Về việc Công nhận kết quả khóa học ... năm 2026")
  let detectedCourseName = '';
  const multiLineVv = preCanCu.match(/(?:V\/v|Về việc)\s+([\s\S]{12,320}?)(?=\n\s*(?:GIÁM ĐỐC|TỔNG GIÁM ĐỐC|CHỦ TỊCH|CĂN CỨ|QUYẾT ĐỊNH)|\n\n|$)/i);
  if (multiLineVv) {
    detectedCourseName = multiLineVv[1].replace(/\s+/g, ' ').trim();
    detectedCourseName = detectedCourseName
      .replace(/^công nhận kết quả\s+(?:khóa học|lớp học|huấn luyện|đào tạo)?\s*/i, '')
      .replace(/\s+cho cán bộ,\s*nhân viên[\s\S]*$/i, '')
      .trim();
    if (detectedCourseName) {
      detectedCourseName = detectedCourseName.charAt(0).toUpperCase() + detectedCourseName.slice(1);
    }
  }
  if (!detectedCourseName) {
    const fallbackPatterns = [
      /(?:BẢNG ĐIỂM|DANH SÁCH)\s+(?:KHÓA HỌC|LỚP HỌC)?\s*([^\n\(]{10,160})/i,
      /(?:khóa huấn luyện|khóa học|lớp huấn luyện|chuyên đề)\s*[:\-]?\s*([^\n\.]{10,150})/i
    ];
    for (const pat of fallbackPatterns) {
      const m = headerText.match(pat);
      if (m) {
        detectedCourseName = (m[1] || m[0]).replace(/\s+/g, ' ').trim();
        break;
      }
    }
  }

  // Bóc tách trực tiếp Thời hạn huấn luyện định kỳ kế tiếp nếu ghi rõ trong Điều 2 (VD: "trước tháng 11/2027")
  let explicitRetrain = '';
  const retrainMatch = headerText.match(/(?:thời hạn huấn luyện[^\n:]*|đào tạo lại[^\n:]*|hiệu lực đến)\s*:\s*(?:trước\s+)?(?:tháng\s+|ngày\s+)?(\d{1,2}\/\d{1,2}\/20\d{2}|\d{1,2}\/20\d{2}|20\d{2})/i);
  if (retrainMatch) {
    explicitRetrain = retrainMatch[1].trim();
  }

  const matchedSubject = matchSubjectSmart(detectedCourseName, preCanCu);

  const foundMap = new Map();
  const codeRegex = /\b(20\d{2}\s*\/\s*[A-Z0-9Đ\-\s]{2,25}\s*\/\s*[A-Z0-9\-]{1,15}(?:\s*\/\s*[A-Z0-9&\-]{2,15}){0,3}|[A-Z0-9\-]{3,15}\/(?:DAD|HAN|VCL|TATLĐ|CHK)[A-Z0-9\/\-]*)\b/i;

  for (const pObj of pagesData) {
    const lines = pObj.text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

    // Lượt 1: Khớp chính xác trên từng hàng đơn (giữ chuẩn Mã khóa học riêng của đúng người trên hàng đó)
    for (let i = 0; i < lines.length; i++) {
      const rawWin = lines[i];
      const cleanWin = cleanForMatch(rawWin);
      if (cleanWin.length < 5) continue;
      const compactWin = cleanWin.replace(/\s+/g, '');
      const rowCodeMatch = rawWin.match(codeRegex);
      const extractedCode = rowCodeMatch ? rowCodeMatch[1].replace(/\s+/g, '') : '';

      for (const staff of records) {
        const res = matchStaffInWindow(cleanWin, compactWin, rawWin, staff);
        if (res) {
          const prev = foundMap.get(staff.mnv);
          if (!prev || !prev.singleLine || res.tier < prev.tier || (!prev.code && extractedCode)) {
            foundMap.set(staff.mnv, {
              checked: true,
              singleLine: true,
              tier: res.tier,
              page: pObj.page,
              mnv: staff.mnv,
              hoTen: staff.hoTen,
              chucVu: staff.chucVu,
              confidence: res.label,
              code: extractedCode || (prev ? prev.code : ''),
              rawLine: rawWin.slice(0, 180)
            });
          }
        }
      }
    }

    // Lượt 2: Chỉ nối 2 dòng liên tiếp cho những người bị ngắt dòng họ tên trong ô bảng hẹp
    for (let i = 0; i < lines.length - 1; i++) {
      const rawWin = `${lines[i]} ${lines[i + 1]}`;
      const cleanWin = cleanForMatch(rawWin);
      if (cleanWin.length < 8) continue;
      const compactWin = cleanWin.replace(/\s+/g, '');
      const rowCodeMatch = rawWin.match(codeRegex);
      const extractedCode = rowCodeMatch ? rowCodeMatch[1].replace(/\s+/g, '') : '';

      for (const staff of records) {
        if (foundMap.get(staff.mnv)?.singleLine) continue;
        const res = matchStaffInWindow(cleanWin, compactWin, rawWin, staff);
        if (res) {
          const prev = foundMap.get(staff.mnv);
          if (!prev || res.tier < prev.tier || (!prev.code && extractedCode)) {
            foundMap.set(staff.mnv, {
              checked: true,
              singleLine: false,
              tier: res.tier,
              page: pObj.page,
              mnv: staff.mnv,
              hoTen: staff.hoTen,
              chucVu: staff.chucVu,
              confidence: res.label,
              code: extractedCode || (prev ? prev.code : ''),
              rawLine: rawWin.slice(0, 180)
            });
          }
        }
      }
    }
  }

  currentOcrMatches = Array.from(foundMap.values()).sort((a, b) => a.page - b.page);

  const modeSel = document.getElementById('ocrCourseMode');
  modeSel.innerHTML = `<option value="new">+ TẠO CHUYÊN ĐỀ MỚI (STT ${subjectCatalog.length + 1} — Tự thêm cho cả ${records.length || 37} người)</option>` +
    subjectCatalog.map(s => `<option value="${s.stt}">Cập nhật vào chuyên đề có sẵn: ${s.stt}. ${s.name}</option>`).join('');

  if (matchedSubject) {
    modeSel.value = String(matchedSubject.stt);
    document.getElementById('courseTypeBadge').textContent = `Khớp chuyên đề STT ${matchedSubject.stt}`;
    document.getElementById('courseTypeBadge').className = 'pill valid';
  } else {
    modeSel.value = 'new';
    document.getElementById('courseTypeBadge').textContent = `KHÓA HỌC MỚI — SẼ TẠO STT ${subjectCatalog.length + 1}`;
    document.getElementById('courseTypeBadge').className = 'pill new-tag';
  }

  document.getElementById('ocrNewCourseName').value = detectedCourseName || 'Chuyên đề huấn luyện mới (Nhập tên chuẩn)';
  document.getElementById('ocrYear').value = signYear;
  const decInput = document.getElementById('ocrDecision');
  decInput.value = decisionStr;
  decInput.dataset.signDate = signDate;
  decInput.dataset.explicitRetrain = explicitRetrain;

  onOcrCourseModeChange();
  if (explicitRetrain) {
    document.getElementById('ocrRetrain').value = explicitRetrain;
  }

  populateManualAddSelect();
  renderOcrMatchesTable();
  document.getElementById('ocrReviewSection').style.display = 'grid';
  saveOcrSessionToDB();
  markDirty('Đã có kết quả quét mới — bấm Lưu JSON để cất trữ');
}

function populateManualAddSelect() {
  const sel = document.getElementById('manualAddStaffSelect');
  if (!sel) return;
  if (!records.length) {
    sel.innerHTML = '<option value="">Chưa nạp danh sách nhân sự (vào Tab 5 để nạp)</option>';
    return;
  }
  const existingMnvs = new Set(currentOcrMatches.map(m => m.mnv));
  const remaining = records.filter(r => !existingMnvs.has(r.mnv));
  sel.innerHTML = remaining.length
    ? remaining.map(r => `<option value="${r.mnv}">${r.mnv} — ${r.hoTen} (${r.chucVu || ''})</option>`).join('')
    : `<option value="">Đã có đủ toàn bộ ${records.length} CBCNV</option>`;
}

function manualAddStaffToOcr() {
  const sel = document.getElementById('manualAddStaffSelect');
  const mnv = sel.value;
  if (!mnv) return;
  const staff = records.find(r => r.mnv === mnv);
  if (!staff) return;
  syncLiveOcrMatchesFromDom();
  currentOcrMatches.push({
    checked: true,
    tier: 0,
    page: '-',
    mnv: staff.mnv,
    hoTen: staff.hoTen,
    chucVu: staff.chucVu,
    confidence: 'Bổ sung thủ công',
    code: '',
    rawLine: '[Người dùng chọn bổ sung thủ công từ danh sách CBCNV]'
  });
  populateManualAddSelect();
  renderOcrMatchesTable();
  saveOcrSessionToDB();
}

function onOcrCourseModeChange() {
  const isNew = document.getElementById('ocrCourseMode').value === 'new';
  document.getElementById('newCourseNameWrap').style.display = isNew ? 'block' : 'none';
  document.getElementById('newCourseCycleWrap').style.display = isNew ? 'block' : 'none';
  recalcOcrRetrainDate();
}

function recalcOcrRetrainDate() {
  const explicitRetrain = document.getElementById('ocrDecision')?.dataset.explicitRetrain || '';
  const mode = document.getElementById('ocrCourseMode').value;
  let cycle = 3;
  if (mode === 'new') {
    cycle = Number(document.getElementById('ocrNewCourseCycle').value || 0);
  } else {
    const sub = subjectCatalog.find(s => s.stt === Number(mode));
    cycle = sub ? sub.cycle : 3;
  }

  if (cycle === 0) {
    document.getElementById('ocrRetrain').value = 'Không thời hạn';
    return;
  }

  if (explicitRetrain) {
    document.getElementById('ocrRetrain').value = explicitRetrain;
    return;
  }

  const signDate = document.getElementById('ocrDecision').dataset.signDate || '';
  const dmy = signDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const yr = Number(document.getElementById('ocrYear').value);

  if (dmy && Number(dmy[3]) === yr) {
    document.getElementById('ocrRetrain').value = `${dmy[1]}/${dmy[2]}/${yr + cycle}`;
  } else if (yr >= 2000) {
    document.getElementById('ocrRetrain').value = String(yr + cycle);
  }
}

function updateOcrSelectedCount() {
  const chks = Array.from(document.querySelectorAll('.ocr-row-chk'));
  const sel = chks.filter(c => c.checked).length;
  const info = document.getElementById('ocrSelectedCountInfo');
  if (info) {
    info.textContent = chks.length
      ? `Đã tích chọn ${sel} / ${chks.length} nhân sự để lưu`
      : 'Chưa có nhân sự nào khớp trong danh sách';
  }
}

function renderOcrMatchesTable() {
  const tbody = document.getElementById('ocrMatchesBody');
  if (!records.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--warn);padding:20px;">Văn bản Tiếng Việt đã được quét xong! Hãy bấm <strong>"Xem văn bản Tiếng Việt quét được &amp; Xoay trang"</strong> ở trên để kiểm tra nội dung, hoặc sang <strong>Tab 5</strong> nạp danh sách 37 CBCNV để hệ thống tự động lọc tên.</td></tr>';
    updateOcrSelectedCount();
    return;
  }
  if (!currentOcrMatches.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--danger);padding:20px;">Không tìm thấy tên CBCNV Đội CHKN nào trong văn bản này. Hãy bấm <strong>"Xem văn bản Tiếng Việt quét được &amp; Xoay trang"</strong> để kiểm tra hoặc dùng ô "Bổ sung thủ công" phía trên.</td></tr>';
    updateOcrSelectedCount();
    return;
  }
  tbody.innerHTML = currentOcrMatches.map((m, idx) => `
    <tr>
      <td><input type="checkbox" class="ocr-row-chk" data-idx="${idx}" ${m.checked ? 'checked' : ''} onchange="updateOcrSelectedCount()" /></td>
      <td class="mono">Tr.${m.page}</td>
      <td class="mono">${m.mnv}</td>
      <td><strong>${m.hoTen}</strong><br><span style="font-size:0.75rem;color:var(--muted);">${m.chucVu || ''}</span></td>
      <td><span class="pill ${m.tier <= 2 ? 'valid' : 'soon'}">${m.confidence}</span></td>
      <td><input type="text" class="ocr-row-code" data-idx="${idx}" value="${m.code.replace(/"/g, '&quot;')}" placeholder="Nhập/sửa mã khóa học..." style="width:100%;padding:5px 8px;" /></td>
      <td style="font-size:0.76rem;color:var(--muted);max-width:340px;">${m.rawLine}</td>
    </tr>
  `).join('');
  updateOcrSelectedCount();
}

const TRAINING_HISTORY_KEY = 'chkn_training_history_v1';

function loadTrainingUpdateHistory() {
  try {
    const raw = localStorage.getItem(TRAINING_HISTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

function saveTrainingUpdateHistory(list, opts = {}) {
  const fromRemote = !!(opts && opts.silentSync) || (typeof isApplyingRemoteDriveSync === 'function' && isApplyingRemoteDriveSync());
  try {
    localStorage.setItem(TRAINING_HISTORY_KEY, JSON.stringify((list || []).slice(0, 60)));
    if (!fromRemote && typeof notifyLocalDataChanged === 'function') {
      notifyLocalDataChanged('training-history');
    }
  } catch (_) {}
}

function recordTrainingUpdateHistory(batch) {
  if (!batch || !Array.isArray(batch.entries) || !batch.entries.length) return;
  const list = loadTrainingUpdateHistory();
  list.unshift({
    id: 'upd_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    timestamp: new Date().toISOString(),
    source: batch.source || 'Cập nhật ĐT',
    subjectStt: Number(batch.subjectStt || 0),
    subjectName: batch.subjectName || '',
    isNewSubject: !!batch.isNewSubject,
    year: batch.year || '',
    retrain: batch.retrain || '',
    decision: batch.decision || '',
    entries: batch.entries
  });
  saveTrainingUpdateHistory(list);
  renderTrainingUpdateHistory();
}

async function undoTrainingHistoryPerson(batchId, mnv) {
  const list = loadTrainingUpdateHistory();
  const batch = list.find(b => b.id === batchId);
  if (!batch) return;
  const entry = (batch.entries || []).find(e => e.mnv === mnv);
  if (!entry || entry.undone) return;

  if (!confirm(`Xóa / hoàn tác kết quả môn "${batch.subjectName}" vừa cập nhật cho "${entry.hoTen}" (${extractCleanMnv(entry.mnv)})?`)) return;

  let changed = false;
  records = records.map(r => {
    const shaped = ensureRecordShape(r);
    if (shaped.mnv === mnv) {
      const tIdx = shaped.trainings.findIndex(t => Number(t.stt) === Number(batch.subjectStt));
      if (tIdx >= 0) {
        if (entry.prev && (entry.prev.namHoc || entry.prev.daoTaoLai || entry.prev.canCu)) {
          shaped.trainings[tIdx] = {
            stt: shaped.trainings[tIdx].stt,
            chuyenDe: shaped.trainings[tIdx].chuyenDe,
            namHoc: entry.prev.namHoc || '*Chưa đào tạo*',
            daoTaoLai: entry.prev.daoTaoLai || '*Chưa đào tạo*',
            canCu: entry.prev.canCu || '*Chưa đào tạo*'
          };
        } else {
          shaped.trainings[tIdx] = {
            stt: shaped.trainings[tIdx].stt,
            chuyenDe: shaped.trainings[tIdx].chuyenDe,
            namHoc: '*Chưa đào tạo*',
            daoTaoLai: '*Chưa đào tạo*',
            canCu: '*Chưa đào tạo*'
          };
        }
        shaped.updatedAt = new Date().toISOString();
        changed = true;
      }
    }
    return shaped;
  });

  entry.undone = true;
  saveTrainingUpdateHistory(list);
  if (changed) {
    await saveAllToDB(records);
    markDirty(`Đã xóa/hoàn tác đào tạo cho ${entry.hoTen}`);
  }
  renderTrainingUpdateHistory();
  if (typeof showToast === 'function') showToast(`↩️ Đã hoàn tác "${entry.hoTen}" khỏi đợt cập nhật!`, 'ok');
}

async function undoTrainingHistoryBatch(batchId) {
  const list = loadTrainingUpdateHistory();
  const batch = list.find(b => b.id === batchId);
  if (!batch) return;
  const activeEntries = (batch.entries || []).filter(e => !e.undone);
  if (!activeEntries.length) return alert('Đợt cập nhật này đã được hoàn tác toàn bộ trước đó.');
  if (!confirm(`Hoàn tác / xóa kết quả môn "${batch.subjectName}" của toàn bộ ${activeEntries.length} nhân sự trong đợt cập nhật này?`)) return;

  const mapByMnv = new Map(activeEntries.map(e => [e.mnv, e]));
  records = records.map(r => {
    const shaped = ensureRecordShape(r);
    const entry = mapByMnv.get(shaped.mnv);
    if (entry) {
      const tIdx = shaped.trainings.findIndex(t => Number(t.stt) === Number(batch.subjectStt));
      if (tIdx >= 0) {
        shaped.trainings[tIdx] = {
          stt: shaped.trainings[tIdx].stt,
          chuyenDe: shaped.trainings[tIdx].chuyenDe,
          namHoc: (entry.prev && entry.prev.namHoc) ? entry.prev.namHoc : '*Chưa đào tạo*',
          daoTaoLai: (entry.prev && entry.prev.daoTaoLai) ? entry.prev.daoTaoLai : '*Chưa đào tạo*',
          canCu: (entry.prev && entry.prev.canCu) ? entry.prev.canCu : '*Chưa đào tạo*'
        };
        shaped.updatedAt = new Date().toISOString();
      }
    }
    return shaped;
  });

  activeEntries.forEach(e => { e.undone = true; });
  saveTrainingUpdateHistory(list);
  await saveAllToDB(records);
  markDirty(`Đã hoàn tác cả đợt (${activeEntries.length} người)`);
  renderTrainingUpdateHistory();
  if (typeof showToast === 'function') showToast(`↩️ Đã xóa/hoàn tác toàn bộ ${activeEntries.length} nhân sự của đợt này!`, 'ok');
}

function removeTrainingHistoryLog(batchId) {
  const list = loadTrainingUpdateHistory().filter(b => b.id !== batchId);
  saveTrainingUpdateHistory(list);
  renderTrainingUpdateHistory();
}

function clearTrainingUpdateHistory() {
  const list = loadTrainingUpdateHistory();
  if (!list.length) return;
  if (!confirm('Xóa danh sách nhật ký hiển thị này? (Dữ liệu đào tạo đã lưu trong hồ sơ nhân sự KHÔNG bị xóa.)')) return;
  saveTrainingUpdateHistory([]);
  renderTrainingUpdateHistory();
}

function openTrainingHistoryModal() {
  renderTrainingUpdateHistory();
  const bd = document.getElementById('trainingHistoryModal');
  if (bd) bd.classList.add('open');
}

function closeTrainingHistoryModal() {
  const bd = document.getElementById('trainingHistoryModal');
  if (bd) bd.classList.remove('open');
}

function mergeTrainingUpdateHistory(incoming, opts = {}) {
  if (!Array.isArray(incoming) || !incoming.length) return;
  const local = loadTrainingUpdateHistory();
  const byId = new Map();
  for (const item of [...incoming, ...local]) {
    if (!item || !item.id) continue;
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
    } else {
      // Giữ trạng thái undone nếu đã hoàn tác ở 1 trong 2 thiết bị
      const mergedEntries = (item.entries || []).map(e => {
        const pe = (prev.entries || []).find(x => extractCleanMnv(x.mnv) === extractCleanMnv(e.mnv));
        return pe ? { ...e, undone: Boolean(e.undone || pe.undone) } : e;
      });
      byId.set(item.id, { ...prev, ...item, entries: mergedEntries });
    }
  }
  const merged = Array.from(byId.values())
    .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))
    .slice(0, 60);
  saveTrainingUpdateHistory(merged, opts);
  renderTrainingUpdateHistory();
}

function renderTrainingUpdateHistory() {
  const list = loadTrainingUpdateHistory();
  const activeBatchCount = list.filter(b => Array.isArray(b.entries) && b.entries.some(e => !e.undone)).length;
  document.querySelectorAll('.tr-hist-count-badge').forEach(el => {
    el.textContent = String(activeBatchCount);
  });

  const targets = [
    document.getElementById('ocrTrainingHistoryWrap'),
    document.getElementById('batchTrainingHistoryWrap'),
    document.getElementById('inboxTrainingHistoryWrap'),
    document.getElementById('modalTrainingHistoryWrap')
  ].filter(Boolean);
  if (!targets.length) return;

  if (!list.length) {
    const emptyHtml = '<div class="small muted" style="padding:14px;text-align:center;border:1px dashed var(--ln);border-radius:10px">Chưa có đợt cập nhật đào tạo nào được ghi nhận. Mỗi lần bạn lưu kết quả từ Quét OCR, Hộp thư Drive hoặc Cập nhật loạt, danh sách nhân sự vừa lưu sẽ hiện ngay tại đây để tiện kiểm tra &amp; xóa nhanh nếu nhầm.</div>';
    targets.forEach(el => { el.innerHTML = emptyHtml; });
    return;
  }

  const html = `<div class="tr-hist-list">${list.map((b, idx) => {
    const dt = new Date(b.timestamp);
    const timeStr = Number.isNaN(dt.getTime()) ? '' : dt.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
    const entries = Array.isArray(b.entries) ? b.entries : [];
    const activeCnt = entries.filter(e => !e.undone).length;
    const srcCls = b.source === 'Quét OCR' ? 'teal' : (b.source === 'Hộp thư Drive' ? 'soon' : '');
    const peopleHtml = entries.map(e => `
      <div class="tr-hist-person${e.undone ? ' undone' : ''}">
        <div class="tr-hist-pinfo">
          <b>${esc(e.hoTen || '')}</b> <span class="mono small muted">(${esc(extractCleanMnv(e.mnv) || '—')})</span>
          <div class="small muted">${esc(e.newYear || b.year || '')}${e.newRetrain || b.retrain ? ` → ${esc(e.newRetrain || b.retrain)}` : ''}${e.newCanCu ? ` · ${esc(e.newCanCu)}` : ''}</div>
        </div>
        ${e.undone
          ? '<span class="pill">Đã hoàn tác</span>'
          : `<button type="button" class="btn sm danger" data-bid="${esc(b.id)}" data-mnv="${esc(e.mnv)}" onclick="undoTrainingHistoryPerson(this.dataset.bid, this.dataset.mnv)" title="Xóa / hoàn tác kết quả của người này">✕ Xóa</button>`}
      </div>`).join('');

    return `<details class="tr-hist-item"${idx === 0 ? ' open' : ''}>
      <summary class="tr-hist-hd">
        <div class="tr-hist-hd-main">
          <div class="row center" style="gap:6px;flex-wrap:wrap">
            <span class="pill ${srcCls}">${esc(b.source || 'Cập nhật')}</span>
            <strong style="font-size:13.5px">${esc(b.subjectName || `Môn #${b.subjectStt}`)}</strong>
            <span class="pill ${activeCnt ? 'ok' : ''}">${activeCnt}/${entries.length} người</span>
          </div>
          <div class="small muted" style="margin-top:3px">🕒 ${esc(timeStr)}${b.decision ? ` · QĐ: ${esc(b.decision)}` : ''}</div>
        </div>
        <div class="tr-hist-hd-act" onclick="event.stopPropagation()">
          ${activeCnt
            ? `<button type="button" class="btn sm danger" data-bid="${esc(b.id)}" onclick="undoTrainingHistoryBatch(this.dataset.bid)">↩️ Xóa cả đợt (${activeCnt})</button>`
            : `<button type="button" class="btn sm ghost" data-bid="${esc(b.id)}" onclick="removeTrainingHistoryLog(this.dataset.bid)">Ẩn dòng</button>`}
        </div>
      </summary>
      <div class="tr-hist-people">${peopleHtml}</div>
    </details>`;
  }).join('')}</div>`;

  targets.forEach(el => { el.innerHTML = html; });
}

async function commitOcrResultsToDb() {
  if (!records.length) return alert('Hãy nạp danh sách 37 nhân sự gốc (ở Tab 5) trước khi lưu kết quả khóa học.');
  const selectedRows = [];
  document.querySelectorAll('.ocr-row-chk').forEach(chk => {
    if (chk.checked) {
      const idx = Number(chk.dataset.idx);
      const codeInput = document.querySelector(`.ocr-row-code[data-idx="${idx}"]`);
      selectedRows.push({
        ...currentOcrMatches[idx],
        code: codeInput ? codeInput.value.trim() : ''
      });
    }
  });

  if (!selectedRows.length) return alert('Chưa có nhân sự nào được tích chọn để lưu.');

  const mode = document.getElementById('ocrCourseMode').value;
  const year = document.getElementById('ocrYear').value.trim();
  const retrain = document.getElementById('ocrRetrain').value.trim();
  const decision = document.getElementById('ocrDecision').value.trim();

  let targetSub = null;
  let isCreatedNew = false;

  if (mode === 'new') {
    let rawName = document.getElementById('ocrNewCourseName').value.trim();
    if (!rawName) return alert('Hãy nhập tên chuyên đề / khóa học mới.');
    const cycle = Number(document.getElementById('ocrNewCourseCycle').value || 0);
    if (cycle > 0 && !rawName.includes('(')) rawName = `${rawName} (ĐK ${cycle} năm)`;
    const newStt = subjectCatalog.length + 1;
    targetSub = { stt: newStt, name: rawName, cycle };
    subjectCatalog.push(targetSub);
    isCreatedNew = true;
  } else {
    targetSub = subjectCatalog.find(s => s.stt === Number(mode));
  }

  const matchedMap = new Map(selectedRows.map(r => [r.mnv, r]));
  const updatedStaffList = [];
  const historyEntries = [];

  records = records.map(r => {
    const shaped = ensureRecordShape(r);
    if (matchedMap.has(shaped.mnv)) {
      const item = matchedMap.get(shaped.mnv);
      const canCu = item.code ? `${decision} (Mã: ${item.code})` : (decision || 'Đã hoàn thành');
      const tIdx = shaped.trainings.findIndex(t => t.stt === targetSub.stt);
      if (tIdx >= 0) {
        const oldT = shaped.trainings[tIdx];
        historyEntries.push({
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
          namHoc: year,
          daoTaoLai: retrain,
          canCu
        };
      }
      shaped.updatedAt = new Date().toISOString();
      updatedStaffList.push(shaped);
    }
    return shaped;
  });

  await saveAllToDB(records);
  recordTrainingUpdateHistory({
    source: 'Quét OCR',
    subjectStt: targetSub.stt,
    subjectName: targetSub.name,
    isNewSubject: isCreatedNew,
    year,
    retrain,
    decision,
    entries: historyEntries
  });
  markDirty(`Đã lưu ${updatedStaffList.length} hồ sơ từ văn bản scan (chưa xuất file gốc)`);

  const msg = isCreatedNew
    ? `Đã tự tạo chuyên đề mới [STT ${targetSub.stt}: ${targetSub.name}] cho toàn đội và điền đầy đủ kết quả cho ${updatedStaffList.length} CBCNV!\n\nBạn có muốn xuất ngay file Word (.docx) chuẩn mẫu cho ${updatedStaffList.length} người này không?`
    : `Đã cập nhật chuyên đề [${targetSub.name}] cho ${updatedStaffList.length} CBCNV!\n\nBạn có muốn xuất ngay file Word (.docx) cho ${updatedStaffList.length} người này không?`;

  if (confirm(msg)) exportTrainingDocx(updatedStaffList);
}

function compressAvatar(dataUrl) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 150;
      canvas.height = 200;
      canvas.getContext('2d').drawImage(img, 0, 0, 150, 200);
      resolve(canvas.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/* ==========================================================================
   BỘ QUÉT THÔNG MINH WORD (.DOCX) & EXCEL (.XLSX/.XLS/.CSV) – TỰ PHÂN TẦNG
   ========================================================================== */
function isFooterOrNoiseRow(rawText) {
  const n = norm(rawText);
  if (!n) return true;
  if (/^(tong cong|cong\s*:|tong so|nguoi lap|nguoi khai|lap bieu|duyet|phe duyet|ky ten|ghi chu\s*:|da nang,|ngay \d+ thang \d+|cong hoa xa hoi|doc lap|ho so theo doi)/.test(n)) return true;
  if (n.includes('ky va ghi ro') || n.includes('ky, ghi ro') || n.includes('ket qua dao tao') || n.includes('huan luyen dinh ky')) return true;
  if (n === 'tong' || n === 'cong') return true;
  return false;
}

function classifyBannerLevel(rawText) {
  const s = String(rawText || '').replace(/\s+/g, ' ').trim();
  const n = norm(s);
  if (!s || s.length < 3 || s.length > 110 || isFooterOrNoiseRow(s)) return null;
  if (/^\d+$/.test(s)) return null;
  // Bỏ qua tiêu đề nội bộ bảng đào tạo / tên cơ quan đầu trang
  if (/(ket qua dao tao|huan luyen dinh ky|nang dinh chuyen mon|trung tam dieu hanh|cang hang khong|tong cong ty)/.test(n)) return null;
  // Tầng 1 ưu tiên: Số La Mã (I., II., IV...), chữ in hoa đầu mục (A., B.), Tổ/Kíp/Ca/Ban chỉ huy/Khối/Đội
  if (/^(?:(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\.\s|[A-Z]\.\s)/.test(s) ||
      /^(?:phan\s|muc\s|to(?:\s*truc)?\s*(?:so\s*)?\d+|kip(?:\s*truc)?\s*\d+|ca\s*truc\s*\d+|ban chi huy|lanh dao|chi huy doi|khoi\s|doi\s)/i.test(n)) {
    return { level: 1, label: s };
  }
  // Tầng 2: Trạm, mục nhỏ a., a), 1.1, Nhóm, Bộ phận
  if (/^[a-z](?:\)|\.\s)/.test(s) ||
      /^(?:tram\s*(?:so\s*)?\d+|\d+\.\d+\.?\s|nhom\s|bo phan\s)/i.test(n)) {
    return { level: 2, label: s };
  }
  return null;
}

function detectSmartColumnMap(headerCells) {
  const colIdx = {
    stt: -1, mnv: -1, hoTen: -1, hoDem: -1, ten: -1,
    ngaySinh: -1, noiO: -1, queQuan: -1, noiSinh: -1,
    chucVu: -1, donVi: -1, toTruc: -1, sectionGroup: -1, sectionSub: -1, tram: -1,
    cccd: -1, ngayCap: -1, sdt: -1, email: -1,
    trinhDoChuyenMon: -1, giayPhepKTVHTB: -1, ngoaiNguTinHoc: -1
  };
  const usedCols = new Set();
  const extraCols = [];
  const rawLabels = headerCells.map(c => String(c || '').replace(/\s+/g, ' ').trim());
  const normLabels = rawLabels.map(c => norm(c));

  const pick = (key, pred) => {
    const idx = normLabels.findIndex((h, i) => !usedCols.has(i) && h && pred(h));
    if (idx >= 0) { colIdx[key] = idx; usedCols.add(idx); }
  };

  pick('stt', h => h === 'stt' || h === 'tt' || h === 'so tt' || h === 'so thu tu');
  pick('mnv', h => h === 'mnv' || h === 'msnv' || h.includes('ma nv') || h.includes('ma nhan vien') || h.includes('ma so nv') || h.includes('ma cb') || h === 'ma so');

  // Ưu tiên nhận diện cặp cột tách "Họ đệm" + "Tên" (kể cả khi tiêu đề 2 dòng gộp "Họ và tên | Họ đệm / Tên")
  const hasSplitName = normLabels.some(h => h.includes('ho dem') || h.includes('ten dem') || h.includes('ho lot') || h === 'ho') &&
    normLabels.some(h => h === 'ten' || h === 'ten goi' || h === 'ho va ten ten' || h === 'ho ten ten');
  if (hasSplitName) {
    pick('hoDem', h => h.includes('ho dem') || h.includes('ten dem') || h.includes('ho lot') || h === 'ho');
    pick('ten', h => h === 'ten' || h === 'ten goi' || h === 'ho va ten ten' || h === 'ho ten ten');
  } else {
    pick('hoTen', h => !h.includes('ten dem') && !h.includes('ho dem') && !h.includes('ho lot') &&
      (h.includes('ho va ten') || h === 'ho ten' || h.includes('ho ten cb') || h.includes('ten nhan vien') || h === 'cbcnv'));
  }

  pick('ngaySinh', h => h.includes('ngay sinh') || h.includes('nam sinh') || h.includes('sinh ngay') || h === 'dob');
  pick('chucVu', h => h.includes('chuc vu') || h.includes('chuc danh') || h.includes('vi tri') || h === 'nhiem vu');
  pick('toTruc', h => h === 'to' || h.includes('to truc') || h === 'kip' || h.includes('kip truc') || h === 'ca truc' || h === 'nhom truc');
  pick('sectionGroup', h => h.includes('tang khoi') || h.includes('phan tang') || h.includes('khoi truc') || h.includes('nhom phan tang'));
  pick('sectionSub', h => h.includes('nhanh tram') || h.includes('phan nhanh') || h === 'nhanh');
  pick('tram', h => h === 'tram' || h.includes('tram truc') || h.includes('khu vuc'));
  pick('donVi', h => h.includes('don vi') || h.includes('phong ban') || h.includes('bo phan') || h === 'doi');
  pick('cccd', h => (h.includes('cccd') || h.includes('cmnd') || h.includes('can cuoc')) && !h.includes('ngay cap') && !h.includes('noi cap'));
  pick('ngayCap', h => h.includes('ngay cap'));
  pick('sdt', h => h.includes('dien thoai') || h === 'sdt' || h.includes('so dt') || h.includes('di dong') || h.includes('phone') || h.includes('lien he'));
  pick('email', h => h.includes('email') || h.includes('thu dien tu') || h === 'mail');
  pick('noiO', h => h.includes('noi o') || h.includes('cho o') || h.includes('dia chi') || h.includes('thuong tru') || h.includes('tam tru'));
  pick('queQuan', h => h.includes('que quan') || h.includes('nguyen quan'));
  pick('noiSinh', h => h.includes('noi sinh'));
  pick('trinhDoChuyenMon', h => h.includes('trinh do') && !h.includes('ngoai ngu') && !h.includes('tin hoc') || h.includes('chuyen mon') || h.includes('bang cap'));
  pick('giayPhepKTVHTB', h => h.includes('giay phep') || h.includes('nang dinh') || h.includes('ktvhtb'));
  pick('ngoaiNguTinHoc', h => h.includes('ngoai ngu') || h.includes('tin hoc'));

  rawLabels.forEach((lbl, i) => {
    if (!usedCols.has(i) && lbl && !/^\d{1,2}$/.test(lbl)) {
      extraCols.push({ idx: i, label: lbl });
    }
  });

  const hasName = colIdx.hoTen >= 0 || (colIdx.hoDem >= 0 && colIdx.ten >= 0);
  const score = (hasName ? 4 : 0) + (colIdx.mnv >= 0 ? 2 : 0) + (colIdx.stt >= 0 ? 1 : 0) +
    (colIdx.chucVu >= 0 ? 1 : 0) + (colIdx.cccd >= 0 ? 1 : 0) + (colIdx.sdt >= 0 ? 1 : 0) + (colIdx.ngaySinh >= 0 ? 1 : 0);

  return { colIdx, extraCols, hasName, score };
}

function findSmartHeaderRow(rows) {
  let best = null;
  const limit = Math.min(rows.length, 22);
  for (let r = 0; r < limit; r++) {
    const row = rows[r] || [];
    const m1 = detectSmartColumnMap(row);
    if (m1.hasName && m1.score >= 5 && (!best || m1.score > best.score)) {
      best = { headerIdx: r, dataStart: r + 1, ...m1 };
    }
    // Kiểm tra trường hợp tiêu đề gộp 2 dòng liên tiếp
    if (r + 1 < limit) {
      const next = rows[r + 1] || [];
      const maxLen = Math.max(row.length, next.length);
      const combined = Array.from({ length: maxLen }, (_, c) => {
        const a = String(row[c] || '').trim(), b = String(next[c] || '').trim();
        if (!b || norm(a) === norm(b)) return a;
        if (!a) return b;
        return `${a} ${b}`;
      });
      const m2 = detectSmartColumnMap(combined);
      const nextLooksSubHdr = next.some(c => {
        const nc = norm(c);
        return nc === 'ten' || nc === 'ho dem' || nc === 'ngay cap' || nc === 'so' || nc === 'nam' || nc === 'nu';
      });
      const beatsOrExtends = !best ? m2.score >= 5 : (best.headerIdx === r ? m2.score >= best.score : m2.score > best.score);
      if (m2.hasName && nextLooksSubHdr && beatsOrExtends) {
        best = { headerIdx: r, dataStart: r + 2, ...m2 };
      }
    }
  }
  return best;
}

function extractNameFromRow(row, colIdx) {
  if (colIdx.hoTen >= 0) return String(row[colIdx.hoTen] || '').replace(/\s+/g, ' ').trim();
  if (colIdx.hoDem >= 0 && colIdx.ten >= 0) {
    return `${String(row[colIdx.hoDem] || '').trim()} ${String(row[colIdx.ten] || '').trim()}`.replace(/\s+/g, ' ').trim();
  }
  return '';
}

function scanTabularRowsSmart(rows, opts = {}) {
  const { defaultSection = '', sourceFile = '', getAvatarForRow = null } = opts;
  const hdr = findSmartHeaderRow(rows);
  if (!hdr) return { items: [], title: '', extraColNames: [], detectedLayers: [] };

  // Lấy tiêu đề lớn phía trên bảng nếu có
  let title = '';
  for (let r = 0; r < hdr.headerIdx; r++) {
    const line = (rows[r] || []).map(c => String(c || '').trim()).filter(Boolean).join(' ');
    if (line.length >= 10 && /(danh sach|bang tong hop|trich ngang|doi |can bo|nhan vien)/i.test(norm(line))) {
      title = line;
      break;
    }
  }

  let curSection = defaultSection;
  let curSub = '';
  const items = [];
  const extraColSet = new Set();
  const layerSet = new Set();

  for (let r = hdr.dataStart; r < rows.length; r++) {
    const row = rows[r] || [];
    const nonEmpty = row.map((c, idx) => ({ idx, val: String(c || '').replace(/\s+/g, ' ').trim() })).filter(x => x.val);
    if (!nonEmpty.length) continue;

    const joinedAll = nonEmpty.map(x => x.val).join(' ');
    if (isFooterOrNoiseRow(joinedAll)) continue;

    // Kiểm tra dòng phân tầng / tiêu đề nhóm xen giữa bảng
    const mnvVal = hdr.colIdx.mnv >= 0 ? extractCleanMnv(row[hdr.colIdx.mnv]) : '';
    const nameVal = extractNameFromRow(row, hdr.colIdx);
    const hasPersonCore = !!(nameVal && /\p{L}/u.test(nameVal) && nameVal.split(' ').length >= 2 && !classifyBannerLevel(nameVal));

    if (!mnvVal && (!hasPersonCore || nonEmpty.length <= 2)) {
      const candidateText = nonEmpty.length === 1 ? nonEmpty[0].val : nonEmpty.map(x => x.val).join(' ');
      const banner = classifyBannerLevel(candidateText);
      if (banner) {
        if (banner.level === 1) { curSection = banner.label; curSub = ''; }
        else { curSub = banner.label; }
        continue;
      }
      // Dòng tiêu đề in hoa chỉ nằm ở 1 ô duy nhất (hoặc ô gộp) -> nhận là phân tầng
      if (nonEmpty.length === 1 && candidateText.length >= 4 && candidateText.length <= 90 && !/^\d+$/.test(candidateText) && !hasPersonCore) {
        curSection = candidateText;
        curSub = '';
        continue;
      }
    }

    if (!nameVal && !mnvVal) continue;
    // Bỏ qua dòng lặp lại tiêu đề giữa bảng (khi nối nhiều trang)
    if (norm(nameVal).includes('ho va ten') || norm(nameVal) === 'ho ten') continue;

    const get = k => hdr.colIdx[k] >= 0 ? String(row[hdr.colIdx[k]] || '').replace(/\s+/g, ' ').trim() : '';
    const chucVu = get('chucVu');
    const donVi = get('donVi') || 'Đội CHKN';
    const rawTo = get('toTruc');
    const rawTram = get('tram');
    const rawSecGroup = get('sectionGroup');
    const rawSecSub = get('sectionSub');

    const toTruc = extractTeamLabel(rawTo) || extractTeamLabel(chucVu) || extractTeamLabel(rawSecGroup) || extractTeamLabel(curSection) || extractTeamLabel(curSub) || extractTeamLabel(donVi) || '';
    const sectionSub = rawSecSub || curSub || extractStationLabel(rawTram) || extractStationLabel(curSection) || '';
    const sectionGroup = rawSecGroup || curSection || toTruc || (donVi && norm(donVi) !== 'doi chkn' ? donVi : '');

    const extraFields = {};
    const matrixTrainings = [];
    const trainingColRx = /(ly thuyet|thuc hanh|chua chay|kien thuc chung|ktchkdd|atvsld|an toan ve sinh|hang hoa nguy hiem|\bhnh\b|an toan hang khong|an toan san do|\bathk\b|an ninh hang khong|an kvhc|xe o to|xe chua chay|quan ly an toan|\bsms\b|resqtec|cuu ho tau bay|kiem tra pccc|dh pccc)/;
    for (const ec of hdr.extraCols) {
      const v = cleanDirtyDateStr(String(row[ec.idx] || '').replace(/\s+/g, ' ').trim());
      if (!v) continue;
      if (trainingColRx.test(norm(ec.label))) {
        const sub = matchSubjectCatalogEntry(ec.label, 0);
        const nv = norm(v);
        let namHoc = '', daoTaoLai = '', canCu = '';
        if (nv.includes('khong dao tao') || nv.includes('khong can') || nv.includes('mien')) {
          namHoc = 'Không đào tạo'; daoTaoLai = 'Không đào tạo'; canCu = 'Không đào tạo';
        } else if (nv.includes('chua ') || nv === 'x' || nv === '-') {
          namHoc = 'Chưa đào tạo'; daoTaoLai = 'Chưa đào tạo'; canCu = 'Chưa đào tạo';
        } else {
          const allYears = v.match(/\b(20\d{2})\b/g) || [];
          const dmy = v.match(/(\d{1,2}\/\d{1,2}\/20\d{2})/);
          if (allYears.length >= 2) {
            namHoc = allYears[0];
            daoTaoLai = dmy ? dmy[1] : allYears[1];
            canCu = v;
          } else if (dmy) {
            const yr = Number(dmy[1].slice(-4));
            const curYr = new Date().getFullYear();
            if (yr > curYr) { daoTaoLai = dmy[1]; namHoc = String(yr - (sub.cycle || 3)); }
            else { namHoc = dmy[1]; daoTaoLai = `${dmy[1].slice(0, 6)}${yr + (sub.cycle || 3)}`; }
            canCu = v;
          } else if (allYears.length === 1) {
            const yr = Number(allYears[0]);
            namHoc = String(yr);
            daoTaoLai = String(yr + (sub.cycle || 3));
            canCu = v.length > 6 ? v : '';
          } else {
            namHoc = v;
            daoTaoLai = v;
          }
        }
        matrixTrainings.push({ stt: sub.stt, chuyenDe: sub.name, namHoc, daoTaoLai, canCu });
      } else {
        extraFields[ec.label] = v;
        extraColSet.add(ec.label);
      }
    }

    if (sectionGroup) layerSet.add(sectionGroup);
    items.push({
      stt: get('stt'),
      mnv: mnvVal,
      hoTen: nameVal,
      ngaySinh: get('ngaySinh'),
      noiO: get('noiO'),
      queQuan: get('queQuan'),
      noiSinh: get('noiSinh'),
      chucVu,
      donVi,
      toTruc,
      sectionGroup,
      sectionSub,
      cccd: normalizeCccd(get('cccd')),
      ngayCap: get('ngayCap'),
      sdt: get('sdt'),
      email: get('email'),
      trinhDoChuyenMon: get('trinhDoChuyenMon'),
      giayPhepKTVHTB: cleanDirtyDateStr(get('giayPhepKTVHTB')),
      ngoaiNguTinHoc: get('ngoaiNguTinHoc'),
      roleTier: classifyHrRoleTier(chucVu, `${sectionGroup} ${sectionSub}`),
      extraFields,
      trainings: matrixTrainings.length ? matrixTrainings : undefined,
      sourceFile,
      _avatarRowIdx: r
    });
  }

  return { items, title, extraColNames: Array.from(extraColSet), detectedLayers: Array.from(layerSet) };
}

function expandWorksheetMergesToAoa(ws, xlsxLib) {
  const rows = xlsxLib.utils.sheet_to_json(ws, { header: 1, defval: '' });
  const merges = ws['!merges'] || [];
  for (const mg of merges) {
    const topVal = rows[mg.s.r]?.[mg.s.c];
    if (topVal === undefined || topVal === '') continue;
    // Chỉ lan truyền giá trị cho vùng tiêu đề (<= 20 dòng đầu) hoặc cột gộp dọc ngắn (tên Tổ / Đơn vị),
    // không nhân bản giá trị ngang của dòng tiêu đề nhóm (để nhận diện dòng phân tầng 1 ô duy nhất)
    const isHorizontalFullBanner = mg.s.r === mg.e.r && (mg.e.c - mg.s.c) >= 3 && mg.s.r > 2;
    if (isHorizontalFullBanner) continue;
    for (let r = mg.s.r; r <= mg.e.r; r++) {
      if (!rows[r]) rows[r] = [];
      for (let c = mg.s.c; c <= mg.e.c; c++) {
        if (r === mg.s.r && c === mg.s.c) continue;
        if (rows[r][c] === undefined || rows[r][c] === '') rows[r][c] = topVal;
      }
    }
  }
  return rows;
}

async function parseSmartExcelFile(file) {
  const xlsxLib = await ensureLib('XLSX');
  if (!xlsxLib) throw new Error('Chưa tải được thư viện XLSX.');
  const buf = await file.arrayBuffer();
  const wb = xlsxLib.read(buf, { type: 'array', raw: false });

  const allItems = [];
  const allExtraCols = new Set();
  const allLayers = new Set();
  const scannedSheets = [];
  let detectedTitle = '';
  const specialNangDinh = [];
  const specialDaoTao = [];

  const nonSpecialSheets = wb.SheetNames.filter(n => n !== 'NangDinh_KTVHTB' && n !== 'DaoTao_ChiTiet');
  const multiSheetMode = nonSpecialSheets.length > 1;

  for (const shName of wb.SheetNames) {
    const ws = wb.Sheets[shName];
    if (shName === 'NangDinh_KTVHTB') {
      specialNangDinh.push(...xlsxLib.utils.sheet_to_json(ws, { defval: '' }));
      scannedSheets.push(shName);
      continue;
    }
    if (shName === 'DaoTao_ChiTiet') {
      specialDaoTao.push(...xlsxLib.utils.sheet_to_json(ws, { defval: '' }));
      scannedSheets.push(shName);
      continue;
    }
    const rows = expandWorksheetMergesToAoa(ws, xlsxLib);
    const defaultSec = multiSheetMode && !/^sheet\d+$/i.test(shName.trim()) ? shName.trim() : '';
    const res = scanTabularRowsSmart(rows, { defaultSection: defaultSec, sourceFile: file.name });
    if (res.items.length) {
      scannedSheets.push(`${shName} (${res.items.length})`);
      if (res.title && !detectedTitle) detectedTitle = res.title;
      res.extraColNames.forEach(c => allExtraCols.add(c));
      res.detectedLayers.forEach(l => allLayers.add(l));
      allItems.push(...res.items);
    }
  }

  return {
    items: allItems,
    title: detectedTitle,
    extraColNames: Array.from(allExtraCols),
    detectedLayers: Array.from(allLayers),
    detailNote: `Excel (${scannedSheets.join(', ') || wb.SheetNames.join(', ')})`,
    specialNangDinh,
    specialDaoTao
  };
}

async function parseSmartDocxFile(file) {
  const zipLib = await ensureLib('JSZip');
  if (!zipLib) throw new Error('Chưa tải được thư viện JSZip để đọc file .docx.');

  const buf = await file.arrayBuffer();
  const zip = await zipLib.loadAsync(buf);
  const docEntry = zip.file('word/document.xml');
  if (!docEntry) throw new Error('File .docx không có nội dung word/document.xml.');
  const docXmlStr = await docEntry.async('string');
  const relsStr = zip.file('word/_rels/document.xml.rels') ? await zip.file('word/_rels/document.xml.rels').async('string') : '';

  const relMap = {};
  if (relsStr) {
    const relDoc = new DOMParser().parseFromString(relsStr, 'application/xml');
    Array.from(relDoc.getElementsByTagName('Relationship')).forEach(rel => {
      relMap[rel.getAttribute('Id')] = rel.getAttribute('Target');
    });
  }

  const xmlDoc = new DOMParser().parseFromString(docXmlStr, 'application/xml');
  const body = xmlDoc.getElementsByTagNameNS('*', 'body')[0];
  if (!body) throw new Error('Không đọc được phần thân tài liệu Word.');

  const getParaText = p => Array.from(p.getElementsByTagNameNS('*', 't')).map(t => t.textContent).join('').replace(/\s+/g, ' ').trim();
  const getCellText = tc => Array.from(tc.getElementsByTagNameNS('*', 'p')).map(p =>
    Array.from(p.getElementsByTagNameNS('*', 't')).map(t => t.textContent).join('')
  ).join('\n').trim();

  async function extractCellAvatar(tc) {
    const blips = Array.from(tc.getElementsByTagNameNS('*', 'blip'));
    if (!blips.length) return '';
    const rId = blips[0].getAttribute('r:embed') || blips[0].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
    const target = relMap[rId];
    if (!target) return '';
    const mediaPath = target.startsWith('word/') ? target : `word/${target.replace(/^\/+/, '')}`;
    const imgFile = zip.file(mediaPath);
    if (!imgFile) return '';
    const base64 = await imgFile.async('base64');
    const lowerP = mediaPath.toLowerCase();
    const mime = lowerP.endsWith('.png') ? 'image/png' : (lowerP.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
    return await compressAvatar(`data:${mime};base64,${base64}`);
  }

  function extractDocxTableGrid(tbl) {
    const trs = Array.from(tbl.childNodes).filter(n => n.nodeType === 1 && n.localName === 'tr');
    const grid = [];
    const tcRefs = [];
    let prev = [];
    for (const tr of trs) {
      const row = [], rowTcs = [];
      const tcs = Array.from(tr.childNodes).filter(n => n.nodeType === 1 && n.localName === 'tc');
      for (const tc of tcs) {
        const tcPr = Array.from(tc.childNodes).find(n => n.nodeType === 1 && n.localName === 'tcPr');
        const gsEl = tcPr ? Array.from(tcPr.childNodes).find(n => n.nodeType === 1 && n.localName === 'gridSpan') : null;
        const span = Math.max(1, Number(gsEl?.getAttribute('w:val') || gsEl?.getAttribute('val') || 1));
        const vmEl = tcPr ? Array.from(tcPr.childNodes).find(n => n.nodeType === 1 && n.localName === 'vMerge') : null;
        const vmVal = vmEl ? (vmEl.getAttribute('w:val') || vmEl.getAttribute('val') || 'continue') : null;
        const txt = getCellText(tc);
        const colIdx = row.length;
        const isVCont = vmEl && vmVal !== 'restart' && !txt;
        const finalVal = isVCont && prev[colIdx] ? prev[colIdx] : txt;
        row.push(finalVal);
        rowTcs.push(tc);
        for (let s = 1; s < span; s++) { row.push(''); rowTcs.push(null); }
      }
      prev = row;
      grid.push(row);
      tcRefs.push(rowTcs);
    }
    return { grid, tcRefs };
  }

  const allItems = [];
  const allExtraCols = new Set();
  const allLayers = new Set();
  let detectedTitle = '';
  let cardCount = 0, tableRosterCount = 0, paraCount = 0;

  // Duyệt tuần tự các phần tử con trực tiếp của <w:body> để bắt chính xác tiêu đề mục nằm trước mỗi bảng!
  const children = Array.from(body.childNodes).filter(n => n.nodeType === 1);
  let curDocSection = '';
  let curDocSub = '';
  const looseParas = [];

  for (let idx = 0; idx < children.length; idx++) {
    const node = children[idx];
    if (node.localName === 'p') {
      const txt = getParaText(node);
      if (!txt) continue;
      if (!detectedTitle && /(danh sach|bang tong hop|trich ngang|ho so dao tao|doi cuu hoa|doi chkn)/i.test(norm(txt))) {
        detectedTitle = txt;
      }
      const banner = classifyBannerLevel(txt);
      if (banner) {
        if (banner.level === 1) { curDocSection = banner.label; curDocSub = ''; }
        else { curDocSub = banner.label; }
      } else {
        looseParas.push({ txt, sec: curDocSection, sub: curDocSub });
      }
      continue;
    }

    if (node.localName !== 'tbl') continue;

    // Kiểm tra Mode 1: Thẻ Hồ sơ Đào tạo CHKN chuẩn (có "Mã nhân viên:" và "Họ và tên:")
    const trs = Array.from(node.getElementsByTagNameNS('*', 'tr'));
    if (!trs.length) continue;
    const firstRowCells = Array.from(trs[0].getElementsByTagNameNS('*', 'tc'));
    const fullInfoText = firstRowCells.map(getCellText).join('\n');

    if (norm(fullInfoText).includes('ma nhan vien:') && norm(fullInfoText).includes('ho va ten:')) {
      const collapsedInfo = fullInfoText.replace(/[ \t]+/g, ' ');
      const normalizedBlock = collapsedInfo
        .replace(/\s*•\s*/g, '\n')
        .replace(/(Họ và tên\s*:|Mã nhân viên\s*:|Ngày sinh\s*:|Nơi sinh\s*:|Chức danh công tác\s*:|Chức vụ\s*:|Trình độ chuyên môn\s*:|Giấy phép,\s*năng định KTVHTB\s*:|Trình độ ngoại ngữ\s*\/\s*Tin học\s*:|Số CCCD\s*:|Điện thoại\s*:|Đơn vị\s*:)/gi, '\n$1');

      const lines = normalizedBlock.split(/\n+/).map(l => l.replace(/^[•\-\*\s]+/, '').trim()).filter(Boolean);
      const getField = prefixNorm => {
        const line = lines.find(l => norm(l).startsWith(prefixNorm));
        if (!line) return '';
        const ci = line.indexOf(':');
        return ci >= 0 ? line.slice(ci + 1).replace(/\s+/g, ' ').trim() : '';
      };

      const hoTen = getField('ho va ten');
      const mnv = extractCleanMnv(getField('ma nhan vien'));
      if (!mnv && !hoTen) continue;

      const chucVu = getField('chuc danh cong tac') || getField('chuc vu');
      const donVi = getField('don vi') || 'Đội CHKN';
      const toTruc = extractTeamLabel(chucVu) || extractTeamLabel(curDocSection) || extractTeamLabel(curDocSub) || '';

      let avatarDataUrl = '';
      for (const tc of firstRowCells) {
        const av = await extractCellAvatar(tc);
        if (av) { avatarDataUrl = av; break; }
      }

      const rec = {
        mnv, hoTen,
        ngaySinh: getField('ngay sinh'),
        noiSinh: getField('noi sinh'),
        chucVu,
        donVi,
        sectionGroup: curDocSection,
        sectionSub: curDocSub,
        toTruc,
        cccd: normalizeCccd(getField('so cccd')),
        sdt: getField('dien thoai'),
        trinhDoChuyenMon: getField('trinh do chuyen mon'),
        giayPhepKTVHTB: cleanDirtyDateStr(getField('giay phep, nang dinh ktvhtb')),
        ngoaiNguTinHoc: getField('trinh do ngoai ngu / tin hoc'),
        avatar: avatarDataUrl || '',
        sourceFile: file.name
      };

      // Quét tiếp phía sau (bỏ qua cả đoạn trống lẫn tiêu đề như "I. KẾT QUẢ ĐÀO TẠO, HUẤN LUYỆN ĐỊNH KỲ...") để bắt đúng bảng đào tạo
      let nextTblIdx = -1;
      for (let scan = idx + 1; scan < Math.min(children.length, idx + 16); scan++) {
        const cand = children[scan];
        if (cand.localName === 'p') {
          const pTxt = norm(getParaText(cand));
          if (pTxt.includes('ho so theo doi dao tao') || pTxt.includes('cong hoa xa hoi chu nghia')) break;
          continue;
        }
        if (cand.localName === 'tbl') {
          const candText = norm(getCellText(cand));
          if (candText.includes('ma nhan vien:') && candText.includes('ho va ten:')) break;
          nextTblIdx = scan;
          break;
        }
      }

      if (nextTblIdx >= 0) {
        const tRows = Array.from(children[nextTblIdx].childNodes).filter(n => n.nodeType === 1 && n.localName === 'tr');
        const headerCells = tRows.length
          ? Array.from(tRows[0].childNodes).filter(n => n.nodeType === 1 && n.localName === 'tc').map(tc => norm(getCellText(tc)))
          : [];
        const findCol = (preds, fallback) => {
          const i = headerCells.findIndex(h => preds.some(p => h.includes(p)));
          return i >= 0 ? i : fallback;
        };
        const isTrainingHdr = headerCells.some(h => h.includes('chuyen de') || h.includes('mon hoc') || h.includes('nam hoc') || h.includes('dao tao lai'));
        const sttCol = findCol(['stt', 'tt'], 0);
        const subCol = findCol(['chuyen de', 'mon hoc', 'noi dung', 'khoa hoc'], 1);
        const namCol = findCol(['nam hoc', 'nam cap', 'thoi gian'], 2);
        const dtCol = findCol(['dao tao lai', 'het han', 'gia han', 'hieu luc'], 3);
        const ccCol = findCol(['quyet dinh', 'can cu', 'ma khoa', 'chung chi', 'ghi chu'], 4);

        const parsedTrainings = [];
        for (let rIdx = isTrainingHdr ? 1 : 0; rIdx < tRows.length; rIdx++) {
          const cells = Array.from(tRows[rIdx].childNodes)
            .filter(n => n.nodeType === 1 && n.localName === 'tc')
            .map(tc => getCellText(tc).replace(/\s+/g, ' ').trim());
          if (cells.length >= 4) {
            const sttNum = Number((cells[sttCol] || '').replace(/\D/g, ''));
            const subName = cells[subCol] || '';
            if (subName && (sttNum >= 1 || isTrainingHdr)) {
              const catEntry = matchSubjectCatalogEntry(subName, sttNum);
              parsedTrainings.push({
                stt: catEntry.stt,
                chuyenDe: catEntry.name,
                namHoc: cells[namCol] || '',
                daoTaoLai: cleanDirtyDateStr(cells[dtCol] || ''),
                canCu: cells[ccCol] || ''
              });
            }
          }
        }
        if (parsedTrainings.length > 0) {
          rec.trainings = parsedTrainings;
          idx = nextTblIdx;
        }
      }
      allItems.push(rec);
      if (curDocSection) allLayers.add(curDocSection);
      cardCount++;
      continue;
    }

    // Mode 2: Bảng danh sách nhân sự Word chuẩn / tự do
    const { grid, tcRefs } = extractDocxTableGrid(node);
    const res = scanTabularRowsSmart(grid, { defaultSection: curDocSection, sourceFile: file.name });
    if (res.items.length) {
      for (const item of res.items) {
        if (!item.sectionSub && curDocSub) item.sectionSub = curDocSub;
        // Trích xuất ảnh thẻ nếu dòng trong bảng có đính kèm ảnh
        const rowTcs = tcRefs[item._avatarRowIdx] || [];
        for (const tc of rowTcs) {
          if (!tc) continue;
          const av = await extractCellAvatar(tc);
          if (av) { item.avatar = av; break; }
        }
      }
      if (res.title && !detectedTitle) detectedTitle = res.title;
      res.extraColNames.forEach(c => allExtraCols.add(c));
      res.detectedLayers.forEach(l => allLayers.add(l));
      allItems.push(...res.items);
      tableRosterCount += res.items.length;
    }
  }

  // Mode 3: Fallback nếu file Word không có bảng mà viết dạng danh sách đánh số (1. Họ tên - Chức vụ - SĐT)
  if (!allItems.length && looseParas.length) {
    for (const lp of looseParas) {
      const m = /^(\d{1,3})[.)\-\s]+([^\-–—,;:(]{4,60})(.*)$/.exec(lp.txt);
      if (!m) continue;
      const hoTen = m[2].trim();
      if (!/\p{L}/u.test(hoTen) || hoTen.split(/\s+/).length < 2 || isFooterOrNoiseRow(hoTen)) continue;
      const rest = m[3] || '';
      const sdtM = rest.match(/(0\d{9,10})/);
      const cccdM = rest.match(/\b(\d{12})\b/);
      const chucVu = rest.replace(/(0\d{9,10})|\b\d{12}\b/g, '').replace(/^[\s\-–—,;:()]+|[\s\-–—,;:()]+$/g, '').trim();
      allItems.push({
        stt: m[1],
        mnv: '',
        hoTen,
        chucVu,
        donVi: 'Đội CHKN',
        sectionGroup: lp.sec,
        sectionSub: lp.sub,
        toTruc: extractTeamLabel(lp.sec) || extractTeamLabel(lp.sub) || '',
        sdt: sdtM ? sdtM[1] : '',
        cccd: cccdM ? cccdM[1] : '',
        sourceFile: file.name
      });
      if (lp.sec) allLayers.add(lp.sec);
      paraCount++;
    }
  }

  const modes = [];
  if (cardCount) modes.push(`${cardCount} hồ sơ đào tạo có ảnh`);
  if (tableRosterCount) modes.push(`${tableRosterCount} nhân sự từ bảng Word`);
  if (paraCount) modes.push(`${paraCount} nhân sự từ danh sách văn bản`);

  return {
    items: allItems,
    title: detectedTitle,
    extraColNames: Array.from(allExtraCols),
    detectedLayers: Array.from(allLayers),
    detailNote: `Word .docx (${modes.join(', ') || 'không nhận diện được bảng nhân sự'})`,
    specialNangDinh: [],
    specialDaoTao: []
  };
}

function renderSmartImportReport(summary) {
  const box = document.getElementById('smartImportReport');
  if (!box) return;
  const layerHtml = summary.layers.length
    ? `<div class="layer-pills"><span class="small muted" style="align-self:center;font-weight:600">Phân tầng:</span>${summary.layers.map(([lbl, cnt]) =>
        `<button type="button" class="f-pill" data-layer="${esc(lbl)}" onclick="resetHrTrainFilter();document.getElementById('inpSearchHrTable').value=this.dataset.layer;renderMainTable();">${esc(lbl)} (${cnt})</button>`
      ).join('')}</div>`
    : '';
  const subjectHtml = (summary.subjectStats && summary.subjectStats.length && summary.totalTrainingCells > 0)
    ? `<div class="layer-pills"><span class="small muted" style="align-self:center;font-weight:600">🎓 Môn đã nhận diện (bấm để lọc):</span>${summary.subjectStats.map(s =>
        `<button type="button" class="f-pill" onclick="filterHrBySubject(${s.stt})" title="${esc(s.name)} — Đã học: ${s.trained}, Hết hạn: ${s.expired}, Chưa học: ${s.untrained}">${s.stt}. ${esc(s.short)}: <b>${s.trained}</b>/${s.required}${s.expired ? ` · 🔴${s.expired}` : ''}</button>`
      ).join('')}</div>`
    : '';
  const extraHtml = summary.extraCols.length
    ? `<div class="small muted"><b>Cột mở rộng tự động giữ nguyên (${summary.extraCols.length}):</b> ${summary.extraCols.map(c => `<code>${esc(c)}</code>`).join(' ')}</div>`
    : '';
  const trainHighlight = summary.totalTrainingCells > 0
    ? ` · 🎓 <b>${summary.trainedProfiles} hồ sơ có lịch sử đào tạo (${summary.totalTrainingCells} lượt môn)</b>${summary.avatarCount ? ` · 🖼️ <b>${summary.avatarCount} ảnh thẻ 3×4</b>` : ''}`
    : '';

  box.innerHTML = `
    <div class="row center between">
      <div>
        <b>✅ Quét &amp; phân tích thông minh hoàn tất:</b> ${esc(summary.sources.join(' + '))}
        — <b>${summary.totalParsed} lượt quét</b> (cập nhật <b>${summary.updated}</b>, thêm mới <b>${summary.added}</b>, tổng <b>${records.length} hồ sơ</b>)${trainHighlight}.
      </div>
      <div class="row center">
        <button type="button" class="btn sm teal" onclick="syncRecordsToScheduleStaff()">🔄 Đồng bộ ngay sang Lịch trực (Tab 1)</button>
        <button type="button" class="btn sm ghost" onclick="this.closest('#smartImportReport').classList.remove('show')">✕</button>
      </div>
    </div>
    ${layerHtml}
    ${subjectHtml}
    ${extraHtml}
  `;
  box.classList.add('show');
}

async function smartImportFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  try {
    const mapByMnv = new Map(records.map(r => [r.mnv, { ...r, extraFields: { ...(r.extraFields || {}) } }]));
    const mnvByNormName = new Map();
    for (const r of mapByMnv.values()) {
      if (r.hoTen) mnvByNormName.set(norm(r.hoTen), r.mnv);
    }

    let totalParsed = 0, added = 0, updated = 0, skippedOutside = 0;
    const rosterLocked = (typeof isRosterLocked === 'function' && isRosterLocked() && mapByMnv.size > 0);
    let totalTrainingCells = 0, trainedProfiles = 0, avatarCount = 0;
    let orderCounter = 0;
    const sources = [];
    const allExtraCols = new Set();
    let autoSeq = 1;
    const nextAutoMnv = () => {
      while (mapByMnv.has(`AUTO${String(autoSeq).padStart(3, '0')}`)) autoSeq++;
      return `AUTO${String(autoSeq++).padStart(3, '0')}`;
    };

    for (const file of files) {
      const lower = file.name.toLowerCase();
      let res;
      if (lower.endsWith('.docx')) res = await parseSmartDocxFile(file);
      else if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) res = await parseSmartExcelFile(file);
      else throw new Error(`Định dạng "${file.name}" chưa hỗ trợ. Hãy chọn .xlsx, .xls, .csv hoặc .docx.`);

      sources.push(res.detailNote);
      if (res.title) lastSheetTitle = res.title;
      res.extraColNames.forEach(c => allExtraCols.add(c));

      for (const raw of res.items) {
        totalParsed++;
        orderCounter++;
        const cleanM = extractCleanMnv(raw.mnv);
        const normN = norm(raw.hoTen);
        let keyMnv = (cleanM && mapByMnv.has(cleanM)) ? cleanM : '';
        if (!keyMnv && normN && mnvByNormName.has(normN)) keyMnv = mnvByNormName.get(normN);
        if (!keyMnv && cleanM) keyMnv = cleanM;
        if (rosterLocked && (!keyMnv || !mapByMnv.has(keyMnv))) {
          skippedOutside++;
          continue;
        }
        if (!keyMnv) keyMnv = nextAutoMnv();

        const isExisting = mapByMnv.has(keyMnv);
        const prev = isExisting ? mapByMnv.get(keyMnv) : { mnv: keyMnv };
        const merged = { ...prev, mnv: keyMnv, updatedAt: new Date().toISOString() };

        const fillFields = [
          'stt', 'hoTen', 'ngaySinh', 'noiO', 'queQuan', 'noiSinh',
          'chucVu', 'donVi', 'cccd', 'ngayCap', 'sdt', 'email',
          'trinhDoChuyenMon', 'giayPhepKTVHTB', 'ngoaiNguTinHoc', 'avatar',
          'sectionGroup', 'sectionSub', 'toTruc', 'sourceFile'
        ];
        for (const f of fillFields) {
          const val = String(raw[f] || '').trim();
          if (val) merged[f] = val;
        }
        if (!merged.stt) merged.stt = String(orderCounter);
        merged.hierarchyOrder = orderCounter;
        merged.roleTier = classifyHrRoleTier(merged.chucVu, `${merged.sectionGroup || ''} ${merged.sectionSub || ''}`);
        merged.extraFields = { ...(prev.extraFields || {}), ...(raw.extraFields || {}) };

        // Hợp nhất danh sách môn đào tạo theo STT chuyên đề (không làm mất môn cũ khi nạp bổ sung)
        if (Array.isArray(raw.trainings) && raw.trainings.length) {
          const trMap = new Map((prev.trainings || []).map(t => [t.stt, { ...t }]));
          for (const t of raw.trainings) {
            const existingT = trMap.get(t.stt) || { stt: t.stt, chuyenDe: t.chuyenDe, namHoc: '', daoTaoLai: '', canCu: '' };
            trMap.set(t.stt, {
              stt: t.stt,
              chuyenDe: t.chuyenDe || existingT.chuyenDe,
              namHoc: t.namHoc || existingT.namHoc,
              daoTaoLai: t.daoTaoLai || existingT.daoTaoLai,
              canCu: t.canCu || existingT.canCu
            });
          }
          merged.trainings = Array.from(trMap.values()).sort((a, b) => a.stt - b.stt);
          trainedProfiles++;
          totalTrainingCells += raw.trainings.length;
        }
        if (raw.avatar) avatarCount++;

        mapByMnv.set(keyMnv, merged);
        if (merged.hoTen) mnvByNormName.set(norm(merged.hoTen), keyMnv);
        if (isExisting) updated++;
        else added++;
      }

      // Hợp nhất thêm các sheet đặc biệt nếu file Excel có sẵn NangDinh_KTVHTB / DaoTao_ChiTiet
      for (const er of res.specialNangDinh || []) {
        const m = extractCleanMnv(er.MNV);
        if (mapByMnv.has(m)) {
          const rec = mapByMnv.get(m);
          rec.noiSinh = er['Nơi sinh'] || rec.noiSinh || '';
          rec.trinhDoChuyenMon = er['Trình độ chuyên môn'] || rec.trinhDoChuyenMon || '';
          rec.giayPhepKTVHTB = er['Giấy phép KTVHTB'] || rec.giayPhepKTVHTB || '';
          rec.ngoaiNguTinHoc = er['Ngoại ngữ / Tin học'] || rec.ngoaiNguTinHoc || '';
        }
      }
      const specialTrainedSet = new Set();
      for (const tr of res.specialDaoTao || []) {
        const m = extractCleanMnv(tr.MNV);
        const sttMon = Number(tr.STT_Mon);
        const tenMon = String(tr['Chuyên đề / Môn học'] || '').trim();
        const catEntry = matchSubjectCatalogEntry(tenMon, sttMon);
        if (mapByMnv.has(m) && catEntry) {
          const rec = ensureRecordShape(mapByMnv.get(m));
          const idx = rec.trainings.findIndex(x => x.stt === catEntry.stt);
          if (idx >= 0) {
            rec.trainings[idx].namHoc = String(tr['Năm học'] || '').trim();
            rec.trainings[idx].daoTaoLai = String(tr['Đào tạo lại'] || '').trim();
            rec.trainings[idx].canCu = String(tr['Số Quyết định & Mã khóa học'] || '').trim();
            totalTrainingCells++;
            specialTrainedSet.add(m);
          }
          mapByMnv.set(m, rec);
        }
      }
      trainedProfiles += specialTrainedSet.size;
    }

    if (!totalParsed) {
      return alert('Không tìm thấy dòng nhân sự hợp lệ nào trong file đã chọn. Hãy kiểm tra lại bảng dữ liệu (cần có ít nhất cột Họ và tên hoặc Mã nhân viên).');
    }

    hrViewMode = 'grouped';
    hrGroupBy = 'auto';
    hrCollapsedGroups.clear();
    const selG = document.getElementById('selHrGroupBy');
    if (selG) selG.value = 'auto';

    await saveAllToDB(Array.from(mapByMnv.values()));
    setHrTableView('grouped');
    if (lastScannedPages.length) analyzeScannedPages(lastScannedPages);

    // Thống kê các tầng đã tự phân loại & tỷ lệ học theo từng chuyên đề
    const layerCounts = new Map();
    records.forEach(r => {
      const g = resolveRecordGroup(r, 'auto');
      layerCounts.set(g, (layerCounts.get(g) || 0) + 1);
    });
    const subjectStats = subjectCatalog.map(s => {
      let trained = 0, expired = 0, untrained = 0, required = 0;
      records.forEach(r => {
        const t = (r.trainings || []).find(x => x.stt === s.stt);
        const ev = evaluateTrainingItem(t);
        if (ev.status !== 'na') required++;
        if (ev.trained) trained++;
        if (ev.status === 'expired') expired++;
        if (ev.status === 'untrained') untrained++;
      });
      return { stt: s.stt, name: s.name, short: shortSubjectLabel(s.name, s.stt), trained, expired, untrained, required };
    });

    renderSmartImportReport({
      sources,
      totalParsed,
      added,
      updated,
      trainedProfiles,
      totalTrainingCells,
      avatarCount,
      subjectStats,
      layers: Array.from(layerCounts.entries()),
      extraCols: Array.from(allExtraCols)
    });

    markSynced(`Đã quét ${records.length} hồ sơ · ${totalTrainingCells} lượt môn đào tạo`);
    if (typeof syncRosterLockButtonUi === 'function') syncRosterLockButtonUi();
    if (typeof showToast === 'function') {
      const trToast = totalTrainingCells ? ` & đọc ${totalTrainingCells} lượt môn đào tạo` : '';
      if (skippedOutside > 0) {
        showToast(`🔒 Đã khóa DS Đội CHKN: Cập nhật ${updated} nhân sự Đội${trToast} · Tự động bỏ qua ${skippedOutside} người ngoài Đội!`);
      } else {
        showToast(`Đã nạp ${totalParsed} nhân sự${trToast} (${layerCounts.size} tầng)!`);
      }
    }
  } catch (err) {
    alert('Lỗi khi quét file nạp danh sách: ' + (err.message || err));
  }
}

['smartRosterInput', 'docxInput', 'xlsxInput'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('change', async function(e) {
      if (e.target.files && e.target.files.length) {
        await smartImportFiles(e.target.files);
      }
      e.target.value = '';
    });
  }
});

function enrichRecordWithStaffMeta(r) {
  const cleanCode = extractCleanMnv(r.mnv);
  const st = (typeof state !== 'undefined' && Array.isArray(state.staff))
    ? state.staff.find(p => (cleanCode && extractCleanMnv(p.code) === cleanCode) || (r.hoTen && normVN(p.name) === normVN(r.hoTen)))
    : null;
  const toTruc = r.toTruc || (st ? (st.team === 5 ? 'Hành chính' : (st.team >= 1 && st.team <= 4 ? `Tổ ${st.team}` : '')) : '');
  const station = r.sectionSub || (st ? (st.station || '') : '');
  const atv = st ? (st.atv ? 'Có' : '') : '';
  return { toTruc, station, atv, teamNum: st ? (Number(st.team) || 0) : parseTeamNumFromHrRecord(r) };
}

function getSelectedHrRecordsList() {
  if (typeof hrSelectedMnvs === 'undefined' || !hrSelectedMnvs.size) return [];
  return records.filter(r => hrSelectedMnvs.has(r.mnv));
}

function formatMatrixCellForTraining(t) {
  const ev = evaluateTrainingItem(t);
  if (ev.status === 'na') return 'Miễn / K.YC';
  if (ev.status === 'untrained') return 'Chưa ĐT';
  const y = String(t.namHoc || '').trim();
  const re = String(t.daoTaoLai || '').trim();
  if (ev.status === 'expired') return `QUÁ HẠN (${re || y})`;
  if (ev.status === 'soon') return `Sắp hạn (${re || y})`;
  return re ? `${y} → ${re}` : (y || 'Đạt');
}

async function exportFullXlsx(isBackup = false, customList = null, scopeLabel = '') {
  const targetList = Array.isArray(customList) && customList.length ? customList : records;
  if (!targetList.length) {
    if (typeof state !== 'undefined' && state.staff && state.staff.length) {
      if (confirm('Bảng Hồ sơ (Tab 5) hiện chưa có dữ liệu. Tự đồng bộ danh sách nhân sự từ Tab 1 sang rồi xuất Excel ngay?')) {
        await syncScheduleStaffToRecords();
        if (records.length) return exportFullXlsx(isBackup, null, scopeLabel);
      }
      return;
    }
    return alert('Chưa có dữ liệu nhân sự để xuất.');
  }

  const today = new Date();
  const dd = String(today.getDate()).padStart(2, '0');
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const yyyy = today.getFullYear();
  const unitName = (typeof state !== 'undefined' && state.config && state.config.unitName)
    ? state.config.unitName
    : 'Đội Cứu hỏa Khẩn nguy';

  const dynamicExtraKeys = [];
  targetList.forEach(r => {
    Object.keys(r.extraFields || {}).forEach(k => {
      if (k && !dynamicExtraKeys.includes(k)) dynamicExtraKeys.push(k);
    });
  });

  const scopeSuffix = scopeLabel ? ` — ${scopeLabel.toUpperCase()}` : '';

  // ---- SHEET 1: NhanSu (Tổng hợp hồ sơ + chỉ số đào tạo, chuẩn Times New Roman, căn trang A4 ngang) ----
  const s1Headers = [
    ...BASE_COLUMNS.map(c => c.header),
    'Tầng / Khối', 'Trạm trực', 'Tổ trực', 'ATVSV',
    'Môn Đạt', 'Sắp hết hạn', 'Quá hạn', 'Chưa ĐT',
    ...dynamicExtraKeys
  ];
  const s1ColCount = s1Headers.length;
  const s1Rows = [
    { r: 1, ht: 28, cells: [{ c: 1, s: 1, v: `${lastSheetTitle}${scopeSuffix} (${targetList.length} CBCNV)` }] },
    { r: 2, ht: 18, cells: [{ c: 1, s: 9, v: `Đơn vị: Trung tâm Điều hành Sân bay Đà Nẵng — ${unitName} · Ngày xuất: ${dd}/${mm}/${yyyy} · Chuẩn A4 Times New Roman` }] },
    { r: 3, ht: 28, cells: s1Headers.map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];
  targetList.forEach((rawRec, idx) => {
    const r = ensureRecordShape(rawRec);
    const meta = enrichRecordWithStaffMeta(r);
    const st = summarizeTrainingStats(r);
    const zC = idx % 2 === 1 ? 16 : 5;
    const zL = idx % 2 === 1 ? 15 : 6;
    const zB = idx % 2 === 1 ? 18 : 17;
    const rowCells = [
      { c: 1, s: zC, v: idx + 1 },
      { c: 2, s: zC, v: String(extractCleanMnv(r.mnv) || '') },
      { c: 3, s: zB, v: r.hoTen || '' },
      { c: 4, s: zC, v: r.ngaySinh || '' },
      { c: 5, s: zL, v: r.noiO || '' },
      { c: 6, s: zL, v: r.queQuan || '' },
      { c: 7, s: zL, v: r.chucVu || '' },
      { c: 8, s: zL, v: r.donVi || '' },
      { c: 9, s: zC, v: String(normalizeCccd(r.cccd) || '') },
      { c: 10, s: zC, v: r.ngayCap || '' },
      { c: 11, s: zC, v: String(r.sdt || '') },
      { c: 12, s: zL, v: r.email || '' },
      { c: 13, s: zL, v: r.sectionGroup || meta.toTruc || '' },
      { c: 14, s: zC, v: meta.station || '' },
      { c: 15, s: zC, v: meta.toTruc || '' },
      { c: 16, s: zC, v: meta.atv || '' },
      { c: 17, s: st.valid > 0 ? 12 : zC, v: st.valid },
      { c: 18, s: st.soon > 0 ? 13 : zC, v: st.soon },
      { c: 19, s: st.expired > 0 ? 14 : zC, v: st.expired },
      { c: 20, s: st.untrained > 0 ? 19 : zC, v: st.untrained },
      ...dynamicExtraKeys.map((k, kIdx) => ({ c: 21 + kIdx, s: zL, v: (r.extraFields && r.extraFields[k]) ? String(r.extraFields[k]) : '' }))
    ];
    s1Rows.push({ r: 4 + idx, ht: 22, cells: rowCells });
  });
  const s1Cols = [
    5.5, 11, 24, 12, 26, 20, 24, 18, 16, 12, 14, 22,
    14, 10, 11, 8, 9, 11, 9, 9,
    ...dynamicExtraKeys.map(() => 18)
  ];

  // ---- SHEET 2: MaTran_DaoTao (Ma trận ngang 12+ chuyên đề, tô màu trạng thái Xanh / Vàng / Đỏ) ----
  const matrixHeaders = [
    'STT', 'MNV', 'Họ và tên', 'Tổ trực', 'Chức vụ', 'Còn hạn', 'Sắp hạn', 'Quá hạn',
    ...subjectCatalog.map(s => `${s.stt}. ${shortSubjectLabel(s.name, s.stt)}`)
  ];
  const s2Rows = [
    { r: 1, ht: 28, cells: [{ c: 1, s: 1, v: `MA TRẬN THEO DÕI ĐÀO TẠO ĐỊNH KỲ${scopeSuffix} (${targetList.length} CBCNV)` }] },
    { r: 2, ht: 18, cells: [{ c: 1, s: 9, v: `Ngày xuất: ${dd}/${mm}/${yyyy} · Chú thích màu: Xanh = Còn hạn · Vàng = Sắp hết hạn · Đỏ = Quá hạn · Xám = Chưa ĐT / Miễn` }] },
    { r: 3, ht: 30, cells: matrixHeaders.map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];
  targetList.forEach((rawRec, idx) => {
    const r = ensureRecordShape(rawRec);
    const meta = enrichRecordWithStaffMeta(r);
    const st = summarizeTrainingStats(r);
    const zC = idx % 2 === 1 ? 16 : 5;
    const zL = idx % 2 === 1 ? 15 : 6;
    const zB = idx % 2 === 1 ? 18 : 17;
    const trMap = new Map((r.trainings || []).map(t => [Number(t.stt), t]));
    const cells = [
      { c: 1, s: zC, v: idx + 1 },
      { c: 2, s: zC, v: String(extractCleanMnv(r.mnv) || '') },
      { c: 3, s: zB, v: r.hoTen || '' },
      { c: 4, s: zC, v: meta.toTruc || '' },
      { c: 5, s: zL, v: r.chucVu || '' },
      { c: 6, s: st.valid > 0 ? 12 : zC, v: st.valid },
      { c: 7, s: st.soon > 0 ? 13 : zC, v: st.soon },
      { c: 8, s: st.expired > 0 ? 14 : zC, v: st.expired }
    ];
    subjectCatalog.forEach((s, sIdx) => {
      const t = trMap.get(Number(s.stt)) || { stt: s.stt, chuyenDe: s.name, namHoc: '', daoTaoLai: '', canCu: '' };
      const ev = evaluateTrainingItem(t);
      const cellStyle = ev.status === 'expired' ? 14 : ev.status === 'soon' ? 13 : ev.status === 'valid' ? 12 : 19;
      cells.push({ c: 9 + sIdx, s: cellStyle, v: formatMatrixCellForTraining(t) });
    });
    s2Rows.push({ r: 4 + idx, ht: 22, cells });
  });
  const s2Cols = [5.5, 11, 24, 11, 22, 9, 9, 9, ...subjectCatalog.map(() => 18)];

  // ---- SHEET 3: NangDinh_KTVHTB ----
  const s3Headers = ['STT', 'MNV', 'Họ và tên', 'Tổ trực', 'Nơi sinh', 'Trình độ chuyên môn', 'Giấy phép / Năng định KTVHTB', 'Ngoại ngữ / Tin học'];
  const s3Rows = [
    { r: 1, ht: 28, cells: [{ c: 1, s: 1, v: `DANH SÁCH NĂNG ĐỊNH, GIẤY PHÉP KTVHTB & TRÌNH ĐỘ CHUYÊN MÔN${scopeSuffix}` }] },
    { r: 2, ht: 18, cells: [{ c: 1, s: 9, v: `Đơn vị: ${unitName} · Ngày xuất: ${dd}/${mm}/${yyyy} · Tổng số: ${targetList.length} CBCNV` }] },
    { r: 3, ht: 26, cells: s3Headers.map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];
  targetList.forEach((rawRec, idx) => {
    const r = ensureRecordShape(rawRec);
    const meta = enrichRecordWithStaffMeta(r);
    const zC = idx % 2 === 1 ? 16 : 5;
    const zL = idx % 2 === 1 ? 15 : 6;
    const zB = idx % 2 === 1 ? 18 : 17;
    s3Rows.push({
      r: 4 + idx, ht: 22,
      cells: [
        { c: 1, s: zC, v: idx + 1 },
        { c: 2, s: zC, v: String(extractCleanMnv(r.mnv) || '') },
        { c: 3, s: zB, v: r.hoTen || '' },
        { c: 4, s: zC, v: meta.toTruc || '' },
        { c: 5, s: zL, v: r.noiSinh || r.queQuan || '' },
        { c: 6, s: zL, v: r.trinhDoChuyenMon || '' },
        { c: 7, s: zL, v: r.giayPhepKTVHTB || '' },
        { c: 8, s: zL, v: r.ngoaiNguTinHoc || '' }
      ]
    });
  });

  // ---- SHEET 4: DaoTao_ChiTiet ----
  const s4Headers = ['MNV', 'Họ và tên', 'Tổ trực', 'STT Môn', 'Chuyên đề / Môn học', 'Năm học', 'Đào tạo lại', 'Trạng thái', 'Số Quyết định & Mã khóa học'];
  const s4Rows = [
    { r: 1, ht: 28, cells: [{ c: 1, s: 1, v: `CHI TIẾT QUYẾT ĐỊNH & LỊCH SỬ ĐÀO TẠO${scopeSuffix}` }] },
    { r: 2, ht: 18, cells: [{ c: 1, s: 9, v: `Đơn vị: ${unitName} · Ngày xuất: ${dd}/${mm}/${yyyy} · Tổng số hồ sơ: ${targetList.length} CBCNV` }] },
    { r: 3, ht: 26, cells: s4Headers.map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];
  let s4RowNum = 4;
  targetList.forEach(rawRec => {
    const r = ensureRecordShape(rawRec);
    const meta = enrichRecordWithStaffMeta(r);
    (r.trainings || []).forEach(t => {
      const ev = evaluateTrainingItem(t);
      const stStyle = ev.status === 'expired' ? 14 : ev.status === 'soon' ? 13 : ev.status === 'valid' ? 12 : 19;
      const stLabel = ev.status === 'expired' ? 'QUÁ HẠN' : ev.status === 'soon' ? 'Sắp hết hạn' : ev.status === 'valid' ? 'Còn hạn' : ev.status === 'na' ? 'Miễn / K.YC' : 'Chưa ĐT';
      const zC = s4RowNum % 2 === 1 ? 16 : 5;
      const zL = s4RowNum % 2 === 1 ? 15 : 6;
      const zB = s4RowNum % 2 === 1 ? 18 : 17;
      s4Rows.push({
        r: s4RowNum, ht: 21,
        cells: [
          { c: 1, s: zC, v: String(extractCleanMnv(r.mnv) || '') },
          { c: 2, s: zB, v: r.hoTen || '' },
          { c: 3, s: zC, v: meta.toTruc || '' },
          { c: 4, s: zC, v: t.stt },
          { c: 5, s: zL, v: t.chuyenDe || '' },
          { c: 6, s: zC, v: t.namHoc || '' },
          { c: 7, s: zC, v: t.daoTaoLai || '' },
          { c: 8, s: stStyle, v: stLabel },
          { c: 9, s: zL, v: t.canCu || '' }
        ]
      });
      s4RowNum++;
    });
  });

  const sheetDefs = [
    {
      name: 'NhanSu',
      cols: s1Cols,
      rows: s1Rows,
      merges: [`A1:${colName(s1ColCount)}1`, `A2:${colName(s1ColCount)}2`],
      landscape: true,
      freezeRow: 3,
      freezeCol: 3,
      repeatRows: 3
    },
    {
      name: 'MaTran_DaoTao',
      cols: s2Cols,
      rows: s2Rows,
      merges: [`A1:${colName(matrixHeaders.length)}1`, `A2:${colName(matrixHeaders.length)}2`],
      landscape: true,
      freezeRow: 3,
      freezeCol: 3,
      repeatRows: 3
    },
    {
      name: 'NangDinh_KTVHTB',
      cols: [5.5, 11, 24, 11, 20, 26, 36, 26],
      rows: s3Rows,
      merges: ['A1:H1', 'A2:H2'],
      landscape: true,
      freezeRow: 3,
      repeatRows: 3
    },
    {
      name: 'DaoTao_ChiTiet',
      cols: [11, 24, 11, 9, 36, 12, 14, 13, 44],
      rows: s4Rows,
      merges: ['A1:I1', 'A2:I2'],
      landscape: true,
      freezeRow: 3,
      repeatRows: 3
    }
  ];

  const dateTag = new Date().toISOString().slice(0, 10);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const cleanTag = scopeLabel ? '_' + norm(scopeLabel).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') : '';
  let fname = '';
  if (isBackup) fname = `Backup_CHKN_${stamp}.xlsx`;
  else if (targetList.length === 1) fname = `HoSo_QuanTri_${extractCleanMnv(targetList[0].mnv)}_${norm(targetList[0].hoTen).replace(/\s+/g, '_')}.xlsx`;
  else fname = `HoSo_QuanTri_CHKN${cleanTag}_${targetList.length}_CBCNV_${dateTag}.xlsx`;

  const blob = await createMultiSheetWorkbookBlob(sheetDefs);
  downloadBlob(blob, fname, 'hrExport');
  if (!isBackup) markSynced(`Đã xuất Excel 4 Sheet Times New Roman (${targetList.length} người · ${new Date().toLocaleTimeString('vi-VN')})`);
}

function escXml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function base64ToUint8(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

const DOCX_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>
        <w:sz w:val="20"/>
        <w:szCs w:val="20"/>
        <w:color w:val="0F172A"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr>
      <w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>
      <w:sz w:val="20"/>
      <w:szCs w:val="20"/>
      <w:color w:val="0F172A"/>
    </w:rPr>
  </w:style>
</w:styles>`;

function docxRun(text, opts = {}) {
  const sz = opts.sz || 19; // half-points: 19 = 9.5pt, 20 = 10pt, 28 = 14pt
  const rPrParts = [
    '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>',
    opts.b ? '<w:b/><w:bCs/>' : '',
    opts.i ? '<w:i/><w:iCs/>' : '',
    opts.color ? `<w:color w:val="${opts.color}"/>` : '',
    `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`
  ].join('');
  return `<w:r><w:rPr>${rPrParts}</w:rPr><w:t xml:space="preserve">${escXml(text)}</w:t></w:r>`;
}

function docxCellMar(top = 60, bottom = 60, left = 95, right = 95) {
  return `<w:tcMar><w:top w:w="${top}" w:type="dxa"/><w:bottom w:w="${bottom}" w:type="dxa"/><w:left w:w="${left}" w:type="dxa"/><w:right w:w="${right}" w:type="dxa"/></w:tcMar>`;
}

async function exportTrainingDocx(targetList, scopeLabel = '') {
  if (!targetList || !targetList.length) return alert('Không có hồ sơ để xuất.');
  if (typeof putZipXml !== 'function' || typeof putZipStored !== 'function' || typeof writeZip !== 'function') {
    return alert('Thiếu bộ đóng gói ZIP nội bộ để tạo file Word.');
  }

  const pureEntries = new Map();
  const today = new Date();
  const dd = String(today.getDate()).padStart(2, '0');
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const yyyy = today.getFullYear();

  const relEntries = [
    '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
  ];
  let mediaCounter = 1;
  let bodyXml = '';
  const W_TOTAL = 10540; // A4 (11906) - 2*680 margins = 10546 dxa

  for (let idx = 0; idx < targetList.length; idx++) {
    const r = ensureRecordShape(targetList[idx]);
    const meta = enrichRecordWithStaffMeta(r);
    const st = summarizeTrainingStats(r);
    let imgRelId = '';
    if (r.avatar && r.avatar.startsWith('data:image/')) {
      const mimeMatch = r.avatar.match(/^data:image\/(png|jpe?g|webp);base64,/i);
      const ext = mimeMatch && mimeMatch[1].toLowerCase() === 'png' ? 'png' : 'jpg';
      const base64Data = r.avatar.split(',')[1];
      if (base64Data) {
        const mediaName = `image${mediaCounter}.${ext}`;
        imgRelId = `rIdImg${mediaCounter}`;
        putZipStored(pureEntries, `word/media/${mediaName}`, base64ToUint8(base64Data));
        relEntries.push(`<Relationship Id="${imgRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${mediaName}"/>`);
        mediaCounter++;
      }
    }

    const avatarCellXml = imgRelId
      ? `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="914400" cy="1219200"/><wp:docPr id="${idx + 1}" name="Avatar_${idx + 1}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="Avatar"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${imgRelId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="1219200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
      : `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="260" w:after="60"/></w:pPr>${docxRun('ẢNH THẺ', { b: true, sz: 19, color: '0F4C5C' })}</w:p><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="260"/></w:pPr>${docxRun('3 × 4 cm', { i: true, sz: 18, color: '64748B' })}</w:p>`;

    const subHeaderParts = [
      r.chucVu || 'Nhân viên CHKN',
      meta.toTruc || '',
      meta.station ? (/^trạm\b/i.test(meta.station) ? meta.station : `Trạm ${meta.station}`) : '',
      meta.atv ? 'An toàn vệ sinh viên (ATVSV)' : ''
    ].filter(Boolean);
    const contactParts = [
      `MNV: ${extractCleanMnv(r.mnv) || '—'}`,
      r.sdt ? `SĐT: ${r.sdt}` : '',
      r.email ? `Email: ${r.email}` : ''
    ].filter(Boolean);

    const infoLeft = [
      ['Ngày sinh:', r.ngaySinh || '—'],
      ['Nơi sinh / Quê quán:', r.noiSinh || r.queQuan || '—'],
      ['Số CCCD:', `${normalizeCccd(r.cccd) || '—'}${r.ngayCap ? ` (Cấp: ${r.ngayCap})` : ''}`],
      ['Nơi ở hiện nay:', r.noiO || '—']
    ];
    const infoRight = [
      ['Đơn vị công tác:', r.donVi || 'Đội Cứu hỏa Khẩn nguy'],
      ['Trình độ chuyên môn:', r.trinhDoChuyenMon || '—'],
      ['Ngoại ngữ / Tin học:', r.ngoaiNguTinHoc || '—'],
      ['Giấy phép KTVHTB:', r.giayPhepKTVHTB || 'Không yêu cầu theo chức danh']
    ];

    const renderInfoList = pairs => pairs.map(([k, v]) =>
      `<w:p><w:pPr><w:spacing w:before="15" w:after="30" w:line="225" w:lineRule="auto"/></w:pPr>${docxRun(k + ' ', { b: true, sz: 18, color: '0F4C5C' })}${docxRun(v, { sz: 18, color: '0F172A' })}</w:p>`
    ).join('');

    const trainings = r.trainings || [];
    const compactFont = trainings.length > 13 ? 16 : 17;
    const compactPad = trainings.length > 13 ? 36 : 48;

    const trainingRowsXml = trainings.map((t, tIdx) => {
      const ev = evaluateTrainingItem(t);
      const zebraFill = tIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
      const reFill = ev.status === 'expired' ? 'FCE8E6' : ev.status === 'soon' ? 'FEF7E0' : ev.status === 'valid' ? 'E6F4EA' : zebraFill;
      const reColor = ev.status === 'expired' ? 'B3261E' : ev.status === 'soon' ? 'B06000' : ev.status === 'valid' ? '137333' : '64748B';
      const reText = t.daoTaoLai || (ev.status === 'na' ? 'Miễn / K.YC' : ev.status === 'untrained' ? 'Chưa ĐT' : '');
      return `
      <w:tr><w:trPr><w:cantSplit/></w:trPr>
        <w:tc><w:tcPr><w:tcW w:w="560" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${zebraFill}"/><w:vAlign w:val="center"/>${docxCellMar(compactPad, compactPad, 60, 60)}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun(String(t.stt), { sz: compactFont, color: '334155' })}</w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="3320" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${zebraFill}"/><w:vAlign w:val="center"/>${docxCellMar(compactPad, compactPad, 85, 85)}</w:tcPr><w:p>${docxRun(t.chuyenDe || '', { b: true, sz: compactFont, color: '0F172A' })}</w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="1060" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${zebraFill}"/><w:vAlign w:val="center"/>${docxCellMar(compactPad, compactPad, 60, 60)}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun(t.namHoc || '—', { sz: compactFont, color: '0F172A' })}</w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="1480" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${reFill}"/><w:vAlign w:val="center"/>${docxCellMar(compactPad, compactPad, 65, 65)}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun(reText, { b: ev.status === 'expired' || ev.status === 'soon' || ev.status === 'valid', sz: compactFont, color: reColor })}</w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="4120" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${zebraFill}"/><w:vAlign w:val="center"/>${docxCellMar(compactPad, compactPad, 85, 85)}</w:tcPr><w:p>${docxRun(t.canCu || '', { sz: compactFont, color: '1E293B' })}</w:p></w:tc>
      </w:tr>`;
    }).join('');

    const kpiCells = [
      { lbl: 'CÒN HẠN', val: String(st.valid), bg: 'E6F4EA', fg: '137333' },
      { lbl: 'SẮP HẾT HẠN', val: String(st.soon), bg: 'FEF7E0', fg: 'B06000' },
      { lbl: 'QUÁ HẠN', val: String(st.expired), bg: 'FCE8E6', fg: 'B3261E' },
      { lbl: 'CHƯA ĐÀO TẠO', val: String(st.untrained), bg: 'F1F5F9', fg: '475569' }
    ].map(k => `
      <w:tc><w:tcPr><w:tcW w:w="2635" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${k.bg}"/><w:vAlign w:val="center"/>${docxCellMar(55, 55, 80, 80)}</w:tcPr>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun(k.lbl + ': ', { b: true, sz: 16, color: k.fg })}${docxRun(k.val + ' môn', { b: true, sz: 19, color: k.fg })}</w:p>
      </w:tc>`).join('');

    bodyXml += `
      <w:tbl><w:tblPr><w:tblW w:w="${W_TOTAL}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tr>
        <w:tc><w:tcPr><w:tcW w:w="5100" w:type="dxa"/>${docxCellMar(10, 40, 20, 20)}</w:tcPr>
          <w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('TRUNG TÂM ĐIỀU HÀNH SÂN BAY ĐÀ NẴNG', { sz: 18, color: '334155' })}</w:p>
          <w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('ĐỘI CỨU HỎA KHẨN NGUY', { b: true, sz: 19, color: '0F4C5C' })}</w:p>
        </w:tc>
        <w:tc><w:tcPr><w:tcW w:w="5440" w:type="dxa"/>${docxCellMar(10, 40, 20, 20)}</w:tcPr>
          <w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { b: true, sz: 18, color: '0F172A' })}</w:p>
          <w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('Độc lập - Tự do - Hạnh phúc', { b: true, i: true, sz: 18, color: '334155' })}</w:p>
        </w:tc>
      </w:tr></w:tbl>

      <w:tbl><w:tblPr><w:tblW w:w="${W_TOTAL}" w:type="dxa"/><w:tblLayout w:type="fixed"/>
        <w:tblBorders><w:top w:val="none"/><w:left w:val="none"/><w:right w:val="none"/><w:bottom w:val="single" w:sz="24" w:color="D97706"/></w:tblBorders>
      </w:tblPr><w:tr><w:tc><w:tcPr><w:tcW w:w="${W_TOTAL}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="0F4C5C"/>${docxCellMar(105, 105, 180, 180)}</w:tcPr>
        <w:p><w:pPr><w:spacing w:after="25"/></w:pPr>${docxRun('HỒ SƠ LÝ LỊCH & NĂNG ĐỊNH CHUYÊN MÔN (CV NHÂN SỰ)', { b: true, sz: 17, color: 'FDE68A' })}</w:p>
        <w:p><w:pPr><w:spacing w:after="35"/></w:pPr>${docxRun((r.hoTen || '').toUpperCase(), { b: true, sz: 30, color: 'FFFFFF' })}</w:p>
        <w:p><w:pPr><w:spacing w:after="20"/></w:pPr>${docxRun(subHeaderParts.join('  ·  '), { b: true, sz: 19, color: 'E2E8F0' })}</w:p>
        <w:p>${docxRun(contactParts.join('   |   '), { sz: 17, color: 'CBD5E1' })}</w:p>
      </w:tc></w:tr></w:tbl>

      <w:p><w:pPr><w:spacing w:before="50" w:after="0"/></w:pPr></w:p>

      <w:tbl><w:tblPr><w:tblW w:w="${W_TOTAL}" w:type="dxa"/><w:tblLayout w:type="fixed"/>
        <w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="E2E8F0"/></w:tblBorders>
      </w:tblPr><w:tr><w:trPr><w:cantSplit/></w:trPr>
        <w:tc><w:tcPr><w:tcW w:w="2020" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/><w:vAlign w:val="center"/>${docxCellMar(70, 70, 70, 70)}</w:tcPr>${avatarCellXml}</w:tc>
        <w:tc><w:tcPr><w:tcW w:w="4260" w:type="dxa"/><w:vAlign w:val="top"/>${docxCellMar(80, 70, 110, 90)}</w:tcPr>${renderInfoList(infoLeft)}</w:tc>
        <w:tc><w:tcPr><w:tcW w:w="4260" w:type="dxa"/><w:vAlign w:val="top"/>${docxCellMar(80, 70, 110, 90)}</w:tcPr>${renderInfoList(infoRight)}</w:tc>
      </w:tr></w:tbl>

      <w:p><w:pPr><w:spacing w:before="50" w:after="0"/></w:pPr></w:p>

      <w:tbl><w:tblPr><w:tblW w:w="${W_TOTAL}" w:type="dxa"/><w:tblLayout w:type="fixed"/>
        <w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="FFFFFF"/></w:tblBorders>
      </w:tblPr><w:tr><w:trPr><w:cantSplit/></w:trPr>${kpiCells}</w:tr></w:tbl>

      <w:p><w:pPr><w:spacing w:before="90" w:after="55"/><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/><w:pBdr><w:left w:val="single" w:sz="24" w:space="6" w:color="0F4C5C"/></w:pBdr></w:pPr>${docxRun(' I. KẾT QUẢ ĐÀO TẠO, HUẤN LUYỆN ĐỊNH KỲ & NĂNG ĐỊNH CHUYÊN MÔN', { b: true, sz: 19, color: '0F4C5C' })}</w:p>

      <w:tbl><w:tblPr><w:tblW w:w="${W_TOTAL}" w:type="dxa"/><w:tblLayout w:type="fixed"/>
        <w:tblBorders><w:top w:val="single" w:sz="6" w:color="0F4C5C"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="6" w:color="0F4C5C"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/></w:tblBorders>
      </w:tblPr>
        <w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>
          <w:tc><w:tcPr><w:tcW w:w="560" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="0F4C5C"/><w:vAlign w:val="center"/>${docxCellMar(65, 65, 60, 60)}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('STT', { b: true, sz: 18, color: 'FFFFFF' })}</w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="3320" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="0F4C5C"/><w:vAlign w:val="center"/>${docxCellMar(65, 65, 85, 85)}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('Chuyên đề / Môn học huấn luyện', { b: true, sz: 18, color: 'FFFFFF' })}</w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="1060" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="0F4C5C"/><w:vAlign w:val="center"/>${docxCellMar(65, 65, 60, 60)}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('Năm học', { b: true, sz: 18, color: 'FFFFFF' })}</w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="1480" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="0F4C5C"/><w:vAlign w:val="center"/>${docxCellMar(65, 65, 60, 60)}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('Đào tạo lại', { b: true, sz: 18, color: 'FFFFFF' })}</w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="4120" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="0F4C5C"/><w:vAlign w:val="center"/>${docxCellMar(65, 65, 85, 85)}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('Số Quyết định / Căn cứ pháp lý & Mã khóa học', { b: true, sz: 18, color: 'FFFFFF' })}</w:p></w:tc>
        </w:tr>
        ${trainingRowsXml}
      </w:tbl>

      <w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="90" w:after="40"/></w:pPr>${docxRun(`Đà Nẵng, ngày ${dd} tháng ${mm} năm ${yyyy}`, { i: true, sz: 18, color: '334155' })}</w:p>
      <w:tbl><w:tblPr><w:tblW w:w="${W_TOTAL}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tr><w:trPr><w:cantSplit/></w:trPr>
        <w:tc><w:tcPr><w:tcW w:w="5270" w:type="dxa"/>${docxCellMar(20, 20, 40, 40)}</w:tcPr>
          <w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('NGƯỜI KHAI HỒ SƠ', { b: true, sz: 18, color: '0F172A' })}</w:p>
          <w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('(Ký và ghi rõ họ tên)', { i: true, sz: 17, color: '64748B' })}</w:p>
          <w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="380"/></w:pPr>${docxRun(r.hoTen || '', { b: true, sz: 19, color: '0F172A' })}</w:p>
        </w:tc>
        <w:tc><w:tcPr><w:tcW w:w="5270" w:type="dxa"/>${docxCellMar(20, 20, 40, 40)}</w:tcPr>
          <w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('ĐỘI TRƯỞNG ĐỘI CỨU HỎA KHẨN NGUY', { b: true, sz: 18, color: '0F172A' })}</w:p>
          <w:p><w:pPr><w:jc w:val="center"/></w:pPr>${docxRun('(Ký, ghi rõ họ tên và xác nhận)', { i: true, sz: 17, color: '64748B' })}</w:p>
          <w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="380"/></w:pPr>${docxRun('Nguyễn Thanh Quý', { b: true, sz: 19, color: '0F172A' })}</w:p>
        </w:tc>
      </w:tr></w:tbl>
      ${idx < targetList.length - 1 ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : ''}
    `;
  }

  await putZipXml(pureEntries, '[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`);
  await putZipXml(pureEntries, '_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  await putZipXml(pureEntries, 'word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relEntries.join('')}</Relationships>`);
  await putZipXml(pureEntries, 'word/styles.xml', DOCX_STYLES_XML);
  await putZipXml(pureEntries, 'word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${bodyXml}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="520" w:right="680" w:bottom="460" w:left="680" w:header="240" w:footer="240" w:gutter="0"/></w:sectPr></w:body></w:document>`);

  const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const rawBlob = writeZip(pureEntries, docxMime);
  const cleanTag = scopeLabel ? '_' + norm(scopeLabel).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') : '';
  const fname = targetList.length === 1
    ? `CV_HoSo_${extractCleanMnv(targetList[0].mnv)}_${norm(targetList[0].hoTen).replace(/\s+/g, '_')}.docx`
    : `CV_HO_SO_DAO_TAO${cleanTag}_${targetList.length}_CBCNV_CHKN.docx`;
  downloadBlob(rawBlob, fname, 'hrExport');
}

/* ==========================================================================
   BỘ VẼ CV CHUYÊN NGHIỆP BẰNG HTML5 CANVAS (A4 1240×1754 · TIMES NEW ROMAN)
   Xuất ảnh PNG độ phân giải cao, đóng gói ZIP nhiều người & In / Lưu PDF A4
   ========================================================================== */
function cvDrawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function cvWrapLines(ctx, text, maxW, maxLines = 3) {
  const raw = String(text || '').trim();
  if (!raw) return [''];
  const words = raw.split(/\s+/);
  const lines = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const test = cur ? (cur + ' ' + words[i]) : words[i];
    if (ctx.measureText(test).width <= maxW || !cur) {
      cur = test;
    } else {
      lines.push(cur);
      cur = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [cur, ...words.slice(i + 1)].join(' ');
        let trimmed = rest;
        while (trimmed.length > 3 && ctx.measureText(trimmed + '…').width > maxW) {
          trimmed = trimmed.slice(0, -1);
        }
        lines.push(trimmed === rest ? rest : (trimmed.trimEnd() + '…'));
        return lines;
      }
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function cvLoadImage(src) {
  return new Promise(resolve => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const CV_CANVAS_CONFIG_KEY = 'chkn_cv_canvas_config_v1';

const CV_PERSONAL_FIELD_DEFS = [
  { key: 'ngaySinh', label: 'Ngày sinh' },
  { key: 'noiSinh', label: 'Nơi sinh / Quê quán' },
  { key: 'cccd', label: 'CCCD / Ngày cấp' },
  { key: 'noiO', label: 'Địa chỉ thường trú' },
  { key: 'donVi', label: 'Đơn vị công tác' },
  { key: 'trinhDoChuyenMon', label: 'Trình độ chuyên môn' },
  { key: 'ngoaiNguTinHoc', label: 'Ngoại ngữ / Tin học' },
  { key: 'giayPhepKTVHTB', label: 'Giấy phép KTVHTB' }
];

function getCvCanvasDefaultConfig() {
  return {
    showNationalHeader: true,
    showAvatar: true,
    showHeroContact: true,
    showKpiStrip: true,
    showPersonalBox: true,
    showTrainingTable: true,
    hideExpiredTrainings: false,
    hideUntrainedTrainings: false,
    showSignature: true,
    personalFields: CV_PERSONAL_FIELD_DEFS.map(f => f.key),
    extraFieldKeys: []
  };
}

function getCvCanvasConfig() {
  const def = getCvCanvasDefaultConfig();
  try {
    const raw = localStorage.getItem(CV_CANVAS_CONFIG_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return def;
    return {
      ...def,
      ...parsed,
      personalFields: Array.isArray(parsed.personalFields) ? parsed.personalFields : def.personalFields,
      extraFieldKeys: Array.isArray(parsed.extraFieldKeys) ? parsed.extraFieldKeys : def.extraFieldKeys
    };
  } catch (_) {
    return def;
  }
}

function saveCvCanvasConfig(cfg) {
  try {
    localStorage.setItem(CV_CANVAS_CONFIG_KEY, JSON.stringify(cfg));
  } catch (_) {}
}

function openCvCanvasConfigModal(reopenArgs = null) {
  const cfg = getCvCanvasConfig();
  const extraKeys = (typeof infoHubCollectAllExtraKeys === 'function')
    ? infoHubCollectAllExtraKeys(typeof records !== 'undefined' ? records : [])
    : [];

  const sectionItems = [
    { key: 'showNationalHeader', label: 'Quốc hiệu, Tiêu ngữ & Tên đơn vị đầu trang' },
    { key: 'showAvatar', label: 'Ảnh thẻ 3×4 trên khung tiêu đề' },
    { key: 'showHeroContact', label: 'Dòng liên hệ nhanh (SĐT · Email · CCCD) trên banner' },
    { key: 'showKpiStrip', label: 'Dải 4 thẻ KPI & thanh tiến độ đào tạo' },
    { key: 'showPersonalBox', label: 'Mục I — Thông tin cá nhân, trình độ & trường A–Z' },
    { key: 'showTrainingTable', label: 'Mục II — Bảng kết quả đào tạo, huấn luyện định kỳ' },
    { key: 'hideExpiredTrainings', label: 'Ẩn các môn đã quá hạn trong bảng đào tạo' },
    { key: 'hideUntrainedTrainings', label: 'Ẩn các môn chưa đào tạo trong bảng đào tạo' },
    { key: 'showSignature', label: 'Vùng ngày tháng & chữ ký xác nhận cuối trang A4' }
  ];

  const sectionsHtml = sectionItems.map(s => `
    <label class="chk small" style="display:flex;align-items:center;gap:6px;padding:4px 0">
      <input type="checkbox" class="cv-cfg-sec" data-key="${s.key}" ${cfg[s.key] ? 'checked' : ''} />
      <span>${esc(s.label)}</span>
    </label>
  `).join('');

  const personalHtml = CV_PERSONAL_FIELD_DEFS.map(f => `
    <label class="chk small" style="display:flex;align-items:center;gap:6px;padding:3px 6px;border:1px solid var(--ln);border-radius:6px;background:var(--sf)">
      <input type="checkbox" class="cv-cfg-pfield" value="${f.key}" ${cfg.personalFields.includes(f.key) ? 'checked' : ''} />
      <span>${esc(f.label)}</span>
    </label>
  `).join('');

  const extraHtml = extraKeys.length
    ? extraKeys.map((ex, idx) => `
      <label class="chk small" style="display:flex;align-items:center;gap:5px;padding:3px 8px;border:1px solid var(--ln);border-radius:999px;background:var(--sf)">
        <input type="checkbox" class="cv-cfg-extra" data-idx="${idx}" ${cfg.extraFieldKeys.includes(ex.key) ? 'checked' : ''} />
        <span>${esc(ex.key)} <span class="muted">(${ex.count})</span></span>
      </label>
    `).join('')
    : '<span class="small muted">Chưa có trường mở rộng A–Z nào trong hồ sơ.</span>';

  const bodyHtml = `
    <div style="display:flex;flex-direction:column;gap:12px">
      <div style="background:var(--sf-2);border:1px solid var(--ln);border-radius:8px;padding:10px 12px">
        <div style="font-weight:700;margin-bottom:6px;color:var(--teal)">1. Khối nội dung hiển thị trên CV Canvas</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:2px 12px">
          ${sectionsHtml}
        </div>
      </div>
      <div style="background:var(--sf-2);border:1px solid var(--ln);border-radius:8px;padding:10px 12px">
        <div class="row center between" style="margin-bottom:6px;gap:6px;flex-wrap:wrap">
          <span style="font-weight:700;color:var(--teal)">2. Các mục Thông tin cá nhân (Mục I)</span>
          <div class="row center" style="gap:4px">
            <button type="button" class="btn sm ghost" id="btnCvCfgAllP">Chọn hết</button>
            <button type="button" class="btn sm ghost" id="btnCvCfgNoneP">Bỏ hết</button>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">${personalHtml}</div>
      </div>
      <div style="background:var(--sf-2);border:1px solid var(--ln);border-radius:8px;padding:10px 12px">
        <div class="row center between" style="margin-bottom:6px;gap:6px;flex-wrap:wrap">
          <span style="font-weight:700;color:var(--teal)">3. Trường thông tin mở rộng A–Z muốn hiện trên CV</span>
          ${extraKeys.length ? `<div class="row center" style="gap:4px">
            <button type="button" class="btn sm ghost" id="btnCvCfgAllE">Chọn hết</button>
            <button type="button" class="btn sm ghost" id="btnCvCfgNoneE">Bỏ hết</button>
          </div>` : ''}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;max-height:140px;overflow:auto">${extraHtml}</div>
      </div>
    </div>
  `;

  const hasSelected = (typeof getSelectedHrRecordsList === 'function') && getSelectedHrRecordsList().length > 0;
  openModal(
    '⚙️ Quản lý nội dung hiển thị nhanh trên Show CV (Canvas)',
    bodyHtml,
    `<button type="button" class="btn ghost" id="btnCvCfgReset">↺ Mặc định</button>
     <button type="button" class="btn" onclick="closeModal()">Hủy</button>
     ${reopenArgs ? `<button type="button" class="btn primary" id="btnCvCfgSaveAndShow">✅ Lưu & Xem lại CV</button>`
       : (hasSelected
         ? `<button type="button" class="btn" id="btnCvCfgSaveOnly">💾 Lưu cài đặt</button>
            <button type="button" class="btn primary" id="btnCvCfgSaveAndShow">🖼️ Lưu & Show CV ngay</button>`
         : `<button type="button" class="btn primary" id="btnCvCfgSaveOnly">💾 Lưu cài đặt</button>`)}`
  );

  const collectForm = () => {
    const next = getCvCanvasDefaultConfig();
    document.querySelectorAll('.cv-cfg-sec').forEach(el => {
      next[el.dataset.key] = !!el.checked;
    });
    next.personalFields = Array.from(document.querySelectorAll('.cv-cfg-pfield:checked')).map(el => el.value);
    next.extraFieldKeys = Array.from(document.querySelectorAll('.cv-cfg-extra:checked'))
      .map(el => extraKeys[Number(el.dataset.idx)]?.key)
      .filter(Boolean);
    return next;
  };

  document.getElementById('btnCvCfgAllP')?.addEventListener('click', () => {
    document.querySelectorAll('.cv-cfg-pfield').forEach(el => { el.checked = true; });
  });
  document.getElementById('btnCvCfgNoneP')?.addEventListener('click', () => {
    document.querySelectorAll('.cv-cfg-pfield').forEach(el => { el.checked = false; });
  });
  document.getElementById('btnCvCfgAllE')?.addEventListener('click', () => {
    document.querySelectorAll('.cv-cfg-extra').forEach(el => { el.checked = true; });
  });
  document.getElementById('btnCvCfgNoneE')?.addEventListener('click', () => {
    document.querySelectorAll('.cv-cfg-extra').forEach(el => { el.checked = false; });
  });
  document.getElementById('btnCvCfgReset')?.addEventListener('click', () => {
    saveCvCanvasConfig(getCvCanvasDefaultConfig());
    if (typeof showToast === 'function') showToast('↺ Đã khôi phục cấu hình hiển thị CV mặc định.');
    openCvCanvasConfigModal(reopenArgs);
  });
  document.getElementById('btnCvCfgSaveOnly')?.addEventListener('click', () => {
    saveCvCanvasConfig(collectForm());
    closeModal();
    if (typeof showToast === 'function') showToast('✅ Đã lưu tùy chọn hiển thị CV Canvas!');
  });
  document.getElementById('btnCvCfgSaveAndShow')?.addEventListener('click', () => {
    saveCvCanvasConfig(collectForm());
    if (typeof showToast === 'function') showToast('✅ Đã áp dụng tùy chọn hiển thị CV Canvas!');
    if (reopenArgs && reopenArgs.targetList) {
      openCvCanvasPreviewModal(reopenArgs.targetList, reopenArgs.scopeLabel || '', reopenArgs.curIdx || 0);
    } else {
      openSelectedHrCvCanvas();
    }
  });
}

async function renderPersonCvToCanvas(rawRec, canvasEl = null) {
  const r = ensureRecordShape(rawRec);
  const meta = enrichRecordWithStaffMeta(r);
  const st = summarizeTrainingStats(r);
  const cfg = getCvCanvasConfig();
  const W = 1240, H = 1754; // A4 150 DPI
  const canvas = canvasEl || document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const SERIF = '"Times New Roman", Times, Georgia, serif';

  // 1. Nền giấy A4 trắng + khung viền trang nhã
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, W - 48, H - 48);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.strokeRect(30, 30, W - 60, H - 60);

  const M = 52; // Lề nội dung chuẩn
  const CW = W - M * 2; // 1136px
  let y = 52;

  // 2. Quốc hiệu & Đơn vị trên cùng (chuẩn văn bản hành chính Times New Roman)
  if (cfg.showNationalHeader) {
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#334155';
    ctx.font = `17px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.fillText('TRUNG TÂM ĐIỀU HÀNH SÂN BAY ĐÀ NẴNG', M + 275, y);
    ctx.fillStyle = '#0F4C5C';
    ctx.font = `bold 18px ${SERIF}`;
    ctx.fillText('ĐỘI CỨU HỎA KHẨN NGUY', M + 275, y + 22);

    ctx.fillStyle = '#0F172A';
    ctx.font = `bold 17px ${SERIF}`;
    ctx.fillText('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', W - M - 275, y);
    ctx.fillStyle = '#334155';
    ctx.font = `italic bold 17px ${SERIF}`;
    ctx.fillText('Độc lập - Tự do - Hạnh phúc', W - M - 275, y + 22);

    // Gạch mảnh dưới Quốc hiệu
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(M + 175, y + 46); ctx.lineTo(M + 375, y + 46);
    ctx.moveTo(W - M - 385, y + 46); ctx.lineTo(W - M - 165, y + 46);
    ctx.stroke();

    y += 58;
  }

  // 3. Banner Hero phong cách CV chuyên nghiệp (Teal đậm + đường viền vàng Gold)
  const heroH = cfg.showAvatar ? 224 : (cfg.showHeroContact ? 196 : 168);
  const grad = ctx.createLinearGradient(M, y, M + CW, y + heroH);
  grad.addColorStop(0, '#0B3B49');
  grad.addColorStop(0.6, '#0F4C5C');
  grad.addColorStop(1, '#145E70');
  cvDrawRoundedRect(ctx, M, y, CW, heroH, 14);
  ctx.fillStyle = grad;
  ctx.fill();

  // Viền nhấn Gold đáy banner
  ctx.fillStyle = '#D97706';
  ctx.fillRect(M, y + heroH - 6, CW, 6);

  // Ảnh thẻ 3×4 bên trái banner (tùy chọn bật/tắt)
  let tx = M + 28;
  if (cfg.showAvatar) {
    const phX = M + 24, phY = y + 16, phW = 144, phH = 188;
    cvDrawRoundedRect(ctx, phX - 4, phY - 4, phW + 8, phH + 8, 8);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    const img = await cvLoadImage(r.avatar && r.avatar.startsWith('data:image/') ? r.avatar : '');
    ctx.save();
    cvDrawRoundedRect(ctx, phX, phY, phW, phH, 5);
    ctx.clip();
    if (img && img.width && img.height) {
      // Cover-crop chuẩn giữ đúng tỉ lệ 3×4, ưu tiên giữ phần đầu
      const scale = Math.max(phW / img.width, phH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = phX + (phW - dw) / 2;
      const dy = phY + Math.min(0, (phH - dh) * 0.25);
      ctx.drawImage(img, dx, dy, dw, dh);
    } else {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(phX, phY, phW, phH);
      const parts = (r.hoTen || 'NV').trim().split(/\s+/);
      const mono = ((parts[0]?.[0] || '') + (parts[parts.length - 1]?.[0] || '')).toUpperCase() || 'NV';
      ctx.fillStyle = '#0F4C5C';
      ctx.font = `bold 52px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(mono, phX + phW / 2, phY + phH / 2 - 12);
      ctx.fillStyle = '#64748B';
      ctx.font = `italic 15px ${SERIF}`;
      ctx.fillText('Ảnh thẻ 3 × 4', phX + phW / 2, phY + phH - 24);
    }
    ctx.restore();
    tx = phX + phW + 30;
  }

  // Thông tin tiêu đề CV bên phải ảnh thẻ
  const maxTxW = M + CW - tx - 24;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FDE68A';
  ctx.font = `bold 15px ${SERIF}`;
  ctx.fillText('HỒ SƠ LÝ LỊCH & NĂNG ĐỊNH CHUYÊN MÔN (CV NHÂN SỰ)', tx, y + 20);

  const upperName = (r.hoTen || 'CHƯA CẬP NHẬT HỌ TÊN').toUpperCase();
  let nameSize = 38;
  ctx.font = `bold ${nameSize}px ${SERIF}`;
  while (nameSize > 26 && ctx.measureText(upperName).width > maxTxW) {
    nameSize -= 2;
    ctx.font = `bold ${nameSize}px ${SERIF}`;
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(upperName, tx, y + 46);

  // Chức danh & huy hiệu Tổ / Trạm / ATVSV
  ctx.fillStyle = '#E0F2FE';
  ctx.font = `bold 21px ${SERIF}`;
  const roleLine = r.chucVu || 'Nhân viên Đội Cứu hỏa Khẩn nguy';
  ctx.fillText(cvWrapLines(ctx, roleLine, maxTxW, 1)[0], tx, y + 96);

  // Các thẻ Pill nổi bật (Tổ trực, Trạm, ATVSV, MNV)
  const pills = [];
  if (extractCleanMnv(r.mnv)) pills.push({ txt: `MNV: ${extractCleanMnv(r.mnv)}`, bg: 'rgba(255,255,255,0.16)', fg: '#FFFFFF' });
  if (meta.toTruc) pills.push({ txt: meta.toTruc, bg: 'rgba(255,255,255,0.16)', fg: '#FFFFFF' });
  if (meta.station) pills.push({ txt: /^trạm\b/i.test(meta.station) ? meta.station : `Trạm ${meta.station}`, bg: 'rgba(255,255,255,0.16)', fg: '#FFFFFF' });
  if (meta.atv) pills.push({ txt: '★ ATVSV', bg: '#D97706', fg: '#FFFFFF' });

  let px = tx;
  const py = y + 132;
  ctx.font = `bold 16px ${SERIF}`;
  pills.forEach(p => {
    const pw = ctx.measureText(p.txt).width + 24;
    if (px + pw > M + CW - 20) return;
    cvDrawRoundedRect(ctx, px, py, pw, 29, 14);
    ctx.fillStyle = p.bg;
    ctx.fill();
    ctx.fillStyle = p.fg;
    ctx.textBaseline = 'middle';
    ctx.fillText(p.txt, px + 12, py + 15);
    px += pw + 10;
  });

  // Dòng liên hệ (SĐT · Email · CCCD)
  if (cfg.showHeroContact) {
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `17px ${SERIF}`;
    const contactStr = [
      r.sdt ? `Điện thoại: ${r.sdt}` : '',
      r.email ? `Email: ${r.email}` : '',
      normalizeCccd(r.cccd) ? `CCCD: ${normalizeCccd(r.cccd)}` : ''
    ].filter(Boolean).join('   |   ') || 'Đội Cứu hỏa Khẩn nguy — Trung tâm Điều hành Sân bay Đà Nẵng';
    ctx.fillText(cvWrapLines(ctx, contactStr, maxTxW, 1)[0], tx, y + (cfg.showAvatar ? 174 : 166));
  }

  y += heroH + 18;

  // 4. Dải 4 thẻ KPI đào tạo + thanh tiến độ hoàn thành
  if (cfg.showKpiStrip) {
    const kpiGap = 14;
    const kpiW = (CW - kpiGap * 3) / 4;
    const kpiH = 66;
    const kpis = [
      { lbl: 'MÔN CÒN HẠN', val: st.valid, bg: '#E6F4EA', bd: '#86EFAC', fg: '#137333' },
      { lbl: 'SẮP HẾT HẠN', val: st.soon, bg: '#FEF7E0', bd: '#FCD34D', fg: '#B06000' },
      { lbl: 'QUÁ HẠN', val: st.expired, bg: '#FCE8E6', bd: '#FCA5A5', fg: '#B3261E' },
      { lbl: 'CHƯA ĐÀO TẠO', val: st.untrained, bg: '#F1F5F9', bd: '#CBD5E1', fg: '#475569' }
    ];
    kpis.forEach((k, i) => {
      const kx = M + i * (kpiW + kpiGap);
      cvDrawRoundedRect(ctx, kx, y, kpiW, kpiH, 10);
      ctx.fillStyle = k.bg;
      ctx.fill();
      ctx.strokeStyle = k.bd;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = k.fg;
      ctx.font = `bold 13px ${SERIF}`;
      ctx.fillText(k.lbl, kx + kpiW / 2, y + 10);
      ctx.font = `bold 26px ${SERIF}`;
      ctx.fillText(`${k.val} môn`, kx + kpiW / 2, y + 29);
    });
    y += kpiH + 12;

    // Thanh tiến độ hoàn thành đào tạo định kỳ
    const reqTotal = Math.max(1, st.valid + st.soon + st.expired + st.untrained);
    const pct = Math.round(((st.valid + st.soon) / reqTotal) * 100);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#334155';
    ctx.font = `bold 15px ${SERIF}`;
    ctx.fillText(`Tỷ lệ duy trì năng định & đào tạo định kỳ: ${pct}% (${st.valid + st.soon}/${reqTotal} môn đạt yêu cầu)`, M, y + 8);
    const barX = M + 530, barW = CW - 530, barY = y + 2, barH = 12;
    cvDrawRoundedRect(ctx, barX, barY, barW, barH, 6);
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();
    if (pct > 0) {
      cvDrawRoundedRect(ctx, barX, barY, Math.max(12, barW * pct / 100), barH, 6);
      ctx.fillStyle = st.expired > 0 ? '#D97706' : '#15803D';
      ctx.fill();
    }
    y += 28;
  }

  // Hàm vẽ tiêu đề mục
  const drawSectionBar = (title, sy) => {
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(M, sy, CW, 32);
    ctx.fillStyle = '#0F4C5C';
    ctx.fillRect(M, sy, 6, 32);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0F4C5C';
    ctx.font = `bold 17px ${SERIF}`;
    ctx.fillText(title, M + 16, sy + 16);
    return sy + 40;
  };

  let secNum = 0;

  // 5. Mục I — Thông tin cá nhân, Năng định KTVHTB & Trường mở rộng A–Z đã chọn
  const stdFieldValueMap = {
    ngaySinh: ['Ngày sinh:', r.ngaySinh || '—'],
    noiSinh: ['Nơi sinh / Quê quán:', r.noiSinh || r.queQuan || '—'],
    cccd: ['CCCD / Ngày cấp:', `${normalizeCccd(r.cccd) || '—'}${r.ngayCap ? ` (Cấp: ${r.ngayCap})` : ''}`],
    noiO: ['Địa chỉ thường trú:', r.noiO || '—'],
    donVi: ['Đơn vị công tác:', r.donVi || 'Đội Cứu hỏa Khẩn nguy'],
    trinhDoChuyenMon: ['Trình độ chuyên môn:', r.trinhDoChuyenMon || '—'],
    ngoaiNguTinHoc: ['Ngoại ngữ / Tin học:', r.ngoaiNguTinHoc || '—'],
    giayPhepKTVHTB: ['Giấy phép KTVHTB:', r.giayPhepKTVHTB || 'Không yêu cầu theo chức danh']
  };

  const personalItems = [];
  for (const key of (cfg.personalFields || [])) {
    if (stdFieldValueMap[key]) personalItems.push(stdFieldValueMap[key]);
  }
  for (const ek of (cfg.extraFieldKeys || [])) {
    const val = (r.extraFields && r.extraFields[ek]) ? String(r.extraFields[ek]).trim() : '—';
    personalItems.push([`${ek}:`, val]);
  }

  if (cfg.showPersonalBox && personalItems.length > 0) {
    secNum++;
    const rom = secNum === 1 ? 'I' : 'II';
    y = drawSectionBar(`${rom}. THÔNG TIN CÁ NHÂN, TRÌNH ĐỘ & GIẤY PHÉP CHUYÊN MÔN`, y);

    const rowsPerCol = Math.ceil(personalItems.length / 2);
    const itemStep = rowsPerCol > 6 ? 28 : 33;
    const infoBoxH = Math.max(82, rowsPerCol * itemStep + 20);
    cvDrawRoundedRect(ctx, M, y, CW, infoBoxH, 8);
    ctx.fillStyle = '#FAFBFD';
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Đường chia giữa 2 cột
    const midX = M + CW / 2;
    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.moveTo(midX, y + 12);
    ctx.lineTo(midX, y + infoBoxH - 12);
    ctx.stroke();

    const leftItems = personalItems.slice(0, rowsPerCol);
    const rightItems = personalItems.slice(rowsPerCol);

    const drawInfoCol = (items, startX, colW) => {
      let iy = y + 14;
      const fSize = rowsPerCol > 6 ? 14 : 16;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      items.forEach(([lbl, val]) => {
        ctx.font = `bold ${fSize}px ${SERIF}`;
        ctx.fillStyle = '#0F4C5C';
        ctx.fillText(lbl, startX, iy);
        const lblW = ctx.measureText(lbl + ' ').width;
        ctx.font = `${fSize}px ${SERIF}`;
        ctx.fillStyle = '#0F172A';
        const availW = Math.max(80, colW - lblW - 8);
        const valLines = cvWrapLines(ctx, val, availW, rowsPerCol > 6 ? 1 : 2);
        ctx.fillText(valLines[0] || '', startX + lblW, iy);
        if (valLines[1]) {
          ctx.fillText(valLines[1], startX + 12, iy + 18);
        }
        iy += itemStep;
      });
    };
    drawInfoCol(leftItems, M + 16, CW / 2 - 24);
    drawInfoCol(rightItems, midX + 16, CW / 2 - 24);

    y += infoBoxH + 16;
  }

  // 6. Mục II — Bảng Kết quả Đào tạo, Huấn luyện Định kỳ
  const footerTopY = cfg.showSignature ? 1525 : 1680;
  if (cfg.showTrainingTable) {
    secNum++;
    const rom = secNum === 1 ? 'I' : 'II';
    y = drawSectionBar(`${rom}. KẾT QUẢ ĐÀO TẠO, HUẤN LUYỆN ĐỊNH KỲ & CĂN CỨ PHÁP LÝ`, y);

    const tblMaxH = Math.max(180, footerTopY - y - 16);
    const trainings = (r.trainings || []).filter(t => {
      const ev = evaluateTrainingItem(t);
      if (cfg.hideExpiredTrainings && ev.status === 'expired') return false;
      if (cfg.hideUntrainedTrainings && ev.status === 'untrained') return false;
      return true;
    });
    const headH = 38;
    const availBodyH = Math.max(120, tblMaxH - headH);
    const rowCount = Math.max(1, trainings.length);
    const rowH = Math.max(26, Math.min(54, Math.floor(availBodyH / rowCount)));
    const fontSz = rowH < 34 ? 13 : rowH < 44 ? 15 : 16;

    // Tọa độ các cột (tổng = CW = 1136)
    const cols = [
      { key: 'stt', title: 'STT', w: 54, align: 'center' },
      { key: 'chuyenDe', title: 'Chuyên đề / Môn học huấn luyện', w: 342, align: 'left' },
      { key: 'namHoc', title: 'Năm học', w: 112, align: 'center' },
      { key: 'daoTaoLai', title: 'Đào tạo lại', w: 162, align: 'center' },
      { key: 'canCu', title: 'Số Quyết định / Căn cứ pháp lý & Mã khóa học', w: 466, align: 'left' }
    ];

    // Header bảng màu Teal đậm
    ctx.fillStyle = '#0F4C5C';
    ctx.fillRect(M, y, CW, headH);
    let cx = M;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold 16px ${SERIF}`;
    ctx.textBaseline = 'middle';
    cols.forEach(col => {
      ctx.textAlign = 'center';
      ctx.fillText(col.title, cx + col.w / 2, y + headH / 2);
      cx += col.w;
    });
    y += headH;

    // Các dòng dữ liệu đào tạo
    trainings.forEach((t, idx) => {
      const ev = evaluateTrainingItem(t);
      const rowBg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      ctx.fillStyle = rowBg;
      ctx.fillRect(M, y, CW, rowH);

      // Kẻ lưới ngang & dọc tinh tế
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(M, y, CW, rowH);
      let lx = M;
      for (let c = 0; c < cols.length - 1; c++) {
        lx += cols[c].w;
        ctx.beginPath();
        ctx.moveTo(lx, y);
        ctx.lineTo(lx, y + rowH);
        ctx.stroke();
      }

      const midY = y + rowH / 2;
      let xPos = M;

      // Cột 1: STT
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#334155';
      ctx.font = `${fontSz}px ${SERIF}`;
      ctx.fillText(String(idx + 1), xPos + cols[0].w / 2, midY);
      xPos += cols[0].w;

      // Cột 2: Chuyên đề (in đậm, wrap tối đa 2 dòng)
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F172A';
      ctx.font = `bold ${fontSz}px ${SERIF}`;
      const cdLines = cvWrapLines(ctx, t.chuyenDe || '', cols[1].w - 16, 2);
      if (cdLines.length === 1) {
        ctx.fillText(cdLines[0], xPos + 8, midY);
      } else {
        ctx.fillText(cdLines[0], xPos + 8, midY - fontSz * 0.56);
        ctx.fillText(cdLines[1], xPos + 8, midY + fontSz * 0.56);
      }
      xPos += cols[1].w;

      // Cột 3: Năm học
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0F172A';
      ctx.font = `${fontSz}px ${SERIF}`;
      ctx.fillText(t.namHoc || '—', xPos + cols[2].w / 2, midY);
      xPos += cols[2].w;

      // Cột 4: Đào tạo lại (vẽ Pill màu trạng thái nổi bật kiểu CV)
      const pillBg = ev.status === 'expired' ? '#FCE8E6' : ev.status === 'soon' ? '#FEF7E0' : ev.status === 'valid' ? '#E6F4EA' : '#F1F5F9';
      const pillFg = ev.status === 'expired' ? '#B3261E' : ev.status === 'soon' ? '#B06000' : ev.status === 'valid' ? '#137333' : '#64748B';
      const reTxt = t.daoTaoLai || (ev.status === 'na' ? 'Miễn / K.YC' : 'Chưa ĐT');
      const pillW = cols[3].w - 18;
      const pillH = Math.min(26, rowH - 6);
      cvDrawRoundedRect(ctx, xPos + 9, midY - pillH / 2, pillW, pillH, 6);
      ctx.fillStyle = pillBg;
      ctx.fill();
      ctx.fillStyle = pillFg;
      ctx.font = `bold ${Math.max(12, fontSz - 1)}px ${SERIF}`;
      ctx.fillText(reTxt, xPos + cols[3].w / 2, midY);
      xPos += cols[3].w;

      // Cột 5: Số Quyết định / Căn cứ pháp lý (wrap tối đa 2 dòng)
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1E293B';
      ctx.font = `${fontSz}px ${SERIF}`;
      const ccLines = cvWrapLines(ctx, t.canCu || '', cols[4].w - 16, 2);
      if (ccLines.length === 1) {
        ctx.fillText(ccLines[0], xPos + 8, midY);
      } else {
        ctx.fillText(ccLines[0], xPos + 8, midY - fontSz * 0.56);
        ctx.fillText(ccLines[1], xPos + 8, midY + fontSz * 0.56);
      }

      y += rowH;
    });

    // Viền ngoài bảng nhấn đậm màu Teal
    ctx.strokeStyle = '#0F4C5C';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(M, y - rowH * trainings.length - headH, CW, headH + rowH * trainings.length);
  }

  // 7. Vùng Ngày tháng & Chữ ký xác nhận chuẩn trang A4
  if (cfg.showSignature) {
    const today = new Date();
    const dd = String(today.getDate()).padStart(2, '0');
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const yyyy = today.getFullYear();

    const sigY = Math.max(y + 20, footerTopY);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#334155';
    ctx.font = `italic 17px ${SERIF}`;
    ctx.fillText(`Đà Nẵng, ngày ${dd} tháng ${mm} năm ${yyyy}`, W - M - 20, sigY);

    const col1X = M + CW * 0.25;
    const col2X = M + CW * 0.75;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0F172A';
    ctx.font = `bold 17px ${SERIF}`;
    ctx.fillText('NGƯỜI KHAI HỒ SƠ', col1X, sigY + 28);
    ctx.fillText('ĐỘI TRƯỞNG ĐỘI CỨU HỎA KHẨN NGUY', col2X, sigY + 28);

    ctx.fillStyle = '#64748B';
    ctx.font = `italic 15px ${SERIF}`;
    ctx.fillText('(Ký và ghi rõ họ tên)', col1X, sigY + 51);
    ctx.fillText('(Ký, ghi rõ họ tên và xác nhận)', col2X, sigY + 51);

    ctx.fillStyle = '#0F172A';
    ctx.font = `bold 18px ${SERIF}`;
    ctx.fillText(r.hoTen || '', col1X, sigY + 132);
    ctx.fillText('Nguyễn Thanh Quý', col2X, sigY + 132);
  }

  // Chân trang tinh tế
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(M, H - 56);
  ctx.lineTo(W - M, H - 56);
  ctx.stroke();
  ctx.fillStyle = '#64748B';
  ctx.font = `italic 13px ${SERIF}`;
  ctx.textAlign = 'left';
  ctx.fillText('Hệ thống Quản trị Đội Cứu hỏa Khẩn nguy · Hồ sơ CV chuẩn A4 Times New Roman', M, H - 48);
  ctx.textAlign = 'right';
  ctx.fillText(`MNV: ${extractCleanMnv(r.mnv) || '—'}`, W - M, H - 48);

  return canvas;
}

function canvasToPngUint8(canvas) {
  return new Promise(resolve => {
    canvas.toBlob(async blob => {
      if (!blob) return resolve(new Uint8Array());
      const buf = await blob.arrayBuffer();
      resolve(new Uint8Array(buf));
    }, 'image/png');
  });
}

async function exportCvCanvasZip(targetList, scopeLabel = '', onProgress = null) {
  if (!targetList || !targetList.length) return alert('Không có hồ sơ để xuất.');
  const entries = new Map();
  const offscreen = document.createElement('canvas');
  for (let i = 0; i < targetList.length; i++) {
    const rec = ensureRecordShape(targetList[i]);
    if (typeof onProgress === 'function') onProgress(i + 1, targetList.length, rec.hoTen);
    await renderPersonCvToCanvas(rec, offscreen);
    const pngBytes = await canvasToPngUint8(offscreen);
    const idxStr = String(i + 1).padStart(2, '0');
    const cleanName = norm(rec.hoTen || 'NhanSu').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const mnvStr = extractCleanMnv(rec.mnv) || idxStr;
    putZipStored(entries, `${idxStr}_CV_${mnvStr}_${cleanName}.png`, pngBytes);
  }
  const zipBlob = writeZip(entries, 'application/zip');
  const cleanTag = scopeLabel ? '_' + norm(scopeLabel).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') : '';
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadBlob(zipBlob, `Bo_Anh_CV_CHKN${cleanTag}_${targetList.length}_CBCNV_${dateTag}.zip`, 'hrExport');
}

async function printCvCanvasesA4(targetList) {
  if (!targetList || !targetList.length) return;
  let printRoot = document.getElementById('cvPrintRoot');
  if (!printRoot) {
    printRoot = document.createElement('div');
    printRoot.id = 'cvPrintRoot';
    document.body.appendChild(printRoot);
  }
  printRoot.innerHTML = '';

  let pageStyle = document.getElementById('cvPrintPageStyle');
  if (!pageStyle) {
    pageStyle = document.createElement('style');
    pageStyle.id = 'cvPrintPageStyle';
    document.head.appendChild(pageStyle);
  }
  pageStyle.textContent = '@page { size: A4 portrait; margin: 0; }';

  const offscreen = document.createElement('canvas');
  const imgs = [];
  for (let i = 0; i < targetList.length; i++) {
    await renderPersonCvToCanvas(targetList[i], offscreen);
    const img = document.createElement('img');
    img.className = 'cv-print-page';
    img.src = offscreen.toDataURL('image/png');
    printRoot.appendChild(img);
    imgs.push(img);
  }
  await Promise.all(imgs.map(im => (im.decode ? im.decode().catch(() => {}) : Promise.resolve())));

  document.body.classList.add('cv-print-mode');
  const cleanup = () => {
    document.body.classList.remove('cv-print-mode');
    if (pageStyle) pageStyle.textContent = '';
    if (printRoot) printRoot.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => { window.print(); }, 80);
  setTimeout(cleanup, 120000);
}

function openCvCanvasPreviewModal(targetList, scopeLabel = '', initialIdx = 0) {
  if (!targetList || !targetList.length) return alert('Không có hồ sơ nào để hiển thị CV.');
  let curIdx = Math.max(0, Math.min(targetList.length - 1, Number(initialIdx) || 0));
  const multi = targetList.length > 1;
  const optsHtml = targetList.map((r, i) =>
    `<option value="${i}">${i + 1}/${targetList.length} — ${esc(r.hoTen)} (${esc(extractCleanMnv(r.mnv))})</option>`
  ).join('');

  openModal(
    `🖼️ Bản xem trước CV Canvas chuẩn A4 (${targetList.length} hồ sơ)`,
    `<div class="cv-preview-wrap">
       ${multi ? `
       <div class="cv-preview-nav">
         <button type="button" class="btn sm" id="btnCvPrev">◀ Trước</button>
         <select id="selCvPerson" style="flex:1;min-width:180px">${optsHtml}</select>
         <button type="button" class="btn sm" id="btnCvNext">Sau ▶</button>
       </div>` : ''}
       <div class="cv-canvas-stage">
         <canvas id="cvPreviewCanvas" width="1240" height="1754"></canvas>
       </div>
       <div id="cvExportStatus" class="small muted" style="text-align:center;margin-top:6px">Chuẩn khổ A4 (1240×1754 px · 150 DPI) · Font Times New Roman · Khít 1 trang ngay ngắn</div>
     </div>`,
    `<button type="button" class="btn" onclick="closeModal()">Đóng</button>
     <button type="button" class="btn" id="btnCvOpenConfig">⚙️ Tùy chọn CV</button>
     <button type="button" class="btn" id="btnCvPrintA4">🖨️ In / Lưu PDF A4${multi ? ` (${targetList.length})` : ''}</button>
     <button type="button" class="btn" id="btnCvExportDocx">📄 Word CV (.docx)</button>
     ${multi ? `<button type="button" class="btn" id="btnCvExportZip">📦 Xuất bộ ảnh ZIP (${targetList.length})</button>` : ''}
     <button type="button" class="btn primary" id="btnCvDownloadPng">🖼️ Lưu / Chia sẻ ảnh CV (.png)</button>`
  );

  const modalEl = document.querySelector('#modalWrap .modal');
  if (modalEl) modalEl.classList.add('modal-cv-wide');

  const drawCurrent = async () => {
    const cvs = document.getElementById('cvPreviewCanvas');
    if (!cvs) return;
    await renderPersonCvToCanvas(targetList[curIdx], cvs);
    const sel = document.getElementById('selCvPerson');
    if (sel) sel.value = String(curIdx);
    const bPrev = document.getElementById('btnCvPrev');
    const bNext = document.getElementById('btnCvNext');
    if (bPrev) bPrev.disabled = curIdx <= 0;
    if (bNext) bNext.disabled = curIdx >= targetList.length - 1;
  };

  document.getElementById('btnCvOpenConfig')?.addEventListener('click', () => {
    openCvCanvasConfigModal({ targetList, scopeLabel, curIdx });
  });
  document.getElementById('btnCvPrev')?.addEventListener('click', () => {
    if (curIdx > 0) { curIdx--; drawCurrent(); }
  });
  document.getElementById('btnCvNext')?.addEventListener('click', () => {
    if (curIdx < targetList.length - 1) { curIdx++; drawCurrent(); }
  });
  document.getElementById('selCvPerson')?.addEventListener('change', e => {
    curIdx = Math.max(0, Math.min(targetList.length - 1, Number(e.target.value) || 0));
    drawCurrent();
  });

  document.getElementById('btnCvDownloadPng')?.addEventListener('click', async () => {
    const cvs = document.getElementById('cvPreviewCanvas');
    if (!cvs) return;
    const rec = targetList[curIdx];
    const cleanName = norm(rec.hoTen || 'NhanSu').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const fname = `CV_CHKN_${extractCleanMnv(rec.mnv)}_${cleanName}.png`;
    cvs.toBlob(blob => {
      if (blob) downloadBlob(blob, fname, 'hrExport');
    }, 'image/png');
  });

  document.getElementById('btnCvExportZip')?.addEventListener('click', async () => {
    const btn = document.getElementById('btnCvExportZip');
    const stEl = document.getElementById('cvExportStatus');
    if (btn) btn.disabled = true;
    try {
      await exportCvCanvasZip(targetList, scopeLabel, (done, total, name) => {
        if (stEl) stEl.textContent = `⏳ Đang vẽ & đóng gói ảnh CV (${done}/${total}): ${name}…`;
      });
      if (stEl) stEl.textContent = `✅ Đã đóng gói thành công ${targetList.length} ảnh CV chuẩn A4 vào file .zip!`;
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('btnCvExportDocx')?.addEventListener('click', async () => {
    await exportTrainingDocx(targetList, scopeLabel);
  });

  document.getElementById('btnCvPrintA4')?.addEventListener('click', async () => {
    const stEl = document.getElementById('cvExportStatus');
    if (stEl) stEl.textContent = `🖨️ Đang dàn trang ${targetList.length} bản CV chuẩn A4 dọc để in / lưu PDF…`;
    await printCvCanvasesA4(targetList);
    if (stEl) stEl.textContent = 'Chuẩn khổ A4 (1240×1754 px · 150 DPI) · Font Times New Roman · Khít 1 trang ngay ngắn';
  });

  drawCurrent();
}

function exportFilteredDocx() {
  const sel = getSelectedHrRecordsList();
  if (sel.length) return exportTrainingDocx(sel, 'NhomChon');
  exportTrainingDocx(lastFilteredRecords.length ? lastFilteredRecords : records, lastFilteredRecords.length !== records.length ? 'NhomLoc' : 'ToanDoi');
}

function exportSelectedHrXlsx() {
  const sel = getSelectedHrRecordsList();
  if (!sel.length) return alert('Hãy tích chọn ít nhất 1 nhân sự trong bảng trước.');
  exportFullXlsx(false, sel, sel.length === 1 ? sel[0].hoTen : 'NhomChon');
}

function openSelectedHrCvCanvas() {
  const sel = getSelectedHrRecordsList();
  if (!sel.length) return alert('Hãy tích chọn ít nhất 1 nhân sự trong bảng trước.');
  openCvCanvasPreviewModal(sel, sel.length === 1 ? sel[0].hoTen : 'NhomChon');
}

function exportSelectedHrDocx() {
  const sel = getSelectedHrRecordsList();
  if (!sel.length) return alert('Hãy tích chọn ít nhất 1 nhân sự trong bảng trước.');
  exportTrainingDocx(sel, sel.length === 1 ? sel[0].hoTen : 'NhomChon');
}

function exportHrGroupJson(targetList, scopeLabel = '') {
  if (!targetList || !targetList.length) return alert('Không có hồ sơ để xuất.');
  const dateTag = new Date().toISOString().slice(0, 10);
  const cleanTag = scopeLabel ? '_' + norm(scopeLabel).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') : '';
  const payload = {
    type: 'chkn_hr_subset_v1',
    version: 3,
    exportedAt: new Date().toISOString(),
    scope: scopeLabel || `${targetList.length} CBCNV`,
    lastSheetTitle,
    subjectCatalog,
    records: targetList
  };
  const fname = targetList.length === 1
    ? `HoSo_CaNhan_${extractCleanMnv(targetList[0].mnv)}_${norm(targetList[0].hoTen).replace(/\s+/g, '_')}_${dateTag}.json`
    : `HoSo_CHKN${cleanTag}_${targetList.length}_CBCNV_${dateTag}.json`;
  triggerJsonDownload(payload, fname);
  if (typeof showToast === 'function') showToast(`Đã xuất gói JSON (${targetList.length} hồ sơ)`);
}

function openHrExportCenterModal(defaultScope = 'auto') {
  const hasRecords = records.length > 0;
  const hasStaff = typeof state !== 'undefined' && Array.isArray(state.staff) && state.staff.length > 0;
  if (!hasRecords) {
    openModal(
      '📤 Trung tâm Xuất Hồ sơ & Quản trị Dữ liệu',
      hasStaff
        ? `<div class="msg warn small">Bảng Hồ sơ đào tạo (Tab 5) hiện đang trống, nhưng phân hệ Lịch trực (Tab 1) đang có <b>${state.staff.filter(p => p.active).length} nhân sự</b>.<br>Bấm nút bên dưới để tự đồng bộ sang Tab 5 rồi chọn xuất file cho 1 người, 1 nhóm hoặc cả ${state.staff.filter(p => p.active).length} người!</div>`
        : `<div class="msg warn small">Chưa có dữ liệu nhân sự nào. Hãy nạp file Excel/Word ở Tab 5 hoặc nạp danh sách nhân sự ở Tab 1 trước.</div>`,
      hasStaff
        ? `<button type="button" class="btn" onclick="closeModal()">Đóng</button><button type="button" class="btn primary" id="btnAutoSyncThenExport">🔄 Đồng bộ từ Tab 1 &amp; Mở xuất file</button>`
        : `<button type="button" class="btn" onclick="closeModal()">Đóng</button>`
    );
    const btnSync = document.getElementById('btnAutoSyncThenExport');
    if (btnSync) {
      btnSync.onclick = async () => {
        await syncScheduleStaffToRecords();
        closeModal();
        if (records.length) openHrExportCenterModal(defaultScope);
      };
    }
    return;
  }

  const selList = getSelectedHrRecordsList();
  const visList = getFilteredHrRecords();
  let initScope = defaultScope;
  if (initScope === 'auto') {
    if (selList.length > 0) initScope = 'selected';
    else if (visList.length > 0 && visList.length < records.length) initScope = 'filtered';
    else initScope = 'all';
  }

  const personOpts = records
    .slice()
    .sort((a, b) => (a.hoTen || '').localeCompare(b.hoTen || '', 'vi'))
    .map(r => `<option value="${esc(r.mnv)}">${esc(r.hoTen)} (${esc(extractCleanMnv(r.mnv))}${r.toTruc ? ' · ' + esc(r.toTruc) : ''})</option>`)
    .join('');

  openModal(
    '📤 Trung tâm Xuất Hồ sơ & CV Chuyên nghiệp',
    `<p class="small muted" style="margin-top:0">Tất cả file xuất đều dùng <b>font Times New Roman</b>, căn trang <b>A4 ngay ngắn</b> cho <b>1 cá nhân</b>, <b>1 tổ</b>, <b>nhóm chọn/lọc</b> hoặc <b>toàn đội ${records.length} người</b>.</p>
     <div style="display:flex;flex-direction:column;gap:10px">
       <label class="fld">1. Chọn phạm vi nhân sự cần xuất
         <select id="hrExpScope">
           <option value="all"${initScope === 'all' ? ' selected' : ''}>👥 Toàn đội (${records.length} nhân sự)</option>
           <option value="selected"${initScope === 'selected' ? ' selected' : ''}${selList.length ? '' : ' disabled'}>☑️ Nhóm đang tích chọn (${selList.length} nhân sự)</option>
           <option value="filtered"${initScope === 'filtered' ? ' selected' : ''}>🔎 Danh sách đang lọc trên bảng (${visList.length} nhân sự)</option>
           <option value="team"${initScope === 'team' ? ' selected' : ''}>🗂️ Xuất riêng theo từng Tổ trực</option>
           <option value="single"${initScope === 'single' ? ' selected' : ''}>👤 Xuất riêng 1 cá nhân cụ thể</option>
         </select>
       </label>
       <label class="fld" id="hrExpTeamWrap" style="display:none">Chọn Tổ trực
         <select id="hrExpTeamSel">
           <option value="1">Tổ 1</option>
           <option value="2">Tổ 2</option>
           <option value="3">Tổ 3</option>
           <option value="4">Tổ 4</option>
           <option value="5">Hành chính (HC)</option>
           <option value="0">Chưa phân tổ</option>
         </select>
       </label>
       <label class="fld" id="hrExpSingleWrap" style="display:none">Chọn cá nhân
         <select id="hrExpSingleSel">${personOpts}</select>
       </label>
       <div class="msg info small" id="hrExpPreview"></div>
       <div class="export-choice-grid" style="margin-top:2px">
         <button type="button" class="export-choice-btn primary" id="btnRunHrExpCvCanvas">
           <span class="ec-ico">🖼️</span>
           <span><b>Xem &amp; Xuất CV Canvas Chuyên nghiệp (PNG / ZIP / In PDF A4)</b><br><span class="small" style="opacity:.94">Bố cục như CV thực thụ · Times New Roman · Ảnh thẻ 3×4 · Thẻ KPI &amp; bảng màu trạng thái · Khít 1 trang A4</span></span>
         </button>
         <button type="button" class="export-choice-btn" id="btnRunHrExpDocx">
           <span class="ec-ico">📄</span>
           <span><b>Xuất Word CV Hồ sơ Đào tạo (.docx)</b><br><span class="small muted">Times New Roman toàn bộ · Banner CV + Ảnh 3×4 + KPI + Bảng màu · Đúng 1 trang A4/người</span></span>
         </button>
         <button type="button" class="export-choice-btn" id="btnRunHrExpXlsx">
           <span class="ec-ico">📊</span>
           <span><b>Xuất Excel Quản trị 4 Sheet (.xlsx)</b><br><span class="small muted">Times New Roman · Header xanh đậm + Ma trận ngang tô màu trạng thái + Khóa dòng tiêu đề + A4 ngang</span></span>
         </button>
         <button type="button" class="export-choice-btn" id="btnRunHrExpJson">
           <span class="ec-ico">💾</span>
           <span><b>Xuất gói dữ liệu JSON riêng (.json)</b><br><span class="small muted">Bàn giao hoặc sao lưu riêng dữ liệu của cá nhân / nhóm đã chọn</span></span>
         </button>
       </div>
     </div>`,
    `<button type="button" class="btn" onclick="closeModal()">Đóng</button>`
  );

  const resolveExportTarget = () => {
    const scope = document.getElementById('hrExpScope')?.value || 'all';
    if (scope === 'selected') return { list: selList, label: selList.length === 1 ? selList[0].hoTen : 'NhomChon' };
    if (scope === 'filtered') return { list: visList, label: 'NhomLoc' };
    if (scope === 'team') {
      const tn = Number(document.getElementById('hrExpTeamSel')?.value || 0);
      const list = records.filter(r => enrichRecordWithStaffMeta(r).teamNum === tn);
      const lbl = tn === 5 ? 'HanhChinh' : (tn >= 1 && tn <= 4 ? `To_${tn}` : 'ChuaPhanTo');
      return { list, label: lbl };
    }
    if (scope === 'single') {
      const mnv = document.getElementById('hrExpSingleSel')?.value || '';
      const hit = records.find(r => r.mnv === mnv);
      return { list: hit ? [hit] : [], label: hit ? hit.hoTen : '' };
    }
    return { list: records, label: 'ToanDoi' };
  };

  const refreshExpPreview = () => {
    const scope = document.getElementById('hrExpScope')?.value || 'all';
    const tw = document.getElementById('hrExpTeamWrap');
    const sw = document.getElementById('hrExpSingleWrap');
    if (tw) tw.style.display = scope === 'team' ? '' : 'none';
    if (sw) sw.style.display = scope === 'single' ? '' : 'none';
    const { list } = resolveExportTarget();
    const pv = document.getElementById('hrExpPreview');
    const empty = list.length === 0;
    if (pv) {
      if (empty) {
        pv.className = 'msg warn small';
        pv.textContent = '⚠️ Nhóm đang chọn hiện có 0 nhân sự.';
      } else {
        const names = list.slice(0, 6).map(r => r.hoTen).join(', ') + (list.length > 6 ? `, … (+${list.length - 6} người)` : '');
        pv.className = 'msg ok small';
        pv.innerHTML = `Sẵn sàng xuất <b>${list.length} nhân sự</b>: ${esc(names)}`;
      }
    }
    ['btnRunHrExpCvCanvas', 'btnRunHrExpXlsx', 'btnRunHrExpDocx', 'btnRunHrExpJson'].forEach(id => {
      const b = document.getElementById(id);
      if (b) b.disabled = empty;
    });
  };

  document.getElementById('hrExpScope')?.addEventListener('change', refreshExpPreview);
  document.getElementById('hrExpTeamSel')?.addEventListener('change', refreshExpPreview);
  document.getElementById('hrExpSingleSel')?.addEventListener('change', refreshExpPreview);
  refreshExpPreview();

  document.getElementById('btnRunHrExpCvCanvas').onclick = () => {
    const { list, label } = resolveExportTarget();
    closeModal();
    openCvCanvasPreviewModal(list, label);
  };
  document.getElementById('btnRunHrExpXlsx').onclick = async () => {
    const { list, label } = resolveExportTarget();
    closeModal();
    await exportFullXlsx(false, list, label);
  };
  document.getElementById('btnRunHrExpDocx').onclick = async () => {
    const { list, label } = resolveExportTarget();
    closeModal();
    await exportTrainingDocx(list, label);
  };
  document.getElementById('btnRunHrExpJson').onclick = () => {
    const { list, label } = resolveExportTarget();
    closeModal();
    exportHrGroupJson(list, label);
  };
}

