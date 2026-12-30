/* ==========================================================================
   BỘ VẼ CV CHUYÊN NGHIỆP BẰNG HTML5 CANVAS (A4 1240×1754 · TIMES NEW ROMAN)
   Xuất ảnh PNG độ phân giải cao, đóng gói ZIP nhiều người & In / Lưu PDF A4
   ========================================================================== */
function cvDrawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function cvWrapLines(ctx, text, maxW, maxLines = 3) {
  const raw = String(text || '').trim();
  if (!raw) return [''];
  const words = raw.split(/\s+/);
  const lines = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const test = cur ? (cur + ' ' + words[i]) : words[i];
    if (ctx.measureText(test).width <= maxW || !cur) {
      cur = test;
    } else {
      lines.push(cur);
      cur = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [cur, ...words.slice(i + 1)].join(' ');
        let trimmed = rest;
        while (trimmed.length > 3 && ctx.measureText(trimmed + '…').width > maxW) {
          trimmed = trimmed.slice(0, -1);
        }
        lines.push(trimmed === rest ? rest : (trimmed.trimEnd() + '…'));
        return lines;
      }
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function cvLoadImage(src) {
  return new Promise(resolve => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const CV_CANVAS_CONFIG_KEY = 'chkn_cv_canvas_config_v1';

const CV_PERSONAL_FIELD_DEFS = [
  { key: 'ngaySinh', label: 'Ngày sinh' },
  { key: 'noiSinh', label: 'Nơi sinh / Quê quán' },
  { key: 'cccd', label: 'CCCD / Ngày cấp' },
  { key: 'noiO', label: 'Địa chỉ thường trú' },
  { key: 'donVi', label: 'Đơn vị công tác' },
  { key: 'trinhDoChuyenMon', label: 'Trình độ chuyên môn' },
  { key: 'ngoaiNguTinHoc', label: 'Ngoại ngữ / Tin học' },
  { key: 'giayPhepKTVHTB', label: 'Giấy phép KTVHTB' }
];

function getCvCanvasDefaultConfig() {
  return {
    showNationalHeader: true,
    showAvatar: true,
    showHeroContact: true,
    showKpiStrip: true,
    showPersonalBox: true,
    showTrainingTable: true,
    hideExpiredTrainings: false,
    hideUntrainedTrainings: false,
    showSignature: true,
    personalFields: CV_PERSONAL_FIELD_DEFS.map(f => f.key),
    extraFieldKeys: []
  };
}

function getCvCanvasConfig() {
  const def = getCvCanvasDefaultConfig();
  try {
    const raw = localStorage.getItem(CV_CANVAS_CONFIG_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return def;
    return {
      ...def,
      ...parsed,
      personalFields: Array.isArray(parsed.personalFields) ? parsed.personalFields : def.personalFields,
      extraFieldKeys: Array.isArray(parsed.extraFieldKeys) ? parsed.extraFieldKeys : def.extraFieldKeys
    };
  } catch (_) {
    return def;
  }
}

function saveCvCanvasConfig(cfg) {
  try {
    localStorage.setItem(CV_CANVAS_CONFIG_KEY, JSON.stringify(cfg));
  } catch (_) {}
}

function openCvCanvasConfigModal(reopenArgs = null) {
  const cfg = getCvCanvasConfig();
  const extraKeys = (typeof infoHubCollectAllExtraKeys === 'function')
    ? infoHubCollectAllExtraKeys(typeof records !== 'undefined' ? records : [])
    : [];

  const sectionItems = [
    { key: 'showNationalHeader', label: 'Quốc hiệu, Tiêu ngữ & Tên đơn vị đầu trang' },
    { key: 'showAvatar', label: 'Ảnh thẻ 3×4 trên khung tiêu đề' },
    { key: 'showHeroContact', label: 'Dòng liên hệ nhanh (SĐT · Email · CCCD) trên banner' },
    { key: 'showKpiStrip', label: 'Dải 4 thẻ KPI & thanh tiến độ đào tạo' },
    { key: 'showPersonalBox', label: 'Mục I — Thông tin cá nhân, trình độ & trường A–Z' },
    { key: 'showTrainingTable', label: 'Mục II — Bảng kết quả đào tạo, huấn luyện định kỳ' },
    { key: 'hideExpiredTrainings', label: 'Ẩn các môn đã quá hạn trong bảng đào tạo' },
    { key: 'hideUntrainedTrainings', label: 'Ẩn các môn chưa đào tạo trong bảng đào tạo' },
    { key: 'showSignature', label: 'Vùng ngày tháng & chữ ký xác nhận cuối trang A4' }
  ];

  const sectionsHtml = sectionItems.map(s => `
    <label class="chk small" style="display:flex;align-items:center;gap:6px;padding:4px 0">
      <input type="checkbox" class="cv-cfg-sec" data-key="${s.key}" ${cfg[s.key] ? 'checked' : ''} />
      <span>${esc(s.label)}</span>
    </label>
  `).join('');

  const personalHtml = CV_PERSONAL_FIELD_DEFS.map(f => `
    <label class="chk small" style="display:flex;align-items:center;gap:6px;padding:3px 6px;border:1px solid var(--ln);border-radius:6px;background:var(--sf)">
      <input type="checkbox" class="cv-cfg-pfield" value="${f.key}" ${cfg.personalFields.includes(f.key) ? 'checked' : ''} />
      <span>${esc(f.label)}</span>
    </label>
  `).join('');

  const extraHtml = extraKeys.length
    ? extraKeys.map((ex, idx) => `
      <label class="chk small" style="display:flex;align-items:center;gap:5px;padding:3px 8px;border:1px solid var(--ln);border-radius:999px;background:var(--sf)">
        <input type="checkbox" class="cv-cfg-extra" data-idx="${idx}" ${cfg.extraFieldKeys.includes(ex.key) ? 'checked' : ''} />
        <span>${esc(ex.key)} <span class="muted">(${ex.count})</span></span>
      </label>
    `).join('')
    : '<span class="small muted">Chưa có trường mở rộng A–Z nào trong hồ sơ.</span>';

  const bodyHtml = `
    <div style="display:flex;flex-direction:column;gap:12px">
      <div style="background:var(--sf-2);border:1px solid var(--ln);border-radius:8px;padding:10px 12px">
        <div style="font-weight:700;margin-bottom:6px;color:var(--teal)">1. Khối nội dung hiển thị trên CV Canvas</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:2px 12px">
          ${sectionsHtml}
        </div>
      </div>
      <div style="background:var(--sf-2);border:1px solid var(--ln);border-radius:8px;padding:10px 12px">
        <div class="row center between" style="margin-bottom:6px;gap:6px;flex-wrap:wrap">
          <span style="font-weight:700;color:var(--teal)">2. Các mục Thông tin cá nhân (Mục I)</span>
          <div class="row center" style="gap:4px">
            <button type="button" class="btn sm ghost" id="btnCvCfgAllP">Chọn hết</button>
            <button type="button" class="btn sm ghost" id="btnCvCfgNoneP">Bỏ hết</button>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">${personalHtml}</div>
      </div>
      <div style="background:var(--sf-2);border:1px solid var(--ln);border-radius:8px;padding:10px 12px">
        <div class="row center between" style="margin-bottom:6px;gap:6px;flex-wrap:wrap">
          <span style="font-weight:700;color:var(--teal)">3. Trường thông tin mở rộng A–Z muốn hiện trên CV</span>
          ${extraKeys.length ? `<div class="row center" style="gap:4px">
            <button type="button" class="btn sm ghost" id="btnCvCfgAllE">Chọn hết</button>
            <button type="button" class="btn sm ghost" id="btnCvCfgNoneE">Bỏ hết</button>
          </div>` : ''}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;max-height:140px;overflow:auto">${extraHtml}</div>
      </div>
    </div>
  `;

  const hasSelected = (typeof getSelectedHrRecordsList === 'function') && getSelectedHrRecordsList().length > 0;
  openModal(
    '⚙️ Quản lý nội dung hiển thị nhanh trên Show CV (Canvas)',
    bodyHtml,
    `<button type="button" class="btn ghost" id="btnCvCfgReset">↺ Mặc định</button>
     <button type="button" class="btn" onclick="closeModal()">Hủy</button>
     ${reopenArgs ? `<button type="button" class="btn primary" id="btnCvCfgSaveAndShow">✅ Lưu & Xem lại CV</button>`
       : (hasSelected
         ? `<button type="button" class="btn" id="btnCvCfgSaveOnly">💾 Lưu cài đặt</button>
            <button type="button" class="btn primary" id="btnCvCfgSaveAndShow">🖼️ Lưu & Show CV ngay</button>`
         : `<button type="button" class="btn primary" id="btnCvCfgSaveOnly">💾 Lưu cài đặt</button>`)}`
  );

  const collectForm = () => {
    const next = getCvCanvasDefaultConfig();
    document.querySelectorAll('.cv-cfg-sec').forEach(el => {
      next[el.dataset.key] = !!el.checked;
    });
    next.personalFields = Array.from(document.querySelectorAll('.cv-cfg-pfield:checked')).map(el => el.value);
    next.extraFieldKeys = Array.from(document.querySelectorAll('.cv-cfg-extra:checked'))
      .map(el => extraKeys[Number(el.dataset.idx)]?.key)
      .filter(Boolean);
    return next;
  };

  document.getElementById('btnCvCfgAllP')?.addEventListener('click', () => {
    document.querySelectorAll('.cv-cfg-pfield').forEach(el => { el.checked = true; });
  });
  document.getElementById('btnCvCfgNoneP')?.addEventListener('click', () => {
    document.querySelectorAll('.cv-cfg-pfield').forEach(el => { el.checked = false; });
  });
  document.getElementById('btnCvCfgAllE')?.addEventListener('click', () => {
    document.querySelectorAll('.cv-cfg-extra').forEach(el => { el.checked = true; });
  });
  document.getElementById('btnCvCfgNoneE')?.addEventListener('click', () => {
    document.querySelectorAll('.cv-cfg-extra').forEach(el => { el.checked = false; });
  });
  document.getElementById('btnCvCfgReset')?.addEventListener('click', () => {
    saveCvCanvasConfig(getCvCanvasDefaultConfig());
    if (typeof showToast === 'function') showToast('↺ Đã khôi phục cấu hình hiển thị CV mặc định.');
    openCvCanvasConfigModal(reopenArgs);
  });
  document.getElementById('btnCvCfgSaveOnly')?.addEventListener('click', () => {
    saveCvCanvasConfig(collectForm());
    closeModal();
    if (typeof showToast === 'function') showToast('✅ Đã lưu tùy chọn hiển thị CV Canvas!');
  });
  document.getElementById('btnCvCfgSaveAndShow')?.addEventListener('click', () => {
    saveCvCanvasConfig(collectForm());
    if (typeof showToast === 'function') showToast('✅ Đã áp dụng tùy chọn hiển thị CV Canvas!');
    if (reopenArgs && reopenArgs.targetList) {
      openCvCanvasPreviewModal(reopenArgs.targetList, reopenArgs.scopeLabel || '', reopenArgs.curIdx || 0);
    } else {
      openSelectedHrCvCanvas();
    }
  });
}

async function renderPersonCvToCanvas(rawRec, canvasEl = null) {
  const r = ensureRecordShape(rawRec);
  const meta = enrichRecordWithStaffMeta(r);
  const st = summarizeTrainingStats(r);
  const cfg = getCvCanvasConfig();
  const W = 1240, H = 1754; // A4 150 DPI
  const canvas = canvasEl || document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const SERIF = '"Times New Roman", Times, Georgia, serif';

  // 1. Nền giấy A4 trắng + khung viền trang nhã
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, W - 48, H - 48);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.strokeRect(30, 30, W - 60, H - 60);

  const M = 52; // Lề nội dung chuẩn
  const CW = W - M * 2; // 1136px
  let y = 52;

  // 2. Quốc hiệu & Đơn vị trên cùng (chuẩn văn bản hành chính Times New Roman)
  if (cfg.showNationalHeader) {
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#334155';
    ctx.font = `17px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.fillText('TRUNG TÂM ĐIỀU HÀNH SÂN BAY ĐÀ NẴNG', M + 275, y);
    ctx.fillStyle = '#0F4C5C';
    ctx.font = `bold 18px ${SERIF}`;
    ctx.fillText('ĐỘI CỨU HỎA KHẨN NGUY', M + 275, y + 22);

    ctx.fillStyle = '#0F172A';
    ctx.font = `bold 17px ${SERIF}`;
    ctx.fillText('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', W - M - 275, y);
    ctx.fillStyle = '#334155';
    ctx.font = `italic bold 17px ${SERIF}`;
    ctx.fillText('Độc lập - Tự do - Hạnh phúc', W - M - 275, y + 22);

    // Gạch mảnh dưới Quốc hiệu
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(M + 175, y + 46); ctx.lineTo(M + 375, y + 46);
    ctx.moveTo(W - M - 385, y + 46); ctx.lineTo(W - M - 165, y + 46);
    ctx.stroke();

    y += 58;
  }

  // 3. Banner Hero phong cách CV chuyên nghiệp (Teal đậm + đường viền vàng Gold)
  const heroH = cfg.showAvatar ? 224 : (cfg.showHeroContact ? 196 : 168);
  const grad = ctx.createLinearGradient(M, y, M + CW, y + heroH);
  grad.addColorStop(0, '#0B3B49');
  grad.addColorStop(0.6, '#0F4C5C');
  grad.addColorStop(1, '#145E70');
  cvDrawRoundedRect(ctx, M, y, CW, heroH, 14);
  ctx.fillStyle = grad;
  ctx.fill();

  // Viền nhấn Gold đáy banner
  ctx.fillStyle = '#D97706';
  ctx.fillRect(M, y + heroH - 6, CW, 6);

  // Ảnh thẻ 3×4 bên trái banner (tùy chọn bật/tắt)
  let tx = M + 28;
  if (cfg.showAvatar) {
    const phX = M + 24, phY = y + 16, phW = 144, phH = 188;
    cvDrawRoundedRect(ctx, phX - 4, phY - 4, phW + 8, phH + 8, 8);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    const img = await cvLoadImage(r.avatar && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(String(r.avatar).trim()) ? String(r.avatar).trim() : '');
    ctx.save();
    cvDrawRoundedRect(ctx, phX, phY, phW, phH, 5);
    ctx.clip();
    if (img && img.width && img.height) {
      // Cover-crop chuẩn giữ đúng tỉ lệ 3×4, ưu tiên giữ phần đầu
      const scale = Math.max(phW / img.width, phH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = phX + (phW - dw) / 2;
      const dy = phY + Math.min(0, (phH - dh) * 0.25);
      ctx.drawImage(img, dx, dy, dw, dh);
    } else {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(phX, phY, phW, phH);
      const parts = (r.hoTen || 'NV').trim().split(/\s+/);
      const mono = ((parts[0]?.[0] || '') + (parts[parts.length - 1]?.[0] || '')).toUpperCase() || 'NV';
      ctx.fillStyle = '#0F4C5C';
      ctx.font = `bold 52px ${SERIF}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(mono, phX + phW / 2, phY + phH / 2 - 12);
      ctx.fillStyle = '#64748B';
      ctx.font = `italic 15px ${SERIF}`;
      ctx.fillText('Ảnh thẻ 3 × 4', phX + phW / 2, phY + phH - 24);
    }
    ctx.restore();
    tx = phX + phW + 30;
  }

  // Thông tin tiêu đề CV bên phải ảnh thẻ
  const maxTxW = M + CW - tx - 24;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FDE68A';
  ctx.font = `bold 15px ${SERIF}`;
  ctx.fillText('HỒ SƠ LÝ LỊCH & NĂNG ĐỊNH CHUYÊN MÔN (CV NHÂN SỰ)', tx, y + 20);

  const upperName = (r.hoTen || 'CHƯA CẬP NHẬT HỌ TÊN').toUpperCase();
  let nameSize = 38;
  ctx.font = `bold ${nameSize}px ${SERIF}`;
  while (nameSize > 26 && ctx.measureText(upperName).width > maxTxW) {
    nameSize -= 2;
    ctx.font = `bold ${nameSize}px ${SERIF}`;
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(upperName, tx, y + 46);

  // Chức danh & huy hiệu Tổ / Trạm / ATVSV
  ctx.fillStyle = '#E0F2FE';
  ctx.font = `bold 21px ${SERIF}`;
  const roleLine = r.chucVu || 'Nhân viên Đội Cứu hỏa Khẩn nguy';
  ctx.fillText(cvWrapLines(ctx, roleLine, maxTxW, 1)[0], tx, y + 96);

  // Các thẻ Pill nổi bật (Tổ trực, Trạm, ATVSV, MNV)
  const pills = [];
  if (extractCleanMnv(r.mnv)) pills.push({ txt: `MNV: ${extractCleanMnv(r.mnv)}`, bg: 'rgba(255,255,255,0.16)', fg: '#FFFFFF' });
  if (meta.toTruc) pills.push({ txt: meta.toTruc, bg: 'rgba(255,255,255,0.16)', fg: '#FFFFFF' });
  if (meta.station) pills.push({ txt: /^trạm\b/i.test(meta.station) ? meta.station : `Trạm ${meta.station}`, bg: 'rgba(255,255,255,0.16)', fg: '#FFFFFF' });
  if (meta.atv) pills.push({ txt: '★ ATVSV', bg: '#D97706', fg: '#FFFFFF' });

  let px = tx;
  const py = y + 132;
  ctx.font = `bold 16px ${SERIF}`;
  pills.forEach(p => {
    const pw = ctx.measureText(p.txt).width + 24;
    if (px + pw > M + CW - 20) return;
    cvDrawRoundedRect(ctx, px, py, pw, 29, 14);
    ctx.fillStyle = p.bg;
    ctx.fill();
    ctx.fillStyle = p.fg;
    ctx.textBaseline = 'middle';
    ctx.fillText(p.txt, px + 12, py + 15);
    px += pw + 10;
  });

  // Dòng liên hệ (SĐT · Email · CCCD)
  if (cfg.showHeroContact) {
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `17px ${SERIF}`;
    const contactStr = [
      r.sdt ? `Điện thoại: ${r.sdt}` : '',
      r.email ? `Email: ${r.email}` : '',
      normalizeCccd(r.cccd) ? `CCCD: ${normalizeCccd(r.cccd)}` : ''
    ].filter(Boolean).join('   |   ') || 'Đội Cứu hỏa Khẩn nguy — Trung tâm Điều hành Sân bay Đà Nẵng';
    ctx.fillText(cvWrapLines(ctx, contactStr, maxTxW, 1)[0], tx, y + (cfg.showAvatar ? 174 : 166));
  }

  y += heroH + 18;

  // 4. Dải 4 thẻ KPI đào tạo + thanh tiến độ hoàn thành
  if (cfg.showKpiStrip) {
    const kpiGap = 14;
    const kpiW = (CW - kpiGap * 3) / 4;
    const kpiH = 66;
    const kpis = [
      { lbl: 'MÔN CÒN HẠN', val: st.valid, bg: '#E6F4EA', bd: '#86EFAC', fg: '#137333' },
      { lbl: 'SẮP HẾT HẠN', val: st.soon, bg: '#FEF7E0', bd: '#FCD34D', fg: '#B06000' },
      { lbl: 'QUÁ HẠN', val: st.expired, bg: '#FCE8E6', bd: '#FCA5A5', fg: '#B3261E' },
      { lbl: 'CHƯA ĐÀO TẠO', val: st.untrained, bg: '#F1F5F9', bd: '#CBD5E1', fg: '#475569' }
    ];
    kpis.forEach((k, i) => {
      const kx = M + i * (kpiW + kpiGap);
      cvDrawRoundedRect(ctx, kx, y, kpiW, kpiH, 10);
      ctx.fillStyle = k.bg;
      ctx.fill();
      ctx.strokeStyle = k.bd;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = k.fg;
      ctx.font = `bold 13px ${SERIF}`;
      ctx.fillText(k.lbl, kx + kpiW / 2, y + 10);
      ctx.font = `bold 26px ${SERIF}`;
      ctx.fillText(`${k.val} môn`, kx + kpiW / 2, y + 29);
    });
    y += kpiH + 12;

    // Thanh tiến độ hoàn thành đào tạo định kỳ
    const reqTotal = Math.max(1, st.valid + st.soon + st.expired + st.untrained);
    const pct = Math.round(((st.valid + st.soon) / reqTotal) * 100);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#334155';
    ctx.font = `bold 15px ${SERIF}`;
    ctx.fillText(`Tỷ lệ duy trì năng định & đào tạo định kỳ: ${pct}% (${st.valid + st.soon}/${reqTotal} môn đạt yêu cầu)`, M, y + 8);
    const barX = M + 530, barW = CW - 530, barY = y + 2, barH = 12;
    cvDrawRoundedRect(ctx, barX, barY, barW, barH, 6);
    ctx.fillStyle = '#E2E8F0';
    ctx.fill();
    if (pct > 0) {
      cvDrawRoundedRect(ctx, barX, barY, Math.max(12, barW * pct / 100), barH, 6);
      ctx.fillStyle = st.expired > 0 ? '#D97706' : '#15803D';
      ctx.fill();
    }
    y += 28;
  }

  // Hàm vẽ tiêu đề mục
  const drawSectionBar = (title, sy) => {
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(M, sy, CW, 32);
    ctx.fillStyle = '#0F4C5C';
    ctx.fillRect(M, sy, 6, 32);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0F4C5C';
    ctx.font = `bold 17px ${SERIF}`;
    ctx.fillText(title, M + 16, sy + 16);
    return sy + 40;
  };

  let secNum = 0;

  // 5. Mục I — Thông tin cá nhân, Năng định KTVHTB & Trường mở rộng A–Z đã chọn
  const stdFieldValueMap = {
    ngaySinh: ['Ngày sinh:', r.ngaySinh || '—'],
    noiSinh: ['Nơi sinh / Quê quán:', r.noiSinh || r.queQuan || '—'],
    cccd: ['CCCD / Ngày cấp:', `${normalizeCccd(r.cccd) || '—'}${r.ngayCap ? ` (Cấp: ${r.ngayCap})` : ''}`],
    noiO: ['Địa chỉ thường trú:', r.noiO || '—'],
    donVi: ['Đơn vị công tác:', r.donVi || 'Đội Cứu hỏa Khẩn nguy'],
    trinhDoChuyenMon: ['Trình độ chuyên môn:', r.trinhDoChuyenMon || '—'],
    ngoaiNguTinHoc: ['Ngoại ngữ / Tin học:', r.ngoaiNguTinHoc || '—'],
    giayPhepKTVHTB: ['Giấy phép KTVHTB:', r.giayPhepKTVHTB || 'Không yêu cầu theo chức danh']
  };

  const personalItems = [];
  for (const key of (cfg.personalFields || [])) {
    if (stdFieldValueMap[key]) personalItems.push(stdFieldValueMap[key]);
  }
  for (const ek of (cfg.extraFieldKeys || [])) {
    const val = (r.extraFields && r.extraFields[ek]) ? String(r.extraFields[ek]).trim() : '—';
    personalItems.push([`${ek}:`, val]);
  }

  if (cfg.showPersonalBox && personalItems.length > 0) {
    secNum++;
    const rom = secNum === 1 ? 'I' : 'II';
    y = drawSectionBar(`${rom}. THÔNG TIN CÁ NHÂN, TRÌNH ĐỘ & GIẤY PHÉP CHUYÊN MÔN`, y);

    const rowsPerCol = Math.ceil(personalItems.length / 2);
    const itemStep = rowsPerCol > 6 ? 28 : 33;
    const infoBoxH = Math.max(82, rowsPerCol * itemStep + 20);
    cvDrawRoundedRect(ctx, M, y, CW, infoBoxH, 8);
    ctx.fillStyle = '#FAFBFD';
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Đường chia giữa 2 cột
    const midX = M + CW / 2;
    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.moveTo(midX, y + 12);
    ctx.lineTo(midX, y + infoBoxH - 12);
    ctx.stroke();

    const leftItems = personalItems.slice(0, rowsPerCol);
    const rightItems = personalItems.slice(rowsPerCol);

    const drawInfoCol = (items, startX, colW) => {
      let iy = y + 14;
      const fSize = rowsPerCol > 6 ? 14 : 16;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      items.forEach(([lbl, val]) => {
        ctx.font = `bold ${fSize}px ${SERIF}`;
        ctx.fillStyle = '#0F4C5C';
        ctx.fillText(lbl, startX, iy);
        const lblW = ctx.measureText(lbl + ' ').width;
        ctx.font = `${fSize}px ${SERIF}`;
        ctx.fillStyle = '#0F172A';
        const availW = Math.max(80, colW - lblW - 8);
        const valLines = cvWrapLines(ctx, val, availW, rowsPerCol > 6 ? 1 : 2);
        ctx.fillText(valLines[0] || '', startX + lblW, iy);
        if (valLines[1]) {
          ctx.fillText(valLines[1], startX + 12, iy + 18);
        }
        iy += itemStep;
      });
    };
    drawInfoCol(leftItems, M + 16, CW / 2 - 24);
    drawInfoCol(rightItems, midX + 16, CW / 2 - 24);

    y += infoBoxH + 16;
  }

  // 6. Mục II — Bảng Kết quả Đào tạo, Huấn luyện Định kỳ
  const footerTopY = cfg.showSignature ? 1525 : 1680;
  if (cfg.showTrainingTable) {
    secNum++;
    const rom = secNum === 1 ? 'I' : 'II';
    y = drawSectionBar(`${rom}. KẾT QUẢ ĐÀO TẠO, HUẤN LUYỆN ĐỊNH KỲ & CĂN CỨ PHÁP LÝ`, y);

    const tblMaxH = Math.max(180, footerTopY - y - 16);
    const trainings = (r.trainings || []).filter(t => {
      const ev = evaluateTrainingItem(t);
      if (cfg.hideExpiredTrainings && ev.status === 'expired') return false;
      if (cfg.hideUntrainedTrainings && ev.status === 'untrained') return false;
      return true;
    });
    const headH = trainings.length > 20 ? 30 : 38;
    const availBodyH = Math.max(120, tblMaxH - headH);
    const rowCount = Math.max(1, trainings.length);
    const rowH = Math.max(14, Math.min(54, Math.floor(availBodyH / rowCount)));
    const fontSz = rowH < 20 ? 10 : rowH < 25 ? 11 : rowH < 30 ? 12 : rowH < 34 ? 13 : rowH < 44 ? 15 : 16;
    const allowTwoLines = rowH >= fontSz * 2.15;
    const tableStartY = y;

    // Tọa độ các cột (tổng = CW = 1136)
    const cols = [
      { key: 'stt', title: 'STT', w: 54, align: 'center' },
      { key: 'chuyenDe', title: 'Chuyên đề / Môn học huấn luyện', w: 342, align: 'left' },
      { key: 'namHoc', title: 'Năm học', w: 112, align: 'center' },
      { key: 'daoTaoLai', title: 'Đào tạo lại', w: 162, align: 'center' },
      { key: 'canCu', title: 'Số Quyết định / Căn cứ pháp lý & Mã khóa học', w: 466, align: 'left' }
    ];

    // Header bảng màu Teal đậm
    ctx.fillStyle = '#0F4C5C';
    ctx.fillRect(M, y, CW, headH);
    let cx = M;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold ${headH < 34 ? 14 : 16}px ${SERIF}`;
    ctx.textBaseline = 'middle';
    cols.forEach(col => {
      ctx.textAlign = 'center';
      ctx.fillText(col.title, cx + col.w / 2, y + headH / 2);
      cx += col.w;
    });
    y += headH;

    // Các dòng dữ liệu đào tạo
    trainings.forEach((t, idx) => {
      const ev = evaluateTrainingItem(t);
      const rowBg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      ctx.fillStyle = rowBg;
      ctx.fillRect(M, y, CW, rowH);

      // Kẻ lưới ngang & dọc tinh tế
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(M, y, CW, rowH);
      let lx = M;
      for (let c = 0; c < cols.length - 1; c++) {
        lx += cols[c].w;
        ctx.beginPath();
        ctx.moveTo(lx, y);
        ctx.lineTo(lx, y + rowH);
        ctx.stroke();
      }

      const midY = y + rowH / 2;
      let xPos = M;

      // Cột 1: STT
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#334155';
      ctx.font = `${fontSz}px ${SERIF}`;
      ctx.fillText(String(idx + 1), xPos + cols[0].w / 2, midY);
      xPos += cols[0].w;

      // Cột 2: Chuyên đề (in đậm, wrap tối đa 2 dòng khi đủ chiều cao)
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F172A';
      ctx.font = `bold ${fontSz}px ${SERIF}`;
      const cdLines = cvWrapLines(ctx, t.chuyenDe || '', cols[1].w - 16, allowTwoLines ? 2 : 1);
      if (cdLines.length === 1) {
        ctx.fillText(cdLines[0], xPos + 8, midY);
      } else {
        ctx.fillText(cdLines[0], xPos + 8, midY - fontSz * 0.56);
        ctx.fillText(cdLines[1], xPos + 8, midY + fontSz * 0.56);
      }
      xPos += cols[1].w;

      // Cột 3: Năm học
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0F172A';
      ctx.font = `${fontSz}px ${SERIF}`;
      ctx.fillText(t.namHoc || '—', xPos + cols[2].w / 2, midY);
      xPos += cols[2].w;

      // Cột 4: Đào tạo lại (vẽ Pill màu trạng thái nổi bật kiểu CV)
      const pillBg = ev.status === 'expired' ? '#FCE8E6' : ev.status === 'soon' ? '#FEF7E0' : ev.status === 'valid' ? '#E6F4EA' : '#F1F5F9';
      const pillFg = ev.status === 'expired' ? '#B3261E' : ev.status === 'soon' ? '#B06000' : ev.status === 'valid' ? '#137333' : '#64748B';
      const reTxt = t.daoTaoLai || (ev.status === 'na' ? 'Miễn / K.YC' : 'Chưa ĐT');
      const pillW = cols[3].w - 18;
      const pillH = Math.max(12, Math.min(26, rowH - 4));
      cvDrawRoundedRect(ctx, xPos + 9, midY - pillH / 2, pillW, pillH, Math.min(6, pillH / 2));
      ctx.fillStyle = pillBg;
      ctx.fill();
      ctx.fillStyle = pillFg;
      ctx.font = `bold ${Math.max(9, fontSz - 1)}px ${SERIF}`;
      ctx.fillText(cvWrapLines(ctx, reTxt, pillW - 6, 1)[0], xPos + cols[3].w / 2, midY);
      xPos += cols[3].w;

      // Cột 5: Số Quyết định / Căn cứ pháp lý (wrap tối đa 2 dòng khi đủ chiều cao)
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1E293B';
      ctx.font = `${fontSz}px ${SERIF}`;
      const ccLines = cvWrapLines(ctx, t.canCu || '', cols[4].w - 16, allowTwoLines ? 2 : 1);
      if (ccLines.length === 1) {
        ctx.fillText(ccLines[0], xPos + 8, midY);
      } else {
        ctx.fillText(ccLines[0], xPos + 8, midY - fontSz * 0.56);
        ctx.fillText(ccLines[1], xPos + 8, midY + fontSz * 0.56);
      }

      y += rowH;
    });

    // Viền ngoài bảng nhấn đậm màu Teal
    ctx.strokeStyle = '#0F4C5C';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(M, tableStartY, CW, Math.max(headH, y - tableStartY));
  }

  // 7. Vùng Ngày tháng & Chữ ký xác nhận chuẩn trang A4
  if (cfg.showSignature) {
    const today = new Date();
    const dd = String(today.getDate()).padStart(2, '0');
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const yyyy = today.getFullYear();
    const leaderName = typeof resolveUnitLeaderName === 'function'
      ? resolveUnitLeaderName()
      : (() => {
          if (typeof state !== 'undefined' && state) {
            const cfgN = state.config && String(state.config.leaderName || state.config.doiTruong || '').trim();
            if (cfgN) return cfgN;
            if (Array.isArray(state.staff)) {
              const hit = state.staff.find(p => p && p.active !== false && /doi truong/.test(norm(p.title || p.role || '')) && !/(pho|pdt)/.test(norm(p.title || p.role || '')));
              if (hit && hit.name) return String(hit.name).trim();
            }
          }
          return 'Nguyễn Thanh Quý';
        })();

    const sigY = Math.min(H - 190, Math.max(y + 18, footerTopY));
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#334155';
    ctx.font = `italic 17px ${SERIF}`;
    ctx.fillText(`Đà Nẵng, ngày ${dd} tháng ${mm} năm ${yyyy}`, W - M - 20, sigY);

    const col1X = M + CW * 0.25;
    const col2X = M + CW * 0.75;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0F172A';
    ctx.font = `bold 17px ${SERIF}`;
    ctx.fillText('NGƯỜI KHAI HỒ SƠ', col1X, sigY + 28);
    ctx.fillText('ĐỘI TRƯỞNG ĐỘI CỨU HỎA KHẨN NGUY', col2X, sigY + 28);

    ctx.fillStyle = '#64748B';
    ctx.font = `italic 15px ${SERIF}`;
    ctx.fillText('(Ký và ghi rõ họ tên)', col1X, sigY + 51);
    ctx.fillText('(Ký, ghi rõ họ tên và xác nhận)', col2X, sigY + 51);

    ctx.fillStyle = '#0F172A';
    ctx.font = `bold 18px ${SERIF}`;
    ctx.fillText(r.hoTen || '', col1X, sigY + 132);
    ctx.fillText(leaderName, col2X, sigY + 132);
  }

  // Chân trang tinh tế
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(M, H - 56);
  ctx.lineTo(W - M, H - 56);
  ctx.stroke();
  ctx.fillStyle = '#64748B';
  ctx.font = `italic 13px ${SERIF}`;
  ctx.textAlign = 'left';
  ctx.fillText('Hệ thống Quản trị Đội Cứu hỏa Khẩn nguy · Hồ sơ CV chuẩn A4 Times New Roman', M, H - 48);
  ctx.textAlign = 'right';
  ctx.fillText(`MNV: ${extractCleanMnv(r.mnv) || '—'}`, W - M, H - 48);

  return canvas;
}

function canvasToPngUint8(canvas) {
  return new Promise(resolve => {
    canvas.toBlob(async blob => {
      if (!blob) return resolve(new Uint8Array());
      const buf = await blob.arrayBuffer();
      resolve(new Uint8Array(buf));
    }, 'image/png');
  });
}

async function exportCvCanvasZip(targetList, scopeLabel = '', onProgress = null) {
  if (!targetList || !targetList.length) return alert('Không có hồ sơ để xuất.');
  const entries = new Map();
  const offscreen = document.createElement('canvas');
  try {
    for (let i = 0; i < targetList.length; i++) {
      const rec = ensureRecordShape(targetList[i]);
      if (typeof onProgress === 'function') onProgress(i + 1, targetList.length, rec.hoTen);
      await renderPersonCvToCanvas(rec, offscreen);
      const pngBytes = await canvasToPngUint8(offscreen);
      const idxStr = String(i + 1).padStart(2, '0');
      const cleanName = norm(rec.hoTen || 'NhanSu').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      const mnvStr = extractCleanMnv(rec.mnv) || idxStr;
      putZipStored(entries, `${idxStr}_CV_${mnvStr}_${cleanName}.png`, pngBytes);
    }
  } finally {
    offscreen.width = 0;
    offscreen.height = 0;
  }
  const zipBlob = writeZip(entries, 'application/zip');
  const cleanTag = scopeLabel ? '_' + norm(scopeLabel).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') : '';
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadBlob(zipBlob, `Bo_Anh_CV_CHKN${cleanTag}_${targetList.length}_CBCNV_${dateTag}.zip`, 'hrExport');
}

async function printCvCanvasesA4(targetList) {
  if (!targetList || !targetList.length) return;
  let printRoot = document.getElementById('cvPrintRoot');
  if (!printRoot) {
    printRoot = document.createElement('div');
    printRoot.id = 'cvPrintRoot';
    document.body.appendChild(printRoot);
  }
  printRoot.innerHTML = '';

  let pageStyle = document.getElementById('cvPrintPageStyle');
  if (!pageStyle) {
    pageStyle = document.createElement('style');
    pageStyle.id = 'cvPrintPageStyle';
    document.head.appendChild(pageStyle);
  }
  pageStyle.textContent = '@page { size: A4 portrait; margin: 0; }';

  const offscreen = document.createElement('canvas');
  const imgs = [];
  try {
    for (let i = 0; i < targetList.length; i++) {
      await renderPersonCvToCanvas(targetList[i], offscreen);
      const img = document.createElement('img');
      img.className = 'cv-print-page';
      img.src = offscreen.toDataURL('image/png');
      printRoot.appendChild(img);
      imgs.push(img);
    }
  } finally {
    offscreen.width = 0;
    offscreen.height = 0;
  }
  await Promise.all(imgs.map(im => (im.decode ? im.decode().catch(() => {}) : Promise.resolve())));

  document.body.classList.add('cv-print-mode');
  const cleanup = () => {
    document.body.classList.remove('cv-print-mode');
    if (pageStyle) pageStyle.textContent = '';
    if (printRoot) printRoot.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => { window.print(); }, 80);
  setTimeout(cleanup, 120000);
}

function openCvCanvasPreviewModal(targetList, scopeLabel = '', initialIdx = 0) {
  if (!targetList || !targetList.length) return alert('Không có hồ sơ nào để hiển thị CV.');
  let curIdx = Math.max(0, Math.min(targetList.length - 1, Number(initialIdx) || 0));
  const multi = targetList.length > 1;
  const optsHtml = targetList.map((r, i) =>
    `<option value="${i}">${i + 1}/${targetList.length} — ${esc(r.hoTen)} (${esc(extractCleanMnv(r.mnv))})</option>`
  ).join('');

  openModal(
    `🖼️ Bản xem trước CV Canvas chuẩn A4 (${targetList.length} hồ sơ)`,
    `<div class="cv-preview-wrap">
       ${multi ? `
       <div class="cv-preview-nav">
         <button type="button" class="btn sm" id="btnCvPrev">◀ Trước</button>
         <select id="selCvPerson" style="flex:1;min-width:180px">${optsHtml}</select>
         <button type="button" class="btn sm" id="btnCvNext">Sau ▶</button>
       </div>` : ''}
       <div class="cv-canvas-stage">
         <canvas id="cvPreviewCanvas" width="1240" height="1754"></canvas>
       </div>
       <div id="cvExportStatus" class="small muted" style="text-align:center;margin-top:6px">Chuẩn khổ A4 (1240×1754 px · 150 DPI) · Font Times New Roman · Khít 1 trang ngay ngắn</div>
     </div>`,
    `<button type="button" class="btn" onclick="closeModal()">Đóng</button>
     <button type="button" class="btn" id="btnCvOpenConfig">⚙️ Tùy chọn CV</button>
     <button type="button" class="btn" id="btnCvPrintA4">🖨️ In / Lưu PDF A4${multi ? ` (${targetList.length})` : ''}</button>
     <button type="button" class="btn" id="btnCvExportDocx">📄 Word CV (.docx)</button>
     ${multi ? `<button type="button" class="btn" id="btnCvExportZip">📦 Xuất bộ ảnh ZIP (${targetList.length})</button>` : ''}
     <button type="button" class="btn primary" id="btnCvDownloadPng">🖼️ Lưu / Chia sẻ ảnh CV (.png)</button>`
  );

  const modalEl = document.querySelector('#modalWrap .modal');
  if (modalEl) modalEl.classList.add('modal-cv-wide');

  const drawCurrent = async () => {
    const cvs = document.getElementById('cvPreviewCanvas');
    if (!cvs) return;
    await renderPersonCvToCanvas(targetList[curIdx], cvs);
    const sel = document.getElementById('selCvPerson');
    if (sel) sel.value = String(curIdx);
    const bPrev = document.getElementById('btnCvPrev');
    const bNext = document.getElementById('btnCvNext');
    if (bPrev) bPrev.disabled = curIdx <= 0;
    if (bNext) bNext.disabled = curIdx >= targetList.length - 1;
  };

  document.getElementById('btnCvOpenConfig')?.addEventListener('click', () => {
    openCvCanvasConfigModal({ targetList, scopeLabel, curIdx });
  });
  document.getElementById('btnCvPrev')?.addEventListener('click', () => {
    if (curIdx > 0) { curIdx--; drawCurrent(); }
  });
  document.getElementById('btnCvNext')?.addEventListener('click', () => {
    if (curIdx < targetList.length - 1) { curIdx++; drawCurrent(); }
  });
  document.getElementById('selCvPerson')?.addEventListener('change', e => {
    curIdx = Math.max(0, Math.min(targetList.length - 1, Number(e.target.value) || 0));
    drawCurrent();
  });

  document.getElementById('btnCvDownloadPng')?.addEventListener('click', async () => {
    const cvs = document.getElementById('cvPreviewCanvas');
    if (!cvs) return;
    const rec = targetList[curIdx];
    const cleanName = norm(rec.hoTen || 'NhanSu').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const fname = `CV_CHKN_${extractCleanMnv(rec.mnv)}_${cleanName}.png`;
    cvs.toBlob(blob => {
      if (blob) downloadBlob(blob, fname, 'hrExport');
    }, 'image/png');
  });

  document.getElementById('btnCvExportZip')?.addEventListener('click', async () => {
    const btn = document.getElementById('btnCvExportZip');
    const stEl = document.getElementById('cvExportStatus');
    if (btn) btn.disabled = true;
    try {
      await exportCvCanvasZip(targetList, scopeLabel, (done, total, name) => {
        if (stEl) stEl.textContent = `⏳ Đang vẽ & đóng gói ảnh CV (${done}/${total}): ${name}…`;
      });
      if (stEl) stEl.textContent = `✅ Đã đóng gói thành công ${targetList.length} ảnh CV chuẩn A4 vào file .zip!`;
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('btnCvExportDocx')?.addEventListener('click', async () => {
    await exportTrainingDocx(targetList, scopeLabel);
  });

  document.getElementById('btnCvPrintA4')?.addEventListener('click', async () => {
    const stEl = document.getElementById('cvExportStatus');
    if (stEl) stEl.textContent = `🖨️ Đang dàn trang ${targetList.length} bản CV chuẩn A4 dọc để in / lưu PDF…`;
    await printCvCanvasesA4(targetList);
    if (stEl) stEl.textContent = 'Chuẩn khổ A4 (1240×1754 px · 150 DPI) · Font Times New Roman · Khít 1 trang ngay ngắn';
  });

  drawCurrent();
}

