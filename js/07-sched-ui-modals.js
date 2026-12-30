'use strict';
/* ==========================================================================
   9. CÁC HỘP THOẠI TÙY BIẾN (MODALS)
   ========================================================================== */
function openModal(title, bodyHtml, footHtml){
  const mBox = $('#modalWrap .modal');
  if (mBox) mBox.classList.remove('modal-cv-wide');
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = bodyHtml;
  $('#modalFoot').innerHTML = footHtml;
  $('#modalWrap').hidden = false;
}
function closeModal(){
  const mBox = $('#modalWrap .modal');
  if (mBox) mBox.classList.remove('modal-cv-wide');
  $('#modalWrap').hidden = true; $('#modalBody').innerHTML = ''; $('#modalFoot').innerHTML = '';
}
$('#btnCloseModal').onclick = closeModal;
$('#modalWrap').addEventListener('click', e => { if (e.target === $('#modalWrap')) closeModal(); });

/* Modal 1: Tùy biến trực tiếp 1 Ca trực (Ngày hoặc Đêm) của ngày bất kỳ */
function openShiftCustomModal(iso, shiftIdx){
  const dayObj = state.schedDays[iso];
  if (!dayObj) return;
  const sh = dayObj.shifts[shiftIdx];
  const { evByPid } = collectScheduleStatsAndWarnings();
  const prevNightSet = new Set();
  const prevDay = state.schedDays[isoOf(toDayNum(iso) - 1)];
  if (prevDay && prevDay.shifts[1]){
    getEffectiveShiftRoster(prevDay, 1).allPresentIds.forEach(id => prevNightSet.add(id));
  }

  const mainMembers = activeMembersOfTeam(sh.team + 1);
  const manualAbsSet = new Set(sh.manualAbsentIds || []);
  const poolTeamNum = sh.poolTeam + 1;
  const allOtherStaff = state.staff.filter(p => p.active && p.team !== sh.team + 1 && p.team !== 5);

  const buildCandidateOptions = selectedId => {
    const optGroupPool = [], optGroupOthers = [];
    for (const p of allOtherStaff){
      const lv = getLeaveOnDate(p.id, iso);
      if (lv && p.id !== selectedId) continue;
      const cnt = evByPid.get(p.id)?.length || 0;
      const warn24 = shiftIdx === 0 && prevNightSet.has(p.id) ? ' ⚠️ vừa trực đêm qua' : '';
      const label = `${p.name} (Tổ ${p.team} · ${GROUP_SHORT[p.group]}${p.atv ? ' · ATVSV' : ''} · đã TC: ${cnt}${warn24})`;
      const tag = `<option value="${p.id}"${p.id === selectedId ? ' selected' : ''}>${esc(label)}</option>`;
      if (p.team === poolTeamNum) optGroupPool.push(tag);
      else optGroupOthers.push(tag);
    }
    return `<option value="">-- Không gán người thay --</option>` +
      `<optgroup label="Tổ ${poolTeamNum} (${sh.poolName} - Nguồn dự phòng chuẩn)">${optGroupPool.join('')}</optgroup>` +
      `<optgroup label="Các tổ khác (Đổi ca / Điều động đặc biệt)">${optGroupOthers.join('')}</optgroup>`;
  };

  let subsDraft = (sh.subs || []).map(s => ({ ...s }));
  let minHDraft = sh.minH;
  let lockedDraft = !!dayObj.locked;
  const renderModalContent = () => {
    const staffMap = new Map(state.staff.map(p => [p.id, p]));
    const body = `
      <div class="row center" style="justify-content:space-between;background:var(--sf-2);padding:10px 12px;border-radius:8px">
        <div>
          <span class="sh-tag ${shiftIdx === 0 ? 'd' : 'n'}">Ca ${esc(sh.name)}</span>
          <b>Ngày ${fmtDMY(iso)}</b> · Trực chính: <b>Tổ ${sh.team + 1}</b> · Dự phòng: <b>Tổ ${poolTeamNum} (${esc(sh.poolName)})</b>
        </div>
        <div class="row center">
          <label class="fld" style="flex-direction:row;align-items:center;gap:6px">Quân số tối thiểu ca này:
            <input type="number" id="mdlMinH" value="${esc(minHDraft)}" min="1" max="40" style="width:68px">
          </label>
          <label class="chk"><input type="checkbox" id="mdlLockDay"${lockedDraft ? ' checked' : ''}> 🔒 Khóa ngày này</label>
        </div>
      </div>

      <div>
        <h3>1. Quân số Tổ ${sh.team + 1} trong ca này <span class="small muted">(bỏ tick nếu vắng đột xuất / đổi ca nghỉ)</span></h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:6px;margin-top:8px">
          ${mainMembers.map(p => {
            const lv = getLeaveOnDate(p.id, iso);
            const checked = !lv && !manualAbsSet.has(p.id);
            return `<label class="chk" style="padding:5px 8px;border:1px solid var(--ln-soft);border-radius:6px;background:var(--sf-2)">
              <input type="checkbox" class="mdl-main-chk" data-pid="${p.id}" ${checked ? 'checked' : ''} ${lv ? 'disabled' : ''}>
              <span>${esc(p.name)} <span class="muted small">(${GROUP_SHORT[p.group]}${p.atv ? '·ATV' : ''})</span> ${lv ? `<span class="pill bad">${esc(lv.code)}</span>` : ''}</span>
            </label>`;
          }).join('')}
        </div>
      </div>

      <div>
        <div class="row center" style="justify-content:space-between">
          <h3>2. Danh sách người Tăng cường / Trực thay (${subsDraft.filter(s => s.rPid).length} người)</h3>
          <button class="btn sm teal" type="button" id="mdlAddExtraSub">+ Thêm người trực bổ sung (cao điểm / đổi ca)</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px" id="mdlSubsList">
          ${subsDraft.length ? subsDraft.map((s, idx) => {
            const aP = s.aPid ? staffMap.get(s.aPid) : null;
            return `<div class="row center" style="padding:8px;border:1px solid var(--ln);border-radius:7px;background:var(--sf-2)">
              <div style="min-width:170px;font-size:12.5px">
                ${aP ? `Thay cho: <b>${esc(aP.name)}</b> <span class="muted">(${GROUP_SHORT[aP.group]}${aP.atv ? '·ATV' : ''})</span>` : `<b>Tăng cường bổ sung</b>`}
              </div>
              <div style="flex:1;min-width:240px">
                <select class="mdl-sub-sel" data-idx="${idx}">${buildCandidateOptions(s.rPid)}</select>
              </div>
              <input type="text" class="mdl-sub-why" data-idx="${idx}" value="${esc(s.why || 'Tăng cường')}" placeholder="Lý do" style="width:130px;font-size:12px">
              ${!aP ? `<button type="button" class="btn ghost sm mdl-sub-del" data-idx="${idx}">✕</button>` : ''}
            </div>`;
          }).join('') : '<p class="small muted">Chưa có lượt tăng cường nào trong ca này.</p>'}
        </div>
      </div>
    `;
    const foot = `
      <button type="button" class="btn" id="mdlCancel">Hủy</button>
      <button type="button" class="btn primary" id="mdlSaveShift">Lưu tùy biến &amp; Cập nhật Chấm công</button>
    `;
    openModal(`Tùy biến Ca ${sh.name} – Ngày ${fmtDMY(iso)}`, body, foot);

    $('#mdlMinH').oninput = e => { minHDraft = e.target.value; };
    $('#mdlLockDay').onchange = e => { lockedDraft = e.target.checked; };
    $('#mdlCancel').onclick = closeModal;
    $$('.mdl-main-chk').forEach(chk => {
      chk.onchange = () => {
        const pid = +chk.dataset.pid;
        if (!chk.checked){
          manualAbsSet.add(pid);
          if (!subsDraft.some(s => s.aPid === pid)) subsDraft.push({ aPid: pid, rPid: null, why: 'Đổi ca / Vắng đột xuất', manual: true });
        } else {
          manualAbsSet.delete(pid);
          subsDraft = subsDraft.filter(s => s.aPid !== pid);
        }
        renderModalContent();
      };
    });
    $$('.mdl-sub-sel').forEach(sel => {
      sel.onchange = () => {
        const idx = +sel.dataset.idx;
        subsDraft[idx].rPid = sel.value ? +sel.value : null;
        subsDraft[idx].manual = true;
      };
    });
    $$('.mdl-sub-why').forEach(inp => {
      inp.oninput = () => { subsDraft[+inp.dataset.idx].why = inp.value; };
    });
    $$('.mdl-sub-del').forEach(btn => {
      btn.onclick = () => { subsDraft.splice(+btn.dataset.idx, 1); renderModalContent(); };
    });
    $('#mdlAddExtraSub').onclick = () => {
      subsDraft.push({ aPid: null, rPid: null, why: 'Tăng cường cao điểm', manual: true });
      renderModalContent();
    };
    $('#mdlSaveShift').onclick = () => {
      sh.minH = Math.max(1, +minHDraft || 9);
      dayObj.locked = !!lockedDraft;
      sh.manualAbsentIds = Array.from(manualAbsSet);
      sh.subs = subsDraft;
      saveState();
      closeModal();
      renderAll();
    };
  };
  renderModalContent();
}

/* Modal 2: Chỉnh sửa cá biệt 1 ô trên bảng chấm công Mẫu 1 hoặc Mẫu 3 */
function openCellOverrideModal(pid, dom, sheetKind){
  const person = state.staff.find(p => p.id === pid);
  if (!person) return;
  const y = state.config.attYear, m = state.config.attMonth;
  const ovKey = `${pid}:${y}-${m}:${dom}:${sheetKind}`;
  const curOv = state.cellOverrides[ovKey];
  const presets = sheetKind === 'm1'
    ? ['12', '6', '8', 'NB', 'NT', 'F', 'CT', 'OM', 'TS', 'LE', 'KO', '']
    : ['2', '6', '8', ''];

  openModal(
    `Chỉnh ô chấm công ${sheetKind === 'm1' ? 'Mẫu 1' : 'Mẫu 3'} – Ngày ${pad2(dom)}/${pad2(m)}/${y}`,
    `<p>Nhân sự: <b>${esc(typeof formatTitleCaseName === 'function' ? formatTitleCaseName(person.name) : person.name)}</b> (${person.team === 5 ? 'Hành chính' : 'Tổ ' + person.team})</p>
     <label class="fld">Giá trị ghi vào ô (để trống nếu muốn xóa trắng ô này):
       <input id="mdlCellVal" value="${esc(curOv !== undefined ? curOv : '')}" placeholder="Nhập số giờ (12, 6, 8, 4...) hoặc ký hiệu (F, CT, OM, NB, NT...)">
     </label>
     <div class="row center">
       <span class="small muted">Chọn nhanh:</span>
       ${presets.map(v => `<button type="button" class="btn sm mdl-preset" data-v="${v}">${v === '' ? 'Để trống' : v}</button>`).join('')}
     </div>`,
    `${curOv !== undefined ? `<button type="button" class="btn ghost" id="mdlResetCell">Khôi phục theo Lịch trực</button>` : ''}
     <button type="button" class="btn" id="mdlCancelCell">Hủy</button>
     <button type="button" class="btn primary" id="mdlSaveCell">Lưu ô này</button>`
  );
  $('#mdlCancelCell').onclick = closeModal;
  $$('.mdl-preset').forEach(b => { b.onclick = () => { $('#mdlCellVal').value = b.dataset.v; }; });
  if ($('#mdlResetCell')){
    $('#mdlResetCell').onclick = () => {
      delete state.cellOverrides[ovKey];
      saveState(); closeModal(); renderAttendanceTab();
    };
  }
  $('#mdlSaveCell').onclick = () => {
    const raw = $('#mdlCellVal').value.trim().toUpperCase();
    state.cellOverrides[ovKey] = raw;
    saveState(); closeModal(); renderAttendanceTab();
  };
}

/* Modal 3: Nhập / Up lịch trực thủ công (.xlsx / .xls / .docx / .csv) → Tự chấm công ngay */
const ROLE_NOISE_PAT = /^(?:cb|tt|lx|nv|atv|atvsv|tc|hc|nb|ra\s*ca|nghi|ngay|dem|vang|quan\s*so|to\s*\d*|tram\s*\d*|kip\s*\d*|doi\s*truong|doi\s*pho|to\s*truong|lai\s*xe|nhan\s*vien|nv\s*khan\s*nguy.*|can\s*bo.*)$/i;
const LEAVE_CODE_MAP = [
  ['TNLD', /\b(?:tnld|tai\s*nan\s*l[ađ])\b/i],
  ['TS', /\b(?:ts|thai\s*san)\b/i],
  ['DS', /\b(?:ds|duong\s*suc)\b/i],
  ['KO', /\b(?:ko|khong\s*luong)\b/i],
  ['LE', /\b(?:le|nghi\s*le|nghi\s*tet)\b/i],
  ['DC', /\b(?:dc|doi\s*ca|viec\s*rieng)\b/i],
  ['OM', /\b(?:om|nghi\s*om|benh)\b/i],
  ['CT', /\b(?:ct|cong\s*tac|di\s*hoc|dao\s*tao|tap\s*huan)\b/i],
  ['F', /\b(?:f|nghi\s*phep|phep\s*nam|phep)\b/i]
];
function detectLeaveCodeFromText(txt){
  const s = strip(txt || '');
  if (!s) return '';
  for (const [code, rx] of LEAVE_CODE_MAP){
    if (rx.test(s)) return code;
  }
  return '';
}
function splitOutsideParens(str){
  const out = [];
  let cur = '', depth = 0;
  for (const ch of String(str || '')){
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === ';') && depth === 0){
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out;
}
function parseShiftCellEntries(txt){
  const present = [];
  const absent = [];
  for (let rawLine of String(txt || '').split(/\r?\n/)){
    let line = rawLine.replace(/\u00a0/g, ' ').trim();
    if (!line) continue;
    // Bỏ qua dòng tiêu đề tổ/trạm/hướng dẫn mẫu
    if (/^(?:t[oổ]|tr[aạ]m|k[ií]p|qu[aâ]n\s*s[oố])\s*\d*(?:\s*\([^)]*\))?$/iu.test(line)) continue;
    if (/^\([^)]*(?:tháng trước|nếu có|hướng dẫn)[^)]*\)$/iu.test(line)) continue;
    line = line.replace(/^(?:tr[aạ]m|t[oổ]|k[ií]p)\s*\d+\s*[:\-–—]?\s*/iu, '').replace(/^\d+[.)/]\s*/, '');

    // Tách theo dấu phẩy / chấm phẩy ngoài ngoặc nếu 1 dòng liệt kê nhiều người
    const chunks = splitOutsideParens(line);
    for (let chunk of chunks){
      chunk = chunk.replace(/^[\s\-–—•*·:+]+/, '').trim();
      if (!chunk || chunk.length < 2) continue;

      // Phát hiện dòng người vắng nằm ngay trong ô lịch (VD: "[Vắng: F]", "[OM]", "(F)")
      let absCode = '';
      const vMatch = /[\[\(]\s*(?:v[aắ]ng\s*[:\-]?\s*)?(F|CT|OM|TS|DS|KO|LE|DC|TNLD)\s*[\]\)]/iu.exec(chunk);
      if (vMatch) absCode = vMatch[1].toUpperCase();

      // Phát hiện vai trò & ATVSV trực tiếp trên chunk trước khi xóa dấu gạch/ngoặc
      const atv = /\batv(?:sv)?\b/i.test(chunk);
      let group = '';
      const roleMatch = /(?:[-–—:]\s*|\(\s*)(CB|TT|LX|NV)\b/i.exec(chunk);
      if (roleMatch) group = roleMatch[1].toUpperCase();

      // Bỏ ngoặc phụ chú (...) [...], phần sau dấu gạch ngang vai trò " – CB / – TT / – Lái xe..."
      let namePart = chunk
        .replace(/[\(\[][^\)\]]*[\)\]]/g, ' ')
        .replace(/\s+[-–—:]\s*.*$/, '')
        .replace(/\b(?:ATVSV|ATV|TC|CB|TT|LX|NV)\b$/gi, '')
        .replace(/^[\s\-–—•*·:+]+|[\s\-–—•*·:+]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (namePart.length < 2 || !/\p{L}/u.test(namePart)) continue;
      if (ROLE_NOISE_PAT.test(strip(namePart))) continue;
      // Bỏ qua chuỗi quá dài không giống họ tên (VD dòng chú thích > 7 từ)
      if (namePart.split(/\s+/).length > 7) continue;

      const entry = { name: namePart, group: group || '', atv, absCode };
      if (absCode) absent.push(entry);
      else present.push(entry);
    }
  }
  return { present, absent };
}
const LEAVE_HEADER_RX = /^(?:(tai\s*nan\s*l[ađ]|tnld)|(thai\s*san|ts)|(duong\s*suc|ds)|(khong\s*luong|ko)|(nghi\s*le|nghi\s*tet|le)|(doi\s*ca|viec\s*rieng|dc)|(nghi\s*om|om)|(cong\s*tac|di\s*hoc|hoc|dao\s*tao|tap\s*huan|ct)|(nghi\s*phep|phep\s*nam|phep))\s*(?:[:\-–—]|$)\s*(.*)$/i;
const stripKeepSep = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
function parseLeaveNoteEntries(txt){
  const out = [];
  let curCode = '';
  for (let rawLine of String(txt || '').split(/\r?\n/)){
    let line = rawLine.replace(/\u00a0/g, ' ').trim();
    if (!line || line === '—' || line === '-') continue;

    // Dạng 1 (phổ biến trên file Word lịch trực): "Nghỉ phép: - Dương Văn Hóa", "Học - Trần Văn Thanh Tùng", "Ốm: - Nguyễn Hằng Hải"
    const sLine = stripKeepSep(line);
    const hm = LEAVE_HEADER_RX.exec(sLine);
    if (hm) {
      const codeByIdx = ['', 'TNLD', 'TS', 'DS', 'KO', 'LE', 'DC', 'OM', 'CT', 'F'];
      for (let i = 1; i <= 9; i++) { if (hm[i]) { curCode = codeByIdx[i]; break; } }
      // Cắt phần tên sau tiêu đề gốc trên dòng (giữ nguyên dấu tiếng Việt)
      const sepIdx = line.search(/[:\-–—]/);
      if (sepIdx >= 0) {
        const afterSep = line.slice(sepIdx + 1).trim();
        if (afterSep) {
          const names = parseShiftCellEntries(afterSep).present;
          names.forEach(n => out.push({ name: n.name, code: curCode, doc: '' }));
        }
      }
      continue;
    }

    // Dạng 2 (tên trước, lý do sau): "Nguyễn Văn A – Nghỉ phép (theo CV 145)"
    const cleanLine = line.replace(/^[\s\-–—•*·:+]+/, '').trim();
    const parts = cleanLine.split(/\s*[:–—]\s*|\s+-\s+/);
    if (parts.length >= 2) {
      const rawName = parts[0].replace(/[\(\[][^\)\]]*[\)\]]/g, '').trim();
      const rest = parts.slice(1).join(' – ').trim();
      const code = detectLeaveCodeFromText(rest);
      if (rawName && code && !ROLE_NOISE_PAT.test(strip(rawName))) {
        const docMatch = /\(([^)]+)\)/.exec(rest);
        out.push({ name: rawName, code, doc: docMatch ? docMatch[1].trim() : '' });
        continue;
      }
    }

    // Dạng 3 (dòng nối tiếp dưới tiêu đề "Nghỉ phép:" / "Học - ..."): "- Lê Ngọc Châu", "Đặng Thành Tú"
    if (curCode) {
      const names = parseShiftCellEntries(line).present;
      names.forEach(n => out.push({ name: n.name, code: curCode, doc: '' }));
    }
  }
  return out;
}

