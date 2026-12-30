/* ==========================================================================
   16. KHO PHƯƠNG TIỆN & THIẾT BỊ PCCC CHKN — PHÂN HỆ CHÍNH THỨC (TAB 10)
       - Giữ nguyên localStorage key (chkn.equipment.sandbox.v1) để bảo toàn
         100% dữ liệu cũ; hỗ trợ đọc cả định dạng mảng lẫn object đồng bộ Drive.
       - Tự động đọc & OCR đa nguồn (Excel .xlsx/.xls/.csv, Word .docx, PDF
         chữ & PDF scan, Ảnh chụp giấy đăng kiểm/biên bản qua Google Drive OCR
         v2.6 + lọc dấu đỏ js/23-ocr-hardening.js, TXT).
       - Trường chuyên biệt cho Xe chữa cháy (Biển số, Hãng/Model, Dung tích,
         Năm SX, Hạn đăng kiểm/kiểm định, Hạn bảo hiểm, Mã TS/Serial, Ghi chú).
       - Xem trước cho phép sửa nhanh Nhóm/Tên/SL/Biển số/Hạn trước khi lưu,
         chống trùng thông minh theo Biển số / Mã TS / tên chuẩn hóa.
   ========================================================================== */
'use strict';

const EQUIP_STORAGE_KEY = 'chkn.equipment.sandbox.v1';

const EQUIP_CATEGORIES = {
  vehicle: { key: 'vehicle', label: 'Xe chữa cháy & Chuyên dùng', short: 'Xe chữa cháy', icon: '🚒' },
  water: { key: 'water', label: 'Bể nước & Trụ nước khu vực', short: 'Bể & Trụ nước', icon: '💧' },
  extinguisher: { key: 'extinguisher', label: 'Bình chữa cháy & SCBA', short: 'Bình & SCBA', icon: '🧯' },
  gear: { key: 'gear', label: 'Thiết bị cứu nạn & Bảo hộ', short: 'Thiết bị & Bảo hộ', icon: '🧰' }
};

let equipItems = [];
let equipFilterCat = 'all';
let equipFilterAlert = 'all'; // all | warn
let equipSearchText = '';
let equipPendingImport = [];
let equipPendingFiles = [];
let equipPendingMeta = []; // ghi nhận nguồn đọc (OCR / Bảng / Text)
let equipEditingId = '';

