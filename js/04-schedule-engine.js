'use strict';
/* ==========================================================================
   5. BỘ MÁY CHIA LỊCH 4 TỔ, TĂNG CƯỜNG THÔNG MINH & TÙY BIẾN TRỰC TIẾP
   ========================================================================== */
function getLeaveOnDate(pid, iso){
  // Ưu tiên đợt nghỉ thêm sau nếu trùng ngày
  for (let i = state.leaves.length - 1; i >= 0; i--){
    const l = state.leaves[i];
    if (l.pid === pid && l.from <= iso && iso <= l.to) return l;
  }
  return null;
}

function activeMembersOfTeam(teamNum){
  return state.staff.filter(p => p.active && p.team === teamNum);
}

/* Thứ tự hiển thị chuẩn: CB (Chỉ huy) → TT (Tổ trưởng) → LX (Lái xe) → NV (Nhân viên) */
const GROUP_RANK = { CB: 1, TT: 2, LX: 3, NV: 4 };
function sortStaffByRank(list){
  const idx = new Map(state.staff.map((p, i) => [p.id, i]));
  return (list || []).slice().sort((a, b) =>
    ((GROUP_RANK[a.group] || 9) - (GROUP_RANK[b.group] || 9)) ||
    ((idx.get(a.id) ?? 1e9) - (idx.get(b.id) ?? 1e9))
  );
}

const LEAVE_LABELS = {
  F: 'Nghỉ phép', CT: 'Công tác', OM: 'Nghỉ ốm', TS: 'Thai sản', DS: 'Dưỡng sức',
  KO: 'Nghỉ không lương', LE: 'Nghỉ Lễ/Tết', DC: 'Đổi ca/Việc riêng', TNLD: 'Tai nạn LĐ',
  'VẮNG': 'Vắng'
};
function leaveLabel(code){ return LEAVE_LABELS[code] || code || ''; }

/* Danh sách người vắng trong ngày (phép, công tác, ốm...) cho cột Ghi chú — đã sắp CB→TT→LX→NV */
function getDayLeaveNotes(iso){
  const out = [];
  for (const p of sortStaffByRank(state.staff.filter(x => x.active))){
    const lv = getLeaveOnDate(p.id, iso);
    if (!lv) continue;
    out.push({ person: p, code: lv.code, label: leaveLabel(lv.code), doc: String(lv.doc || '').trim() });
  }
  return out;
}
function formatLeaveNoteText(n){
  return `${staffDisplayName(n.person)} – ${n.label}${n.doc ? ` (${n.doc})` : ''}`;
}

/* Gom toàn bộ ghi chú trong ngày trực: (1) Người nghỉ phép/CT/ốm + (2) Điều động tăng cường Ca Ngày/Ca Đêm */
function getDayScheduleCombinedNotes(dayObj){
  if (!dayObj || !dayObj.iso) return { leaves: [], subs: [] };
  const leaves = getDayLeaveNotes(dayObj.iso);
  const staffMap = new Map(state.staff.map(p => [p.id, p]));
  const subs = [];
  for (let sIdx = 0; sIdx <= 1; sIdx++){
    const sh = dayObj.shifts && dayObj.shifts[sIdx];
    if (!sh) continue;
    const eff = getEffectiveShiftRoster(dayObj, sIdx);
    const shiftName = sh.name || (sIdx === 0 ? 'Ngày' : 'Đêm');
    for (const s of (sh.subs || [])){
      if (!s.rPid && (!s.aPid || s.why === 'Vắng (đủ quân số)')) continue;
      const aP = s.aPid ? staffMap.get(s.aPid) : null;
      const rP = s.rPid ? staffMap.get(s.rPid) : null;
      const absCode = aP ? (eff.absentMap.get(aP.id) || '') : '';
      subs.push({
        shiftIdx: sIdx,
        shiftName,
        rPerson: rP,
        aPerson: aP,
        absCode,
        why: s.why || 'TC',
        manual: !!s.manual
      });
    }
  }
  return { leaves, subs };
}