function openImportScheduleModal(opts = {}){
  const fromAttendance = !!(opts && opts.fromAttendance);
  const title = fromAttendance
    ? '📤 Up Lịch trực thủ công → Tự động Chấm công'
    : '📥 Nhập lịch trực thủ công (Word / Excel / CSV)';
  const applyLabel = fromAttendance ? '⚡ Nạp lịch & Tự chấm công ngay' : 'Áp dụng vào Lịch trực';

  openModal(
    title,
    `<p class="small muted" style="margin-top:0">Tải lên 1 hoặc nhiều file lịch trực thủ công (<b>.xlsx, .xls, .docx, .csv</b>). Hệ thống tự đọc cột <b>Ngày</b>, <b>Ca Ngày</b>, <b>Ca Đêm</b>, <b>Ra ca</b> (nếu có) và <b>Ghi chú nghỉ phép</b>, tự đối chiếu danh bạ (hoặc tự tạo nhân sự mới) rồi tính công <b>Mẫu 1 · Mẫu 2 · Mẫu 3</b> theo đúng nguyên tắc — <b>không cần tạo lịch ở Bước 2</b>.</p>
     <div class="row center" style="justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap">
       <input type="file" id="mdlExtSchedFiles" accept=".xlsx,.xls,.docx,.csv" multiple style="flex:1;min-width:200px">
       <button type="button" class="btn sm" id="mdlDownloadManualTpl">⬇️ Tải file mẫu (.xlsx)</button>
     </div>
     <div class="row center" style="gap:10px;margin-bottom:8px;flex-wrap:wrap">
       <label class="fld" style="min-width:110px">Tháng mặc định<select id="mdlExtMonth">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}"${i + 1 === +state.config.attMonth ? ' selected' : ''}>Tháng ${i + 1}</option>`).join('')}</select></label>
       <label class="fld" style="min-width:95px">Năm mặc định<input type="number" id="mdlExtYear" value="${+state.config.attYear || new Date().getFullYear()}" min="2020" max="2100"></label>
       <label class="chk small" style="padding-top:16px"><input type="checkbox" id="mdlExtImportLeaves" checked> Tự nhập Phép / Công tác / Học / Ốm</label>
       <label class="chk small" style="padding-top:4px"><input type="checkbox" id="mdlExtClearOldMonth" checked> Xóa lịch cũ còn sót trong tháng để tránh cộng nhầm 18h</label>
     </div>
     <div id="mdlExtPreview"><div class="msg info small">Chọn file lịch trực thủ công để xem trước kết quả đọc &amp; đối chiếu nhân sự.</div></div>`,
    `<button type="button" class="btn" id="mdlExtClose">Đóng</button>
     <button type="button" class="btn primary" id="mdlExtApply" disabled>${applyLabel}</button>`
  );
  $('#mdlExtClose').onclick = closeModal;
  $('#mdlDownloadManualTpl').onclick = () => downloadManualScheduleTemplateXlsx();

  let parsedDays = [], manualMap = {}, lastFiles = [];

  const analyzeDays = () => {
    const dayInfo = parsedDays.map(d => {
      const ngay = parseShiftCellEntries(d.ngay);
      const dem = parseShiftCellEntries(d.dem);
      const raca = parseShiftCellEntries(d.raca);
      const khacLeaves = parseLeaveNoteEntries(d.khac);
      const allLeaves = [
        ...ngay.absent.map(x => ({ name: x.name, code: x.absCode, doc: '' })),
        ...dem.absent.map(x => ({ name: x.name, code: x.absCode, doc: '' })),
        ...khacLeaves
      ];
      return { d, ngay: ngay.present, dem: dem.present, raca: raca.present, leaves: allLeaves };
    });
    return dayInfo;
  };

  const refreshExtPreview = () => {
    if (!parsedDays.length) return;
    const activeStaff = state.staff.filter(p => p.active);
    const byNorm = new Map();
    const byStrip = new Map();
    activeStaff.forEach(p => {
      const k = normVN(p.name);
      (byNorm.get(k) || byNorm.set(k, []).get(k)).push(p);
      const sk = strip(p.name);
      (byStrip.get(sk) || byStrip.set(sk, []).get(sk)).push(p);
    });

    const analyzed = analyzeDays();
    const rawMeta = new Map(); // normKey -> { raw, group, atv }
    const addMeta = entry => {
      const nk = normVN(entry.name);
      if (!nk) return;
      const cur = rawMeta.get(nk) || { raw: entry.name, group: '', atv: false };
      if (!cur.group && entry.group) cur.group = entry.group;
      if (entry.atv) cur.atv = true;
      rawMeta.set(nk, cur);
    };
    let totalDaySlots = 0, totalNightSlots = 0, racaDays = 0, totalLeaves = 0;
    const fixedDateNotes = [];
    const sameDayDupWarns = [];
    analyzed.forEach(item => {
      totalDaySlots += item.ngay.length;
      totalNightSlots += item.dem.length;
      if (item.raca.length) racaDays++;
      totalLeaves += item.leaves.length;
      if (item.d.dateFixNote) fixedDateNotes.push(item.d.dateFixNote);
      const dayNorms = new Set(item.ngay.map(x => normVN(x.name)));
      item.dem.forEach(x => {
        if (dayNorms.has(normVN(x.name))) sameDayDupWarns.push(`${x.name} (${fmtDM(item.d.iso)})`);
      });
      item.ngay.forEach(addMeta);
      item.dem.forEach(addMeta);
      item.raca.forEach(addMeta);
      item.leaves.forEach(lv => addMeta({ name: lv.name, group: '', atv: false }));
    });

    const unresolved = [];
    for (const [nk, meta] of rawMeta){
      if (manualMap[nk]) continue;
      const exactHits = byNorm.get(nk) || [];
      if (exactHits.length === 1) continue;
      // Gợi ý tự động nếu khớp duy nhất không dấu
      const looseHits = byStrip.get(strip(meta.raw)) || [];
      unresolved.push({ nk, raw: meta.raw, group: meta.group, atv: meta.atv, hits: exactHits, suggested: looseHits.length === 1 ? looseHits[0] : null });
    }

    const summary = `Đọc được <b>${parsedDays.length} ngày</b> (${fmtDMY(parsedDays[0].iso)} → ${fmtDMY(parsedDays[parsedDays.length - 1].iso)}) · <b>${rawMeta.size} nhân sự</b> · ${totalDaySlots} lượt Ngày, ${totalNightSlots} lượt Đêm${racaDays ? ` · Có cột Ra ca (${racaDays} ngày)` : ''}${totalLeaves ? ` · ${totalLeaves} dòng nghỉ phép/công tác` : ''}.`;
    let h = `<div class="msg ${unresolved.length ? 'warn' : 'ok'} small">${summary}<br>${unresolved.length ? `Có <b>${unresolved.length} tên chưa có trong danh bạ</b> (hoặc trùng tên) — bạn có thể gán vào người sẵn có hoặc bấm <b>"➕ Tự thêm tất cả tên mới"</b> để chấm công ngay:` : '✅ Tất cả họ tên đã khớp chính xác 100% — sẵn sàng chấm công!'}</div>`;
    if (fixedDateNotes.length) {
      h += `<div class="msg info small" style="margin-top:6px">🔧 Tự phát hiện &amp; sửa lỗi gõ ngày trong file: <b>${esc(fixedDateNotes.join(', '))}</b></div>`;
    }
    if (sameDayDupWarns.length) {
      h += `<div class="msg warn small" style="margin-top:6px">⚠️ Trong file có người bị ghi <b>trùng cả Ca Ngày lẫn Ca Đêm</b> cùng ngày (sẽ tính 18h nếu không sửa trong file): <b>${esc(sameDayDupWarns.join(', '))}</b></div>`;
    }

    if (unresolved.length){
      h += `<div class="row center" style="justify-content:flex-end;margin-top:6px">
        <button type="button" class="btn sm teal" id="mdlExtAutoCreateAll">➕ Tự thêm tất cả ${unresolved.length} tên mới vào danh bạ</button>
      </div>`;
      const staffOpts = activeStaff.map(p => `<option value="${p.id}">${esc(p.name)} (${p.team === 5 ? 'HC' : 'Tổ ' + (p.team || '?')}${p.code ? ' · ' + esc(p.code) : ''})</option>`).join('');
      h += `<div class="sc" style="max-height:240px;margin-top:6px"><table><tr><th>Tên trong file</th><th>Xử lý khi nạp</th></tr>${unresolved.map(u => {
        const opts = `<option value="">-- Chọn cách xử lý --</option>` +
          `<option value="create"${!u.suggested && u.hits.length === 0 ? ' selected' : ''}>➕ Tự thêm nhân sự mới (${esc(u.raw)})</option>` +
          `<option value="skip">⏭️ Bỏ qua dòng này</option>` +
          staffOpts.replace(u.suggested ? `value="${u.suggested.id}"` : '__NO_MATCH__', u.suggested ? `value="${u.suggested.id}" selected` : '__NO_MATCH__');
        return `<tr><td><b>${esc(u.raw)}</b>${u.group ? ` <span class="pill">${esc(u.group)}</span>` : ''}${u.atv ? ' <span class="pill ok">ATVSV</span>' : ''}<br><span class="small muted">${u.hits.length > 1 ? 'Trùng nhiều người cùng tên' : (u.suggested ? `Gợi ý khớp: ${esc(u.suggested.name)}` : 'Chưa có trong danh bạ hiện tại')}</span></td><td><select class="ext-map-sel" data-nk="${esc(u.nk)}">${opts}</select></td></tr>`;
      }).join('')}</table></div>`;
    }
    $('#mdlExtPreview').innerHTML = h;
    // Đọc sẵn các lựa chọn đã được auto-select (create hoặc suggested)
    $$('.ext-map-sel').forEach(sel => {
      if (sel.value) manualMap[sel.dataset.nk] = sel.value;
      sel.onchange = () => {
        if (sel.value) manualMap[sel.dataset.nk] = sel.value;
        else delete manualMap[sel.dataset.nk];
        $('#mdlExtApply').disabled = $$('.ext-map-sel').some(s => !s.value);
      };
    });
    const btnAutoAll = $('#mdlExtAutoCreateAll');
    if (btnAutoAll) {
      btnAutoAll.onclick = () => {
        unresolved.forEach(u => { manualMap[u.nk] = u.suggested ? String(u.suggested.id) : 'create'; });
        refreshExtPreview();
      };
    }
    $('#mdlExtApply').disabled = $$('.ext-map-sel').some(s => !s.value);
  };

  const reparseFiles = async files => {
    if (!files || !files.length) return;
    lastFiles = files;
    manualMap = {};
    try {
      const fbMonth = Number($('#mdlExtMonth')?.value) || +state.config.attMonth;
      const fbYear = Number($('#mdlExtYear')?.value) || +state.config.attYear;
      const map = new Map();
      for (const f of files){
        const ds = await parseExternalScheduleDoc(f, { fallbackMonth: fbMonth, fallbackYear: fbYear });
        ds.forEach(d => map.set(d.iso, d));
      }
      parsedDays = Array.from(map.values()).sort((a, b) => a.dn - b.dn);
      if (!parsedDays.length) throw new Error('Không tìm thấy dòng ngày hợp lệ (cần có cột Ngày, Ca Ngày và Ca Đêm). Bạn có thể bấm "⬇️ Tải file mẫu (.xlsx)" để xem định dạng chuẩn.');
      refreshExtPreview();
    } catch (err){
      parsedDays = [];
      $('#mdlExtApply').disabled = true;
      $('#mdlExtPreview').innerHTML = `<div class="msg bad small">${esc(err.message || err)}</div>`;
    }
  };

  $('#mdlExtSchedFiles').onchange = e => reparseFiles(Array.from(e.target.files || []));
  $('#mdlExtMonth').onchange = () => { if (lastFiles.length) reparseFiles(lastFiles); };
  $('#mdlExtYear').onchange = () => { if (lastFiles.length) reparseFiles(lastFiles); };

  $('#mdlExtApply').onclick = () => {
    const analyzed = analyzeDays();
    if (!analyzed.length) return;

    const byNorm = new Map();
    state.staff.filter(p => p.active).forEach(p => { const k = normVN(p.name); (byNorm.get(k) || byNorm.set(k, []).get(k)).push(p); });
    const createdByNorm = new Map();
    const baseDn = analyzed[0].d.dn;
    let createdCount = 0;

    // Thu thập meta & suy đoán tổ (1..4) cho tên mới dựa trên ngày đầu tiên đi Ca Ngày / Ca Đêm
    const metaByNorm = new Map();
    const firstTeamHint = new Map();
    analyzed.forEach(({ d, ngay, dem, raca }) => {
      const phaseDay = (((d.dn - baseDn) % 4) + 4) % 4;
      const teamForDay = phaseDay + 1;
      const teamForNight = ((phaseDay + 3) % 4) + 1;
      const teamForRaca = ((phaseDay + 2) % 4) + 1;
      ngay.forEach(e => {
        const nk = normVN(e.name);
        if (!firstTeamHint.has(nk)) firstTeamHint.set(nk, teamForDay);
        const cur = metaByNorm.get(nk) || { name: e.name, group: '', atv: false };
        if (!cur.group && e.group) cur.group = e.group;
        if (e.atv) cur.atv = true;
        metaByNorm.set(nk, cur);
      });
      dem.forEach(e => {
        const nk = normVN(e.name);
        if (!firstTeamHint.has(nk)) firstTeamHint.set(nk, teamForNight);
        const cur = metaByNorm.get(nk) || { name: e.name, group: '', atv: false };
        if (!cur.group && e.group) cur.group = e.group;
        if (e.atv) cur.atv = true;
        metaByNorm.set(nk, cur);
      });
      raca.forEach(e => {
        const nk = normVN(e.name);
        if (!firstTeamHint.has(nk)) firstTeamHint.set(nk, teamForRaca);
        const cur = metaByNorm.get(nk) || { name: e.name, group: '', atv: false };
        if (!cur.group && e.group) cur.group = e.group;
        if (e.atv) cur.atv = true;
        metaByNorm.set(nk, cur);
      });
    });

    const resolvePid = raw => {
      const nk = normVN(raw);
      if (!nk) return null;
      if (createdByNorm.has(nk)) return createdByNorm.get(nk);
      const mapped = manualMap[nk];
      if (mapped === 'skip') return null;
      if (mapped === 'create') {
        const meta = metaByNorm.get(nk) || { name: raw, group: 'NV', atv: false };
        const grp = meta.group || 'NV';
        const titleByGrp = { CB: 'Cán bộ Đội CHKN', TT: 'Tổ trưởng CHKN', LX: 'Lái xe chữa cháy', NV: 'NV Khẩn nguy cứu hỏa' };
        const newP = {
          id: uid(),
          code: '',
          name: meta.name,
          title: titleByGrp[grp] || 'NV Khẩn nguy cứu hỏa',
          group: grp,
          team: firstTeamHint.get(nk) || 1,
          station: '',
          atv: !!meta.atv,
          active: true,
          codes: [],
          phase: -1,
          hist: []
        };
        state.staff.push(newP);
        createdByNorm.set(nk, newP.id);
        createdCount++;
        return newP.id;
      }
      if (mapped) return +mapped;
      const hits = byNorm.get(nk) || [];
      return hits.length === 1 ? hits[0].id : null;
    };

    const staffMap = new Map();
    const rebuildStaffMap = () => { staffMap.clear(); state.staff.forEach(p => staffMap.set(p.id, p)); };

    // Giải mã trước để tạo đủ nhân sự mới trước khi gom theo tổ
    const resolvedDays = analyzed.map(({ d, ngay, dem, raca, leaves }) => ({
      d,
      dayPids: Array.from(new Set(ngay.map(e => resolvePid(e.name)).filter(Boolean))),
      nightPids: Array.from(new Set(dem.map(e => resolvePid(e.name)).filter(Boolean))),
      racaPids: Array.from(new Set(raca.map(e => resolvePid(e.name)).filter(Boolean))),
      leaves: leaves.map(lv => ({ pid: resolvePid(lv.name), code: lv.code, doc: lv.doc })).filter(x => x.pid && x.code)
    }));
    rebuildStaffMap();

    // Xác định tháng chính trong file vừa up
    const monthFreq = new Map();
    parsedDays.forEach(d => {
      const o = fromDayNum(d.dn);
      const key = `${o.y}-${o.m}`;
      monthFreq.set(key, (monthFreq.get(key) || 0) + 1);
    });
    let bestMonthKey = '';
    let bestCnt = -1;
    for (const [k, c] of monthFreq){
      if (c > bestCnt){ bestCnt = c; bestMonthKey = k; }
    }
    const [bestY, bestM] = bestMonthKey.split('-').map(Number);

    // Nếu bật tùy chọn xóa lịch cũ còn sót trong tháng chính -> xóa trước để tránh ngày sót (VD ngày 27-30) cộng nhầm 18h
    if ($('#mdlExtClearOldMonth')?.checked && bestY && bestM) {
      const prefix = `${bestY}-${pad2(bestM)}-`;
      Object.keys(state.schedDays).forEach(iso => {
        if (iso.startsWith(prefix)) delete state.schedDays[iso];
      });
    }

    const importLeaves = $('#mdlExtImportLeaves')?.checked !== false;
    let addedLeaves = 0;

    for (const { d, dayPids, nightPids, racaPids, leaves } of resolvedDays){
      if (importLeaves && leaves.length){
        for (const lv of leaves){
          const dup = state.leaves.some(x => x.pid === lv.pid && x.code === lv.code && x.from <= d.iso && x.to >= d.iso);
          if (!dup){
            state.leaves.push({ id: uid(), pid: lv.pid, code: lv.code, from: d.iso, to: d.iso, doc: lv.doc || '' });
            addedLeaves++;
          }
        }
      }
      const guessTeam = pids => {
        const cnt = [0, 0, 0, 0];
        pids.forEach(id => { const tm = staffMap.get(id)?.team; if (tm >= 1 && tm <= 4) cnt[tm - 1]++; });
        const maxV = Math.max(...cnt);
        return maxV > 0 ? cnt.indexOf(maxV) : 0;
      };
      const tDay = guessTeam(dayPids);
      const rawNight = guessTeam(nightPids);
      const tNight = (tDay === rawNight ? (tDay + 1) % 4 : rawNight);
      const rem = [0, 1, 2, 3].filter(t => t !== tDay && t !== tNight);
      const buildImportedShift = (sIdx, sName, pName, mainT, poolT, pids) => {
        const mainMembers = activeMembersOfTeam(mainT + 1);
        const mainSet = new Set(mainMembers.map(p => p.id));
        const presentSet = new Set(pids);
        const manualAbsentIds = mainMembers.filter(p => !presentSet.has(p.id) && !getLeaveOnDate(p.id, d.iso)).map(p => p.id);
        const subs = pids.filter(id => !mainSet.has(id)).map(id => ({ aPid: null, rPid: id, why: 'Lịch thủ công', manual: true }));
        return { idx: sIdx, name: sName, poolName: pName, team: mainT, poolTeam: poolT, minH: state.config.minH, manualAbsentIds, subs };
      };
      state.schedDays[d.iso] = {
        iso: d.iso,
        locked: true,
        importedManual: true,
        racaPids: racaPids.length ? racaPids : undefined,
        teams: [tDay, tNight, rem[0] ?? 2, rem[1] ?? 3],
        shifts: [
          buildImportedShift(0, 'Ngày', 'Nghỉ', tDay, rem[1] ?? 3, dayPids),
          buildImportedShift(1, 'Đêm', 'Ra ca', tNight, rem[0] ?? 2, nightPids)
        ]
      };
    }

    state.config.schedStart = parsedDays[0].iso;
    state.config.schedDays = parsedDays[parsedDays.length - 1].dn - parsedDays[0].dn + 1;
    state.config.attMonth = bestM || fromDayNum(parsedDays[0].dn).m;
    state.config.attYear = bestY || fromDayNum(parsedDays[0].dn).y;
    if (!state.config.normHoursTouched) {
      state.config.normHours = calcStandardMonthHours(state.config.attYear, state.config.attMonth);
    }
    saveState(); syncControlsFromState(); closeModal(); renderAll();
    if (fromAttendance) switchTab('att');
    const extras = [];
    if (createdCount) extras.push(`+${createdCount} nhân sự mới`);
    if (addedLeaves) extras.push(`+${addedLeaves} ngày nghỉ/CT`);
    showToast(`✅ Đã nạp ${parsedDays.length} ngày lịch thủ công & tự chấm công T${state.config.attMonth}/${state.config.attYear}${extras.length ? ` (${extras.join(', ')})` : ''}!`);
  };
}

/* ==========================================================================
   10. HIỂN THỊ GIAO DIỆN 4 PHÂN HỆ & SỰ KIỆN TƯƠNG TÁC
   ========================================================================== */
function switchTab(tabId){
  const cleanId = String(tabId || '').replace(/^tab-/, '');
  state.activeTab = cleanId;
  $$('nav.tabs button[role="tab"]').forEach(b => {
    const sel = b.dataset.tab === cleanId;
    b.setAttribute('aria-selected', String(sel));
    if (sel && typeof window !== 'undefined' && window.innerWidth <= 768 && b.scrollIntoView) {
      try { b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); } catch (_) {}
    }
  });
  const primaryMobile = new Set(['dash', 'sched', 'att', 'search']);
  $$('#mobileBottomNav button[data-mtab]').forEach(b => {
    const mt = b.dataset.mtab;
    const active = primaryMobile.has(cleanId) ? (mt === cleanId) : (mt === 'more');
    b.setAttribute('aria-selected', String(active));
  });
  $$('.tab-pane').forEach(p => { p.hidden = p.id !== 'tab-' + cleanId; });
  if (cleanId === 'dash' && typeof renderDashboardTab === 'function') renderDashboardTab();
  else if (cleanId === 'sched') renderScheduleTab();
  else if (cleanId === 'att') renderAttendanceTab();
  else if (cleanId === 'exp') renderTemplateStatus();
  else if (cleanId === 'radar' && typeof renderRadar === 'function') renderRadar('all');
  else if (cleanId === 'batch' && typeof renderBatchTable === 'function') renderBatchTable();
  else if (cleanId === 'search' && typeof renderMainTable === 'function') renderMainTable();
  else if (cleanId === 'sync' && typeof renderStorageTierStats === 'function') renderStorageTierStats();
  if (typeof window !== 'undefined' && window.scrollTo) window.scrollTo({ top: 0, behavior: 'instant' });
}

function syncControlsFromState(){
  const c = state.config;
  $('#inpKw').value = c.kw;
  $('#chkOnlyKw').checked = !!c.onlyKw;
  $('#inpLeaveCodes').value = c.leaveCodes;
  $('#inpSchedStart').value = c.schedStart;
  $('#inpSchedDays').value = c.schedDays;
  $('#inpMinH').value = c.minH;
  $('#chkForceCB').checked = !!c.forceCB;
  $('#chkForceATV').checked = !!c.forceATV;
  $('#chkFlexATV').checked = !!c.flexATV;
  $('#chkNo24h').checked = !!c.no24h;
  $('#chkUseHist').checked = !!c.useHist;
  $('#chkShowRoster').checked = c.showRoster !== false;
  $('#chkShowStation').checked = !!c.showStation;
  $('#selAttMonth').value = String(c.attMonth);
  $('#inpAttYear').value = String(c.attYear);
  $('#inpNormHours').value = String(c.normHours);
  $('#selConflictPolicy').value = c.conflictPolicy;
  $('#chkInferDay1').checked = !!c.inferDay1;
  $('#inpHolidays').value = c.holidaysText || '';
  $('#inpUnitName').value = c.unitName || 'ĐỘI CỨU HỎA KHẨN NGUY';
}

function renderRoleRules(){
  $('#boxRoleRules').innerHTML = ['CB', 'TT', 'LX'].map(k =>
    `<label class="fld">${esc(GROUP_NAMES[k])}<input data-rrule="${k}" value="${esc(state.config.rules[k] || '')}"></label>`
  ).join('') + `<label class="fld">Nhân viên (NV)<input value="Tất cả chức danh còn lại" disabled></label>`;
}

function getTeamLeader(teamNum){
  const n = Number(teamNum) || 0;
  if (n < 1 || n > 4) return null;
  const members = state.staff.filter(p => p.active && Number(p.team) === n);
  return members.find(p => p.group === 'TT') || members.find(p => p.group === 'CB') || null;
}

function teamLabelText(t, short = false){
  const n = Number(t) || 0;
  if (n >= 1 && n <= 4){
    const custom = state.config && state.config.teamNames && String(state.config.teamNames[n] || '').trim();
    if (custom) return custom;
    const ld = getTeamLeader(n);
    if (ld) {
      const ldName = typeof formatTitleCaseName === 'function' ? formatTitleCaseName(ld.name) : ld.name;
      return short ? `Tổ ${n} (${ldName})` : `Tổ ${n} · TT: ${ldName}`;
    }
    return short ? `Tổ ${n}` : `Tổ trực ${n}`;
  }
  if (n === 5) return short ? 'HC' : 'Hành chính (HC)';
  return short ? 'Chưa xếp' : 'Chưa phân tổ';
}

function renderTeamBoard(shown, leaveDaysOf){
  const board = $('#hrTeamBoard');
  if (!board) return;
  const curTf = uiState.hrTeamFilter;
  const q = strip($('#inpFilterStaff').value || '');
  const minH = Number(state.config.minH) || 0;

  let teamKeys;
  if (curTf === '1' || curTf === '2' || curTf === '3' || curTf === '4' || curTf === '5' || curTf === '0') {
    teamKeys = [Number(curTf)];
  } else {
    teamKeys = [1, 2, 3, 4];
    const hasHc = shown.some(p => p.team === 5) || (!q && state.staff.some(p => p.team === 5));
    const hasUnassigned = shown.some(p => !p.team || p.team === 0);
    if (hasHc) teamKeys.push(5);
    if (hasUnassigned) teamKeys.push(0);
  }

  board.classList.toggle('single-team', teamKeys.length === 1);

  if (!state.staff.length) {
    board.classList.add('single-team');
    board.innerHTML = `<div class="empty-state">
      <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-users"/></svg></div>
      <div class="empty-state-title">Chưa có danh sách nhân sự phân tổ</div>
      <div class="empty-state-desc">Bắt đầu bằng cách thêm nhân sự mới, nạp bảng Excel đơn vị hoặc khởi tạo nhanh Đội mẫu 37 người để chia lịch 4 Tổ.</div>
      <div class="empty-state-act">
        <button type="button" class="btn primary" onclick="openStaffEditModal(null, 1)">+ Thêm nhân sự</button>
        <button type="button" class="btn" onclick="loadSampleCHKN();showToast('Đã nạp Đội mẫu CHKN (37 nhân sự) &amp; tạo lịch trực');">Nạp đội mẫu (37 người)</button>
      </div>
    </div>`;
    return;
  }

  const cardsHtml = teamKeys.map(t => {
    const inTeam = shown.filter(p => (Number(p.team) || 0) === t);
    const activeMembers = sortStaffByRank(inTeam.filter(p => p.active));
    const inactiveMembers = sortStaffByRank(inTeam.filter(p => !p.active));
    const ordered = activeMembers.concat(inactiveMembers);

    const allTeamActive = state.staff.filter(p => p.active && (Number(p.team) || 0) === t);
    const cbCnt = allTeamActive.filter(x => x.group === 'CB').length;
    const ttCnt = allTeamActive.filter(x => x.group === 'TT').length;
    const lxCnt = allTeamActive.filter(x => x.group === 'LX').length;
    const nvCnt = allTeamActive.filter(x => x.group === 'NV').length;
    const atvCnt = allTeamActive.filter(x => x.atv).length;

    let statusPill = '';
    if (t >= 1 && t <= 4) {
      if (minH > 0 && allTeamActive.length < minH) {
        statusPill = `<span class="pill warn" title="Quân số đang trực thấp hơn định biên tối thiểu (${minH} người/ca)">Thiếu ${minH - allTeamActive.length} người</span>`;
      } else if (allTeamActive.length > 0 && ttCnt === 0 && cbCnt === 0) {
        statusPill = `<span class="pill warn">Chưa có TT/CB</span>`;
      } else if (allTeamActive.length > 0) {
        statusPill = `<span class="pill ok">${allTeamActive.length} đang trực</span>`;
      }
    } else {
      statusPill = `<span class="pill">${allTeamActive.length} người</span>`;
    }

    const cardCls = t === 5 ? 't-hc' : (t === 0 ? 't-unassigned' : '');
    const renderMemberRow = (p, idx, showStationPill = false) => {
      const lvD = leaveDaysOf(p.id);
      const grp = GROUP_SHORT[p.group] || 'NV';
      const roleDisp = typeof formatStaffRoleBadge === 'function' ? formatStaffRoleBadge(p) : grp;
      const st = p.station || '';
      const ttR = String(p.ttRole || '').toUpperCase();
      return `<div class="tm-row ${p.active ? '' : 'inactive'}" data-pid="${p.id}" draggable="true">
        <div class="tm-main">
          <span class="tm-drag-grip" title="Kéo thả để chuyển Trạm 1 / Trạm 2 hoặc sang Tổ khác" aria-hidden="true">⋮⋮</span>
          <span class="tm-idx">${idx + 1}.</span>
          <div class="tm-info">
            <div class="tm-name-line">
              <span class="tm-name" data-editstaff="${p.id}" title="Bấm để chỉnh sửa thông tin">${esc(p.name)}</span>
              <span class="grp-badge g-${esc(grp)}">${esc(roleDisp)}</span>
              ${p.atv ? '<span class="tm-atv">ATVSV</span>' : ''}
              ${showStationPill && st ? `<span class="pill">${esc(st)}</span>` : ''}
              ${lvD ? `<span class="pill warn">Vắng ${lvD} ngày</span>` : ''}
              ${!p.active ? '<span class="pill">Tạm ngưng</span>' : ''}
            </div>
            <div class="tm-sub">
              ${p.code ? `<span>MNV: <b>${esc(p.code)}</b></span>` : ''}
              <span>${esc(p.title || 'Chưa nhập chức danh')}</span>
            </div>
          </div>
        </div>
        <div class="tm-actions">
          ${p.group === 'TT' ? `<span class="st-quick-btns" role="group" aria-label="Chuyên môn Tổ trưởng" title="Gắn chuyên môn Tổ trưởng (NV hoặc LX) để chia tăng cường đúng chức danh">
            <button type="button" class="st-qbtn q1${ttR === 'NV' ? ' active' : ''}" data-quickttrole="${p.id}:NV" title="Tổ trưởng chuyên môn Nhân viên (NV)">NV</button>
            <button type="button" class="st-qbtn q2${ttR === 'LX' ? ' active' : ''}" data-quickttrole="${p.id}:LX" title="Tổ trưởng chuyên môn Lái xe (LX)">LX</button>
          </span>` : ''}
          ${t >= 1 && t <= 4 ? `<span class="st-quick-btns" role="group" aria-label="Chọn nhanh trạm">
            <button type="button" class="st-qbtn q1${st === 'Trạm 1' ? ' active' : ''}" data-quickstation="${p.id}:Trạm 1" title="Gán vào Trạm 1">T1</button>
            <button type="button" class="st-qbtn q2${st === 'Trạm 2' ? ' active' : ''}" data-quickstation="${p.id}:Trạm 2" title="Gán vào Trạm 2">T2</button>
          </span>` : ''}
          <select class="tm-move-sel" data-quickteam="${p.id}" title="Chuyển nhanh sang tổ khác" aria-label="Chuyển tổ cho ${esc(p.name)}">
            ${[1, 2, 3, 4].map(n => `<option value="${n}"${p.team === n ? ' selected' : ''} title="${esc(teamLabelText(n))}">Tổ ${n}</option>`).join('')}
            <option value="5"${p.team === 5 ? ' selected' : ''}>HC</option>
            <option value="0"${!p.team ? ' selected' : ''}>Chưa xếp</option>
          </select>
          <button type="button" class="btn sm ghost tm-icon-btn" data-editstaff="${p.id}" title="Chỉnh sửa thông tin nhân sự" aria-label="Chỉnh sửa ${esc(p.name)}"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-edit"/></svg></button>
          <button type="button" class="btn sm ghost tm-icon-btn" data-delstaff="${p.id}" title="Xóa nhân sự khỏi danh sách" aria-label="Xóa ${esc(p.name)}" style="color:var(--bad)"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-trash"/></svg></button>
        </div>
      </div>`;
    };

    let bodyHtml = '';
    let stMeta = '';
    if (t >= 1 && t <= 4) {
      const st1 = ordered.filter(p => p.station === 'Trạm 1');
      const st2 = ordered.filter(p => p.station === 'Trạm 2');
      const stOther = ordered.filter(p => p.station !== 'Trạm 1' && p.station !== 'Trạm 2');
      const allSt1 = allTeamActive.filter(p => p.station === 'Trạm 1').length;
      const allSt2 = allTeamActive.filter(p => p.station === 'Trạm 2').length;
      stMeta = ` · Trạm 1:${allSt1} · Trạm 2:${allSt2}`;

      const renderZone = (stVal, title, cls, list, full = false) => `
        <div class="team-st-zone ${cls}${full ? ' st-full' : ''}" data-dropteam="${t}" data-dropstation="${esc(stVal)}">
          <div class="team-st-zone-hd">
            <span>${esc(title)}</span>
            <span class="pill" style="font-size:10.5px;padding:1px 6px">${list.length} người</span>
          </div>
          <div class="team-card-list">
            ${list.length
              ? list.map((p, i) => renderMemberRow(p, i, false)).join('')
              : `<div class="team-st-empty">Kéo thả nhân sự vào ${esc(title)}</div>`}
          </div>
        </div>`;

      bodyHtml = `<div class="team-st-grid">
        ${renderZone('Trạm 1', 'Trạm 1', 'st-1', st1, false)}
        ${renderZone('Trạm 2', 'Trạm 2', 'st-2', st2, false)}
        ${stOther.length ? renderZone('', 'Chưa gán trạm / Chung (kéo lên Trạm 1 hoặc Trạm 2)', 'st-0', stOther, true) : ''}
      </div>`;
    } else {
      const rowsHtml = ordered.length
        ? ordered.map((p, idx) => renderMemberRow(p, idx, true)).join('')
        : `<div class="team-empty">${q || curTf === 'atv' ? 'Không có nhân sự khớp bộ lọc trong tổ này.' : 'Chưa có nhân sự nào trong tổ này. Bấm <b>"+ Thêm"</b> ở góc phải.'}</div>`;
      bodyHtml = `<div class="team-card-list">${rowsHtml}</div>`;
    }

    return `<div class="team-card ${cardCls}" data-teamcard="${t}">
      <div class="team-card-hd">
        <div class="team-card-title">
          <div class="tc-name">${esc(teamLabelText(t))} ${statusPill}</div>
          <div class="tc-meta">CB:${cbCnt} · TT:${ttCnt} · LX:${lxCnt} · NV:${nvCnt} · ATVSV:${atvCnt}${stMeta}${inactiveMembers.length ? ` · Ngưng trực:${inactiveMembers.length}` : ''}</div>
        </div>
        <div class="row center" style="gap:6px;margin:0;flex-shrink:0">
          ${t >= 1 && t <= 5 ? `<button type="button" class="btn sm" onclick="openTeamAdminModal('transfer', ${t})" title="Điều chuyển lâu dài nhân sự vào / ra ${esc(teamLabelText(t))}">⚙ Điều chuyển</button>` : ''}
          <button type="button" class="btn sm teal" data-addtoteam="${t}" title="Thêm nhân sự trực tiếp vào ${esc(teamLabelText(t))}">+ Thêm</button>
        </div>
      </div>
      ${bodyHtml}
    </div>`;
  }).join('');

  board.innerHTML = cardsHtml;
}

function renderHrTab(){
  const activeList = state.staff.filter(p => p.active);
  $('#bdgHr').textContent = `${activeList.length} người`;

  // Cảnh báo trùng tên
  const dups = getDuplicateNameGroups();
  $('#dupNameWarn').innerHTML = dups.length
    ? `<div class="msg warn small">Phát hiện <b>${dups.length} cặp nhân sự trùng khít họ tên</b>: ${dups.map(g => `<b>${esc(g[0].name)}</b> (${g.map(x => esc(x.code || 'Tổ ' + x.team)).join(', ')})`).join('; ')}. Hệ thống quản lý bằng ID riêng và tự gắn [Mã NV / Tổ] cạnh tên để không bao giờ nhầm lẫn!</div>`
    : '';

  // Thống kê nhanh 4 Tổ (click để chọn nhanh từng Tổ — bám theo tên Tổ trưởng)
  if (!uiState.hrTeamFilter || uiState.hrTeamFilter === 'all') uiState.hrTeamFilter = '1';
  const curTf = uiState.hrTeamFilter;
  const boxes = [1, 2, 3, 4].map(t => {
    const m = activeList.filter(p => p.team === t);
    const brk = ['CB', 'TT', 'LX', 'NV'].map(k => `${k}:${m.filter(x => x.group === k).length}`).join(' · ');
    return `<div class="stat-box clickable ${curTf === String(t) ? 'active' : ''}" data-hrteam="${t}" title="Click để mở ${esc(teamLabelText(t))}"><div class="k">${esc(teamLabelText(t, true))}</div><div class="v">${m.length} người</div><div class="s">${brk} · ATVSV: ${m.filter(x => x.atv).length}</div></div>`;
  });
  const hcCount = activeList.filter(p => p.team === 5).length;
  const unCount = activeList.filter(p => !p.team || p.team === 0).length;
  boxes.push(`<div class="stat-box" title="Tổng quân số toàn Đội đang hoạt động"><div class="k">Tổng toàn Đội</div><div class="v">${activeList.length} người</div><div class="s">ATVSV: ${activeList.filter(x => x.atv).length}${hcCount ? ` · HC: ${hcCount}` : ''}${unCount ? ` · Chưa xếp: ${unCount}` : ''}</div></div>`);
  $('#hrStats').innerHTML = boxes.join('');

  $$('#hrTeamPills [data-hrteam]').forEach(btn => {
    const k = btn.dataset.hrteam;
    btn.setAttribute('aria-pressed', String(k === curTf));
    if (k === '1' || k === '2' || k === '3' || k === '4') {
      btn.textContent = teamLabelText(Number(k), true);
    }
  });
  $$('#hrViewToggle [data-hrview]').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.hrview === uiState.hrViewMode));
  });

  // Lọc danh sách nhân sự
  const q = strip($('#inpFilterStaff').value || '');
  const countLeaveDays = (from, to) => {
    const a = toDayNum(from), b = toDayNum(to);
    return (a == null || b == null || b < a) ? 0 : (b - a + 1);
  };
  const leaveDaysOf = pid => state.leaves.filter(l => l.pid === pid).reduce((s, l) => s + countLeaveDays(l.from, l.to), 0);

  const shown = state.staff.filter(p => {
    if (curTf === 'atv' && !p.atv) return false;
    if (curTf !== 'all' && curTf !== 'atv' && String(Number(p.team) || 0) !== curTf) return false;
    return !q || strip(`${p.code} ${p.name} ${p.title} to ${p.team} ${p.station}`).includes(q);
  });

  const isTeamsView = uiState.hrViewMode !== 'table';
  const boardEl = $('#hrTeamBoard');
  const tblWrapEl = $('#hrTableWrap');
  if (boardEl) boardEl.hidden = !isTeamsView;
  if (tblWrapEl) tblWrapEl.hidden = isTeamsView;

  if (isTeamsView) {
    renderTeamBoard(shown, leaveDaysOf);
  } else {
    let html = `<thead><tr>
      <th style="width:42px">#</th>
      <th style="width:95px">Mã NV</th>
      <th style="min-width:185px">Họ và tên</th>
      <th style="min-width:170px">Chức danh</th>
      <th style="width:145px">Nhóm</th>
      <th style="width:105px">Tổ</th>
      <th style="width:105px">Trạm</th>
      <th style="width:62px;text-align:center">ATVSV</th>
      <th style="width:76px;text-align:center">Ngày vắng</th>
      <th style="width:68px;text-align:center">Đang trực</th>
      <th style="width:46px"></th>
    </tr></thead><tbody>`;

    shown.forEach((p, idx) => {
      const lvD = leaveDaysOf(p.id);
      html += `<tr data-pid="${p.id}" class="${p.active ? '' : 'inactive'}">
        <td class="muted">${idx + 1}</td>
        <td><input data-sf="code" value="${esc(p.code || '')}" placeholder="Mã NV"></td>
        <td><input data-sf="name" value="${esc(p.name)}" style="font-weight:600"></td>
        <td><input data-sf="title" value="${esc(p.title || '')}"></td>
        <td><select data-sf="group">${Object.keys(GROUP_NAMES).map(k => `<option value="${k}"${p.group === k ? ' selected' : ''}>${GROUP_SHORT[k]} – ${GROUP_NAMES[k].split(' (')[0]}</option>`).join('')}</select></td>
        <td><select data-sf="team">
          <option value="0"${!p.team ? ' selected' : ''}>-- Chọn --</option>
          ${[1, 2, 3, 4].map(t => `<option value="${t}"${p.team === t ? ' selected' : ''}>Tổ ${t}</option>`).join('')}
          <option value="5"${p.team === 5 ? ' selected' : ''}>HC (Hành chính)</option>
        </select></td>
        <td><select data-sf="station">
          <option value=""${!p.station ? ' selected' : ''}>Chung</option>
          <option value="Trạm 1"${p.station === 'Trạm 1' ? ' selected' : ''}>Trạm 1</option>
          <option value="Trạm 2"${p.station === 'Trạm 2' ? ' selected' : ''}>Trạm 2</option>
        </select></td>
        <td style="text-align:center"><input type="checkbox" data-sf="atv"${p.atv ? ' checked' : ''}></td>
        <td style="text-align:center">${lvD ? `<span class="pill warn">${lvD} ngày</span>` : '<span class="muted">–</span>'}</td>
        <td style="text-align:center"><input type="checkbox" data-sf="active"${p.active ? ' checked' : ''}></td>
        <td><button type="button" class="btn ghost sm" data-delstaff="${p.id}" title="Xóa">✕</button></td>
      </tr>`;
    });
    if (!shown.length){
      html += `<tr><td colspan="11" class="muted" style="text-align:center;padding:28px">${state.staff.length ? 'Không tìm thấy nhân sự phù hợp bộ lọc hiện tại.' : 'Chưa có nhân sự nào. Hãy bấm <b>"+ Thêm nhân sự"</b>, <b>"📂 Nạp từ Excel"</b> hoặc <b>"Nạp đội mẫu (37 người)"</b> ở góc trên bên phải.'}</td></tr>`;
    }
    html += `</tbody>`;
    $('#tblStaff').innerHTML = html;
  }

  // Cập nhật dropdown chọn người vắng
  const sel = $('#selLvStaff'), curVal = sel.value;
  sel.innerHTML = activeList.map(p => `<option value="${p.id}">${esc(staffDisplayName(p))} (${p.team === 5 ? 'HC' : (p.team >= 1 && p.team <= 4 ? 'Tổ ' + p.team : 'Chưa xếp')})</option>`).join('');
  if (curVal && activeList.some(p => String(p.id) === curVal)) sel.value = curVal;

  // Danh sách đợt nghỉ phép
  const staffMap = new Map(state.staff.map(p => [p.id, p]));
  const sortedLeaves = state.leaves.slice().sort((a, b) => a.from.localeCompare(b.from));
  $('#boxLeaves').innerHTML = sortedLeaves.length
    ? sortedLeaves.map(l => {
        const p = staffMap.get(l.pid);
        if (!p) return '';
        const nDays = countLeaveDays(l.from, l.to);
        const cCls = `c${String(l.code || '').toUpperCase().replace(/[^A-Za-z0-9_-]/g, '')}`;
        return `<span class="lv-chip">
          <span class="lv-code ${cCls}">${esc(l.code)}</span>
          <b>${esc(staffDisplayName(p))}</b> <span class="muted">(${p.team === 5 ? 'HC' : (p.team >= 1 && p.team <= 4 ? 'Tổ ' + p.team : 'Chưa xếp')})</span>
          <span>${fmtDM(l.from)}${l.to !== l.from ? ' – ' + fmtDM(l.to) : ''}</span>
          <span class="muted">(${nDays}N${l.doc ? ' · ' + esc(l.doc) : ''})</span>
          <button type="button" data-dellv="${l.id}" title="Xóa đợt vắng này">✕</button>
        </span>`;
      }).join('')
    : '<span class="small muted">Chưa có đợt nghỉ phép / công tác / ốm nào được ghi nhận.</span>';
}

function renderPhasesControl(){
  $('#boxPhases').innerHTML = [0, 1, 2, 3].map(t =>
    `<label class="fld">${esc(teamLabelText(t + 1, true))} ngày đầu ở ca
      <select class="ph-sel" data-t="${t}">${SHIFT_NAMES.map((nm, i) => `<option value="${i}"${state.config.phases[t] === i ? ' selected' : ''}>${nm}</option>`).join('')}</select>
    </label>`
  ).join('');
}

function onSchedLeaveFromChange(val){
  const toEl = $('#inpSchedLvTo');
  if (toEl && val && (!toEl.value || toEl.value < val)) toEl.value = val;
}

/* Gộp các đợt nghỉ liên tiếp của cùng 1 nhân sự + cùng mã + cùng lý do thành 1 khoảng gọn */
function groupConsecutiveLeaves(list){
  const sorted = (list || []).slice().sort((a, b) =>
    (a.pid - b.pid) ||
    String(a.code || '').localeCompare(String(b.code || '')) ||
    String(a.doc || '').localeCompare(String(b.doc || '')) ||
    a.from.localeCompare(b.from)
  );
  const grouped = [];
  for (const l of sorted){
    const prev = grouped[grouped.length - 1];
    const dFrom = toDayNum(l.from);
    const dTo = toDayNum(l.to);
    if (prev && prev.pid === l.pid && prev.code === l.code && (prev.doc || '') === (l.doc || '') && dFrom != null && prev._toDn != null && dFrom <= prev._toDn + 1){
      if (dTo != null && dTo > prev._toDn){
        prev._toDn = dTo;
        prev.to = l.to;
      }
      prev.ids.push(l.id);
    } else {
      grouped.push({ pid: l.pid, code: l.code, from: l.from, to: l.to, doc: l.doc || '', ids: [l.id], _toDn: dTo });
    }
  }
  return grouped.sort((a, b) => a.from.localeCompare(b.from) || a.pid - b.pid);
}

function renderSchedLeavesPanel(){
  const sel = $('#selSchedLvStaff');
  const box = $('#boxSchedLeaves');
  const bdg = $('#bdgSchedLeaves');
  if (!sel || !box) return;

  const activeList = state.staff.filter(p => p.active);
  const curVal = sel.value;
  sel.innerHTML = activeList.length
    ? activeList.map(p => `<option value="${p.id}">${esc(staffDisplayName(p))} (${esc(teamLabelText(p.team, true))})</option>`).join('')
    : '<option value="">-- Chưa có nhân sự --</option>';
  if (curVal && activeList.some(p => String(p.id) === curVal)) sel.value = curVal;

  const fromEl = $('#inpSchedLvFrom');
  if (fromEl && !fromEl.value && state.config.schedStart) fromEl.value = state.config.schedStart;

  const startDn = toDayNum(state.config.schedStart);
  const nDays = Math.max(1, +state.config.schedDays || 30);
  const rangeStart = startDn != null ? isoOf(startDn) : '';
  const rangeEnd = startDn != null ? isoOf(startDn + nDays - 1) : '';

  const staffMap = new Map(state.staff.map(p => [p.id, p]));
  const inRangeRaw = [];
  const outRangeRaw = [];
  for (const l of state.leaves){
    if (!staffMap.has(l.pid)) continue;
    const inRange = !rangeStart || (l.to >= rangeStart && l.from <= rangeEnd);
    if (inRange) inRangeRaw.push(l);
    else outRangeRaw.push(l);
  }

  const inRangeGrouped = groupConsecutiveLeaves(inRangeRaw);
  const outRangeGrouped = groupConsecutiveLeaves(outRangeRaw);
  const countLeaveDays = (from, to) => {
    const a = toDayNum(from), b = toDayNum(to);
    return (a == null || b == null || b < a) ? 0 : (b - a + 1);
  };

  const renderChip = (g, isOut) => {
    const p = staffMap.get(g.pid);
    if (!p) return '';
    const nDaysLv = countLeaveDays(g.from, g.to);
    const cCls = `c${String(g.code || '').toUpperCase().replace(/[^A-Za-z0-9_-]/g, '')}`;
    const idsArg = g.ids.join(',');
    return `<span class="lv-chip"${isOut ? ' style="opacity:.78"' : ''}>
      <span class="lv-code ${cCls}">${esc(g.code)}</span>
      <b>${esc(staffDisplayName(p))}</b> <span class="muted">(${p.team === 5 ? 'HC' : (p.team >= 1 && p.team <= 4 ? 'Tổ ' + p.team : 'Chưa xếp')})</span>
      <span>${fmtDM(g.from)}${g.to !== g.from ? ' – ' + fmtDM(g.to) : ''}</span>
      <span class="muted">(${nDaysLv}N${g.doc ? ' · ' + esc(g.doc) : ''})</span>
      <button type="button" data-ids="${esc(idsArg)}" onclick="removeLeaveFromScheduleTab(this.dataset.ids)" title="Xóa đợt vắng này">✕</button>
    </span>`;
  };

  let html = '';
  if (inRangeGrouped.length){
    html += inRangeGrouped.map(g => renderChip(g, false)).join('');
  } else {
    html += `<span class="small muted">Trong kỳ lịch hiện tại${rangeStart ? ` (${fmtDM(rangeStart)} – ${fmtDM(rangeEnd)})` : ''} chưa có người nghỉ phép / công tác. Khi gắn người vắng, hệ thống sẽ tự chia tăng cường và gom gọn vào cột <b>Ghi chú</b> trên bảng lịch trực.</span>`;
  }

  if (outRangeGrouped.length){
    html += `<details style="width:100%;margin-top:6px;border-top:1px dashed var(--ln);padding-top:6px">
      <summary class="small muted" style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span>📁 Đã ẩn <b>${outRangeGrouped.length} đợt vắng</b> thuộc kỳ/tháng khác (ngoài khoảng ${fmtDM(rangeStart)} – ${fmtDM(rangeEnd)})</span>
        <button type="button" class="btn sm ghost" style="color:var(--bad)" onclick="event.preventDefault();event.stopPropagation();clearOutOfRangeLeaves()">🗑 Dọn đợt ngoài kỳ</button>
      </summary>
      <div class="leaves-list" style="margin-top:6px">${outRangeGrouped.map(g => renderChip(g, true)).join('')}</div>
    </details>`;
  }
  box.innerHTML = html;

  if (bdg){
    bdg.textContent = inRangeGrouped.length
      ? `${inRangeGrouped.length} đợt trong kỳ`
      : (outRangeGrouped.length ? `0 trong kỳ (${outRangeGrouped.length} kỳ khác)` : '0 đợt vắng');
  }
}

function clearOutOfRangeLeaves(){
  const startDn = toDayNum(state.config.schedStart);
  const nDays = Math.max(1, +state.config.schedDays || 30);
  if (startDn == null) return;
  const rangeStart = isoOf(startDn);
  const rangeEnd = isoOf(startDn + nDays - 1);
  const outCnt = state.leaves.filter(l => !(l.to >= rangeStart && l.from <= rangeEnd)).length;
  if (!outCnt) return;
  if (!confirm(`Xóa ${outCnt} bản ghi nghỉ phép/công tác nằm ngoài kỳ lịch (${fmtDM(rangeStart)} – ${fmtDM(rangeEnd)})?`)) return;
  state.leaves = state.leaves.filter(l => (l.to >= rangeStart && l.from <= rangeEnd));
  saveState(); renderAll();
  showToast(`Đã dọn ${outCnt} đợt vắng ngoài kỳ lịch.`);
}

function addLeaveFromScheduleTab(){
  const pid = +($('#selSchedLvStaff')?.value || 0);
  const code = $('#selSchedLvCode')?.value || 'F';
  const from = $('#inpSchedLvFrom')?.value || '';
  const to = $('#inpSchedLvTo')?.value || from;
  const doc = ($('#inpSchedLvDoc')?.value || '').trim();
  if (!pid || !from) return alert('Vui lòng chọn nhân sự và Từ ngày.');
  if (to < from) return alert('Đến ngày phải lớn hơn hoặc bằng Từ ngày.');

  state.leaves.push({ id: uid(), pid, code, from, to, doc });
  if ($('#inpSchedLvDoc')) $('#inpSchedLvDoc').value = '';
  saveState();

  const p = state.staff.find(x => x.id === pid);
  const who = p ? staffDisplayName(p) : 'nhân sự';
  const autoRecalc = $('#chkSchedLvAutoRecalc')?.checked !== false;
  if (autoRecalc && state.staff.some(x => x.active)){
    const lockedInRange = Object.values(state.schedDays || {})
      .filter(d => d && d.locked && d.iso >= from && d.iso <= to)
      .sort((a, b) => a.iso.localeCompare(b.iso));
    if (lockedInRange.length){
      const preview = lockedInRange.slice(0, 5).map(d => fmtDM(d.iso)).join(', ') + (lockedInRange.length > 5 ? '…' : '');
      if (confirm(`Có ${lockedInRange.length} ngày trong đợt vắng này đang bị KHÓA lịch (${preview}), nên máy chưa thể tự chia tăng cường.\n\nBạn có muốn tự động MỞ KHÓA các ngày này để chia tăng cường ngay không?`)){
        lockedInRange.forEach(d => { d.locked = false; });
      }
    }
    generateSchedule(false);
    showToast(`Đã gắn [${code}] cho ${who} & tự chia lại lịch tăng cường!`);
  } else {
    renderAll();
    showToast(`Đã gắn [${code}] cho ${who}. Bấm "Tạo / Cập nhật lịch trực" để chia lại.`);
  }
}

function removeLeaveFromScheduleTab(leaveIds){
  const delSet = new Set(String(leaveIds).split(',').map(x => +x).filter(Boolean));
  if (!delSet.size) return;
  state.leaves = state.leaves.filter(l => !delSet.has(l.id));
  saveState();
  const autoRecalc = $('#chkSchedLvAutoRecalc')?.checked !== false;
  if (autoRecalc && Object.keys(state.schedDays || {}).length > 0){
    generateSchedule(false);
    showToast('Đã gỡ đợt vắng & tự chia lại lịch trực!');
  } else {
    renderAll();
    showToast('Đã gỡ đợt vắng');
  }
}

function renderScheduleTab(){
  renderPhasesControl();
  renderSchedLeavesPanel();
  const { daysList, evByPid, warns, totalSubs } = collectScheduleStatsAndWarnings();
  $('#bdgSched').textContent = `${daysList.length} ngày`;
  const lockedCnt = daysList.filter(d => d.locked).length;
  $('#schedSummaryPill').textContent = daysList.length
    ? `${daysList.length} ngày · ${totalSubs} lượt tăng cường${lockedCnt ? ` · Đã khóa ${lockedCnt} ngày` : ''}`
    : 'Chưa tạo lịch';

  $('#schedWarnings').innerHTML = warns.length
    ? `<div class="msg warn small"><b>Cần lưu ý (${warns.length}):</b><ul style="margin:4px 0 0;padding-left:18px">${warns.slice(0, 18).map(w => `<li>${esc(w)}</li>`).join('')}${warns.length > 18 ? `<li>… và ${warns.length - 18} cảnh báo khác</li>` : ''}</ul></div>`
    : '';

  const staffMap = new Map(state.staff.map(p => [p.id, p]));
  const showSt = state.config.showStation;
  const showRoster = state.config.showRoster !== false;
  const findQ = strip(uiState.schedFind || '');

  const hlCls = p => {
    if (!findQ) return '';
    return strip(`${p.name} ${p.code || ''} to ${p.team}`).includes(findQ) ? ' hl-hit' : ' hl-dim';
  };

  const fmtBadges = p => {
    const atvTag = p.atv ? `<span class="m-atv">ATVSV</span>` : '';
    return atvTag;
  };

  const renderStationGroupedRoster = (items, getSt, renderLine) => {
    if (!showSt){
      return `<ul class="mem-list">${items.map(renderLine).join('')}</ul>`;
    }
    const buckets = [
      { cls: 'st-1', label: 'Trạm 1', list: items.filter(it => getSt(it) === 'Trạm 1') },
      { cls: 'st-2', label: 'Trạm 2', list: items.filter(it => getSt(it) === 'Trạm 2') },
      { cls: 'st-0', label: 'Chung', list: items.filter(it => getSt(it) !== 'Trạm 1' && getSt(it) !== 'Trạm 2') }
    ].filter(b => b.list.length > 0);
    if (!buckets.length) return `<ul class="mem-list"></ul>`;
    return buckets.map(b => `<div class="sched-st-group ${b.cls}">
      <div class="sched-st-hd"><span>${b.label}</span><span class="sched-st-cnt">${b.list.length}</span></div>
      <ul class="mem-list">${b.list.map(renderLine).join('')}</ul>
    </div>`).join('');
  };

  const roleBadgeTxt = p => (typeof formatStaffRoleBadge === 'function' ? formatStaffRoleBadge(p) : (GROUP_SHORT[p.group] || p.group || 'NV'));

  const renderShiftCell = (d, sIdx) => {
    const sh = d.shifts[sIdx];
    const eff = getEffectiveShiftRoster(d, sIdx);
    const low = eff.presentCount < sh.minH;
    const teamTag = `<span class="sched-team-tag" title="${esc(teamLabelText(sh.team + 1))}">${esc(teamLabelText(sh.team + 1, true))}</span>`;

    const formatMemberLine = (p, isAbs, absCode, isSub) => {
      const cls = (isAbs ? 'abs' : (isSub ? 'sub sub-red' : '')) + hlCls(p);
      const rb = roleBadgeTxt(p);
      const role = isSub ? `– ${rb} (TC)` : `– ${rb}`;
      return `<li class="${cls.trim()}">${isSub ? '+ ' : ''}${esc(staffDisplayName(p))} <span class="m-role">${role}</span>${fmtBadges(p)}${isAbs ? `<span class="m-code">${esc(absCode)}</span>` : ''}</li>`;
    };

    // Gộp người chính + người tăng cường, sắp chuẩn CB → TT → LX → NV
    const mainIdSet = new Set(eff.mainMembers.map(m => m.id));
    const subIdSet = new Set(eff.subPersons.map(p => p.id));
    const merged = sortStaffByRank([...eff.mainMembers, ...eff.subPersons.filter(p => !mainIdSet.has(p.id))]);
    const getShiftMemberStation = p => (!mainIdSet.has(p.id) && eff.subStationMap && eff.subStationMap.has(p.id))
      ? eff.subStationMap.get(p.id)
      : (p.station || '');
    const rosterHtml = renderStationGroupedRoster(
      merged,
      getShiftMemberStation,
      p => subIdSet.has(p.id) && !mainIdSet.has(p.id)
        ? formatMemberLine(p, false, '', true)
        : formatMemberLine(p, eff.absentMap.has(p.id), eff.absentMap.get(p.id), false)
    );

    if (showRoster){
      return `<div class="shift-box">
        <div class="shift-top no-print">
          <span class="shift-head">${teamTag} <span class="pill ${low ? 'bad' : 'ok'}">${eff.presentCount}/${sh.minH}</span></span>
          <button type="button" class="btn sm no-print" data-editshift="${esc(d.iso)}:${sIdx}"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-edit"/></svg>Tùy biến</button>
        </div>
        ${rosterHtml}
      </div>`;
    }

    return `<div class="shift-box">
      <div class="shift-top">
        <details>
          <summary style="font-size:13px">${teamTag} <span class="pill ${low ? 'bad' : 'ok'}">${eff.presentCount}/${sh.minH}</span></summary>
          ${rosterHtml}
        </details>
        <button type="button" class="btn sm no-print" data-editshift="${esc(d.iso)}:${sIdx}"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-edit"/></svg>Tùy biến</button>
      </div>
    </div>`;
  };

  const renderRestCell = (d, teamIdx) => {
    const teamNum = (d.teams?.[teamIdx] ?? teamIdx) + 1;
    const info = getRestTeamRoster(d, teamNum);
    const teamTag = `<span class="sched-team-tag" title="${esc(teamLabelText(teamNum))}">${esc(teamLabelText(teamNum, true))}</span>`;
    const metaParts = [];
    if (info.tcOutCount) metaParts.push(`TC: ${info.tcOutCount}`);
    if (info.leaveCount) metaParts.push(`Vắng: ${info.leaveCount}`);

    const rosterHtml = renderStationGroupedRoster(
      info.items,
      it => it.person.station || '',
      ({ person: p, leaveCode, tcShifts }) => {
        const hCls = hlCls(p);
        const rb = roleBadgeTxt(p);
        if (tcShifts.length){
          return `<li class="${('tc-out' + hCls).trim()}">${esc(staffDisplayName(p))} <span class="m-role">– ${rb}</span>${fmtBadges(p)}<span class="m-tc">→ TC Ca ${esc(tcShifts.join('+'))}</span></li>`;
        }
        if (leaveCode){
          return `<li class="${('abs' + hCls).trim()}">${esc(staffDisplayName(p))} <span class="m-role">– ${rb}</span>${fmtBadges(p)}<span class="m-code">${esc(leaveCode)}</span></li>`;
        }
        return `<li class="${hCls.trim()}">${esc(staffDisplayName(p))} <span class="m-role">– ${rb}</span>${fmtBadges(p)}</li>`;
      }
    );

    const countPill = `<span class="pill ${info.tcOutCount ? 'warn' : ''}">${info.restingCount}/${info.totalCount}</span>`;
    const metaHtml = metaParts.length ? `<span class="small muted">${esc(metaParts.join(' · '))}</span>` : '';

    if (showRoster){
      return `<div class="rest-box">
        <div class="shift-top no-print">
          <span class="shift-head">${teamTag} ${countPill}</span>
          ${metaHtml}
        </div>
        ${rosterHtml}
      </div>`;
    }

    return `<div class="rest-box">
      <div class="shift-top">
        <details>
          <summary style="font-size:13px">${teamTag} ${countPill}</summary>
          ${rosterHtml}
        </details>
        ${metaHtml}
      </div>
    </div>`;
  };

  if (!daysList.length){
    $('#tblSched').innerHTML = `<tr><td style="padding:18px;border:0"><div class="empty-state">
      <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-calendar"/></svg></div>
      <div class="empty-state-title">Chưa khởi tạo lịch trực cho kỳ này</div>
      <div class="empty-state-desc">Hệ thống sẽ tự chia 4 Tổ quay vòng Ngày → Đêm → Ra ca → Nghỉ và điều động tăng cường công bằng khi có người vắng.</div>
      <div class="empty-state-act">
        <button type="button" class="btn primary" onclick="document.getElementById('btnGenerateSched').click()"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-bolt"/></svg>Tạo lịch trực ngay</button>
        <button type="button" class="btn" onclick="document.getElementById('btnOpenImportDocx').click()"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-upload"/></svg>Nhập từ Word / Excel</button>
      </div>
    </div></td></tr>`;
  } else {
    let h = `<thead><tr>
      <th style="width:112px">Ngày</th>
      <th class="th-d"><span class="sh-tag d">Ca Ngày</span> 06h–18h</th>
      <th class="th-n"><span class="sh-tag n">Ca Đêm</span> 18h–06h</th>
      <th class="th-r"><span class="sh-tag r">Ra ca</span></th>
      <th class="th-off"><span class="sh-tag off">Ngày nghỉ</span></th>
      <th class="th-note">Ghi chú <span class="small muted">(Nghỉ phép · Tăng cường)</span></th>
    </tr></thead><tbody>`;
    const renderNoteCell = dayObj => {
      const { leaves, subs } = getDayScheduleCombinedNotes(dayObj);
      const subHtmlItems = subs.map(s => {
        if (s.rPerson){
          const rTeam = s.rPerson.team >= 1 && s.rPerson.team <= 4 ? `Tổ ${s.rPerson.team}` : (s.rPerson.team === 5 ? 'HC' : '');
          const absMeta = s.aPerson ? [s.absCode, s.aPerson.station].filter(Boolean).join(' · ') : '';
          const targetTxt = s.aPerson
            ? ` thay <b>${esc(staffDisplayName(s.aPerson))}</b>${absMeta ? ` (${esc(absMeta)})` : ''}`
            : (s.why && s.why !== 'TC' ? ` (${esc(s.why)})` : '');
          return `<li class="note-TC"><b>TC Ca ${esc(s.shiftName)}:</b> ${esc(staffDisplayName(s.rPerson))}${rTeam ? ` <span class="m-role">(${esc(rTeam)})</span>` : ''}<span class="note-why">${targetTxt}${s.manual ? ' · sửa tay' : ''}</span></li>`;
        }
        if (s.aPerson){
          return `<li class="note-TC-warn">⚠ Ca ${esc(s.shiftName)}: ${esc(staffDisplayName(s.aPerson))} vắng — chưa có người thay (${esc(s.why)})</li>`;
        }
        return '';
      }).filter(Boolean);
      if (!leaves.length && !subHtmlItems.length) return `<span class="muted small">—</span>`;
      let items = '';
      if (leaves.length){
        items += leaves.map(n => {
          const nCls = String(n.code || '').replace(/[^A-Za-z0-9_-]/g, '');
          return `<li class="note-${nCls}"><span class="nw"><b>${esc(staffDisplayName(n.person))}</b> <span class="m-role">– ${GROUP_SHORT[n.person.group] || ''}</span>:</span> <span class="note-why">${esc(n.label)}${n.doc ? ` (${esc(n.doc)})` : ''}</span></li>`;
        }).join('');
      }
      if (subHtmlItems.length){
        if (leaves.length) items += `<li class="sched-note-sep">Tăng cường:</li>`;
        items += subHtmlItems.join('');
      }
      return `<ul class="mem-list note-list">${items}</ul>`;
    };
    for (const d of daysList){
      const o = fromDayNum(toDayNum(d.iso));
      const isWknd = o.wd === 0 || o.wd === 6;
      h += `<tr class="${d.locked ? 'locked-row' : ''}">
        <td class="date-cell">
          <div class="date-main">
            <span class="date-wd ${isWknd ? 'wknd' : ''}">${WD_SHORT[o.wd]}</span>
            <span>${fmtDM(d.iso)}<span class="muted" style="font-weight:500">/${String(o.y).slice(2)}</span></span>
          </div>
          <div style="margin-top:6px">
            <button type="button" class="btn sm ghost no-print" data-togglelock="${esc(d.iso)}" title="Khóa / Mở khóa ngày này"><svg class="ico ico-sm" aria-hidden="true"><use href="#${d.locked ? 'i-lock' : 'i-unlock'}"/></svg>${d.locked ? 'Đã khóa' : 'Mở'}</button>
          </div>
        </td>
        <td>${renderShiftCell(d, 0)}</td>
        <td>${renderShiftCell(d, 1)}</td>
        <td>${renderRestCell(d, 2)}</td>
        <td>${renderRestCell(d, 3)}</td>
        <td class="note-cell">${renderNoteCell(d)}</td>
      </tr>`;
    }
    h += `</tbody>`;
    $('#tblSched').innerHTML = h;
  }

  // Chế độ xem Lịch tháng (Calendar View)
  const calWrap = document.getElementById('schedCalendarWrap');
  const tblWrap = document.getElementById('schedTableWrap');
  if (calWrap && tblWrap) {
    const isCal = schedViewMode === 'calendar';
    const ovWrap = document.getElementById('schedOverviewWrap');
    const isOv = schedViewMode === 'overview';
    if (ovWrap) ovWrap.hidden = !isOv;
    calWrap.hidden = !isCal;
    tblWrap.hidden = isCal || isOv;
    const bO = document.getElementById('btnSchedViewOverview');
    const bT = document.getElementById('btnSchedViewTable');
    const bC = document.getElementById('btnSchedViewCal');
    if (bO) bO.setAttribute('aria-pressed', String(isOv));
    if (bT) bT.setAttribute('aria-pressed', String(!isOv && !isCal));
    if (bC) bC.setAttribute('aria-pressed', String(isCal));
    if (isOv) renderScheduleOverviewView(daysList);
    if (isCal) renderScheduleCalendarView(daysList);
  }
  if (typeof updateSidebarStepperState === 'function') updateSidebarStepperState();

  // Bảng thống kê tăng cường
  const subRows = state.staff.filter(p => p.active && (evByPid.get(p.id)?.length || 0) > 0)
    .sort((a, b) => (evByPid.get(b.id).length - evByPid.get(a.id).length) || a.team - b.team);
  let stHtml = `<thead><tr><th>Họ và tên</th><th>Tổ</th><th>Nhóm</th><th>Số ca TC</th><th>Chi tiết các ngày đi tăng cường</th></tr></thead><tbody>`;
  if (!subRows.length){
    stHtml += `<tr><td colspan="5" class="muted" style="text-align:center;padding:18px">Chưa phát sinh lượt tăng cường nào trong kỳ này.</td></tr>`;
  } else {
    for (const p of subRows){
      const evs = evByPid.get(p.id).slice().sort((a, b) => a.d.localeCompare(b.d));
      const tCls = p.team >= 1 && p.team <= 5 ? `t${p.team}` : 't0';
      stHtml += `<tr>
        <td><b>${esc(staffDisplayName(p))}</b>${p.atv ? ' <span class="pill ac">ATVSV</span>' : ''}</td>
        <td><span class="team-chip ${tCls}">${p.team === 5 ? 'HC' : (p.team >= 1 && p.team <= 4 ? `Tổ ${p.team}` : 'Chưa xếp')}</span></td>
        <td>${GROUP_SHORT[p.group]}</td>
        <td><span class="pill teal">${evs.length}</span></td>
        <td class="small muted">${evs.map(x => `${fmtDM(x.d)} Ca ${esc(x.ca)}${x.src === 'hist' ? ' (đầu kỳ)' : ''}${x.from ? ' thay ' + esc(x.from) : ''}`).join(' · ')}</td>
      </tr>`;
    }
  }
  stHtml += `</tbody>`;
  $('#tblSubStats').innerHTML = stHtml;
}

let schedViewMode = (typeof window !== 'undefined' && window.innerWidth <= 768) ? 'overview' : 'table';

function setSchedViewMode(mode) {
  schedViewMode = (mode === 'calendar' || mode === 'overview') ? mode : 'table';
  renderScheduleTab();
}

function renderScheduleOverviewView(daysList) {
  const wrap = document.getElementById('schedOverviewWrap');
  if (!wrap) return;
  if (!daysList || !daysList.length) {
    wrap.innerHTML = `<div class="empty-state">
      <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-calendar"/></svg></div>
      <div class="empty-state-title">Chưa có lịch trực để hiển thị</div>
      <div class="empty-state-desc">Chọn ngày bắt đầu, trạng thái 4 Tổ ngày đầu rồi bấm <b>Tự động chia lịch trực</b>.</div>
    </div>`;
    return;
  }

  const findQ = strip(uiState.schedFind || '');
  const shortTeam = tNum => {
    const ld = typeof getTeamLeader === 'function' ? getTeamLeader(tNum) : null;
    if (ld) {
      const words = (typeof formatTitleCaseName === 'function' ? formatTitleCaseName(ld.name) : ld.name).split(/\s+/);
      const last = words[words.length - 1] || ld.name;
      return `Tổ ${tNum} (${last})`;
    }
    return `Tổ ${tNum}`;
  };

  const cards = daysList.map(d => {
    const o = fromDayNum(toDayNum(d.iso));
    const e0 = getEffectiveShiftRoster(d, 0);
    const e1 = getEffectiveShiftRoster(d, 1);
    const t0 = (d.shifts && d.shifts[0] ? d.shifts[0].team : d.teams[0]) + 1;
    const t1 = (d.shifts && d.shifts[1] ? d.shifts[1].team : d.teams[1]) + 1;
    const t2 = (d.teams?.[2] ?? 2) + 1;
    const t3 = (d.teams?.[3] ?? 3) + 1;
    const min0 = d.shifts?.[0]?.minH ?? (+state.config.minH || 9);
    const min1 = d.shifts?.[1]?.minH ?? (+state.config.minH || 9);
    const ok0 = e0.presentCount >= min0;
    const ok1 = e1.presentCount >= min1;

    const combined = typeof getDayScheduleCombinedNotes === 'function'
      ? getDayScheduleCombinedNotes(d)
      : { leaves: getDayLeaveNotes(d.iso), subs: [] };
    const noteItems = [
      ...combined.subs.map(s => {
        if (s.rPerson) return `<span class="pill teal">TC ${esc(s.shiftName)}: ${esc(staffDisplayName(s.rPerson))}</span>`;
        return `<span class="pill expired">⚠ Thiếu TC ${esc(s.shiftName)}</span>`;
      }),
      ...combined.leaves.map(n => `<span class="pill soon">${esc(staffDisplayName(n.person))} (${esc(n.code)})</span>`)
    ];

    const isToday = d.iso === todayIso;
    const isSun = o.wd === 0;
    let dimCls = '';
    if (findQ) {
      const allIds = [...e0.allPresentIds, ...e1.allPresentIds];
      const hit = state.staff.some(p => allIds.includes(p.id) && strip(`${p.name} ${p.code || ''} to ${p.team}`).includes(findQ));
      if (!hit) dimCls = ' hl-dim';
    }

    return `<article class="sched-ov-card${d.locked ? ' locked' : ''}${isToday ? ' is-today' : ''}${dimCls}">
      <div class="sched-ov-hd">
        <div class="row center" style="gap:6px">
          <span class="wd-badge${isSun ? ' sun' : ''}">${WD_SHORT[o.wd]}</span>
          <b class="sched-ov-date">${fmtDMY(d.iso)}</b>
          ${isToday ? '<span class="pill teal">Hôm nay</span>' : ''}
        </div>
        <div class="row center" style="gap:5px">
          <button type="button" class="btn sm ghost" data-lock="${esc(d.iso)}" onclick="const d=state.schedDays[this.dataset.lock];if(d){d.locked=!d.locked;saveState();renderScheduleTab();}" title="Khóa / Mở khóa ngày này">${d.locked ? '🔒 Đã khóa' : '🔓 Mở'}</button>
          <button type="button" class="btn sm teal" data-iso="${esc(d.iso)}" onclick="openDayQuickDetailModal(this.dataset.iso)">Chi tiết →</button>
        </div>
      </div>
      <div class="sched-ov-grid">
        <button type="button" class="sched-ov-slot slot-day" data-iso="${esc(d.iso)}" onclick="openShiftCustomModal(this.dataset.iso, 0)">
          <span class="slot-lbl">☀️ Ca Ngày <small>06h–18h</small></span>
          <span class="slot-val"><b>${esc(shortTeam(t0))}</b> <span class="pill ${ok0 ? 'ok' : 'expired'}">${e0.presentCount}/${min0}</span></span>
        </button>
        <button type="button" class="sched-ov-slot slot-night" data-iso="${esc(d.iso)}" onclick="openShiftCustomModal(this.dataset.iso, 1)">
          <span class="slot-lbl">🌙 Ca Đêm <small>18h–06h</small></span>
          <span class="slot-val"><b>${esc(shortTeam(t1))}</b> <span class="pill ${ok1 ? 'ok' : 'expired'}">${e1.presentCount}/${min1}</span></span>
        </button>
        <div class="sched-ov-slot slot-raca" data-iso="${esc(d.iso)}" onclick="openDayQuickDetailModal(this.dataset.iso)">
          <span class="slot-lbl">🔄 Ra ca <small>06h</small></span>
          <span class="slot-val"><b>${esc(shortTeam(t2))}</b></span>
        </div>
        <div class="sched-ov-slot slot-off" data-iso="${esc(d.iso)}" onclick="openDayQuickDetailModal(this.dataset.iso)">
          <span class="slot-lbl">🌿 Ngày nghỉ <small>NB</small></span>
          <span class="slot-val"><b>${esc(shortTeam(t3))}</b></span>
        </div>
      </div>
      ${noteItems.length ? `<div class="sched-ov-notes">${noteItems.join('')}</div>` : ''}
    </article>`;
  }).join('');

  wrap.innerHTML = `<div class="sched-ov-list">${cards}</div>`;
}

function renderScheduleCalendarView(daysList) {
  const wrap = document.getElementById('schedCalendarWrap');
  if (!wrap) return;
  if (!daysList || !daysList.length) {
    wrap.innerHTML = `<div class="empty-state">
      <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-calendar"/></svg></div>
      <div class="empty-state-title">Chưa có lịch trực để hiển thị Lịch tháng</div>
      <div class="empty-state-desc">Hãy khởi tạo lịch trực 4 Tổ để theo dõi trực quan theo từng tuần và từng tháng.</div>
      <div class="empty-state-act">
        <button type="button" class="btn primary" onclick="document.getElementById('btnGenerateSched').click()"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-bolt"/></svg>Tạo lịch trực ngay</button>
      </div>
    </div>`;
    return;
  }

  // Gom ngày theo từng tháng YYYY-MM
  const byMonth = new Map();
  for (const d of daysList) {
    const o = fromDayNum(toDayNum(d.iso));
    const mk = `${o.y}-${pad2(o.m)}`;
    if (!byMonth.has(mk)) byMonth.set(mk, { y: o.y, m: o.m, map: new Map() });
    byMonth.get(mk).map.set(o.d, d);
  }

  const wdHeaders = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((lbl, i) =>
    `<div class="cal-wd-hdr${i >= 5 ? ' wknd' : ''}">${lbl}</div>`
  ).join('');

  const monthsHtml = Array.from(byMonth.values()).map(({ y, m, map }) => {
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const firstWd = fromDayNum(Date.UTC(y, m - 1, 1) / DAY_MS).wd; // 0=CN, 1=T2..6=T7
    const leadBlanks = firstWd === 0 ? 6 : (firstWd - 1);
    const cells = [];
    for (let i = 0; i < leadBlanks; i++) cells.push('<div class="cal-day empty"></div>');

    for (let day = 1; day <= dim; day++) {
      const d = map.get(day);
      const dn = Date.UTC(y, m - 1, day) / DAY_MS;
      const iso = isoOf(dn);
      const wd = fromDayNum(dn).wd;
      const isWknd = wd === 0 || wd === 6;
      const isToday = typeof todayIso !== 'undefined' && iso === todayIso;

      if (!d) {
        cells.push(`<div class="cal-day empty${isWknd ? ' wknd' : ''}"><div class="cal-day-top"><span class="cal-day-num">${day}</span></div></div>`);
        continue;
      }
      const e0 = getEffectiveShiftRoster(d, 0);
      const e1 = getEffectiveShiftRoster(d, 1);
      const min0 = d.shifts[0]?.minH || state.config.minH || 9;
      const min1 = d.shifts[1]?.minH || state.config.minH || 9;
      const short0 = e0.presentCount < min0;
      const short1 = e1.presentCount < min1;
      const tcCnt = (e0.activeSubs?.length || 0) + (e1.activeSubs?.length || 0);
      const lvCnt = getDayLeaveNotes(iso).length;

      cells.push(`<button type="button" class="cal-day${isWknd ? ' wknd' : ''}${isToday ? ' today' : ''}${(short0 || short1) ? ' warn-short' : ''}" data-iso="${esc(iso)}" onclick="openDayQuickDetailModal(this.dataset.iso)">
        <div class="cal-day-top">
          <span class="cal-day-num">${day}</span>
          <span class="cal-day-flags">${d.locked ? '🔒' : ''}${isToday ? '<span style="color:var(--teal);font-weight:800;font-size:10px">Hôm nay</span>' : ''}</span>
        </div>
        <div class="cal-shift-pill day${short0 ? ' short' : ''}"><span>☀️<span class="cal-sh-lbl"> Ngày</span></span><span>${e0.presentCount}/${min0}</span></div>
        <div class="cal-shift-pill night${short1 ? ' short' : ''}"><span>🌙<span class="cal-sh-lbl"> Đêm</span></span><span>${e1.presentCount}/${min1}</span></div>
        <div class="cal-meta-row">
          ${tcCnt ? `<span class="cal-mini-tag tc">+${tcCnt} TC</span>` : ''}
          ${lvCnt ? `<span class="cal-mini-tag lv">${lvCnt} vắng</span>` : ''}
        </div>
      </button>`);
    }
    const tail = (7 - (cells.length % 7)) % 7;
    for (let i = 0; i < tail; i++) cells.push('<div class="cal-day empty"></div>');

    return `<div class="sched-cal-month">
      <div class="sched-cal-mh">
        <span>📅 Tháng ${pad2(m)}/${y}</span>
        <span class="small muted">${map.size} ngày đã lập lịch · Bấm vào ô ngày bất kỳ để xem &amp; tùy biến ca</span>
      </div>
      <div class="sched-cal-grid">${wdHeaders}${cells.join('')}</div>
    </div>`;
  }).join('');

  wrap.innerHTML = monthsHtml;
}

function openDayQuickDetailModal(iso) {
  const d = state.schedDays && state.schedDays[iso];
  if (!d) return;
  const o = fromDayNum(toDayNum(iso));
  const e0 = getEffectiveShiftRoster(d, 0);
  const e1 = getEffectiveShiftRoster(d, 1);
  const raca = getRestTeamRoster(d, (d.teams?.[2] ?? 2) + 1);
  const off = getRestTeamRoster(d, (d.teams?.[3] ?? 3) + 1);
  const notes = getDayLeaveNotes(iso);

  const fmtShift = eff => {
    const mainIds = new Set(eff.mainMembers.map(p => p.id));
    const merged = sortStaffByRank([...eff.mainMembers, ...eff.subPersons.filter(p => !mainIds.has(p.id))]);
    if (!merged.length) return '<span class="muted small">Trống</span>';
    return `<ul class="mem-list">${merged.map(p => {
      if (!mainIds.has(p.id)) return `<li class="sub sub-red">+ ${esc(staffDisplayName(p))} <span class="m-role">– ${GROUP_SHORT[p.group]}, TC</span></li>`;
      const abs = eff.absentMap.get(p.id);
      return `<li class="${abs ? 'absent' : ''}">${esc(staffDisplayName(p))} <span class="m-role">– ${GROUP_SHORT[p.group]}</span>${p.atv ? ' <span class="m-atv">ATVSV</span>' : ''}${abs ? ` <span class="pill ac">${esc(abs)}</span>` : ''}</li>`;
    }).join('')}</ul>`;
  };
  const fmtRest = info => !info.items.length
    ? '<span class="muted small">Trống</span>'
    : `<ul class="mem-list">${info.items.map(({ person: p, leaveCode, tcShifts }) =>
      `<li class="${leaveCode ? 'absent' : ''}">${esc(staffDisplayName(p))} <span class="m-role">– ${GROUP_SHORT[p.group]}</span>${tcShifts.length ? ` <span class="pill teal">TC Ca ${tcShifts.join('+')}</span>` : ''}${leaveCode ? ` <span class="pill ac">${esc(leaveCode)}</span>` : ''}</li>`
    ).join('')}</ul>`;

  openModal(
    `📅 Chi tiết Lịch trực — ${WD_SHORT[o.wd]}, ${fmtDMY(iso)} ${d.locked ? '🔒' : ''}`,
    `<div class="duty-today-grid" style="margin-top:0">
       <div class="duty-slot day">
         <div class="duty-slot-h"><span>☀️ Ca Ngày (06h–18h)</span><span class="pill teal">${e0.presentCount}/${d.shifts[0]?.minH || state.config.minH}</span></div>
         ${fmtShift(e0)}
       </div>
       <div class="duty-slot night">
         <div class="duty-slot-h"><span>🌙 Ca Đêm (18h–06h)</span><span class="pill teal">${e1.presentCount}/${d.shifts[1]?.minH || state.config.minH}</span></div>
         ${fmtShift(e1)}
       </div>
       <div class="duty-slot raca">
         <div class="duty-slot-h"><span>🔄 Ra ca (6h)</span><span class="pill">${raca.items.length} người</span></div>
         ${fmtRest(raca)}
       </div>
       <div class="duty-slot off">
         <div class="duty-slot-h"><span>🏠 Ngày nghỉ</span><span class="pill">${off.items.length} người</span></div>
         ${fmtRest(off)}
       </div>
     </div>
     ${notes.length ? `<div class="msg warn small" style="margin-top:10px"><b>📝 Ghi chú vắng (${notes.length}):</b><br>${notes.map(n => `• <b>${esc(staffDisplayName(n.person))}</b> – ${esc(n.label)}${n.doc ? ` (${esc(n.doc)})` : ''}`).join('<br>')}</div>` : ''}`,
    `<button type="button" class="btn" onclick="closeModal()">Đóng</button>
     <button type="button" class="btn" data-iso="${esc(iso)}" onclick="const d=state.schedDays[this.dataset.iso];if(d){d.locked=!d.locked;saveState();renderScheduleTab();openDayQuickDetailModal(this.dataset.iso);}">${d.locked ? '🔓 Mở khóa ngày' : '🔒 Khóa ngày này'}</button>
     <button type="button" class="btn teal" data-iso="${esc(iso)}" onclick="closeModal();openShiftCustomModal(this.dataset.iso,0)">✏️ Tùy biến Ca Ngày</button>
     <button type="button" class="btn primary" data-iso="${esc(iso)}" onclick="closeModal();openShiftCustomModal(this.dataset.iso,1)">✏️ Tùy biến Ca Đêm</button>`
  );
}

function fmtAttCellBadge(val){
  if (val === undefined) return '<span class="muted">·</span>';
  if (val === null || val === '') return '';
  const cls = typeof val === 'number'
    ? `c${String(val).replace(/[^0-9]/g, '')}`
    : `c${String(val).toUpperCase().replace(/[^A-Za-z0-9_-]/g, '')}`;
  return `<span class="cell ${cls}">${esc(val)}</span>`;
}

function renderAttendanceTab(){
  const att = computeMonthAttendance();
  $('#bdgAtt').textContent = `T${att.m}/${att.y}`;
  $('#btnClearCellOverrides').hidden = Object.keys(state.cellOverrides).length === 0;

  // Dải KPI tổng quan chấm công tháng
  const totalSubsMonth = att.rows.reduce((s, r) => s + r.stats.subTotal, 0);
  const totalOtStaff = att.rows.filter(r => r.stats.overtimeHours > 0).length;
  const ovCount = Object.keys(state.cellOverrides).filter(k => k.includes(`:${att.y}-${att.m}:`)).length;
  const attStatsEl = $('#attStatsBar');
  if (attStatsEl){
    attStatsEl.innerHTML = [
      `<div class="stat-box"><div class="k">Quân số chấm công</div><div class="v">${att.rows.length} người</div><div class="s">Tháng ${att.m}/${att.y} (${att.dim} ngày)</div></div>`,
      `<div class="stat-box"><div class="k">Độ phủ lịch trực</div><div class="v">${att.scheduledDaysInMonth}/${att.dim} ngày</div><div class="s">${att.scheduledDaysInMonth === att.dim ? 'Đã đủ lịch cả tháng' : 'Còn ngày chưa lập lịch'}</div></div>`,
      `<div class="stat-box"><div class="k">Tổng lượt Tăng cường</div><div class="v">${totalSubsMonth} ca</div><div class="s">${totalOtStaff} người vượt định mức giờ</div></div>`,
      `<div class="stat-box"><div class="k">Định mức chuẩn (Mẫu 2)</div><div class="v">${state.config.normHours} giờ</div><div class="s">${(state.config.normHours / 8).toFixed(1).replace(/\.0$/, '')} công HC${ovCount ? ` · ${ovCount} ô sửa tay` : ''}</div></div>`
    ].join('');
  }

  // Cập nhật vùng cảnh báo & chuyển tháng sau
  const alerts = [];
  if (att.scheduledDaysInMonth === 0){
    alerts.push(`<div class="msg warn small" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap"><span>Tháng <b>${att.m}/${att.y}</b> chưa có dữ liệu lịch trực. Bạn có thể <b>up thẳng file lịch trực thủ công</b> (.xlsx / .xls / .docx / .csv) ngay tại đây để App tự chấm công, hoặc sang Bước 2 để tạo lịch tự động.</span><button type="button" class="btn sm primary" onclick="openImportScheduleModal({fromAttendance:true})">📤 Up lịch trực thủ công ngay</button></div>`);
  } else if (att.scheduledDaysInMonth < att.dim){
    alerts.push(`<div class="msg info small">Đã có lịch trực cho <b>${att.scheduledDaysInMonth}/${att.dim} ngày</b> trong tháng ${att.m}/${att.y}. Các ngày chưa lập lịch được đánh dấu "·".</div>`);
  }
  if (att.carryNextMonth.length){
    alerts.push(`<div class="msg info small"><b>Giao ca đêm ngày cuối tháng (${att.dim}/${att.m} → 01/${att.m === 12 ? 1 : att.m + 1}):</b> ${att.carryNextMonth.map(x => esc(staffDisplayName(x.person, att.dupSet))).join(', ')} (6h công &amp; 6h đêm từ 00h–06h sáng ngày mùng 1 tháng sau sẽ tự động tính sang tháng kế tiếp).</div>`);
  }
  if (att.warnings.length){
    alerts.push(`<div class="msg warn small"><b>Lưu ý đối soát (${att.warnings.length}):</b><ul style="margin:4px 0 0;padding-left:18px">${att.warnings.slice(0, 15).map(w => `<li>${esc(w)}</li>`).join('')}${att.warnings.length > 15 ? `<li>… và ${att.warnings.length - 15} mục nữa</li>` : ''}</ul></div>`);
  }
  $('#attAlerts').innerHTML = alerts.length ? `<div style="display:flex;flex-direction:column;gap:8px">${alerts.join('')}</div>` : '';

  const attTf = uiState.attTeamFilter || 'all';
  const attQ = strip(uiState.attSearch || '');
  const useTeamColor = uiState.attTeamColor !== false;
  const groupByTeam = uiState.attGroupByTeam !== false;

  // Thanh chú thích màu đại diện từng Tổ (bấm vào từng tổ để lọc nhanh)
  const teamLegendEl = $('#attTeamLegendBar');
  if (teamLegendEl){
    const cntByTeam = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    att.rows.forEach(r => {
      const t = Number(r.person.team);
      if (cntByTeam[t] != null) cntByTeam[t]++;
    });
    const teamDefs = [
      { key: 'all', cls: 'all', label: `Tất cả (${att.rows.length})`, showDot: false },
      { key: '1', cls: 't1', label: `${teamLabelText(1, true)} (${cntByTeam[1]})`, showDot: true },
      { key: '2', cls: 't2', label: `${teamLabelText(2, true)} (${cntByTeam[2]})`, showDot: true },
      { key: '3', cls: 't3', label: `${teamLabelText(3, true)} (${cntByTeam[3]})`, showDot: true },
      { key: '4', cls: 't4', label: `${teamLabelText(4, true)} (${cntByTeam[4]})`, showDot: true },
      { key: '5', cls: 't5', label: `Hành chính (${cntByTeam[5]})`, showDot: true }
    ];
    teamLegendEl.innerHTML = teamDefs
      .filter(d => d.key === 'all' || cntByTeam[Number(d.key)] > 0)
      .map(d => `<button type="button" class="att-tchip ${d.cls}${attTf === d.key ? ' active' : ''}" onclick="setAttTeamFilter('${d.key}')" title="Bấm để lọc nhanh ${esc(d.label)}">${d.showDot ? '<span class="dot" aria-hidden="true"></span>' : ''}${esc(d.label)}</button>`)
      .join('');
  }
  const chkColor = $('#chkAttTeamColor');
  const chkGroup = $('#chkAttGroupByTeam');
  if (chkColor) chkColor.checked = useTeamColor;
  if (chkGroup) chkGroup.checked = groupByTeam;

  let filteredRows = att.rows.filter(r => {
    if (attTf !== 'all' && String(r.person.team) !== attTf) return false;
    return !attQ || strip(`${r.person.code} ${r.displayName} ${r.person.title} to ${r.person.team}`).includes(attQ);
  });

  if (groupByTeam){
    const teamOrder = t => (t >= 1 && t <= 5 ? t : 99);
    filteredRows = filteredRows
      .map((r, idx) => ({ r, idx }))
      .sort((a, b) => {
        const dt = teamOrder(Number(a.r.person.team)) - teamOrder(Number(b.r.person.team));
        return dt !== 0 ? dt : a.idx - b.idx;
      })
      .map(x => x.r);
  }

  const teamKeyOf = p => {
    const t = Number(p.team);
    return (t >= 1 && t <= 5) ? t : 0;
  };
  const teamShortOf = p => {
    const t = Number(p.team);
    if (t === 5) return 'HC';
    if (t >= 1 && t <= 4) return 'T' + t;
    return '—';
  };
  const teamLongOf = p => {
    const t = Number(p.team);
    if (t === 5) return 'HC';
    if (t >= 1 && t <= 4) return 'Tổ ' + t;
    return 'Chưa phân tổ';
  };

  const monthStartDn = Date.UTC(att.y, att.m - 1, 1) / DAY_MS;
  const view = state.attView;
  $('#attNoteSection').hidden = view !== 1;
  const colorTblCls = useTeamColor ? ' att-team-colored' : '';

  if (view === 1 || view === 3){
    const sheetKind = view === 1 ? 'm1' : 'm3';
    let h = `<table class="grid${colorTblCls}"><thead><tr><th class="sticky-col">Họ và tên (Tổ)</th>`;
    for (let d = 1; d <= att.dim; d++){
      const wd = fromDayNum(monthStartDn + d - 1).wd;
      const cls = att.holSet.has(d) ? 'hol' : (wd === 0 || wd === 6 ? 'wknd' : '');
      h += `<th class="${cls}">${d}<br><span style="font-weight:400;font-size:10px">${WD_SHORT[wd]}</span></th>`;
    }
    h += view === 1
      ? `<th>Tổng giờ</th><th>Công</th><th>F</th><th>CT</th><th>Ốm</th><th>NB</th></tr></thead><tbody>`
      : `<th>Tổng đêm</th></tr></thead><tbody>`;

    let prevTeam = null;
    for (const r of filteredRows){
      const arr = view === 1 ? r.m1 : r.m3;
      const ovSet = view === 1 ? r.overriddenM1 : r.overriddenM3;
      const tk = teamKeyOf(r.person);
      const isSep = groupByTeam && prevTeam !== null && prevTeam !== tk;
      prevTeam = tk;
      const trCls = `att-row-t${tk}${isSep ? ' att-team-sep' : ''}`;
      const badgeHtml = useTeamColor
        ? `<span class="att-tbadge t${tk}">${teamShortOf(r.person)}</span>`
        : `<span class="muted small">(${teamShortOf(r.person)})</span>`;
      h += `<tr class="${trCls}"><td class="sticky-col"><b>${esc(r.displayName)}</b> ${badgeHtml}</td>`;
      for (let d = 1; d <= att.dim; d++){
        const isOv = ovSet.has(d);
        h += `<td class="clickable ${isOv ? 'overridden' : ''}" data-attcell="${r.person.id}:${d}:${sheetKind}" title="Click để chỉnh tay ngày ${d}/${att.m}">${fmtAttCellBadge(arr[d])}</td>`;
      }
      if (view === 1){
        h += `<td><b>${r.stats.totalHours}</b></td><td><b>${r.stats.workDaysEq}</b></td><td>${r.stats.cntF || ''}</td><td>${r.stats.cntCT || ''}</td><td>${r.stats.cntOM || ''}</td><td>${r.stats.cntNB || ''}</td>`;
      } else {
        h += `<td><b>${r.stats.nightHours}</b></td>`;
      }
      h += `</tr>`;
    }
    if (!filteredRows.length){
      h += `<tr><td colspan="${att.dim + (view === 1 ? 7 : 2)}" class="muted" style="text-align:center;padding:24px">Không có nhân sự phù hợp bộ lọc.</td></tr>`;
    }
    h += `</tbody></table>`;
    $('#attGridWrap').innerHTML = h;
  } else {
    // View === 2: Bảng Mẫu 2 (Tổng hợp công, định mức, làm thêm giờ, tăng cường, Lễ/Tết)
    let h = `<table class="${useTeamColor ? 'att-team-colored' : ''}"><thead><tr>
      <th>#</th><th>Mã NV</th><th>Họ và tên</th><th>Chức danh</th><th>Tổ</th>
      <th style="text-align:center">Tổng giờ trực</th>
      <th style="text-align:center">Quy ngày công</th>
      <th style="text-align:center">Định mức cá nhân</th>
      <th style="text-align:center">Giờ vượt chuẩn</th>
      <th style="text-align:center">Số ca Tăng cường</th>
      <th style="text-align:center">Giờ trực Lễ/Tết</th>
      <th style="text-align:center">Giờ đêm (Mẫu 3)</th>
      <th style="text-align:center">Phép (F)</th>
      <th style="text-align:center">Công tác (CT)</th>
      <th style="text-align:center">Ốm/TS</th>
    </tr></thead><tbody>`;
    let prevTeam = null;
    filteredRows.forEach((r, idx) => {
      const s = r.stats;
      const tk = teamKeyOf(r.person);
      const isSep = groupByTeam && prevTeam !== null && prevTeam !== tk;
      prevTeam = tk;
      const trCls = `att-row-t${tk}${isSep ? ' att-team-sep' : ''}`;
      const teamCell = useTeamColor
        ? `<span class="att-tbadge t${tk}" style="margin-left:0">${teamLongOf(r.person)}</span>`
        : teamLongOf(r.person);
      h += `<tr class="${trCls}">
        <td class="muted">${idx + 1}</td>
        <td>${esc(r.person.code || '')}</td>
        <td><b>${esc(r.displayName)}</b></td>
        <td class="small muted">${esc(r.person.title || '')}</td>
        <td>${teamCell}</td>
        <td style="text-align:center"><b>${s.totalHours}</b></td>
        <td style="text-align:center"><b>${s.workDaysEq}</b></td>
        <td style="text-align:center">${s.personalNormHours}</td>
        <td style="text-align:center">${s.overtimeHours > 0 ? `<span class="pill warn">+${s.overtimeHours}h</span>` : '0'}</td>
        <td style="text-align:center">${s.subTotal > 0 ? `<span class="pill teal">${s.subTotal} (${s.subDay}N/${s.subNight}Đ)</span>` : '–'}</td>
        <td style="text-align:center">${s.holidayHours > 0 ? `<span class="pill ac">${s.holidayHours}h</span>` : '–'}</td>
        <td style="text-align:center"><b>${s.nightHours}</b></td>
        <td style="text-align:center">${s.cntF || '–'}</td>
        <td style="text-align:center">${s.cntCT || '–'}</td>
        <td style="text-align:center">${s.cntOM || '–'}</td>
      </tr>`;
    });
    if (!filteredRows.length){
      h += `<tr><td colspan="15" class="muted" style="text-align:center;padding:24px">Không có nhân sự phù hợp bộ lọc.</td></tr>`;
    }
    h += `</tbody></table>`;
    $('#attGridWrap').innerHTML = h;
  }

  // Cập nhật nội dung Ghi chú
  const mKey = `${att.y}-${att.m}`;
  if (state.noteMonthKey !== mKey){ state.noteMonthKey = mKey; state.noteEdited = false; }
  if (!state.noteEdited) state.noteText = buildAttendanceNote(att);
  $('#txtAttNote').value = state.noteText;
}

