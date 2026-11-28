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

function renderOcrMatchesTable() {
  const tbody = document.getElementById('ocrMatchesBody');
  if (!records.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--warn);padding:20px;">Văn bản Tiếng Việt đã được quét xong! Hãy bấm <strong>"Xem văn bản Tiếng Việt quét được &amp; Xoay trang"</strong> ở trên để kiểm tra nội dung, hoặc sang <strong>Tab 5</strong> nạp danh sách 37 CBCNV để hệ thống tự động lọc tên.</td></tr>';
    return;
  }
  if (!currentOcrMatches.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--danger);padding:20px;">Không tìm thấy tên CBCNV Đội CHKN nào trong văn bản này. Hãy bấm <strong>"Xem văn bản Tiếng Việt quét được &amp; Xoay trang"</strong> để kiểm tra hoặc dùng ô "Bổ sung thủ công" phía trên.</td></tr>';
    return;
  }
  tbody.innerHTML = currentOcrMatches.map((m, idx) => `
    <tr>
      <td><input type="checkbox" class="ocr-row-chk" data-idx="${idx}" ${m.checked ? 'checked' : ''} /></td>
      <td class="mono">Tr.${m.page}</td>
      <td class="mono">${m.mnv}</td>
      <td><strong>${m.hoTen}</strong><br><span style="font-size:0.75rem;color:var(--muted);">${m.chucVu || ''}</span></td>
      <td><span class="pill ${m.tier <= 2 ? 'valid' : 'soon'}">${m.confidence}</span></td>
      <td><input type="text" class="ocr-row-code" data-idx="${idx}" value="${m.code.replace(/"/g, '&quot;')}" placeholder="Nhập/sửa mã khóa học..." style="width:100%;padding:5px 8px;" /></td>
      <td style="font-size:0.76rem;color:var(--muted);max-width:340px;">${m.rawLine}</td>
    </tr>
  `).join('');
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

  records = records.map(r => {
    const shaped = ensureRecordShape(r);
    if (matchedMap.has(shaped.mnv)) {
      const item = matchedMap.get(shaped.mnv);
      const canCu = item.code ? `${decision} (Mã: ${item.code})` : (decision || 'Đã hoàn thành');
      const tIdx = shaped.trainings.findIndex(t => t.stt === targetSub.stt);
      if (tIdx >= 0) {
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

    let totalParsed = 0, added = 0, updated = 0;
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
        let keyMnv = cleanM;
        if (!keyMnv && normN && mnvByNormName.has(normN)) keyMnv = mnvByNormName.get(normN);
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
    if (typeof showToast === 'function') {
      const trToast = totalTrainingCells ? ` & đọc ${totalTrainingCells} lượt môn đào tạo` : '';
      showToast(`Đã nạp ${totalParsed} nhân sự${trToast} (${layerCounts.size} tầng)!`);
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
  const xlsxLib = await ensureLib('XLSX');
  if (!xlsxLib) return alert('Chưa tải được thư viện XLSX.');
  const wb = xlsxLib.utils.book_new();

  const dynamicExtraKeys = [];
  targetList.forEach(r => {
    Object.keys(r.extraFields || {}).forEach(k => {
      if (k && !dynamicExtraKeys.includes(k)) dynamicExtraKeys.push(k);
    });
  });

  const scopeSuffix = scopeLabel ? ` — ${scopeLabel.toUpperCase()}` : '';
  const titleRow = [`${lastSheetTitle}${scopeSuffix} (${targetList.length} CBCNV)`];
  const headers = [
    ...BASE_COLUMNS.map(c => c.header),
    'Tầng / Khối', 'Trạm trực', 'Tổ trực', 'ATVSV',
    'Môn Đạt', 'Sắp hết hạn', 'Quá hạn', 'Chưa ĐT',
    ...dynamicExtraKeys
  ];
  const dataRows = targetList.map((rawRec, idx) => {
    const r = ensureRecordShape(rawRec);
    const meta = enrichRecordWithStaffMeta(r);
    const st = summarizeTrainingStats(r);
    return [
      idx + 1, extractCleanMnv(r.mnv), r.hoTen || '', r.ngaySinh || '', r.noiO || '',
      r.queQuan || '', r.chucVu || '', r.donVi || '', normalizeCccd(r.cccd),
      r.ngayCap || '', r.sdt || '', r.email || '',
      r.sectionGroup || meta.toTruc || '', meta.station || '', meta.toTruc || '', meta.atv,
      st.valid, st.soon, st.expired, st.untrained,
      ...dynamicExtraKeys.map(k => (r.extraFields && r.extraFields[k]) ? r.extraFields[k] : '')
    ];
  });
  const ws1 = xlsxLib.utils.aoa_to_sheet([titleRow, headers, ...dataRows]);
  const range1 = xlsxLib.utils.decode_range(ws1['!ref']);
  for (let R = 2; R <= range1.e.r; R++) {
    [1, 8, 10].forEach(C => {
      const addr = xlsxLib.utils.encode_cell({ r: R, c: C });
      if (ws1[addr]) { ws1[addr].t = 's'; ws1[addr].z = '@'; }
    });
  }
  ws1['!cols'] = [
    { wch: 5 }, { wch: 11 }, { wch: 24 }, { wch: 12 }, { wch: 26 },
    { wch: 20 }, { wch: 24 }, { wch: 18 }, { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 22 },
    { wch: 14 }, { wch: 10 }, { wch: 11 }, { wch: 8 },
    { wch: 9 }, { wch: 11 }, { wch: 9 }, { wch: 9 }
  ];
  xlsxLib.utils.book_append_sheet(wb, ws1, 'NhanSu');

  // Sheet 2: Ma trận đào tạo theo hàng ngang (1 người = 1 dòng × toàn bộ chuyên đề) — trực quan cho quản trị 37 người / 1 nhóm
  const matrixHeaders = [
    'STT', 'MNV', 'Họ và tên', 'Tổ trực', 'Chức vụ', 'Còn hạn', 'Sắp hạn', 'Quá hạn',
    ...subjectCatalog.map(s => `${s.stt}. ${shortSubjectLabel(s.name, s.stt)}`)
  ];
  const matrixRows = targetList.map((rawRec, idx) => {
    const r = ensureRecordShape(rawRec);
    const meta = enrichRecordWithStaffMeta(r);
    const st = summarizeTrainingStats(r);
    const trMap = new Map((r.trainings || []).map(t => [Number(t.stt), t]));
    return [
      idx + 1, extractCleanMnv(r.mnv), r.hoTen || '', meta.toTruc || '', r.chucVu || '',
      st.valid, st.soon, st.expired,
      ...subjectCatalog.map(s => {
        const t = trMap.get(Number(s.stt)) || { stt: s.stt, chuyenDe: s.name, namHoc: '', daoTaoLai: '', canCu: '' };
        return formatMatrixCellForTraining(t);
      })
    ];
  });
  const wsMatrix = xlsxLib.utils.aoa_to_sheet([
    [`MA TRẬN THEO DÕI ĐÀO TẠO ĐỊNH KỲ${scopeSuffix} (${targetList.length} CBCNV)`],
    matrixHeaders,
    ...matrixRows
  ]);
  wsMatrix['!cols'] = [
    { wch: 5 }, { wch: 11 }, { wch: 24 }, { wch: 11 }, { wch: 22 }, { wch: 9 }, { wch: 9 }, { wch: 9 },
    ...subjectCatalog.map(() => ({ wch: 18 }))
  ];
  xlsxLib.utils.book_append_sheet(wb, wsMatrix, 'MaTran_DaoTao');

  const ws2Data = [
    ['MNV', 'Họ và tên', 'Tổ trực', 'Nơi sinh', 'Trình độ chuyên môn', 'Giấy phép KTVHTB', 'Ngoại ngữ / Tin học'],
    ...targetList.map(rawRec => {
      const r = ensureRecordShape(rawRec);
      const meta = enrichRecordWithStaffMeta(r);
      return [extractCleanMnv(r.mnv), r.hoTen || '', meta.toTruc || '', r.noiSinh || '', r.trinhDoChuyenMon || '', r.giayPhepKTVHTB || '', r.ngoaiNguTinHoc || ''];
    })
  ];
  xlsxLib.utils.book_append_sheet(wb, xlsxLib.utils.aoa_to_sheet(ws2Data), 'NangDinh_KTVHTB');

  const ws3Data = [['MNV', 'Họ và tên', 'Tổ trực', 'STT_Mon', 'Chuyên đề / Môn học', 'Năm học', 'Đào tạo lại', 'Số Quyết định & Mã khóa học']];
  targetList.forEach(rawRec => {
    const r = ensureRecordShape(rawRec);
    const meta = enrichRecordWithStaffMeta(r);
    (r.trainings || []).forEach(t => {
      ws3Data.push([extractCleanMnv(r.mnv), r.hoTen || '', meta.toTruc || '', t.stt, t.chuyenDe, t.namHoc, t.daoTaoLai, t.canCu]);
    });
  });
  xlsxLib.utils.book_append_sheet(wb, xlsxLib.utils.aoa_to_sheet(ws3Data), 'DaoTao_ChiTiet');

  const dateTag = new Date().toISOString().slice(0, 10);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const cleanTag = scopeLabel ? '_' + norm(scopeLabel).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') : '';
  let fname = '';
  if (isBackup) fname = `Backup_CHKN_${stamp}.xlsx`;
  else if (targetList.length === 1) fname = `HoSo_QuanTri_${extractCleanMnv(targetList[0].mnv)}_${norm(targetList[0].hoTen).replace(/\s+/g, '_')}.xlsx`;
  else fname = `HoSo_QuanTri_CHKN${cleanTag}_${targetList.length}_CBCNV_${dateTag}.xlsx`;

  const outArr = xlsxLib.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([outArr], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  downloadBlob(blob, fname, 'hrExport');
  if (!isBackup) markSynced(`Đã xuất Excel 4 Sheet (${targetList.length} người · ${new Date().toLocaleTimeString('vi-VN')})`);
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

async function exportTrainingDocx(targetList, scopeLabel = '') {
  if (!targetList || !targetList.length) return alert('Không có hồ sơ để xuất.');
  let zipLib = null;
  try { zipLib = await ensureLib('JSZip'); } catch (_) { zipLib = null; }
  const usePureZip = !zipLib;
  if (usePureZip && typeof writeZip !== 'function') {
    return alert('Chưa tải được thư viện tạo file Word.');
  }

  const zip = usePureZip ? null : new zipLib();
  const pureEntries = usePureZip ? new Map() : null;
  const encUtf8 = new TextEncoder();
  const addZipText = (p, txt) => {
    if (usePureZip) pureEntries.set(p, { name: p, method: 0, raw: encUtf8.encode(txt) });
    else zip.file(p, txt);
  };
  const addZipBase64 = (p, b64) => {
    if (usePureZip) pureEntries.set(p, { name: p, method: 0, raw: base64ToUint8(b64) });
    else zip.file(p, b64, { base64: true });
  };

  const today = new Date();
  const dd = String(today.getDate()).padStart(2, '0');
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const yyyy = today.getFullYear();

  const relEntries = [];
  let mediaCounter = 1;
  let bodyXml = '';

  for (let idx = 0; idx < targetList.length; idx++) {
    const r = ensureRecordShape(targetList[idx]);
    const meta = enrichRecordWithStaffMeta(r);
    let imgRelId = '';
    if (r.avatar && r.avatar.startsWith('data:image/')) {
      const base64Data = r.avatar.split(',')[1];
      const mediaName = `image${mediaCounter}.jpg`;
      imgRelId = `rIdImg${mediaCounter}`;
      addZipBase64(`word/media/${mediaName}`, base64Data);
      relEntries.push(`<Relationship Id="${imgRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${mediaName}"/>`);
      mediaCounter++;
    }

    const avatarCellXml = imgRelId
      ? `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1028700" cy="1371600"/><wp:docPr id="${idx + 1}" name="Avatar_${idx + 1}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="Avatar"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${imgRelId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1028700" cy="1371600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
      : `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>ẢNH THẺ 3 x 4 cm</w:t></w:r></w:p>`;

    const infoLines = [
      ['Họ và tên:', (r.hoTen || '').toUpperCase()],
      ['Mã nhân viên:', extractCleanMnv(r.mnv)],
      ['Ngày sinh:', r.ngaySinh || ''],
      ['Nơi sinh:', r.noiSinh || r.queQuan || ''],
      ['Chức danh công tác:', `${r.chucVu || ''}${meta.toTruc ? ' (' + meta.toTruc + (meta.atv ? ' · ATVSV' : '') + ')' : ''}`],
      ['Trình độ chuyên môn:', r.trinhDoChuyenMon || ''],
      ['Giấy phép, năng định KTVHTB:', r.giayPhepKTVHTB || 'Chức danh này không cần giấy phép KTVHTB'],
      ['Trình độ ngoại ngữ / Tin học:', r.ngoaiNguTinHoc || '']
    ];

    const infoParasXml = infoLines.map(([k, v]) =>
      `<w:p><w:pPr><w:spacing w:after="40"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">• ${escXml(k)} </w:t></w:r><w:r><w:t>${escXml(v)}</w:t></w:r></w:p>`
    ).join('');

    const trainingRowsXml = (r.trainings || []).map(t => `
      <w:tr>
        <w:tc><w:tcPr><w:tcW w:w="650" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>${t.stt}</w:t></w:r></w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="3100" w:type="dxa"/></w:tcPr><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${escXml(t.chuyenDe)}</w:t></w:r></w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="1200" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>${escXml(t.namHoc)}</w:t></w:r></w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="1450" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>${escXml(t.daoTaoLai)}</w:t></w:r></w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="3400" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${escXml(t.canCu)}</w:t></w:r></w:p></w:tc>
      </w:tr>
    `).join('');

    bodyXml += `
      <w:tbl><w:tblPr><w:tblW w:w="9800" w:type="dxa"/></w:tblPr><w:tr>
        <w:tc><w:tcPr><w:tcW w:w="4600" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>TRUNG TÂM ĐIỀU HÀNH SÂN BAY ĐÀ NẴNG</w:t></w:r></w:p><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>ĐỘI CỨU HỎA KHẨN NGUY</w:t></w:r></w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="5200" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</w:t></w:r></w:p><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Độc lập - Tự do - Hạnh phúc</w:t></w:r></w:p></w:tc>
      </w:tr></w:tbl>
      <w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="120"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t>HỒ SƠ THEO DÕI ĐÀO TẠO &amp; NĂNG ĐỊNH CHUYÊN MÔN</w:t></w:r></w:p>
      <w:tbl><w:tblPr><w:tblW w:w="9800" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>
        <w:tr><w:tc><w:tcPr><w:tcW w:w="2200" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${avatarCellXml}</w:tc><w:tc><w:tcPr><w:tcW w:w="7600" w:type="dxa"/></w:tcPr>${infoParasXml}</w:tc></w:tr>
      </w:tbl>
      <w:p><w:pPr><w:spacing w:before="140" w:after="80"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>I. KẾT QUẢ ĐÀO TẠO, HUẤN LUYỆN ĐỊNH KỲ VÀ NĂNG ĐỊNH</w:t></w:r></w:p>
      <w:tbl><w:tblPr><w:tblW w:w="9800" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>
        <w:tr>
          <w:tc><w:tcPr><w:tcW w:w="650" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>STT</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="3100" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Chuyên đề / Môn học huấn luyện</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="1200" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Năm học</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="1450" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Đào tạo lại</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="3400" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Số Quyết định / Căn cứ pháp lý &amp; Mã khóa học</w:t></w:r></w:p></w:tc>
        </w:tr>
        ${trainingRowsXml}
      </w:tbl>
      <w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="120"/></w:pPr><w:r><w:rPr><w:i/></w:rPr><w:t>Đà Nẵng, ngày ${dd} tháng ${mm} năm ${yyyy}</w:t></w:r></w:p>
      <w:tbl><w:tblPr><w:tblW w:w="9800" w:type="dxa"/></w:tblPr><w:tr>
        <w:tc><w:tcPr><w:tcW w:w="4900" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>NGƯỜI KHAI HỒ SƠ</w:t></w:r></w:p><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:i/></w:rPr><w:t>(Ký và ghi rõ họ tên)</w:t></w:r></w:p><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="480"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>${escXml(r.hoTen)}</w:t></w:r></w:p></w:tc>
        <w:tc><w:tcPr><w:tcW w:w="4900" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>ĐỘI TRƯỞNG ĐỘI CỨU HỎA KHẨN NGUY</w:t></w:r></w:p><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:i/></w:rPr><w:t>(Ký, ghi rõ họ tên và xác nhận)</w:t></w:r></w:p><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="480"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Nguyễn Thanh Quý</w:t></w:r></w:p></w:tc>
      </w:tr></w:tbl>
      ${idx < targetList.length - 1 ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : ''}
    `;
  }

  addZipText('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/contenttypes"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  addZipText('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  addZipText('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relEntries.join('\n')}</Relationships>`);
  addZipText('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${bodyXml}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>`);

  const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const rawBlob = usePureZip
    ? new Blob([writeZip(pureEntries)], { type: docxMime })
    : await zip.generateAsync({ type: 'blob', mimeType: docxMime });
  const cleanTag = scopeLabel ? '_' + norm(scopeLabel).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') : '';
  const fname = targetList.length === 1
    ? `HoSo_DaoTao_${extractCleanMnv(targetList[0].mnv)}_${norm(targetList[0].hoTen).replace(/\s+/g, '_')}.docx`
    : `HO_SO_DAO_TAO${cleanTag}_${targetList.length}_CBCNV_CHKN.docx`;
  downloadBlob(rawBlob, fname, 'hrExport');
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
    '📤 Trung tâm Xuất Hồ sơ & Quản trị Dữ liệu',
    `<p class="small muted" style="margin-top:0">Chọn phạm vi muốn xuất (<b>1 cá nhân</b>, <b>1 tổ</b>, <b>nhóm đang tích chọn/lọc</b> hoặc <b>toàn đội ${records.length} người</b>) rồi chọn định dạng xuất.</p>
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
         <button type="button" class="export-choice-btn primary" id="btnRunHrExpXlsx">
           <span class="ec-ico">📊</span>
           <span><b>Xuất Excel Quản trị 4 Sheet (.xlsx)</b><br><span class="small" style="opacity:.92">Gồm: Tổng hợp nhân sự + <b>Ma trận ngang 12 môn ĐT</b> + Năng định KTVHTB + Chi tiết Quyết định</span></span>
         </button>
         <button type="button" class="export-choice-btn" id="btnRunHrExpDocx">
           <span class="ec-ico">📄</span>
           <span><b>Xuất Word Hồ sơ Đào tạo 3×4 (.docx)</b><br><span class="small muted">Mỗi người 1 trang chuẩn có ảnh thẻ 3×4 &amp; chữ ký xác nhận (chạy cả khi mất mạng)</span></span>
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
    ['btnRunHrExpXlsx', 'btnRunHrExpDocx', 'btnRunHrExpJson'].forEach(id => {
      const b = document.getElementById(id);
      if (b) b.disabled = empty;
    });
  };

  document.getElementById('hrExpScope')?.addEventListener('change', refreshExpPreview);
  document.getElementById('hrExpTeamSel')?.addEventListener('change', refreshExpPreview);
  document.getElementById('hrExpSingleSel')?.addEventListener('change', refreshExpPreview);
  refreshExpPreview();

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

