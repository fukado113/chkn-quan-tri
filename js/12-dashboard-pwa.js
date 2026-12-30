/* ==========================================================================
   XUẤT FILE THÔNG MINH ĐA NỀN TẢNG (ANDROID SHARE / DRIVE / DOWNLOAD)
   ========================================================================== */
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      resolve(s.includes(',') ? s.split(',')[1] : s);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function openSmartExportModal(blob, filename, driveFolderKey = 'schedExport', exportOpts = null) {
  pendingSmartExport = { blob, filename, driveFolderKey, exportOpts: exportOpts || null };
  const fnEl = document.getElementById('seFileName');
  const szEl = document.getElementById('seFileSize');
  const drvBtn = document.getElementById('btnSeDrive');
  const drvDesc = document.getElementById('seDriveTargetDesc');
  const shareBtn = document.getElementById('btnSeShare');
  const resBox = document.getElementById('seResultBox');
  const updTplBtn = document.getElementById('btnSeUpdateTemplate');
  const updTplSub = document.getElementById('seUpdateTemplateSub');

  if (fnEl) fnEl.textContent = filename;
  if (szEl) szEl.textContent = fmtBytesKB(blob.size || 0);
  if (resBox) { resBox.style.display = 'none'; resBox.innerHTML = ''; }
  const folderLabel = driveFolderKey === 'hrExport' ? '04_Xuat_HoSo_DaoTao' : '03_Xuat_LichTruc_ChamCong';
  if (drvDesc) {
    drvDesc.textContent = isDriveBridgeConfigured()
      ? `Lưu vào thư mục ${folderLabel}/ trên Google Drive & lấy link chia sẻ`
      : 'Chưa cấu hình cầu nối Drive (bấm để mở Lưu trữ & Bảo mật · Tab 9)';
  }
  if (drvBtn) drvBtn.style.opacity = isDriveBridgeConfigured() ? '1' : '0.72';
  const canShareFiles = !!(navigator.share && typeof File !== 'undefined' && (!navigator.canShare || navigator.canShare({ files: [new File([blob], filename, { type: blob.type || 'application/octet-stream' })] })));
  if (shareBtn) shareBtn.hidden = !canShareFiles;

  const isUnitTpl = !!(exportOpts && exportOpts.fromUnitTemplate);
  if (updTplBtn) updTplBtn.hidden = !isUnitTpl;
  if (updTplSub && isUnitTpl) {
    const curTplName = (typeof state !== 'undefined' && state.template && state.template.name) ? state.template.name : '';
    updTplSub.textContent = curTplName
      ? `Đang dùng mẫu: ${curTplName} — bấm để chọn file mẫu mới & xuất lại ngay`
      : 'Chọn file .xlsx mẫu mới của đơn vị & tự xuất lại ngay';
  }

  document.getElementById('smartExportModal')?.classList.add('open');
}

function closeSmartExportModal() {
  document.getElementById('smartExportModal')?.classList.remove('open');
}

async function runSmartExportAction(mode) {
  if (!pendingSmartExport) return;
  const { blob, filename, driveFolderKey } = pendingSmartExport;
  const resBox = document.getElementById('seResultBox');

  if (mode === 'download') {
    downloadBlobRaw(blob, filename);
    showToast(`Đã tải về máy: ${filename}`);
    closeSmartExportModal();
    return;
  }

  if (mode === 'share') {
    try {
      const f = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      await navigator.share({ title: filename, text: `Tệp xuất từ Hệ thống Quản trị Đội CHKN: ${filename}`, files: [f] });
      closeSmartExportModal();
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        downloadBlobRaw(blob, filename);
        showToast('Trình duyệt không hỗ trợ chia sẻ trực tiếp — đã tải file về máy.');
        closeSmartExportModal();
      }
    }
    return;
  }

  if (mode === 'drive') {
    if (!isDriveBridgeConfigured()) {
      closeSmartExportModal();
      switchTab('sync');
      return;
    }
    if (resBox) { resBox.style.display = 'block'; resBox.className = 'drive-status-banner'; resBox.textContent = '⏳ Đang lưu tệp lên Google Drive...'; }
    try {
      const b64 = await blobToBase64(blob);
      const res = await callDriveBridge('uploadExport', {
        folderKey: driveFolderKey,
        fileName: filename,
        mimeType: blob.type || 'application/octet-stream',
        base64: b64
      });
      if (resBox) {
        resBox.className = 'drive-status-banner ok';
        const safeUrl = /^https?:\/\//i.test(String(res && res.url || '').trim()) ? String(res.url).trim() : '';
        resBox.innerHTML = safeUrl
          ? `✅ <b>Đã lưu lên Google Drive!</b><br><a href="${esc(safeUrl)}" target="_blank" rel="noopener"><b>Mở file trên Drive ↗</b></a> · <button type="button" class="btn sm" data-url="${esc(safeUrl)}" onclick="navigator.clipboard?.writeText(this.dataset.url);showToast('Đã copy link Google Drive!')">📋 Copy link gửi Zalo</button>`
          : `✅ <b>Đã lưu lên Google Drive!</b>`;
      }
      showToast(`Đã lưu ${filename} lên Google Drive!`);
    } catch (err) {
      if (resBox) { resBox.className = 'drive-status-banner err'; resBox.textContent = '❌ Lỗi lưu Drive: ' + (err.message || err); }
    }
  }
}

/* ==========================================================================
   MÀN HÌNH TỔNG QUAN NHANH (TAB 0) & TÌM NHANH 360° (CTRL+K)
   ========================================================================== */
function getTodayDutyInfoForPerson(personName, personCode) {
  const dayRec = state.schedDays && state.schedDays[todayIso];
  if (!dayRec) return '';
  const targetMnv = personCode ? (typeof extractCleanMnv === 'function' ? extractCleanMnv(personCode) : String(personCode).trim().toUpperCase()) : '';
  const targetName = normVN(personName);
  const p = state.staff.find(x => {
    const xMnv = x.code ? (typeof extractCleanMnv === 'function' ? extractCleanMnv(x.code) : String(x.code).trim().toUpperCase()) : '';
    if (targetMnv && xMnv) return xMnv === targetMnv;
    return !!(targetName && normVN(x.name) === targetName);
  });
  if (!p) return '';
  if (p.team === 5) return 'Hành chính (HC)';
  const lv = typeof getLeaveOnDate === 'function' ? getLeaveOnDate(p.id, todayIso) : null;
  if (lv) return `Nghỉ (${lv.code})`;
  const pTeam = Number(p.team) || 0;
  const teamShort = typeof teamLabelText === 'function' ? teamLabelText(pTeam, true) : (pTeam ? `Tổ ${pTeam}` : 'Chưa xếp');
  const shDay = dayRec.shifts?.[0];
  const shNight = dayRec.shifts?.[1];
  if (shDay && (shDay.team + 1 === pTeam || (shDay.subs || []).some(s => s.rPid === p.id))) return `Ca Ngày · ${teamShort}`;
  if (shNight && (shNight.team + 1 === pTeam || (shNight.subs || []).some(s => s.rPid === p.id))) return `Ca Đêm · ${teamShort}`;
  if (Array.isArray(dayRec.teams) && dayRec.teams[2] != null && dayRec.teams[2] + 1 === pTeam) return `Ra ca · ${teamShort}`;
  return `Ngày nghỉ · ${teamShort}`;
}

