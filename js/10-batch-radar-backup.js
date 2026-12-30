function initBatchSubjects() {
  const sel = document.getElementById('batchSubject');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = subjectCatalog.map(s => `<option value="${esc(s.stt)}">${esc(s.stt)}. ${esc(s.name)}</option>`).join('');
  if (cur) sel.value = cur;
  autoCalcRetrainDate();
}

function onBatchSubjectChange() {
  autoCalcRetrainDate();
  renderBatchTable();
}

function autoCalcRetrainDate() {
  const stt = Number(document.getElementById('batchSubject').value || 1);
  const sub = subjectCatalog.find(s => s.stt === stt);
  const yr = Number(document.getElementById('batchYear').value);
  if (sub && yr >= 2000) {
    document.getElementById('batchRetrain').value = sub.cycle === 0 ? 'Không thời hạn' : String(yr + sub.cycle);
  }
}

function renderBatchTable() {
  const tbody = document.getElementById('batchTableBody');
  if (!tbody) return;
  const stt = Number(document.getElementById('batchSubject').value || 1);
  tbody.innerHTML = records.map(r => {
    const tr = (r.trainings || []).find(t => t.stt === stt) || {};
    const ev = evaluateExpiry(tr.daoTaoLai);
    return `<tr>
      <td><input type="checkbox" class="batch-chk" data-mnv="${esc(r.mnv)}" /></td>
      <td class="mono">${esc(r.mnv)}</td>
      <td><strong>${esc(r.hoTen)}</strong></td>
      <td>${esc(r.chucVu || '')}</td>
      <td><span class="pill ${ev.status === 'expired' ? 'expired' : ev.status === 'soon' ? 'soon' : 'none'}">${esc(tr.namHoc || '')} → ${esc(tr.daoTaoLai || '')}</span></td>
      <td><input type="text" class="batch-code" data-mnv="${esc(r.mnv)}" placeholder="VD: 2026/SMS4-ĐK/01/DAD/TrN" style="width:100%;padding:6px 8px;" /></td>
    </tr>`;
  }).join('');
}

function selectBatchGroup(mode) {
  const stt = Number(document.getElementById('batchSubject').value || 1);
  document.querySelectorAll('.batch-chk').forEach(chk => {
    if (mode === 'all') chk.checked = true;
    else if (mode === 'none') chk.checked = false;
    else if (mode === 'due') {
      const r = records.find(x => x.mnv === chk.dataset.mnv);
      const tr = (r?.trainings || []).find(t => t.stt === stt) || {};
      const ev = evaluateExpiry(tr.daoTaoLai);
      chk.checked = (ev.status === 'expired' || ev.status === 'soon' || ev.status === 'untrained');
    }
  });
}

function autoFillCourseCodes() {
  const prefix = document.getElementById('batchCodePrefix').value.trim();
  const suffix = document.getElementById('batchCodeSuffix').value.trim();
  const codeInputs = Array.from(document.querySelectorAll('.batch-code'));
  let seq = 1;
  document.querySelectorAll('.batch-chk').forEach(chk => {
    if (chk.checked) {
      const input = codeInputs.find(el => el.dataset.mnv === chk.dataset.mnv);
      if (input && !input.value.trim()) input.value = `${prefix}${String(seq).padStart(2, '0')}${suffix}`;
      seq++;
    }
  });
}

async function applyBatchCourseUpdate() {
  const stt = Number(document.getElementById('batchSubject').value || 1);
  const sub = subjectCatalog.find(s => s.stt === stt);
  const year = document.getElementById('batchYear').value.trim();
  const retrain = document.getElementById('batchRetrain').value.trim();
  const decision = document.getElementById('batchDecision').value.trim();

  const selectedMnvs = Array.from(document.querySelectorAll('.batch-chk:checked')).map(c => c.dataset.mnv);
  if (!selectedMnvs.length) return alert('Hãy tích chọn ít nhất 1 nhân sự tham gia khóa học.');

  const codeInputs = Array.from(document.querySelectorAll('.batch-code'));
  const updatedRecords = [];
  const historyEntries = [];
  records.forEach(r => {
    if (selectedMnvs.includes(r.mnv)) {
      const codeInput = codeInputs.find(el => el.dataset.mnv === r.mnv);
      const code = codeInput ? codeInput.value.trim() : '';
      const canCu = code ? `${decision} (Mã: ${code})` : (decision || 'Đã hoàn thành');
      const idx = r.trainings.findIndex(t => t.stt === stt);
      if (idx >= 0) {
        const oldT = r.trainings[idx];
        historyEntries.push({
          mnv: r.mnv,
          hoTen: r.hoTen,
          newYear: year,
          newRetrain: retrain,
          newCanCu: canCu,
          prev: { namHoc: oldT.namHoc || '', daoTaoLai: oldT.daoTaoLai || '', canCu: oldT.canCu || '' },
          undone: false
        });
        r.trainings[idx] = { stt: sub.stt, chuyenDe: sub.name, namHoc: year, daoTaoLai: retrain, canCu };
      }
      r.updatedAt = new Date().toISOString();
      updatedRecords.push(r);
    }
  });

  await saveAllToDB(records);
  if (typeof recordTrainingUpdateHistory === 'function') {
    recordTrainingUpdateHistory({
      source: 'Cập nhật loạt',
      subjectStt: sub.stt,
      subjectName: sub.name,
      isNewSubject: false,
      year,
      retrain,
      decision,
      entries: historyEntries
    });
  }
  markDirty(`Đã cập nhật ${updatedRecords.length} hồ sơ (chưa xuất file gốc)`);
  if (confirm(`Đã cập nhật xong chuyên đề "${sub.name}" cho ${updatedRecords.length} CBCNV!\nXuất ngay file Word (.docx) cho nhóm này?`)) {
    exportTrainingDocx(updatedRecords);
  }
}

const radarState = {
  statusMode: 'expired', // expired | exp_soon | soon | untrained | all
  teamFilter: 'all',
  selectedSubjects: new Set(), // rỗng = tất cả các môn
  groupMode: 'detail' // detail | person
};
let lastRadarFilteredRows = [];

function getRadarAllAlertRows(statusMode, teamFilter) {
  const rows = [];
  const tf = String(teamFilter || 'all');
  const matchesStatus = st => {
    if (statusMode === 'expired') return st === 'expired';
    if (statusMode === 'soon') return st === 'soon';
    if (statusMode === 'untrained') return st === 'untrained';
    if (statusMode === 'exp_soon') return st === 'expired' || st === 'soon';
    return st === 'expired' || st === 'soon' || st === 'untrained';
  };
  const normTeamKey = r => {
    const t = String(r.toTruc || '').trim();
    const m = t.match(/([1-4])/);
    if (m) return m[1];
    if (/hành\s*chính|\bhc\b/i.test(t)) return '5';
    return '0';
  };

  records.forEach(r => {
    const rTeamKey = normTeamKey(r);
    if (tf !== 'all' && rTeamKey !== tf) return;

    if (r.giayPhepKTVHTB && !norm(r.giayPhepKTVHTB).includes('khong can')) {
      const expMatch = r.giayPhepKTVHTB.match(/hết hạn:\s*([^\|\n]+)/i);
      if (expMatch) {
        const ev = evaluateExpiry(expMatch[1]);
        if (matchesStatus(ev.status)) {
          rows.push({
            ev, r,
            teamLabel: r.toTruc || '',
            subjectKey: 'ktvhtb',
            subjectStt: 999,
            subject: 'Giấy phép, năng định KTVHTB',
            year: '-',
            retrain: cleanDirtyDateStr(expMatch[1]),
            canCu: r.giayPhepKTVHTB
          });
        }
      }
    }
    (r.trainings || []).forEach(t => {
      const ev = evaluateExpiry(t.daoTaoLai);
      if (matchesStatus(ev.status)) {
        rows.push({
          ev, r,
          teamLabel: r.toTruc || '',
          subjectKey: 'sub_' + t.stt,
          subjectStt: Number(t.stt) || 0,
          subject: t.chuyenDe,
          year: t.namHoc,
          retrain: t.daoTaoLai,
          canCu: t.canCu
        });
      }
    });
  });
  return rows;
}

function setRadarStatusFilter(mode) {
  radarState.statusMode = mode || 'expired';
  renderRadar(radarState.statusMode);
}

function setRadarTeamFilter(teamVal) {
  radarState.teamFilter = teamVal || 'all';
  renderRadar(radarState.statusMode);
}

function setRadarGroupMode(mode) {
  radarState.groupMode = mode === 'person' ? 'person' : 'detail';
  renderRadar(radarState.statusMode);
}

function syncRadarSelectedFromSlots() {
  if (!Array.isArray(radarState.subjectSlots) || !radarState.subjectSlots.length) {
    radarState.subjectSlots = [''];
  }
  radarState.selectedSubjects = new Set(radarState.subjectSlots.filter(Boolean));
}

function onRadarSubjectSlotChange(idx, val) {
  if (!Array.isArray(radarState.subjectSlots) || !radarState.subjectSlots.length) {
    radarState.subjectSlots = [''];
  }
  radarState.subjectSlots[idx] = val || '';
  syncRadarSelectedFromSlots();
  renderRadar(radarState.statusMode);
}