function eqNorm(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function eqClean(s) {
  return String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function eqNormPlate(s) {
  return eqClean(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normalizeEquipItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = eqClean(raw.name);
  if (!name) return null;
  return {
    id: raw.id || ('eq_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
    name,
    category: EQUIP_CATEGORIES[raw.category] ? raw.category : classifyEquipCategory(`${raw.category || ''} ${name} ${raw.specsShort || raw.spec || ''}`),
    qty: Number.isFinite(Number(raw.qty)) && Number(raw.qty) >= 0 ? Number(raw.qty) : 1,
    unit: eqClean(raw.unit) || 'cái',
    location: eqClean(raw.location),
    plateNo: eqClean(raw.plateNo),
    assetCode: eqClean(raw.assetCode),
    brandModel: eqClean(raw.brandModel),
    capacity: eqClean(raw.capacity),
    year: eqClean(raw.year),
    expiry: eqClean(raw.expiry),
    insuranceExpiry: eqClean(raw.insuranceExpiry),
    statusText: eqClean(raw.statusText || raw.status) || 'Sẵn sàng',
    specsShort: eqClean(raw.specsShort || raw.spec),
    note: eqClean(raw.note),
    sourceFile: eqClean(raw.sourceFile),
    updatedAt: raw.updatedAt || ''
  };
}

function loadEquipItems() {
  try {
    const raw = JSON.parse(localStorage.getItem(EQUIP_STORAGE_KEY) || '[]');
    const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.items) ? raw.items : []);
    equipItems = arr.map(normalizeEquipItem).filter(Boolean);
  } catch (_) {
    equipItems = [];
  }
}

function saveEquipItems() {
  try {
    const payload = {
      version: 1,
      updatedAt: new Date().toISOString(),
      items: equipItems
    };
    localStorage.setItem(EQUIP_STORAGE_KEY, JSON.stringify(payload));
  } catch (e) {
    if (typeof showToast === 'function') showToast('⚠️ Không lưu được dữ liệu Kho thiết bị: ' + (e.message || e), 'err');
  }
  updateEquipTabBadge();
}

function updateEquipTabBadge() {
  const b = document.getElementById('bdgEquip');
  if (!b) return;
  const alerts = getEquipAlertSummary();
  b.textContent = alerts.total > 0 ? `${equipItems.length} · ${alerts.total}!` : `${equipItems.length} mục`;
}

function classifyEquipCategory(text) {
  const n = eqNorm(text);
  if (/(xe\s*chua\s*chay|xe\s*cuu\s*hoa|xe\s*bon|xe\s*chi\s*huy|xe\s*cuu\s*nan|rosenbauer|panther|titan|oshkosh|morita|iveco|kamaz|bom\s*chua\s*chay\s*di\s*dong|o\s*to\s*chua\s*chay|dang\s*kiem)/.test(n)) {
    return 'vehicle';
  }
  if (/(be\s*nuoc|tru\s*nuoc|hong\s*nuoc|tram\s*bom|nguon\s*nuoc|du\s*tru\s*nuoc|be\s*chua\s*nuoc|be\s*pccc|tru\s*cuu\s*hoa|ho\s*chua\s*nuoc)/.test(n)) {
    return 'water';
  }
  if (/(binh\s*chua\s*chay|binh\s*bot|binh\s*co2|binh\s*khi|scba|khi\s*tho|mat\s*na\s*phong\s*doc|mfz|mt3|mt5|mfzl|binh\s*foam|binh\s*cau)/.test(n)) {
    return 'extinguisher';
  }
  return 'gear';
}

function parseEquipQty(val) {
  const s = String(val ?? '').replace(/,/g, '.');
  const m = s.match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : 1;
}

function parseEquipVolumeM3(text) {
  const s = String(text || '').replace(/,/g, '.');
  const m3 = s.match(/(\d+(?:\.\d+)?)\s*(?:m3|m³|met\s*khoi|khối)/i);
  if (m3) return Number(m3[1]);
  const lit = s.match(/(\d+(?:\.\d+)?)\s*(?:lít|lit|\bl\b)/i);
  if (lit) return Number(lit[1]) / 1000;
  return 0;
}

function evaluateEquipExpiry(expiryStr) {
  const raw = eqClean(expiryStr);
  if (!raw) return { status: 'none', label: '—', diffDays: 99999 };
  const mFull = raw.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  const mMY = raw.match(/^(\d{1,2})[\/\-](\d{4})$/);
  const mIso = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
  let dt = null;
  if (mIso) {
    dt = new Date(Number(mIso[1]), Number(mIso[2]) - 1, Number(mIso[3]));
  } else if (mFull) {
    const y = mFull[3].length === 2 ? 2000 + Number(mFull[3]) : Number(mFull[3]);
    dt = new Date(y, Number(mFull[2]) - 1, Number(mFull[1]));
  } else if (mMY) {
    dt = new Date(Number(mMY[2]), Number(mMY[1]), 0);
  }
  if (!dt || isNaN(dt.getTime())) return { status: 'valid', label: raw, diffDays: 99999 };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((dt.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) return { status: 'expired', label: `Quá hạn ${Math.abs(diffDays)}n (${raw})`, diffDays };
  if (diffDays <= 60) return { status: 'soon', label: `Còn ${diffDays}n (${raw})`, diffDays };
  return { status: 'valid', label: `Còn hạn (${raw})`, diffDays };
}

function evaluateEquipItemAlert(it) {
  const k1 = evaluateEquipExpiry(it && it.expiry);
  const k2 = evaluateEquipExpiry(it && it.insuranceExpiry);
  const tag1 = (it && it.category === 'vehicle') ? 'ĐK' : 'KĐ';
  if (k1.status === 'none' && k2.status === 'none') {
    return { status: 'none', label: '—', diffDays: 99999, kind: '' };
  }
  if (k2.status !== 'none' && (k1.status === 'none' || k2.diffDays < k1.diffDays)) {
    return { ...k2, label: `BH: ${k2.label}`, kind: 'BH' };
  }
  return { ...k1, label: (it && it.insuranceExpiry) ? `${tag1}: ${k1.label}` : k1.label, kind: tag1 };
}

function getEquipAlertSummary() {
  const alerts = [];
  let expired = 0, soon = 0;
  for (const it of equipItems) {
    const ev = evaluateEquipItemAlert(it);
    if (ev.status === 'expired') { expired++; alerts.push({ item: it, ev }); }
    else if (ev.status === 'soon') { soon++; alerts.push({ item: it, ev }); }
  }
  alerts.sort((a, b) => a.ev.diffDays - b.ev.diffDays);
  return { total: expired + soon, expired, soon, items: alerts };
}

function condenseEquipSpecs(parts) {
  const cleaned = [];
  const seen = new Set();
  for (const p of parts) {
    const t = eqClean(p);
    if (!t || t.length < 2) continue;
    const key = eqNorm(t);
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(t);
    if (cleaned.length >= 5) break;
  }
  const joined = cleaned.join(' · ');
  return joined.length > 180 ? joined.slice(0, 177) + '…' : joined;
}

function buildEquipSpecsDisplay(it) {
  const bits = [];
  if (it.brandModel) bits.push(it.brandModel);
  if (it.capacity) bits.push(it.capacity);
  if (it.year) bits.push(`SX ${it.year}`);
  if (it.specsShort) bits.push(it.specsShort);
  return condenseEquipSpecs(bits);
}

function extractPlateNo(text) {
  if (typeof repairOcrPlateNo === 'function') {
    const rep = repairOcrPlateNo(text);
    if (rep && rep.valid && rep.plateNo) return rep.plateNo;
  }
  const s = String(text || '').toUpperCase();
  const m = s.match(/\b(\d{2}[A-Z]{1,2}[-\s]?\d{3}(?:[.\s]?\d{2}|\d{1,2}))\b/);
  return m ? m[1].replace(/\s+/g, '') : '';
}

function makeEquipIdentityKey(item) {
  const plate = eqNormPlate(item && item.plateNo);
  if (plate && plate.length >= 6) return `plate:${plate}`;
  const asset = eqNormPlate(item && item.assetCode);
  if (asset && asset.length >= 4) return `asset:${asset}`;
  const nName = eqNorm(item && item.name);
  const nLoc = eqNorm((item && item.location) || '');
  return `name:${nName}|${nLoc}`;
}

function findMatchingExistingEquip(candidate, existingList) {
  const cPlate = eqNormPlate(candidate.plateNo);
  if (cPlate && cPlate.length >= 6) {
    const hit = existingList.find(it => eqNormPlate(it.plateNo) === cPlate);
    if (hit) return hit;
  }
  const cAsset = eqNormPlate(candidate.assetCode);
  if (cAsset && cAsset.length >= 4) {
    const hit = existingList.find(it => eqNormPlate(it.assetCode) === cAsset);
    if (hit) return hit;
  }
  const cKey = makeEquipIdentityKey(candidate);
  const exact = existingList.find(it => makeEquipIdentityKey(it) === cKey);
  if (exact) return exact;

  // Khớp mờ cùng nhóm cho tên viết tắt / mở rộng (VD: "Panther 1" ↔ "Xe chữa cháy PANTHER 1", phân biệt rõ số 1 vs 2)
  const stopWords = new Set(['xe', 'chua', 'chay', 'cuu', 'hoa', 'binh', 'bo', 'cai', 'chiec']);
  const toTokens = s => eqNorm(s).split(' ').filter(t => (t.length >= 2 || /^\d+$/.test(t)) && !stopWords.has(t));
  const extractNums = tokens => tokens.filter(t => /^\d+$/.test(t)).join(',');
  const cTokens = toTokens(candidate.name);
  if (cTokens.length >= 2) {
    const cNums = extractNums(cTokens);
    const cSet = new Set(cTokens);
    for (const it of existingList) {
      if (it.category !== candidate.category) continue;
      const eTokens = toTokens(it.name);
      if (!eTokens.length) continue;
      const eNums = extractNums(eTokens);
      if (cNums !== eNums) continue;
      const shared = eTokens.filter(t => cSet.has(t)).length;
      if (shared >= Math.min(cTokens.length, eTokens.length) && shared / Math.max(cTokens.length, eTokens.length) >= 0.75) {
        return it;
      }
    }
  }
  return null;
}

function parseEquipRowsFromTable(rows, sourceName) {
  if (!Array.isArray(rows) || rows.length < 2) return [];
  let hdrIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < Math.min(8, rows.length); i++) {
    const line = (rows[i] || []).map(c => eqNorm(c)).join(' ');
    let sc = 0;
    if (/(ten\s*thiet\s*bi|ten\s*phuong\s*tien|hang\s*muc|ten\s*tai\s*san|chung\s*loai|phuong\s*tien|thiet\s*bi)/.test(line)) sc += 3;
    if (/(so\s*luong|\bsl\b)/.test(line)) sc += 2;
    if (/(bien\s*so|\bbks\b|so\s*hieu|thong\s*so|dung\s*tich|cong\s*suat|vi\s*tri|han|kiem\s*dinh|dang\s*kiem|tinh\s*trang|bao\s*hiem)/.test(line)) sc += 2;
    if (sc > bestScore) { bestScore = sc; hdrIdx = i; }
  }

  const headers = (rows[hdrIdx] || []).map(c => eqClean(c));
  const normHeaders = headers.map(h => eqNorm(h));

  const pickedCols = new Set();
  const findCol = (rx, excludeRx = null) => {
    const idx = normHeaders.findIndex((h, i) => !pickedCols.has(i) && h && rx.test(h) && (!excludeRx || !excludeRx.test(h)));
    if (idx >= 0) pickedCols.add(idx);
    return idx;
  };
  const cName = findCol(/(ten\s*thiet\s*bi|ten\s*phuong\s*tien|hang\s*muc|ten\s*tai\s*san|chung\s*loai|loai\s*thiet\s*bi|ten\s*hang|thiet\s*bi|phuong\s*tien)/);
  const cCat = findCol(/(nhom|phan\s*loai|loai)/);
  const cPlate = findCol(/(bien\s*so|\bbks\b|bien\s*kiem\s*soat|so\s*hieu)/);
  const cAsset = findCol(/(ma\s*tai\s*san|ma\s*ts|serial|so\s*khung|so\s*may|ma\s*tb|ma\s*thiet\s*bi)/);
  const cBrand = findCol(/(\bhang\b|nhan\s*hieu|model|kieu\s*loai|xuat\s*xu)/, /hang\s*muc/);
  const cCap = findCol(/(dung\s*tich|tru\s*luong|cong\s*suat|luu\s*luong|ap\s*suat|ap\s*luc)/);
  const cYear = findCol(/(nam\s*sx|nam\s*san\s*xuat|nam\s*sd|nam\s*su\s*dung)/);
  const cQty = findCol(/(so\s*luong|\bsl\b|tong\s*so)/);
  const cUnit = findCol(/(don\s*vi\s*tinh|\bdvt\b|don\s*vi)/);
  const cLoc = findCol(/(vi\s*tri|khu\s*vuc|tram|noi\s*bo\s*tri|bo\s*tri)/);
  const cExpPrimary = findCol(/(han\s*kiem\s*dinh|han\s*dang\s*kiem|ngay\s*het\s*han|ngay\s*toi\s*han|han\s*su\s*dung|han\s*nap)/);
  const cExp = cExpPrimary >= 0
    ? cExpPrimary
    : findCol(/(kiem\s*dinh|dang\s*kiem)/, /\bngay\s*(?:cap|thuc\s*hien|kiem\s*dinh|dang\s*kiem)(?!.*han)/);
  const cIns = findCol(/(bao\s*hiem|han\s*bh|bhtnds)/);
  const cStatus = findCol(/(tinh\s*trang|trang\s*thai)/);
  const cNote = findCol(/(ghi\s*chu|bao\s*duong|nhan\s*xet)/);
  const cSpec = findCol(/(thong\s*so|ky\s*thuat|mo\s*ta)/);

  const nameCol = cName >= 0 ? cName : (normHeaders[0] === 'stt' || normHeaders[0] === 'tt' ? 1 : 0);
  const out = [];

  for (let r = hdrIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const name = eqClean(row[nameCol]);
    if (!name || name.length < 2) continue;
    const nn = eqNorm(name);
    if (/^(tong\s*cong|cong|stt|tt|ghi\s*chu|nguoi\s*lap|truong\s*doi|chu\s*ky)$/.test(nn)) continue;

    const qty = cQty >= 0 && eqClean(row[cQty]) ? parseEquipQty(row[cQty]) : 1;
    const unit = cUnit >= 0 ? eqClean(row[cUnit]) : '';
    const location = cLoc >= 0 ? eqClean(row[cLoc]) : '';
    const expiry = cExp >= 0 ? eqClean(row[cExp]) : '';
    const insuranceExpiry = cIns >= 0 ? eqClean(row[cIns]) : '';
    const plateNo = (cPlate >= 0 ? eqClean(row[cPlate]) : '') || extractPlateNo(row.join(' '));
    const assetCode = cAsset >= 0 ? eqClean(row[cAsset]) : '';
    const brandModel = cBrand >= 0 ? eqClean(row[cBrand]) : '';
    const capacity = cCap >= 0 ? eqClean(row[cCap]) : '';
    const yearRaw = cYear >= 0 ? eqClean(row[cYear]) : '';
    const yearM = yearRaw.match(/(19\d{2}|20\d{2})/);
    const year = yearM ? yearM[1] : yearRaw;
    const statusText = cStatus >= 0 ? eqClean(row[cStatus]) : 'Sẵn sàng';
    const note = cNote >= 0 ? eqClean(row[cNote]) : '';

    const usedCols = new Set([nameCol, cCat, cPlate, cAsset, cBrand, cCap, cYear, cQty, cUnit, cLoc, cExp, cIns, cStatus, cNote, cSpec]);
    const specParts = [];
    if (cSpec >= 0 && eqClean(row[cSpec])) specParts.push(eqClean(row[cSpec]));
    for (let ci = 0; ci < headers.length; ci++) {
      if (usedCols.has(ci)) continue;
      if (normHeaders[ci] === 'stt' || normHeaders[ci] === 'tt') continue;
      const val = eqClean(row[ci]);
      if (!val || val === '-' || val === '0') continue;
      const lbl = headers[ci];
      specParts.push(lbl ? `${lbl}: ${val}` : val);
    }

    const catHint = `${cCat >= 0 ? row[cCat] : ''} ${name} ${brandModel} ${plateNo ? 'xe chua chay' : ''} ${specParts.join(' ')}`;
    const category = classifyEquipCategory(catHint);
    const defaultUnit = category === 'vehicle' ? 'chiếc' : (category === 'water' ? 'bể/trụ' : (category === 'extinguisher' ? 'bình' : 'bộ'));

    out.push({
      name,
      category,
      qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
      unit: unit || defaultUnit,
      location,
      plateNo,
      assetCode,
      brandModel,
      capacity,
      year,
      specsShort: condenseEquipSpecs(specParts),
      expiry,
      insuranceExpiry,
      statusText: statusText || 'Sẵn sàng',
      note,
      sourceFile: sourceName
    });
  }
  return out;
}

function parseEquipLinesFromText(rawText, sourceName) {
  const lines = String(rawText || '').split(/\r?\n/).map(l => eqClean(l)).filter(Boolean);
  const out = [];
  const rxItem = /(xe\s*chữa\s*cháy|xe\s*cứu\s*hỏa|xe\s*bồn|xe\s*chỉ\s*huy|xe\s*cứu\s*nạn|rosenbauer|panther|titan|oshkosh|morita|iveco|kamaz|bể\s*nước|trụ\s*nước|họng\s*nước|bình\s*chữa\s*cháy|bình\s*bột|bình\s*co2|scba|bình\s*khí\s*thở|kìm\s*cắt|banh\s*cắt|quần\s*áo\s*chống\s*cháy|máy\s*bơm\s*chữa\s*cháy|vòi\s*chữa\s*cháy|lăng\s*phun|máy\s*phát\s*điện)/i;

  for (const line of lines) {
    if (line.length < 6 || !rxItem.test(line)) continue;
    const qtyMatch = line.match(/(\d+(?:[.,]\d+)?)\s*(chiếc|xe|bể|trụ|họng|bình|bộ|cái|cuộn|máy|tủ)/i);
    const qty = qtyMatch ? parseEquipQty(qtyMatch[1]) : 1;
    const unit = qtyMatch ? qtyMatch[2].toLowerCase() : '';
    const plateNo = extractPlateNo(line);
    const expMatch = line.match(/(?:hạn|kiểm\s*định|đăng\s*kiểm|hết\s*hạn)[^0-9]{0,14}(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{1,2}[\/\-]\d{4})/i);
    const insMatch = line.match(/(?:bảo\s*hiểm|bhtnds)[^0-9]{0,14}(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{1,2}[\/\-]\d{4})/i);
    const capMatch = line.match(/(\d+(?:[.,]\d+)?\s*(?:m3|m³|lít|lit|l\/s|l\/p|kg|bar))/i);
    const yearMatch = line.match(/(?:sx|năm\s*sx|năm\s*sd|sản\s*xuất)\s*[:.]?\s*(19\d{2}|20\d{2})/i);
    const locMatch = line.match(/(trạm\s*(?:cứu\s*hỏa\s*)?(?:số\s*)?[12]|nhà\s*ga\s*(?:t1|t2|hàng\s*hóa)|nhà\s*điều\s*hành|sân\s*đỗ|vip)/i);
    const parts = line.split(/[:\-–|]/).map(s => eqClean(s)).filter(Boolean);
    const name = (parts[0] || line).slice(0, 80);
    const rest = parts.slice(1).join(' · ');
    const category = classifyEquipCategory(line);
    const defaultUnit = category === 'vehicle' ? 'chiếc' : (category === 'water' ? 'bể/trụ' : (category === 'extinguisher' ? 'bình' : 'bộ'));
    out.push({
      name,
      category,
      qty,
      unit: unit || defaultUnit,
      location: locMatch ? eqClean(locMatch[1]) : '',
      plateNo,
      assetCode: '',
      brandModel: '',
      capacity: capMatch ? eqClean(capMatch[1]) : '',
      year: yearMatch ? yearMatch[1] : '',
      specsShort: condenseEquipSpecs([rest || line]),
      expiry: expMatch ? expMatch[1] : '',
      insuranceExpiry: insMatch ? insMatch[1] : '',
      statusText: 'Sẵn sàng',
      note: '',
      sourceFile: sourceName
    });
  }
  return out;
}

function parseEquipFromOcrResult(ocrRes, sourceName, methodLabel) {
  const out = [];
  if (ocrRes && Array.isArray(ocrRes.tables) && ocrRes.tables.length) {
    const mergedTables = typeof mergeMultiPageTables === 'function'
      ? mergeMultiPageTables(ocrRes.tables)
      : ocrRes.tables;
    for (const tbl of mergedTables) {
      if (Array.isArray(tbl) && tbl.length >= 2) {
        out.push(...parseEquipRowsFromTable(tbl, sourceName));
      }
    }
  }
  const textItems = parseEquipLinesFromText((ocrRes && ocrRes.text) || '', sourceName);
  if (!out.length) {
    out.push(...textItems);
  } else {
    // Bổ sung thêm các dòng nằm ngoài bảng nếu thực sự chưa trùng tên / biển số / mã TS với dòng bảng
    for (const ti of textItems) {
      const tiPlate = eqNormPlate(ti.plateNo);
      const tiName = eqNorm(ti.name);
      const dupInOut = !!findMatchingExistingEquip(ti, out) || out.some(x => {
        if (tiPlate && tiPlate.length >= 5 && eqNormPlate(x.plateNo) === tiPlate) return true;
        const xn = eqNorm(x.name);
        return xn && tiName && (xn === tiName || (Math.min(xn.length, tiName.length) >= 8 && (xn.includes(tiName) || tiName.includes(xn))));
      });
      if (!dupInOut) out.push(ti);
    }
  }
  return { items: out, method: methodLabel || (ocrRes && ocrRes.method) || 'ocr' };
}

async function runEquipScanPdfPages(pdf, fileName) {
  const tables = [];
  const texts = [];
  const maxPages = Math.min(pdf.numPages || 1, 6);
  const useDrive = typeof uiCanUseGoogleDriveOcr === 'function' && uiCanUseGoogleDriveOcr() && typeof ocrCallDriveImageTemp === 'function';
  let method = 'pdf_scan_ocr';
  let tessWorker = null;

  try {
    for (let p = 1; p <= maxPages; p++) {
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 1.8 });
      const cvs = document.createElement('canvas');
      cvs.width = vp.width;
      cvs.height = vp.height;
      let enhanced = cvs;
      try {
        await page.render({ canvasContext: cvs.getContext('2d'), viewport: vp }).promise;
        enhanced = typeof enhanceCanvasForOcr === 'function' ? enhanceCanvasForOcr(cvs) : cvs;
        if (enhanced !== cvs) { cvs.width = 0; cvs.height = 0; }

        let res = null;
        if (useDrive) {
          try {
            res = await ocrCallDriveImageTemp(enhanced, `${fileName}_p${p}.jpg`);
          } catch (_) {}
        }
        if (res && res.ok) {
          method = res.method || 'drive_ocr_vi';
          if (Array.isArray(res.tables) && res.tables.length) tables.push(...res.tables);
          if (res.text) texts.push(res.text);
        } else {
          const Tess = typeof ensureLib === 'function' ? await ensureLib('Tesseract') : window.Tesseract;
          if (Tess) {
            method = 'tesseract_hardened';
            if (!tessWorker && typeof Tess.createWorker === 'function') {
              tessWorker = await Tess.createWorker('vie', 1);
            }
            const tr = tessWorker
              ? await tessWorker.recognize(enhanced)
              : await Tess.recognize(enhanced, 'vie');
            if (tr && tr.data && tr.data.text) texts.push(tr.data.text);
          }
        }
      } finally {
        if (enhanced && enhanced !== cvs) { enhanced.width = 0; enhanced.height = 0; }
        cvs.width = 0;
        cvs.height = 0;
      }
    }
  } finally {
    if (tessWorker) { try { await tessWorker.terminate(); } catch (_) {} }
  }
  return { tables, text: texts.join('\n'), method };
}