function renderDashboardTab() {
  const dtStr = document.getElementById('dashTodayDateStr');
  if (dtStr) dtStr.textContent = fmtDMY(todayIso);

  // KPI 1: Quân số
  const activeSched = state.staff.filter(p => p.active).length;
  const staffNum = Math.max(records.length, activeSched);
  const elStaff = document.getElementById('dkpiStaff');
  const elStaffSub = document.getElementById('dkpiStaffSub');
  if (elStaff) elStaff.textContent = String(staffNum);
  if (elStaffSub) elStaffSub.textContent = `${records.length} hồ sơ ĐT · ${activeSched} quân số trực`;

  // KPI 2 & Thẻ Trực hôm nay
  const dayRec = state.schedDays && state.schedDays[todayIso];
  const elToday = document.getElementById('dkpiToday');
  const elTodaySub = document.getElementById('dkpiTodaySub');
  const bodyEl = document.getElementById('dashTodayBody');
  if (dayRec && dayRec.shifts && dayRec.shifts.length >= 2) {
    const dSh = dayRec.shifts[0], nSh = dayRec.shifts[1];
    const tDay = (dayRec.teams?.[0] ?? 0) + 1;
    const tNight = (dayRec.teams?.[1] ?? 1) + 1;
    const tRaca = (dayRec.teams?.[2] ?? 2) + 1;
    const tOff = (dayRec.teams?.[3] ?? 3) + 1;
    const e0 = getEffectiveShiftRoster(dayRec, 0), e1 = getEffectiveShiftRoster(dayRec, 1);
    const tLbl = tNum => (typeof teamLabelText === 'function' ? teamLabelText(tNum, true) : (tNum >= 1 && tNum <= 4 ? `Tổ ${tNum}` : (tNum === 5 ? 'HC' : 'Chưa xếp')));
    const roleLbl = p => (typeof formatStaffRoleBadge === 'function' ? formatStaffRoleBadge(p) : (GROUP_SHORT[p.group] || p.group || 'NV'));
    const showSt = !!(state.config && state.config.showStation);
    const fmtAtv = p => (p.atv ? ' <span class="m-atv">ATVSV</span>' : '');
    const renderStationSplit = (items, getSt, fmtItem, emptyMsg) => {
      if (!items.length) return `<span class="muted">${emptyMsg}</span>`;
      if (!showSt) return items.map(fmtItem).join(', ');
      const buckets = [
        { label: 'Trạm 1', list: items.filter(it => getSt(it) === 'Trạm 1') },
        { label: 'Trạm 2', list: items.filter(it => getSt(it) === 'Trạm 2') },
        { label: 'Chung', list: items.filter(it => getSt(it) !== 'Trạm 1' && getSt(it) !== 'Trạm 2') }
      ].filter(b => b.list.length > 0);
      return buckets.map(b => `<div><b>${b.label}:</b> ${b.list.map(fmtItem).join(', ')}</div>`).join('');
    };
    if (elToday) elToday.textContent = `Ngày ${e0.presentCount} · Đêm ${e1.presentCount}`;
    if (elTodaySub) elTodaySub.textContent = `Trực hôm nay (${fmtDM(todayIso)})`;
    if (bodyEl) {
      const renderShiftPreview = (eff) => {
        const mainIds = new Set(eff.mainMembers.map(m => m.id));
        const subSet = new Set(eff.subPersons.map(p => p.id));
        const merged = sortStaffByRank([...eff.mainMembers, ...eff.subPersons.filter(p => !mainIds.has(p.id))]);
        const getSt = p => (!mainIds.has(p.id) && eff.subStationMap && eff.subStationMap.has(p.id)) ? eff.subStationMap.get(p.id) : (p.station || '');
        return renderStationSplit(merged, getSt, p => {
          const rb = roleLbl(p);
          if (subSet.has(p.id) && !mainIds.has(p.id)) {
            return `<span class="sub-red">+ ${esc(staffDisplayName(p))} (${esc(rb)}, TC)${fmtAtv(p)}</span>`;
          }
          const absCode = eff.absentMap.get(p.id);
          if (absCode) return `<span style="text-decoration:line-through;color:var(--mu)">${esc(staffDisplayName(p))} (${esc(absCode)})</span>`;
          return `${esc(staffDisplayName(p))} <span class="muted small">(${esc(rb)})</span>${fmtAtv(p)}`;
        }, 'Chưa có danh sách trực');
      };
      const renderRestPreview = (teamNum) => {
        const info = typeof getRestTeamRoster === 'function'
          ? getRestTeamRoster(dayRec, teamNum)
          : { items: sortStaffByRank(activeMembersOfTeam(teamNum)).map(p => ({ person: p, leaveCode: getLeaveOnDate(p.id, todayIso)?.code || '', tcShifts: [] })) };
        return renderStationSplit(info.items, it => it.person.station || '', ({ person: p, leaveCode, tcShifts }) => {
          const rb = roleLbl(p);
          if (tcShifts && tcShifts.length) {
            return `<span class="pill teal">${esc(staffDisplayName(p))} (${esc(rb)}) → TC Ca ${esc(tcShifts.join('+'))}</span>`;
          }
          if (leaveCode) return `<span style="text-decoration:line-through;color:var(--mu)">${esc(staffDisplayName(p))} (${esc(leaveCode)})</span>`;
          return `${esc(staffDisplayName(p))} <span class="muted small">(${esc(rb)})</span>${fmtAtv(p)}`;
        }, 'Chưa có danh sách');
      };
      const combined = typeof getDayScheduleCombinedNotes === 'function'
        ? getDayScheduleCombinedNotes(dayRec)
        : { leaves: getDayLeaveNotes(todayIso), subs: [] };
      const noteParts = [
        ...combined.leaves.map(n => `<b>${esc(staffDisplayName(n.person))}</b> – ${esc(n.label)}${n.doc ? ` (${esc(n.doc)})` : ''}`),
        ...combined.subs.map(s => (typeof formatSubNoteText === 'function' ? esc(formatSubNoteText(s)) : '')).filter(Boolean)
      ];
      const noteBar = noteParts.length
        ? `<div class="small" style="margin-top:10px;padding:8px 11px;border-radius:var(--radius-sm);background:var(--sf-2);border-left:3px solid var(--warn)"><b>Ghi chú hôm nay (${noteParts.length}):</b> ${noteParts.join(' · ')}</div>`
        : '';
      bodyEl.innerHTML = `<div class="duty-today-grid">
        <div class="duty-slot day"><div class="duty-slot-h"><span>Ca Ngày (06h–18h) · ${esc(tLbl(tDay))}</span><span class="pill ${e0.presentCount < dSh.minH ? 'bad' : 'teal'}">${e0.presentCount}/${dSh.minH} người</span></div><div class="duty-slot-list">${renderShiftPreview(e0)}</div></div>
        <div class="duty-slot night"><div class="duty-slot-h"><span>Ca Đêm (18h–06h) · ${esc(tLbl(tNight))}</span><span class="pill ${e1.presentCount < nSh.minH ? 'bad' : 'teal'}">${e1.presentCount}/${nSh.minH} người</span></div><div class="duty-slot-list">${renderShiftPreview(e1)}</div></div>
        <div class="duty-slot raca"><div class="duty-slot-h"><span>Ra ca (06h) · ${esc(tLbl(tRaca))}</span></div><div class="duty-slot-list">${renderRestPreview(tRaca)}</div></div>
        <div class="duty-slot off"><div class="duty-slot-h"><span>Ngày nghỉ (NB) · ${esc(tLbl(tOff))}</span></div><div class="duty-slot-list">${renderRestPreview(tOff)}</div></div>
      </div>${noteBar}`;
    }
  } else {
    const schedKeys = Object.keys(state.schedDays || {}).sort();
    const hasAnySched = schedKeys.length > 0;
    const rangeHint = hasAnySched
      ? `Đang có ${schedKeys.length} ngày (${fmtDM(schedKeys[0])}–${fmtDM(schedKeys[schedKeys.length - 1])})`
      : 'Tổng 0 ngày đã lập';
    if (elToday) elToday.textContent = hasAnySched ? `${schedKeys.length} ngày` : 'Chưa có lịch';
    if (elTodaySub) elTodaySub.textContent = rangeHint;
    if (bodyEl) {
      bodyEl.innerHTML = `<div class="empty-state">
        <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-calendar"/></svg></div>
        <div class="empty-state-title">Chưa có lịch trực ngày hôm nay (${fmtDMY(todayIso)})</div>
        <div class="empty-state-desc">${hasAnySched ? `Lịch đang mở: <b>${fmtDMY(schedKeys[0])} – ${fmtDMY(schedKeys[schedKeys.length - 1])}</b>. Bấm nút bên dưới để xem hoặc tạo lịch tháng hiện tại.` : 'Khởi tạo lịch trực 4 Tổ hoặc nạp nhanh Đội mẫu 37 người để theo dõi quân số trực Ca Ngày, Ca Đêm và Ra ca ngay tại đây.'}</div>
        <div class="empty-state-act">
          <button type="button" class="btn primary sm" onclick="switchTab('sched')">Mở Lịch trực 4 Tổ</button>
          ${!state.staff.length ? `<button type="button" class="btn sm" onclick="loadSampleCHKN();showToast('Đã nạp Đội mẫu CHKN (37 nhân sự) & tạo lịch trực')">Nạp đội mẫu (37 người)</button>` : ''}
        </div>
      </div>`;
    }
  }

  // KPI 3 & Tóm tắt đào tạo
  let valCnt = 0, expCnt = 0, soonCnt = 0, unCnt = 0;
  records.forEach(r => {
    const st = summarizeTrainingStats(r);
    valCnt += st.valid;
    expCnt += st.expired;
    soonCnt += st.soon;
    unCnt += st.untrained;
  });
  const elAlert = document.getElementById('dkpiTrainAlert');
  const elAlertSub = document.getElementById('dkpiTrainSub');
  if (elAlert) elAlert.textContent = String(expCnt + soonCnt);
  if (elAlertSub) elAlertSub.textContent = `${expCnt} quá hạn · ${soonCnt} sắp hạn · ${unCnt} chưa học`;

  const sumBox = document.getElementById('dashTrainingSummary');
  if (sumBox) {
    if (!records.length) {
      sumBox.innerHTML = `<div class="empty-state" style="width:100%;padding:20px 14px">
        <div class="empty-state-title">Chưa nạp hồ sơ đào tạo</div>
        <div class="empty-state-desc">Nạp danh sách Word / Excel ở Tab 5 để tự động theo dõi hạn huấn luyện của 12 chuyên đề.</div>
        <div class="empty-state-act"><button type="button" class="btn sm teal" onclick="switchTab('search')">Nạp hồ sơ tại Tab 5</button></div>
      </div>`;
    } else {
      sumBox.innerHTML = subjectCatalog.map(s => {
        let tr = 0, req = 0, ex = 0;
        records.forEach(r => {
          const ev = evaluateTrainingItem((r.trainings || []).find(t => t.stt === s.stt));
          if (ev.status !== 'na') req++;
          if (ev.trained) tr++;
          if (ev.status === 'expired') ex++;
        });
        return `<button type="button" class="f-pill" onclick="switchTab('search');filterHrBySubject(${s.stt})" title="${esc(s.name)}">${s.stt}. ${esc(shortSubjectLabel(s.name, s.stt))}: <b>${tr}</b>/${req}${ex ? ` · <span style="color:var(--bad);font-weight:700">${ex} hạn</span>` : ''}</button>`;
      }).join('');
    }
  }

  renderPcQuickStartGuide();
  renderDashboardActivityFeed();
  renderDashboardDonutChart({ valid: valCnt, soon: soonCnt, expired: expCnt, untrained: unCnt });
  renderDashboardTeamCompare();
  renderDashboardHeatmap();
  updateSidebarStepperState();
  updateDriveBadgesUi();
  updateInboxBadges();
}