function formatSubNoteText(s){
  const ca = `TC Ca ${s.shiftName}`;
  if (s.rPerson){
    const rTeam = s.rPerson.team >= 1 && s.rPerson.team <= 4 ? `Tổ ${s.rPerson.team}` : (s.rPerson.team === 5 ? 'HC' : '');
    const rLbl = `${staffDisplayName(s.rPerson)}${rTeam ? ` (${rTeam})` : ''}`;
    if (s.aPerson){
      const meta = [s.absCode, s.aPerson.station].filter(Boolean).join(' · ');
      return `${ca}: ${rLbl} thay ${staffDisplayName(s.aPerson)}${meta ? ` (${meta})` : ''}`;
    }
    return `${ca}: +${rLbl}${s.why && s.why !== 'TC' ? ` (${s.why})` : ''}`;
  }
  if (s.aPerson){
    return `⚠ Ca ${s.shiftName}: ${staffDisplayName(s.aPerson)} vắng — chưa có người thay (${s.why})`;
  }
  return '';
}

function getEffectiveShiftRoster(dayObj, shiftIdx){
  const sh = dayObj.shifts[shiftIdx];
  const mainMembers = sortStaffByRank(activeMembersOfTeam(sh.team + 1));
  const manualAbsSet = new Set(sh.manualAbsentIds || []);
  const absentMap = new Map(); // pid -> code
  for (const p of mainMembers){
    const lv = getLeaveOnDate(p.id, dayObj.iso);
    if (lv) absentMap.set(p.id, lv.code);
    else if (manualAbsSet.has(p.id)) absentMap.set(p.id, 'VẮNG');
  }
  const presentMain = mainMembers.filter(p => !absentMap.has(p.id));
  const staffMap = new Map(state.staff.map(p => [p.id, p]));
  const activeSubs = (sh.subs || []).filter(s => {
    if (!s.rPid) return false;
    const rp = staffMap.get(s.rPid);
    return rp && (dayObj.locked || rp.active !== false);
  });
  const subPersons = sortStaffByRank(activeSubs.map(s => staffMap.get(s.rPid)));
  // Người tăng cường luôn trực đúng Trạm (Trạm 1 / Trạm 2) của người vắng mà họ thay thế
  const subStationMap = new Map();
  for (const s of activeSubs){
    const aP = s.aPid ? staffMap.get(s.aPid) : null;
    const rP = staffMap.get(s.rPid);
    const targetSt = (aP && aP.station) ? aP.station : (rP && rP.station ? rP.station : '');
    if (targetSt) subStationMap.set(s.rPid, targetSt);
  }
  const allPresentIds = new Set([...presentMain.map(p => p.id), ...subPersons.map(p => p.id)]);
  return { mainMembers, absentMap, presentMain, activeSubs, subPersons, subStationMap, presentCount: allPresentIds.size, allPresentIds };
}

function getRestTeamRoster(dayObj, teamNum){
  const members = sortStaffByRank(activeMembersOfTeam(teamNum));
  const effDay = getEffectiveShiftRoster(dayObj, 0);
  const effNight = getEffectiveShiftRoster(dayObj, 1);
  const subDayIds = new Set(effDay.activeSubs.map(s => s.rPid));
  const subNightIds = new Set(effNight.activeSubs.map(s => s.rPid));
  const items = members.map(p => {
    const lv = getLeaveOnDate(p.id, dayObj.iso);
    const tcShifts = [];
    if (subDayIds.has(p.id)) tcShifts.push('Ngày');
    if (subNightIds.has(p.id)) tcShifts.push('Đêm');
    return { person: p, leaveCode: lv ? lv.code : '', tcShifts };
  });
  const restingCount = items.filter(it => !it.leaveCode && !it.tcShifts.length).length;
  const tcOutCount = items.filter(it => it.tcShifts.length > 0).length;
  const leaveCount = items.filter(it => !!it.leaveCode).length;
  return { teamNum, members, items, totalCount: members.length, restingCount, tcOutCount, leaveCount };
}

/* Chức danh chuyên môn thực tế khi chia tăng cường:
 * - CB: Cán bộ cấp đội (chỉ thay bằng CB)
 * - LX / NV: đúng chức danh LX hoặc NV
 * - TT (Tổ trưởng): gắn thêm chuyên môn p.ttRole ('LX' hoặc 'NV') để tăng cường đúng chức danh */
function getEffectiveDutyRole(p){
  if (!p) return '';
  if (p.group === 'CB') return 'CB';
  if (p.group === 'LX') return 'LX';
  if (p.group === 'NV') return 'NV';
  if (p.group === 'TT'){
    const tr = String(p.ttRole || '').toUpperCase();
    if (tr === 'LX' || tr === 'NV') return tr;
    return '';
  }
  return '';
}

