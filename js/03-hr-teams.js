'use strict';
/* ==========================================================================
   4. QUẢN TRỊ NHÂN SỰ, PHÂN LOẠI CHỨC DANH & NHẬP TỪ FILE CHẤM CÔNG
   ========================================================================== */
function classifyRole(title){
  const x = strip(title);
  for (const k of ['CB', 'TT', 'LX']){
    const words = (state.config.rules[k] || '').split(',').map(strip).filter(Boolean);
    if (words.some(w => x.includes(w))) return k;
  }
  return 'NV';
}

function getDuplicateNameGroups(){
  const byName = new Map();
  for (const p of state.staff){
    if (!p.active) continue;
    const nk = normVN(p.name);
    if (!nk) continue;
    (byName.get(nk) || byName.set(nk, []).get(nk)).push(p);
  }
  return Array.from(byName.values()).filter(arr => arr.length > 1);
}

function formatTitleCaseName(raw){
  const s = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  return s.split(' ').map(w => {
    if (!w) return '';
    if (/^[\[\(][A-Z0-9\-]+[\]\)]$/.test(w)) return w;
    const lower = w.toLocaleLowerCase('vi-VN');
    return lower.charAt(0).toLocaleUpperCase('vi-VN') + lower.slice(1);
  }).join(' ');
}

function staffDisplayName(p, dupSet){
  if (!p) return '';
  const prettyName = formatTitleCaseName(p.name);
  const isDup = dupSet ? dupSet.has(normVN(p.name)) : getDuplicateNameGroups().some(g => normVN(g[0].name) === normVN(p.name));
  if (!isDup) return prettyName;
  const tag = p.code ? p.code : (p.team === 5 ? 'HC' : `Tổ ${p.team || '?'}`);
  return `${prettyName} [${tag}]`;
}

/* Suy ra pha trực (0..3) từ chuỗi ký hiệu ngày công: 12 = Ngày, 6 = Đêm, 6 = Ra ca, NB = Nghỉ */
function inferPhaseFromCodes(codes){
  const exp = ['12', '6', '6', 'NB'], sc = [0, 0, 0, 0];
  codes.forEach((c, i) => {
    const x = c === 'NT' ? 'NB' : c;
    if (!['12', '6', 'NB'].includes(x)) return;
    for (let ph = 0; ph < 4; ph++) if (exp[(i + ph) % 4] === x) sc[ph]++;
  });
  const ord = [0, 1, 2, 3].sort((a, b) => sc[b] - sc[a]);
  return sc[ord[0]] - sc[ord[1]] >= 2 ? ord[0] : -1;
}