function addRadarSubjectSlot() {
  if (!Array.isArray(radarState.subjectSlots) || !radarState.subjectSlots.length) {
    radarState.subjectSlots = [''];
  }
  radarState.subjectSlots.push('');
  syncRadarSelectedFromSlots();
  renderRadar(radarState.statusMode);
}

function removeRadarSubjectSlot(idx) {
  if (!Array.isArray(radarState.subjectSlots)) radarState.subjectSlots = [''];
  if (radarState.subjectSlots.length <= 1) {
    radarState.subjectSlots = [''];
  } else {
    radarState.subjectSlots.splice(idx, 1);
  }
  syncRadarSelectedFromSlots();
  renderRadar(radarState.statusMode);
}

function resetRadarSubjectSlots() {
  radarState.subjectSlots = [''];
  syncRadarSelectedFromSlots();
  renderRadar(radarState.statusMode);
}

function toggleRadarSubjectChip(subKey) {
  if (!subKey || subKey === 'all') {
    radarState.subjectSlots = [''];
  } else {
    radarState.subjectSlots = [subKey];
  }
  syncRadarSelectedFromSlots();
  renderRadar(radarState.statusMode);
}

function renderRadar(filterMode) {
  if (filterMode) radarState.statusMode = filterMode;
  const statusMode = radarState.statusMode || 'expired';
  const tbody = document.getElementById('radarTableBody');
  const thead = document.getElementById('radarTableHead');
  if (!tbody) return;

  // Cập nhật trạng thái active cho các nút lọc trạng thái
  document.querySelectorAll('[data-radar-status]').forEach(btn => {
    const active = btn.dataset.radarStatus === statusMode;
    btn.classList.toggle('teal', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  const selTeam = document.getElementById('selRadarTeam');
  if (selTeam) selTeam.value = radarState.teamFilter || 'all';
  const selGrp = document.getElementById('selRadarGroupMode');
  if (selGrp) selGrp.value = radarState.groupMode || 'detail';

  const baseRows = getRadarAllAlertRows(statusMode, radarState.teamFilter);

  // Đếm số lượt theo từng chuyên đề để hiển thị cạnh tên môn trong danh sách xổ xuống
  const cntBySub = new Map();
  baseRows.forEach(item => {
    cntBySub.set(item.subjectKey, (cntBySub.get(item.subjectKey) || 0) + 1);
  });

  syncRadarSelectedFromSlots();

  const chipsBox = document.getElementById('radarSubjectChips');
  if (chipsBox) {
    const ktvCnt = cntBySub.get('ktvhtb') || 0;
    const allOptionsHtml = (selectedVal, isFirst) => {
      const placeholder = isFirst
        ? `-- Tất cả các môn đang quản lý (${baseRows.length} lượt) --`
        : '-- Chọn thêm môn học khác --';
      const opts = [`<option value=""${!selectedVal ? ' selected' : ''}>${placeholder}</option>`];
      subjectCatalog.forEach(s => {
        const key = 'sub_' + s.stt;
        const cnt = cntBySub.get(key) || 0;
        opts.push(`<option value="${key}"${selectedVal === key ? ' selected' : ''}>${s.stt}. ${esc(s.name)} (${cnt} lượt)</option>`);
      });
      opts.push(`<option value="ktvhtb"${selectedVal === 'ktvhtb' ? ' selected' : ''}>Giấy phép, năng định KTVHTB (${ktvCnt} lượt)</option>`);
      return opts.join('');
    };

    const rowsHtml = radarState.subjectSlots.map((val, idx) => {
      const canRemove = radarState.subjectSlots.length > 1 || !!val;
      return `<div class="row center" style="gap:8px;margin:0;flex-wrap:nowrap">
        <span class="small muted" style="min-width:58px;font-weight:700">Môn ${idx + 1}:</span>
        <select style="flex:1;min-width:220px;max-width:560px" onchange="onRadarSubjectSlotChange(${idx}, this.value)" aria-label="Chọn môn học ${idx + 1}">
          ${allOptionsHtml(val, idx === 0)}
        </select>
        ${canRemove ? `<button type="button" class="btn sm ghost" style="color:var(--bad)" onclick="removeRadarSubjectSlot(${idx})" title="Bỏ môn này">✕</button>` : ''}
      </div>`;
    }).join('');

    const hasFilter = radarState.selectedSubjects.size > 0;
    chipsBox.innerHTML = `${rowsHtml}
      <div class="row center" style="gap:8px;margin:2px 0 0">
        <button type="button" class="btn sm teal" onclick="addRadarSubjectSlot()" title="Thêm 1 ô chọn môn học khác để lọc cùng lúc">+ Thêm môn học khác</button>
        ${hasFilter ? `<button type="button" class="btn sm ghost" onclick="resetRadarSubjectSlots()">↺ Xem tất cả môn</button>` : ''}
      </div>`;
  }

  const rows = radarState.selectedSubjects.size
    ? baseRows.filter(it => radarState.selectedSubjects.has(it.subjectKey))
    : baseRows;
  lastRadarFilteredRows = rows;

  const uniquePeople = new Set(rows.map(it => it.r.mnv)).size;
  const summaryEl = document.getElementById('radarSummaryText');
  if (summaryEl) {
    const subCountLabel = radarState.selectedSubjects.size ? `${radarState.selectedSubjects.size} môn đang chọn` : 'tất cả chuyên đề';
    summaryEl.innerHTML = `Đang hiển thị <b>${rows.length} lượt</b> của <b>${uniquePeople} nhân sự</b> (${esc(subCountLabel)}).`;
  }

  if (radarState.groupMode === 'person') {
    if (thead) {
      thead.innerHTML = `<tr>
        <th>STT</th><th>MNV</th><th>Họ và tên</th><th>Chức vụ · Tổ</th><th>Số môn</th><th>Danh sách môn thuộc diện cảnh báo</th>
      </tr>`;
    }
    const byPerson = new Map();
    rows.forEach(it => {
      if (!byPerson.has(it.r.mnv)) byPerson.set(it.r.mnv, { r: it.r, items: [] });
      byPerson.get(it.r.mnv).items.push(it);
    });
    const pList = Array.from(byPerson.values());
    tbody.innerHTML = pList.length ? pList.map((entry, idx) => {
      const pills = entry.items.map(it => {
        const cls = it.ev.status === 'expired' ? 'expired' : (it.ev.status === 'soon' ? 'soon' : (it.ev.status === 'valid' ? 'valid' : 'none'));
        const shortSub = it.subjectStt < 999 && typeof shortSubjectLabel === 'function' ? shortSubjectLabel(it.subject, it.subjectStt) : it.subject;
        return `<span class="pill ${cls}" style="margin:2px 4px 2px 0">${esc(shortSub)} (${esc(it.retrain || it.ev.label)})</span>`;
      }).join('');
      return `<tr>
        <td class="mono">${idx + 1}</td>
        <td class="mono">${esc(entry.r.mnv)}</td>
        <td><strong>${esc(entry.r.hoTen)}</strong></td>
        <td class="small">${esc(entry.r.chucVu || '')}${entry.r.toTruc ? ` · <span class="muted">${esc(entry.r.toTruc)}</span>` : ''}</td>
        <td class="mono" style="text-align:center"><b>${entry.items.length}</b></td>
        <td>${pills}</td>
      </tr>`;
    }).join('') : `<tr><td colspan="6"><div class="empty-state" style="border:0;background:transparent;padding:24px 12px">
      <div class="empty-state-title">Không có nhân sự nào thuộc nhóm lọc này</div>
    </div></td></tr>`;
    return;
  }

  if (thead) {
    thead.innerHTML = `<tr>
      <th>Trạng thái</th><th>MNV</th><th>Họ và tên</th><th>Chức vụ · Tổ</th><th>Hạng mục / Chuyên đề</th><th>Năm học</th><th>Hạn đào tạo lại</th><th>Căn cứ hiện tại</th>
    </tr>`;
  }

  tbody.innerHTML = rows.length ? rows.map(item => {
    const cls = item.ev.status === 'expired' ? 'expired' : (item.ev.status === 'soon' ? 'soon' : (item.ev.status === 'valid' ? 'valid' : 'none'));
    return `<tr>
      <td><span class="pill ${cls}">${esc(item.ev.label)}</span></td>
      <td class="mono">${esc(item.r.mnv)}</td>
      <td><strong>${esc(item.r.hoTen)}</strong></td>
      <td class="small">${esc(item.r.chucVu || '')}${item.teamLabel ? `<div class="muted">${esc(item.teamLabel)}</div>` : ''}</td>
      <td>${esc(item.subject)}</td>
      <td class="mono">${esc(item.year)}</td>
      <td class="mono"><strong>${esc(item.retrain)}</strong></td>
      <td style="font-size:0.78rem;">${esc(item.canCu || '')}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="8"><div class="empty-state" style="border:0;background:transparent;padding:24px 12px">
    <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-check"/></svg></div>
    <div class="empty-state-title">${records.length ? 'Không có mục cảnh báo nào trong nhóm lọc này' : 'Chưa có dữ liệu hồ sơ đào tạo'}</div>
    <div class="empty-state-desc">${records.length ? 'Tất cả chuyên đề và giấy phép thuộc bộ lọc đang chọn đều đạt chuẩn hạn định.' : 'Hãy nạp hồ sơ nhân sự ở Tab Hồ sơ & ĐT trước để hệ thống quét tự động hạn định 12 chuyên đề.'}</div>
    ${records.length ? '' : '<div class="empty-state-act"><button type="button" class="btn teal sm" onclick="switchTab(\'search\')">Mở Hồ sơ &amp; Đào tạo</button></div>'}
  </div></td></tr>`;
}

function getRadarStatusTitleLabel(statusMode) {
  const statusLabels = {
    expired: 'ĐÃ QUÁ HẠN ĐÀO TẠO',
    exp_soon: 'QUÁ HẠN & SẮP HẾT HẠN ĐÀO TẠO',
    soon: 'SẮP HẾT HẠN ĐÀO TẠO',
    valid: 'ĐÀO TẠO CÒN HẠN',
    untrained: 'CHƯA ĐÀO TẠO',
    all: 'TỔNG HỢP CẢNH BÁO ĐÀO TẠO',
    all_status: 'TỔNG HỢP TẤT CẢ TRẠNG THÁI ĐÀO TẠO'
  };
  return statusLabels[statusMode] || 'THEO DÕI HẠN ĐÀO TẠO';
}

async function exportRadarFilteredXlsx() {
  try {
    if (!lastRadarFilteredRows.length && typeof renderRadar === 'function') {
      renderRadar(radarState.statusMode);
    }
    if (!lastRadarFilteredRows.length) {
      return alert('Không có dữ liệu nào trong bộ lọc hiện tại để xuất Excel.');
    }
    const mode = radarState.statusMode || 'expired';
    const titleLabel = getRadarStatusTitleLabel(mode);
    const unit = ((typeof state !== 'undefined' && state.config && state.config.unitName) || 'ĐỘI CỨU HỎA KHẨN NGUY').toUpperCase();
    const todayStr = new Date().toLocaleDateString('vi-VN');

    const teamMap = { all: 'Tất cả các Tổ', '1': 'Tổ 1', '2': 'Tổ 2', '3': 'Tổ 3', '4': 'Tổ 4', '5': 'Hành chính (HC)', '0': 'Chưa phân tổ' };
    const teamScopeTxt = teamMap[String(radarState.teamFilter || 'all')] || 'Tất cả các Tổ';
    const selectedSubNames = [];
    if (radarState.selectedSubjects && radarState.selectedSubjects.size) {
      radarState.selectedSubjects.forEach(key => {
        if (key === 'ktvhtb') {
          selectedSubNames.push('Giấy phép, năng định KTVHTB');
        } else if (key.startsWith('sub_')) {
          const stt = Number(key.slice(4));
          const hit = (typeof subjectCatalog !== 'undefined' && Array.isArray(subjectCatalog))
            ? subjectCatalog.find(s => Number(s.stt) === stt)
            : null;
          selectedSubNames.push(hit ? `${hit.stt}. ${hit.name}` : key);
        }
      });
    }
    const subScopeTxt = selectedSubNames.length ? `Chuyên đề: ${selectedSubNames.join(' | ')}` : 'Tất cả chuyên đề quản lý';
    const filterSubTitle = `Phạm vi lọc: ${teamScopeTxt} — ${subScopeTxt}`;

    // Sắp xếp Sheet 1 theo từng Môn -> Họ tên để tiện lập danh sách theo dõi / mở lớp
    const sortedDetail = [...lastRadarFilteredRows].sort((a, b) => {
      if (a.subjectStt !== b.subjectStt) return a.subjectStt - b.subjectStt;
      return String(a.r.hoTen || '').localeCompare(String(b.r.hoTen || ''), 'vi');
    });

    const detailHeaders = ['STT', 'Mã NV', 'Họ và tên', 'Chức vụ', 'Tổ trực', 'Chuyên đề / Môn học', 'Năm học gần nhất', 'Hạn đào tạo lại', 'Trạng thái', 'Căn cứ hiện tại'];
    const s1Rows = [
      { r: 1, ht: 20, cells: [{ c: 1, s: 2, v: unit }] },
      { r: 2, ht: 26, cells: [{ c: 1, s: 1, v: `DANH SÁCH NHÂN SỰ ${titleLabel} (NGÀY ${todayStr})` }] },
      { r: 3, ht: 20, cells: [{ c: 1, s: 2, v: filterSubTitle }] },
      { r: 4, ht: 24, cells: detailHeaders.map((h, i) => ({ c: i + 1, s: 11, v: h })) }
    ];
    sortedDetail.forEach((it, idx) => {
      const rn = 5 + idx;
      const zC = idx % 2 === 1 ? 16 : 5;
      const zL = idx % 2 === 1 ? 15 : 6;
      const zB = idx % 2 === 1 ? 18 : 17;
      const stStyle = it.ev.status === 'expired' ? 14 : (it.ev.status === 'soon' ? 13 : (it.ev.status === 'valid' ? 12 : zC));
      s1Rows.push({
        r: rn, ht: 21,
        cells: [
          { c: 1, s: zC, v: idx + 1 },
          { c: 2, s: zC, v: it.r.mnv || '' },
          { c: 3, s: zB, v: it.r.hoTen || '' },
          { c: 4, s: zL, v: it.r.chucVu || '' },
          { c: 5, s: zC, v: it.teamLabel || '' },
          { c: 6, s: zL, v: it.subject || '' },
          { c: 7, s: zC, v: it.year || '' },
          { c: 8, s: zC, v: it.retrain || '' },
          { c: 9, s: stStyle, v: it.ev.label || '' },
          { c: 10, s: zL, v: it.canCu || '' }
        ]
      });
    });

    // Sheet 2: Tổng hợp theo từng nhân sự
    const byPerson = new Map();
    sortedDetail.forEach(it => {
      if (!byPerson.has(it.r.mnv)) byPerson.set(it.r.mnv, { r: it.r, teamLabel: it.teamLabel, items: [] });
      byPerson.get(it.r.mnv).items.push(it);
    });
    const listColTitle = mode === 'valid'
      ? 'Danh sách các môn đang còn hạn'
      : (mode === 'all_status' ? 'Danh sách các môn đào tạo' : 'Danh sách các môn cần đào tạo / gia hạn');
    const sumHeaders = ['STT', 'Mã NV', 'Họ và tên', 'Chức vụ', 'Tổ trực', 'Số môn', listColTitle];
    const s2Rows = [
      { r: 1, ht: 20, cells: [{ c: 1, s: 2, v: unit }] },
      { r: 2, ht: 26, cells: [{ c: 1, s: 1, v: `TỔNG HỢP THEO NHÂN SỰ — ${titleLabel} (${byPerson.size} NGƯỜI)` }] },
      { r: 3, ht: 20, cells: [{ c: 1, s: 2, v: filterSubTitle }] },
      { r: 4, ht: 24, cells: sumHeaders.map((h, i) => ({ c: i + 1, s: 11, v: h })) }
    ];
    Array.from(byPerson.values()).forEach((entry, idx) => {
      const rn = 5 + idx;
      const zC = idx % 2 === 1 ? 16 : 5;
      const zL = idx % 2 === 1 ? 15 : 6;
      const zB = idx % 2 === 1 ? 18 : 17;
      const listTxt = entry.items.map(it => `• ${it.subject} [${it.ev.label}${it.retrain ? ' - Hạn: ' + it.retrain : ''}]`).join('\n');
      s2Rows.push({
        r: rn, ht: Math.max(22, entry.items.length * 16 + 6),
        cells: [
          { c: 1, s: zC, v: idx + 1 },
          { c: 2, s: zC, v: entry.r.mnv || '' },
          { c: 3, s: zB, v: entry.r.hoTen || '' },
          { c: 4, s: zL, v: entry.r.chucVu || '' },
          { c: 5, s: zC, v: entry.teamLabel || '' },
          { c: 6, s: 7, v: entry.items.length },
          { c: 7, s: zL, v: listTxt }
        ]
      });
    });

    const sheetDefs = [
      {
        name: 'Chi tiet theo mon',
        cols: [
          { min: 1, max: 1, w: 5.5 }, { min: 2, max: 2, w: 10 }, { min: 3, max: 3, w: 23 },
          { min: 4, max: 4, w: 20 }, { min: 5, max: 5, w: 11 }, { min: 6, max: 6, w: 34 },
          { min: 7, max: 7, w: 13 }, { min: 8, max: 8, w: 14 }, { min: 9, max: 9, w: 16 }, { min: 10, max: 10, w: 34 }
        ],
        rows: s1Rows,
        merges: ['A1:J1', 'A2:J2', 'A3:J3'],
        landscape: true,
        freezeRow: 4,
        repeatRows: 4
      },
      {
        name: 'Tong hop nhan su',
        cols: [
          { min: 1, max: 1, w: 5.5 }, { min: 2, max: 2, w: 10 }, { min: 3, max: 3, w: 23 },
          { min: 4, max: 4, w: 20 }, { min: 5, max: 5, w: 11 }, { min: 6, max: 6, w: 10 }, { min: 7, max: 7, w: 58 }
        ],
        rows: s2Rows,
        merges: ['A1:G1', 'A2:G2', 'A3:G3'],
        landscape: true,
        freezeRow: 4,
        repeatRows: 4
      }
    ];

    const xlsxBuilder = typeof createMultiSheetWorkbookBlob === 'function'
      ? createMultiSheetWorkbookBlob
      : (typeof buildStandaloneXlsx === 'function' ? buildStandaloneXlsx : null);
    if (!xlsxBuilder) {
      throw new Error('Không tìm thấy bộ dựng tệp Excel (createMultiSheetWorkbookBlob).');
    }
    const blob = await xlsxBuilder(sheetDefs);

    const stamp = new Date().toISOString().slice(0, 10);
    const subSlug = radarState.selectedSubjects && radarState.selectedSubjects.size === 1
      ? '_' + Array.from(radarState.selectedSubjects)[0].replace(/^sub_/, 'Mon')
      : (radarState.selectedSubjects && radarState.selectedSubjects.size > 1 ? `_${radarState.selectedSubjects.size}Mon` : '');
    const outName = `CHKN_DaoTao_${mode}${subSlug}_${stamp}.xlsx`;
    downloadBlob(blob, outName, 'hrExport');
    if (typeof showToast === 'function') {
      showToast(`📥 Đã xuất Excel (${sortedDetail.length} lượt / ${byPerson.size} nhân sự)!`);
    }
  } catch (err) {
    console.error('[exportRadarFilteredXlsx]', err);
    alert('Lỗi xuất Excel danh sách lọc: ' + (err && err.message ? err.message : err));
  }
}

function copyRadarFilteredText() {
  if (!lastRadarFilteredRows.length) return alert('Chưa có dữ liệu trong bộ lọc để sao chép.');
  const titleLabel = getRadarStatusTitleLabel(radarState.statusMode || 'expired');
  const lines = lastRadarFilteredRows.map((it, i) =>
    `${i + 1}. ${it.r.hoTen} (${it.r.mnv}${it.teamLabel ? ' - ' + it.teamLabel : ''}) | ${it.subject} | ${it.ev.label}${it.retrain ? ' (Hạn: ' + it.retrain + ')' : ''}`
  );
  const text = `DANH SÁCH ${titleLabel} (${lastRadarFilteredRows.length} lượt):\n` + lines.join('\n');
  try { navigator.clipboard.writeText(text); } catch (_) {}
  if (typeof showToast === 'function') showToast(`📋 Đã copy ${lastRadarFilteredRows.length} dòng để dán vào Zalo/Email!`);
}

/* ==========================================================================
   NẠP HÀNG LOẠT ẢNH THẺ 3×4 THEO TÊN NHÂN SỰ / MNV & TỰ KHỚP HỒ SƠ
   ========================================================================== */
let pendingBulkAvatars = [];

function cleanAvatarBaseName(fileName) {
  let base = String(fileName || '').replace(/\.[^.]+$/, '');
  base = base
    .replace(/[_\-]+/g, ' ')
    .replace(/\b(?:anh\s*3\s*x\s*4|3x4|avatar|hinh|the|chan\s*dung|chkn)\b/gi, ' ')
    .replace(/^(?:stt\s*)?\d{1,3}\s*[.)\-–]?\s+/i, '')
    .replace(/^(?:t[oôổ]?\s*[1-4]|hc|h[aà]nh\s*ch[ií]nh)\s*[.)\-–:]?\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return base;
}

function matchAvatarFileToRecord(fileName, staffRecords) {
  const rawBase = String(fileName || '').replace(/\.[^.]+$/, '').trim();
  const cleanBase = cleanAvatarBaseName(fileName);
  const normRaw = norm(rawBase);
  const normClean = norm(cleanBase);
  const vnClean = typeof normVN === 'function' ? normVN(cleanBase) : normClean;

  // 1. Khớp MNV (4-6 chữ số)
  const mnvMatch = rawBase.match(/\b(\d{4,6})\b/);
  if (mnvMatch) {
    const cleanM = extractCleanMnv(mnvMatch[1]);
    const hit = staffRecords.find(r => extractCleanMnv(r.mnv) === cleanM);
    if (hit) return { record: hit, confidence: '100% (MNV)', score: 100 };
  }

  // 2. Khớp chính xác họ tên (có dấu ưu tiên trước không dấu)
  if (vnClean) {
    const exactVN = staffRecords.filter(r => (typeof normVN === 'function' ? normVN(r.hoTen) : norm(r.hoTen)) === vnClean);
    if (exactVN.length === 1) return { record: exactVN[0], confidence: '100% (Họ tên)', score: 100 };
  }
  if (normClean) {
    const exactNoAccent = staffRecords.filter(r => norm(r.hoTen) === normClean);
    if (exactNoAccent.length === 1) return { record: exactNoAccent[0], confidence: '100% (Họ tên)', score: 98 };
  }

  // 3. Khớp chứa trọn họ tên trong tên file (VD: "05_Nguyen Van A_To1.jpg")
  const contained = staffRecords.filter(r => {
    const nr = norm(r.hoTen);
    return nr.length >= 5 && (normRaw.includes(nr) || normClean.includes(nr));
  });
  if (contained.length === 1) return { record: contained[0], confidence: '95% (Khớp tên)', score: 95 };

  // 4. Khớp tập từ trùng nhau (trường hợp đảo tên: "Tung Tran Van Thanh.jpg")
  const tokens = normClean.split(' ').filter(Boolean).sort().join(' ');
  if (tokens.length >= 5) {
    const perm = staffRecords.filter(r => norm(r.hoTen).split(' ').filter(Boolean).sort().join(' ') === tokens);
    if (perm.length === 1) return { record: perm[0], confidence: '90% (Đảo tên)', score: 90 };
  }

  // 5. Khớp gần đúng Levenshtein <= 2
  if (normClean.length >= 5 && typeof levenshtein === 'function') {
    let best = null, bestDist = 3;
    for (const r of staffRecords) {
      const d = levenshtein(normClean, norm(r.hoTen));
      if (d < bestDist) { bestDist = d; best = r; }
    }
    if (best) return { record: best, confidence: 'Gợi ý (kiểm tra lại)', score: 75 };
  }

  return { record: null, confidence: 'Chưa khớp', score: 0 };
}

function openBulkAvatarPicker() {
  if (!records.length) {
    return alert('Chưa có hồ sơ nhân sự nào trong Tab 5. Hãy nạp danh sách nhân sự trước khi tải ảnh thẻ.');
  }
  const inp = document.getElementById('bulkAvatarInput');
  if (inp) inp.click();
}

async function handleBulkAvatarFilesSelected(fileList) {
  const files = Array.from(fileList || []).filter(f => f && /^image\//i.test(f.type || '') || /\.(jpe?g|png|webp|bmp)$/i.test(f.name || ''));
  if (!files.length) return;

  const modal = document.getElementById('bulkAvatarModal');
  const body = document.getElementById('bulkAvatarList');
  const stats = document.getElementById('bulkAvatarStats');
  if (modal) modal.classList.add('open');
  if (stats) stats.textContent = `⏳ Đang đọc & nén ${files.length} ảnh thẻ 3×4 và tự động đối khớp tên nhân sự...`;
  if (body) body.innerHTML = '';

  const readAsDataUrl = file => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

  const items = [];
  for (const f of files) {
    try {
      const rawUrl = await readAsDataUrl(f);
      const dataUrl = typeof compressAvatar === 'function' ? await compressAvatar(rawUrl) : rawUrl;
      const m = matchAvatarFileToRecord(f.name, records);
      items.push({
        fileName: f.name,
        dataUrl,
        matchedMnv: m.record ? m.record.mnv : '',
        confidence: m.confidence,
        score: m.score,
        checked: !!m.record
      });
    } catch (_) {}
  }

  // Sắp xếp: chưa khớp hoặc gợi ý lên đầu để dễ rà soát, sau đó là khớp 100%
  items.sort((a, b) => a.score - b.score || a.fileName.localeCompare(b.fileName, 'vi'));
  pendingBulkAvatars = items;
  renderBulkAvatarModal();
}

function renderBulkAvatarModal() {
  const body = document.getElementById('bulkAvatarList');
  const stats = document.getElementById('bulkAvatarStats');
  const btnCommit = document.getElementById('btnCommitBulkAvatars');
  if (!body) return;

  const missingCount = records.filter(r => !r.avatar).length;
  const matchedCount = pendingBulkAvatars.filter(it => it.matchedMnv && it.checked).length;
  const unmatchedCount = pendingBulkAvatars.filter(it => !it.matchedMnv).length;

  if (stats) {
    stats.innerHTML = `Đã nạp <b>${pendingBulkAvatars.length}</b> ảnh · Khớp chọn gán: <b style="color:var(--ok)">${matchedCount}</b> · Chưa khớp: <b style="color:var(--warn)">${unmatchedCount}</b> · Hồ sơ đang thiếu ảnh: <b>${missingCount}/${records.length}</b>`;
  }
  if (btnCommit) {
    btnCommit.textContent = `✅ Áp dụng gán ${matchedCount} ảnh vào Hồ sơ`;
    btnCommit.disabled = matchedCount === 0;
  }

  // Xếp nhân sự đang THIẾU ảnh lên đầu dropdown để chọn tay cực nhanh
  const sortedRecs = [...records].sort((a, b) => {
    const am = a.avatar ? 1 : 0;
    const bm = b.avatar ? 1 : 0;
    if (am !== bm) return am - bm;
    return String(a.hoTen || '').localeCompare(String(b.hoTen || ''), 'vi');
  });

  body.innerHTML = pendingBulkAvatars.map((it, idx) => {
    const opts = [
      `<option value="">— Chọn nhân sự để gán ảnh này —</option>`,
      ...sortedRecs.map(r => {
        const tag = r.avatar ? '' : '[Thiếu ảnh] ';
        return `<option value="${esc(r.mnv)}"${it.matchedMnv === r.mnv ? ' selected' : ''}>${tag}${esc(r.hoTen)} (${esc(r.mnv)})</option>`;
      })
    ].join('');
    const pillCls = it.score >= 90 ? 'valid' : (it.score > 0 ? 'soon' : 'expired');
    const safeThumbSrc = (it.dataUrl && /^data:image\/(png|jpe?g|webp|gif|bmp);/i.test(String(it.dataUrl))) ? esc(it.dataUrl) : '';
    return `<div class="bulk-av-row">
      <input type="checkbox" ${it.checked ? 'checked' : ''} onchange="toggleBulkAvatarRow(${idx}, this.checked)" style="width:18px;height:18px;accent-color:var(--teal);flex-shrink:0" />
      ${safeThumbSrc ? `<img src="${safeThumbSrc}" alt="" class="bulk-av-thumb" />` : '<div class="bulk-av-thumb" aria-hidden="true"></div>'}
      <div class="bulk-av-info">
        <div class="small" style="font-weight:700;word-break:break-word">${esc(it.fileName)}</div>
        <div style="margin-top:3px"><span class="pill ${pillCls}">${esc(it.confidence)}</span></div>
      </div>
      <select class="bulk-av-sel" onchange="changeBulkAvatarTarget(${idx}, this.value)">${opts}</select>
    </div>`;
  }).join('');
}

function toggleBulkAvatarRow(idx, checked) {
  if (!pendingBulkAvatars[idx]) return;
  pendingBulkAvatars[idx].checked = !!checked;
  renderBulkAvatarModal();
}

function changeBulkAvatarTarget(idx, mnv) {
  if (!pendingBulkAvatars[idx]) return;
  pendingBulkAvatars[idx].matchedMnv = mnv;
  pendingBulkAvatars[idx].checked = !!mnv;
  if (mnv && pendingBulkAvatars[idx].score === 0) {
    pendingBulkAvatars[idx].confidence = 'Chọn thủ công';
    pendingBulkAvatars[idx].score = 80;
  }
  renderBulkAvatarModal();
}

function closeBulkAvatarModal() {
  document.getElementById('bulkAvatarModal')?.classList.remove('open');
}

async function commitBulkAvatarUpload() {
  const onlyMissing = !!document.getElementById('chkBulkAvatarOnlyMissing')?.checked;
  const assignMap = new Map();
  pendingBulkAvatars.forEach(it => {
    if (it.checked && it.matchedMnv && it.dataUrl) {
      assignMap.set(extractCleanMnv(it.matchedMnv), it.dataUrl);
    }
  });
  if (!assignMap.size) return alert('Chưa có ảnh nào được chọn để gán.');

  let applied = 0;
  let skippedExisting = 0;
  const updated = records.map(r => {
    const cleanM = extractCleanMnv(r.mnv);
    const newAv = assignMap.get(cleanM);
    if (!newAv) return r;
    if (onlyMissing && r.avatar) {
      skippedExisting++;
      return r;
    }
    applied++;
    return { ...r, avatar: newAv, updatedAt: new Date().toISOString() };
  });

  if (applied > 0) {
    await saveAllToDB(updated);
    if (typeof renderStorageTierStats === 'function') renderStorageTierStats();
    if (typeof renderDashboardTab === 'function') renderDashboardTab();
  }
  closeBulkAvatarModal();
  pendingBulkAvatars = [];
  if (typeof showToast === 'function') {
    showToast(`🖼️ Đã gán thành công ${applied} ảnh thẻ 3×4 vào hồ sơ${skippedExisting ? ` (giữ nguyên ${skippedExisting} người đã có ảnh)` : ''}!`);
  }
}

function quickCmd(text) {
  document.getElementById('cmdInput').value = text;
  executeCommand();
}

function detectRequestedFields(normCmd) {
  const fieldMap = [
    { keys: ['mnv', 'ma nhan vien'], col: BASE_COLUMNS[1] },
    { keys: ['ho ten', 'ho va ten', 'ten'], col: BASE_COLUMNS[2] },
    { keys: ['ngay sinh', 'nam sinh'], col: BASE_COLUMNS[3] },
    { keys: ['noi o', 'dia chi'], col: BASE_COLUMNS[4] },
    { keys: ['que quan', 'que'], col: BASE_COLUMNS[5] },
    { keys: ['chuc vu', 'vi tri'], col: BASE_COLUMNS[6] },
    { keys: ['don vi'], col: BASE_COLUMNS[7] },
    { keys: ['cccd', 'can cuoc'], col: BASE_COLUMNS[8] },
    { keys: ['ngay cap'], col: BASE_COLUMNS[9] },
    { keys: ['sdt', 'so dien thoai', 'dien thoai'], col: BASE_COLUMNS[10] },
    { keys: ['email', 'mail'], col: BASE_COLUMNS[11] },
    { keys: ['trinh do', 'chuyen mon'], col: EXTRA_COLUMNS[1] },
    { keys: ['ktvhtb', 'giay phep', 'nang dinh'], col: EXTRA_COLUMNS[2] },
    { keys: ['ngoai ngu', 'tin hoc', 'toeic'], col: EXTRA_COLUMNS[3] }
  ];
  return fieldMap.filter(f => f.keys.some(k => normCmd.includes(k))).map(f => f.col);
}

async function executeCommand() {
  const raw = document.getElementById('cmdInput').value.trim();
  if (!raw) return;
  if (!records.length) return showResult('Chưa có dữ liệu', 'Hãy vào Tab 5 để nạp file Excel hoặc Word (.docx) trước.');

  const nCmd = norm(raw);

  if (nCmd.includes('kiem tra loi') || nCmd.includes('audit')) {
    const report = [];
    records.forEach(r => {
      const issues = [];
      if (!/^\d{12}$/.test(String(r.cccd || '').trim())) issues.push('CCCD chưa đủ 12 số');
      if (/[a-zA-Z@]/.test(String(r.sdt || ''))) issues.push('SĐT dính email');
      if (!String(r.noiO || '').trim()) issues.push('Thiếu nơi ở');
      if (!String(r.queQuan || '').trim()) issues.push('Thiếu quê quán');
      if (issues.length) report.push(`- ${r.hoTen} (${r.mnv}): ${issues.join(', ')}`);
    });
    return showResult(`Kiểm toán dữ liệu (${report.length}/${records.length} hồ sơ cần chuẩn hóa)`, report.join('\n') || 'Dữ liệu chuẩn 100%.');
  }

  if (nCmd.includes('het han dao tao') || nCmd.includes('qua han')) {
    switchTab('radar');
    renderRadar('expired');
    return;
  }

  const isTrainingQuery = nCmd.startsWith('dao tao ') || nCmd.startsWith('huan luyen ') || nCmd.includes('chung chi cua');

  let selectedCols = [];
  let targetQuery = nCmd;
  const ofSplit = nCmd.match(/^(?:xuat|lay|trich xuat)\s+(.+?)\s+(?:cua|cho)\s+(.+)$/);
  if (ofSplit) {
    selectedCols = detectRequestedFields(ofSplit[1]);
    targetQuery = ofSplit[2];
  } else {
    targetQuery = nCmd.replace(/^(trich xuat|dao tao|huan luyen|thong tin|tim|danh sach|loc|ai|xuat|lay)\s+/, '').trim();
  }

  const clauses = targetQuery
    .split(/[,;\n]+|\s+va\s+|\s*&\s*/)
    .map(c => c.replace(/[^\w\s/-]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const matches = records.filter(r => {
    const trText = (r.trainings || []).map(t => `${t.chuyenDe} ${t.canCu}`).join(' ');
    const hay = norm([
      r.mnv, r.hoTen, r.ngaySinh, r.noiO, r.queQuan, r.chucVu, r.donVi,
      r.cccd, r.sdt, r.email, r.trinhDoChuyenMon, r.giayPhepKTVHTB, r.ngoaiNguTinHoc, trText
    ].join(' | '));
    return clauses.some(clause => clause.split(' ').every(tok => hay.includes(tok)));
  });

  lastFilteredRecords = matches;
  if (!matches.length) return showResult('Không tìm thấy', `Không có hồ sơ khớp: "${raw}"`);

  if (isTrainingQuery) {
    const formatted = matches.map((r, i) => {
      const trLines = (r.trainings || []).map(t => `  ${t.stt}. ${t.chuyenDe}: Học ${t.namHoc} | ĐT lại: ${t.daoTaoLai} | ${t.canCu}`);
      return [
        `=== [${i + 1}] ${r.hoTen.toUpperCase()} (MNV: ${r.mnv}) ===`,
        `- Chức danh: ${r.chucVu || ''} | Trình độ: ${r.trinhDoChuyenMon || '[Chưa nạp ĐT]'}`,
        `- KTVHTB: ${r.giayPhepKTVHTB || '[Trống]'} | Ngoại ngữ/TH: ${r.ngoaiNguTinHoc || '[Trống]'}`,
        ...trLines
      ].join('\n');
    }).join('\n\n');
    return showResult(`Hồ sơ đào tạo (${matches.length} người)`, formatted);
  }

  const allCols = [...BASE_COLUMNS.slice(1), ...EXTRA_COLUMNS];
  const colsToShow = selectedCols.length ? selectedCols : BASE_COLUMNS.slice(1);
  const formatted = matches.map((r, i) => {
    if (selectedCols.length) {
      const line = colsToShow.map(c => `${c.label}: ${r[c.key] || '[Trống]'}`).join(' | ');
      return `${i + 1}. ${r.hoTen} (${r.mnv}) -> ${line}`;
    }
    const extraLines = Object.entries(r.extraFields || {})
      .filter(([, v]) => String(v || '').trim())
      .map(([k, v]) => `- ${k}: ${v}`);
    return [
      `=== [${i + 1}] ${r.hoTen.toUpperCase()} (MNV: ${r.mnv}) ===`,
      ...allCols.filter(c => c.key !== 'hoTen' && c.key !== 'mnv' && r[c.key]).map(c => `- ${c.label}: ${r[c.key]}`),
      ...extraLines
    ].join('\n');
  }).join('\n\n');

  showResult(`Tìm thấy ${matches.length} hồ sơ khớp lệnh`, formatted);
}

function showResult(title, text) {
  document.getElementById('resultTitle').textContent = title;
  document.getElementById('resultOutput').textContent = text;
  document.getElementById('resultPanel').style.display = 'block';
}

function copyResult() {
  navigator.clipboard.writeText(document.getElementById('resultOutput').textContent);
  alert('Đã copy kết quả vào bộ nhớ tạm.');
}

function openEditModal(mnv = null) {
  editingMnv = mnv;
  const rec = mnv ? ensureRecordShape(records.find(r => r.mnv === mnv)) : ensureRecordShape({ stt: records.length + 1, donVi: 'Đội CHKN' });
  tempAvatarDataUrl = rec.avatar || '';
  document.getElementById('hrModalTitle').textContent = mnv ? `Hồ sơ: ${rec.hoTen} (${rec.mnv})` : 'Thêm nhân sự mới';
  document.getElementById('modalTrainingHeading').textContent = `Kết quả đào tạo, huấn luyện định kỳ (${subjectCatalog.length} chuyên đề)`;
  const delBtn = document.getElementById('btnModalDeleteHr');
  if (delBtn) delBtn.hidden = !mnv;

  const prev = document.getElementById('avatarPreview');
  prev.innerHTML = (tempAvatarDataUrl && String(tempAvatarDataUrl).startsWith('data:image/'))
    ? `<img src="${esc(tempAvatarDataUrl)}" />`
    : 'Ảnh 3×4';

  const fields = [...BASE_COLUMNS, ...EXTRA_COLUMNS];
  const extraEntries = Object.entries(rec.extraFields || {});
  document.getElementById('formGrid').innerHTML = fields.map(c => `
    <div class="field">
      <label>${esc(c.label)}</label>
      <input type="text" id="fld_${c.key}" value="${esc(rec[c.key] || '')}" ${c.key === 'mnv' && mnv ? 'readonly' : ''} />
    </div>
  `).join('') + extraEntries.map(([k, v]) => `
    <div class="field">
      <label>${esc(k)} <span class="muted small">(cột từ file nạp)</span></label>
      <input type="text" class="fld-extra" data-extrakey="${esc(k)}" value="${esc(v || '')}" />
    </div>
  `).join('');

  document.getElementById('modalTrainingBody').innerHTML = rec.trainings.map(t => `
    <tr>
      <td class="mono">${t.stt}</td>
      <td><strong>${esc(t.chuyenDe)}</strong></td>
      <td><input type="text" id="tr_yr_${t.stt}" value="${esc(t.namHoc || '')}" style="width:100%;padding:5px;" /></td>
      <td><input type="text" id="tr_re_${t.stt}" value="${esc(t.daoTaoLai || '')}" style="width:100%;padding:5px;" /></td>
      <td><input type="text" id="tr_cc_${t.stt}" value="${esc(t.canCu || '')}" style="width:100%;padding:5px;" /></td>
    </tr>
  `).join('');

  document.getElementById('editModal').style.display = 'flex';
}

document.getElementById('avatarInput').addEventListener('change', async function(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    tempAvatarDataUrl = await compressAvatar(reader.result);
    document.getElementById('avatarPreview').innerHTML = (tempAvatarDataUrl && String(tempAvatarDataUrl).startsWith('data:image/'))
      ? `<img src="${esc(tempAvatarDataUrl)}" />`
      : 'Ảnh 3×4';
  };
  reader.readAsDataURL(file);
});

function closeEditModal() {
  document.getElementById('editModal').style.display = 'none';
}

function collectModalObject() {
  const existing = editingMnv ? records.find(r => r.mnv === editingMnv) : null;
  const obj = {
    avatar: tempAvatarDataUrl,
    updatedAt: new Date().toISOString(),
    hierarchyOrder: existing?.hierarchyOrder ?? (records.length + 1),
    sourceFile: existing?.sourceFile || ''
  };
  [...BASE_COLUMNS, ...EXTRA_COLUMNS].forEach(c => {
    let val = document.getElementById(`fld_${c.key}`).value.trim();
    if (c.key === 'mnv') val = extractCleanMnv(val);
    if (c.key === 'cccd') val = normalizeCccd(val);
    obj[c.key] = val;
  });
  const extraFields = {};
  document.querySelectorAll('#formGrid .fld-extra').forEach(inp => {
    const k = inp.dataset.extrakey;
    const v = inp.value.trim();
    if (k && v) extraFields[k] = v;
  });
  obj.extraFields = extraFields;
  if (!obj.toTruc) obj.toTruc = extractTeamLabel(`${obj.sectionGroup || ''} ${obj.sectionSub || ''}`);
  obj.roleTier = classifyHrRoleTier(obj.chucVu, `${obj.sectionGroup || ''} ${obj.sectionSub || ''}`);
  obj.trainings = subjectCatalog.map(s => ({
    stt: s.stt,
    chuyenDe: s.name,
    namHoc: document.getElementById(`tr_yr_${s.stt}`).value.trim(),
    daoTaoLai: document.getElementById(`tr_re_${s.stt}`).value.trim(),
    canCu: document.getElementById(`tr_cc_${s.stt}`).value.trim()
  }));
  return obj;
}

async function saveModalRecord() {
  const obj = collectModalObject();
  if (!obj.mnv || !obj.hoTen) return alert('Bắt buộc nhập MNV và Họ và tên.');
  const idx = records.findIndex(r => r.mnv === obj.mnv);
  if (idx >= 0) records[idx] = obj;
  else records.push(obj);
  await saveAllToDB(records);
  closeEditModal();
  markDirty('Có thay đổi chưa xuất ra file gốc');
}

function openSingleRecordCvCanvas() {
  const obj = collectModalObject();
  openCvCanvasPreviewModal([obj], obj.hoTen || '');
}
function exportSingleRecordDocx() {
  const obj = collectModalObject();
  exportTrainingDocx([obj], obj.hoTen || '');
}
function exportSingleRecordXlsx() {
  const obj = collectModalObject();
  exportFullXlsx(false, [obj], obj.hoTen || '');
}

function syncLiveOcrMatchesFromDom() {
  if (!currentOcrMatches.length) return;
  document.querySelectorAll('.ocr-row-chk').forEach(chk => {
    const idx = Number(chk.dataset.idx);
    if (currentOcrMatches[idx]) {
      const codeInput = document.querySelector(`.ocr-row-code[data-idx="${idx}"]`);
      currentOcrMatches[idx].checked = !!chk.checked;
      if (codeInput) currentOcrMatches[idx].code = codeInput.value.trim();
    }
  });
}

function collectCurrentOcrSession() {
  if (!lastScannedPages || !lastScannedPages.length) return null;
  syncLiveOcrMatchesFromDom();
  const decInput = document.getElementById('ocrDecision');
  return {
    savedAt: new Date().toISOString(),
    pagesData: lastScannedPages,
    courseMode: document.getElementById('ocrCourseMode')?.value || 'new',
    newCourseName: document.getElementById('ocrNewCourseName')?.value || '',
    newCourseCycle: Number(document.getElementById('ocrNewCourseCycle')?.value || 3),
    year: document.getElementById('ocrYear')?.value || '',
    retrain: document.getElementById('ocrRetrain')?.value || '',
    decision: decInput?.value || '',
    signDate: decInput?.dataset?.signDate || '',
    explicitRetrain: decInput?.dataset?.explicitRetrain || '',
    matches: currentOcrMatches
  };
}

async function saveOcrSessionToDB() {
  try {
    const session = collectCurrentOcrSession();
    if (!session) return;
    const db = await openDB();
    const tx = db.transaction([STORE_META], 'readwrite');
    tx.objectStore(STORE_META).put({ id: 'lastOcrSession', session });
  } catch (_) {}
}

function restoreOcrSession(session, silent = false) {
  if (!session || !Array.isArray(session.pagesData) || !session.pagesData.length) return;
  lastScannedPages = session.pagesData;

  // Nếu phiên quét lúc trước chưa có danh sách nhân sự mà nay đã có hồ sơ, tự chạy đối chiếu lại
  if ((!Array.isArray(session.matches) || !session.matches.length) && records.length > 0) {
    analyzeScannedPages(lastScannedPages);
    return;
  }

  const fullRawText = lastScannedPages.map(p => {
    const meta = p.angle ? ` [Đã tự xoay +${p.angle}°]` : '';
    return `--- TRANG ${p.page}${meta} ---\n${p.text || ''}`;
  }).join('\n\n');
  document.getElementById('ocrRawTextPreview').textContent = fullRawText;
  document.getElementById('rawOcrTextarea').value = fullRawText;

  const noRosterBanner = document.getElementById('ocrNoRosterBanner');
  if (noRosterBanner) noRosterBanner.style.display = records.length ? 'none' : 'block';
  renderOcrPagesSummary(lastScannedPages);

  const modeSel = document.getElementById('ocrCourseMode');
  modeSel.innerHTML = `<option value="new">+ TẠO CHUYÊN ĐỀ MỚI (STT ${subjectCatalog.length + 1} — Tự thêm cho cả ${records.length || 37} người)</option>` +
    subjectCatalog.map(s => `<option value="${esc(s.stt)}">Cập nhật vào chuyên đề có sẵn: ${esc(s.stt)}. ${esc(s.name)}</option>`).join('');

  const savedMode = String(session.courseMode || 'new');
  const hasSub = savedMode !== 'new' && subjectCatalog.some(s => String(s.stt) === savedMode);
  modeSel.value = hasSub ? savedMode : 'new';

  const badge = document.getElementById('courseTypeBadge');
  if (hasSub) {
    badge.textContent = `Khớp chuyên đề STT ${savedMode}`;
    badge.className = 'pill valid';
  } else {
    badge.textContent = `KHÓA HỌC MỚI — SẼ TẠO STT ${subjectCatalog.length + 1}`;
    badge.className = 'pill new-tag';
  }

  const isNew = modeSel.value === 'new';
  document.getElementById('newCourseNameWrap').style.display = isNew ? 'block' : 'none';
  document.getElementById('newCourseCycleWrap').style.display = isNew ? 'block' : 'none';

  document.getElementById('ocrNewCourseName').value = session.newCourseName || '';
  document.getElementById('ocrNewCourseCycle').value = session.newCourseCycle != null ? session.newCourseCycle : 3;
  document.getElementById('ocrYear').value = session.year || String(new Date().getFullYear());

  const decInput = document.getElementById('ocrDecision');
  decInput.value = session.decision || '';
  decInput.dataset.signDate = session.signDate || '';
  decInput.dataset.explicitRetrain = session.explicitRetrain || '';
  document.getElementById('ocrRetrain').value = session.retrain || '';

  currentOcrMatches = Array.isArray(session.matches) ? session.matches.map(m => ({ ...m })) : [];
  populateManualAddSelect();
  renderOcrMatchesTable();
  document.getElementById('ocrReviewSection').style.display = 'grid';

  if (!silent) {
    updateOcrProgress(100, `Đã khôi phục phiên quét ${lastScannedPages.length} trang từ tệp JSON (${currentOcrMatches.length} CBCNV khớp)!`);
  }
}

function triggerJsonDownload(payloadObj, filename) {
  const blob = new Blob([JSON.stringify(payloadObj, null, 2)], { type: 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function collectScheduleSuiteSnapshot() {
  return {
    nextUid: state.nextUid,
    staff: state.staff,
    leaves: state.leaves,
    config: state.config,
    schedDays: state.schedDays,
    cellOverrides: state.cellOverrides,
    noteEdited: state.noteEdited,
    noteText: state.noteText,
    noteMonthKey: state.noteMonthKey
  };
}

function exportJsonBackup() {
  const ocrSession = collectCurrentOcrSession();
  const hasSched = state.staff.length > 0 || Object.keys(state.schedDays).length > 0 || state.leaves.length > 0;
  if (!records.length && !ocrSession && !hasSched) {
    return alert('Hiện chưa có dữ liệu Hồ sơ, Kết quả quét OCR hay Lịch trực – Chấm công nào để lưu.');
  }
  saveOcrSessionToDB();
  const now = new Date();
  const dateTag = now.toISOString().slice(0, 10);
  const payload = {
    version: 3,
    exportedAt: now.toISOString(),
    lastSheetTitle,
    subjectCatalog,
    records,
    ocrSession,
    trainingUpdateHistory: typeof loadTrainingUpdateHistory === 'function' ? loadTrainingUpdateHistory() : [],
    schedSuite: collectScheduleSuiteSnapshot()
  };
  triggerJsonDownload(payload, `DuLieu_CHKN_ToanBo_${dateTag}.json`);
  markSynced(`Đã lưu JSON (${now.toLocaleTimeString('vi-VN')})`);
  if (typeof showToast === 'function') showToast('Đã xuất file sao lưu tổng hợp (.json)');
}

function exportOcrSessionJson() {
  const ocrSession = collectCurrentOcrSession();
  if (!ocrSession) return alert('Chưa có văn bản quét OCR nào để lưu.');
  saveOcrSessionToDB();
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerJsonDownload(
    { type: 'ocr_session_only', version: 3, exportedAt: new Date().toISOString(), ocrSession },
    `KetQua_QuetOCR_CHKN_${dateTag}.json`
  );
  if (typeof showToast === 'function') showToast('Đã xuất phiên quét OCR (.json)');
}

async function importUniversalJsonFile(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data && (data.__chknEnc || data.type === 'chkn_recovery_kit_v2' || data.type === 'chkn_email_bundle_v1') && typeof importFullRecoveryKitObject === 'function') {
      await importFullRecoveryKitObject(data);
      return;
    }
    const summaryParts = [];

    // 1. Khôi phục Hồ sơ nhân sự & Đào tạo (IndexedDB)
    if (data.lastSheetTitle) lastSheetTitle = String(data.lastSheetTitle);
    if (Array.isArray(data.subjectCatalog) && data.subjectCatalog.length >= 1) {
      subjectCatalog = data.subjectCatalog;
    }
    if (Array.isArray(data.records) && data.records.length > 0) {
      await saveAllToDB(data.records);
      summaryParts.push(`${records.length} hồ sơ đào tạo (${subjectCatalog.length} chuyên đề)`);
    }

    // 2. Khôi phục phân hệ Lịch trực & Chấm công mới (hỗ trợ cả bản mới schedSuite lẫn JSON cũ của app chấm công)
    const schedSrc = (data.schedSuite && typeof data.schedSuite === 'object')
      ? data.schedSuite
      : (Array.isArray(data.staff) ? data : null);
    if (schedSrc && Array.isArray(schedSrc.staff)) {
      state.staff = schedSrc.staff;
      state.leaves = schedSrc.leaves || [];
      if (schedSrc.config) Object.assign(state.config, schedSrc.config);
      if (state.config.showRoster === undefined) state.config.showRoster = true;
      state.schedDays = schedSrc.schedDays || {};
      state.cellOverrides = schedSrc.cellOverrides || {};
      state.noteEdited = !!schedSrc.noteEdited;
      state.noteText = schedSrc.noteText || '';
      state.noteMonthKey = schedSrc.noteMonthKey || '';
      state.nextUid = Math.max(1, ...(state.staff.map(s => (+s.id || 0) + 1)), ...(state.leaves.map(l => (+l.id || 0) + 1)));
      saveState();
      syncControlsFromState();
      renderAll();
      summaryParts.push(`${state.staff.length} nhân sự trực ca & ${Object.keys(state.schedDays).length} ngày lịch trực`);
    }

    // 3. Khôi phục phiên quét OCR (nếu có)
    const sessionToRestore = data.ocrSession || (Array.isArray(data.pagesData) ? data : null);
    if (sessionToRestore && Array.isArray(sessionToRestore.pagesData) && sessionToRestore.pagesData.length > 0) {
      restoreOcrSession(sessionToRestore, false);
      await saveOcrSessionToDB();
      summaryParts.push(`${sessionToRestore.pagesData.length} trang văn bản quét OCR`);
      if (data.type === 'ocr_session_only' || (!Array.isArray(data.records) || !data.records.length) && !schedSrc) {
        switchTab('ocr');
      }
    } else if (lastScannedPages.length && Array.isArray(data.records) && data.records.length > 0) {
      analyzeScannedPages(lastScannedPages);
    }

    if (Array.isArray(data.trainingUpdateHistory) && typeof mergeTrainingUpdateHistory === 'function') {
      mergeTrainingUpdateHistory(data.trainingUpdateHistory);
    }

    markSynced(`Đã nạp JSON (${new Date().toLocaleTimeString('vi-VN')})`);
    if (typeof showToast === 'function') showToast('Đã khôi phục dữ liệu từ file JSON thành công!');
    alert(`Đã khôi phục thành công từ tệp JSON:\n- ${summaryParts.join('\n- ') || 'Dữ liệu cấu hình'}`);
  } catch (err) {
    alert('Tệp JSON không hợp lệ hoặc bị lỗi cấu trúc: ' + err.message);
  }
}

// Liên thông 2 chiều giữa Hồ sơ đào tạo (records) và Lịch trực – Chấm công (state.staff)
function parseTeamNumFromHrRecord(r) {
  const lbl = extractTeamLabel(r.toTruc || '') ||
    extractTeamLabel(r.sectionGroup || '') ||
    extractTeamLabel(r.sectionSub || '') ||
    extractTeamLabel(r.donVi || '');
  if (!lbl) return 0;
  const m = lbl.match(/Tổ\s*([1-4])/i);
  if (m) return Number(m[1]);
  if (norm(lbl).includes('hanh chinh')) return 5;
  return 0;
}

function syncRecordsToScheduleStaff() {
  if (!records.length) {
    return alert('Chưa có hồ sơ nào trong phân hệ Hồ sơ & Đào tạo. Hãy nạp file Word/Excel ngay tại Tab 5 hoặc mở file JSON trước.');
  }
  let added = 0, updated = 0, teamMapped = 0;
  for (const r of records) {
    const rawMnv = extractCleanMnv(r.mnv);
    const cleanCode = /^AUTO\d+$/i.test(rawMnv) ? '' : rawMnv;
    const mappedTeam = parseTeamNumFromHrRecord(r);
    const mappedStation = extractStationLabel(`${r.sectionSub || ''} ${r.sectionGroup || ''} ${r.donVi || ''}`);
    const hit = state.staff.find(p =>
      (cleanCode && extractCleanMnv(p.code) === cleanCode) ||
      (r.hoTen && normVN(p.name) === normVN(r.hoTen))
    );
    if (hit) {
      if (cleanCode) hit.code = cleanCode;
      if (r.hoTen) hit.name = r.hoTen;
      if (r.chucVu) { hit.title = r.chucVu; hit.group = classifyRole(r.chucVu); }
      if (mappedTeam && (!hit.team || hit.team === 0)) { hit.team = mappedTeam; teamMapped++; }
      if (mappedStation && !hit.station) hit.station = mappedStation;
      updated++;
    } else {
      const title = r.chucVu || 'NV Khẩn nguy cứu hỏa';
      if (mappedTeam) teamMapped++;
      state.staff.push({
        id: uid(),
        code: cleanCode || '',
        name: r.hoTen || 'Chưa rõ tên',
        title,
        group: classifyRole(title),
        team: mappedTeam,
        station: mappedStation,
        atv: false,
        active: true,
        codes: [],
        phase: -1,
        hist: []
      });
      added++;
    }
  }
  saveState();
  renderAll();
  const teamNote = teamMapped ? `, tự gán Tổ cho ${teamMapped} người` : '';
  if (typeof showToast === 'function') showToast(`Đã đồng bộ sang Lịch trực: cập nhật ${updated}, thêm mới ${added} người${teamNote}`);
}

async function syncScheduleStaffToRecords() {
  if (!state.staff.length) {
    return alert('Chưa có nhân sự nào ở phân hệ Lịch trực. Hãy nạp danh sách ở Tab 1 trước.');
  }
  let added = 0, updated = 0;
  const list = records.map(r => ({ ...r }));
  let maxStt = list.reduce((m, r) => Math.max(m, Number(r.stt) || 0), 0);
  for (const p of state.staff) {
    if (!p.active) continue;
    const cleanCode = extractCleanMnv(p.code);
    const teamLbl = p.team === 5 ? 'Hành chính' : (p.team >= 1 && p.team <= 4 ? `Tổ ${p.team}` : '');
    const hit = list.find(r =>
      (cleanCode && extractCleanMnv(r.mnv) === cleanCode) ||
      (p.name && normVN(r.hoTen) === normVN(p.name))
    );
    if (hit) {
      if (p.name) hit.hoTen = p.name;
      if (p.title) hit.chucVu = p.title;
      if (teamLbl) { hit.toTruc = teamLbl; hit.sectionGroup = teamLbl; }
      if (p.station) hit.sectionSub = p.station;
      updated++;
    } else {
      maxStt++;
      list.push(ensureRecordShape({
        stt: maxStt,
        mnv: cleanCode || String(900000 + p.id),
        hoTen: p.name,
        chucVu: p.title || '',
        donVi: state.config.unitName || 'Đội CHKN',
        toTruc: teamLbl,
        sectionGroup: teamLbl,
        sectionSub: p.station || ''
      }));
      added++;
    }
  }
  await saveAllToDB(list);
  markDirty(`Đã đồng bộ từ Lịch trực (+${added} hồ sơ mới)`);
  if (typeof showToast === 'function') showToast(`Đã đồng bộ sang Hồ sơ đào tạo: cập nhật ${updated}, thêm mới ${added} người`);
}

['jsonInput', 'headerJsonInput', 'ocrJsonInput'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('change', async function(e) {
      const f = e.target.files[0];
      if (f) await importUniversalJsonFile(f);
      e.target.value = '';
    });
  }
});

let ocrAutoSaveTimer = null;
document.getElementById('ocrReviewSection')?.addEventListener('input', () => {
  clearTimeout(ocrAutoSaveTimer);
  ocrAutoSaveTimer = setTimeout(() => saveOcrSessionToDB(), 350);
});
document.getElementById('ocrReviewSection')?.addEventListener('change', () => {
  clearTimeout(ocrAutoSaveTimer);
  ocrAutoSaveTimer = setTimeout(() => saveOcrSessionToDB(), 200);
});

// Đóng các modal Hồ sơ / OCR bằng click nền ngoài hoặc phím Esc
['editModal', 'ocrRawModal'].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('click', e => { if (e.target === el) el.style.display = 'none'; });
});

window.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    exportJsonBackup();
  }
});