/* ==========================================================================
   SIDEBAR SAAS THU GỌN (PHƯƠNG ÁN B) & STEPPER TRẠNG THÁI BƯỚC 1→4
   ========================================================================== */
function toggleDesktopSidebar() {
  const collapsed = document.body.classList.toggle('sb-collapsed');
  try { localStorage.setItem('chkn_sb_collapsed', collapsed ? '1' : '0'); } catch (_) {}
  const btn = document.getElementById('btnToggleSidebar');
  if (btn) btn.setAttribute('aria-expanded', String(!collapsed));
}

function initDesktopSidebar() {
  let collapsed = false;
  try { collapsed = localStorage.getItem('chkn_sb_collapsed') === '1'; } catch (_) {}
  document.body.classList.toggle('sb-collapsed', collapsed);
  const btn = document.getElementById('btnToggleSidebar');
  if (btn) btn.setAttribute('aria-expanded', String(!collapsed));
}

function updateSidebarStepperState() {
  const hasStaff = Array.isArray(state.staff) && state.staff.filter(p => p.active).length > 0;
  const hasSched = state.schedDays && Object.keys(state.schedDays).length > 0;
  const hasRecords = Array.isArray(records) && records.length > 0;
  const hasEquip = typeof equipItems !== 'undefined' && Array.isArray(equipItems) && equipItems.length > 0;
  let hasAnnual = false;
  try {
    const rawA = localStorage.getItem('chkn.annual_ledger.v1');
    if (rawA) {
      const parsedA = JSON.parse(rawA);
      hasAnnual = !!(parsedA && (Object.keys(parsedA.leavesByYear || {}).length || Object.keys(parsedA.otByYear || {}).length || (parsedA.leaves || []).length || (parsedA.ot || []).length));
    }
  } catch (_) {}
  const mapDone = { hr: hasStaff, sched: hasSched, att: hasSched && hasStaff, search: hasRecords, equip: hasEquip, annual: hasAnnual };
  document.querySelectorAll('nav.tabs button[role="tab"]').forEach(btn => {
    const t = btn.dataset.tab;
    if (Object.prototype.hasOwnProperty.call(mapDone, t)) {
      btn.classList.toggle('step-done', !!mapDone[t]);
    }
  });
}

const PC_QS_HIDE_KEY = 'chkn_hide_pc_qs_v1';

function togglePcQuickStartGuide(show) {
  try { localStorage.setItem(PC_QS_HIDE_KEY, show ? '0' : '1'); } catch (_) {}
  const card = document.getElementById('pcQuickStartCard');
  if (card) card.hidden = !show;
  if (show) renderPcQuickStartGuide(true);
}

function openPcQuickStartGuide(forceShow = false) {
  if (forceShow) {
    togglePcQuickStartGuide(true);
    const card = document.getElementById('pcQuickStartCard');
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } else {
    renderPcQuickStartGuide(false);
  }
}

function renderPcQuickStartGuide(forceVisible = false) {
  const card = document.getElementById('pcQuickStartCard');
  const grid = document.getElementById('pcQuickStartSteps');
  if (!card || !grid) return;

  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const hasStaff = Array.isArray(state.staff) && state.staff.filter(p => p.active).length > 0;
  const hasSched = state.schedDays && Object.keys(state.schedDays).length > 0;
  const hasDrive = typeof isDriveBridgeConfigured === 'function' && isDriveBridgeConfigured();

  let hiddenByUser = false;
  try { hiddenByUser = localStorage.getItem(PC_QS_HIDE_KEY) === '1'; } catch (_) {}

  const shouldShow = forceVisible || (!isMobile && !hiddenByUser);
  card.hidden = !shouldShow;
  if (!shouldShow) return;

  const steps = [
    {
      num: '1',
      done: hasStaff && hasSched,
      title: 'Chuẩn bị nhân sự & Lịch trực',
      desc: hasStaff
        ? `Đang có ${state.staff.filter(p => p.active).length} nhân sự trực${hasSched ? ` · ${Object.keys(state.schedDays).length} ngày lịch.` : ' — bấm để chia lịch.'}`
        : 'Thêm quân số ở mục 1 hoặc nạp file Excel bất kỳ để app tự nhận diện.',
      cta: hasStaff ? (hasSched ? 'Mở Lịch trực' : 'Chia lịch 4 Tổ') : 'Nạp file / Danh sách',
      action: hasStaff ? "switchTab('sched')" : "openUniversalIntakeModal()"
    },
    {
      num: '2',
      done: false,
      title: 'Nạp giấy tờ 1 cửa (OCR tự động)',
      desc: 'Kéo thả Quyết định, Giấy nghỉ phép, bảng Excel/Word hoặc danh sách xe — app tự phân loại và lưu.',
      cta: 'Mở Nạp file',
      action: 'openUniversalIntakeModal()'
    },
    {
      num: '3',
      done: hasDrive,
      title: 'Kiểm tra kết quả & Đồng bộ Drive',
      desc: hasDrive
        ? 'Đã kết nối Google Drive — xem lại mọi thao tác ở khung “Ứng dụng đã làm được gì” bên dưới.'
        : 'Kết nối Google Drive ở Lưu trữ & Bảo mật (Tab 9) để tự sao lưu và đồng bộ giữa PC với điện thoại.',
      cta: hasDrive ? 'Đồng bộ ngay' : 'Kết nối Drive',
      action: hasDrive ? 'quickDriveSyncAction()' : "switchTab('sync')"
    }
  ];

  grid.innerHTML = steps.map(s => `
    <div class="pc-qs-step${s.done ? ' done' : ''}">
      <div class="pc-qs-step-h">
        <span class="pc-qs-num">${s.done ? '✓' : s.num}</span>
        <span>${esc(s.title)}</span>
      </div>
      <div class="pc-qs-desc">${esc(s.desc)}</div>
      <button type="button" class="btn sm${s.done ? '' : ' primary'}" style="align-self:flex-start" onclick="${s.action}">${esc(s.cta)}</button>
    </div>
  `).join('');
}

function fmtActivityTimeShort(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())} · ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

async function handleDashUndoIntake(logId) {
  if (typeof undoAutoIntakeLogEntry !== 'function') return;
  const res = await undoAutoIntakeLogEntry(logId);
  if (res && res.ok) {
    if (typeof showToast === 'function') showToast('↩️ Đã hoàn tác thao tác tự động vừa chọn!');
    renderDashboardActivityFeed();
  } else if (typeof showToast === 'function') {
    showToast('Không thể hoàn tác mục này (có thể đã hoàn tác trước đó).', 'warn');
  }
}