/* Chuyển đổi Sheet OpenXML thành mảng 2 chiều (để không phụ thuộc CDN SheetJS khi đọc .xlsx) */
async function readXlsxToMatrixByZip(buf){
  const z = await readZip(buf);
  if (!z.has('xl/workbook.xml')) return null;
  const wb = parseXml(await entryText(z.get('xl/workbook.xml')));
  const rels = parseXml(await entryText(z.get('xl/_rels/workbook.xml.rels')));
  const relMap = new Map(Array.from(rels.getElementsByTagName('Relationship')).map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const sst = z.has('xl/sharedStrings.xml') ? sharedStrings(parseXml(await entryText(z.get('xl/sharedStrings.xml')))) : [];
  const sheets = [];
  for (const s of Array.from(wb.getElementsByTagNameNS(NS, 'sheet'))){
    const name = s.getAttribute('name');
    const path = resolveZipPath('xl/workbook.xml', relMap.get(s.getAttributeNS(NS_R, 'id')), z);
    if (!path || !z.has(path)) continue;
    const sh = new Sheet(parseXml(await entryText(z.get(path))), sst);
    const rNums = Array.from(sh.rows.keys()).sort((a, b) => a - b);
    const rows = [];
    const hiddenRows = new Set();
    for (const rn of rNums){
      const rEl = sh.rows.get(rn);
      if (rEl.getAttribute('hidden') === '1' || rEl.getAttribute('hidden') === 'true') hiddenRows.add(rn - 1);
      const arr = [];
      for (const c of kids(rEl, 'c')) arr[splitRef(c.getAttribute('r')).c - 1] = sh.text(c.getAttribute('r'));
      rows[rn - 1] = Array.from(arr, v => v ?? '');
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    sheets.push({ name, rows, hiddenRows });
  }
  return sheets;
}

function analyzeRosterMatrix(sheetName, rows, hiddenRows){
  let hr = -1, nc = -1, splitLastCol = -1, tc = -1, cc = -1;
  for (let r = 0; r < Math.min(rows.length, 22) && hr < 0; r++){
    const row = rows[r] || [];
    const n = row.map(strip);
    const a = n.findIndex(c => c === 'ho va ten' || c === 'ho ten' || c.includes('ho va ten') || c.includes('ho ten') || c === 'ho dem');
    const b = n.findIndex(c => c.includes('chuc danh') || c.includes('chuc vu'));
    const cd = n.findIndex(c => c === 'ma nv' || c.includes('ma nhan vien') || c === 'msnv' || c === 'ma so');
    if (a >= 0){
      hr = r; nc = a; tc = b; cc = cd;
      if (n[a] === 'ho dem' && n[a + 1] === 'ten') splitLastCol = a + 1;
    }
  }
  if (hr < 0) return null;

  let dayRow = -1, dayCols = [];
  for (let r = Math.max(0, hr - 1); r <= hr + 3 && r < rows.length && !dayCols.length; r++){
    const row = rows[r] || [];
    for (let c = 0; c < row.length && !dayCols.length; c++){
      if (String(row[c]).trim() === '1'){
        const cs = [c]; let k = c + 1;
        while (String(row[k] ?? '').trim() === String(cs.length + 1)){ cs.push(k); k++; }
        if (cs.length >= 28){ dayCols = cs; dayRow = r; }
      }
    }
  }

  let m = null;
  const top = rows.slice(0, 10).map(r => (r || []).map(strip).join(' ')).join(' ');
  const mm = top.match(/thang\s*(\d{1,2})\s*(?:nam|\/|\s)\s*(\d{4})/);
  if (mm){
    const mo = +mm[1], yr = +mm[2];
    if (mo >= 1 && mo <= 12) m = { month: mo, year: yr };
  }
  if (m && dayCols.length) dayCols.length = Math.min(dayCols.length, new Date(Date.UTC(m.year, m.month, 0)).getUTCDate());

  const start = Math.max(hr, dayRow) + 1, people = [];
  let nbCount = 0;
  for (let r = start; r < rows.length; r++){
    if (hiddenRows && hiddenRows.has(r)) continue;
    const row = rows[r] || [];
    let name = String(row[nc] ?? '').trim();
    if (splitLastCol >= 0 && row[splitLastCol]) name = (name + ' ' + String(row[splitLastCol]).trim()).trim();
    const title = tc >= 0 ? String(row[tc] ?? '').trim() : '';
    const sttVal = String(row[0] ?? '').trim();
    if (!name || !/\p{L}/u.test(name)) continue;
    if (/nguoi lap|ghi chu|tong cong|ban giam doc|truong phong|doi truong ky/i.test(strip(name + ' ' + title))) continue;
    if (tc < 0 && !/^\d+$/.test(sttVal)) continue;
    if (tc >= 0 && !title && !/^\d+$/.test(sttVal)) continue;
    const code = cc >= 0 ? String(row[cc] ?? '').trim() : '';
    const codes = dayCols.map(c => String(row[c] ?? '').trim().toUpperCase());
    nbCount += codes.filter(c => c === 'NB').length;
    people.push({ name: name.replace(/\s+/g, ' '), title: title.replace(/\s+/g, ' '), code, codes, excelRow: r + 1 });
  }
  if (!people.length) return null;
  const hasTitleCol = tc >= 0 ? 500 : 0;
  return { sheet: sheetName, people, days: dayCols.length, month: m, hasTitleCol: tc >= 0, score: hasTitleCol + nbCount * 10 + dayCols.length + people.length };
}

async function importRosterFromFile(file){
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 4));
  const isZip = head[0] === 0x50 && head[1] === 0x4B;
  let sheets = null;

  if (isZip){
    sheets = await readXlsxToMatrixByZip(buf);
    // Nếu file .xlsx này có luôn cả sheet Mau 1 và Mau 3, tự động lưu làm File Mẫu gốc ở Tab 4!
    try { await tryRegisterTemplateBuffer(file.name, buf, true); } catch (e) {}
  }
  if (!sheets && !window.XLSX && typeof ensureLib === 'function'){
    try { await ensureLib('XLSX'); } catch (_) {}
  }
  if (!sheets && window.XLSX){
    const wb = XLSX.read(buf, { type: 'array' });
    sheets = wb.SheetNames.map(n => ({
      name: n,
      rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }),
      hiddenRows: new Set((wb.Sheets[n]['!rows'] || []).map((r, i) => r && r.hidden ? i : -1).filter(i => i >= 0))
    }));
  }
  if (!sheets || !sheets.length) throw new Error('Không đọc được file bảng tính. Hãy dùng định dạng .xlsx.');

  let best = null;
  for (const s of sheets){
    const cand = analyzeRosterMatrix(s.name, s.rows, s.hiddenRows);
    if (cand && (!best || cand.score > best.score)) best = cand;
  }
  if (!best) throw new Error('Không tìm thấy bảng nhân sự có cột "Họ và tên" hợp lệ trong file.');

  state.rawImportCache = best;
  applyRosterImport(best);
}