async function downloadSelfHtml() {
  try {
    let htmlText = '';
    const canFetch = /^https?:/i.test(location.protocol) && !location.href.startsWith('about:');
    if (canFetch) {
      try {
        const resp = await fetch('./index.html', { cache: 'no-store' }).catch(() => fetch('./index.html'));
        if (resp && resp.ok) {
          const fetched = await resp.text();
          if (fetched.includes('Quản trị Nhân sự')) htmlText = fetched;
        }
      } catch (_) {}
    }
    if (!htmlText) {
      alert(
        'Không thể tải mã nguồn gốc index.html để đóng gói bản offline an toàn.\n\n' +
        'Vì lý do bảo mật (tránh sao chép dữ liệu nhân sự hoặc Recovery Key đang hiển thị trên trang), ' +
        'chức năng không nhân bản DOM sống. Vui lòng mở ứng dụng qua https:// / http:// hoặc tải bản offline chính thức từ GitHub Releases.'
      );
      return;
    }

    // Tự động gộp các file ./css/*.css và ./js/*.js thành 1 file HTML độc lập chạy offline hoàn toàn
    if (canFetch) {
      const linkMatches = [...htmlText.matchAll(/<link\s+rel=["']stylesheet["']\s+href=["'](\.\/css\/[^"']+)["']\s*\/?>/gi)];
      for (const m of linkMatches) {
        try {
          const r = await fetch(m[1], { cache: 'no-store' }).catch(() => fetch(m[1]));
          if (r && r.ok) {
            const css = (await r.text()).replace(/<\/style(?=[\s>/])/gi, '<\\/style');
            htmlText = htmlText.replace(m[0], () => `<style>\n/* ${m[1]} */\n${css}\n</style>`);
          }
        } catch (_) {}
      }
      const scriptMatches = [...htmlText.matchAll(/<script\s+src=["'](\.\/js\/[^"']+)["']><\/script>/gi)];
      for (const m of scriptMatches) {
        try {
          const r = await fetch(m[1], { cache: 'no-store' }).catch(() => fetch(m[1]));
          if (r && r.ok) {
            const js = (await r.text()).replace(/<\/script(?=[\s>/])/gi, '<\\/script');
            htmlText = htmlText.replace(m[0], () => `<script>\n/* ${m[1]} */\n${js}\n</script>`);
          }
        } catch (_) {}
      }
    }

    const blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Quan_tri_Lich_truc_Cham_cong_CHKN.html';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  } catch (err) {
    alert('Không thể tạo file tải về: ' + err.message);
  }
}

