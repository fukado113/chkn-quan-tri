'use strict';
/* ==========================================================================
   6. BỘ TÍNH CHẤM CÔNG ĐA MẪU BÁM SÁT LỊCH TRỰC (MẪU 1 · MẪU 2 · MẪU 3)
   ========================================================================== */
function parseHolidayDays(txt, dim, month = null){
  const set = new Set();
  for (const part of String(txt || '').split(/[,\s;]+/)){
    if (!part) continue;
    const m = /^(\d{1,2})(?:\/(\d{1,2}))?$/.exec(part.trim());
    if (m){
      const d = +m[1];
      if (m[2] != null && month != null && +m[2] !== Number(month)) continue;
      if (d >= 1 && d <= dim) set.add(d);
    }
  }
  return set;
}

function computeMonthAttendance(){
  const y = +state.config.attYear, m = +state.config.attMonth;
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monthStartDn = Date.UTC(y, m - 1, 1) / DAY_MS;
  const monthEndDn = monthStartDn + dim - 1;
  const holSet = parseHolidayDays(state.config.holidaysText, dim, m);
  const activeStaff = state.staff.filter(p => p.active);
  const dupGroups = getDuplicateNameGroups();
  const dupSet = new Set(dupGroups.map(g => normVN(g[0].name)));

  // Lập bản đồ ai THỰC SỰ trực Ca Ngày / Ca Đêm ở từng ngày (tính cả ngày cuối tháng trước monthStartDn - 1 và toàn bộ tháng)
  const workedDayByDn = new Map();   // dn -> Set<pid>
  const workedNightByDn = new Map(); // dn -> Set<pid>
  const scheduledDns = new Set();
  const subCountInMonth = new Map(activeStaff.map(p => [p.id, { day: 0, night: 0, total: 0 }]));

  for (let dn = monthStartDn - 1; dn <= monthEndDn; dn++){
    const iso = isoOf(dn);
    const dObj = state.schedDays[iso];
    if (!dObj) continue;
    scheduledDns.add(dn);
    const effDay = getEffectiveShiftRoster(dObj, 0);
    const effNight = getEffectiveShiftRoster(dObj, 1);
    workedDayByDn.set(dn, effDay.allPresentIds);
    workedNightByDn.set(dn, effNight.allPresentIds);

    if (dn >= monthStartDn && dn <= monthEndDn){
      const seenDay = new Set();
      effDay.activeSubs.forEach(s => {
        if (!s.rPid || seenDay.has(s.rPid)) return;
        seenDay.add(s.rPid);
        const sc = subCountInMonth.get(s.rPid);
        if (sc){ sc.day++; sc.total++; }
      });
      const seenNight = new Set();
      effNight.activeSubs.forEach(s => {
        if (!s.rPid || seenNight.has(s.rPid)) return;
        seenNight.add(s.rPid);
        const sc = subCountInMonth.get(s.rPid);
        if (sc){ sc.night++; sc.total++; }
      });
    }
  }

  // Nếu ngày có lịch trực nhưng ngày liền trước (dn - 1) chưa có trong schedDays (vd: ngày mùng 1 đầu tháng hoặc ngày bắt đầu đợt lịch như 27/11):
  // Ưu tiên 1: danh sách cột "Ra ca" đọc trực tiếp từ file lịch thủ công (dObj.racaPids)
  // Ưu tiên 2: suy từ Tổ đang ở trạng thái "Ra ca" ngày đó (trừ người đang nghỉ phép hôm trước)
  const inferredRaCaByDn = new Map();
  for (let dn = monthStartDn; dn <= monthEndDn; dn++){
    if (!scheduledDns.has(dn) || scheduledDns.has(dn - 1)) continue;
    const dObj = state.schedDays[isoOf(dn)];
    if (!dObj) continue;
    if (Array.isArray(dObj.racaPids) && dObj.racaPids.length){
      inferredRaCaByDn.set(dn, new Set(dObj.racaPids));
      continue;
    }
    if (!state.config.inferDay1 || !dObj.teams) continue;
    const racaTeamNum = dObj.teams[2] + 1;
    const prevIso = isoOf(dn - 1);
    const set = new Set();
    activeMembersOfTeam(racaTeamNum).forEach(p => {
      if (!getLeaveOnDate(p.id, prevIso)) set.add(p.id);
    });
    inferredRaCaByDn.set(dn, set);
  }

  const warnings = [], carryNextMonth = [];
  // Kiểm tra người trực đêm ngày cuối tháng chuyển 6h sang ngày 01 tháng sau
  const lastDayNightSet = workedNightByDn.get(monthEndDn);
  if (lastDayNightSet && lastDayNightSet.size){
    const nextDayIso = isoOf(monthEndDn + 1);
    for (const p of activeStaff){
      if (lastDayNightSet.has(p.id)) carryNextMonth.push({ person: p, nextIso: nextDayIso });
    }
  }

  const rows = [];
  let scheduledDaysInMonth = 0;
  for (let d = 1; d <= dim; d++) if (scheduledDns.has(monthStartDn + d - 1)) scheduledDaysInMonth++;

  for (const p of activeStaff){
    const m1 = Array(dim + 1).fill(null); // index 1..dim
    const m3 = Array(dim + 1).fill(null);
    const overriddenM1 = new Set(), overriddenM3 = new Set();

    for (let dom = 1; dom <= dim; dom++){
      const dn = monthStartDn + dom - 1;
      const iso = isoOf(dn);
      const wd = fromDayNum(dn).wd;
      const lv = getLeaveOnDate(p.id, iso);

      let v1 = undefined, v3 = undefined;

      if (p.team === 5){
        // Khối Hành chính (HC)
        if (lv){ v1 = lv.code; v3 = null; }
        else if (holSet.has(dom)){ v1 = 'LE'; v3 = null; }
        else if (wd >= 1 && wd <= 5){ v1 = 8; v3 = null; }
        else { v1 = null; v3 = null; }
      } else if (scheduledDns.has(dn)){
        const wDay = workedDayByDn.get(dn)?.has(p.id) || false;
        const wNightStart = workedNightByDn.get(dn)?.has(p.id) || false;
        const wNightEnd = scheduledDns.has(dn - 1)
          ? (workedNightByDn.get(dn - 1)?.has(p.id) || false)
          : (inferredRaCaByDn.get(dn)?.has(p.id) || false);

        const h1 = (wDay ? 12 : 0) + (wNightStart ? 6 : 0) + (wNightEnd ? 6 : 0);
        const h3 = (wNightStart ? 2 : 0) + (wNightEnd ? 6 : 0);

        if (h1 > 0 && lv && lv.code !== 'NB'){
          if (state.config.conflictPolicy === 'leave'){
            v1 = lv.code; v3 = null;
            warnings.push(`${staffDisplayName(p, dupSet)} ngày ${pad2(dom)}/${pad2(m)}: vừa có ${wNightEnd && !wDay && !wNightStart ? '6h ra ca đêm hôm trước' : h1 + 'h trực'} vừa đăng ký ${lv.code}. Đã ghi ${lv.code} (theo cấu hình ưu tiên mã Nghỉ).`);
          } else {
            v1 = h1; v3 = h3 > 0 ? h3 : null;
            warnings.push(`${staffDisplayName(p, dupSet)} ngày ${pad2(dom)}/${pad2(m)}: trùng ${h1}h ra ca/trực với ngày bắt đầu ${lv.code}. Đã giữ ${h1}h công (theo cấu hình giữ giờ).`);
          }
        } else if (h1 > 0){
          v1 = h1;
          v3 = h3 > 0 ? h3 : null;
          if (h1 > 12) warnings.push(`${staffDisplayName(p, dupSet)} ngày ${pad2(dom)}/${pad2(m)}: tổng giờ làm việc ${h1}h (> 12h/ngày).`);
        } else if (lv){
          v1 = lv.code;
          v3 = null;
        } else {
          // Thuộc 4 tổ trực ca, ngày này có lịch trực nhưng không trực Ngày/Đêm/Ra ca và không nghỉ phép -> Nghỉ bù theo chu kỳ (NB)
          v1 = 'NB';
          v3 = null;
        }
      } else if (scheduledDns.has(dn - 1) && workedNightByDn.get(dn - 1)?.has(p.id)){
        // Ngày hiện tại chưa lập lịch, nhưng đêm hôm trước người này trực Ca Đêm -> vẫn có 6h ra ca (00h-06h) & 6h giờ đêm
        if (lv && lv.code !== 'NB'){
          if (state.config.conflictPolicy === 'leave'){
            v1 = lv.code; v3 = null;
            warnings.push(`${staffDisplayName(p, dupSet)} ngày ${pad2(dom)}/${pad2(m)}: vừa có 6h ra ca đêm hôm trước vừa đăng ký ${lv.code}. Đã ghi ${lv.code} (theo cấu hình ưu tiên mã Nghỉ).`);
          } else {
            v1 = 6; v3 = 6;
            warnings.push(`${staffDisplayName(p, dupSet)} ngày ${pad2(dom)}/${pad2(m)}: trùng 6h ra ca với ngày bắt đầu ${lv.code}. Đã giữ 6h công (theo cấu hình giữ giờ).`);
          }
        } else {
          v1 = 6; v3 = 6;
        }
      } else if (lv){
        // Ngày chưa lập lịch nhưng đã có đơn nghỉ phép
        v1 = lv.code; v3 = null;
      }

      // Mặc định các ngày có mã NB rơi vào Chủ Nhật trong tháng đổi thành NT (Nghỉ tuần)
      if (wd === 0 && typeof v1 === 'string' && v1.toUpperCase() === 'NB'){
        v1 = 'NT';
      }

      // Áp dụng ô chỉnh sửa tay (Cell Overrides) nếu người dùng đã click sửa cá biệt
      const ovKey1 = `${p.id}:${y}-${m}:${dom}:m1`;
      const ovKey3 = `${p.id}:${y}-${m}:${dom}:m3`;
      if (ovKey1 in state.cellOverrides){
        const rawOv = state.cellOverrides[ovKey1];
        const sOv = String(rawOv ?? '').trim();
        v1 = sOv === '' ? null : (Number.isFinite(Number(sOv)) ? Number(sOv) : rawOv);
        overriddenM1.add(dom);
      }
      if (ovKey3 in state.cellOverrides){
        const rawOv3 = state.cellOverrides[ovKey3];
        const sOv3 = String(rawOv3 ?? '').trim();
        v3 = sOv3 === '' ? null : (Number.isFinite(Number(sOv3)) ? Number(sOv3) : rawOv3);
        overriddenM3.add(dom);
      }

      m1[dom] = v1;
      m3[dom] = v3;
    }

    // Tổng hợp các chỉ số cho Mẫu 1, Mẫu 2, Mẫu 3
    let totalHours = 0, nightHours = 0, holidayHours = 0;
    let cntF = 0, cntCT = 0, cntOM = 0, cntNB = 0, cntLE = 0, cntOtherLv = 0;
    for (let dom = 1; dom <= dim; dom++){
      const c1 = m1[dom], c3 = m3[dom];
      if (typeof c1 === 'number'){
        totalHours += c1;
        if (holSet.has(dom)) holidayHours += c1;
      } else if (typeof c1 === 'string' && c1){
        const u = c1.toUpperCase();
        if (u === 'F') cntF++;
        else if (u === 'CT') cntCT++;
        else if (u === 'OM' || u === 'TS' || u === 'DS') cntOM++;
        else if (u === 'NB') cntNB++;
        else if (u === 'LE') cntLE++;
        else cntOtherLv++;
      }
      if (typeof c3 === 'number') nightHours += c3;
    }

    const paidLeaveDays = cntF + cntCT + cntLE;
    const personalNormHours = Math.max(0, (+state.config.normHours || calcStandardMonthHours(y, m)) - paidLeaveDays * 8);
    const overtimeHours = Math.max(0, totalHours - personalNormHours);
    const workDaysEq = +(totalHours / 8).toFixed(2);
    const sc = subCountInMonth.get(p.id) || { day: 0, night: 0, total: 0 };

    rows.push({
      person: p,
      displayName: staffDisplayName(p, dupSet),
      m1, m3,
      overriddenM1, overriddenM3,
      stats: {
        totalHours, workDaysEq, nightHours, holidayHours,
        personalNormHours, overtimeHours,
        subDay: sc.day, subNight: sc.night, subTotal: sc.total,
        cntF, cntCT, cntOM, cntNB, cntLE, cntOtherLv
      }
    });
  }

  return { y, m, dim, holSet, scheduledDaysInMonth, rows, warnings, carryNextMonth, dupSet };
}