function applyRosterImport(best){
  if (!best || !best.people.length) return;
  const cleanCodeKey = raw => {
    const s = String(raw || '').trim();
    if (!s) return '';
    return typeof extractCleanMnv === 'function' ? extractCleanMnv(s) : s.toUpperCase();
  };
  // Giữ lại ID, ATVSV, Mã NV và Trạm của những người đã có sẵn (ưu tiên khớp Mã NV trước, fallback normVN khi không có Mã NV)
  const prevStaff = state.staff.slice();
  const prevByCode = new Map(), prevByName = new Map();
  for (const p of prevStaff){
    const ck = cleanCodeKey(p.code);
    const nk = normVN(p.name);
    if (ck) prevByCode.set(ck, p);
    if (nk && !prevByName.has(nk)) prevByName.set(nk, p);
  }

  const kws = state.config.kw.split(',').map(strip).filter(Boolean);
  let rows = best.people;
  if (state.config.onlyKw && best.hasTitleCol && kws.length){
    const filtered = rows.filter(r => kws.some(k => strip(r.title).includes(k)));
    if (filtered.length) rows = filtered;
  }

  const hasDays = best.days > 0;
  const usedPrevIds = new Set();
  const codesByPid = new Map();
  let preservedCount = 0;

  const imported = rows.map(r => {
    const ck = cleanCodeKey(r.code);
    const nk = normVN(r.name);
    let prev = null;
    if (ck && prevByCode.has(ck)){
      const cand = prevByCode.get(ck);
      if (!usedPrevIds.has(cand.id)) prev = cand;
    } else if (!ck && nk && prevByName.has(nk)){
      const cand = prevByName.get(nk);
      if (!usedPrevIds.has(cand.id)) prev = cand;
    } else if (ck && nk && prevByName.has(nk)){
      const cand = prevByName.get(nk);
      if (!cleanCodeKey(cand.code) && !usedPrevIds.has(cand.id)) prev = cand;
    }
    let id;
    if (prev){
      id = prev.id;
      usedPrevIds.add(id);
      preservedCount++;
    } else {
      id = uid();
    }
    const rowCodes = Array.isArray(r.codes) ? r.codes : [];
    codesByPid.set(id, rowCodes);
    return {
      id,
      code: r.code || (prev ? prev.code : '') || '',
      name: r.name,
      title: r.title || 'NV Khẩn nguy cứu hỏa',
      group: classifyRole(r.title || ''),
      team: 0,
      station: (prev && prev.station) || '',
      atv: !!(prev && prev.atv),
      active: true,
      phase: hasDays ? inferPhaseFromCodes(rowCodes) : -1,
      hist: []
    };
  });

  // Ánh xạ pha trực sang Tổ 1..4 dựa vào chức danh "Tổ trưởng ... 1..4"
  const phaseToTeam = {}, usedTeams = new Set();
  imported.filter(p => p.group === 'TT' && p.phase >= 0).forEach(p => {
    const m = p.title.match(/(\d)\s*$/);
    if (m && +m[1] >= 1 && +m[1] <= 4 && !(p.phase in phaseToTeam) && !usedTeams.has(+m[1])){
      phaseToTeam[p.phase] = +m[1]; usedTeams.add(+m[1]);
    }
  });
  const freeTeams = [1, 2, 3, 4].filter(n => !usedTeams.has(n));
  [...new Set(imported.map(p => p.phase).filter(x => x >= 0))].sort().forEach(ph => {
    if (!(ph in phaseToTeam)) phaseToTeam[ph] = freeTeams.shift() || 0;
  });

  let lastTTTeam = 1;
  imported.forEach(p => {
    // Kiểm tra nhân sự làm Hành chính (toàn số 8 trong bảng chấm công)
    const count8 = (codesByPid.get(p.id) || []).filter(c => c === '8').length;
    if (hasDays && count8 >= 8 && p.phase < 0){ p.team = 5; return; }
    p.team = p.phase >= 0 ? phaseToTeam[p.phase] : 0;
    if (p.group === 'TT' && p.team >= 1 && p.team <= 4) lastTTTeam = p.team;
    if (!p.team && hasDays) p.team = lastTTTeam;
  });

  const hadSched = Object.keys(state.schedDays || {}).length > 0;
  state.staff = imported;
  if (prevStaff.length > 0 && hadSched && preservedCount < Math.ceil(prevStaff.length / 2)){
    state.schedDays = {};
    state.cellOverrides = {};
    if (typeof showToast === 'function'){
      showToast('⚠️ Đã làm mới lịch trực cũ do thay đổi danh sách nhân sự hàng loạt.', 'warn');
    }
  }
  if (!hasDays) autoDivideTeams();

  const newPhases = [0, 3, 2, 1];
  Object.keys(phaseToTeam).forEach(ph => {
    const tm = phaseToTeam[ph];
    if (tm >= 1 && tm <= 4) newPhases[tm - 1] = +ph;
  });
  state.config.phases = newPhases;

  // Trích xuất các đợt Nghỉ phép / Công tác / Ốm... giữ nguyên đúng Mã chấm công (F, CT, OM, TS...)!
  const newLeaves = [];
  if (hasDays){
    const y = best.month ? best.month.year : state.config.attYear;
    const mo = best.month ? best.month.month : state.config.attMonth;
    const ds = idx => `${y}-${pad2(mo)}-${pad2(idx + 1)}`;
    const validLvSet = new Set(state.config.leaveCodes.split(',').map(s => s.trim().toUpperCase()).filter(Boolean));

    for (const p of state.staff){
      const pCodes = codesByPid.get(p.id) || [];
      let curCode = null, startIdx = -1;
      const n = pCodes.length;
      for (let i = 0; i <= n; i++){
        const rawC = i < n ? String(pCodes[i] || '').trim().toUpperCase() : '';
        const isLv = rawC && validLvSet.has(rawC) && !(p.team === 5 && rawC === 'HC');
        if (isLv && rawC === curCode) continue;
        if (curCode !== null){
          newLeaves.push({ id: uid(), pid: p.id, code: curCode, from: ds(startIdx), to: ds(i - 1), doc: '' });
          curCode = null; startIdx = -1;
        }
        if (isLv){ curCode = rawC; startIdx = i; }
      }
      // Lịch sử tăng cường (ngày lẽ ra là Ra ca [2] hoặc Nghỉ [3] nhưng lại trực 12h)
      if (p.phase >= 0){
        pCodes.forEach((c, i) => {
          const expStage = (i + p.phase) % 4;
          if (c === '12' && (expStage === 3 || expStage === 2)){
            p.hist.push({ d: ds(i), ca: expStage === 3 ? 'Ngày' : 'Đêm' });
          }
        });
      }
    }
    state.leaves = newLeaves;
    state.config.schedStart = `${y}-${pad2(mo)}-01`;
    state.config.schedDays = best.days;
    state.config.attMonth = mo;
    state.config.attYear = y;
    if (!state.config.normHoursTouched) state.config.normHours = calcStandardMonthHours(y, mo);
  }

  const unk = state.staff.filter(p => hasDays && p.phase < 0 && p.team !== 5).length;
  $('#hrImportInfo').innerHTML = `<div class="msg ok small">Đã nạp từ sheet <b>${esc(best.sheet)}</b>${best.month ? ` (tháng ${best.month.month}/${best.month.year})` : ''}: nhận diện <b>${state.staff.length} nhân sự</b> thuộc Đội${hasDays ? `, trích xuất <b>${state.leaves.length} đợt vắng mặt</b> giữ nguyên mã chấm công` : ''}.${unk ? ` <br><span style="color:var(--warn)">⚠️ Có ${unk} người nghỉ dài ngày chưa rõ quy luật ca, đã tạm xếp theo Tổ trưởng gần nhất — bạn kiểm tra lại cột Tổ nhé.</span>` : ''}</div>`;
  saveState();
  syncControlsFromState();
  renderAll();
}