async function parseSingleEquipFile(file, preParsed = null) {
  const name = (file && file.name) || 'file';
  const lower = name.toLowerCase();

  // 0. Ưu tiên tái sử dụng dữ liệu bảng + văn bản sạch đã Pre-OCR từ Cổng Nạp 360° (js/18)
  if (preParsed && ((Array.isArray(preParsed.tables) && preParsed.tables.length) || String(preParsed.text || '').trim().length >= 8)) {
    const r = parseEquipFromOcrResult(preParsed, name, 'Google OCR + Bảng');
    if (r.items.length) return r;
  }

  // 1. Excel / CSV
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    const XLSXLib = typeof ensureLib === 'function' ? await ensureLib('XLSX') : window.XLSX;
    if (!XLSXLib) throw new Error('Chưa tải được thư viện đọc Excel (XLSX).');
    const buf = await file.arrayBuffer();
    const wb = XLSXLib.read(buf, { type: 'array', cellDates: false });
    const all = [];
    for (const sName of wb.SheetNames) {
      const ws = wb.Sheets[sName];
      const rows = XLSXLib.utils.sheet_to_json(ws, { header: 1, defval: '' });
      all.push(...parseEquipRowsFromTable(rows, `${name} (${sName})`));
    }
    return { items: all, method: 'Excel/CSV' };
  }

  // 2. Word (.docx)
  if (lower.endsWith('.docx')) {
    const JSZipLib = typeof ensureLib === 'function' ? await ensureLib('JSZip') : window.JSZip;
    if (!JSZipLib) throw new Error('Chưa tải được thư viện đọc Word (JSZip).');
    const zip = await JSZipLib.loadAsync(await file.arrayBuffer());
    const xmlFile = zip.file('word/document.xml');
    if (!xmlFile) return { items: [], method: 'Word' };
    const xmlStr = await xmlFile.async('string');
    const doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
    const tables = Array.from(doc.getElementsByTagName('w:tbl'));
    const out = [];
    for (const tbl of tables) {
      const rows = Array.from(tbl.getElementsByTagName('w:tr')).map(tr =>
        Array.from(tr.getElementsByTagName('w:tc')).map(tc =>
          Array.from(tc.getElementsByTagName('w:t')).map(t => t.textContent || '').join('')
        )
      );
      out.push(...parseEquipRowsFromTable(rows, name));
    }
    if (!out.length) {
      const fullText = Array.from(doc.getElementsByTagName('w:p')).map(p =>
        Array.from(p.getElementsByTagName('w:t')).map(t => t.textContent || '').join('')
      ).join('\n');
      out.push(...parseEquipLinesFromText(fullText, name));
    }
    return { items: out, method: 'Word' };
  }

  // 3. Ảnh chụp (đăng kiểm xe, danh mục bình PCCC, biên bản kiểm định) -> OCR 4 lớp js/23 + Drive OCR v2.6
  if (/\.(png|jpe?g|webp|bmp)$/i.test(lower) || (file && file.type && file.type.startsWith('image/'))) {
    if (typeof runHardenedOcrForFile === 'function') {
      const ocrRes = await runHardenedOcrForFile(file);
      return parseEquipFromOcrResult(ocrRes, name, ocrRes.method || 'OCR ảnh');
    }
    const Tess = typeof ensureLib === 'function' ? await ensureLib('Tesseract') : window.Tesseract;
    if (!Tess) throw new Error('Chưa tải được bộ OCR ảnh (Tesseract).');
    const tr = await Tess.recognize(file, 'vie');
    return parseEquipFromOcrResult({ text: (tr && tr.data && tr.data.text) || '', tables: [] }, name, 'Tesseract offline');
  }

  // 4. PDF (hỗ trợ cả PDF chữ lẫn PDF scan qua Google Drive OCR + lọc dấu đỏ)
  if (lower.endsWith('.pdf')) {
    const pdfLib = typeof ensureLib === 'function' ? await ensureLib('pdfjsLib') : window.pdfjsLib;
    if (!pdfLib) throw new Error('Chưa tải được thư viện đọc PDF.');
    const pdf = await pdfLib.getDocument({ data: await file.arrayBuffer() }).promise;
    try {
      let text = '';
      for (let p = 1; p <= Math.min(pdf.numPages, 25); p++) {
        const page = await pdf.getPage(p);
        const tc = await page.getTextContent();
        text += tc.items.map(it => it.str || '').join(' ') + '\n';
      }
      if (text.replace(/\s+/g, '').length < 40 && typeof document !== 'undefined') {
        const scanned = await runEquipScanPdfPages(pdf, name);
        return parseEquipFromOcrResult(scanned, name, scanned.method);
      }
      const items = parseEquipLinesFromText(text, name);
      return { items, method: 'PDF text' };
    } finally {
      if (pdf && typeof pdf.destroy === 'function') { try { await pdf.destroy(); } catch (_) {} }
    }
  }

  // 5. .txt hoặc văn bản thuần
  const txt = typeof file.text === 'function' ? await file.text() : '';
  return { items: parseEquipLinesFromText(txt, name), method: 'Văn bản' };
}