function setAttTeamFilter(teamKey){
  const next = (uiState.attTeamFilter === teamKey && teamKey !== 'all') ? 'all' : teamKey;
  uiState.attTeamFilter = next;
  const sel = $('#selAttTeamFilter');
  if (sel) sel.value = next;
  renderAttendanceTab();
}

function renderTemplateStatus(){
  const tpl = state.template;
  const box = $('#tplStatusBox');
  const btnExp = $('#btnExportFromTemplate');
  const btnForget = $('#btnForgetTemplate');
  const btnPick = $('#btnPickTemplate');
  const btnUpdAtt = $('#btnUpdateUnitTemplateAtt');
  if (tpl.error){
    box.innerHTML = `<div class="msg bad small">${esc(tpl.error)}</div>`;
    btnExp.disabled = true; btnForget.hidden = true;
    if (btnPick) btnPick.innerHTML = `<svg class="ico ico-sm" aria-hidden="true"><use href="#i-file"/></svg>Chọn file .xlsx Mẫu gốc`;
    if (btnUpdAtt) btnUpdAtt.hidden = true;
    return;
  }
  if (!tpl.buf){
    box.innerHTML = `<div class="msg info small">Chưa lưu File Mẫu gốc nào. Hãy chọn file <code>.xlsx</code> có sẵn sheet <b>Mau 1</b> &amp; <b>Mau 3</b> của đơn vị (hoặc dùng ngay <b>Chế độ A</b> bên trái để xuất bảng chấm công mới mà không cần file mẫu).</div>`;
    btnExp.disabled = true; btnForget.hidden = true;
    if (btnPick) btnPick.innerHTML = `<svg class="ico ico-sm" aria-hidden="true"><use href="#i-file"/></svg>Chọn file .xlsx Mẫu gốc`;
    if (btnUpdAtt) btnUpdAtt.hidden = true;
    return;
  }
  const matched = state.staff.filter(p => p.active && (matchPersonToTemplateRoster(p, tpl.roster1) || matchPersonToTemplateRoster(p, tpl.roster3))).length;
  box.innerHTML = `<div class="row center">
    <span class="pill ok">📄 ${esc(tpl.name)}</span>
    <span class="pill">Mau 1: ${tpl.roster1.length} người</span>
    <span class="pill">Mau 3: ${tpl.roster3.length} người</span>
    <span class="pill teal">Khớp ${matched}/${state.staff.filter(p => p.active).length} nhân sự trên App</span>
  </div>`;
  btnExp.disabled = matched === 0;
  btnForget.hidden = false;
  if (btnPick) btnPick.innerHTML = `<svg class="ico ico-sm" aria-hidden="true"><use href="#i-refresh"/></svg>Cập nhật biểu mẫu đơn vị mới`;
  if (btnUpdAtt){
    btnUpdAtt.hidden = false;
    btnUpdAtt.title = `Đang dùng mẫu: ${tpl.name} — bấm để chọn file .xlsx biểu mẫu đơn vị mới thay thế`;
  }
}

