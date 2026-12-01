/* ==========================================================================
   16. KHO THIẾT BỊ & HẠ TẦNG PCCC CHKN — PHÂN HỆ THỬ NGHIỆM TÁCH RIÊNG (TAB 10)
       - Cô lập 100% tại localStorage key riêng (chkn.equipment.sandbox.v1)
         để người dùng tự do test, nạp file thật & đánh giá trước khi đưa vào chính thức.
       - Tự động đọc mọi nguồn (Excel .xlsx/.xls/.csv, Word .docx, PDF, TXT),
         phân loại 4 nhóm chuẩn CHKN, rút gọn thông số vắn tắt (chống tràn lan),
         xem trước & chống ghi trùng trước khi lưu.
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

function loadEquipItems() {
  try {
    const raw = JSON.parse(localStorage.getItem(EQUIP_STORAGE_KEY) || '[]');
    equipItems = Array.isArray(raw) ? raw : [];
  } catch (_) {
    equipItems = [];
  }
}

function saveEquipItems() {
  try {
    localStorage.setItem(EQUIP_STORAGE_KEY, JSON.stringify(equipItems));
  } catch (e) {
    if (typeof showToast === 'function') showToast('⚠️ Không lưu được dữ liệu Kho thiết bị: ' + (e.message || e), 'err');
  }
  updateEquipTabBadge();
}

function updateEquipTabBadge() {
  const b = document.getElementById('bdgEquip');
  if (b) b.textContent = `${equipItems.length} mục`;
}

function classifyEquipCategory(text) {
  const n = eqNorm(text);
  if (/(xe\s*chua\s*chay|xe\s*cuu\s*hoa|xe\s*bon|xe\s*chi\s*huy|xe\s*cuu\s*nan|rosenbauer|panther|oshkosh|morita|iveco|kamaz|bom\s*chua\s*chay\s*di\s*dong|o\s*to\s*chua\s*chay)/.test(n)) {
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
  if (!raw) return { status: 'none', label: '—' };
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
  if (!dt || isNaN(dt.getTime())) return { status: 'valid', label: raw };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((dt.getTime() - today.getTime()) / 86400000);
  if (diffDays < 0) return { status: 'expired', label: `Quá hạn (${raw})` };
  if (diffDays <= 60) return { status: 'soon', label: `Còn ${diffDays} ngày (${raw})` };
  return { status: 'valid', label: `Còn hạn (${raw})` };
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
    if (cleaned.length >= 4) break;
  }
  const joined = cleaned.join(' · ');
  return joined.length > 130 ? joined.slice(0, 127) + '…' : joined;
}

function makeEquipIdentityKey(item) {
  const nName = eqNorm(item.name);
  const nLoc = eqNorm(item.location || '');
  return `${nName}|${nLoc}`;
}

function parseEquipRowsFromTable(rows, sourceName) {
  if (!Array.isArray(rows) || rows.length < 2) return [];
  // Tìm dòng tiêu đề trong 8 dòng đầu
  let hdrIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < Math.min(8, rows.length); i++) {
    const line = (rows[i] || []).map(c => eqNorm(c)).join(' ');
    let sc = 0;
    if (/(ten\s*thiet\s*bi|ten\s*phuong\s*tien|hang\s*muc|ten\s*tai\s*san|chung\s*loai|phuong\s*tien|thiet\s*bi)/.test(line)) sc += 3;
    if (/(so\s*luong|\bsl\b)/.test(line)) sc += 2;
    if (/(thong\s*so|dung\s*tich|cong\s*suat|bien\s*so|vi\s*tri|han|kiem\s*dinh|tinh\s*trang)/.test(line)) sc += 2;
    if (sc > bestScore) { bestScore = sc; hdrIdx = i; }
  }

  const headers = (rows[hdrIdx] || []).map(c => eqClean(c));
  const normHeaders = headers.map(h => eqNorm(h));

  const findCol = rx => normHeaders.findIndex(h => rx.test(h));
  const cName = findCol(/(ten\s*thiet\s*bi|ten\s*phuong\s*tien|hang\s*muc|ten\s*tai\s*san|chung\s*loai|loai\s*thiet\s*bi|ten\s*hang|thiet\s*bi|phuong\s*tien)/);
  const cCat = findCol(/(nhom|phan\s*loai|loai)/);
  const cQty = findCol(/(so\s*luong|\bsl\b|tong\s*so)/);
  const cUnit = findCol(/(don\s*vi\s*tinh|\bdvt\b|don\s*vi)/);
  const cLoc = findCol(/(vi\s*tri|khu\s*vuc|tram|noi\s*bo\s*tri|bo\s*tri)/);
  const cExp = findCol(/(han\s*kiem\s*dinh|han\s*dang\s*kiem|han\s*su\s*dung|ngay\s*het\s*han|kiem\s*dinh|dang\s*kiem)/);
  const cStatus = findCol(/(tinh\s*trang|trang\s*thai)/);
  const cSpec = findCol(/(thong\s*so|ky\s*thuat|mo\s*ta|dung\s*tich|cong\s*suat|bien\s*so|nam\s*sx|ghi\s*chu)/);

  const nameCol = cName >= 0 ? cName : (normHeaders[0] === 'stt' || normHeaders[0] === 'tt' ? 1 : 0);
  const out = [];

  for (let r = hdrIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const name = eqClean(row[nameCol]);
    if (!name || name.length < 2) continue;
    const nn = eqNorm(name);
    if (/^(tong\s*cong|cong|stt|tt|ghi\s*chu|nguoi\s*lap|truong\s*doi)$/.test(nn)) continue;

    const qty = cQty >= 0 && eqClean(row[cQty]) ? parseEquipQty(row[cQty]) : 1;
    const unit = cUnit >= 0 ? eqClean(row[cUnit]) : '';
    const location = cLoc >= 0 ? eqClean(row[cLoc]) : '';
    const expiry = cExp >= 0 ? eqClean(row[cExp]) : '';
    const statusText = cStatus >= 0 ? eqClean(row[cStatus]) : 'Sẵn sàng';

    // Gom tối đa 4 thông số ngắn từ các cột kỹ thuật
    const specParts = [];
    if (cSpec >= 0 && eqClean(row[cSpec])) specParts.push(eqClean(row[cSpec]));
    for (let ci = 0; ci < headers.length; ci++) {
      if ([nameCol, cCat, cQty, cUnit, cLoc, cExp, cStatus, cSpec].includes(ci)) continue;
      if (normHeaders[ci] === 'stt' || normHeaders[ci] === 'tt') continue;
      const val = eqClean(row[ci]);
      if (!val || val === '-' || val === '0') continue;
      const lbl = headers[ci];
      specParts.push(lbl ? `${lbl}: ${val}` : val);
    }

    const catHint = `${cCat >= 0 ? row[cCat] : ''} ${name} ${specParts.join(' ')}`;
    const category = classifyEquipCategory(catHint);
    const defaultUnit = category === 'vehicle' ? 'chiếc' : (category === 'water' ? 'bể/trụ' : (category === 'extinguisher' ? 'bình' : 'bộ'));

    out.push({
      name,
      category,
      qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
      unit: unit || defaultUnit,
      location,
      specsShort: condenseEquipSpecs(specParts),
      expiry,
      statusText: statusText || 'Sẵn sàng',
      sourceFile: sourceName
    });
  }
  return out;
}

function parseEquipLinesFromText(rawText, sourceName) {
  const lines = String(rawText || '').split(/\r?\n/).map(l => eqClean(l)).filter(Boolean);
  const out = [];
  const rxItem = /(xe\s*chữa\s*cháy|xe\s*cứu\s*hỏa|xe\s*bồn|rosenbauer|panther|oshkosh|bể\s*nước|trụ\s*nước|họng\s*nước|bình\s*chữa\s*cháy|bình\s*bột|bình\s*co2|scba|bình\s*khí\s*thở|kìm\s*cắt|banh\s*cắt|quần\s*áo\s*chống\s*cháy|máy\s*bơm\s*chữa\s*cháy|vòi\s*chữa\s*cháy)/i;

  for (const line of lines) {
    if (line.length < 6 || !rxItem.test(line)) continue;
    const qtyMatch = line.match(/(\d+(?:[.,]\d+)?)\s*(chiếc|xe|bể|trụ|họng|bình|bộ|cái|cuộn|máy)/i);
    const qty = qtyMatch ? parseEquipQty(qtyMatch[1]) : 1;
    const unit = qtyMatch ? qtyMatch[2].toLowerCase() : '';
    const expMatch = line.match(/(?:hạn|kiểm\s*định|đăng\s*kiểm)[^0-9]{0,12}(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{1,2}[\/\-]\d{4})/i);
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
      location: '',
      specsShort: condenseEquipSpecs([rest || line]),
      expiry: expMatch ? expMatch[1] : '',
      statusText: 'Sẵn sàng',
      sourceFile: sourceName
    });
  }
  return out;
}

async function parseSingleEquipFile(file) {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    const XLSXLib = typeof ensureLib === 'function' ? await ensureLib('XLSX') : window.XLSX;
    if (!XLSXLib) throw new Error('Chưa tải được thư viện đọc Excel (XLSX).');
    const buf = await file.arrayBuffer();
    const wb = XLSXLib.read(buf, { type: 'array', cellDates: false });
    const all = [];
    for (const sName of wb.SheetNames) {
      const ws = wb.Sheets[sName];
      const rows = XLSXLib.utils.sheet_to_json(ws, { header: 1, defval: '' });
      all.push(...parseEquipRowsFromTable(rows, `${file.name} (${sName})`));
    }
    return all;
  }

  if (lower.endsWith('.docx')) {
    const JSZipLib = typeof ensureLib === 'function' ? await ensureLib('JSZip') : window.JSZip;
    if (!JSZipLib) throw new Error('Chưa tải được thư viện đọc Word (JSZip).');
    const zip = await JSZipLib.loadAsync(await file.arrayBuffer());
    const xmlFile = zip.file('word/document.xml');
    if (!xmlFile) return [];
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
      out.push(...parseEquipRowsFromTable(rows, file.name));
    }
    if (!out.length) {
      const fullText = Array.from(doc.getElementsByTagName('w:p')).map(p =>
        Array.from(p.getElementsByTagName('w:t')).map(t => t.textContent || '').join('')
      ).join('\n');
      out.push(...parseEquipLinesFromText(fullText, file.name));
    }
    return out;
  }

  if (lower.endsWith('.pdf')) {
    const pdfLib = typeof ensureLib === 'function' ? await ensureLib('pdfjsLib') : window.pdfjsLib;
    if (!pdfLib) throw new Error('Chưa tải được thư viện đọc PDF.');
    const pdf = await pdfLib.getDocument({ data: await file.arrayBuffer() }).promise;
    let text = '';
    for (let p = 1; p <= Math.min(pdf.numPages, 25); p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      text += tc.items.map(it => it.str || '').join(' ') + '\n';
    }
    return parseEquipLinesFromText(text, file.name);
  }

  // .txt hoặc văn bản thuần
  const txt = await file.text();
  return parseEquipLinesFromText(txt, file.name);
}

async function handleEquipFilesSelected(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  equipPendingFiles = files.map(f => f.name);
  const parsedAll = [];
  const errors = [];

  for (const f of files) {
    try {
      const items = await parseSingleEquipFile(f);
      parsedAll.push(...items);
    } catch (err) {
      errors.push(`${f.name}: ${err.message || err}`);
    }
  }

  const existingByKey = new Map(equipItems.map(it => [makeEquipIdentityKey(it), it]));
  const dedup = new Map();
  for (const it of parsedAll) {
    const k = makeEquipIdentityKey(it);
    if (!dedup.has(k)) {
      const prev = existingByKey.get(k) || null;
      const isSame = prev
        && Number(prev.qty) === Number(it.qty)
        && eqClean(prev.specsShort) === eqClean(it.specsShort)
        && eqClean(prev.expiry) === eqClean(it.expiry)
        && eqClean(prev.statusText) === eqClean(it.statusText);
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
    box.innerHTML = `<div class="msg warn small">⚠️ Chưa nhận diện được dòng thiết bị nào từ <b>${esc(equipPendingFiles.join(', '))}</b>.${errors.length ? '<br>' + esc(errors.join(' · ')) : ' Hãy dùng file Excel có cột Tên thiết bị / Số lượng / Thông số, hoặc bấm "Nạp mẫu CHKN" để xem định dạng.'} <button type="button" class="btn sm ghost" onclick="clearEquipImportPreview()">Đóng</button></div>`;
    return;
  }

  const newCnt = equipPendingImport.filter(x => x.action === 'new').length;
  const updCnt = equipPendingImport.filter(x => x.action === 'update').length;
  const dupCnt = equipPendingImport.filter(x => x.action === 'dup').length;

  const rowsHtml = equipPendingImport.map((it, idx) => {
    const cat = EQUIP_CATEGORIES[it.category] || EQUIP_CATEGORIES.gear;
    const badge = it.action === 'new'
      ? '<span class="pill valid">🟢 Mới</span>'
      : (it.action === 'update' ? '<span class="pill soon">🟡 Cập nhật</span>' : '<span class="pill none">⚪ Trùng (bỏ qua)</span>');
    return `
      <tr style="${it.action === 'dup' ? 'opacity:.6' : ''}">
        <td style="text-align:center"><input type="checkbox" ${it.checked ? 'checked' : ''} ${it.action === 'dup' ? 'disabled' : ''} onchange="equipPendingImport[${idx}].checked=this.checked" /></td>
        <td>${badge}</td>
        <td><b>${esc(it.name)}</b>${it.location ? `<div class="small muted">📍 ${esc(it.location)}</div>` : ''}</td>
        <td>${cat.icon} ${esc(cat.short)}</td>
        <td><b>${esc(it.qty)}</b> ${esc(it.unit)}</td>
        <td class="small">${esc(it.specsShort || '—')}</td>
      </tr>
    `;
  }).join('');

  box.hidden = false;
  box.innerHTML = `
    <div class="panel-band" style="border:1px solid var(--teal);margin-top:10px">
      <div class="row center between" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <div class="row center" style="gap:6px;flex-wrap:wrap">
          <b>📋 Xem trước cập nhật Kho thiết bị (${equipPendingFiles.length} file):</b>
          <span class="pill valid">🟢 ${newCnt} mới</span>
          ${updCnt ? `<span class="pill soon">🟡 ${updCnt} cập nhật</span>` : ''}
          ${dupCnt ? `<span class="pill none">⚪ ${dupCnt} trùng (bỏ qua)</span>` : ''}
        </div>
        <div class="row center" style="gap:6px">
          <button type="button" class="btn sm teal" onclick="commitEquipImportPreview()">✅ Xác nhận cập nhật vào Kho</button>
          <button type="button" class="btn sm ghost" onclick="clearEquipImportPreview()">✕ Hủy</button>
        </div>
      </div>
      ${errors.length ? `<div class="msg warn small" style="margin-bottom:8px">⚠️ ${esc(errors.join(' · '))}</div>` : ''}
      <div class="table-wrap" style="max-height:280px;overflow:auto">
        <table>
          <thead>
            <tr>
              <th style="width:36px">Chọn</th>
              <th>Loại</th>
              <th>Tên thiết bị / Hạng mục</th>
              <th>Nhóm</th>
              <th>Số lượng</th>
              <th>Thông số rút gọn</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;
}

function clearEquipImportPreview() {
  equipPendingImport = [];
  equipPendingFiles = [];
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
    if (it.prevId && byId.has(it.prevId)) {
      const target = byId.get(it.prevId);
      target.category = it.category;
      target.qty = it.qty;
      target.unit = it.unit || target.unit;
      if (it.location) target.location = it.location;
      if (it.specsShort) target.specsShort = it.specsShort;
      if (it.expiry) target.expiry = it.expiry;
      if (it.statusText) target.statusText = it.statusText;
      target.sourceFile = it.sourceFile;
      target.updatedAt = nowIso;
      updated++;
    } else {
      const newObj = {
        id: 'eq_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        name: it.name,
        category: it.category,
        qty: it.qty,
        unit: it.unit,
        location: it.location || '',
        specsShort: it.specsShort || '',
        expiry: it.expiry || '',
        statusText: it.statusText || 'Sẵn sàng',
        sourceFile: it.sourceFile || 'Nhập file',
        updatedAt: nowIso
      };
      equipItems.push(newObj);
      added++;
    }
  }

  saveEquipItems();
  clearEquipImportPreview();
  renderEquipTab();
  if (typeof showToast === 'function') {
    showToast(`✅ Đã cập nhật Kho thiết bị: +${added} mục mới, ${updated} mục cập nhật!`, 'ok');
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
      equipItems.push({ id: 'eq_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6), ...s, updatedAt: nowIso });
      added++;
    }
  }
  saveEquipItems();
  renderEquipTab();
  if (!silent && typeof showToast === 'function') {
    showToast(`☁️ Đã nạp ${added} hạng mục thiết bị thực tế của Đội CHKN từ Google Drive!`, 'ok');
  }
}

function loadSampleChknEquipment() {
  if (equipItems.length && !confirm('Nạp bổ sung / khôi phục 22 hạng mục thiết bị thực tế của Đội CHKN (tổng hợp từ Phương án PCCC 2025 & QĐ 238-CHK trên Google Drive)?')) return;
  seedVerifiedDriveEquipment(false);
}

function clearAllEquipSandbox() {
  if (!equipItems.length) return;
  if (!confirm(`Xóa toàn bộ ${equipItems.length} mục trong Kho thiết bị thử nghiệm? (Không ảnh hưởng bất kỳ dữ liệu nào của Tab 0–9)`)) return;
  equipItems = [];
  saveEquipItems();
  clearEquipImportPreview();
  renderEquipTab();
  if (typeof showToast === 'function') showToast('🗑️ Đã xóa sạch dữ liệu thử nghiệm Kho thiết bị.', 'warn');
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
  setVal('eqInpQty', item ? item.qty : 1);
  setVal('eqInpUnit', item ? item.unit : 'chiếc');
  setVal('eqInpLoc', item ? item.location : '');
  setVal('eqInpExp', item ? item.expiry : '');
  setVal('eqInpStatus', item ? item.statusText : 'Sẵn sàng');
  setVal('eqInpSpecs', item ? item.specsShort : '');
  const titleEl = document.getElementById('eqModalTitle');
  if (titleEl) titleEl.textContent = item ? '✏️ Sửa thông tin thiết bị' : '➕ Thêm thiết bị vào Kho CHKN';
  const delBtn = document.getElementById('btnEqDelete');
  if (delBtn) delBtn.hidden = !item;
  document.getElementById('equipEditModal')?.classList.add('open');
}

function closeEquipEditModal() {
  document.getElementById('equipEditModal')?.classList.remove('open');
}

function saveEquipEditModal() {
  const name = eqClean(document.getElementById('eqInpName')?.value);
  if (!name) return alert('Hãy nhập tên thiết bị / hạng mục.');
  const payload = {
    name,
    category: document.getElementById('eqInpCat')?.value || 'gear',
    qty: Math.max(0, Number(document.getElementById('eqInpQty')?.value) || 1),
    unit: eqClean(document.getElementById('eqInpUnit')?.value) || 'cái',
    location: eqClean(document.getElementById('eqInpLoc')?.value),
    expiry: eqClean(document.getElementById('eqInpExp')?.value),
    statusText: eqClean(document.getElementById('eqInpStatus')?.value) || 'Sẵn sàng',
    specsShort: eqClean(document.getElementById('eqInpSpecs')?.value),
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
  if (typeof showToast === 'function') showToast('✅ Đã lưu thông tin thiết bị!', 'ok');
}

function deleteCurrentEquipItem() {
  if (!equipEditingId) return;
  if (!confirm('Xóa thiết bị này khỏi Kho thử nghiệm?')) return;
  equipItems = equipItems.filter(x => x.id !== equipEditingId);
  saveEquipItems();
  closeEquipEditModal();
  renderEquipTab();
}

function copyEquipZaloSummary() {
  if (!equipItems.length) {
    if (typeof showToast === 'function') showToast('Kho thiết bị đang trống.', 'warn');
    return;
  }
  const lines = ['🚒 TỔNG HỢP KHO THIẾT BỊ & HẠ TẦNG ĐỘI CHKN'];
  for (const catKey of ['vehicle', 'water', 'extinguisher', 'gear']) {
    const list = equipItems.filter(x => x.category === catKey);
    if (!list.length) continue;
    const cat = EQUIP_CATEGORIES[catKey];
    lines.push(`\n${cat.icon} ${cat.label.toUpperCase()}:`);
    for (const it of list) {
      const exp = evaluateEquipExpiry(it.expiry);
      const expTxt = (exp.status === 'expired' || exp.status === 'soon') ? ` [${exp.label}]` : '';
      lines.push(`• ${it.name}: ${it.qty} ${it.unit}${it.specsShort ? ` (${it.specsShort})` : ''}${expTxt}`);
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
    if (typeof showToast === 'function') showToast('Kho thiết bị đang trống.', 'warn');
    return;
  }
  const XLSXLib = typeof ensureLib === 'function' ? await ensureLib('XLSX') : window.XLSX;
  if (!XLSXLib) return alert('Chưa tải được thư viện xuất Excel (XLSX).');
  const rows = equipItems.map((it, idx) => ({
    STT: idx + 1,
    'Nhóm thiết bị': (EQUIP_CATEGORIES[it.category] || EQUIP_CATEGORIES.gear).label,
    'Tên thiết bị / Hạng mục': it.name,
    'Số lượng': it.qty,
    'Đơn vị': it.unit,
    'Vị trí': it.location || '',
    'Thông số chính (vắn tắt)': it.specsShort || '',
    'Hạn kiểm định': it.expiry || '',
    'Trạng thái': it.statusText || '',
    'Nguồn cập nhật': it.sourceFile || ''
  }));
  const wb = XLSXLib.utils.book_new();
  const ws = XLSXLib.utils.json_to_sheet(rows);
  XLSXLib.utils.book_append_sheet(wb, ws, 'Kho_Thiet_Bi_CHKN');
  const out = XLSXLib.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const fname = `CHKN_KhoThietBi_${new Date().toISOString().slice(0, 10)}.xlsx`;
  if (typeof openSmartExportModal === 'function') openSmartExportModal(blob, fname, 'hrExport');
  else if (typeof downloadBlobRaw === 'function') downloadBlobRaw(blob, fname);
}

function renderEquipTab() {
  updateEquipTabBadge();

  // 1. Tính KPI 4 nhóm
  const sumQty = cat => equipItems.filter(x => x.category === cat).reduce((a, b) => a + (Number(b.qty) || 0), 0);
  const waterM3 = equipItems.filter(x => x.category === 'water').reduce((a, b) => a + parseEquipVolumeM3(`${b.name} ${b.specsShort}`), 0);
  const alertCnt = equipItems.filter(x => {
    const ev = evaluateEquipExpiry(x.expiry);
    return ev.status === 'expired' || ev.status === 'soon';
  }).length;

  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setT('eqKpiVehicle', String(sumQty('vehicle')));
  setT('eqKpiVehicleSub', `${equipItems.filter(x => x.category === 'vehicle').length} dòng xe`);
  setT('eqKpiWater', String(sumQty('water')));
  setT('eqKpiWaterSub', waterM3 > 0 ? `~${Math.round(waterM3).toLocaleString('vi-VN')} m³ dự trữ` : 'Bể & trụ khu vực');
  setT('eqKpiExtinguisher', String(sumQty('extinguisher')));
  setT('eqKpiExtinguisherSub', `${equipItems.filter(x => x.category === 'extinguisher').length} loại bình/SCBA`);
  setT('eqKpiGear', String(sumQty('gear')));
  setT('eqKpiGearSub', alertCnt ? `⚠️ ${alertCnt} mục cảnh báo hạn` : 'Toàn bộ ổn định');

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
      const ev = evaluateEquipExpiry(it.expiry);
      if (ev.status !== 'expired' && ev.status !== 'soon') return false;
    }
    if (q) {
      const hay = eqNorm(`${it.name} ${it.location} ${it.specsShort} ${it.statusText}`);
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tbody = document.getElementById('equipTableBody');
  if (!tbody) return;
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:24px" class="muted small">${
      equipItems.length
        ? 'Không tìm thấy thiết bị nào khớp bộ lọc hiện tại.'
        : 'Kho thiết bị thử nghiệm đang trống. Hãy bấm <b>📥 Nạp file thiết bị</b> (Excel/Word/PDF/TXT) hoặc bấm <b>🧪 Nạp dữ liệu mẫu CHKN</b> để xem thử!'
    }</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(it => {
    const cat = EQUIP_CATEGORIES[it.category] || EQUIP_CATEGORIES.gear;
    const ev = evaluateEquipExpiry(it.expiry);
    const pillCls = ev.status === 'expired' ? 'expired' : (ev.status === 'soon' ? 'soon' : (ev.status === 'valid' ? 'valid' : 'none'));
    const statusBadge = ev.status !== 'none'
      ? `<span class="pill ${pillCls}">${esc(ev.label)}</span>`
      : `<span class="pill none">${esc(it.statusText || 'Sẵn sàng')}</span>`;
    return `
      <tr style="cursor:pointer" onclick="openEquipEditModal('${esc(it.id)}')">
        <td>
          <b>${esc(it.name)}</b>
          ${it.location ? `<div class="small muted">📍 ${esc(it.location)}</div>` : ''}
        </td>
        <td style="white-space:nowrap">${cat.icon} ${esc(cat.short)}</td>
        <td style="white-space:nowrap"><b>${esc(it.qty)}</b> ${esc(it.unit)}</td>
        <td class="small">${esc(it.specsShort || '—')}</td>
        <td style="white-space:nowrap">${statusBadge}</td>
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