function renderDashboardActivityFeed() {
  const box = document.getElementById('dashActivityFeedList');
  if (!box) return;
  const items = [];

  // 1. Nhật ký tự động ghi (Cổng Nạp 360° / OCR)
  try {
    if (typeof loadAutoIntakeLogs === 'function') {
      const autoLogs = loadAutoIntakeLogs();
      if (Array.isArray(autoLogs)) {
        autoLogs.slice(0, 4).forEach(entry => {
          if (!entry) return;
          const ts = entry.timestamp || entry.at || entry.ts || entry.createdAt || '';
          const fname = entry.fileName || entry.title || 'Tệp đã nạp';
          const summary = entry.summary || entry.actionLabel || (entry.kind ? `Đã xử lý loại ${entry.kind}` : 'Đã ghi dữ liệu tự động');
          const canUndo = !entry.undone && !!entry.delta && !!entry.id;
          items.push({
            sortTs: ts ? new Date(ts).getTime() || 0 : 0,
            dot: entry.undone ? 'warn' : 'ok',
            title: `${entry.undone ? '[Đã hoàn tác] ' : ''}${fname}`,
            meta: `${summary}${ts ? ` · ${fmtActivityTimeShort(ts)}` : ''}`,
            undoId: canUndo ? entry.id : ''
          });
        });
      }
    }
  } catch (_) {}

  // 2. Lịch sử cập nhật đào tạo gần nhất
  try {
    const rawH = localStorage.getItem('chkn_training_history_v1');
    if (rawH) {
      const hList = JSON.parse(rawH);
      if (Array.isArray(hList)) {
        hList.slice(0, 3).forEach(h => {
          if (!h) return;
          const ts = h.timestamp || h.at || h.createdAt || '';
          const cnt = Array.isArray(h.entries)
            ? h.entries.length
            : (Array.isArray(h.changes) ? h.changes.length : (Number(h.count) || 0));
          const title = h.title || h.sourceLabel || [h.source, h.subjectName].filter(Boolean).join(' — ') || 'Cập nhật kết quả đào tạo';
          items.push({
            sortTs: ts ? new Date(ts).getTime() || 0 : 0,
            dot: 'teal',
            title,
            meta: `${cnt ? `${cnt} thay đổi` : 'Đã cập nhật hồ sơ'}${ts ? ` · ${fmtActivityTimeShort(ts)}` : ''}`,
            undoId: ''
          });
        });
      }
    }
  } catch (_) {}

  // 3. Trạng thái đồng bộ Google Drive gần nhất
  if (typeof driveCfg !== 'undefined' && driveCfg && (driveCfg.lastSyncAtIso || driveCfg.lastSyncAt)) {
    const rawTs = driveCfg.lastSyncAtIso || driveCfg.lastSyncAt;
    let sortTs = new Date(rawTs).getTime();
    let metaLabel = '';
    if (Number.isNaN(sortTs) || !sortTs) {
      const hm = /^(\d{1,2}):(\d{2})/.exec(String(driveCfg.lastSyncAt || '').trim());
      if (hm) {
        const now = new Date();
        now.setHours(+hm[1], +hm[2], 0, 0);
        sortTs = now.getTime();
        metaLabel = String(driveCfg.lastSyncAt);
      } else {
        sortTs = 0;
        metaLabel = String(rawTs);
      }
    } else {
      metaLabel = fmtActivityTimeShort(rawTs);
    }
    items.push({
      sortTs: sortTs || 0,
      dot: 'ok',
      title: 'Đồng bộ Google Drive thành công',
      meta: `Lần gần nhất: ${metaLabel}`,
      undoId: ''
    });
  }

  items.sort((a, b) => (b.sortTs || 0) - (a.sortTs || 0));
  const top = items.slice(0, 5);

  if (!top.length) {
    box.innerHTML = `<div class="empty-state" style="padding:18px 14px">
      <div class="empty-state-title">Chưa có hoạt động nào được ghi lại</div>
      <div class="empty-state-desc">Khi bạn nạp file, quét Quyết định OCR, cập nhật đào tạo hoặc đồng bộ Drive, ứng dụng sẽ liệt kê rõ ràng từng việc đã làm tại đây (kèm nút Hoàn tác nếu cần).</div>
    </div>`;
    return;
  }

  box.innerHTML = top.map(it => `
    <div class="pc-act-item">
      <div class="pc-act-left">
        <span class="pc-act-dot ${it.dot}"></span>
        <div class="pc-act-body">
          <div class="pc-act-title">${esc(it.title)}</div>
          <div class="pc-act-meta">${esc(it.meta)}</div>
        </div>
      </div>
      ${it.undoId ? `<button type="button" class="btn sm ghost" data-logid="${esc(it.undoId)}" onclick="handleDashUndoIntake(this.dataset.logid)">↩ Hoàn tác</button>` : ''}
    </div>
  `).join('');
}

function focusSchedSearchForPerson(name) {
  closeQuickSearchModal();
  switchTab('sched');
  const inp = document.getElementById('inpFindInSched');
  if (inp) inp.value = name || '';
  if (typeof uiState !== 'undefined') uiState.schedFind = name || '';
  if (typeof renderScheduleTab === 'function') renderScheduleTab();
}

/* ==========================================================================
   BIỂU ĐỒ DONUT SVG, SO SÁNH 4 TỔ & BẢN ĐỒ NHIỆT ĐÀO TẠO 37×12
   ========================================================================== */
function renderDashboardDonutChart(totals) {
  const box = document.getElementById('dashDonutBox');
  if (!box) return;
  const totalReq = (totals.valid || 0) + (totals.soon || 0) + (totals.expired || 0) + (totals.untrained || 0);
  if (!records.length || totalReq === 0) {
    box.innerHTML = `<div class="empty-state" style="padding:22px 14px">
      <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-shield"/></svg></div>
      <div class="empty-state-title">Chưa có số liệu tuân thủ đào tạo</div>
      <div class="empty-state-desc">Nạp danh sách ở Tab 5 hoặc đồng bộ từ Tab 1 để phân tích tỷ lệ Còn hạn, Sắp hạn và Quá hạn.</div>
    </div>`;
    return;
  }
  const passPct = Math.round(((totals.valid + totals.soon) / totalReq) * 100);
  const R = 58, C = 2 * Math.PI * R;
  const segs = [
    { key: 'valid', lbl: 'Còn hạn', val: totals.valid, color: '#16a34a' },
    { key: 'soon', lbl: 'Sắp hết hạn', val: totals.soon, color: '#f59e0b' },
    { key: 'expired', lbl: 'Quá hạn', val: totals.expired, color: '#dc2626' },
    { key: 'untrained', lbl: 'Chưa đào tạo', val: totals.untrained, color: '#94a3b8' }
  ];
  let offset = 0;
  const circles = segs.filter(s => s.val > 0).map(s => {
    const frac = s.val / totalReq;
    const len = frac * C;
    const dash = `${len.toFixed(2)} ${(C - len).toFixed(2)}`;
    const el = `<circle cx="77" cy="77" r="${R}" fill="none" stroke="${s.color}" stroke-width="18" stroke-dasharray="${dash}" stroke-dashoffset="${(-offset).toFixed(2)}"><title>${s.lbl}: ${s.val} lượt (${Math.round(frac * 100)}%)</title></circle>`;
    offset += len;
    return el;
  }).join('');

  const legendHtml = segs.map(s => {
    const p = Math.round((s.val / totalReq) * 100);
    return `<button type="button" class="donut-leg-btn" onclick="switchTab('search');filterHrByStatus('${s.key}')">
      <span class="donut-leg-left"><span class="donut-dot" style="background:${s.color}"></span>${s.lbl}</span>
      <span class="donut-leg-val">${s.val} <span class="muted small" style="font-weight:500">(${p}%)</span></span>
    </button>`;
  }).join('');

  box.innerHTML = `<div class="donut-layout">
    <div class="donut-box">
      <svg class="donut-svg" viewBox="0 0 154 154" aria-label="Biểu đồ tỷ lệ tuân thủ đào tạo">
        <circle cx="77" cy="77" r="${R}" fill="none" stroke="var(--sf-3)" stroke-width="18"></circle>
        ${circles}
      </svg>
      <div class="donut-center">
        <span class="dc-pct">${passPct}%</span>
        <span class="dc-lbl">Đạt yêu cầu</span>
      </div>
    </div>
    <div class="donut-legend">${legendHtml}</div>
  </div>`;
}