function renderAll(){
  renderRoleRules();
  renderHrTab();
  renderScheduleTab();
  if (state.activeTab === 'att') renderAttendanceTab();
  else {
    $('#bdgAtt').textContent = `T${state.config.attMonth}/${state.config.attYear}`;
  }
  renderTemplateStatus();
  if (typeof renderDashboardTab === 'function') renderDashboardTab();
  if (typeof renderStorageTierStats === 'function') renderStorageTierStats();
}

/* ==========================================================================
   11. GẮN KẾT SỰ KIỆN GIAO DIỆN & KHỞI ĐỘNG
   ========================================================================== */
$$('nav.tabs button[role="tab"]').forEach(btn => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});
$('#btnThemeToggle').onclick = () => {
  const cur = document.documentElement.getAttribute('data-theme');
  const sysDark = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const next = cur ? (cur === 'dark' ? 'light' : 'dark') : (sysDark ? 'light' : 'dark');
  try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
  applyTheme(next);
};

// Tab 1: Nhân sự & Nghỉ phép
$('#btnPickRoster').onclick = () => $('#inpRosterFile').click();
$('#inpRosterFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { await importRosterFromFile(f); showToast('Đã nạp danh sách nhân sự từ Excel'); }
  catch (err) { $('#hrImportInfo').innerHTML = `<div class="msg bad small">Lỗi nạp file: ${esc(err.message || err)}</div>`; }
};
if ($('#btnLoadSample')) $('#btnLoadSample').onclick = () => {
  if (state.staff.length && !confirm('Thay danh sách hiện tại bằng Đội mẫu CHKN 37 người?')) return;
  loadSampleCHKN();
  showToast('Đã nạp Đội mẫu CHKN (37 nhân sự) & tạo lịch trực');
};
function syncStaffListToHrRecords(persons){
  if (typeof records === 'undefined' || !Array.isArray(records) || !records.length) return;
  if (typeof saveAllToDB !== 'function') return;
  const getCleanMnv = raw => (typeof extractCleanMnv === 'function' ? extractCleanMnv(raw) : String(raw || '').trim().toUpperCase());
  let changed = false;
  for (const p of (persons || [])) {
    if (!p) continue;
    const cleanCode = getCleanMnv(p.code);
    const teamLbl = p.team === 5 ? 'Hành chính' : (p.team >= 1 && p.team <= 4 ? `Tổ ${p.team}` : '');
    let hit = null;
    if (cleanCode) {
      // Nếu đã có Mã NV thì KHÔNG fallback sang normVN(name) khi Mã NV khác nhau
      hit = records.find(r => getCleanMnv(r.mnv) === cleanCode) || null;
    } else if (p.name) {
      const targetName = normVN(p.name);
      hit = records.find(r => normVN(r.hoTen) === targetName) || null;
    }
    if (hit) {
      if (p.name && hit.hoTen !== p.name) { hit.hoTen = p.name; changed = true; }
      if (p.title && hit.chucVu !== p.title) { hit.chucVu = p.title; changed = true; }
      if (teamLbl && hit.toTruc !== teamLbl) { hit.toTruc = teamLbl; hit.sectionGroup = teamLbl; changed = true; }
      if (p.station !== undefined && (hit.sectionSub || '') !== (p.station || '')) { hit.sectionSub = p.station || ''; changed = true; }
    }
  }
  if (changed) {
    saveAllToDB(records).catch(() => {});
  }
}