/* Tạo nội dung ô Ghi chú cuối bảng Mẫu 1 kèm Số Công văn lấy từ danh sách Nghỉ phép */
const BLANK_CV = 'theo Công văn số …………… ngày ……/……/……';
function shortUniqueName(person, allActive){
  const full = person.name.trim();
  if (allActive.filter(a => normVN(a.name) === normVN(full)).length > 1){
    return person.code ? `${full} (${person.code})` : `${full} (Tổ ${person.team})`;
  }
  const w = full.split(/\s+/);
  for (const n of [1, 2]){
    if (w.length < n) continue;
    const cand = w.slice(-n).join(' ');
    if (allActive.filter(a => normVN(a.name.trim().split(/\s+/).slice(-n).join(' ')) === normVN(cand)).length === 1) return cand;
  }
  return full;
}
function formatDomRanges(doms, m, y, withYear){
  const parts = []; let a = doms[0], b = a;
  const push = () => parts.push(a === b ? pad2(a) : `${pad2(a)}-${pad2(b)}`);
  for (let i = 1; i < doms.length; i++){
    if (doms[i] === b + 1) b = doms[i];
    else { push(); a = b = doms[i]; }
  }
  push();
  const tail = `/${pad2(m)}${withYear ? '/' + y : ''}`;
  return (parts.length > 1 ? 'các ngày ' : doms.length > 1 ? 'từ ngày ' : 'ngày ') + parts.join(', ') + tail;
}
function findDocForPersonCode(pid, code, y, m, dim){
  const mStart = `${y}-${pad2(m)}-01`, mEnd = `${y}-${pad2(m)}-${pad2(dim)}`;
  const targetCode = String(code || '').toUpperCase();
  const docs = state.leaves
    .filter(l => {
      if (l.pid !== pid || !l.doc || l.from > mEnd || l.to < mStart) return false;
      const lc = String(l.code || '').toUpperCase();
      return targetCode === 'OM' ? ['OM', 'TS', 'DS'].includes(lc) : lc === targetCode;
    })
    .map(l => l.doc.trim());
  return docs.length ? Array.from(new Set(docs)).join('; ') : '';
}
function buildAttendanceNote(att){
  const { y, m, dim, rows } = att;
  const allActive = rows.map(r => r.person);
  const groups = { F: [], OM: [], CT: [] };
  for (const r of rows){
    for (const code of ['F', 'OM', 'CT']){
      const doms = [];
      for (let d = 1; d <= dim; d++){
        const val = String(r.m1[d] ?? '').trim().toUpperCase();
        if (code === 'OM' ? (val === 'OM' || val === 'TS' || val === 'DS') : val === code) doms.push(d);
      }
      if (doms.length){
        groups[code].push({
          person: r.person,
          sName: shortUniqueName(r.person, allActive),
          doms,
          doc: findDocForPersonCode(r.person.id, code, y, m, dim)
        });
      }
    }
  }
  const out = ['Ghi chú:'];
  if (groups.F.length){
    out.push('- Nghỉ phép:');
    groups.F.forEach(x => out.push(`+ ${x.sName} ${formatDomRanges(x.doms, m, y, false)} (${x.doms.length} ngày)${x.doc ? ' ' + x.doc : ''}`));
  }
  if (groups.OM.length){
    out.push('- Nghỉ ốm / Chế độ:');
    groups.OM.forEach(x => out.push(`+ ${x.sName} ${formatDomRanges(x.doms, m, y, false)} (${x.doms.length} ngày)${x.doc ? ' ' + x.doc : ''}`));
  }
  if (groups.CT.length){
    out.push('- Công tác / Học tập:');
    groups.CT.forEach(x => out.push(`+ ${x.sName} công tác ${formatDomRanges(x.doms, m, y, true)} (${x.doms.length} ngày) ${x.doc || BLANK_CV}`));
  }
  return out.join('\n');
}

