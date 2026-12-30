/* ==========================================================================
   09C. XUẤT HỒ SƠ NHÂN SỰ & ĐÀO TẠO (EXCEL 4 SHEET · WORD CV .DOCX · TRUNG TÂM XUẤT)
   ========================================================================== */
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

async function exportFullXlsx(isBackup = false, customList = null, scopeLabel = '', opts = null) {
  const hasExplicitList = Array.isArray(customList);
  const targetList = hasExplicitList ? customList : records;
  const hideExpired = !isBackup && !!(opts && opts.hideExpired);
  if (!targetList.length) {
    if (!hasExplicitList && typeof state !== 'undefined' && state.staff && state.staff.length) {
      if (confirm('Bảng Hồ sơ (Tab 5) hiện chưa có dữ liệu. Tự đồng bộ danh sách nhân sự từ Tab 1 sang rồi xuất Excel ngay?')) {
        await syncScheduleStaffToRecords();
        if (records.length) return exportFullXlsx(isBackup, null, scopeLabel, opts);
      }
      return;
    }
    return alert(hasExplicitList ? 'Không có dữ liệu nhân sự phù hợp để xuất.' : 'Chưa có dữ liệu nhân sự để xuất.');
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
  const hideExpNote = hideExpired ? ' · Đã ẩn các môn hết hạn' : '';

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
    { r: 2, ht: 18, cells: [{ c: 1, s: 9, v: `Đơn vị: Trung tâm Điều hành Sân bay Đà Nẵng — ${unitName} · Ngày xuất: ${dd}/${mm}/${yyyy}${hideExpNote} · Chuẩn A4 Times New Roman` }] },
    { r: 3, ht: 28, cells: s1Headers.map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];
  targetList.forEach((rawRec, idx) => {
    const r = ensureRecordShape(rawRec);
    const meta = enrichRecordWithStaffMeta(r);
    const st = summarizeTrainingStats(r);
    const shownExpired = hideExpired ? 0 : st.expired;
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
      { c: 19, s: shownExpired > 0 ? 14 : zC, v: shownExpired },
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
    { r: 2, ht: 18, cells: [{ c: 1, s: 9, v: `Ngày xuất: ${dd}/${mm}/${yyyy}${hideExpNote} · Chú thích màu: Xanh = Còn hạn · Vàng = Sắp hết hạn · Đỏ = Quá hạn · Xám = Chưa ĐT / Miễn` }] },
    { r: 3, ht: 30, cells: matrixHeaders.map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];
  targetList.forEach((rawRec, idx) => {
    const r = ensureRecordShape(rawRec);
    const meta = enrichRecordWithStaffMeta(r);
    const st = summarizeTrainingStats(r);
    const shownExpired = hideExpired ? 0 : st.expired;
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
      { c: 8, s: shownExpired > 0 ? 14 : zC, v: shownExpired }
    ];
    subjectCatalog.forEach((s, sIdx) => {
      const t = trMap.get(Number(s.stt)) || { stt: s.stt, chuyenDe: s.name, namHoc: '', daoTaoLai: '', canCu: '' };
      const ev = evaluateTrainingItem(t);
      if (hideExpired && ev.status === 'expired') {
        cells.push({ c: 9 + sIdx, s: 19, v: '' });
      } else {
        const cellStyle = ev.status === 'expired' ? 14 : ev.status === 'soon' ? 13 : ev.status === 'valid' ? 12 : 19;
        cells.push({ c: 9 + sIdx, s: cellStyle, v: formatMatrixCellForTraining(t) });
      }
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
    { r: 2, ht: 18, cells: [{ c: 1, s: 9, v: `Đơn vị: ${unitName} · Ngày xuất: ${dd}/${mm}/${yyyy}${hideExpNote} · Tổng số hồ sơ: ${targetList.length} CBCNV` }] },
    { r: 3, ht: 26, cells: s4Headers.map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];
  let s4RowNum = 4;
  targetList.forEach(rawRec => {
    const r = ensureRecordShape(rawRec);
    const meta = enrichRecordWithStaffMeta(r);
    (r.trainings || []).forEach(t => {
      const ev = evaluateTrainingItem(t);
      if (hideExpired && ev.status === 'expired') return;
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
exportFullXlsx._supportsHideExpiredOpt = true;

function escXml(s) {
  return String(s || '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function resolveUnitLeaderName() {
  if (typeof state !== 'undefined' && state) {
    const cfgName = state.config && String(state.config.leaderName || state.config.doiTruong || '').trim();
    if (cfgName) return cfgName;
    if (Array.isArray(state.staff)) {
      const hit = state.staff.find(p => {
        if (!p || p.active === false || !p.name) return false;
        const rl = norm(p.title || p.role || '');
        return /doi truong/.test(rl) && !/(pho|pdt)/.test(rl);
      });
      if (hit && hit.name) return String(hit.name).trim();
    }
  }
  if (typeof records !== 'undefined' && Array.isArray(records)) {
    const recHit = records.find(r => {
      if (!r || !r.hoTen) return false;
      const cv = norm(r.chucVu || '');
      return /doi truong/.test(cv) && !/(pho|pdt)/.test(cv);
    });
    if (recHit && recHit.hoTen) return String(recHit.hoTen).trim();
  }
  return 'Nguyễn Thanh Quý';
}

function normalizeAvatarForDocx(dataUrl) {
  const s = String(dataUrl || '').trim();
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/i.exec(s);
  if (!m) return Promise.resolve(null);
  const subType = m[1].toLowerCase();
  if (subType === 'png') return Promise.resolve({ ext: 'png', base64: m[2] });
  if (subType === 'jpg' || subType === 'jpeg') return Promise.resolve({ ext: 'jpg', base64: m[2] });
  if (typeof document === 'undefined' || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const cvs = document.createElement('canvas');
      try {
        cvs.width = img.naturalWidth || img.width || 150;
        cvs.height = img.naturalHeight || img.height || 200;
        const ctx = cvs.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, cvs.width, cvs.height);
        ctx.drawImage(img, 0, 0, cvs.width, cvs.height);
        const out = cvs.toDataURL('image/jpeg', 0.88);
        const b64 = out.split(',')[1] || '';
        resolve(b64 ? { ext: 'jpg', base64: b64 } : null);
      } catch (_) {
        resolve(null);
      } finally {
        cvs.width = 0;
        cvs.height = 0;
      }
    };
    img.onerror = () => resolve(null);
    img.src = s;
  });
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
  const leaderName = resolveUnitLeaderName();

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
    if (r.avatar && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(String(r.avatar).trim())) {
      const avData = await normalizeAvatarForDocx(r.avatar);
      if (avData && avData.base64) {
        const mediaName = `image${mediaCounter}.${avData.ext}`;
        imgRelId = `rIdImg${mediaCounter}`;
        putZipStored(pureEntries, `word/media/${mediaName}`, base64ToUint8(avData.base64));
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
          <w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="380"/></w:pPr>${docxRun(leaderName, { b: true, sz: 19, color: '0F172A' })}</w:p>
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