function renderDashboardTeamCompare() {
  const box = document.getElementById('dashTeamBarsBox');
  if (!box) return;
  const teams = [
    { num: 1, name: 'Tổ 1', cls: 't1', color: 'var(--t1)' },
    { num: 2, name: 'Tổ 2', cls: 't2', color: 'var(--t2)' },
    { num: 3, name: 'Tổ 3', cls: 't3', color: 'var(--t3)' },
    { num: 4, name: 'Tổ 4', cls: 't4', color: 'var(--t4)' },
    { num: 5, name: 'Hành chính', cls: 't5', color: 'var(--t5)' }
  ];
  let evByPid = new Map();
  try {
    if (typeof collectScheduleStatsAndWarnings === 'function' && state.schedDays && Object.keys(state.schedDays).length) {
      evByPid = collectScheduleStatsAndWarnings().evByPid || new Map();
    }
  } catch (_) {}

  const activeStaff = (state.staff || []).filter(p => p.active);
  if (!activeStaff.length && !records.length) {
    box.innerHTML = `<div class="empty-state" style="padding:22px 14px">
      <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-users"/></svg></div>
      <div class="empty-state-title">Chưa có dữ liệu 4 Tổ trực</div>
      <div class="empty-state-desc">Thêm nhân sự tại Tab 1 để so sánh quân số, tỷ lệ đào tạo và lượt tăng cường giữa các Tổ.</div>
    </div>`;
    return;
  }

  // Gom staff & records theo teamNum trong 1 lượt duyệt duy nhất
  const staffByTeam = new Map();
  for (const p of activeStaff) {
    const tn = Number(p.team) || 0;
    let bucket = staffByTeam.get(tn);
    if (!bucket) { bucket = []; staffByTeam.set(tn, bucket); }
    bucket.push(p);
  }
  const recsByTeam = new Map();
  for (const r of records) {
    const m = typeof enrichRecordWithStaffMeta === 'function' ? enrichRecordWithStaffMeta(r) : { teamNum: 0 };
    const tn = Number(m.teamNum) || 0;
    let bucket = recsByTeam.get(tn);
    if (!bucket) { bucket = []; recsByTeam.set(tn, bucket); }
    bucket.push(r);
  }

  const rowsHtml = teams.map(tm => {
    const members = staffByTeam.get(tm.num) || [];
    const tcCount = members.reduce((acc, p) => acc + (evByPid.get(p.id)?.length || 0), 0);
    const recMembers = recsByTeam.get(tm.num) || [];
    let pass = 0, req = 0, exp = 0;
    recMembers.forEach(r => {
      const st = summarizeTrainingStats(r);
      pass += st.valid + st.soon;
      req += st.valid + st.soon + st.expired + st.untrained;
      exp += st.expired;
    });
    const pct = req > 0 ? Math.round((pass / req) * 100) : (members.length ? 100 : 0);
    const countShown = Math.max(members.length, recMembers.length);
    return `<div class="team-bar-row">
      <div class="team-bar-meta">
        <span class="row center" style="gap:6px">
          <span class="team-chip ${tm.cls}">${tm.name}</span>
          <span class="muted"><b>${countShown}</b> người${tcCount ? ` · <b>${tcCount}</b> ca TC` : ''}${exp ? ` · <span style="color:var(--err);font-weight:700">${exp} quá hạn</span>` : ''}</span>
        </span>
        <strong style="color:${tm.color};font-variant-numeric:tabular-nums">${req > 0 ? `${pct}% ĐT` : `${countShown} NV`}</strong>
      </div>
      <div class="team-bar-track">
        <div class="team-bar-fill" style="width:${req > 0 ? pct : (countShown ? Math.min(100, countShown * 10) : 0)}%;background:${tm.color}"></div>
      </div>
    </div>`;
  }).join('');

  box.innerHTML = `<div class="team-bar-list">${rowsHtml}</div>`;
}

function renderDashboardHeatmap() {
  const wrap = document.getElementById('dashHeatmapWrap');
  if (!wrap) return;
  if (!records.length || !subjectCatalog.length) {
    wrap.innerHTML = `<div class="empty-state" style="border:0;border-radius:0">
      <div class="empty-state-title">Chưa có dữ liệu Bản đồ nhiệt Đào tạo</div>
      <div class="empty-state-desc">Khi nạp hồ sơ nhân sự ở Tab 5, ma trận trạng thái toàn đội × 12 chuyên đề sẽ hiển thị trực quan tại đây.</div>
    </div>`;
    return;
  }
  const teamFilter = document.getElementById('selDashHmTeam')?.value || 'all';
  const list = records.filter(r => {
    if (teamFilter === 'all') return true;
    const m = typeof enrichRecordWithStaffMeta === 'function' ? enrichRecordWithStaffMeta(r) : { teamNum: 0 };
    return String(m.teamNum) === String(teamFilter);
  });
  if (!list.length) {
    wrap.innerHTML = '<div class="small muted" style="padding:18px;text-align:center">Không có nhân sự thuộc Tổ đang chọn.</div>';
    return;
  }

  const headCols = subjectCatalog.map(s =>
    `<th title="${esc(s.stt + '. ' + s.name)}">M${s.stt}</th>`
  ).join('');

  const bodyRows = list.map(rawRec => {
    const r = ensureRecordShape(rawRec);
    const meta = typeof enrichRecordWithStaffMeta === 'function' ? enrichRecordWithStaffMeta(r) : { teamNum: 0, toTruc: '' };
    const tCls = meta.teamNum >= 1 && meta.teamNum <= 5 ? `t${meta.teamNum}` : 't0';
    const trMap = new Map((r.trainings || []).map(t => [Number(t.stt), t]));
    const cells = subjectCatalog.map(s => {
      const t = trMap.get(Number(s.stt)) || { stt: s.stt, chuyenDe: s.name, namHoc: '', daoTaoLai: '', canCu: '' };
      const ev = evaluateTrainingItem(t);
      const stLbl = ev.status === 'valid' ? 'Còn hạn' : ev.status === 'soon' ? 'Sắp hết hạn' : ev.status === 'expired' ? 'QUÁ HẠN' : ev.status === 'na' ? 'Miễn / K.YC' : 'Chưa đào tạo';
      const sym = ev.status === 'valid' ? '✓' : ev.status === 'soon' ? '!' : ev.status === 'expired' ? '✕' : ev.status === 'na' ? '–' : '·';
      const tip = `${r.hoTen} · ${s.stt}. ${s.name} — ${stLbl}${t.daoTaoLai ? ` (Hạn: ${t.daoTaoLai})` : ''}`;
      return `<td><button type="button" class="hm-cell ${ev.status}" data-mnv="${esc(r.mnv)}" title="${esc(tip)}" onclick="openEditModal(this.dataset.mnv)">${sym}</button></td>`;
    }).join('');
    return `<tr>
      <td class="hm-sticky" title="${esc(r.hoTen)} (${esc(meta.toTruc || 'Chưa phân tổ')})">
        <span class="donut-dot" style="display:inline-block;margin-right:6px;background:var(--${tCls === 't0' ? 't5' : tCls})"></span><b>${esc(r.hoTen || '')}</b>
      </td>
      ${cells}
    </tr>`;
  }).join('');

  wrap.innerHTML = `<table class="hm-table"><thead><tr><th class="hm-sticky">CBCNV (${list.length})</th>${headCols}</tr></thead><tbody>${bodyRows}</tbody></table>`;
}

function openQuickSearchModal() {
  const bd = document.getElementById('quickSearchModal');
  if (!bd) return;
  bd.classList.add('open');
  const inp = document.getElementById('inpQuickSearch');
  if (inp) { inp.value = ''; setTimeout(() => inp.focus(), 40); }
  renderQuickSearchResults();
}

function closeQuickSearchModal() {
  document.getElementById('quickSearchModal')?.classList.remove('open');
}