async function handleEquipFilesSelected(fileList, preParsedList = null) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  equipPendingFiles = files.map(f => f.name);
  equipPendingMeta = [];
  const box = document.getElementById('equipImportPreviewBox');
  if (box) {
    box.hidden = false;
    box.innerHTML = `<div class="msg info small">⏳ Đang quét &amp; nhận diện phương tiện / thiết bị từ <b>${files.length} tệp</b> (ưu tiên đọc bảng + Google Drive OCR)...</div>`;
  }

  const parsedAll = [];
  const errors = [];

  for (let idx = 0; idx < files.length; idx++) {
    const f = files[idx];
    const pre = Array.isArray(preParsedList) ? preParsedList[idx] : null;
    try {
      const res = await parseSingleEquipFile(f, pre);
      const items = Array.isArray(res) ? res : (res && Array.isArray(res.items) ? res.items : []);
      const method = (res && res.method) || '';
      equipPendingMeta.push({ name: f.name, method, count: items.length });
      parsedAll.push(...items);
    } catch (err) {
      errors.push(`${f.name}: ${err.message || err}`);
    }
  }

  const dedup = new Map();
  for (const it of parsedAll) {
    const k = makeEquipIdentityKey(it);
    if (!dedup.has(k)) {
      const prev = findMatchingExistingEquip(it, equipItems);
      const isSame = prev
        && Number(prev.qty) === Number(it.qty)
        && eqClean(prev.plateNo) === eqClean(it.plateNo)
        && eqClean(prev.capacity) === eqClean(it.capacity)
        && eqClean(prev.specsShort) === eqClean(it.specsShort)
        && eqClean(prev.expiry) === eqClean(it.expiry)
        && eqClean(prev.insuranceExpiry) === eqClean(it.insuranceExpiry)
        && eqClean(prev.statusText) === eqClean(it.statusText)
        && eqClean(prev.brandModel) === eqClean(it.brandModel)
        && eqClean(prev.year) === eqClean(it.year)
        && eqClean(prev.location) === eqClean(it.location)
        && eqClean(prev.assetCode) === eqClean(it.assetCode)
        && eqClean(prev.unit) === eqClean(it.unit)
        && eqClean(prev.note) === eqClean(it.note);
      dedup.set(k, {
        ...it,
        prevId: prev ? prev.id : '',
        action: !prev ? 'new' : (isSame ? 'dup' : 'update'),
        checked: !isSame
      });
    }
  }

  equipPendingImport = Array.from(dedup.values());
  renderEquipImportPreview(errors);
}