function removeStaffById(pid){
  const p = state.staff.find(x => x.id === pid);
  if (!p) return false;
  if (!confirm(`Xóa nhân sự "${p.name}" (${teamLabelText(p.team, true)}) khỏi danh sách quản lý tổ?`)) return false;
  state.staff = state.staff.filter(x => x.id !== pid);
  state.leaves = state.leaves.filter(l => l.pid !== pid);
  // Dọn pid mồ côi khỏi lịch trực
  Object.values(state.schedDays || {}).forEach(d => {
    if (!d) return;
    if (Array.isArray(d.racaPids)) d.racaPids = d.racaPids.filter(id => id !== pid);
    (d.shifts || []).forEach(sh => {
      if (!sh) return;
      if (Array.isArray(sh.manualAbsentIds)) sh.manualAbsentIds = sh.manualAbsentIds.filter(id => id !== pid);
      if (Array.isArray(sh.subs)) {
        sh.subs = sh.subs
          .filter(s => s && s.aPid !== pid && (s.rPid !== pid || s.aPid != null))
          .map(s => (s.rPid === pid ? { ...s, rPid: null } : s));
      }
    });
  });
  saveState(); renderAll();
  showToast(`Đã xóa "${p.name}" khỏi ${teamLabelText(p.team, true)}`, 'warn');
  return true;
}

