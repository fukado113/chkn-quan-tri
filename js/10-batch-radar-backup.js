function initBatchSubjects() {
  const sel = document.getElementById('batchSubject');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = subjectCatalog.map(s => `<option value="${s.stt}">${s.stt}. ${s.name}</option>`).join('');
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
      <td><input type="checkbox" class="batch-chk" data-mnv="${r.mnv}" /></td>
      <td class="mono">${r.mnv}</td>
      <td><strong>${r.hoTen}</strong></td>
      <td>${r.chucVu || ''}</td>
      <td><span class="pill ${ev.status === 'expired' ? 'expired' : ev.status === 'soon' ? 'soon' : 'none'}">${tr.namHoc || ''} → ${tr.daoTaoLai || ''}</span></td>
      <td><input type="text" class="batch-code" data-mnv="${r.mnv}" placeholder="VD: 2026/SMS4-ĐK/01/DAD/TrN" style="width:100%;padding:6px 8px;" /></td>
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
  let seq = 1;
  document.querySelectorAll('.batch-chk').forEach(chk => {
    if (chk.checked) {
      const input = document.querySelector(`.batch-code[data-mnv="${chk.dataset.mnv}"]`);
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

  const updatedRecords = [];
  const historyEntries = [];
  records.forEach(r => {
    if (selectedMnvs.includes(r.mnv)) {
      const codeInput = document.querySelector(`.batch-code[data-mnv="${r.mnv}"]`);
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

function renderRadar(filterMode = 'all') {
  const tbody = document.getElementById('radarTableBody');
  const rows = [];
  records.forEach(r => {
    if (r.giayPhepKTVHTB && !norm(r.giayPhepKTVHTB).includes('khong can')) {
      const expMatch = r.giayPhepKTVHTB.match(/hết hạn:\s*([^\|\n]+)/i);
      if (expMatch) {
        const ev = evaluateExpiry(expMatch[1]);
        if (filterMode === 'all' ? (ev.status === 'expired' || ev.status === 'soon') : ev.status === filterMode) {
          rows.push({ ev, r, subject: 'Giấy phép, năng định KTVHTB', year: '-', retrain: cleanDirtyDateStr(expMatch[1]), canCu: r.giayPhepKTVHTB });
        }
      }
    }
    (r.trainings || []).forEach(t => {
      const ev = evaluateExpiry(t.daoTaoLai);
      const match = filterMode === 'all' ? (ev.status === 'expired' || ev.status === 'soon' || ev.status === 'untrained') : ev.status === filterMode;
      if (match) rows.push({ ev, r, subject: t.chuyenDe, year: t.namHoc, retrain: t.daoTaoLai, canCu: t.canCu });
    });
  });

  tbody.innerHTML = rows.length ? rows.map(item => {
    const cls = item.ev.status === 'expired' ? 'expired' : item.ev.status === 'soon' ? 'soon' : 'none';
    return `<tr>
      <td><span class="pill ${cls}">${item.ev.label}</span></td>
      <td class="mono">${item.r.mnv}</td>
      <td><strong>${item.r.hoTen}</strong></td>
      <td>${item.r.chucVu || ''}</td>
      <td>${item.subject}</td>
      <td class="mono">${item.year}</td>
      <td class="mono"><strong>${item.retrain}</strong></td>
      <td style="font-size:0.78rem;">${item.canCu}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="8"><div class="empty-state" style="border:0;background:transparent;padding:24px 12px">
    <div class="empty-state-ico"><svg class="ico ico-lg" aria-hidden="true"><use href="#i-check"/></svg></div>
    <div class="empty-state-title">${records.length ? 'Không có mục cảnh báo nào trong nhóm lọc này' : 'Chưa có dữ liệu hồ sơ đào tạo'}</div>
    <div class="empty-state-desc">${records.length ? 'Tất cả chuyên đề và giấy phép thuộc bộ lọc đang chọn đều đạt chuẩn hạn định.' : 'Hãy nạp hồ sơ nhân sự ở Tab Hồ sơ & ĐT trước để hệ thống quét tự động hạn định 12 chuyên đề.'}</div>
    ${records.length ? '' : '<div class="empty-state-act"><button type="button" class="btn teal sm" onclick="switchTab(\'search\')">Mở Hồ sơ &amp; Đào tạo</button></div>'}
  </div></td></tr>`;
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
  prev.innerHTML = tempAvatarDataUrl ? `<img src="${tempAvatarDataUrl}" />` : 'Ảnh 3×4';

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
    document.getElementById('avatarPreview').innerHTML = `<img src="${tempAvatarDataUrl}" />`;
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
    subjectCatalog.map(s => `<option value="${s.stt}">Cập nhật vào chuyên đề có sẵn: ${s.stt}. ${s.name}</option>`).join('');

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
    const summaryParts = [];

    // 1. Khôi phục Hồ sơ nhân sự & Đào tạo (IndexedDB)
    if (data.lastSheetTitle) lastSheetTitle = String(data.lastSheetTitle);
    if (Array.isArray(data.subjectCatalog) && data.subjectCatalog.length >= 12) {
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
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const m1 = document.getElementById('editModal');
    const m2 = document.getElementById('ocrRawModal');
    if (m1 && m1.style.display === 'flex') closeEditModal();
    if (m2 && m2.style.display === 'flex') m2.style.display = 'none';
  }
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
      const clone = document.documentElement.cloneNode(true);
      clone.querySelectorAll('script[data-dynamic-lib="1"]').forEach(el => el.remove());
      htmlText = '<!DOCTYPE html>\n' + clone.outerHTML;
    }

    // Tự động gộp các file ./css/*.css và ./js/*.js thành 1 file HTML độc lập chạy offline hoàn toàn
    if (canFetch) {
      const linkMatches = [...htmlText.matchAll(/<link\s+rel=["']stylesheet["']\s+href=["'](\.\/css\/[^"']+)["']\s*\/?>/gi)];
      for (const m of linkMatches) {
        try {
          const r = await fetch(m[1], { cache: 'no-store' }).catch(() => fetch(m[1]));
          if (r && r.ok) {
            const css = (await r.text()).replace(/<\/style>/gi, '<\\/style>');
            htmlText = htmlText.replace(m[0], `<style>\n/* ${m[1]} */\n${css}\n</style>`);
          }
        } catch (_) {}
      }
      const scriptMatches = [...htmlText.matchAll(/<script\s+src=["'](\.\/js\/[^"']+)["']><\/script>/gi)];
      for (const m of scriptMatches) {
        try {
          const r = await fetch(m[1], { cache: 'no-store' }).catch(() => fetch(m[1]));
          if (r && r.ok) {
            const js = (await r.text()).replace(/<\/script>/gi, '<\\/script>');
            htmlText = htmlText.replace(m[0], `<script>\n/* ${m[1]} */\n${js}\n</script>`);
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