function renderEquipImportPreview(errors = []) {
  const box = document.getElementById('equipImportPreviewBox');
  if (!box) return;
  if (!equipPendingImport.length) {
    box.hidden = false;
    box.innerHTML = `<div class="msg warn small">⚠️ Chưa nhận diện được phương tiện / thiết bị nào từ <b>${esc(equipPendingFiles.join(', '))}</b>.${errors.length ? '<br>' + esc(errors.join(' · ')) : ' Hãy dùng file Excel/Word/PDF hoặc ảnh chụp rõ chữ (bảng có Tên thiết bị, Biển số, SL, Hạn kiểm định).'} <button type="button" class="btn sm ghost" onclick="clearEquipImportPreview()">Đóng</button></div>`;
    return;
  }

  const newCnt = equipPendingImport.filter(x => x.action === 'new').length;
  const updCnt = equipPendingImport.filter(x => x.action === 'update').length;
  const dupCnt = equipPendingImport.filter(x => x.action === 'dup').length;
  const metaHtml = equipPendingMeta.length
    ? `<div class="small muted" style="margin-bottom:6px">Nguồn đọc: ${equipPendingMeta.map(m => `<b>${esc(m.name)}</b> (${esc(m.method || 'tự động')} · ${m.count} mục)`).join(' · ')}</div>`
    : '';

  const rowsHtml = equipPendingImport.map((it, idx) => {
    const badge = it.action === 'new'
      ? '<span class="pill valid">Mới</span>'
      : (it.action === 'update' ? '<span class="pill soon">Cập nhật</span>' : '<span class="pill none">Trùng</span>');
    const dis = it.action === 'dup' ? 'disabled' : '';
    return `
      <tr style="${it.action === 'dup' ? 'opacity:.6' : ''}">
        <td style="text-align:center"><input type="checkbox" ${it.checked ? 'checked' : ''} ${dis} onchange="equipPendingImport[${idx}].checked=this.checked" /></td>
        <td>${badge}</td>
        <td>
          <input type="text" value="${esc(it.name)}" ${dis} style="width:100%;min-width:150px;font-weight:600" onchange="equipPendingImport[${idx}].name=this.value" />
          <div class="row center" style="gap:4px;margin-top:4px;flex-wrap:wrap">
            <input type="text" value="${esc(it.plateNo || '')}" ${dis} placeholder="Biển số" style="width:100px;font-size:11.5px;padding:2px 5px" onchange="equipPendingImport[${idx}].plateNo=this.value" />
            <input type="text" value="${esc(it.location || '')}" ${dis} placeholder="Vị trí" style="width:110px;font-size:11.5px;padding:2px 5px" onchange="equipPendingImport[${idx}].location=this.value" />
          </div>
        </td>
        <td>
          <select ${dis} style="min-width:115px;font-size:12px" onchange="equipPendingImport[${idx}].category=this.value">
            ${Object.values(EQUIP_CATEGORIES).map(c => `<option value="${c.key}" ${it.category === c.key ? 'selected' : ''}>${c.icon} ${esc(c.short)}</option>`).join('')}
          </select>
        </td>
        <td>
          <div class="row center" style="gap:4px;flex-wrap:nowrap">
            <input type="number" min="0" step="any" value="${esc(it.qty)}" ${dis} style="width:56px;padding:2px 4px" onchange="equipPendingImport[${idx}].qty=Number(this.value)||1" />
            <span class="small muted">${esc(it.unit)}</span>
          </div>
        </td>
        <td>
          <input type="text" value="${esc(it.expiry || '')}" ${dis} placeholder="DD/MM/YYYY" style="width:102px;font-size:12px;padding:2px 5px" onchange="equipPendingImport[${idx}].expiry=this.value" />
        </td>
        <td class="small">${esc(buildEquipSpecsDisplay(it) || '—')}</td>
      </tr>
    `;
  }).join('');

  box.hidden = false;
  box.innerHTML = `
    <div class="panel-band" style="border:1px solid var(--teal);margin-top:10px">
      <div class="row center between" style="gap:8px;flex-wrap:wrap;margin-bottom:6px">
        <div class="row center" style="gap:6px;flex-wrap:wrap">
          <b>📋 Xem trước cập nhật Kho (${equipPendingFiles.length} file):</b>
          <span class="pill valid">🟢 ${newCnt} mới</span>
          ${updCnt ? `<span class="pill soon">🟡 ${updCnt} cập nhật</span>` : ''}
          ${dupCnt ? `<span class="pill none">⚪ ${dupCnt} trùng</span>` : ''}
        </div>
        <div class="row center" style="gap:6px">
          <button type="button" class="btn sm teal" onclick="commitEquipImportPreview()">✅ Xác nhận lưu vào Kho</button>
          <button type="button" class="btn sm ghost" onclick="clearEquipImportPreview()">✕ Hủy</button>
        </div>
      </div>
      ${metaHtml}
      ${errors.length ? `<div class="msg warn small" style="margin-bottom:8px">⚠️ ${esc(errors.join(' · '))}</div>` : ''}
      <div class="table-wrap" style="max-height:320px;overflow:auto">
        <table>
          <thead>
            <tr>
              <th style="width:36px">Chọn</th>
              <th>Loại</th>
              <th>Tên thiết bị / Biển số / Vị trí</th>
              <th>Nhóm</th>
              <th>SL</th>
              <th>Hạn KĐ/ĐK</th>
              <th>Thông số chính</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div class="small muted" style="margin-top:6px">💡 Có thể sửa trực tiếp Tên, Biển số, Nhóm, Số lượng hoặc Hạn kiểm định trước khi bấm <b>Xác nhận lưu vào Kho</b>.</div>
    </div>
  `;
}

function clearEquipImportPreview() {
  equipPendingImport = [];
  equipPendingFiles = [];
  equipPendingMeta = [];
  const box = document.getElementById('equipImportPreviewBox');
  if (box) { box.hidden = true; box.innerHTML = ''; }
}

function commitEquipImportPreview() {
  const chosen = equipPendingImport.filter(x => x.checked && x.action !== 'dup');
  if (!chosen.length) {
    if (typeof showToast === 'function') showToast('Không có mục mới/thay đổi nào được chọn.', 'warn');
    clearEquipImportPreview();
    return;
  }
  const byId = new Map(equipItems.map(it => [it.id, it]));
  let added = 0, updated = 0;
  const nowIso = new Date().toISOString();

  for (const it of chosen) {
    const cleanName = eqClean(it.name);
    if (!cleanName) continue;
    if (it.prevId && byId.has(it.prevId)) {
      const target = byId.get(it.prevId);
      target.name = cleanName;
      target.category = it.category;
      target.qty = Number(it.qty) >= 0 ? Number(it.qty) : target.qty;
      target.unit = it.unit || target.unit;
      if (it.location) target.location = eqClean(it.location);
      if (it.plateNo) target.plateNo = eqClean(it.plateNo);
      if (it.assetCode) target.assetCode = eqClean(it.assetCode);
      if (it.brandModel) target.brandModel = eqClean(it.brandModel);
      if (it.capacity) target.capacity = eqClean(it.capacity);
      if (it.year) target.year = eqClean(it.year);
      if (it.specsShort) target.specsShort = eqClean(it.specsShort);
      if (it.expiry) target.expiry = eqClean(it.expiry);
      if (it.insuranceExpiry) target.insuranceExpiry = eqClean(it.insuranceExpiry);
      if (it.statusText) target.statusText = eqClean(it.statusText);
      if (it.note) target.note = eqClean(it.note);
      target.sourceFile = it.sourceFile;
      target.updatedAt = nowIso;
      updated++;
    } else {
      const newObj = normalizeEquipItem({
        ...it,
        name: cleanName,
        id: 'eq_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        sourceFile: it.sourceFile || 'Nhập file',
        updatedAt: nowIso
      });
      if (newObj) {
        equipItems.push(newObj);
        added++;
      }
    }
  }

  saveEquipItems();
  clearEquipImportPreview();
  renderEquipTab();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
  if (typeof showToast === 'function') {
    showToast(`✅ Đã cập nhật Kho phương tiện & thiết bị: +${added} mới, ${updated} cập nhật!`, 'ok');
  }
}