function syncEsTtRoleVisibility(){
  const wrap = $('#esTtRoleWrap');
  if (wrap) wrap.hidden = ($('#esGroup')?.value !== 'TT');
}
let esGroupManual = false;
function openStaffEditModal(pid = null, defaultTeam = null){
  const modal = $('#staffEditModal');
  if (!modal) return;
  const p = pid != null ? state.staff.find(x => x.id === Number(pid)) : null;
  esGroupManual = !!p;
  if (p) {
    $('#seModalTitle').textContent = `Chỉnh sửa nhân sự — ${teamLabelText(p.team, true)}`;
    $('#esStaffId').value = String(p.id);
    $('#esName').value = p.name || '';
    $('#esCode').value = p.code || '';
    $('#esTitle').value = p.title || '';
    $('#esGroup').value = p.group || 'NV';
    if ($('#esTtRole')) $('#esTtRole').value = p.ttRole || '';
    $('#esTeam').value = String(Number(p.team) || 0);
    $('#esStation').value = p.station || '';
    $('#esAtv').checked = !!p.atv;
    $('#esActive').checked = p.active !== false;
    $('#btnEsDelete').hidden = false;
  } else {
    let t = defaultTeam;
    if (t == null) {
      const f = uiState.hrTeamFilter;
      t = (f === '1' || f === '2' || f === '3' || f === '4' || f === '5' || f === '0') ? Number(f) : 1;
    }
    $('#seModalTitle').textContent = `Thêm nhân sự vào ${teamLabelText(t)}`;
    $('#esStaffId').value = '';
    $('#esName').value = '';
    $('#esCode').value = '';
    $('#esTitle').value = 'NV Khẩn nguy cứu hỏa';
    $('#esGroup').value = 'NV';
    if ($('#esTtRole')) $('#esTtRole').value = '';
    $('#esTeam').value = String(Number(t) || 0);
    $('#esStation').value = '';
    $('#esAtv').checked = false;
    $('#esActive').checked = true;
    $('#btnEsDelete').hidden = true;
  }
  syncEsTtRoleVisibility();
  $('#esSyncRecord').checked = true;
  modal.classList.add('open');
  setTimeout(() => $('#esName')?.focus(), 40);
}
function closeStaffEditModal(){
  $('#staffEditModal')?.classList.remove('open');
}
$('#esTitle')?.addEventListener('input', e => {
  if (!esGroupManual) {
    $('#esGroup').value = classifyRole(e.target.value);
    syncEsTtRoleVisibility();
  }
});
$('#esGroup')?.addEventListener('change', () => { esGroupManual = true; syncEsTtRoleVisibility(); });