function renderQuickSearchResults() {
  const box = document.getElementById('qsResultsBox');
  if (!box) return;
  const q = norm(document.getElementById('inpQuickSearch')?.value || '');
  const cleanCodeKey = raw => {
    const s = String(raw || '').trim();
    if (!s) return '';
    return typeof extractCleanMnv === 'function' ? extractCleanMnv(s) : s.toUpperCase();
  };

  // Kết hợp danh sách từ records (Hồ sơ) + state.staff (Lịch trực) — ưu tiên Mã NV, fallback normVN giữ dấu để không gộp nhầm 2 người khác dấu
  const unified = new Map();
  const byNameKey = new Map();
  for (const r of records) {
    const mnvK = cleanCodeKey(r.mnv);
    const nameK = normVN(r.hoTen);
    const key = mnvK ? `m:${mnvK}` : (nameK ? `n:${nameK}` : `r:${String(r.mnv || Math.random())}`);
    const obj = { rec: r, staff: null };
    unified.set(key, obj);
    if (nameK && !byNameKey.has(nameK)) byNameKey.set(nameK, obj);
  }
  for (const p of state.staff) {
    const mnvK = cleanCodeKey(p.code);
    const nameK = normVN(p.name);
    if (mnvK && unified.has(`m:${mnvK}`)) {
      unified.get(`m:${mnvK}`).staff = p;
    } else if (!mnvK && nameK && byNameKey.has(nameK) && !byNameKey.get(nameK).staff) {
      byNameKey.get(nameK).staff = p;
    } else {
      const key = mnvK ? `m:${mnvK}` : (nameK ? `n:${nameK}` : `s:${p.id}`);
      if (unified.has(key) && !unified.get(key).staff) unified.get(key).staff = p;
      else unified.set(key || `s:${p.id}`, { rec: null, staff: p });
    }
  }

  const hits = [];
  for (const item of unified.values()) {
    const r = item.rec, p = item.staff;
    const name = r?.hoTen || p?.name || '';
    const mnv = r?.mnv || p?.code || '';
    const title = r?.chucVu || p?.title || '';
    const team = r?.toTruc || (p?.team === 5 ? 'Hành chính' : (p?.team ? `Tổ ${p.team}` : ''));
    const sdt = r?.sdt || '';
    const trText = r ? (r.trainings || []).filter(t => evaluateTrainingItem(t).trained).map(t => `${t.chuyenDe} ${shortSubjectLabel(t.chuyenDe, t.stt)}`).join(' ') : '';
    const hay = norm(`${name} ${mnv} ${title} ${team} ${sdt} ${r?.cccd || ''} ${trText}`);
    if (!q || hay.includes(q)) hits.push({ r, p, name, mnv, title, team, sdt });
  }

  if (!hits.length) {
    box.innerHTML = `<div class="empty-state" style="padding:22px 14px">
      <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-search"/></svg></div>
      <div class="empty-state-title">${q ? 'Không tìm thấy kết quả phù hợp' : 'Chưa có dữ liệu nhân sự'}</div>
      <div class="empty-state-desc">${q ? 'Hãy thử gõ tên khác, mã nhân viên, số điện thoại hoặc tên chuyên đề đào tạo.' : 'Nạp danh sách nhân sự tại Tab 1 hoặc Tab 5 để tra cứu nhanh 360°.'}</div>
    </div>`;
    return;
  }

  box.innerHTML = hits.slice(0, 15).map(({ r, p, name, mnv, title, team, sdt }) => {
    const todayDuty = getTodayDutyInfoForPerson(name, mnv);
    const st = r ? summarizeTrainingStats(r) : null;
    const av = r?.avatar && r.avatar.startsWith('data:image/') ? `<img class="hr-mini-avatar" src="${esc(r.avatar)}" alt="" />` : '';
    return `<div class="qs-card">
      <div class="qs-card-top">
        <div class="hr-person-cell">
          ${av}
          <div>
            <b>${esc(name)}</b> ${mnv ? `<span class="mono small muted">(${esc(mnv)})</span>` : ''}
            <div class="small muted">${esc(title)}${team ? ` · <b>${esc(team)}</b>` : ''}${p?.station ? ` · ${esc(p.station)}` : ''}</div>
          </div>
        </div>
        <div class="row center" style="gap:6px">
          ${sdt ? `<a class="qs-call-btn" href="tel:${esc(sdt.replace(/\s+/g,''))}"><svg class="ico ico-sm" aria-hidden="true"><use href="#i-phone"/></svg>${esc(sdt)}</a>` : ''}
          ${todayDuty ? `<span class="pill teal">${esc(todayDuty)}</span>` : ''}
        </div>
      </div>
      ${st ? `<div class="row center between" style="flex-wrap:wrap;gap:6px">
        <div class="row center" style="gap:4px">
          <span class="pill valid">Đã học ${st.trained}/${st.required} môn</span>
          ${st.expired ? `<span class="pill expired">${st.expired} quá hạn</span>` : ''}
          ${st.untrained ? `<span class="pill none">${st.untrained} chưa học</span>` : ''}
        </div>
        <div class="row center" style="gap:6px">
          ${r ? `<button type="button" class="btn sm" data-mnv="${esc(r.mnv)}" onclick="closeQuickSearchModal();switchTab('search');openEditModal(this.dataset.mnv)">Mở hồ sơ ĐT</button>` : ''}
          ${p ? `<button type="button" class="btn sm ghost" data-nm="${esc(name)}" onclick="focusSchedSearchForPerson(this.dataset.nm)">Xem lịch trực</button>` : ''}
        </div>
      </div>` : ''}
    </div>`;
  }).join('') + (hits.length > 15 ? `<div class="small muted" style="text-align:center">Còn ${hits.length - 15} kết quả nữa — hãy gõ cụ thể hơn.</div>` : '');
}

function toggleMoreMenu(e) {
  if (e) e.stopPropagation();
  const pop = document.getElementById('moreMenuPop');
  if (pop) pop.hidden = !pop.hidden;
}
function closeMoreMenu() {
  const pop = document.getElementById('moreMenuPop');
  if (pop) pop.hidden = true;
}
function openMobileMoreSheet() { document.getElementById('mobileMoreSheet')?.classList.add('open'); }
function closeMobileMoreSheet() { document.getElementById('mobileMoreSheet')?.classList.remove('open'); }

function closeAllOpenModalsOnEscape() {
  // Đóng đúng 1 lớp hộp thoại trên cùng (top-most) mỗi lần nhấn Escape (theo z-index / thứ tự DOM trong index.html)
  const isOpenClass = id => document.getElementById(id)?.classList.contains('open');
  const isOpenDisplay = id => {
    const el = document.getElementById(id);
    return !!(el && el.style.display && el.style.display !== 'none');
  };
  const stack = [
    [() => isOpenClass('syncHealthModal'), () => document.getElementById('syncHealthModal')?.classList.remove('open')],
    [() => isOpenClass('ocrVerifyPageModal'), () => typeof closeOcrPageVerifyModal === 'function' && closeOcrPageVerifyModal()],
    [() => isOpenClass('autoIntakeLogModal'), () => typeof closeAutoIntakeLogModal === 'function' && closeAutoIntakeLogModal()],
    [() => isOpenClass('universalIntakeModal'), () => typeof closeUniversalIntakeModal === 'function' && closeUniversalIntakeModal()],
    [() => isOpenClass('mobileMoreSheet'), () => closeMobileMoreSheet()],
    [() => isOpenClass('driveConflictModal'), () => document.getElementById('driveConflictModal')?.classList.remove('open')],
    [() => isOpenClass('bulkAvatarModal'), () => document.getElementById('bulkAvatarModal')?.classList.remove('open')],
    [() => isOpenClass('equipEditModal'), () => document.getElementById('equipEditModal')?.classList.remove('open')],
    [() => isOpenClass('teamAdminModal'), () => document.getElementById('teamAdminModal')?.classList.remove('open')],
    [() => isOpenClass('staffSwapModal'), () => typeof closeStaffSwapModal === 'function' && closeStaffSwapModal()],
    [() => isOpenClass('staffEditModal'), () => typeof closeStaffEditModal === 'function' && closeStaffEditModal()],
    [() => isOpenClass('smartExportModal'), () => closeSmartExportModal()],
    [() => isOpenClass('trainingHistoryModal'), () => typeof closeTrainingHistoryModal === 'function' && closeTrainingHistoryModal()],
    [() => isOpenClass('inboxModal'), () => typeof closeInboxModal === 'function' && closeInboxModal()],
    [() => isOpenClass('quickSearchModal'), () => closeQuickSearchModal()],
    [() => isOpenDisplay('ocrRawModal'), () => { const rawM = document.getElementById('ocrRawModal'); if (rawM) rawM.style.display = 'none'; }],
    [() => isOpenDisplay('editModal'), () => { if (typeof closeEditModal === 'function') closeEditModal(); else { const em = document.getElementById('editModal'); if (em) em.style.display = 'none'; } }],
    [() => { const mw = document.getElementById('modalWrap'); return !!(mw && !mw.hidden); }, () => typeof closeModal === 'function' && closeModal()],
    [() => { const pop = document.getElementById('moreMenuPop'); return !!(pop && !pop.hidden); }, () => closeMoreMenu()]
  ];
  for (const [isOpen, closeFn] of stack) {
    if (isOpen()) { closeFn(); return true; }
  }
  return false;
}

document.addEventListener('click', e => {
  const pop = document.getElementById('moreMenuPop');
  if (pop && !pop.hidden && !e.target.closest('.more-wrap')) pop.hidden = true;
});