function formatStaffRoleBadge(p){
  if (!p) return '';
  const base = (typeof GROUP_SHORT !== 'undefined' && GROUP_SHORT[p.group]) ? GROUP_SHORT[p.group] : (p.group || 'NV');
  if (p.group === 'TT'){
    const tr = String(p.ttRole || '').toUpperCase();
    if (tr === 'LX' || tr === 'NV') return `TT·${tr}`;
  }
  return base;
}

function planSingleShift(main, pool, iso, shiftIdx, load, lastSubDate, blocked24hSet, minH, cfg){
  const absent = main.filter(p => getLeaveOnDate(p.id, iso));
  const used = new Set(), subs = [], handledAbsent = new Set();

  const sortCands = arr => arr.sort((x, y) =>
    (load[x.id] || 0) - (load[y.id] || 0) ||
    (lastSubDate[x.id] || '').localeCompare(lastSubDate[y.id] || '') ||
    x.id - y.id
  );

  const pickCandidate = (absentPerson, why, allowRelaxAtv) => {
    const baseFilter = ({ predicate, requireAtv = false, avoidAtv = false, strict24h = true }) => sortCands(pool.filter(p => {
      if (used.has(p.id) || getLeaveOnDate(p.id, iso)) return false;
      if (strict24h && blocked24hSet && blocked24hSet.has(p.id)) return false;
      if (predicate && !predicate(p)) return false;
      if (requireAtv && !p.atv) return false;
      if (avoidAtv && p.atv) return false;
      return true;
    }));

    const wantAtv = !!(absentPerson.atv && cfg.forceATV);
    const tryPredicate = (predicate, allowAtvFallbackForNormal) => {
      if (wantAtv){
        let res = baseFilter({ predicate, requireAtv: true, avoidAtv: false, strict24h: cfg.no24h });
        if (!res.length){
          res = baseFilter({ predicate, requireAtv: false, avoidAtv: false, strict24h: cfg.no24h });
        }
        return res;
      }
      let res = baseFilter({ predicate, requireAtv: false, avoidAtv: true, strict24h: cfg.no24h });
      if (!res.length && allowAtvFallbackForNormal){
        res = baseFilter({ predicate, requireAtv: false, avoidAtv: false, strict24h: cfg.no24h });
      }
      return res;
    };

    let cands = [];
    if (absentPerson.group === 'CB'){
      // Ngoại lệ Cán bộ cấp đội: luôn thay bằng CB
      cands = tryPredicate(p => p.group === 'CB', true);
    } else if (absentPerson.group === 'TT'){
      const ttDuty = getEffectiveDutyRole(absentPerson); // 'LX' | 'NV' | ''
      if (ttDuty){
        // Ưu tiên 1: Tổ trưởng của tổ nguồn có CÙNG chuyên môn (TT·LX thay TT·LX, TT·NV thay TT·NV)
        cands = tryPredicate(p => p.group === 'TT' && getEffectiveDutyRole(p) === ttDuty, true);
        // Ưu tiên 2: Nhân sự (LX hoặc NV) có CÙNG chuyên môn (bắt buộc cùng chức danh)
        if (!cands.length){
          cands = tryPredicate(p => p.group === ttDuty, allowRelaxAtv && cfg.flexATV);
        }
      } else {
        // Trường hợp Tổ trưởng chưa gắn chuyên môn LX/NV: fallback giữ logic lấy TT
        cands = tryPredicate(p => p.group === 'TT', true);
      }
    } else {
      // LX hoặc NV: BẮT BUỘC tăng cường người CÙNG chức danh (LX thay LX, NV thay NV)
      const targetRole = absentPerson.group; // 'LX' | 'NV'
      // Ưu tiên 1: nhân sự cùng nhóm (LX/NV)
      cands = tryPredicate(p => p.group === targetRole, allowRelaxAtv && cfg.flexATV);
      // Ưu tiên 2 (dự phòng): Tổ trưởng có cùng chuyên môn nếu hết nhân viên cùng nhóm
      if (!cands.length){
        cands = tryPredicate(p => p.group === 'TT' && getEffectiveDutyRole(p) === targetRole, true);
      }
    }

    const chosen = cands[0] || null;
    if (chosen){
      used.add(chosen.id);
      load[chosen.id] = (load[chosen.id] || 0) + 1;
      lastSubDate[chosen.id] = iso;
    }
    subs.push({ aPid: absentPerson.id, rPid: chosen ? chosen.id : null, why, manual: false });
    return !!chosen;
  };

  // 1. Bắt buộc thay Cán bộ (CB), Tổ trưởng (TT) hoặc ATVSV
  absent.forEach(a => {
    if ((a.group === 'CB' && cfg.forceCB) || a.group === 'TT' || (a.atv && cfg.forceATV)){
      handledAbsent.add(a.id);
      const why = (a.group === 'CB' && cfg.forceCB)
        ? 'Cán bộ'
        : (a.group === 'TT' ? (getEffectiveDutyRole(a) ? `Tổ trưởng (${getEffectiveDutyRole(a)})` : 'Tổ trưởng') : 'ATVSV');
      pickCandidate(a, why, true);
    }
  });

  // 2. Bù đủ quân số tối thiểu mỗi ca (minH)
  let present = main.length - absent.length + used.size;
  const groupPriority = { TT: 0, LX: 1, NV: 2, CB: 3 };
  absent.filter(a => !handledAbsent.has(a.id))
    .sort((x, y) => (groupPriority[x.group] ?? 9) - (groupPriority[y.group] ?? 9))
    .forEach(a => {
      if (present < minH && pickCandidate(a, 'Đủ quân số', true)) present++;
      else subs.push({ aPid: a.id, rPid: null, why: 'Vắng (đủ quân số)', manual: false });
    });

  return { subs, present };
}

