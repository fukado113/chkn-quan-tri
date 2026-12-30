'use strict';

/* ==========================================================================
   TỰ ĐỘNG GHI THẲNG (AUTO-COMMIT >= 90%) + GỘP THÔNG MINH + NHẬT KÝ HOÀN TÁC 1 CHẠM
   - Tự điền trường trống, giữ dữ liệu mới hơn theo ngày văn bản, dừng báo khi xung đột.
   - Lưu delta phẫu thuật riêng từng file để Hoàn tác 1 chạm không ảnh hưởng file nạp sau.
   ========================================================================== */

function isIntakeAutoCommitEnabled() {
  try {
    if (typeof localStorage === 'undefined') return true;
    const v = localStorage.getItem(INTAKE_AUTOCOMMIT_KEY);
    return v === null ? true : v !== '0';
  } catch (_) {
    return true;
  }
}

function setIntakeAutoCommitEnabled(enabled) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(INTAKE_AUTOCOMMIT_KEY, enabled ? '1' : '0');
    }
  } catch (_) {}
  const chk = document.getElementById('chkIntakeAutoCommit');
  if (chk) chk.checked = !!enabled;
}

function toggleIntakeAutoCommitUi(checked) {
  setIntakeAutoCommitEnabled(!!checked);
  renderUniversalIntakeQueue();
}