document.addEventListener('keydown', e => {
  if (e.isComposing) return;
  const tgt = e.target;
  const isTyping = !!(tgt && (tgt.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/i.test(tgt.tagName || '')));
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openQuickSearchModal();
  } else if (e.key === 'Escape') {
    closeAllOpenModalsOnEscape();
  } else if (e.altKey && !e.ctrlKey && !e.metaKey && !isTyping && /^[0-9]$/.test(e.key)) {
    // Khớp nhãn sidebar trong index.html: Alt+0=dash, 1=hr, 2=sched, 3=att, 4=exp, 5=search, 6=ocr, 7=batch, 8=radar, 9=sync (Alt+P=annual, Alt+E=equip)
    const tabMap = ['dash', 'hr', 'sched', 'att', 'exp', 'search', 'ocr', 'batch', 'radar', 'sync'];
    const target = tabMap[Number(e.key)];
    if (target) { e.preventDefault(); switchTab(target); }
  } else if (e.altKey && !e.ctrlKey && !e.metaKey && !isTyping) {
    const k = e.key.toLowerCase();
    if (k === 'e') { e.preventDefault(); switchTab('equip'); }
    else if (k === 'p') { e.preventDefault(); switchTab('annual'); }
  }
});

// PWA Install Prompt & Service Worker Registration (chỉ chạy trên HTTPS/HTTP)
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPwaPrompt = e;
  const btn = document.getElementById('btnInstallPwa');
  if (btn) btn.hidden = false;
});
async function triggerPwaInstall() {
  closeMoreMenu();
  if (!deferredPwaPrompt) return;
  deferredPwaPrompt.prompt();
  try { await deferredPwaPrompt.userChoice; } catch (_) {}
  deferredPwaPrompt = null;
  const btn = document.getElementById('btnInstallPwa');
  if (btn) btn.hidden = true;
}
const APP_VERSION = '3.7.3';
const APP_BUILD = '2026-12-30.1';
const PWA_INDEX_SIG_KEY = 'chkn_pwa_index_sig_v1';
const isHttpHosted = typeof location !== 'undefined' && /^https?:/i.test(location.protocol || '');
let swRegistration = null;
let pendingWaitingWorker = null;
let updateAvailableInfo = null;
let updateDismissedKey = '';
let userTriggeredUpdate = false;
let isApplyingUpdate = false;
let hasReloadedForUpdate = false;
let lastUpdateCheckAt = 0;

function syncVersionBadges() {
  const bdg = document.getElementById('appVersionBadge');
  if (bdg) bdg.textContent = `Phiên bản: v${APP_VERSION}`;
  const sub = document.getElementById('mobileUpdSub');
  if (sub && !updateAvailableInfo) sub.textContent = `Phiên bản v${APP_VERSION}`;
}

function showUpdateBanner() {
  const banner = document.getElementById('pwaUpdateBanner');
  if (!banner || !updateAvailableInfo) return;
  const titleEl = document.getElementById('pwaUpdateTitle');
  const notesEl = document.getElementById('pwaUpdateNotes');
  const verLabel = updateAvailableInfo.version ? ` v${updateAvailableInfo.version}` : '';
  if (titleEl) titleEl.textContent = `🆕 Đã có phiên bản mới${verLabel}!`;
  if (notesEl) {
    notesEl.textContent = updateAvailableInfo.notes
      || 'Bấm Cập nhật ngay để áp dụng bản mới nhất (dữ liệu trên máy vẫn được giữ nguyên).';
  }
  banner.hidden = false;
}

function markUpdateAvailable(info = {}) {
  const prev = updateAvailableInfo || {};
  const merged = {
    version: info.version || prev.version || '',
    build: info.build || prev.build || '',
    notes: info.notes || prev.notes || '',
    key: info.version || info.build || prev.key || 'sw-waiting'
  };
  if (info.waitingWorker) pendingWaitingWorker = info.waitingWorker;
  updateAvailableInfo = merged;

  const topBtn = document.getElementById('btnTopUpdate');
  if (topBtn) {
    topBtn.hidden = false;
    topBtn.title = merged.version
      ? `Đã có phiên bản v${merged.version} — bấm để cập nhật ngay`
      : 'Đã có phiên bản mới — bấm để cập nhật ngay';
  }
  const menuBtn = document.getElementById('btnCheckUpdate');
  if (menuBtn) {
    menuBtn.textContent = merged.version
      ? `🆕 Cập nhật lên v${merged.version} ngay`
      : '🆕 Cập nhật phiên bản mới ngay';
  }
  const mTitle = document.getElementById('mobileUpdTitle');
  const mSub = document.getElementById('mobileUpdSub');
  if (mTitle) mTitle.textContent = merged.version ? `Cập nhật lên v${merged.version}` : 'Có bản cập nhật mới!';
  if (mSub) mSub.textContent = 'Bấm để cập nhật ngay (không mất dữ liệu)';

  if (info.forceShowBanner || updateDismissedKey !== merged.key) {
    showUpdateBanner();
  }
}

function dismissPwaUpdateBanner() {
  const banner = document.getElementById('pwaUpdateBanner');
  if (banner) banner.hidden = true;
  if (updateAvailableInfo) updateDismissedKey = updateAvailableInfo.key || 'dismissed';
}

function handleUpdateActionFromMenu() {
  if (updateAvailableInfo) {
    applyAppUpdate();
  } else {
    checkForAppUpdate(true);
  }
}

async function clearAppCachesAndReload() {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  } catch (_) {}
  try {
    if (swRegistration) await swRegistration.update();
  } catch (_) {}
  if (!hasReloadedForUpdate) {
    hasReloadedForUpdate = true;
    window.location.reload();
  }
}

async function applyAppUpdate() {
  if (isApplyingUpdate) return;
  isApplyingUpdate = true;
  userTriggeredUpdate = true;

  const btnApply = document.getElementById('btnApplyPwaUpdate');
  const btnTop = document.getElementById('btnTopUpdate');
  if (btnApply) { btnApply.disabled = true; btnApply.textContent = '⏳ Đang cập nhật...'; }
  if (btnTop) { btnTop.disabled = true; }

  try { localStorage.removeItem(PWA_INDEX_SIG_KEY); } catch (_) {}

  const waiting = pendingWaitingWorker || (swRegistration && swRegistration.waiting);
  if (waiting) {
    try {
      waiting.postMessage({ type: 'SKIP_WAITING' });
      // Dự phòng nếu controllerchange không kích hoạt kịp trên một số trình duyệt di động
      setTimeout(() => {
        if (!hasReloadedForUpdate) clearAppCachesAndReload();
      }, 2500);
      return;
    } catch (_) {}
  }

  await clearAppCachesAndReload();
}

function wireServiceWorkerLifecycle(reg) {
  if (!reg) return;
  swRegistration = reg;

  const confirmAndMarkWaiting = worker => {
    if (!worker || !navigator.serviceWorker.controller) return;
    fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(remote => {
        if (remote && isRemoteVersionStrictlyNewer(remote)) {
          markUpdateAvailable({
            version: remote.version,
            build: remote.build,
            notes: remote.notes,
            waitingWorker: worker
          });
        }
      })
      .catch(() => {});
  };

  const trackInstalling = worker => {
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) {
        confirmAndMarkWaiting(worker);
      }
    });
  };

  if (reg.waiting && navigator.serviceWorker.controller) {
    confirmAndMarkWaiting(reg.waiting);
  }
  if (reg.installing) {
    trackInstalling(reg.installing);
  }
  reg.addEventListener('updatefound', () => {
    trackInstalling(reg.installing);
  });
}