const VERIFIED_DRIVE_CHKN_EQUIPMENT = [
  // 1. Xe chữa cháy & Chuyên dùng (3 chiếc)
  { name: 'Xe chữa cháy PANTHER 1', category: 'vehicle', qty: 1, unit: 'chiếc', location: 'Trạm cứu hỏa 1 & 2', specsShort: '5 bộ SCBA · 5 bộ bảo hộ Rosenbauer · 1 bộ thủy lực · 1 cưa máy · 5 vòi 30m · 7 lăng nước · 3 lăng bọt', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC 2025 & QĐ 238-CHK' },
  { name: 'Xe chữa cháy PANTHER 2', category: 'vehicle', qty: 1, unit: 'chiếc', location: 'Trạm cứu hỏa 1 & 2', specsShort: '4 bộ SCBA · 4 bộ bảo hộ Rosenbauer · 1 bộ thủy lực · 1 cưa máy · 5 vòi 30m · 5 lăng nước · 3 lăng bọt', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC 2025 & QĐ 238-CHK' },
  { name: 'Xe chữa cháy TITAN', category: 'vehicle', qty: 1, unit: 'chiếc', location: 'Trạm cứu hỏa 1 & 2', specsShort: '4 bộ SCBA · 4 bộ bảo hộ · 1 bộ cứu nạn tay · 1 cưa 300mm · 12 vòi 30m · 6 lăng nước · 3 lăng bọt · 1 thang nới', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC 2025 & QĐ 238-CHK' },

  // 2. Bể nước & Trụ nước toàn khu vực (6 bể = 2.520 m³ + 29 trụ + 2 hồ + 125 tủ họng nước)
  { name: 'Bể nước chữa cháy Nhà ga T2', category: 'water', qty: 1, unit: 'bể', location: 'Nhà ga T2', specsShort: 'Trữ lượng 970 m³', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Bể nước chữa cháy Trạm cứu hỏa số 2', category: 'water', qty: 1, unit: 'bể', location: 'Trạm cứu hỏa số 2', specsShort: 'Trữ lượng 550 m³ · Kèm trạm bơm chữa cháy', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Bể nước chữa cháy Nhà ga T1', category: 'water', qty: 1, unit: 'bể', location: 'Nhà ga hành khách T1', specsShort: 'Trữ lượng 450 m³ · Kèm trạm bơm chữa cháy', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Bể nước chữa cháy Nhà điều hành Cảng', category: 'water', qty: 1, unit: 'bể', location: 'Nhà điều hành Cảng', specsShort: 'Trữ lượng 250 m³ · Kèm trạm bơm chữa cháy', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Bể nước chữa cháy Trạm cứu hỏa số 1', category: 'water', qty: 1, unit: 'bể', location: 'Trạm cứu hỏa số 1', specsShort: 'Trữ lượng 200 m³ · Kèm trạm bơm chữa cháy', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Bể nước chữa cháy Nhà ga hàng hóa', category: 'water', qty: 1, unit: 'bể', location: 'Nhà ga hàng hóa', specsShort: 'Trữ lượng 100 m³ · Kèm trạm bơm chữa cháy', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Trụ nước chữa cháy bên trong Cảng', category: 'water', qty: 27, unit: 'trụ', location: 'Toàn khu vực nội Cảng', specsShort: '24 trụ 7 L/s (Trạm CH1-2, Ga T1-T2, Ga HH, VIP, Nhà ĐH) · 3 trụ 14 L/s (đường Nhà ĐH)', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Trụ nước bên ngoài (Đường Nguyễn Tri Phương)', category: 'water', qty: 2, unit: 'trụ', location: 'Bên ngoài Cảng', specsShort: 'Lưu lượng 14 L/s', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Hồ nước dự phòng bên ngoài Cảng', category: 'water', qty: 2, unit: 'hồ', location: 'CV Thành phố & Đầu Bắc–Nam CHC', specsShort: 'Trữ lượng rất lớn · Đảm bảo hút nước liên tục cho xe chữa cháy', expiry: '', statusText: 'Dự phòng', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Tủ họng nước chữa cháy vách tường', category: 'water', qty: 125, unit: 'tủ', location: 'Ga T1, Nhà ĐH, Trạm CH2, VIP, Ga HH', specsShort: 'Ga T1: 96 · Nhà ĐH: 18 · Trạm CH2: 5 · ĐH&VIP: 3 · Ga HH: 3 · 20 họng tiếp & 2 họng hút', expiry: '', statusText: 'Sẵn sàng', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },

  // 3. Bình chữa cháy & SCBA
  { name: 'Bình bột chữa cháy toàn Cảng', category: 'extinguisher', qty: 602, unit: 'bình', location: 'Các khu vực, công trình thuộc Cảng', specsShort: 'Bình bột chữa cháy xách tay/xe đẩy phân bổ toàn Cảng', expiry: '', statusText: 'Theo dõi định kỳ', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Bình khí chữa cháy (CO2) toàn Cảng', category: 'extinguisher', qty: 101, unit: 'bình', location: 'Các khu vực, công trình thuộc Cảng', specsShort: 'Bình khí CO2 chữa cháy phân bổ toàn Cảng', expiry: '', statusText: 'Theo dõi định kỳ', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Bình cứu hỏa cầm tay trên 3 xe chữa cháy', category: 'extinguisher', qty: 6, unit: 'bình', location: 'Panther 1, Panther 2, Titan', specsShort: '3 bình CO2 + 3 bình bột DCP (mỗi xe 1 CO2 + 1 DCP)', expiry: '', statusText: 'Đảm bảo', sourceFile: 'Bảng thống kê PT QĐ 238-CHK' },
  { name: 'Bộ bình khí thở SCBA & Mặt nạ trên 3 xe', category: 'extinguisher', qty: 13, unit: 'bộ', location: 'Panther 1 (5), Panther 2 (4), Titan (4)', specsShort: 'Kèm bình oxy dự phòng & mặt nạ dự phòng đảm bảo theo QĐ 238-CHK', expiry: '', statusText: 'Đảm bảo', sourceFile: 'Bảng thống kê PT QĐ 238-CHK' },

  // 4. Thiết bị cứu nạn, Bảo hộ & Hệ thống PCCC tự động
  { name: 'Trang phục bảo hộ chống cháy trên 3 xe', category: 'gear', qty: 13, unit: 'bộ', location: 'Panther 1 (5), Panther 2 (4), Titan (4)', specsShort: 'Áo, quần, mũ, ủng, găng tay chống cháy Rosenbauer', expiry: '', statusText: 'Đảm bảo', sourceFile: 'QĐ 238-CHK & Phụ lục TTB 2025' },
  { name: 'Dụng cụ cứu nạn thủy lực, cưa máy & phá dỡ', category: 'gear', qty: 6, unit: 'bộ', location: 'Trên 3 xe chữa cháy', specsShort: '2 bộ thủy lực + 1 bộ tay · 3 cưa máy · 7 kìm cộng lực · 9 rìu · 8 xà beng · 3 kích nâng', expiry: '', statusText: 'Đảm bảo', sourceFile: 'Bảng thống kê PT QĐ 238-CHK' },
  { name: 'Vòi chữa cháy 30m (Ø50/Ø64) & Lăng phun', category: 'gear', qty: 22, unit: 'cuộn', location: 'Titan (12), Panther 1 (5), Panther 2 (5)', specsShort: '18 lăng phun nước · 9 lăng phun bọt · 19 bộ khớp nối', expiry: '', statusText: 'Đảm bảo', sourceFile: 'Bảng thống kê PT QĐ 238-CHK' },
  { name: 'Hệ thống báo cháy tự động toàn Cảng', category: 'gear', qty: 5, unit: 'hệ thống', location: 'Ga T1, Ga HH, VIP, Nhà ĐH, Trạm CH2', specsShort: '7 tủ trung tâm · 1.614 đầu báo cháy · 120 nút ấn báo cháy', expiry: '', statusText: 'Hoạt động', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' },
  { name: 'Hệ thống chữa cháy tự động (Nước & Ni-tơ)', category: 'gear', qty: 5, unit: 'hệ thống', location: 'Ga T1, Nhà ĐH & VIP, Ga HH, Trạm CH2', specsShort: '4.237 đầu phun Sprinkler · 51 đầu phun Ni-tơ (Ga T1) · 5 trạm bơm', expiry: '', statusText: 'Hoạt động', sourceFile: 'Phương án PCCC NĐ 105 (30.6.2025)' }
];

function seedVerifiedDriveEquipment(silent = false) {
  const existingKeys = new Set(equipItems.map(makeEquipIdentityKey));
  const nowIso = new Date().toISOString();
  let added = 0;
  for (const s of VERIFIED_DRIVE_CHKN_EQUIPMENT) {
    if (!existingKeys.has(makeEquipIdentityKey(s))) {
      const obj = normalizeEquipItem({
        id: 'eq_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        ...s,
        updatedAt: nowIso
      });
      if (obj) { equipItems.push(obj); added++; }
    }
  }
  saveEquipItems();
  renderEquipTab();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
  if (!silent && typeof showToast === 'function') {
    showToast(`☁️ Đã nạp ${added} hạng mục phương tiện & thiết bị thực tế của Đội CHKN từ Google Drive!`, 'ok');
  }
}

function loadSampleChknEquipment() {
  if (equipItems.length && !confirm('Nạp bổ sung / khôi phục 22 hạng mục thiết bị thực tế của Đội CHKN (tổng hợp từ Phương án PCCC 2025 & QĐ 238-CHK trên Google Drive)?')) return;
  seedVerifiedDriveEquipment(false);
}

function clearAllEquipSandbox() {
  if (!equipItems.length) return;
  if (!confirm(`Xóa toàn bộ ${equipItems.length} mục trong Kho Phương tiện & Thiết bị? (Không ảnh hưởng dữ liệu nhân sự/lịch trực)`)) return;
  equipItems = [];
  saveEquipItems();
  clearEquipImportPreview();
  renderEquipTab();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
  if (typeof showToast === 'function') showToast('🗑️ Đã xóa sạch dữ liệu Kho phương tiện & thiết bị.', 'warn');
}

function setEquipCategoryFilter(cat) {
  equipFilterCat = cat || 'all';
  renderEquipTab();
}

function setEquipAlertFilter(mode) {
  equipFilterAlert = mode || 'all';
  renderEquipTab();
}

function openEquipEditModal(id = '') {
  equipEditingId = id || '';
  const item = id ? equipItems.find(x => x.id === id) : null;
  const setVal = (elId, v) => { const el = document.getElementById(elId); if (el) el.value = v ?? ''; };
  setVal('eqInpName', item ? item.name : '');
  setVal('eqInpCat', item ? item.category : 'vehicle');
  setVal('eqInpPlate', item ? item.plateNo : '');
  setVal('eqInpAsset', item ? item.assetCode : '');
  setVal('eqInpBrand', item ? item.brandModel : '');
  setVal('eqInpCap', item ? item.capacity : '');
  setVal('eqInpYear', item ? item.year : '');
  setVal('eqInpQty', item ? item.qty : 1);
  setVal('eqInpUnit', item ? item.unit : 'chiếc');
  setVal('eqInpLoc', item ? item.location : '');
  setVal('eqInpExp', item ? item.expiry : '');
  setVal('eqInpIns', item ? item.insuranceExpiry : '');
  setVal('eqInpStatus', item ? item.statusText : 'Sẵn sàng');
  setVal('eqInpSpecs', item ? item.specsShort : '');
  setVal('eqInpNote', item ? item.note : '');
  const titleEl = document.getElementById('eqModalTitle');
  if (titleEl) titleEl.textContent = item ? '✏️ Sửa thông tin phương tiện / thiết bị' : '➕ Thêm phương tiện / thiết bị';
  const delBtn = document.getElementById('btnEqDelete');
  if (delBtn) delBtn.hidden = !item;
  document.getElementById('equipEditModal')?.classList.add('open');
}

function closeEquipEditModal() {
  document.getElementById('equipEditModal')?.classList.remove('open');
}

function saveEquipEditModal() {
  const name = eqClean(document.getElementById('eqInpName')?.value);
  if (!name) return alert('Hãy nhập tên phương tiện / thiết bị.');
  const payload = {
    name,
    category: document.getElementById('eqInpCat')?.value || 'gear',
    plateNo: eqClean(document.getElementById('eqInpPlate')?.value),
    assetCode: eqClean(document.getElementById('eqInpAsset')?.value),
    brandModel: eqClean(document.getElementById('eqInpBrand')?.value),
    capacity: eqClean(document.getElementById('eqInpCap')?.value),
    year: eqClean(document.getElementById('eqInpYear')?.value),
    qty: Math.max(0, Number(document.getElementById('eqInpQty')?.value) || 1),
    unit: eqClean(document.getElementById('eqInpUnit')?.value) || 'cái',
    location: eqClean(document.getElementById('eqInpLoc')?.value),
    expiry: eqClean(document.getElementById('eqInpExp')?.value),
    insuranceExpiry: eqClean(document.getElementById('eqInpIns')?.value),
    statusText: eqClean(document.getElementById('eqInpStatus')?.value) || 'Sẵn sàng',
    specsShort: eqClean(document.getElementById('eqInpSpecs')?.value),
    note: eqClean(document.getElementById('eqInpNote')?.value),
    updatedAt: new Date().toISOString()
  };

  if (equipEditingId) {
    const idx = equipItems.findIndex(x => x.id === equipEditingId);
    if (idx >= 0) equipItems[idx] = { ...equipItems[idx], ...payload };
  } else {
    equipItems.push({
      id: 'eq_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      ...payload,
      sourceFile: 'Nhập tay'
    });
  }
  saveEquipItems();
  closeEquipEditModal();
  renderEquipTab();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
  if (typeof showToast === 'function') showToast('✅ Đã lưu thông tin phương tiện / thiết bị!', 'ok');
}

function deleteCurrentEquipItem() {
  if (!equipEditingId) return;
  if (!confirm('Xóa mục này khỏi Kho Phương tiện & Thiết bị?')) return;
  equipItems = equipItems.filter(x => x.id !== equipEditingId);
  saveEquipItems();
  closeEquipEditModal();
  renderEquipTab();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
}

function copyEquipZaloSummary() {
  if (!equipItems.length) {
    if (typeof showToast === 'function') showToast('Kho phương tiện & thiết bị đang trống.', 'warn');
    return;
  }
  const lines = ['🚒 TỔNG HỢP PHƯƠNG TIỆN & THIẾT BỊ PCCC ĐỘI CHKN'];
  for (const catKey of ['vehicle', 'water', 'extinguisher', 'gear']) {
    const list = equipItems.filter(x => x.category === catKey);
    if (!list.length) continue;
    const cat = EQUIP_CATEGORIES[catKey];
    lines.push(`\n${cat.icon} ${cat.label.toUpperCase()}:`);
    for (const it of list) {
      const ev = evaluateEquipItemAlert(it);
      const plateTxt = it.plateNo ? ` [${it.plateNo}]` : '';
      const expTxt = (ev.status === 'expired' || ev.status === 'soon') ? ` (${ev.label})` : '';
      const specTxt = buildEquipSpecsDisplay(it);
      lines.push(`• ${it.name}${plateTxt}: ${it.qty} ${it.unit}${specTxt ? ` (${specTxt})` : ''}${expTxt}`);
    }
  }
  const text = lines.join('\n');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      if (typeof showToast === 'function') showToast('📋 Đã copy bản tóm tắt thiết bị — sẵn sàng dán vào Zalo!', 'ok');
    }).catch(() => prompt('Copy nội dung bên dưới:', text));
  } else {
    prompt('Copy nội dung bên dưới:', text);
  }
}

async function exportEquipXlsx() {
  if (!equipItems.length) {
    if (typeof showToast === 'function') showToast('Kho phương tiện & thiết bị đang trống.', 'warn');
    return;
  }
  const XLSXLib = typeof ensureLib === 'function' ? await ensureLib('XLSX') : window.XLSX;
  if (!XLSXLib) return alert('Chưa tải được thư viện xuất Excel (XLSX).');
  const rows = equipItems.map((it, idx) => ({
    STT: idx + 1,
    'Nhóm thiết bị': (EQUIP_CATEGORIES[it.category] || EQUIP_CATEGORIES.gear).label,
    'Tên phương tiện / Hạng mục': it.name,
    'Biển số / Số hiệu': it.plateNo || '',
    'Mã TS / Serial': it.assetCode || '',
    'Hãng / Model': it.brandModel || '',
    'Dung tích / Công suất': it.capacity || '',
    'Năm SX': it.year || '',
    'Số lượng': it.qty,
    'Đơn vị': it.unit,
    'Vị trí': it.location || '',
    'Hạn kiểm định / ĐK': it.expiry || '',
    'Hạn bảo hiểm': it.insuranceExpiry || '',
    'Trạng thái': it.statusText || '',
    'Thông số chính': it.specsShort || '',
    'Ghi chú': it.note || '',
    'Nguồn cập nhật': it.sourceFile || ''
  }));
  const wb = XLSXLib.utils.book_new();
  const ws = XLSXLib.utils.json_to_sheet(rows);
  XLSXLib.utils.book_append_sheet(wb, ws, 'Kho_PhuongTien_CHKN');
  const out = XLSXLib.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const fname = `CHKN_PhuongTien_ThietBi_${new Date().toISOString().slice(0, 10)}.xlsx`;
  if (typeof openSmartExportModal === 'function') openSmartExportModal(blob, fname, 'hrExport');
  else if (typeof downloadBlobRaw === 'function') downloadBlobRaw(blob, fname);
}

function renderEquipTab() {
  updateEquipTabBadge();

  // 1. Tính KPI 4 nhóm & cảnh báo kiểm định/bảo hiểm
  const sumQty = cat => equipItems.filter(x => x.category === cat).reduce((a, b) => a + (Number(b.qty) || 0), 0);
  const waterM3 = equipItems.filter(x => x.category === 'water').reduce((a, b) => a + parseEquipVolumeM3(`${b.name} ${b.capacity} ${b.specsShort}`), 0);
  const alertSum = getEquipAlertSummary();

  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setT('eqKpiVehicle', String(sumQty('vehicle')));
  setT('eqKpiVehicleSub', `${equipItems.filter(x => x.category === 'vehicle').length} dòng xe`);
  setT('eqKpiWater', String(sumQty('water')));
  setT('eqKpiWaterSub', waterM3 > 0 ? `~${Math.round(waterM3).toLocaleString('vi-VN')} m³ dự trữ` : 'Bể & trụ khu vực');
  setT('eqKpiExtinguisher', String(sumQty('extinguisher')));
  setT('eqKpiExtinguisherSub', `${equipItems.filter(x => x.category === 'extinguisher').length} loại bình/SCBA`);
  setT('eqKpiGear', String(sumQty('gear')));
  setT('eqKpiGearSub', alertSum.total ? `⚠️ ${alertSum.expired ? alertSum.expired + ' quá hạn · ' : ''}${alertSum.soon ? alertSum.soon + ' sắp hạn' : ''}` : 'Toàn bộ ổn định');

  // Banner cảnh báo hạn đăng kiểm / kiểm định / bảo hiểm
  const alertStrip = document.getElementById('equipAlertStrip');
  if (alertStrip) {
    if (alertSum.total > 0) {
      alertStrip.hidden = false;
      const topList = alertSum.items.slice(0, 4).map(a =>
        `<b>${esc(a.item.name)}${a.item.plateNo ? ` (${esc(a.item.plateNo)})` : ''}</b>: ${esc(a.ev.label)}`
      ).join(' · ');
      alertStrip.innerHTML = `<div class="msg ${alertSum.expired ? 'err' : 'warn'} small" style="margin-top:8px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span>⚠️ <b>${alertSum.total} phương tiện / thiết bị cần lưu ý:</b> ${topList}${alertSum.total > 4 ? ` … (+${alertSum.total - 4})` : ''}</span>
        <button type="button" class="btn sm" onclick="setEquipAlertFilter('warn')">Lọc mục cảnh báo</button>
      </div>`;
    } else {
      alertStrip.hidden = true;
      alertStrip.innerHTML = '';
    }
  }

  // Cập nhật nút lọc active
  document.querySelectorAll('[data-eq-cat]').forEach(btn => {
    btn.classList.toggle('teal', btn.dataset.eqCat === equipFilterCat);
  });
  document.querySelectorAll('[data-eq-alert]').forEach(btn => {
    btn.classList.toggle('teal', btn.dataset.eqAlert === equipFilterAlert);
  });

  // 2. Lọc danh sách
  const q = eqNorm(equipSearchText);
  const filtered = equipItems.filter(it => {
    if (equipFilterCat !== 'all' && it.category !== equipFilterCat) return false;
    if (equipFilterAlert === 'warn') {
      const ev = evaluateEquipItemAlert(it);
      if (ev.status !== 'expired' && ev.status !== 'soon') return false;
    }
    if (q) {
      const hay = eqNorm(`${it.name} ${it.plateNo} ${it.assetCode} ${it.brandModel} ${it.capacity} ${it.location} ${it.specsShort} ${it.statusText} ${it.note}`);
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tbody = document.getElementById('equipTableBody');
  if (!tbody) return;
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:24px" class="muted small">${
      equipItems.length
        ? 'Không tìm thấy phương tiện / thiết bị nào khớp bộ lọc hiện tại.'
        : 'Kho phương tiện & thiết bị đang trống. Hãy bấm <b>📥 Quét / Nạp file</b> (Excel, Word, PDF, Ảnh) hoặc <b>Khôi phục dữ liệu từ Drive (22 mục)</b>!'
    }</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(it => {
    const cat = EQUIP_CATEGORIES[it.category] || EQUIP_CATEGORIES.gear;
    const ev = evaluateEquipItemAlert(it);
    const pillCls = ev.status === 'expired' ? 'expired' : (ev.status === 'soon' ? 'soon' : (ev.status === 'valid' ? 'valid' : 'none'));
    const statusBadge = ev.status !== 'none'
      ? `<span class="pill ${pillCls}">${esc(ev.label)}</span>`
      : `<span class="pill none">${esc(it.statusText || 'Sẵn sàng')}</span>`;
    const metaSub = [it.plateNo ? `Biển số: ${it.plateNo}` : '', it.location ? `📍 ${it.location}` : ''].filter(Boolean).join(' · ');
    const specLine = buildEquipSpecsDisplay(it) || '—';
    return `
      <tr class="eq-row" style="cursor:pointer" data-eq-id="${esc(it.id)}" onclick="openEquipEditModal(this.dataset.eqId)">
        <td data-label="Tên">
          <b>${esc(it.name)}</b>
          ${metaSub ? `<div class="small muted">${esc(metaSub)}</div>` : ''}
        </td>
        <td data-label="Nhóm" style="white-space:nowrap">${cat.icon} ${esc(cat.short)}</td>
        <td data-label="SL" style="white-space:nowrap"><b>${esc(it.qty)}</b> ${esc(it.unit)}</td>
        <td data-label="Thông số" class="small">${esc(specLine)}</td>
        <td data-label="Trạng thái" style="white-space:nowrap">${statusBadge}</td>
      </tr>
    `;
  }).join('');
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    const initialized = localStorage.getItem(EQUIP_STORAGE_KEY) !== null;
    loadEquipItems();
    if (!initialized && !equipItems.length) {
      seedVerifiedDriveEquipment(true);
    } else {
      renderEquipTab();
    }
  });
}