function saveStaffEditModal(e){
  if (e) e.preventDefault();
  const name = ($('#esName').value || '').trim();
  if (!name) return alert('Vui lòng nhập Họ và tên nhân sự.');
  const idRaw = $('#esStaffId').value;
  const code = ($('#esCode').value || '').trim();
  const title = ($('#esTitle').value || '').trim();
  const group = $('#esGroup').value || classifyRole(title);
  const ttRole = group === 'TT' ? ($('#esTtRole')?.value || '') : '';
  const team = Number($('#esTeam').value) || 0;
  const station = $('#esStation').value || '';
  const atv = $('#esAtv').checked;
  const active = $('#esActive').checked;
  const shouldSync = $('#esSyncRecord').checked;

  let target = null;
  if (idRaw) {
    target = state.staff.find(x => x.id === Number(idRaw));
    if (target) {
      target.name = name;
      target.code = code;
      target.title = title;
      target.group = group;
      target.ttRole = ttRole;
      target.team = team;
      target.station = station;
      target.atv = atv;
      target.active = active;
    }
  } else {
    target = { id: uid(), code, name, title, group, ttRole, team, station, atv, active, phase: -1, hist: [] };
    state.staff.push(target);
  }

  saveState();
  if (shouldSync && target) syncStaffListToHrRecords([target]);
  closeStaffEditModal();
  renderAll();
  showToast(idRaw ? `Đã cập nhật "${name}" (${teamLabelText(team, true)})` : `Đã thêm "${name}" vào ${teamLabelText(team)}`);
}
function deleteStaffFromModal(){
  const pid = Number($('#esStaffId').value);
  if (!pid) return;
  if (removeStaffById(pid)) closeStaffEditModal();
}

function buildSwapOptionsHtml(){
  const groups = [1, 2, 3, 4, 5, 0];
  return groups.map(t => {
    const members = sortStaffByRank(state.staff.filter(p => p.active && (Number(p.team) || 0) === t));
    if (!members.length) return '';
    return `<optgroup label="${esc(teamLabelText(t))} (${members.length} người)">` +
      members.map(p => `<option value="${p.id}">${esc(p.name)} — ${GROUP_SHORT[p.group] || 'NV'}${p.atv ? ' · ATVSV' : ''}${p.code ? ' · ' + esc(p.code) : ''}</option>`).join('') +
      `</optgroup>`;
  }).join('');
}
function openStaffSwapModal(){
  const active = state.staff.filter(p => p.active);
  if (active.length < 2) return alert('Cần có ít nhất 2 nhân sự đang hoạt động để đổi chéo tổ.');
  const opts = buildSwapOptionsHtml();
  const selA = $('#swapStaffA'), selB = $('#swapStaffB');
  selA.innerHTML = opts;
  selB.innerHTML = opts;
  const first = active[0];
  const diff = active.find(p => p.team !== first.team) || active[1];
  selA.value = String(first.id);
  selB.value = String(diff.id);
  updateSwapPreview();
  $('#staffSwapModal')?.classList.add('open');
}
function closeStaffSwapModal(){
  $('#staffSwapModal')?.classList.remove('open');
}
function updateSwapPreview(){
  const a = state.staff.find(p => p.id === Number($('#swapStaffA').value));
  const b = state.staff.find(p => p.id === Number($('#swapStaffB').value));
  const box = $('#swapPreviewBox');
  const btn = $('#btnConfirmSwap');
  if (!a || !b) {
    box.textContent = 'Vui lòng chọn đủ 2 nhân sự.';
    btn.disabled = true;
    return;
  }
  if (a.id === b.id) {
    box.textContent = '⚠️ Vui lòng chọn 2 nhân sự khác nhau.';
    btn.disabled = true;
    return;
  }
  if ((Number(a.team) || 0) === (Number(b.team) || 0)) {
    box.innerHTML = `⚠️ <b>${esc(a.name)}</b> và <b>${esc(b.name)}</b> đang cùng ở <b>${esc(teamLabelText(a.team))}</b>.`;
    btn.disabled = true;
    return;
  }
  btn.disabled = false;
  box.innerHTML = `• <b>${esc(a.name)}</b> (${GROUP_SHORT[a.group] || 'NV'}): <b>${esc(teamLabelText(a.team, true))}</b> → <b>${esc(teamLabelText(b.team, true))}</b><br>• <b>${esc(b.name)}</b> (${GROUP_SHORT[b.group] || 'NV'}): <b>${esc(teamLabelText(b.team, true))}</b> → <b>${esc(teamLabelText(a.team, true))}</b>`;
}
function confirmStaffSwap(){
  const a = state.staff.find(p => p.id === Number($('#swapStaffA').value));
  const b = state.staff.find(p => p.id === Number($('#swapStaffB').value));
  if (!a || !b || a.id === b.id || (Number(a.team) || 0) === (Number(b.team) || 0)) return;
  const tmpTeam = a.team;
  a.team = b.team;
  b.team = tmpTeam;
  saveState();
  syncStaffListToHrRecords([a, b]);
  closeStaffSwapModal();
  renderAll();
  showToast(`Đã đổi chéo: ${a.name} → ${teamLabelText(a.team, true)} ⇄ ${b.name} → ${teamLabelText(b.team, true)}`);
}

/* ===== MODAL QUẢN TRỊ TỔ: THỨ TỰ THEO TỔ TRƯỞNG, HOÁN ĐỔI TỔ & ĐIỀU CHUYỂN LÂU DÀI ===== */
let taOrderDraft = [1, 2, 3, 4];
let taCustomNamesDraft = {};

function openTeamAdminModal(tab = 'order', focusTeam = 1){
  const modal = $('#teamAdminModal');
  if (!modal) return;
  taOrderDraft = [1, 2, 3, 4];
  taCustomNamesDraft = {};
  const existingNames = (state.config && state.config.teamNames) || {};
  [1, 2, 3, 4].forEach(t => { taCustomNamesDraft[t] = String(existingNames[t] || ''); });

  const selTransfer = $('#taTransferTeamSel');
  if (selTransfer){
    selTransfer.innerHTML = [1, 2, 3, 4, 5].map(t =>
      `<option value="${t}">${esc(teamLabelText(t))}</option>`
    ).join('');
    selTransfer.value = String(focusTeam >= 1 && focusTeam <= 5 ? focusTeam : 1);
  }
  if ($('#taTransferSearch')) $('#taTransferSearch').value = '';

  switchTeamAdminTab(tab);
  modal.classList.add('open');
}

function closeTeamAdminModal(){
  $('#teamAdminModal')?.classList.remove('open');
}

function switchTeamAdminTab(tab){
  const isOrder = tab !== 'transfer';
  $('#btnTaTabOrder')?.setAttribute('aria-pressed', String(isOrder));
  $('#btnTaTabTransfer')?.setAttribute('aria-pressed', String(!isOrder));
  if ($('#taPaneOrder')) $('#taPaneOrder').hidden = !isOrder;
  if ($('#taPaneTransfer')) $('#taPaneTransfer').hidden = isOrder;
  if (isOrder) renderTeamAdminOrderTab();
  else renderTeamAdminTransferTab();
}

function renderTeamAdminOrderTab(){
  const selA = $('#taQuickSwapA');
  const selB = $('#taQuickSwapB');
  if (selA && selB){
    const prevA = selA.value || '4';
    const prevB = selB.value || '2';
    const opts = [1, 2, 3, 4].map(t => {
      const cnt = state.staff.filter(p => p.active && Number(p.team) === t).length;
      return `<option value="${t}">${esc(teamLabelText(t))} (${cnt} người)</option>`;
    }).join('');
    selA.innerHTML = opts;
    selB.innerHTML = opts;
    selA.value = ['1','2','3','4'].includes(prevA) ? prevA : '4';
    selB.value = ['1','2','3','4'].includes(prevB) && prevB !== selA.value ? prevB : (selA.value === '2' ? '4' : '2');
  }

  const listEl = $('#taOrderList');
  if (!listEl) return;
  listEl.innerHTML = taOrderDraft.map((oldT, idx) => {
    const newSlot = idx + 1;
    const members = state.staff.filter(p => p.active && Number(p.team) === oldT);
    const ld = getTeamLeader(oldT);
    const ldName = ld ? ld.name : 'Chưa có Tổ trưởng';
    const previewMembers = sortStaffByRank(members).slice(0, 4).map(p => p.name).join(', ');
    const movedBadge = oldT !== newSlot
      ? `<span class="pill warn">Đang ở Tổ ${oldT} → thành Tổ ${newSlot}</span>`
      : `<span class="pill">Giữ vị trí Tổ ${newSlot}</span>`;
    const customVal = taCustomNamesDraft[oldT] || '';
    return `<div class="tm-row" style="padding:8px 10px;border:1px solid var(--ln);border-radius:10px;background:var(--sf);gap:10px;flex-wrap:wrap">
      <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:240px">
        <span class="pill teal" style="font-weight:800;min-width:56px;justify-content:center">Tổ ${newSlot}</span>
        <div style="min-width:0">
          <div style="font-weight:700;font-size:13.5px">TT: ${esc(ldName)} <span class="muted small">(${members.length} người)</span> ${movedBadge}</div>
          <div class="muted small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:340px">${previewMembers ? esc(previewMembers) + (members.length > 4 ? '…' : '') : 'Chưa có nhân sự'}</div>
        </div>
      </div>
      <div class="row center" style="gap:6px;margin:0;flex-wrap:wrap">
        <input type="text" value="${esc(customVal)}" placeholder="Tên riêng (để trống = theo TT)" style="width:185px;font-size:12.5px;padding:5px 8px" oninput="taCustomNamesDraft[${oldT}]=this.value" title="Tùy chọn đặt tên hiển thị riêng cho Tổ này; để trống sẽ tự lấy theo tên Tổ trưởng">
        <button type="button" class="btn sm ghost" onclick="moveTeamOrderRow(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} title="Đưa lên vị trí Tổ ${newSlot - 1}">↑</button>
        <button type="button" class="btn sm ghost" onclick="moveTeamOrderRow(${idx}, 1)" ${idx === 3 ? 'disabled' : ''} title="Đưa xuống vị trí Tổ ${newSlot + 1}">↓</button>
      </div>
    </div>`;
  }).join('');
}

function moveTeamOrderRow(idx, delta){
  const target = idx + delta;
  if (target < 0 || target > 3) return;
  const tmp = taOrderDraft[idx];
  taOrderDraft[idx] = taOrderDraft[target];
  taOrderDraft[target] = tmp;
  renderTeamAdminOrderTab();
}

function applyTeamMapping(oldToNew, newTeamNames, keepPhases, syncHr){
  const affected = [];
  state.staff.forEach(p => {
    const oldT = Number(p.team) || 0;
    if (oldT >= 1 && oldT <= 4 && oldToNew[oldT]){
      if (p.team !== oldToNew[oldT]) affected.push(p);
      p.team = oldToNew[oldT];
    }
  });

  if (!state.config.teamNames || typeof state.config.teamNames !== 'object') state.config.teamNames = {};
  [1, 2, 3, 4].forEach(n => {
    const nm = String((newTeamNames && newTeamNames[n]) || '').trim();
    if (nm) state.config.teamNames[n] = nm;
    else delete state.config.teamNames[n];
  });

  if (keepPhases){
    const oldPhases = Array.isArray(state.config.phases) ? state.config.phases.slice() : [0, 1, 2, 3];
    const nextPhases = oldPhases.slice();
    [1, 2, 3, 4].forEach(oldT => {
      const newT = oldToNew[oldT];
      if (newT >= 1 && newT <= 4) nextPhases[newT - 1] = oldPhases[oldT - 1];
    });
    state.config.phases = nextPhases;

    // Cập nhật chỉ số tổ trong các ngày lịch đã lập để giữ nguyên nhóm người trên lịch trực
    Object.values(state.schedDays || {}).forEach(d => {
      if (Array.isArray(d.teams)){
        d.teams = d.teams.map(tIdx => {
          const mapped = oldToNew[(Number(tIdx) || 0) + 1];
          return mapped ? mapped - 1 : tIdx;
        });
      }
      if (Array.isArray(d.shifts)){
        d.shifts.forEach(sh => {
          const mt = oldToNew[(Number(sh.team) || 0) + 1];
          const mp = oldToNew[(Number(sh.poolTeam) || 0) + 1];
          if (mt) sh.team = mt - 1;
          if (mp) sh.poolTeam = mp - 1;
        });
      }
    });
  }

  saveState();
  if (syncHr && affected.length) syncStaffListToHrRecords(affected);
  renderAll();
}

function swapWholeTeamsQuick(){
  const tA = Number($('#taQuickSwapA')?.value || 0);
  const tB = Number($('#taQuickSwapB')?.value || 0);
  if (!tA || !tB || tA === tB) return alert('Vui lòng chọn 2 Tổ khác nhau để hoán đổi.');
  const lblA = teamLabelText(tA, true);
  const lblB = teamLabelText(tB, true);
  const oldToNew = { 1: 1, 2: 2, 3: 3, 4: 4 };
  oldToNew[tA] = tB;
  oldToNew[tB] = tA;

  const curNames = (state.config && state.config.teamNames) || {};
  const newNames = { 1: curNames[1] || '', 2: curNames[2] || '', 3: curNames[3] || '', 4: curNames[4] || '' };
  newNames[tA] = curNames[tB] || '';
  newNames[tB] = curNames[tA] || '';

  const keepPhases = $('#chkTaKeepPhases')?.checked !== false;
  const syncHr = $('#chkTaSyncHr')?.checked !== false;
  applyTeamMapping(oldToNew, newNames, keepPhases, syncHr);

  taOrderDraft = [1, 2, 3, 4];
  [1, 2, 3, 4].forEach(t => { taCustomNamesDraft[t] = String((state.config.teamNames && state.config.teamNames[t]) || ''); });
  renderTeamAdminOrderTab();
  showToast(`✅ Đã hoán đổi toàn bộ ${lblA} ⇄ ${lblB}!`);
}

function applyTeamReorderAndNames(){
  const oldToNew = {};
  const newNames = {};
  taOrderDraft.forEach((oldT, idx) => {
    const newSlot = idx + 1;
    oldToNew[oldT] = newSlot;
    newNames[newSlot] = String(taCustomNamesDraft[oldT] || '').trim();
  });
  const keepPhases = $('#chkTaKeepPhases')?.checked !== false;
  const syncHr = $('#chkTaSyncHr')?.checked !== false;
  applyTeamMapping(oldToNew, newNames, keepPhases, syncHr);
  closeTeamAdminModal();
  showToast('✅ Đã cập nhật thứ tự 4 Tổ theo tên Tổ trưởng & đồng bộ lịch trực!');
}

function renderTeamAdminTransferTab(){
  const sel = $('#taTransferTeamSel');
  if (!sel) return;
  const targetTeam = Number(sel.value || 1);
  // Cập nhật lại nhãn trong select đề phòng vừa đổi tên Tổ
  [1, 2, 3, 4, 5].forEach((t, idx) => {
    if (sel.options[idx]) sel.options[idx].textContent = teamLabelText(t);
  });

  const q = strip($('#taTransferSearch')?.value || '');
  const matchQ = p => !q || strip(`${p.name} ${p.code || ''} ${p.title || ''} to ${p.team}`).includes(q);

  const inTeam = sortStaffByRank(state.staff.filter(p => (Number(p.team) || 0) === targetTeam && matchQ(p)));
  const otherTeam = sortStaffByRank(state.staff.filter(p => (Number(p.team) || 0) !== targetTeam && matchQ(p)))
    .sort((a, b) => (Number(a.team) || 9) - (Number(b.team) || 9));

  if ($('#taInTeamTitle')) $('#taInTeamTitle').textContent = `Đang thuộc ${teamLabelText(targetTeam, true)}`;
  if ($('#taInTeamCount')) $('#taInTeamCount').textContent = `${inTeam.length} người`;
  if ($('#taOtherTeamCount')) $('#taOtherTeamCount').textContent = `${otherTeam.length} người`;

  const outSel = $('#taOutTargetTeam');
  if (outSel){
    const prevOut = outSel.value;
    outSel.innerHTML = [1, 2, 3, 4, 5, 0].filter(t => t !== targetTeam).map(t =>
      `<option value="${t}">→ Sang ${esc(teamLabelText(t, true))}</option>`
    ).join('');
    if (prevOut && Number(prevOut) !== targetTeam) outSel.value = prevOut;
  }

  const inBox = $('#taInTeamList');
  if (inBox){
    inBox.innerHTML = inTeam.length
      ? inTeam.map(p => `<label class="chk small" style="padding:5px 7px;border:1px solid var(--ln);border-radius:8px;background:var(--sf);justify-content:space-between;width:100%">
          <span style="display:inline-flex;align-items:center;gap:6px;min-width:0">
            <input type="checkbox" class="ta-out-chk" value="${p.id}">
            <b>${esc(p.name)}</b>
            <span class="grp-badge g-${esc(GROUP_SHORT[p.group] || 'NV')}">${esc(GROUP_SHORT[p.group] || 'NV')}</span>
            ${p.atv ? '<span class="tm-atv">ATVSV</span>' : ''}
            ${!p.active ? '<span class="pill">Ngưng</span>' : ''}
          </span>
        </label>`).join('')
      : '<span class="small muted">Không có nhân sự khớp bộ lọc trong Tổ này.</span>';
  }

  const otherBox = $('#taOtherTeamList');
  if (otherBox){
    otherBox.innerHTML = otherTeam.length
      ? otherTeam.map(p => `<label class="chk small" style="padding:5px 7px;border:1px solid var(--ln);border-radius:8px;background:var(--sf);justify-content:space-between;width:100%">
          <span style="display:inline-flex;align-items:center;gap:6px;min-width:0">
            <input type="checkbox" class="ta-in-chk" value="${p.id}">
            <b>${esc(p.name)}</b>
            <span class="grp-badge g-${esc(GROUP_SHORT[p.group] || 'NV')}">${esc(GROUP_SHORT[p.group] || 'NV')}</span>
            <span class="pill">${esc(teamLabelText(p.team, true))}</span>
          </span>
        </label>`).join('')
      : '<span class="small muted">Không còn nhân sự ở Tổ khác khớp bộ lọc.</span>';
  }
}

function bulkTransferInToTeam(){
  const targetTeam = Number($('#taTransferTeamSel')?.value || 0);
  const ids = [...$$('#taOtherTeamList .ta-in-chk:checked')].map(el => Number(el.value));
  if (!ids.length) return alert('Vui lòng tích chọn ít nhất 1 nhân sự ở cột phải để điều chuyển vào Tổ này.');
  const moved = [];
  state.staff.forEach(p => {
    if (ids.includes(p.id)){
      p.team = targetTeam;
      moved.push(p);
    }
  });
  saveState();
  syncStaffListToHrRecords(moved);
  renderAll();
  renderTeamAdminTransferTab();
  showToast(`✅ Đã điều chuyển ${moved.length} nhân sự về ${teamLabelText(targetTeam, true)}!`);
}

function bulkTransferOutFromTeam(){
  const destTeam = Number($('#taOutTargetTeam')?.value ?? 0);
  const ids = [...$$('#taInTeamList .ta-out-chk:checked')].map(el => Number(el.value));
  if (!ids.length) return alert('Vui lòng tích chọn ít nhất 1 nhân sự ở cột trái để chuyển đi.');
  const moved = [];
  state.staff.forEach(p => {
    if (ids.includes(p.id)){
      p.team = destTeam;
      moved.push(p);
    }
  });
  saveState();
  syncStaffListToHrRecords(moved);
  renderAll();
  renderTeamAdminTransferTab();
  showToast(`✅ Đã chuyển ${moved.length} nhân sự sang ${teamLabelText(destTeam, true)}!`);
}