function compareSemverStr(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function isRemoteVersionStrictlyNewer(remote) {
  if (!remote || typeof remote !== 'object') return false;
  const rVer = String(remote.version || '').trim();
  const rBuild = String(remote.build || '').trim();
  if (rVer) {
    const cmp = compareSemverStr(rVer, APP_VERSION);
    if (cmp > 0) return true;
    if (cmp < 0) return false;
  }
  if (rBuild && APP_BUILD) {
    return rBuild > APP_BUILD;
  }
  return false;
}

async function checkForAppUpdate(manual = false) {
  if (!isHttpHosted) {
    if (manual && typeof showToast === 'function') {
      showToast('Chế độ mở file HTML cục bộ không hỗ trợ kiểm tra cập nhật tự động.', 'warn');
    }
    return;
  }
  const now = Date.now();
  if (!manual && now - lastUpdateCheckAt < 60000) return;
  lastUpdateCheckAt = now;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (manual && typeof showToast === 'function') {
      showToast('Đang ngoại tuyến — cần có kết nối mạng để kiểm tra phiên bản mới.', 'warn');
    }
    return;
  }

  let foundUpdate = false;
  let remoteMeta = null;

  // Lớp 1: Kiểm tra version.json (luôn bỏ qua cache) — chỉ báo khi phiên bản/build trên máy chủ THỰC SỰ LỚN HƠN bản đang chạy
  try {
    const resp = await fetch(`./version.json?t=${now}`, { cache: 'no-store' });
    if (resp.ok) {
      remoteMeta = await resp.json();
      if (isRemoteVersionStrictlyNewer(remoteMeta)) {
        foundUpdate = true;
        markUpdateAvailable({
          version: remoteMeta.version || '',
          build: remoteMeta.build || '',
          notes: remoteMeta.notes || '',
          forceShowBanner: manual
        });
      }
    }
  } catch (_) {}

  // Lớp 2: Kiểm tra Service Worker mới (chỉ kích hoạt nếu version.json không phủ định — tránh báo giả do cache edge CDN)
  if (swRegistration) {
    try {
      await swRegistration.update();
      if (swRegistration.waiting && navigator.serviceWorker.controller) {
        if (!remoteMeta || isRemoteVersionStrictlyNewer(remoteMeta)) {
          foundUpdate = true;
          markUpdateAvailable({
            version: (remoteMeta && remoteMeta.version) || '',
            build: (remoteMeta && remoteMeta.build) || '',
            notes: (remoteMeta && remoteMeta.notes) || '',
            waitingWorker: swRegistration.waiting,
            forceShowBanner: manual
          });
        }
      }
    } catch (_) {}
  }

  if (manual && typeof showToast === 'function') {
    if (foundUpdate) {
      showUpdateBanner();
      showToast('🆕 Đã có phiên bản mới — bấm "Cập nhật ngay" để áp dụng!', 'ok');
    } else {
      showToast(`✅ Bạn đang dùng phiên bản mới nhất (v${APP_VERSION})`, 'ok');
    }
  }
}

syncVersionBadges();
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && isHttpHosted) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (userTriggeredUpdate && !hasReloadedForUpdate) {
      hasReloadedForUpdate = true;
      window.location.reload();
    }
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then(reg => {
        wireServiceWorkerLifecycle(reg);
        setTimeout(() => checkForAppUpdate(false), 1800);
      })
      .catch(() => {
        setTimeout(() => checkForAppUpdate(false), 1800);
      });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForAppUpdate(false);
  });
  window.addEventListener('focus', () => checkForAppUpdate(false));
  window.addEventListener('online', () => checkForAppUpdate(false));
  setInterval(() => checkForAppUpdate(false), 30 * 60 * 1000);
}

initDesktopSidebar();
if (typeof initSecurityBootGuard === 'function') initSecurityBootGuard();

const HASH_ROUTE_TABS = new Set(['dash', 'hr', 'sched', 'att', 'exp', 'annual', 'search', 'ocr', 'batch', 'radar', 'equip', 'sync']);
function applyRouteFromHash() {
  if (typeof location === 'undefined') return;
  const key = String(location.hash || '').replace(/^#(?:tab-)?/, '').trim().toLowerCase();
  if (key && HASH_ROUTE_TABS.has(key) && typeof switchTab === 'function') {
    switchTab(key);
  }
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('hashchange', applyRouteFromHash);
}
applyRouteFromHash();

loadDriveConfig();
if (typeof startDriveAutoScanScheduler === 'function') startDriveAutoScanScheduler();
loadFromDB().then(() => {
  if (typeof setDriveAppDataReady === 'function') setDriveAppDataReady(true);
  renderDashboardTab();
  renderStorageTierStats();
  applyRouteFromHash();
  if (typeof startDriveContinuousSync === 'function') startDriveContinuousSync();
  if (isDriveBridgeConfigured() && driveCfg.autoSync !== false && typeof syncWithDriveAuto === 'function') {
    setTimeout(() => syncWithDriveAuto('startup'), 300);
  }
  if (isDriveBridgeConfigured() && driveCfg.autoCheckInbox) {
    setTimeout(() => checkDriveInbox(false), 1400);
  }
  if (isDriveBridgeConfigured() && typeof refreshPairedDevicesUi === 'function') {
    setTimeout(() => {
      if (typeof isAppSecurityLocked !== 'function' || !isAppSecurityLocked()) {
        refreshPairedDevicesUi();
        if (typeof refreshSecurityAuditLogUi === 'function') refreshSecurityAuditLogUi();
      }
    }, 1800);
  }
});

// Nút Back vật lý / cử chỉ vuốt quay lại trên Android -> đóng hộp thoại đang mở thay vì thoát ứng dụng
(function initAndroidModalBackGuard() {
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
  let guardPushed = false;
  const MODAL_CLOSERS = [
    ['ocrVerifyPageModal', () => typeof closeOcrPageVerifyModal === 'function' && closeOcrPageVerifyModal()],
    ['universalIntakeModal', () => typeof closeUniversalIntakeModal === 'function' && closeUniversalIntakeModal()],
    ['inboxModal', () => typeof closeInboxModal === 'function' && closeInboxModal()],
    ['quickSearchModal', () => typeof closeQuickSearchModal === 'function' && closeQuickSearchModal()],
    ['smartExportModal', () => typeof closeSmartExportModal === 'function' && closeSmartExportModal()],
    ['trainingHistoryModal', () => typeof closeTrainingHistoryModal === 'function' && closeTrainingHistoryModal()],
    ['mobileMoreSheet', () => typeof closeMobileMoreSheet === 'function' && closeMobileMoreSheet()],
    ['driveConflictModal', () => { const el = document.getElementById('driveConflictModal'); if (el) el.classList.remove('open'); }],
    ['editModal', () => { if (typeof closeEditModal === 'function') closeEditModal(); else { const el = document.getElementById('editModal'); if (el) el.style.display = 'none'; } }]
  ];

  function getOpenModalEntry() {
    for (const entry of MODAL_CLOSERS) {
      const el = document.getElementById(entry[0]);
      if (!el) continue;
      if (entry[0] === 'editModal') {
        if (el.style.display && el.style.display !== 'none') return entry;
      } else if (el.classList.contains('open')) {
        return entry;
      }
    }
    const anyOpen = document.querySelector('.cmd-modal-bd.open');
    if (anyOpen) return [anyOpen.id || 'modal', () => anyOpen.classList.remove('open')];
    const rawM = document.getElementById('ocrRawModal');
    if (rawM && rawM.style.display && rawM.style.display !== 'none') {
      return ['ocrRawModal', () => { rawM.style.display = 'none'; }];
    }
    const mw = document.getElementById('modalWrap');
    if (mw && !mw.hidden) {
      return ['modalWrap', () => { if (typeof closeModal === 'function') closeModal(); else mw.hidden = true; }];
    }
    return null;
  }

  function syncGuardState() {
    const hasOpen = !!getOpenModalEntry();
    if (hasOpen && !guardPushed) {
      try {
        history.pushState({ chknModalGuard: true }, '');
        guardPushed = true;
      } catch (_) {}
    } else if (!hasOpen && guardPushed) {
      guardPushed = false;
    }
  }

  window.addEventListener('popstate', () => {
    const openEntry = getOpenModalEntry();
    if (openEntry) {
      guardPushed = false;
      try { openEntry[1](); } catch (_) {}
      setTimeout(syncGuardState, 40);
    } else {
      guardPushed = false;
    }
  });

  const obs = new MutationObserver(syncGuardState);
  document.querySelectorAll('.cmd-modal-bd, #mobileMoreSheet').forEach(el => {
    obs.observe(el, { attributes: true, attributeFilter: ['class'] });
  });
  const editEl = document.getElementById('editModal');
  if (editEl) obs.observe(editEl, { attributes: true, attributeFilter: ['style'] });
  const mwEl = document.getElementById('modalWrap');
  if (mwEl) obs.observe(mwEl, { attributes: true, attributeFilter: ['hidden'] });
  const rawEl = document.getElementById('ocrRawModal');
  if (rawEl) obs.observe(rawEl, { attributes: true, attributeFilter: ['style'] });
})();

/* Tự thu gọn Bản đồ nhiệt 37×12 trên điện thoại khi mới mở để Tab 0 gọn gàng */
(function autoCollapseHeavyMobileFolds(){
  if (typeof window === 'undefined') return;
  const apply = () => {
    if (window.innerWidth <= 768) {
      const hm = document.querySelector('#dashHeatmapCard details');
      if (hm) hm.removeAttribute('open');
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
  else apply();
})();
