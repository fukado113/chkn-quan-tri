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

async function recognizeCanvasSimple(canvas) {
  if (!canvas) return { text: '', confidence: 0 };
  const tessLib = typeof ensureLib === 'function' ? await ensureLib('Tesseract') : (typeof Tesseract !== 'undefined' ? Tesseract : null);
  if (!tessLib) return { text: '', confidence: 0 };
  let worker = null;
  try {
    worker = await createVietnameseOcrWorker(tessLib);
    const ret = await worker.recognize(canvas, {}, { blocks: true, text: true, hocr: false, tsv: false });
    const rawJoined = (ret && ret.data) ? reconstructLinesFromBlocks(ret.data) : '';
    const text = postCleanVietnameseOcrText(rawJoined || (ret && ret.data && ret.data.text ? ret.data.text : ''));
    return { text, confidence: Math.round((ret && ret.data && ret.data.confidence) || 0) };
  } finally {
    if (worker) { try { await worker.terminate(); } catch (_) {} }
  }
}

async function runOcrAtAngle(rawCanvas, angleDeg, worker, maxEdge, removeGrid = true) {
  const rotated = rotateCanvas(rawCanvas, angleDeg);
  const workCanvas = maxEdge ? scaleCanvasMaxEdge(rotated, maxEdge) : rotated;
  if (workCanvas !== rotated) {
    rotated.width = 0;
    rotated.height = 0;
  }
  let ret;
  try {
    preprocessVietnamScan(workCanvas, { removeGrid });
    ret = await worker.recognize(workCanvas, {}, { blocks: true, text: true, hocr: false, tsv: false });
  } finally {
    workCanvas.width = 0;
    workCanvas.height = 0;
  }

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
  let pdf = null;

  try {
    updateOcrProgress(2, `Đang mở tệp PDF "${file.name}"...`);
    const arrayBuffer = await file.arrayBuffer();
    pdf = await pdfLib.getDocument({ data: arrayBuffer }).promise;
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
        let ocrRes;
        try {
          ocrRes = await recognizeCanvasSmart(rawCanvas, pageNum, totalPages, tesseractWorker, sessionState, pct);
        } finally {
          rawCanvas.width = 0;
          rawCanvas.height = 0;
        }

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

    const rotatedCount = pagesData.filter(p => p.angle && p.angle !== 0).length;
    updateOcrProgress(
      100,
      `Hoàn tất đọc ${totalPages} trang${rotatedCount ? ` (đã tự động xoay chuẩn ${rotatedCount} trang bảng ngang)` : ''}!`
    );
    analyzeScannedPages(pagesData);
  } catch (err) {
    console.error(err);
    alert('Lỗi khi quét văn bản PDF: ' + err.message);
  } finally {
    if (tesseractWorker) { try { await tesseractWorker.terminate(); } catch (_) {} }
    if (pdf && typeof pdf.destroy === 'function') { try { await pdf.destroy(); } catch (_) {} }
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
  let pdf = null;
  let rawCanvas = null;
  try {
    statusEl.textContent = `Đang xoay Trang ${pageNum} → +${targetAngle}° và đọc lại Tiếng Việt...`;
    const tessLib = await ensureLib('Tesseract');
    if (!tessLib) throw new Error('Chưa tải được thư viện Tesseract.js.');
    worker = await createVietnameseOcrWorker(tessLib);

    if (lastScanSource.type === 'pdf') {
      const pdfLib = await ensureLib('pdfjsLib');
      const buf = await lastScanSource.file.arrayBuffer();
      pdf = await pdfLib.getDocument({ data: buf }).promise;
      const page = await pdf.getPage(pageNum);
      rawCanvas = await renderPdfPageHighDpi(page, 2850);
    } else if (lastScanSource.type === 'images' && lastScanSource.files[pageNum - 1]) {
      rawCanvas = await renderImageFileHighDpi(lastScanSource.files[pageNum - 1]);
    }
    if (!rawCanvas) throw new Error('Không tìm thấy dữ liệu gốc của trang này.');

    const ocrRes = await runOcrAtAngle(rawCanvas, targetAngle, worker, 2850, true);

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
    statusEl.textContent = 'Lỗi: ' + err.message;
  } finally {
    if (rawCanvas) { rawCanvas.width = 0; rawCanvas.height = 0; }
    if (worker) { try { await worker.terminate(); } catch (_) {} }
    if (pdf && typeof pdf.destroy === 'function') { try { await pdf.destroy(); } catch (_) {} }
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

/**
 * Bộ phân tích chuẩn đầu đề Quyết định đào tạo (dùng chung cho Tab 6, Hộp thư Drive & Cổng Nạp 360°).
 */
function parseTrainingDecisionHeader(headerText, opts = {}) {
  const full = String(headerText || '');
  const preCanCu = full.split(/\bCăn\s+cứ\b/i)[0] || full;

  const qdRegex = /(?:Số|SỐ|kèm theo Quyết định số)\s*[:\.]?\s*(\d{1,6}\s*\/\s*(?:QĐ|QD|GCN|TB)[0-9A-ZĐ\/\-]*)/i;
  const qdMatch = preCanCu.match(qdRegex) || full.match(qdRegex);
  const cleanQdCode = qdMatch ? qdMatch[1].replace(/\s+/g, '') : '';

  const fullDateRegex = /ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(20\d{2})/i;
  const slashDateRegex = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/;
  const dateMatch = preCanCu.match(fullDateRegex) || preCanCu.match(slashDateRegex)
    || full.match(/\(Kèm theo[^\n]*?ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(20\d{2})/i)
    || (opts.allowBodyDateFallback ? full.match(fullDateRegex) : null);

  let signDate = '';
  let signYear = '';
  if (dateMatch) {
    signDate = `${String(dateMatch[1]).padStart(2, '0')}/${String(dateMatch[2]).padStart(2, '0')}/${dateMatch[3]}`;
    signYear = String(dateMatch[3]);
  } else {
    const headerYearMatch = preCanCu.match(/năm\s+(20\d{2})/i) || full.match(/năm\s+(20\d{2})/i);
    signYear = headerYearMatch ? headerYearMatch[1] : String(new Date().getFullYear());
  }

  let decisionStr = '';
  if (cleanQdCode) decisionStr = signDate ? `${cleanQdCode} ngày ${signDate}` : cleanQdCode;
  else if (signDate) decisionStr = `Quyết định ngày ${signDate}`;

  let detectedCourseName = '';
  const multiLineVv = preCanCu.match(/(?:V\/v|Về việc)\s+([\s\S]{12,320}?)(?=\n\s*(?:GIÁM ĐỐC|TỔNG GIÁM ĐỐC|CHỦ TỊCH|CĂN CỨ|QUYẾT ĐỊNH)|\n\n|$)/i);
  if (multiLineVv) {
    detectedCourseName = multiLineVv[1].replace(/\s+/g, ' ').trim()
      .replace(/^công nhận kết quả\s+(?:khóa học|lớp học|huấn luyện|đào tạo)?\s*/i, '')
      .replace(/\s+cho cán bộ,\s*nhân viên[\s\S]*$/i, '')
      .trim();
    if (detectedCourseName) {
      detectedCourseName = detectedCourseName.charAt(0).toUpperCase() + detectedCourseName.slice(1);
    }
  }
  if (!detectedCourseName && opts.allowFallbackCourseTitle !== false) {
    const fallbackPatterns = [
      /(?:BẢNG ĐIỂM|DANH SÁCH)\s+(?:KHÓA HỌC|LỚP HỌC)?\s*([^\n\(]{10,160})/i,
      /(?:khóa huấn luyện|khóa học|lớp huấn luyện|chuyên đề)\s*[:\-]?\s*([^\n\.]{10,150})/i
    ];
    for (const pat of fallbackPatterns) {
      const m = full.match(pat);
      if (m) {
        detectedCourseName = (m[1] || m[0]).replace(/\s+/g, ' ').trim();
        break;
      }
    }
  }

  let explicitRetrain = '';
  const retrainMatch = full.match(/(?:thời hạn huấn luyện[^\n:]*|đào tạo lại[^\n:]*|hiệu lực đến)\s*:\s*(?:trước\s+)?(?:tháng\s+|ngày\s+)?(\d{1,2}\/\d{1,2}\/20\d{2}|\d{1,2}\/20\d{2}|20\d{2})/i);
  if (retrainMatch) explicitRetrain = retrainMatch[1].trim();

  return { preCanCu, cleanQdCode, signDate, signYear, decisionStr, detectedCourseName, explicitRetrain };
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
  const parsedHdr = parseTrainingDecisionHeader(headerText);
  const { preCanCu, signDate, signYear, decisionStr, detectedCourseName, explicitRetrain } = parsedHdr;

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

  const nextSttPreview = subjectCatalog.reduce((m, s) => Math.max(m, Number(s.stt) || 0), 0) + 1;
  const modeSel = document.getElementById('ocrCourseMode');
  modeSel.innerHTML = `<option value="new">+ TẠO CHUYÊN ĐỀ MỚI (STT ${nextSttPreview} — Tự thêm cho cả ${records.length || 37} người)</option>` +
    subjectCatalog.map(s => `<option value="${esc(s.stt)}">Cập nhật vào chuyên đề có sẵn: ${esc(s.stt)}. ${esc(s.name)}</option>`).join('');

  if (matchedSubject) {
    modeSel.value = String(matchedSubject.stt);
    document.getElementById('courseTypeBadge').textContent = `Khớp chuyên đề STT ${matchedSubject.stt}`;
    document.getElementById('courseTypeBadge').className = 'pill valid';
  } else {
    modeSel.value = 'new';
    document.getElementById('courseTypeBadge').textContent = `KHÓA HỌC MỚI — SẼ TẠO STT ${nextSttPreview}`;
    document.getElementById('courseTypeBadge').className = 'pill new-tag';
  }

  document.getElementById('ocrNewCourseName').value = detectedCourseName || 'Chuyên đề huấn luyện mới (Nhập tên chuẩn)';
  document.getElementById('ocrYear').value = signYear;
  const decInput = document.getElementById('ocrDecision');
  decInput.value = decisionStr;
  decInput.dataset.signDate = signDate;
  decInput.dataset.explicitRetrain = explicitRetrain || '';
  decInput.dataset.matchedCourseMode = matchedSubject ? String(matchedSubject.stt) : 'new';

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
    ? remaining.map(r => `<option value="${esc(r.mnv)}">${esc(r.mnv)} — ${esc(r.hoTen)} (${esc(r.chucVu || '')})</option>`).join('')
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
  const decEl = document.getElementById('ocrDecision');
  const explicitRetrain = decEl?.dataset.explicitRetrain || '';
  const matchedCourseMode = decEl?.dataset.matchedCourseMode || '';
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

  if (explicitRetrain && (!matchedCourseMode || mode === matchedCourseMode)) {
    document.getElementById('ocrRetrain').value = explicitRetrain;
    return;
  }

  const signDate = decEl?.dataset.signDate || '';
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
      <td class="mono">Tr.${esc(m.page)}</td>
      <td class="mono">${esc(m.mnv)}</td>
      <td><strong>${esc(m.hoTen)}</strong><br><span style="font-size:0.75rem;color:var(--muted);">${esc(m.chucVu || '')}</span></td>
      <td><span class="pill ${m.tier <= 2 ? 'valid' : 'soon'}">${esc(m.confidence)}</span></td>
      <td><input type="text" class="ocr-row-code" data-idx="${idx}" value="${esc(m.code || '')}" placeholder="Nhập/sửa mã khóa học..." style="width:100%;padding:5px 8px;" /></td>
      <td style="font-size:0.76rem;color:var(--muted);max-width:340px;">${esc(m.rawLine || '')}</td>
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
    const newStt = subjectCatalog.reduce((m, s) => Math.max(m, Number(s.stt) || 0), 0) + 1;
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
      const tw = 150, th = 200;
      const canvas = document.createElement('canvas');
      canvas.width = tw;
      canvas.height = th;
      try {
        const ctx = canvas.getContext('2d');
        const iw = img.naturalWidth || img.width || tw;
        const ih = img.naturalHeight || img.height || th;
        const scale = Math.max(tw / iw, th / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        const dx = (tw - dw) / 2;
        const dy = Math.min(0, (th - dh) * 0.25);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, tw, th);
        ctx.drawImage(img, dx, dy, dw, dh);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      } catch (_) {
        resolve(dataUrl);
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