function generateSchedule(silent){
  const rotatingStaff = state.staff.filter(p => p.active && p.team !== 5);
  if (!rotatingStaff.length){ if (!silent) alert('Chưa có nhân sự trực ca (Tổ 1–4). Hãy nạp hoặc thêm nhân sự ở Tab 1.'); return; }
  if (rotatingStaff.some(p => !p.team || p.team < 1 || p.team > 4)){
    if (!silent) alert('Còn nhân sự chưa được xếp Tổ (1–4 hoặc Hành chính). Vui lòng kiểm tra bảng Nhân sự ở Tab 1.');
    return;
  }
  const ph = state.config.phases;
  if (new Set(ph).size < 4){
    if (!silent) alert('4 Tổ phải ở 4 trạng thái khác nhau vào ngày đầu kỳ (Ngày, Đêm, Ra ca, Nghỉ).');
    return;
  }
  const startDn = toDayNum(state.config.schedStart);
  if (startDn == null){ if (!silent) alert('Ngày bắt đầu lập lịch không hợp lệ.'); return; }
  const nDays = Math.max(1, Math.min(366, +state.config.schedDays || 30));
  const defaultMinH = Math.max(1, +state.config.minH || 9);
  const cfg = state.config;

  const load = {}, lastSubDate = {};
  state.staff.forEach(p => {
    load[p.id] = 0;
    if (cfg.useHist){
      (p.hist || []).filter(h => h.d < cfg.schedStart).forEach(h => {
        load[p.id]++;
        if (!lastSubDate[p.id] || h.d > lastSubDate[p.id]) lastSubDate[p.id] = h.d;
      });
    }
  });

  // Cộng trước tải tăng cường của những ngày ĐÃ KHÓA trước startDn (nếu có)
  Object.values(state.schedDays).filter(d => d && d.locked && d.iso < cfg.schedStart).sort((a, b) => a.iso.localeCompare(b.iso)).forEach(d => {
    (d.shifts || []).forEach(sh => (sh.subs || []).forEach(s => {
      if (s.rPid){ load[s.rPid] = (load[s.rPid] || 0) + 1; lastSubDate[s.rPid] = d.iso; }
    }));
  });

  for (let i = 0; i < nDays; i++){
    const dn = startDn + i, iso = isoOf(dn);
    const prevIso = isoOf(dn - 1);
    const prevDay = state.schedDays[prevIso];

    // Tập hợp những người vừa trực Ca Đêm hôm trước (kể cả tăng cường đêm hôm trước) để chống trực thông 24h sáng hôm nay
    const workedPrevNight = new Set();
    if (prevDay && prevDay.shifts && prevDay.shifts[1]){
      const effPrevNight = getEffectiveShiftRoster(prevDay, 1);
      effPrevNight.allPresentIds.forEach(id => workedPrevNight.add(id));
    }

    const existing = state.schedDays[iso];
    if (existing && existing.locked){
      // Giữ nguyên 100% ngày đã khóa, chỉ cộng dồn số lượt tăng cường vào bộ đếm công bằng
      existing.shifts.forEach(sh => (sh.subs || []).forEach(s => {
        if (s.rPid){ load[s.rPid] = (load[s.rPid] || 0) + 1; lastSubDate[s.rPid] = iso; }
      }));
      continue;
    }

    // Ngày đầu kỳ (i === 0): LUÔN tôn trọng đúng cấu hình ca 4 Tổ người dùng vừa chọn;
    // Từ ngày thứ 2 trở đi (i > 0): quay vòng liên tục 1 nấc từ ngày liền trước (Ngày → Đêm → Ra ca → Nghỉ → Ngày)
    let teams;
    const prevTeams = (i > 0 && prevDay && Array.isArray(prevDay.teams)) ? prevDay.teams : null;
    if (prevTeams && prevTeams.length === 4 && new Set(prevTeams).size === 4 && prevTeams.every(t => t >= 0 && t <= 3)){
      teams = [prevTeams[3], prevTeams[0], prevTeams[1], prevTeams[2]];
    } else {
      const teamAtStage = st => ph.findIndex(p => (i + p) % 4 === st);
      teams = [0, 1, 2, 3].map(teamAtStage);
    }

    const shifts = [[0, 3, 'Ngày', 'Nghỉ'], [1, 2, 'Đêm', 'Ra ca']].map(([st, poolSt, sName, pName], sIdx) => {
      const customMinH = existing?.shifts?.[sIdx]?.minH ?? defaultMinH;
      const main = activeMembersOfTeam(teams[st] + 1);
      const pool = activeMembersOfTeam(teams[poolSt] + 1);
      const blocked = sIdx === 0 ? workedPrevNight : null;
      const planned = planSingleShift(main, pool, iso, sIdx, load, lastSubDate, blocked, customMinH, cfg);
      return {
        idx: sIdx,
        name: sName,
        poolName: pName,
        team: teams[st],
        poolTeam: teams[poolSt],
        minH: customMinH,
        manualAbsentIds: [],
        subs: planned.subs
      };
    });

    state.schedDays[iso] = { iso, locked: false, teams, shifts };
  }

  saveState();
  renderAll();
}