function loadAutoIntakeLogs() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(AUTO_INTAKE_LOG_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

const AUTO_INTAKE_MEM_DELTAS = new Map();

function cleanupDroppedUndoDeltas(droppedEntries) {
  for (const e of (droppedEntries || [])) {
    const refKey = e && e.delta && e.delta._idbRef ? String(e.delta._idbRef) : '';
    if (refKey) {
      AUTO_INTAKE_MEM_DELTAS.delete(refKey);
      if (typeof deleteUndoBlob === 'function') {
        deleteUndoBlob(refKey).catch(() => {});
      }
    }
  }
}

function saveAutoIntakeLogs(list) {
  if (typeof localStorage === 'undefined') return;
  const src = Array.isArray(list) ? list : [];
  for (const cap of [40, 20, 10, 5, 1]) {
    try {
      const kept = src.slice(0, cap);
      localStorage.setItem(AUTO_INTAKE_LOG_KEY, JSON.stringify(kept));
      if (src.length > cap) cleanupDroppedUndoDeltas(src.slice(cap));
      return;
    } catch (_) {}
  }
}

function finalizeAutoIntakeLog(logObj) {
  const list = loadAutoIntakeLogs();
  list.unshift(logObj);
  saveAutoIntakeLogs(list);
  if (logObj.fingerprint) {
    recordIntakeFingerprint({
      fp: logObj.fingerprint,
      fileName: logObj.fileName,
      type: logObj.type,
      logId: logObj.id,
      committedAt: logObj.timestamp
    });
  }
  renderAutoIntakeLogUi();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
  return logObj;
}

function buildAutoIntakeLogPayload(entry, id, storedDelta) {
  return {
    id,
    timestamp: entry.timestamp || new Date().toISOString(),
    fileName: String(entry.fileName || 'file'),
    type: String(entry.type || ''),
    confidence: Number(entry.confidence) || 90,
    tabsUpdated: Array.isArray(entry.tabsUpdated) ? entry.tabsUpdated : [],
    summary: String(entry.summary || ''),
    warnings: Array.isArray(entry.warnings) ? entry.warnings : [],
    fingerprint: String(entry.fingerprint || ''),
    undone: false,
    undoneAt: '',
    delta: storedDelta
  };
}

function isHeavyAutoIntakeDelta(delta) {
  if (!delta || typeof delta !== 'object') return false;
  let rawLen = 0;
  try { rawLen = JSON.stringify(delta).length; } catch (_) { rawLen = 999999; }
  return rawLen > 16384 || (delta.domain === 'avatars' && !!delta.prevAvatar);
}

async function recordAutoIntakeLogAsync(entry) {
  const id = entry.id || ('alog_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6));
  let storedDelta = entry.delta || null;
  if (isHeavyAutoIntakeDelta(storedDelta)) {
    const refKey = 'auto_log_delta:' + id;
    AUTO_INTAKE_MEM_DELTAS.set(refKey, storedDelta);
    if (typeof putUndoBlob === 'function') {
      try { await putUndoBlob(refKey, storedDelta); } catch (_) {}
    }
    storedDelta = { _idbRef: refKey, domain: storedDelta.domain || '' };
  }
  return finalizeAutoIntakeLog(buildAutoIntakeLogPayload(entry, id, storedDelta));
}

function uiParseAnyDateMs(val) {
  const s = String(val || '').trim();
  if (!s) return 0;
  const mIso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (mIso) {
    const t = Date.UTC(Number(mIso[1]), Number(mIso[2]) - 1, Number(mIso[3]));
    return Number.isNaN(t) ? 0 : t;
  }
  const mDmy = /(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/.exec(s);
  if (mDmy) {
    let y = Number(mDmy[3]);
    if (y < 100) y += (y >= 50 ? 1900 : 2000);
    const t = Date.UTC(y, Number(mDmy[2]) - 1, Number(mDmy[1]));
    return Number.isNaN(t) ? 0 : t;
  }
  const mMy = /^(\d{1,2})[\/.\-](\d{4})$/.exec(s);
  if (mMy) {
    const t = Date.UTC(Number(mMy[2]), Number(mMy[1]), 0);
    return Number.isNaN(t) ? 0 : t;
  }
  const mY = /\b(19\d{2}|20\d{2})\b/.exec(s);
  if (mY) {
    return Date.UTC(Number(mY[1]), 11, 31);
  }
  return 0;
}

function uiExtractDocDateMs(text) {
  const s = String(text || '');
  if (!s) return 0;
  const vn = /ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(20\d{2})/i.exec(s);
  if (vn) {
    return Date.UTC(Number(vn[3]), Number(vn[2]) - 1, Number(vn[1]));
  }
  const labeledDmy = /(?:ng[àa]y\s+(?:l[ậa]p|k[ýy]|c[ấa]p|ban\s*h[àa]nh|[đd][ăa]ng\s*k[ýy]|so[ạa]n|ch[ứu]ng\s*nh[ậa]n)|[đd][àa]\s*n[ẵa]ng\s*,\s*ng[àa]y)[^\d\n]{0,20}(\d{1,2})[\/.\-](\d{1,2})[\/.\-](20\d{2})\b/i.exec(s);
  if (labeledDmy) {
    return Date.UTC(Number(labeledDmy[3]), Number(labeledDmy[2]) - 1, Number(labeledDmy[1]));
  }
  return 0;
}

/**
 * Đánh giá & Tự động ghi thẳng 1 tệp nếu đạt chuẩn:
 *   - Độ tin cậy phân loại >= 90%
 *   - Không trùng lặp nội dung đã nạp
 *   - Khớp 100% nhân sự Đội CHKN / Biển số & số hiệu xe
 *   - Quy tắc gộp thông minh: điền trường trống, ưu tiên ngày mới hơn, DỪNG HỎI nếu xung đột giá trị.
 */
async function tryAutoCommitIntakeItem(item) {
  if (!item) return { autoCommitted: false, status: 'skip', pauseReason: '' };
  if (item.isDuplicate) {
    return {
      autoCommitted: false,
      status: 'duplicate',
      pauseReason: `♻️ Tệp trùng nội dung với "${item.duplicateOf ? item.duplicateOf.fileName : 'tệp trước đó'}" — đã tự bỏ qua`
    };
  }
  if (Number(item.confidence || 0) < 90) {
    return {
      autoCommitted: false,
      status: 'low_confidence',
      pauseReason: `🟡 Độ tin cậy ${item.confidence}% (< 90%) — dừng để bạn xác nhận loại tệp`
    };
  }

  const rawBody = String(item.preOcrText || item.page1OcrText || '').trim();

  // -------------------------------------------------------------------------
  // 1. ĐƠN / GIẤY NGHỈ PHÉP -> Tab 11 (Sổ phép) + Tab 2 (Lịch trực) + Tab 3 (Chấm công)
  // -------------------------------------------------------------------------
  if (item.type === 'leave_slip') {
    if (typeof parseLeaveSlipText !== 'function' || typeof mergeIntoAnnualLedger !== 'function' || typeof annualLedger === 'undefined') {
      return { autoCommitted: false, status: 'unsupported_env', pauseReason: '' };
    }
    let slipText = rawBody;
    if (!slipText && typeof extractTextFromAnySlipFile === 'function') {
      try { slipText = await extractTextFromAnySlipFile(item.file, null); } catch (_) {}
    }
    // Bắt buộc văn bản có mốc ngày rõ ràng (không tự ghi ngày hôm nay mặc định nếu OCR sót ngày)
    if (!/\b\d{1,2}\s*[\/\-\.]\s*\d{1,2}(?:\s*[\/\-\.]\s*\d{2,4})?\b/.test(slipText)) {
      return { autoCommitted: false, status: 'missing_date', pauseReason: '⚠️ Chưa đọc rõ ngày nghỉ trên giấy phép — cần kiểm tra tay' };
    }
    const slips = parseLeaveSlipText(slipText, item.name) || [];
    if (!slips.length) {
      return { autoCommitted: false, status: 'unmatched_staff', pauseReason: '⚠️ Chưa khớp được nhân sự Đội CHKN trên giấy phép' };
    }
    const normBody = uiNorm(slipText);
    for (const s of slips) {
      if (!s.pid || !s.from || !s.to) {
        return { autoCommitted: false, status: 'incomplete', pauseReason: '⚠️ Thiếu mã nhân sự hoặc khoảng ngày nghỉ' };
      }
      const hasExactName = uiNorm(s.name).length >= 5 && normBody.includes(uiNorm(s.name));
      const cleanCode = String(s.mnv || '').replace(/\D+/g, '').replace(/^0+/, '');
      const hasExactMnv = cleanCode.length >= 4 && new RegExp(`\\b0*${cleanCode}\\b`).test(slipText);
      if (!hasExactName && !hasExactMnv) {
        return { autoCommitted: false, status: 'fuzzy_staff', pauseReason: `🟡 Tên nhân sự "${s.name}" khớp mờ — cần duyệt xác nhận` };
      }
      // Kiểm tra xung đột loại phép trên cùng ngày
      const dates = typeof anExpandDates === 'function' ? anExpandDates(s.from, s.to) : [s.from];
      for (const iso of dates) {
        const conflictLv = (annualLedger.leaveEntries || []).find(e =>
          e.date === iso && uiNorm(e.name) === uiNorm(s.name) && e.code && e.code !== s.code
        );
        if (conflictLv) {
          return {
            autoCommitted: false,
            status: 'conflict',
            pauseReason: `⚠️ Xung đột ngày ${iso} của ${s.name}: Sổ đang ghi "${conflictLv.code}" ≠ giấy mới "${s.code}"`
          };
        }
      }
    }

    // Kiểm tra cảnh báo thiếu quân số ca trực trước khi ghi
    const warnings = [];
    if (typeof checkShiftShortageForLeaveSlip === 'function') {
      for (const s of slips) {
        const sh = checkShiftShortageForLeaveSlip(s);
        if (sh && sh.level === 'warn' && sh.text) warnings.push(`${s.name}: ${sh.text}`);
      }
    }

    const beforeAnnualLeaveIds = new Set((annualLedger.leaveEntries || []).map(x => x.id));
    const beforeAnnualOtIds = new Set((annualLedger.otEntries || []).map(x => x.id));
    const addedStateLeaveIds = [];
    const beforeDigest = annualLedger.lastCapturedSchedDigest || '';

    const newLeaves = [];
    for (const s of slips) {
      const dates = typeof anExpandDates === 'function' ? anExpandDates(s.from, s.to) : [s.from];
      for (const iso of dates) {
        newLeaves.push({
          date: iso, pid: s.pid, mnv: s.mnv, name: s.name, team: s.team,
          code: s.code, doc: s.doc, source: s.source
        });
      }
    }
    const { addedLv } = mergeIntoAnnualLedger(newLeaves, []);
    let pushedToSched = 0;
    let addedOt = 0;
    if (typeof state !== 'undefined' && state && Array.isArray(state.leaves)) {
      for (const s of slips) {
        const dup = state.leaves.some(x => x.pid === s.pid && x.code === s.code && x.from === s.from && x.to === s.to);
        if (!dup) {
          const nextId = typeof uid === 'function' ? uid() : (Date.now() + Math.floor(Math.random() * 1000));
          state.leaves.push({ id: nextId, pid: s.pid, code: s.code, from: s.from, to: s.to, doc: s.doc || '' });
          addedStateLeaveIds.push(nextId);
          pushedToSched++;
        }
      }
      if (pushedToSched > 0) {
        if (typeof generateSchedule === 'function') generateSchedule(true);
        if (typeof saveState === 'function') saveState();
        if (typeof renderAll === 'function') renderAll();
        if (typeof captureCurrentScheduleToAnnualLedger === 'function') {
          const cap = captureCurrentScheduleToAnnualLedger();
          addedOt = (cap && cap.addedOt) || 0;
        }
      }
    }
    if (typeof saveAnnualLedger === 'function') saveAnnualLedger();
    if (typeof renderAnnualTab === 'function') renderAnnualTab();

    const addedAnnualLeaveIds = (annualLedger.leaveEntries || []).filter(x => !beforeAnnualLeaveIds.has(x.id)).map(x => x.id);
    const addedAnnualOtIds = (annualLedger.otEntries || []).filter(x => !beforeAnnualOtIds.has(x.id)).map(x => x.id);
    const summaryTxt = slips.map(s => `${s.name} (${s.code}: ${s.from} → ${s.to})`).join(', ')
      + ` · +${addedLv} ngày phép${addedOt ? `, +${addedOt} lượt TC` : ''}`;

    const logEntry = await recordAutoIntakeLogAsync({
      fileName: item.name,
      type: 'leave_slip',
      confidence: item.confidence,
      tabsUpdated: ['Tab 11 (Sổ phép)', 'Tab 2 (Lịch trực)', 'Tab 3 (Chấm công)'],
      summary: summaryTxt,
      warnings,
      fingerprint: item.fingerprint,
      delta: {
        domain: 'leave_slip',
        addedAnnualLeaveIds,
        addedAnnualOtIds,
        addedStateLeaveIds,
        beforeDigest
      }
    });
    return { autoCommitted: true, logEntry, summary: summaryTxt };
  }

  // -------------------------------------------------------------------------
  // 2. PHƯƠNG TIỆN & THIẾT BỊ PCCC -> Tab 10 + Cảnh báo Tab 0
  // -------------------------------------------------------------------------
  if (item.type === 'equipment') {
    if (typeof parseSingleEquipFile !== 'function' || typeof equipItems === 'undefined' || !Array.isArray(equipItems) || typeof saveEquipItems !== 'function') {
      return { autoCommitted: false, status: 'unsupported_env', pauseReason: '' };
    }
    const preParsed = (rawBody || (item.preOcrTables && item.preOcrTables.length))
      ? { text: rawBody, tables: item.preOcrTables || [] }
      : null;
    let parsedRes = null;
    try { parsedRes = await parseSingleEquipFile(item.file, preParsed); } catch (_) {}
    const candidates = Array.isArray(parsedRes) ? parsedRes : ((parsedRes && parsedRes.items) || []);
    if (!candidates.length) {
      return { autoCommitted: false, status: 'empty_parse', pauseReason: '⚠️ Chưa trích xuất được thông tin xe/thiết bị rõ ràng — cần kiểm tra' };
    }

    const isUnstructuredOcr = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'pdf'].includes(item.ext)
      && !(Array.isArray(item.preOcrTables) && item.preOcrTables.length > 0);
    const docDateMs = uiExtractDocDateMs(rawBody);
    const mergePlans = [];

    for (const cand of candidates) {
      if (cand.plateNo && typeof repairOcrPlateNo === 'function') {
        const rep = repairOcrPlateNo(cand.plateNo);
        if (rep.valid) cand.plateNo = rep.plateNo;
        else return { autoCommitted: false, status: 'suspect_plate', pauseReason: `⚠️ Biển số "${cand.plateNo}" nghi ngờ đọc nhầm — cần kiểm tra` };
      }
      if (typeof sanitizeOcrFieldValue === 'function') {
        for (const df of ['expiry', 'insuranceExpiry']) {
          if (cand[df]) {
            const sv = sanitizeOcrFieldValue(cand[df], df, df);
            if (sv.suspect) {
              return { autoCommitted: false, status: 'suspect_date', pauseReason: `⚠️ Hạn "${cand[df]}" chưa rõ định dạng ngày — cần kiểm tra` };
            }
            cand[df] = sv.value;
          }
        }
      }

      let existing = typeof findMatchingExistingEquip === 'function' ? findMatchingExistingEquip(cand, equipItems) : null;
      if (!existing && typeof fuzzyMatchEquipOcrItem === 'function') {
        const fm = fuzzyMatchEquipOcrItem(cand, equipItems);
        if (fm && fm.isExact) existing = fm.item;
        else if (fm && !fm.isExact) {
          return { autoCommitted: false, status: 'fuzzy_equip', pauseReason: `🟡 Biển số / Tên "${cand.name}" khớp gần đúng với "${fm.item.name}" — cần duyệt` };
        }
      }

      if (!existing && isUnstructuredOcr) {
        return { autoCommitted: false, status: 'new_unverified_equip', pauseReason: `🟡 Phát hiện mục mới "${cand.name}" từ ảnh/PDF — cần xác nhận trước khi thêm mới` };
      }

      if (existing) {
        // Kiểm tra xung đột trường định danh cốt lõi khi cả cũ và mới đều có dữ liệu
        const normCmp = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (existing.plateNo && cand.plateNo && normCmp(existing.plateNo) !== normCmp(cand.plateNo)) {
          return {
            autoCommitted: false,
            status: 'conflict',
            pauseReason: `⚠️ Xung đột Biển số của "${existing.name}": Kho đang có "${existing.plateNo}" ≠ file mới "${cand.plateNo}"`
          };
        }
        if (existing.year && cand.year && normCmp(existing.year) !== normCmp(cand.year)) {
          return {
            autoCommitted: false,
            status: 'conflict',
            pauseReason: `⚠️ Xung đột Năm SX của "${existing.name}": "${existing.year}" ≠ "${cand.year}"`
          };
        }
      }
      mergePlans.push({ cand, existing });
    }

    const addedIds = [];
    const addedWritten = {};
    const updatedBefore = [];
    let addedCnt = 0, updatedCnt = 0;
    const nowIso = new Date().toISOString();

    for (const { cand, existing } of mergePlans) {
      if (existing) {
        const beforeSnap = JSON.parse(JSON.stringify(existing));
        let changed = false;

        // 1. Điền các trường đang trống
        for (const f of ['plateNo', 'assetCode', 'brandModel', 'capacity', 'year', 'location', 'specsShort', 'note']) {
          const nv = String(cand[f] || '').trim();
          const ov = String(existing[f] || '').trim();
          if (nv && !ov) {
            existing[f] = nv;
            changed = true;
          } else if (nv && ov && nv !== ov && docDateMs > 0 && docDateMs > uiParseAnyDateMs(existing.updatedAt)) {
            existing[f] = nv;
            changed = true;
          }
        }
        // 2. Trường ngày hạn (Đăng kiểm / Kiểm định / Bảo hiểm): giữ mốc ngày MỚI HƠN
        for (const df of ['expiry', 'insuranceExpiry']) {
          const nv = String(cand[df] || '').trim();
          if (!nv) continue;
          const ov = String(existing[df] || '').trim();
          if (!ov || uiParseAnyDateMs(nv) >= uiParseAnyDateMs(ov)) {
            if (ov !== nv) {
              existing[df] = nv;
              changed = true;
            }
          }
        }
        if (Number.isFinite(Number(cand.qty)) && Number(cand.qty) > 0 && Number(cand.qty) !== Number(existing.qty) && !isUnstructuredOcr) {
          existing.qty = Number(cand.qty);
          changed = true;
        }
        if (changed) {
          existing.sourceFile = item.name;
          existing.updatedAt = nowIso;
          updatedBefore.push({
            id: existing.id,
            snapshot: beforeSnap,
            written: JSON.parse(JSON.stringify(existing)),
            afterUpdatedAt: nowIso
          });
          updatedCnt++;
        }
      } else if (typeof normalizeEquipItem === 'function') {
        const newObj = normalizeEquipItem({
          ...cand,
          id: 'eq_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
          sourceFile: item.name,
          updatedAt: nowIso
        });
        if (newObj) {
          equipItems.push(newObj);
          addedIds.push(newObj.id);
          addedWritten[newObj.id] = JSON.parse(JSON.stringify(newObj));
          addedCnt++;
        }
      }
    }

    saveEquipItems();
    if (typeof renderEquipTab === 'function') renderEquipTab();
    if (typeof renderDashActionStrip === 'function') renderDashActionStrip();

    const summaryTxt = (addedCnt || updatedCnt)
      ? `Kho PT/TB: +${addedCnt} mới, ${updatedCnt} cập nhật (${mergePlans.slice(0, 3).map(p => (p.existing || p.cand).name).join(', ')})`
      : `Kho PT/TB đã có sẵn dữ liệu mới nhất (${mergePlans.length} mục khớp 100%)`;

    const logEntry = await recordAutoIntakeLogAsync({
      fileName: item.name,
      type: 'equipment',
      confidence: item.confidence,
      tabsUpdated: ['Tab 10 (Phương tiện & TB)', 'Tab 0 (Cảnh báo hạn)'],
      summary: summaryTxt,
      fingerprint: item.fingerprint,
      delta: { domain: 'equipment', addedIds, addedWritten, updatedBefore }
    });
    return { autoCommitted: true, logEntry, summary: summaryTxt };
  }

  // -------------------------------------------------------------------------
  // 3. THÔNG TIN / HỒ SƠ CÁ NHÂN A–Z -> Tab 5 (Info Hub)
  // -------------------------------------------------------------------------
  if (item.type === 'personal_info') {
    if (typeof records === 'undefined' || !Array.isArray(records) || !records.length || typeof saveAllToDB !== 'function') {
      return { autoCommitted: false, status: 'unsupported_env', pauseReason: '' };
    }
    let rawEntries = [];
    try {
      if ((rawBody || (item.preOcrTables && item.preOcrTables.length)) && typeof infoHubParseFromOcrResult === 'function') {
        rawEntries = infoHubParseFromOcrResult({ ok: true, text: rawBody, tables: item.preOcrTables || [] }, item.name) || [];
      } else if (typeof infoHubParseSingleFile === 'function') {
        rawEntries = await infoHubParseSingleFile(item.file) || [];
      }
    } catch (_) {}
    if (!rawEntries.length) {
      return { autoCommitted: false, status: 'empty_parse', pauseReason: '⚠️ Chưa bóc tách được trường hồ sơ rõ ràng — cần kiểm tra ở Tab 5' };
    }

    const docDateMs = uiExtractDocDateMs(rawBody);
    const immutableKeys = new Set(['cccd', 'ngaySinh', 'gioiTinh']);
    const eqVal = (a, b, k) => typeof infoHubValEquals === 'function'
      ? infoHubValEquals(a, b, k)
      : String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

    const plansByMnv = new Map();
    for (const entry of rawEntries) {
      const meta = entry.fieldMeta || {};
      const suspectKey = Object.keys(meta).find(k => meta[k] && meta[k].suspect);
      if (suspectKey) {
        return {
          autoCommitted: false,
          status: 'suspect_field',
          pauseReason: `⚠️ Dữ liệu nghi ngờ lỗi định dạng (${meta[suspectKey].reason || suspectKey}) — cần kiểm tra`
        };
      }
      const match = typeof infoHubFindStaffMatch === 'function'
        ? infoHubFindStaffMatch(entry)
        : (typeof fuzzyMatchChknStaff === 'function' ? fuzzyMatchChknStaff(entry, records) : null);
      if (!match || !match.record || match.isFuzzyMatch) {
        return {
          autoCommitted: false,
          status: 'unmatched_or_fuzzy',
          pauseReason: `🟡 Nhân sự "${entry.hoTen || entry.mnv || '?'}" khớp mờ hoặc chưa có trong Đội — cần duyệt ở Tab 5`
        };
      }

      const rec = match.record;
      if (!plansByMnv.has(rec.mnv)) {
        plansByMnv.set(rec.mnv, { rec, stdToWrite: {}, extraToWrite: {} });
      }
      const plan = plansByMnv.get(rec.mnv);

      for (const [k, v] of Object.entries(entry.stdFields || {})) {
        if (k === 'mnv' || k === 'hoTen' || !String(v || '').trim()) continue;
        const nv = String(v).trim();
        const ov = String(rec[k] || '').trim();
        if (!ov) {
          plan.stdToWrite[k] = nv;
        } else if (!eqVal(ov, nv, k)) {
          if (immutableKeys.has(k) || !(docDateMs > 0 && docDateMs > uiParseAnyDateMs(rec.updatedAt))) {
            return {
              autoCommitted: false,
              status: 'conflict',
              pauseReason: `⚠️ Xung đột "${k}" của ${rec.hoTen}: Hồ sơ "${ov}" ≠ file mới "${nv}" — cần chọn bản chuẩn`
            };
          }
          plan.stdToWrite[k] = nv;
        }
      }

      for (const [k, v] of Object.entries(entry.extraFields || {})) {
        if (!k || !String(v || '').trim()) continue;
        const nv = String(v).trim();
        const ov = String((rec.extraFields && rec.extraFields[k]) || '').trim();
        if (!ov) {
          plan.extraToWrite[k] = nv;
        } else if (!eqVal(ov, nv, k)) {
          if (!(docDateMs > 0 && docDateMs > uiParseAnyDateMs(rec.updatedAt))) {
            return {
              autoCommitted: false,
              status: 'conflict',
              pauseReason: `⚠️ Xung đột mục "${k}" của ${rec.hoTen}: "${ov}" ≠ "${nv}"`
            };
          }
          plan.extraToWrite[k] = nv;
        }
      }
    }

    const updatedBefore = [];
    let touchedPeople = 0, touchedFields = 0;
    const nowIso = new Date().toISOString();

    for (const { rec, stdToWrite, extraToWrite } of plansByMnv.values()) {
      const sKeys = Object.keys(stdToWrite);
      const eKeys = Object.keys(extraToWrite);
      if (!sKeys.length && !eKeys.length) continue;

      const prevStd = {};
      const prevExtra = {};
      const writtenStd = {};
      const writtenExtra = {};
      for (const k of sKeys) { prevStd[k] = rec[k] ?? ''; rec[k] = stdToWrite[k]; writtenStd[k] = stdToWrite[k]; }
      if (!rec.extraFields || typeof rec.extraFields !== 'object') rec.extraFields = {};
      for (const k of eKeys) { prevExtra[k] = rec.extraFields[k] ?? null; rec.extraFields[k] = extraToWrite[k]; writtenExtra[k] = extraToWrite[k]; }
      const prevUpdatedAt = rec.updatedAt || '';
      rec.updatedAt = nowIso;

      updatedBefore.push({ mnv: rec.mnv, prevStd, prevExtra, writtenStd, writtenExtra, prevUpdatedAt, afterUpdatedAt: nowIso });
      touchedPeople++;
      touchedFields += sKeys.length + eKeys.length;
    }

    if (touchedFields > 0) {
      await saveAllToDB(records);
      if (typeof renderMainTable === 'function') renderMainTable();
      if (typeof renderInfoHubStats === 'function') renderInfoHubStats();
    }

    const summaryTxt = touchedFields > 0
      ? `Hồ sơ A–Z: tự điền/cập nhật ${touchedFields} trường cho ${touchedPeople} nhân sự`
      : `Hồ sơ A–Z đã đầy đủ (${plansByMnv.size} nhân sự khớp 100%, không có trường thiếu)`;

    const logEntry = await recordAutoIntakeLogAsync({
      fileName: item.name,
      type: 'personal_info',
      confidence: item.confidence,
      tabsUpdated: ['Tab 5 (Hồ sơ A–Z)'],
      summary: summaryTxt,
      fingerprint: item.fingerprint,
      delta: { domain: 'personal_info', updatedBefore }
    });
    return { autoCommitted: true, logEntry, summary: summaryTxt };
  }

  // -------------------------------------------------------------------------
  // 4. QUYẾT ĐỊNH / KẾT QUẢ ĐÀO TẠO -> Tab 5 + Tab 6 + Tab 8 + Tab 0
  // -------------------------------------------------------------------------
  if (item.type === 'training_decision' && (item.subKind === 'ocr_pdf' || item.subKind === 'ocr_image')) {
    if (
      typeof records === 'undefined' || !Array.isArray(records) || !records.length ||
      typeof subjectCatalog === 'undefined' || !Array.isArray(subjectCatalog) || !subjectCatalog.length ||
      typeof matchSubjectSmart !== 'function' || typeof matchStaffInWindow !== 'function' ||
      typeof cleanForMatch !== 'function' || typeof saveAllToDB !== 'function'
    ) {
      return { autoCommitted: false, status: 'unsupported_env', pauseReason: '' };
    }

    // Nếu PDF nhiều trang mới đọc Trang 1 ở bước Pre-OCR -> đọc nốt toàn văn qua Google Drive OCR trước khi quyết định Auto-Commit
    let fullDocText = item.preOcrText || '';
    if (!fullDocText && item.ext === 'pdf' && uiCanUseGoogleDriveOcr()) {
      try {
        const gRes = await runGoogleDriveOcrForFile(item.file);
        if (gRes && gRes.ok && gRes.text) {
          fullDocText = gRes.text;
          item.preOcrText = gRes.text;
          if (gRes.fileId) item.driveFileId = gRes.fileId;
        }
      } catch (_) {}
    }
    if (!fullDocText) fullDocText = item.page1OcrText || '';
    if (fullDocText.length < 25) {
      return { autoCommitted: false, status: 'empty_ocr', pauseReason: '⚠️ Văn bản QĐ chưa đủ chữ — chuyển sang Tab 6 quét chi tiết' };
    }

    let preCanCu = '';
    let cleanQdCode = '';
    let signDate = '';
    let signYear = '';
    let decisionStr = '';
    let detectedCourseName = '';
    let explicitRetrain = '';
    if (typeof parseTrainingDecisionHeader === 'function') {
      const hdr = parseTrainingDecisionHeader(fullDocText, { allowBodyDateFallback: true, allowFallbackCourseTitle: false });
      preCanCu = hdr.preCanCu;
      cleanQdCode = hdr.cleanQdCode;
      signDate = hdr.signDate;
      signYear = hdr.signYear;
      decisionStr = hdr.decisionStr;
      detectedCourseName = hdr.detectedCourseName;
      explicitRetrain = hdr.explicitRetrain;
    } else {
      preCanCu = fullDocText.split(/\bCăn\s+cứ\b/i)[0] || fullDocText.slice(0, 1800);
      const qdRegex = /(?:Số|SỐ|kèm theo Quyết định số)\s*[:.]?\s*(\d{1,6}\s*\/\s*(?:QĐ|QD|GCN|TB)[0-9A-ZĐ\/\-]*)/i;
      const qdMatch = preCanCu.match(qdRegex) || fullDocText.match(qdRegex);
      cleanQdCode = qdMatch ? qdMatch[1].replace(/\s+/g, '') : '';
      const fullDateRegex = /ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(20\d{2})/i;
      const slashDateRegex = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/;
      const dateMatch = preCanCu.match(fullDateRegex) || preCanCu.match(slashDateRegex) || fullDocText.match(fullDateRegex);
      if (dateMatch) {
        signDate = `${String(dateMatch[1]).padStart(2, '0')}/${String(dateMatch[2]).padStart(2, '0')}/${dateMatch[3]}`;
        signYear = String(dateMatch[3]);
      }
      decisionStr = cleanQdCode ? `${cleanQdCode} ngày ${signDate}` : `Quyết định ngày ${signDate}`;
      const multiLineVv = preCanCu.match(/(?:V\/v|Về việc)\s+([\s\S]{12,320}?)(?=\n\s*(?:GIÁM ĐỐC|TỔNG GIÁM ĐỐC|CHỦ TỊCH|CĂN CỨ|QUYẾT ĐỊNH)|\n\n|$)/i);
      if (multiLineVv) {
        detectedCourseName = multiLineVv[1].replace(/\s+/g, ' ').trim()
          .replace(/^công nhận kết quả\s+(?:khóa học|lớp học|huấn luyện|đào tạo)?\s*/i, '')
          .replace(/\s+cho cán bộ,\s*nhân viên[\s\S]*$/i, '')
          .trim();
      }
      const retrainMatch = fullDocText.match(/(?:thời hạn huấn luyện[^\n:]*|đào tạo lại[^\n:]*|hiệu lực đến)\s*:\s*(?:trước\s+)?(?:tháng\s+|ngày\s+)?(\d{1,2}\/\d{1,2}\/20\d{2}|\d{1,2}\/20\d{2}|20\d{2})/i);
      if (retrainMatch) explicitRetrain = retrainMatch[1].trim();
    }
    if (!signDate) {
      return { autoCommitted: false, status: 'missing_sign_date', pauseReason: '🟡 Chưa rõ ngày ký Quyết định — mở Tab 6 để bạn kiểm tra năm học' };
    }
    const countMatchedSubjectsInText = rawTxt => {
      const hayOrig = uiNorm(rawTxt || '');
      if (!hayOrig || !Array.isArray(subjectCatalog)) return 0;
      const candidates = subjectCatalog
        .map(s => {
          const core = uiNorm(String((s && (s.name || s.chuyenDe)) || '').replace(/\([^)]*\)/g, ' '));
          return { stt: s && s.stt, core };
        })
        .filter(x => x.core && x.core.length >= 6)
        .sort((a, b) => b.core.length - a.core.length);
      let hay = hayOrig;
      const hitStts = new Set();
      for (const c of candidates) {
        if (hay.includes(c.core)) {
          hitStts.add(String(c.stt ?? c.core));
          hay = hay.split(c.core).join(' ');
        }
      }
      return hitStts.size;
    };
    const matchedSubCount = countMatchedSubjectsInText(`${detectedCourseName}\n${preCanCu}`);
    if (matchedSubCount >= 2) {
      return {
        autoCommitted: false,
        status: 'unknown_subject',
        pauseReason: `🟡 Phát hiện ${matchedSubCount} chuyên đề trong cùng văn bản — chuyển sang Tab 6 để chọn đúng từng môn`
      };
    }
    const matchedSubject = matchSubjectSmart(detectedCourseName, preCanCu);
    if (!matchedSubject) {
      return {
        autoCommitted: false,
        status: 'unknown_subject',
        pauseReason: '🟡 Chuyên đề huấn luyện mới hoặc nhiều môn — chuyển sang Tab 6 để chọn đúng môn'
      };
    }

    const cycle = Number(matchedSubject.cycle ?? 3);
    const retrainVal = explicitRetrain
      ? explicitRetrain
      : (cycle === 0 ? 'Không thời hạn' : `${signDate.slice(0, 6)}${Number(signYear) + cycle}`);

    const lines = fullDocText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const codeRegex = /\b(20\d{2}\s*\/\s*[A-Z0-9Đ\-\s]{2,25}\s*\/\s*[A-Z0-9\-]{1,15}(?:\s*\/\s*[A-Z0-9&\-]{2,15}){0,3}|[A-Z0-9\-]{3,15}\/(?:DAD|HAN|VCL|TATLĐ|CHK)[A-Z0-9\/\-]*)\b/i;
    const foundMap = new Map();

    for (const rawWin of lines) {
      const cleanWin = cleanForMatch(rawWin);
      if (cleanWin.length < 5) continue;
      const compactWin = cleanWin.replace(/\s+/g, '');
      const cm = rawWin.match(codeRegex);
      const extractedCode = cm ? cm[1].replace(/\s+/g, '') : '';
      for (const staff of records) {
        const res = matchStaffInWindow(cleanWin, compactWin, rawWin, staff);
        if (res) {
          const prev = foundMap.get(staff.mnv);
          if (!prev || res.tier < prev.tier || (!prev.code && extractedCode)) {
            foundMap.set(staff.mnv, {
              mnv: staff.mnv,
              hoTen: staff.hoTen,
              tier: res.tier,
              code: extractedCode || (prev ? prev.code : ''),
              rawLine: rawWin
            });
          }
        }
      }
    }

    const matchedRows = Array.from(foundMap.values());
    if (!matchedRows.length) {
      return { autoCommitted: false, status: 'no_staff_matched', pauseReason: '⚠️ Chưa tìm thấy nhân sự Đội CHKN nào trong Quyết định' };
    }
    for (const row of matchedRows) {
      if (row.tier > 2) {
        return { autoCommitted: false, status: 'fuzzy_staff', pauseReason: `🟡 Tên "${row.hoTen}" khớp gần đúng — dừng để duyệt tại Tab 6` };
      }
      const rowNorm = uiNorm(row.rawLine);
      if (/\b(?:gi[áa]o\s*vi[êe]n|gi[ảa]ng\s*vi[êe]n|c[áa]n\s*b[ộo]\s*coi\s*thi|kh[ôo]ng\s*[đd][ạa]t|tr[ươu][ợo]t|v[ắa]ng\s*thi|n[ơo]i\s*nh[ậa]n|k[íi]nh\s*g[ửu]i|k[ýy]\s*thay)\b/i.test(row.rawLine)
        || /\b(?:giao\s*vien|giang\s*vien|can\s*bo\s*coi\s*thi|khong\s*dat|truot|vang\s*thi|noi\s*nhan|kinh\s*gui|ky\s*thay)\b/.test(rowNorm)) {
        return { autoCommitted: false, status: 'teacher_role', pauseReason: `🟡 "${row.hoTen}" có từ khóa vai trò/trạng thái loại trừ — dừng để kiểm tra` };
      }
    }

    // Kiểm tra quy tắc gộp thông minh theo năm học & căn cứ
    const prevByMnv = [];
    const histEntries = [];
    const recMap = new Map(records.map(r => [r.mnv, r]));

    for (const row of matchedRows) {
      const rec = recMap.get(row.mnv);
      if (!rec) continue;
      if (!Array.isArray(rec.trainings)) rec.trainings = [];
      const tIdx = rec.trainings.findIndex(t => Number(t.stt) === Number(matchedSubject.stt));
      const curT = tIdx >= 0 ? rec.trainings[tIdx] : null;
      const curYearM = curT && curT.namHoc ? String(curT.namHoc).match(/\b(20\d{2})\b/) : null;
      const curYearNum = curYearM ? Number(curYearM[1]) : 0;
      const newYearNum = Number(signYear);
      const newCanCu = [row.code ? `Mã KH: ${row.code}` : '', decisionStr].filter(Boolean).join(' — ');

      if (curYearNum > newYearNum) {
        // Hồ sơ hiện có đã có khóa học năm mới hơn -> giữ nguyên bản mới hơn
        continue;
      }
      if (curYearNum === newYearNum && curT && curT.canCu && !/^\*|^chưa/i.test(curT.canCu.trim())) {
        const curCanCuTrim = String(curT.canCu).trim();
        const diffQd = cleanQdCode && !curCanCuTrim.includes(cleanQdCode);
        const diffNoQd = !cleanQdCode && curCanCuTrim !== String(decisionStr || '').trim() && !curCanCuTrim.endsWith(String(decisionStr || '').trim());
        if (diffQd || diffNoQd) {
          return {
            autoCommitted: false,
            status: 'conflict',
            pauseReason: `⚠️ ${rec.hoTen} đã có KQ năm ${signYear} theo căn cứ khác ("${curT.canCu}") — cần duyệt`
          };
        }
      }
      prevByMnv.push({
        mnv: rec.mnv,
        row,
        newCanCu,
        hadEntry: tIdx >= 0,
        prevTraining: curT ? JSON.parse(JSON.stringify(curT)) : null,
        prevUpdatedAt: rec.updatedAt || ''
      });
    }

    const nowIso = new Date().toISOString();
    for (const p of prevByMnv) {
      const rec = recMap.get(p.mnv);
      const tIdx = rec.trainings.findIndex(t => Number(t.stt) === Number(matchedSubject.stt));
      const nextT = {
        stt: matchedSubject.stt,
        chuyenDe: matchedSubject.name,
        namHoc: signYear,
        daoTaoLai: retrainVal,
        canCu: p.newCanCu
      };
      if (tIdx >= 0) rec.trainings[tIdx] = nextT;
      else rec.trainings.push(nextT);
      rec.updatedAt = nowIso;
      p.writtenTraining = JSON.parse(JSON.stringify(nextT));
      p.afterUpdatedAt = nowIso;

      histEntries.push({
        mnv: rec.mnv,
        hoTen: rec.hoTen,
        newYear: signYear,
        newRetrain: retrainVal,
        newCanCu: p.newCanCu,
        prev: p.prevTraining
          ? { namHoc: p.prevTraining.namHoc, daoTaoLai: p.prevTraining.daoTaoLai, canCu: p.prevTraining.canCu }
          : null
      });
    }

    let historyBatchId = '';
    if (histEntries.length && typeof recordTrainingUpdateHistory === 'function') {
      recordTrainingUpdateHistory({
        source: 'Tự động 360°',
        subjectStt: matchedSubject.stt,
        subjectName: matchedSubject.name,
        isNewSubject: false,
        year: signYear,
        retrain: retrainVal,
        decision: decisionStr,
        entries: histEntries
      });
      if (typeof loadTrainingUpdateHistory === 'function') {
        const latest = loadTrainingUpdateHistory()[0];
        if (latest && latest.id) historyBatchId = latest.id;
      }
    }

    if (prevByMnv.length) {
      await saveAllToDB(records);
      if (typeof renderMainTable === 'function') renderMainTable();
      if (typeof renderRadar === 'function') renderRadar();
      if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
    }

    const summaryTxt = `${matchedSubject.name}: cập nhật ${prevByMnv.length}/${matchedRows.length} nhân sự (${decisionStr})`;
    const logEntry = await recordAutoIntakeLogAsync({
      fileName: item.name,
      type: 'training_decision',
      confidence: item.confidence,
      tabsUpdated: ['Tab 5 (Hồ sơ ĐT)', 'Tab 6 (Lịch sử ĐT)', 'Tab 8 (Hạn CC)', 'Tab 0 (Cảnh báo)'],
      summary: summaryTxt,
      fingerprint: item.fingerprint,
      delta: {
        domain: 'training_decision',
        subjectStt: matchedSubject.stt,
        historyBatchId,
        prevByMnv: prevByMnv.map(p => ({
          mnv: p.mnv,
          hadEntry: p.hadEntry,
          prevTraining: p.prevTraining,
          writtenTraining: p.writtenTraining,
          prevUpdatedAt: p.prevUpdatedAt,
          afterUpdatedAt: p.afterUpdatedAt
        }))
      }
    });
    return { autoCommitted: true, logEntry, summary: summaryTxt };
  }

  // -------------------------------------------------------------------------
  // 5. ẢNH THẺ 3×4 NHÂN SỰ -> Tab 5
  // -------------------------------------------------------------------------
  if (item.type === 'avatars') {
    if (typeof records === 'undefined' || !Array.isArray(records) || !records.length || typeof saveAllToDB !== 'function') {
      return { autoCommitted: false, status: 'unsupported_env', pauseReason: '' };
    }
    const mimeRaw = String((item.file && item.file.type) || '').trim();
    const isImgFile = /^image\/(png|jpe?g|webp|gif|bmp)$/i.test(mimeRaw)
      || (!mimeRaw && /\.(png|jpe?g|webp|gif|bmp)$/i.test(String(item.name || '')));
    if (!isImgFile) {
      return { autoCommitted: false, status: 'invalid_avatar_type', pauseReason: '⚠️ Tệp ảnh thẻ không đúng định dạng ảnh (JPG/PNG/WEBP)' };
    }
    const rawFn = uiNorm(item.name);
    const hits = records.filter(r => {
      const cleanCode = String(r.mnv || '').replace(/\D+/g, '').replace(/^0+/, '');
      const cleanName = uiNorm(r.hoTen);
      const codeMatch = cleanCode.length >= 4 && new RegExp(`(?:^|\\D)0*${cleanCode}(?:\\D|$)`).test(String(item.name || ''));
      return codeMatch || (cleanName.length >= 6 && rawFn.includes(cleanName));
    });
    if (hits.length !== 1) {
      return { autoCommitted: false, status: 'ambiguous_avatar', pauseReason: '🟡 Cần xác nhận gán đúng nhân sự cho ảnh thẻ ở Tab 5' };
    }
    const b64 = await uiFileToBase64(item.file);
    if (!b64) return { autoCommitted: false, status: 'empty_avatar', pauseReason: '' };
    const mime = /^image\//i.test(mimeRaw) ? mimeRaw : 'image/jpeg';
    let finalDataUrl = `data:${mime};base64,${b64}`;
    if (typeof compressAvatar === 'function') {
      try {
        const compressed = await compressAvatar(finalDataUrl);
        if (compressed && /^data:image\//i.test(compressed)) finalDataUrl = compressed;
      } catch (_) {}
    }
    const hashStr = s => {
      const str = String(s || '');
      let h = 2166136261;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return `${str.length}:${(h >>> 0).toString(16)}`;
    };
    const rec = hits[0];
    const prevAvatar = rec.avatar || '';
    const prevUpdatedAt = rec.updatedAt || '';
    const afterUpdatedAt = new Date().toISOString();
    rec.avatar = finalDataUrl;
    rec.updatedAt = afterUpdatedAt;
    await saveAllToDB(records);
    if (typeof renderMainTable === 'function') renderMainTable();

    const summaryTxt = `Ảnh thẻ 3×4: đã tự gán cho ${rec.hoTen} (${rec.mnv})`;
    const logEntry = await recordAutoIntakeLogAsync({
      fileName: item.name,
      type: 'avatars',
      confidence: item.confidence,
      tabsUpdated: ['Tab 5 (Ảnh thẻ 3×4)'],
      summary: summaryTxt,
      fingerprint: item.fingerprint,
      delta: {
        domain: 'avatars',
        mnv: rec.mnv,
        prevAvatar,
        writtenAvatarHash: hashStr(finalDataUrl),
        prevUpdatedAt,
        afterUpdatedAt
      }
    });
    return { autoCommitted: true, logEntry, summary: summaryTxt };
  }

  return {
    autoCommitted: false,
    status: 'manual_flow',
    pauseReason: '📋 Nhóm tệp hệ thống / biểu mẫu — bấm Xác nhận xử lý để áp dụng'
  };
}

/**
 * Hoàn tác phẫu thuật 1 chạm theo đúng từng file trong Nhật ký Tự động (không làm mất dữ liệu các file nạp sau).
 */
async function undoAutoIntakeLogEntry(logId) {
  const list = loadAutoIntakeLogs();
  const entry = list.find(x => x && x.id === logId);
  if (!entry || entry.undone || !entry.delta) return { ok: false, reason: 'not_found' };

  let d = entry.delta;
  const idbRefKey = (d && d._idbRef) ? String(d._idbRef) : '';
  if (idbRefKey) {
    let loaded = null;
    if (typeof getUndoBlob === 'function') {
      try { loaded = await getUndoBlob(idbRefKey); } catch (_) {}
    }
    if (!loaded && AUTO_INTAKE_MEM_DELTAS.has(idbRefKey)) {
      loaded = AUTO_INTAKE_MEM_DELTAS.get(idbRefKey);
    }
    if (!loaded) {
      if (typeof showToast === 'function') {
        showToast(`⚠️ Không tìm thấy dữ liệu hoàn tác cục bộ cho "${entry.fileName}" (có thể bộ nhớ trình duyệt đã dọn).`, 'warn');
      }
      return { ok: false, reason: 'missing_delta' };
    }
    d = loaded;
  }
  const quickHash = s => {
    const str = String(s || '');
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `${str.length}:${(h >>> 0).toString(16)}`;
  };
  const undoConflicts = [];
  try {
    if (d.domain === 'leave_slip' && typeof annualLedger !== 'undefined') {
      const rmLv = new Set(d.addedAnnualLeaveIds || []);
      const rmOt = new Set(d.addedAnnualOtIds || []);
      annualLedger.leaveEntries = (annualLedger.leaveEntries || []).filter(x => !rmLv.has(x.id));
      annualLedger.otEntries = (annualLedger.otEntries || []).filter(x => !rmOt.has(x.id));
      if (typeof state !== 'undefined' && state) {
        if (Array.isArray(d.addedStateLeaveIds)) {
          const rmStateIds = new Set(d.addedStateLeaveIds);
          if (rmStateIds.size && Array.isArray(state.leaves)) {
            state.leaves = state.leaves.filter(x => !rmStateIds.has(x.id));
            if (typeof generateSchedule === 'function') generateSchedule(true);
          }
        } else {
          // Tương thích ngược với log bản v3.6.1 cũ
          if (d.beforeStateLeavesJson) state.leaves = JSON.parse(d.beforeStateLeavesJson);
          if (d.beforeSchedDaysJson) state.schedDays = JSON.parse(d.beforeSchedDaysJson);
        }
        if (typeof saveState === 'function') saveState();
        if (typeof renderAll === 'function') renderAll();
      }
      if (typeof computeActiveScheduleDigest === 'function') {
        annualLedger.lastCapturedSchedDigest = computeActiveScheduleDigest();
      } else if (d.beforeDigest !== undefined) {
        annualLedger.lastCapturedSchedDigest = d.beforeDigest;
      }
      if (typeof saveAnnualLedger === 'function') saveAnnualLedger();
      if (typeof renderAnnualTab === 'function') renderAnnualTab();
    } else if (d.domain === 'equipment' && typeof equipItems !== 'undefined' && Array.isArray(equipItems)) {
      let eqReverted = 0;
      const rmSet = new Set(d.addedIds || []);
      if (rmSet.size) {
        for (let i = equipItems.length - 1; i >= 0; i--) {
          const curItem = equipItems[i];
          if (!rmSet.has(curItem.id)) continue;
          const wr = d.addedWritten && d.addedWritten[curItem.id];
          if (wr && JSON.stringify(curItem) !== JSON.stringify(wr)) {
            undoConflicts.push(curItem.name || curItem.id);
            continue;
          }
          equipItems.splice(i, 1);
          eqReverted++;
        }
      }
      for (const u of (d.updatedBefore || [])) {
        const idx = equipItems.findIndex(x => x.id === u.id);
        if (idx < 0 || !u.snapshot) continue;
        const curItem = equipItems[idx];
        const wasModified = (u.afterUpdatedAt && curItem.updatedAt && curItem.updatedAt !== u.afterUpdatedAt)
          || (u.written && JSON.stringify(curItem) !== JSON.stringify(u.written));
        if (wasModified) {
          undoConflicts.push(curItem.name || u.id);
          continue;
        }
        equipItems[idx] = u.snapshot;
        eqReverted++;
      }
      if (eqReverted === 0 && undoConflicts.length > 0) {
        if (typeof showToast === 'function') {
          showToast(`⚠️ Không thể hoàn tác "${entry.fileName}" vì cả ${undoConflicts.length} mục đã bị sửa mới hơn.`, 'warn');
        }
        return { ok: false, reason: 'all_conflicted', entry, conflicts: undoConflicts };
      }
      if (eqReverted > 0) {
        if (typeof saveEquipItems === 'function') saveEquipItems();
        if (typeof renderEquipTab === 'function') renderEquipTab();
      }
    } else if (d.domain === 'personal_info' && typeof records !== 'undefined' && Array.isArray(records)) {
      let piReverted = 0;
      const recMap = new Map(records.map(r => [r.mnv, r]));
      for (const u of (d.updatedBefore || [])) {
        const rec = recMap.get(u.mnv);
        if (!rec) continue;
        let recConflict = false;
        for (const [k, v] of Object.entries(u.prevStd || {})) {
          if (u.writtenStd && Object.prototype.hasOwnProperty.call(u.writtenStd, k) && rec[k] !== u.writtenStd[k]) {
            recConflict = true;
            undoConflicts.push(`${rec.hoTen || u.mnv}:${k}`);
            continue;
          }
          rec[k] = v;
          piReverted++;
        }
        if (rec.extraFields && typeof rec.extraFields === 'object') {
          for (const [k, v] of Object.entries(u.prevExtra || {})) {
            if (u.writtenExtra && Object.prototype.hasOwnProperty.call(u.writtenExtra, k) && rec.extraFields[k] !== u.writtenExtra[k]) {
              recConflict = true;
              undoConflicts.push(`${rec.hoTen || u.mnv}:${k}`);
              continue;
            }
            if (v === null || v === undefined) delete rec.extraFields[k];
            else rec.extraFields[k] = v;
            piReverted++;
          }
        }
        if (!recConflict && (!u.afterUpdatedAt || !rec.updatedAt || rec.updatedAt === u.afterUpdatedAt)) {
          rec.updatedAt = u.prevUpdatedAt || '';
        }
      }
      if (piReverted === 0 && undoConflicts.length > 0) {
        if (typeof showToast === 'function') {
          showToast(`⚠️ Không thể hoàn tác "${entry.fileName}" vì cả ${undoConflicts.length} trường đã bị sửa mới hơn.`, 'warn');
        }
        return { ok: false, reason: 'all_conflicted', entry, conflicts: undoConflicts };
      }
      if (typeof saveAllToDB === 'function') await saveAllToDB(records);
      if (typeof renderMainTable === 'function') renderMainTable();
      if (typeof renderInfoHubStats === 'function') renderInfoHubStats();
    } else if (d.domain === 'training_decision' && typeof records !== 'undefined' && Array.isArray(records)) {
      let trReverted = 0;
      const recMap = new Map(records.map(r => [r.mnv, r]));
      for (const p of (d.prevByMnv || [])) {
        const rec = recMap.get(p.mnv);
        if (!rec || !Array.isArray(rec.trainings)) continue;
        const idx = rec.trainings.findIndex(t => Number(t.stt) === Number(d.subjectStt));
        const curT = idx >= 0 ? rec.trainings[idx] : null;
        if (p.writtenTraining && (!curT || JSON.stringify(curT) !== JSON.stringify(p.writtenTraining))) {
          undoConflicts.push(rec.hoTen || p.mnv);
          continue;
        }
        if (p.hadEntry && p.prevTraining) {
          if (idx >= 0) rec.trainings[idx] = p.prevTraining;
          else rec.trainings.push(p.prevTraining);
        } else if (idx >= 0) {
          rec.trainings.splice(idx, 1);
        }
        trReverted++;
        if (!p.afterUpdatedAt || !rec.updatedAt || rec.updatedAt === p.afterUpdatedAt) {
          rec.updatedAt = p.prevUpdatedAt || '';
        }
      }
      if (trReverted === 0 && undoConflicts.length > 0) {
        if (typeof showToast === 'function') {
          showToast(`⚠️ Không thể hoàn tác "${entry.fileName}" vì kết quả đã bị cập nhật mới hơn.`, 'warn');
        }
        return { ok: false, reason: 'all_conflicted', entry, conflicts: undoConflicts };
      }
      if (d.historyBatchId && typeof loadTrainingUpdateHistory === 'function' && typeof saveTrainingUpdateHistory === 'function') {
        const hList = loadTrainingUpdateHistory();
        const b = hList.find(x => x.id === d.historyBatchId);
        if (b && Array.isArray(b.entries)) {
          b.entries.forEach(e => { e.undone = true; });
          saveTrainingUpdateHistory(hList);
          if (typeof renderTrainingUpdateHistory === 'function') renderTrainingUpdateHistory();
        }
      }
      if (typeof saveAllToDB === 'function') await saveAllToDB(records);
      if (typeof renderMainTable === 'function') renderMainTable();
      if (typeof renderRadar === 'function') renderRadar();
    } else if (d.domain === 'avatars' && typeof records !== 'undefined' && Array.isArray(records)) {
      const rec = records.find(r => r.mnv === d.mnv);
      if (rec) {
        if (d.writtenAvatarHash && quickHash(rec.avatar || '') !== d.writtenAvatarHash) {
          undoConflicts.push(rec.hoTen || d.mnv);
          if (typeof showToast === 'function') {
            showToast(`⚠️ Không thể hoàn tác ảnh của "${rec.hoTen || d.mnv}" vì ảnh đã được thay mới hơn.`, 'warn');
          }
          return { ok: false, reason: 'all_conflicted', entry, conflicts: undoConflicts };
        }
        rec.avatar = d.prevAvatar || '';
        if (!d.afterUpdatedAt || !rec.updatedAt || rec.updatedAt === d.afterUpdatedAt) {
          rec.updatedAt = d.prevUpdatedAt || '';
        }
        if (typeof saveAllToDB === 'function') await saveAllToDB(records);
        if (typeof renderMainTable === 'function') renderMainTable();
      }
    }

    entry.undone = true;
    entry.undoneAt = new Date().toISOString();
    saveAutoIntakeLogs(list);
    if (entry.fingerprint) removeIntakeFingerprint(entry.fingerprint);
    renderAutoIntakeLogUi();
    if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
    if (typeof showToast === 'function') {
      if (undoConflicts.length) {
        showToast(`⚠️ Đã hoàn tác phần an toàn của "${entry.fileName}". Bỏ qua ${undoConflicts.length} mục đã bị sửa mới hơn: ${undoConflicts.slice(0, 3).join(', ')}.`, 'warn');
      } else {
        showToast(`↩️ Đã hoàn tác 100% cập nhật từ tệp "${entry.fileName}"!`, 'ok');
      }
    }
    return { ok: true, entry, conflicts: undoConflicts };
  } catch (err) {
    if (typeof showToast === 'function') {
      showToast('⚠️ Lỗi khi hoàn tác: ' + (err.message || err), 'err');
    }
    return { ok: false, error: err.message || String(err) };
  }
}

function clearAutoIntakeLogsUi() {
  const list = loadAutoIntakeLogs();
  if (!list.length) return;
  if (typeof confirm === 'function' && !confirm('Xóa danh sách Nhật ký Tự động hiển thị này? (Dữ liệu đã lưu trong hệ thống vẫn giữ nguyên.)')) return;
  cleanupDroppedUndoDeltas(list);
  AUTO_INTAKE_MEM_DELTAS.clear();
  saveAutoIntakeLogs([]);
  renderAutoIntakeLogUi();
  if (typeof renderDashActionStrip === 'function') renderDashActionStrip();
}

function openAutoIntakeLogModal() {
  renderAutoIntakeLogUi();
  const bd = document.getElementById('autoIntakeLogModal');
  if (bd) bd.classList.add('open');
}

function closeAutoIntakeLogModal() {
  const bd = document.getElementById('autoIntakeLogModal');
  if (bd) bd.classList.remove('open');
}

function renderAutoIntakeLogUi() {
  const list = loadAutoIntakeLogs();
  const activeCount = list.filter(x => !x.undone).length;
  if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
    document.querySelectorAll('.auto-log-count-badge').forEach(el => {
      el.textContent = String(activeCount);
    });
  }

  const buildHtml = (maxItems = 40) => {
    const slice = list.slice(0, maxItems);
    if (!slice.length) {
      return `<div class="small muted" style="padding:12px;text-align:center;border:1px dashed var(--ln);border-radius:10px">Chưa có tệp nào tự động ghi trong nhật ký. Khi bạn nạp/chụp các tệp tin cậy &ge; 90%, hệ thống sẽ tự động điền vào đúng Tab và lưu nút <b>↩️ Hoàn tác 1 chạm</b> tại đây.</div>`;
    }
    return slice.map(e => {
      const dt = new Date(e.timestamp);
      const tStr = Number.isNaN(dt.getTime()) ? '' : dt.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
      const tabsHtml = (e.tabsUpdated || []).map(t => `<span class="pill teal" style="font-size:11px">${esc(t)}</span>`).join(' ');
      const warnHtml = (e.warnings || []).length
        ? `<div class="small" style="margin-top:4px;color:var(--bad);font-weight:600">${e.warnings.map(w => esc(w)).join(' · ')}</div>`
        : '';
      return `
        <div style="border:1px solid var(--ln);border-radius:10px;padding:9px 11px;margin-bottom:7px;background:var(--sf-2);${e.undone ? 'opacity:.6' : ''}">
          <div class="row center between" style="gap:8px;flex-wrap:wrap">
            <div style="min-width:0;flex:1">
              <div class="row center" style="gap:6px;flex-wrap:wrap">
                <b style="word-break:break-word">${esc(e.fileName)}</b>
                <span class="pill valid" style="font-size:10.5px">${Number(e.confidence) || 90}%</span>
                <span class="small muted">🕒 ${esc(tStr)}</span>
              </div>
              <div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap">${tabsHtml}</div>
              <div class="small" style="margin-top:4px">${esc(e.summary)}</div>
              ${warnHtml}
            </div>
            <div>
              ${e.undone
                ? '<span class="pill none" style="font-size:11px">Đã hoàn tác</span>'
                : `<button type="button" class="btn sm danger" onclick="undoAutoIntakeLogEntry('${esc(e.id)}')">↩️ Hoàn tác</button>`}
            </div>
          </div>
        </div>
      `;
    }).join('');
  };

  const modalBody = document.getElementById('autoIntakeLogModalBody');
  if (modalBody) modalBody.innerHTML = buildHtml(40);

  const inlineBox = document.getElementById('universalIntakeAutoLogBox');
  if (inlineBox) {
    if (!list.length) {
      inlineBox.hidden = true;
      inlineBox.innerHTML = '';
    } else {
      inlineBox.hidden = false;
      inlineBox.innerHTML = `
        <details class="smart-fold" style="margin-top:4px">
          <summary class="small" style="font-weight:700;cursor:pointer">📜 Nhật ký Tự động gần đây (${activeCount} tệp đã tự ghi — Hoàn tác 1 chạm)</summary>
          <div style="margin-top:8px">${buildHtml(5)}</div>
        </details>
      `;
    }
  }
}