$('#btnAddStaff').onclick = () => openStaffEditModal(null, null);
$('#btnSwapStaff')?.addEventListener('click', () => openStaffSwapModal());
function chknDebounce(fn, ms = 120){
  let timer = null;
  return function(...args){
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), ms);
  };
}
if ($('#btnClearStaff')) $('#btnClearStaff').onclick = () => {
  if (!state.staff.length || !confirm('Xóa toàn bộ danh bạ nhân sự, nghỉ phép và lịch trực hiện tại?')) return;
  state.staff = []; state.leaves = []; state.schedDays = {}; state.cellOverrides = {};
  state.rawImportCache = null; state.noteText = ''; state.noteEdited = false;
  $('#hrImportInfo').innerHTML = '';
  saveState(); renderAll();
  showToast('Đã xóa toàn bộ dữ liệu hiện tại', 'warn');
};
$('#inpKw').onchange = e => {
  if (state.rawImportCache && state.staff.length > 0 && !confirm('Áp dụng lại bộ lọc từ khóa sẽ ghi đè danh sách nhân sự hiện tại từ file Excel đã nạp. Tiếp tục?')){
    e.target.value = state.config.kw;
    return;
  }
  state.config.kw = e.target.value;
  if (state.rawImportCache) applyRosterImport(state.rawImportCache);
  saveState();
};
$('#chkOnlyKw').onchange = e => {
  if (state.rawImportCache && state.staff.length > 0 && !confirm('Áp dụng lại bộ lọc từ khóa sẽ ghi đè danh sách nhân sự hiện tại từ file Excel đã nạp. Tiếp tục?')){
    e.target.checked = !!state.config.onlyKw;
    return;
  }
  state.config.onlyKw = e.target.checked;
  if (state.rawImportCache) applyRosterImport(state.rawImportCache);
  saveState();
};
$('#inpFilterStaff').oninput = chknDebounce(() => renderHrTab(), 120);
$('#hrTeamPills').addEventListener('click', e => {
  const btn = e.target.closest('[data-hrteam]');
  if (!btn) return;
  uiState.hrTeamFilter = btn.dataset.hrteam;
  renderHrTab();
});
$('#hrViewToggle')?.addEventListener('click', e => {
  const btn = e.target.closest('[data-hrview]');
  if (!btn) return;
  uiState.hrViewMode = btn.dataset.hrview;
  renderHrTab();
});
$('#hrStats').addEventListener('click', e => {
  const box = e.target.closest('[data-hrteam]');
  if (!box) return;
  uiState.hrTeamFilter = box.dataset.hrteam;
  renderHrTab();
});
$('#hrTeamBoard')?.addEventListener('click', e => {
  const ttBtn = e.target.closest('[data-quickttrole]');
  if (ttBtn) {
    const [pidStr, roleVal] = String(ttBtn.dataset.quickttrole || '').split(':');
    const p = state.staff.find(x => x.id === Number(pidStr));
    if (!p) return;
    const nextRole = (p.ttRole === roleVal) ? '' : roleVal;
    p.ttRole = nextRole;
    saveState();
    renderAll();
    showToast(`Đã gắn chuyên môn Tổ trưởng ${p.name}: ${nextRole ? 'TT·' + nextRole : 'Chưa gán'}`);
    return;
  }
  const qsBtn = e.target.closest('[data-quickstation]');
  if (qsBtn) {
    const [pidStr, stVal] = String(qsBtn.dataset.quickstation || '').split(':');
    const p = state.staff.find(x => x.id === Number(pidStr));
    if (!p) return;
    const nextSt = (p.station === stVal) ? '' : stVal;
    p.station = nextSt;
    saveState();
    syncStaffListToHrRecords([p]);
    renderAll();
    showToast(`Đã chuyển ${p.name} → ${nextSt || 'Chung (chưa gán trạm)'}`);
    return;
  }
  const addBtn = e.target.closest('[data-addtoteam]');
  if (addBtn) { openStaffEditModal(null, Number(addBtn.dataset.addtoteam)); return; }
  const editEl = e.target.closest('[data-editstaff]');
  if (editEl) { openStaffEditModal(Number(editEl.dataset.editstaff)); return; }
  const delEl = e.target.closest('[data-delstaff]');
  if (delEl) { removeStaffById(Number(delEl.dataset.delstaff)); return; }
});
$('#hrTeamBoard')?.addEventListener('change', e => {
  const sel = e.target.closest('[data-quickteam]');
  if (!sel) return;
  const pid = Number(sel.dataset.quickteam);
  const newTeam = Number(sel.value) || 0;
  const p = state.staff.find(x => x.id === pid);
  if (!p || p.team === newTeam) return;
  const oldLbl = teamLabelText(p.team, true);
  p.team = newTeam;
  saveState();
  syncStaffListToHrRecords([p]);
  renderAll();
  showToast(`Đã chuyển ${p.name}: ${oldLbl} → ${teamLabelText(newTeam, true)}`);
});
/* Kéo thả nhân sự vào Trạm 1 / Trạm 2 / Chung (hỗ trợ kéo trong cùng Tổ hoặc sang Tổ khác) */
let draggedStaffPid = null;
$('#hrTeamBoard')?.addEventListener('dragstart', e => {
  const row = e.target.closest('.tm-row[data-pid]');
  if (!row) return;
  // Không kích hoạt kéo nếu đang bấm vào select/button
  if (e.target.closest('select,button,input')) { e.preventDefault(); return; }
  draggedStaffPid = Number(row.dataset.pid);
  row.classList.add('dragging');
  if (e.dataTransfer){
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', String(draggedStaffPid)); } catch {}
  }
});
$('#hrTeamBoard')?.addEventListener('dragend', () => {
  draggedStaffPid = null;
  $$('#hrTeamBoard .tm-row.dragging').forEach(el => el.classList.remove('dragging'));
  $$('#hrTeamBoard .team-st-zone.drop-over').forEach(el => el.classList.remove('drop-over'));
});
$('#hrTeamBoard')?.addEventListener('dragover', e => {
  const zone = e.target.closest('.team-st-zone');
  if (!zone) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  if (!zone.classList.contains('drop-over')){
    $$('#hrTeamBoard .team-st-zone.drop-over').forEach(el => el.classList.remove('drop-over'));
    zone.classList.add('drop-over');
  }
});
$('#hrTeamBoard')?.addEventListener('dragleave', e => {
  const zone = e.target.closest('.team-st-zone');
  if (!zone) return;
  if (!zone.contains(e.relatedTarget)) zone.classList.remove('drop-over');
});
$('#hrTeamBoard')?.addEventListener('drop', e => {
  const zone = e.target.closest('.team-st-zone');
  if (!zone) return;
  e.preventDefault();
  zone.classList.remove('drop-over');
  const rawPid = draggedStaffPid || Number(e.dataTransfer?.getData('text/plain') || 0);
  draggedStaffPid = null;
  if (!rawPid) return;
  const p = state.staff.find(x => x.id === rawPid);
  if (!p) return;
  const destTeam = Number(zone.dataset.dropteam);
  const destStation = zone.dataset.dropstation || '';
  const teamChanged = destTeam >= 1 && destTeam <= 4 && p.team !== destTeam;
  const stationChanged = (p.station || '') !== destStation;
  if (!teamChanged && !stationChanged) return;
  if (teamChanged) p.team = destTeam;
  p.station = destStation;
  saveState();
  syncStaffListToHrRecords([p]);
  renderAll();
  showToast(`✅ Đã kéo ${p.name} → ${teamLabelText(p.team, true)} · ${destStation || 'Chung'}`);
});
$('#inpLeaveCodes').onchange = e => { state.config.leaveCodes = e.target.value; saveState(); };
$('#boxRoleRules').addEventListener('input', e => {
  const k = e.target.dataset.rrule;
  if (k){ state.config.rules[k] = e.target.value; saveState(); }
});
$('#btnReclassify').onclick = () => {
  state.staff.forEach(p => { p.group = classifyRole(p.title); });
  saveState(); renderAll();
  showToast('Đã phân loại lại nhóm chức danh');
};
$('#btnAutoDivideTeams').onclick = () => {
  autoDivideTeams(); saveState(); renderAll();
  showToast('Đã chia đều lại 4 Tổ tự động');
};
$('#btnGoToSched').onclick = () => switchTab('sched');

$('#tblStaff').addEventListener('change', e => {
  const t = e.target, tr = t.closest('tr[data-pid]');
  if (!tr || !t.dataset.sf) return;
  const p = state.staff.find(x => x.id === +tr.dataset.pid);
  if (!p) return;
  const f = t.dataset.sf;
  if (f === 'atv' || f === 'active') p[f] = t.checked;
  else if (f === 'team') p.team = +t.value;
  else {
    p[f] = t.value.trim();
    if (f === 'title') p.group = classifyRole(p.title);
  }
  saveState();
  if (f === 'name' || f === 'title' || f === 'team' || f === 'station') syncStaffListToHrRecords([p]);
  renderAll();
});
$('#tblStaff').addEventListener('click', e => {
  const del = e.target.closest('[data-delstaff]');
  if (!del) return;
  removeStaffById(+del.dataset.delstaff);
});

$('#btnAddLeave').onclick = () => {
  const pid = +$('#selLvStaff').value;
  const code = $('#selLvCode').value;
  const from = $('#inpLvFrom').value;
  const to = $('#inpLvTo').value || from;
  const doc = $('#inpLvDoc').value.trim();
  if (!pid || !from) return alert('Vui lòng chọn nhân sự và Từ ngày.');
  if (to < from) return alert('Đến ngày phải lớn hơn hoặc bằng Từ ngày.');
  state.leaves.push({ id: uid(), pid, code, from, to, doc });
  $('#inpLvDoc').value = '';
  saveState(); renderAll();
  showToast(`Đã ghi nhận đợt vắng [${code}]`);
};
$('#boxLeaves').addEventListener('click', e => {
  const btn = e.target.closest('[data-dellv]');
  if (!btn) return;
  state.leaves = state.leaves.filter(l => l.id !== +btn.dataset.dellv);
  saveState(); renderAll();
});

// Tab 2: Lịch trực
$('#inpSchedStart').onchange = e => {
  state.config.schedStart = e.target.value;
  const dn = toDayNum(e.target.value);
  if (dn != null){
    const o = fromDayNum(dn);
    state.config.attMonth = o.m; state.config.attYear = o.y;
    if (!state.config.normHoursTouched) state.config.normHours = calcStandardMonthHours(o.y, o.m);
  }
  saveState(); syncControlsFromState(); renderScheduleTab();
};
$('#inpSchedDays').onchange = e => {
  const v = Math.max(1, Math.min(366, +e.target.value || 30));
  state.config.schedDays = v;
  e.target.value = String(v);
  saveState(); renderScheduleTab();
};
$('#inpMinH').onchange = e => {
  const v = Math.max(1, Math.min(40, +e.target.value || 9));
  state.config.minH = v;
  e.target.value = String(v);
  saveState(); renderHrTab(); renderScheduleTab();
};
$('#boxPhases').addEventListener('change', e => {
  if (e.target.classList.contains('ph-sel')){ state.config.phases[+e.target.dataset.t] = +e.target.value; saveState(); }
});
['ForceCB','ForceATV','FlexATV','No24h','UseHist','ShowRoster','ShowStation'].forEach(k => {
  const prop = k.charAt(0).toLowerCase() + k.slice(1);
  $('#chk' + k).onchange = e => { state.config[prop] = e.target.checked; saveState(); renderScheduleTab(); };
});
const debouncedRenderSched = chknDebounce(() => renderScheduleTab(), 120);
$('#inpFindInSched').oninput = e => { uiState.schedFind = e.target.value; debouncedRenderSched(); };
$('#btnGenerateSched').onclick = () => {
  generateSchedule(false);
  showToast('Đã cập nhật lịch trực & đồng bộ bảng chấm công');
};
$('#btnOpenImportDocx').onclick = () => openImportScheduleModal({ fromAttendance: false });
$('#btnUploadManualSchedAtt')?.addEventListener('click', () => openImportScheduleModal({ fromAttendance: true }));
$('#btnLockUntil').onclick = () => {
  const dt = $('#inpLockUntil').value;
  if (!dt) return alert('Chọn ngày mốc cần khóa lịch.');
  Object.values(state.schedDays).forEach(d => { if (d.iso <= dt) d.locked = true; });
  saveState(); renderScheduleTab();
  showToast(`Đã khóa lịch đến hết ngày ${fmtDMY(dt)}`);
};
$('#btnUnlockAll').onclick = () => {
  Object.values(state.schedDays).forEach(d => { d.locked = false; });
  saveState(); renderScheduleTab();
  showToast('Đã mở khóa toàn bộ ngày lịch trực', 'warn');
};
$('#tblSched').addEventListener('click', e => {
  const ed = e.target.closest('[data-editshift]');
  if (ed){ const [iso, sIdx] = ed.dataset.editshift.split(':'); openShiftCustomModal(iso, +sIdx); return; }
  const lk = e.target.closest('[data-togglelock]');
  if (lk){
    const d = state.schedDays[lk.dataset.togglelock];
    if (d){ d.locked = !d.locked; saveState(); renderScheduleTab(); }
  }
});
/* In Lịch trực A4 ngang: bật chế độ in gọn, đo bề rộng thật rồi tự thu nhỏ (zoom) cho vừa khổ giấy */
const SCHED_PRINT_WIDTH_PX = 1070; // A4 ngang (297mm) trừ lề 2×6mm ≈ 1077px @96dpi
function enterSchedPrintMode(){
  const pane = document.getElementById('tab-sched');
  if (!pane || pane.hidden) return false;
  const tbl = document.getElementById('tblSched');
  const wrap = document.getElementById('schedTableWrap') || (tbl && tbl.parentElement);
  if (!tbl || !wrap) return false;
  const isos = [...tbl.querySelectorAll('[data-togglelock]')].map(b => b.dataset.togglelock);
  const tEl = document.getElementById('schedPrintTitle');
  if (tEl){
    const unit = (state.config && state.config.unitName && state.config.unitName.trim())
      ? state.config.unitName.trim()
      : ((typeof lastSheetTitle === 'string' && lastSheetTitle.trim()) ? lastSheetTitle.trim() : 'ĐỘI CỨU HỎA KHẨN NGUY');
    tEl.innerHTML = `<h3>LỊCH TRỰC ${esc(unit.replace(/^.*ĐỘI/i, 'ĐỘI'))}</h3>` +
      (isos.length ? `<p>Từ ngày ${esc(isos[0].split('-').reverse().join('/'))} đến ngày ${esc(isos[isos.length - 1].split('-').reverse().join('/'))}</p>` : '');
  }
  wrap.dataset.wasHidden = wrap.hidden ? '1' : '';
  wrap.hidden = false;
  document.body.classList.add('sched-print-mode');
  tbl.style.zoom = '';
  tbl.style.width = '';
  wrap.style.width = SCHED_PRINT_WIDTH_PX + 'px';
  const natural = tbl.scrollWidth;
  if (natural > SCHED_PRINT_WIDTH_PX){
    tbl.style.width = natural + 'px';
    tbl.style.zoom = String(Math.floor((SCHED_PRINT_WIDTH_PX / natural) * 1000) / 1000);
  }
  return true;
}
function exitSchedPrintMode(){
  if (!document.body.classList.contains('sched-print-mode')) return;
  document.body.classList.remove('sched-print-mode');
  const tbl = document.getElementById('tblSched');
  const wrap = document.getElementById('schedTableWrap') || (tbl && tbl.parentElement);
  if (tbl){
    tbl.style.zoom = '';
    tbl.style.width = '';
  }
  if (wrap){
    wrap.style.width = '';
    if (wrap.dataset.wasHidden === '1') wrap.hidden = true;
    delete wrap.dataset.wasHidden;
  }
}
window.addEventListener('beforeprint', enterSchedPrintMode);
window.addEventListener('afterprint', exitSchedPrintMode);
$('#btnPrintSched').onclick = () => { enterSchedPrintMode(); window.print(); };
$('#btnExportSchedXlsx').onclick = exportScheduleOnlyXlsx;
$('#btnGoToAtt').onclick = () => switchTab('att');

// Tab 3: Bảng chấm công
$('#selAttMonth').innerHTML = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">Tháng ${i + 1}</option>`).join('');
$('#selAttMonth').onchange = e => {
  state.config.attMonth = +e.target.value;
  if (!state.config.normHoursTouched) state.config.normHours = calcStandardMonthHours(state.config.attYear, state.config.attMonth);
  syncControlsFromState(); saveState(); renderAttendanceTab();
};
$('#inpAttYear').oninput = e => {
  const y = +e.target.value;
  if (y >= 2020 && y <= 2100){
    state.config.attYear = y;
    if (!state.config.normHoursTouched) state.config.normHours = calcStandardMonthHours(y, state.config.attMonth);
    $('#inpNormHours').value = state.config.normHours;
    saveState(); renderAttendanceTab();
  }
};
$('#inpNormHours').onchange = e => { state.config.normHours = +e.target.value || 176; state.config.normHoursTouched = true; saveState(); renderAttendanceTab(); };
$('#selConflictPolicy').onchange = e => { state.config.conflictPolicy = e.target.value; saveState(); renderAttendanceTab(); };
$('#chkInferDay1').onchange = e => { state.config.inferDay1 = e.target.checked; saveState(); renderAttendanceTab(); };
$('#inpHolidays').oninput = e => { state.config.holidaysText = e.target.value; saveState(); renderAttendanceTab(); };
$('#selAttTeamFilter').onchange = e => { uiState.attTeamFilter = e.target.value; renderAttendanceTab(); };
const debouncedRenderAtt = chknDebounce(() => renderAttendanceTab(), 120);
$('#inpAttSearch').oninput = e => { uiState.attSearch = e.target.value; debouncedRenderAtt(); };
if ($('#chkAttTeamColor')) $('#chkAttTeamColor').onchange = e => { uiState.attTeamColor = e.target.checked; renderAttendanceTab(); };
if ($('#chkAttGroupByTeam')) $('#chkAttGroupByTeam').onchange = e => { uiState.attGroupByTeam = e.target.checked; renderAttendanceTab(); };
$('#btnClearCellOverrides').onclick = () => {
  if (!confirm('Xóa toàn bộ các ô chấm công đã sửa tay để tính lại hoàn toàn theo Lịch trực?')) return;
  state.cellOverrides = {}; saveState(); renderAttendanceTab();
  showToast('Đã khôi phục toàn bộ ô theo lịch trực');
};
$$('[data-attview]').forEach(btn => {
  btn.onclick = () => {
    state.attView = +btn.dataset.attview;
    $$('[data-attview]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.attview === state.attView)));
    renderAttendanceTab();
  };
});
$('#attGridWrap').addEventListener('click', e => {
  const td = e.target.closest('[data-attcell]');
  if (!td) return;
  const [pid, dom, kind] = td.dataset.attcell.split(':');
  openCellOverrideModal(+pid, +dom, kind);
});
$('#txtAttNote').oninput = e => { state.noteText = e.target.value; state.noteEdited = true; saveState(); };
$('#btnResetNote').onclick = () => { state.noteEdited = false; saveState(); renderAttendanceTab(); showToast('Đã tạo lại nội dung Ghi chú tự động'); };
$('#btnQuickExportStandalone').onclick = exportStandaloneAttendanceXlsx;
$('#btnQuickExportTemplate').onclick = exportIntoUnitTemplateXlsx;
let reexportTemplateAfterPick = false;
function triggerUpdateUnitTemplate(reexportAfter = false){
  reexportTemplateAfterPick = !!reexportAfter;
  if (typeof closeSmartExportModal === 'function') closeSmartExportModal();
  const inp = $('#inpTemplateFile');
  if (inp) inp.click();
}
if ($('#btnUpdateUnitTemplateAtt')) $('#btnUpdateUnitTemplateAtt').onclick = () => triggerUpdateUnitTemplate(false);

// Tab 4: Xuất file & Sao lưu
$('#inpUnitName').oninput = e => { state.config.unitName = e.target.value; saveState(); };
$('#btnExportStandaloneFull').onclick = exportStandaloneAttendanceXlsx;
$('#btnPickTemplate').onclick = () => triggerUpdateUnitTemplate(false);
$('#inpTemplateFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  const shouldReexport = reexportTemplateAfterPick;
  reexportTemplateAfterPick = false;
  if (!f) return;
  try {
    await tryRegisterTemplateBuffer(f.name, await f.arrayBuffer(), false);
    showToast(`Đã cập nhật biểu mẫu đơn vị: ${f.name}`);
    if (shouldReexport) await exportIntoUnitTemplateXlsx();
  } catch (err) {
    state.template.error = err.message || String(err);
    renderTemplateStatus();
    alert('Không thể nạp biểu mẫu đơn vị: ' + (err.message || String(err)));
  }
};
$('#btnForgetTemplate').onclick = async () => {
  state.template = { name: '', buf: null, sheets: null, layout1: null, layout3: null, roster1: [], roster3: [], hiddenCount: 0, titleMonth: null, noteCell: null, oldNote: '', error: '' };
  await clearTemplateFromIdb();
  renderTemplateStatus();
  showToast('Đã xóa File Mẫu khỏi trình duyệt', 'warn');
};
$('#btnExportFromTemplate').onclick = exportIntoUnitTemplateXlsx;

if ($('#btnBackupJson')) $('#btnBackupJson').onclick = () => exportJsonBackup();
if ($('#btnRestoreJson')) $('#btnRestoreJson').onclick = () => $('#inpRestoreJson')?.click();
if ($('#inpRestoreJson')) $('#inpRestoreJson').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (f) await importUniversalJsonFile(f);
};

/* Khởi chạy ứng dụng */
(async function init(){
  try { applyTheme(localStorage.getItem(THEME_KEY) || ''); } catch (e) {}
  loadState();
  syncControlsFromState();
  renderAll();
  try {
    const savedTpl = await loadTemplateFromIdb();
    if (savedTpl && savedTpl.buf) await tryRegisterTemplateBuffer(savedTpl.name, savedTpl.buf, true, { silentSync: true });
  } catch (e) {}
})();