function collectScheduleStatsAndWarnings(){
  const startDn = toDayNum(state.config.schedStart);
  const nDays = Math.max(1, +state.config.schedDays || 30);
  const daysList = [];
  if (startDn != null){
    for (let i = 0; i < nDays; i++){
      const d = state.schedDays[isoOf(startDn + i)];
      if (d) daysList.push(d);
    }
  }
  const staffMap = new Map(state.staff.map(p => [p.id, p]));
  const evByPid = new Map(state.staff.map(p => [p.id, []]));
  if (state.config.useHist){
    state.staff.forEach(p => {
      (p.hist || []).filter(h => h.d < state.config.schedStart).forEach(h => {
        evByPid.get(p.id).push({ d: h.d, ca: h.ca, from: '', why: 'Lịch sử đầu kỳ', src: 'hist' });
      });
    });
  }

  const warns = [];
  let totalSubs = 0;
  for (const d of daysList){
    for (let sIdx = 0; sIdx <= 1; sIdx++){
      const sh = d.shifts[sIdx];
      const eff = getEffectiveShiftRoster(d, sIdx);
      const seenRPids = new Set();
      for (const s of sh.subs || []){
        const aPerson = s.aPid ? staffMap.get(s.aPid) : null;
        const rPerson = s.rPid ? staffMap.get(s.rPid) : null;
        if (rPerson){
          if (seenRPids.has(rPerson.id)) continue;
          seenRPids.add(rPerson.id);
          totalSubs++;
          evByPid.get(rPerson.id)?.push({
            d: d.iso, ca: sh.name,
            from: aPerson ? aPerson.name : '',
            why: s.why || 'Tăng cường',
            manual: !!s.manual,
            src: 'sched'
          });
        } else if (aPerson && s.why !== 'Vắng (đủ quân số)' && s.why !== 'Đủ quân số'){
          warns.push(`${fmtDMY(d.iso)} Ca ${sh.name}: ${aPerson.name} (${aPerson.atv && state.config.forceATV ? 'ATVSV' : GROUP_SHORT[aPerson.group]}) vắng nhưng Tổ ${sh.poolTeam + 1} (${sh.poolName}) không có người đủ điều kiện thay.`);
        }
      }
      if (eff.presentCount < sh.minH){
        warns.push(`${fmtDMY(d.iso)} Ca ${sh.name} (Tổ ${sh.team + 1}): Quân số hiện có ${eff.presentCount}/${sh.minH} người — chưa đủ định biên tối thiểu!`);
      }
    }
  }
  return { daysList, evByPid, warns, totalSubs };
}