function autoDivideTeams(){
  const cnt = {}; let atvIdx = 0;
  state.staff.filter(p => p.active && p.team !== 5 && p.atv).forEach(p => { p.team = (atvIdx++ % 4) + 1; });
  state.staff.filter(p => p.active && p.team !== 5 && !p.atv).forEach(p => {
    cnt[p.group] = cnt[p.group] || 0;
    p.team = (cnt[p.group]++ % 4) + 1;
  });
}

function loadSampleCHKN(){
  state.staff = []; state.leaves = []; state.schedDays = {}; state.cellOverrides = {};
  const t1 = [
    ['NV01', 'Cao Hải Sơn', 'PĐT Đội CHKN', true, 'Trạm 1'],
    ['NV02', 'Hồ Văn Tâm', 'Tổ trưởng Tổ CHKN 1', false, 'Trạm 1'],
    ['NV03', 'Nguyễn Đăng Khoa', 'NV Lái xe cứu hỏa', false, 'Trạm 1'],
    ['NV04', 'Đoàn Quang Hoàng', 'NV Lái xe cứu hỏa', false, 'Trạm 2'],
    ['NV05', 'Tống Thanh Hải', 'NV Khẩn nguy cứu hỏa', true, 'Trạm 2'],
    ['NV06', 'Trang Trọng Quốc', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV07', 'Nguyễn Đình Quốc Huy', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV08', 'Nguyễn Khắc Gia Bảo', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV09', 'Nghiêm Đức Anh', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2']
  ];
  const t2 = [
    ['NV10', 'Trần Văn Thanh Tùng', 'PĐT Đội CHKN', false, 'Trạm 1'],
    ['NV11', 'Dương Văn Hóa', 'Tổ trưởng Tổ CHKN 2', true, 'Trạm 1'],
    ['NV12', 'Nguyễn Hồng Quảng', 'NV Lái xe cứu hỏa', false, 'Trạm 1'],
    ['NV13', 'Nguyễn Thanh Quý', 'NV Lái xe cứu hỏa', false, 'Trạm 2'],
    ['NV14', 'Lê Đình Hưng', 'NV Khẩn nguy cứu hỏa', true, 'Trạm 2'],
    ['NV15', 'Nguyễn Anh Đức', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV16', 'Lê Ngọc Châu', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV17', 'Đinh Ngọc Bình', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV18', 'Đặng Thành Tú', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2']
  ];
  const t3 = [
    ['NV19', 'Nguyễn Hằng Hải', 'PĐT Đội CHKN', false, 'Trạm 1'],
    ['NV20', 'Trang Trọng Nghĩa', 'Tổ trưởng Tổ CHKN 3', true, 'Trạm 1'],
    ['NV21', 'Trần Sơn Huynh', 'NV Lái xe cứu hỏa', false, 'Trạm 1'],
    ['NV22', 'Trần Văn Thọ', 'NV Lái xe cứu hỏa', false, 'Trạm 2'],
    ['NV23', 'Nguyễn Đình Thân', 'NV Khẩn nguy cứu hỏa', true, 'Trạm 2'],
    ['NV24', 'Phạm Xuân Tâm', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV25', 'Đỗ Duy Hòa', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV26', 'Biện Văn Tấn Dương', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV27', 'Nguyễn Thành Long', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV28', 'Cao Xuân Đạt', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2']
  ];
  const t4 = [
    ['NV29', 'Trần Hữu Vịnh', 'Đội trưởng Đội CHKN', false, 'Trạm 1'],
    ['NV30', 'Đoàn Minh Tuấn', 'Tổ trưởng Tổ CHKN 4', true, 'Trạm 1'],
    ['NV31', 'Đặng Ngọc Bin', 'NV Lái xe cứu hỏa', false, 'Trạm 1'],
    ['NV32', 'Nguyễn Bội', 'NV Lái xe cứu hỏa', false, 'Trạm 2'],
    ['NV33', 'Bùi Thái Dương', 'NV Khẩn nguy cứu hỏa', true, 'Trạm 2'],
    ['NV34', 'Nguyễn Đình Hải', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV35', 'Nguyễn Tuấn Nhật', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV36', 'Trần Trung Đức', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2'],
    ['NV37', 'Nguyễn Thanh Tuấn', 'NV Khẩn nguy cứu hỏa', false, 'Trạm 2']
  ];
  [t1, t2, t3, t4].forEach((arr, idx) => {
    arr.forEach(([code, name, title, atv, st]) => {
      state.staff.push({ id: uid(), code, name, title, group: classifyRole(title), team: idx + 1, station: st, atv, active: true, codes: [], phase: -1, hist: [] });
    });
  });

  const y = 2026, m = 11;
  state.config.attYear = y; state.config.attMonth = m;
  state.config.schedStart = '2026-11-01'; state.config.schedDays = 30;
  state.config.phases = [3, 0, 1, 2]; // 01/11/2026 khớp chu kỳ thực tế
  state.config.normHours = calcStandardMonthHours(y, m);

  const findByName = nm => state.staff.find(p => normVN(p.name) === normVN(nm));
  state.leaves.push(
    { id: uid(), pid: findByName('Dương Văn Hóa').id, code: 'F', from: '2026-11-07', to: '2026-11-12', doc: '' },
    { id: uid(), pid: findByName('Lê Ngọc Châu').id, code: 'F', from: '2026-11-08', to: '2026-11-12', doc: '' },
    { id: uid(), pid: findByName('Trần Văn Thanh Tùng').id, code: 'CT', from: '2026-11-08', to: '2026-11-11', doc: 'theo Công văn số 218/QĐ-CHK ngày 04/11/2026' },
    { id: uid(), pid: findByName('Đặng Thành Tú').id, code: 'CT', from: '2026-11-08', to: '2026-11-11', doc: 'theo Công văn số 218/QĐ-CHK ngày 04/11/2026' }
  );

  $('#hrImportInfo').innerHTML = `<div class="msg info small">Đã nạp <b>Đội mẫu CHKN (37 nhân sự chia 4 Tổ + 4 đợt phép/công tác mẫu tháng 11/2026)</b> và tự động tạo lịch trực tháng 11/2026.</div>`;
  syncControlsFromState();
  generateSchedule(true);
}

