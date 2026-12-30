/* ==========================================================================
   BỘ QUÉT THÔNG MINH WORD (.DOCX) & EXCEL (.XLSX/.XLS/.CSV) – TỰ PHÂN TẦNG
   ========================================================================== */
function isFooterOrNoiseRow(rawText) {
  const n = norm(rawText);
  if (!n) return true;
  if (/^(tong cong|cong\s*:|tong so|nguoi lap|nguoi khai|lap bieu|duyet|phe duyet|ky ten|ghi chu\s*:|da nang,|ngay \d+ thang \d+|cong hoa xa hoi|doc lap|ho so theo doi)/.test(n)) return true;
  if (n.includes('ky va ghi ro') || n.includes('ky, ghi ro') || n.includes('ket qua dao tao') || n.includes('huan luyen dinh ky')) return true;
  if (n === 'tong' || n === 'cong') return true;
  return false;
}

function classifyBannerLevel(rawText) {
  const s = String(rawText || '').replace(/\s+/g, ' ').trim();
  const n = norm(s);
  if (!s || s.length < 3 || s.length > 110 || isFooterOrNoiseRow(s)) return null;
  if (/^\d+$/.test(s)) return null;
  // Bỏ qua tiêu đề nội bộ bảng đào tạo / tên cơ quan đầu trang
  if (/(ket qua dao tao|huan luyen dinh ky|nang dinh chuyen mon|trung tam dieu hanh|cang hang khong|tong cong ty)/.test(n)) return null;
  // Tầng 1 ưu tiên: Số La Mã (I., II., IV...), chữ in hoa đầu mục (A., B.), Tổ/Kíp/Ca/Ban chỉ huy/Khối/Đội
  if (/^(?:(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\.\s|[A-Z]\.\s)/.test(s) ||
      /^(?:phan\s|muc\s|to(?:\s*truc)?\s*(?:so\s*)?\d+|kip(?:\s*truc)?\s*\d+|ca\s*truc\s*\d+|ban chi huy|lanh dao|chi huy doi|khoi\s|doi\s)/i.test(n)) {
    return { level: 1, label: s };
  }
  // Tầng 2: Trạm, mục nhỏ a., a), 1.1, Nhóm, Bộ phận
  if (/^[a-z](?:\)|\.\s)/.test(s) ||
      /^(?:tram\s*(?:so\s*)?\d+|\d+\.\d+\.?\s|nhom\s|bo phan\s)/i.test(n)) {
    return { level: 2, label: s };
  }
  return null;
}

function detectSmartColumnMap(headerCells) {
  const colIdx = {
    stt: -1, mnv: -1, hoTen: -1, hoDem: -1, ten: -1,
    ngaySinh: -1, noiO: -1, queQuan: -1, noiSinh: -1,
    chucVu: -1, donVi: -1, toTruc: -1, sectionGroup: -1, sectionSub: -1, tram: -1,
    cccd: -1, ngayCap: -1, sdt: -1, email: -1,
    trinhDoChuyenMon: -1, giayPhepKTVHTB: -1, ngoaiNguTinHoc: -1
  };
  const usedCols = new Set();
  const extraCols = [];
  const rawLabels = headerCells.map(c => String(c || '').replace(/\s+/g, ' ').trim());
  const normLabels = rawLabels.map(c => norm(c));

  const pick = (key, pred) => {
    const idx = normLabels.findIndex((h, i) => !usedCols.has(i) && h && pred(h));
    if (idx >= 0) { colIdx[key] = idx; usedCols.add(idx); }
  };

  pick('stt', h => h === 'stt' || h === 'tt' || h === 'so tt' || h === 'so thu tu');
  pick('mnv', h => h === 'mnv' || h === 'msnv' || h.includes('ma nv') || h.includes('ma nhan vien') || h.includes('ma so nv') || h.includes('ma cb') || h === 'ma so');

  // Ưu tiên nhận diện cặp cột tách "Họ đệm" + "Tên" (kể cả khi tiêu đề 2 dòng gộp "Họ và tên | Họ đệm / Tên")
  const hasSplitName = normLabels.some(h => h.includes('ho dem') || h.includes('ten dem') || h.includes('ho lot') || h === 'ho') &&
    normLabels.some(h => h === 'ten' || h === 'ten goi' || h === 'ho va ten ten' || h === 'ho ten ten');
  if (hasSplitName) {
    pick('hoDem', h => h.includes('ho dem') || h.includes('ten dem') || h.includes('ho lot') || h === 'ho');
    pick('ten', h => h === 'ten' || h === 'ten goi' || h === 'ho va ten ten' || h === 'ho ten ten');
  } else {
    pick('hoTen', h => !h.includes('ten dem') && !h.includes('ho dem') && !h.includes('ho lot') &&
      (h.includes('ho va ten') || h === 'ho ten' || h.includes('ho ten cb') || h.includes('ten nhan vien') || h === 'cbcnv'));
  }

  pick('ngaySinh', h => h.includes('ngay sinh') || h.includes('nam sinh') || h.includes('sinh ngay') || h === 'dob');
  pick('chucVu', h => h.includes('chuc vu') || h.includes('chuc danh') || h.includes('vi tri') || h === 'nhiem vu');
  pick('toTruc', h => h === 'to' || h.includes('to truc') || h === 'kip' || h.includes('kip truc') || h === 'ca truc' || h === 'nhom truc');
  pick('sectionGroup', h => h.includes('tang khoi') || h.includes('phan tang') || h.includes('khoi truc') || h.includes('nhom phan tang'));
  pick('sectionSub', h => h.includes('nhanh tram') || h.includes('phan nhanh') || h === 'nhanh');
  pick('tram', h => h === 'tram' || h.includes('tram truc') || h.includes('khu vuc'));
  pick('donVi', h => h.includes('don vi') || h.includes('phong ban') || h.includes('bo phan') || h === 'doi');
  pick('cccd', h => (h.includes('cccd') || h.includes('cmnd') || h.includes('can cuoc')) && !h.includes('ngay cap') && !h.includes('noi cap'));
  pick('ngayCap', h => h.includes('ngay cap'));
  pick('sdt', h => h.includes('dien thoai') || h === 'sdt' || h.includes('so dt') || h.includes('di dong') || h.includes('phone') || h.includes('lien he'));
  pick('email', h => h.includes('email') || h.includes('thu dien tu') || h === 'mail');
  pick('noiO', h => h.includes('noi o') || h.includes('cho o') || h.includes('dia chi') || h.includes('thuong tru') || h.includes('tam tru'));
  pick('queQuan', h => h.includes('que quan') || h.includes('nguyen quan'));
  pick('noiSinh', h => h.includes('noi sinh'));
  pick('trinhDoChuyenMon', h => h.includes('trinh do') && !h.includes('ngoai ngu') && !h.includes('tin hoc') || h.includes('chuyen mon') || h.includes('bang cap'));
  pick('giayPhepKTVHTB', h => h.includes('giay phep') || h.includes('nang dinh') || h.includes('ktvhtb'));
  pick('ngoaiNguTinHoc', h => h.includes('ngoai ngu') || h.includes('tin hoc'));

  rawLabels.forEach((lbl, i) => {
    if (!usedCols.has(i) && lbl && !/^\d{1,2}$/.test(lbl)) {
      extraCols.push({ idx: i, label: lbl });
    }
  });

  const hasName = colIdx.hoTen >= 0 || (colIdx.hoDem >= 0 && colIdx.ten >= 0);
  const score = (hasName ? 4 : 0) + (colIdx.mnv >= 0 ? 2 : 0) + (colIdx.stt >= 0 ? 1 : 0) +
    (colIdx.chucVu >= 0 ? 1 : 0) + (colIdx.cccd >= 0 ? 1 : 0) + (colIdx.sdt >= 0 ? 1 : 0) + (colIdx.ngaySinh >= 0 ? 1 : 0);

  return { colIdx, extraCols, hasName, score };
}

function findSmartHeaderRow(rows) {
  let best = null;
  const limit = Math.min(rows.length, 22);
  for (let r = 0; r < limit; r++) {
    const row = rows[r] || [];
    const m1 = detectSmartColumnMap(row);
    if (m1.hasName && m1.score >= 5 && (!best || m1.score > best.score)) {
      best = { headerIdx: r, dataStart: r + 1, ...m1 };
    }
    // Kiểm tra trường hợp tiêu đề gộp 2 dòng liên tiếp
    if (r + 1 < limit) {
      const next = rows[r + 1] || [];
      const maxLen = Math.max(row.length, next.length);
      const combined = Array.from({ length: maxLen }, (_, c) => {
        const a = String(row[c] || '').trim(), b = String(next[c] || '').trim();
        if (!b || norm(a) === norm(b)) return a;
        if (!a) return b;
        return `${a} ${b}`;
      });
      const m2 = detectSmartColumnMap(combined);
      const nextLooksSubHdr = next.some(c => {
        const nc = norm(c);
        return nc === 'ten' || nc === 'ho dem' || nc === 'ngay cap' || nc === 'so' || nc === 'nam' || nc === 'nu';
      });
      const beatsOrExtends = !best ? m2.score >= 5 : (best.headerIdx === r ? m2.score >= best.score : m2.score > best.score);
      if (m2.hasName && nextLooksSubHdr && beatsOrExtends) {
        best = { headerIdx: r, dataStart: r + 2, ...m2 };
      }
    }
  }
  return best;
}

function extractNameFromRow(row, colIdx) {
  if (colIdx.hoTen >= 0) return String(row[colIdx.hoTen] || '').replace(/\s+/g, ' ').trim();
  if (colIdx.hoDem >= 0 && colIdx.ten >= 0) {
    return `${String(row[colIdx.hoDem] || '').trim()} ${String(row[colIdx.ten] || '').trim()}`.replace(/\s+/g, ' ').trim();
  }
  return '';
}

function scanTabularRowsSmart(rows, opts = {}) {
  const { defaultSection = '', sourceFile = '', getAvatarForRow = null } = opts;
  const hdr = findSmartHeaderRow(rows);
  if (!hdr) return { items: [], title: '', extraColNames: [], detectedLayers: [] };

  // Lấy tiêu đề lớn phía trên bảng nếu có
  let title = '';
  for (let r = 0; r < hdr.headerIdx; r++) {
    const line = (rows[r] || []).map(c => String(c || '').trim()).filter(Boolean).join(' ');
    if (line.length >= 10 && /(danh sach|bang tong hop|trich ngang|doi |can bo|nhan vien)/i.test(norm(line))) {
      title = line;
      break;
    }
  }

  let curSection = defaultSection;
  let curSub = '';
  const items = [];
  const extraColSet = new Set();
  const layerSet = new Set();

  for (let r = hdr.dataStart; r < rows.length; r++) {
    const row = rows[r] || [];
    const nonEmpty = row.map((c, idx) => ({ idx, val: String(c || '').replace(/\s+/g, ' ').trim() })).filter(x => x.val);
    if (!nonEmpty.length) continue;

    const joinedAll = nonEmpty.map(x => x.val).join(' ');
    if (isFooterOrNoiseRow(joinedAll)) continue;

    // Kiểm tra dòng phân tầng / tiêu đề nhóm xen giữa bảng
    const mnvVal = hdr.colIdx.mnv >= 0 ? extractCleanMnv(row[hdr.colIdx.mnv]) : '';
    const nameVal = extractNameFromRow(row, hdr.colIdx);
    const hasPersonCore = !!(nameVal && /\p{L}/u.test(nameVal) && nameVal.split(' ').length >= 2 && !classifyBannerLevel(nameVal));

    if (!mnvVal && (!hasPersonCore || nonEmpty.length <= 2)) {
      const candidateText = nonEmpty.length === 1 ? nonEmpty[0].val : nonEmpty.map(x => x.val).join(' ');
      const banner = classifyBannerLevel(candidateText);
      if (banner) {
        if (banner.level === 1) { curSection = banner.label; curSub = ''; }
        else { curSub = banner.label; }
        continue;
      }
      // Dòng tiêu đề in hoa chỉ nằm ở 1 ô duy nhất (hoặc ô gộp) -> nhận là phân tầng
      if (nonEmpty.length === 1 && candidateText.length >= 4 && candidateText.length <= 90 && !/^\d+$/.test(candidateText) && !hasPersonCore) {
        curSection = candidateText;
        curSub = '';
        continue;
      }
    }

    if (!nameVal && !mnvVal) continue;
    // Bỏ qua dòng lặp lại tiêu đề giữa bảng (khi nối nhiều trang)
    if (norm(nameVal).includes('ho va ten') || norm(nameVal) === 'ho ten') continue;

    const get = k => hdr.colIdx[k] >= 0 ? String(row[hdr.colIdx[k]] || '').replace(/\s+/g, ' ').trim() : '';
    const chucVu = get('chucVu');
    const donVi = get('donVi') || 'Đội CHKN';
    const rawTo = get('toTruc');
    const rawTram = get('tram');
    const rawSecGroup = get('sectionGroup');
    const rawSecSub = get('sectionSub');

    const toTruc = extractTeamLabel(rawTo) || extractTeamLabel(chucVu) || extractTeamLabel(rawSecGroup) || extractTeamLabel(curSection) || extractTeamLabel(curSub) || extractTeamLabel(donVi) || '';
    const sectionSub = rawSecSub || curSub || extractStationLabel(rawTram) || extractStationLabel(curSection) || '';
    const sectionGroup = rawSecGroup || curSection || toTruc || (donVi && norm(donVi) !== 'doi chkn' ? donVi : '');

    const extraFields = {};
    const matrixTrainings = [];
    const trainingColRx = /(ly thuyet|thuc hanh|chua chay|kien thuc chung|ktchkdd|atvsld|an toan ve sinh|hang hoa nguy hiem|\bhnh\b|an toan hang khong|an toan san do|\bathk\b|an ninh hang khong|an kvhc|xe o to|xe chua chay|quan ly an toan|\bsms\b|resqtec|cuu ho tau bay|kiem tra pccc|dh pccc)/;
    const isValidSubjectHeader = lbl => {
      const clean = String(lbl || '').replace(/\s+/g, ' ').trim();
      const nl = norm(clean);
      if (clean.length < 4 || clean.length > 75 || /[?;]/.test(clean)) return false;
      if (/(ghi chu|note|so dien thoai|\bsdt\b|ngay sinh|ma nhan vien|\bmnv\b|chuc vu|don vi|dia chi|email|cccd|cmnd|to truc|tram\b|xep loai|ket qua|diem\b|tong cong)/.test(nl)) return false;
      return true;
    };
    for (const ec of hdr.extraCols) {
      const v = cleanDirtyDateStr(String(row[ec.idx] || '').replace(/\s+/g, ' ').trim());
      if (!v) continue;
      if (trainingColRx.test(norm(ec.label)) && isValidSubjectHeader(ec.label)) {
        const sub = matchSubjectCatalogEntry(ec.label, 0);
        const nv = norm(v);
        let namHoc = '', daoTaoLai = '', canCu = '';
        if (nv.includes('khong dao tao') || nv.includes('khong can') || nv.includes('mien')) {
          namHoc = 'Không đào tạo'; daoTaoLai = 'Không đào tạo'; canCu = 'Không đào tạo';
        } else if (nv.includes('chua ') || nv === 'x' || nv === '-') {
          namHoc = 'Chưa đào tạo'; daoTaoLai = 'Chưa đào tạo'; canCu = 'Chưa đào tạo';
        } else {
          const allYears = v.match(/\b(20\d{2})\b/g) || [];
          const dmy = v.match(/(\d{1,2})\/(\d{1,2})\/(20\d{2})/);
          const dmyStr = dmy ? `${dmy[1].padStart(2, '0')}/${dmy[2].padStart(2, '0')}/${dmy[3]}` : '';
          const dmyPrefix = dmy ? `${dmy[1].padStart(2, '0')}/${dmy[2].padStart(2, '0')}/` : '';
          if (allYears.length >= 2) {
            namHoc = allYears[0];
            daoTaoLai = dmyStr || allYears[1];
            canCu = v;
          } else if (dmy) {
            const yr = Number(dmy[3]);
            const curYr = new Date().getFullYear();
            if (yr > curYr) { daoTaoLai = dmyStr; namHoc = String(yr - (sub.cycle || 3)); }
            else { namHoc = dmyStr; daoTaoLai = `${dmyPrefix}${yr + (sub.cycle || 3)}`; }
            canCu = v;
          } else if (allYears.length === 1) {
            const yr = Number(allYears[0]);
            namHoc = String(yr);
            daoTaoLai = String(yr + (sub.cycle || 3));
            canCu = v.length > 6 ? v : '';
          } else {
            namHoc = v;
            daoTaoLai = v;
          }
        }
        matrixTrainings.push({ stt: sub.stt, chuyenDe: sub.name, namHoc, daoTaoLai, canCu });
      } else {
        extraFields[ec.label] = v;
        extraColSet.add(ec.label);
      }
    }

    if (sectionGroup) layerSet.add(sectionGroup);
    items.push({
      stt: get('stt'),
      mnv: mnvVal,
      hoTen: nameVal,
      ngaySinh: get('ngaySinh'),
      noiO: get('noiO'),
      queQuan: get('queQuan'),
      noiSinh: get('noiSinh'),
      chucVu,
      donVi,
      toTruc,
      sectionGroup,
      sectionSub,
      cccd: normalizeCccd(get('cccd')),
      ngayCap: get('ngayCap'),
      sdt: get('sdt'),
      email: get('email'),
      trinhDoChuyenMon: get('trinhDoChuyenMon'),
      giayPhepKTVHTB: cleanDirtyDateStr(get('giayPhepKTVHTB')),
      ngoaiNguTinHoc: get('ngoaiNguTinHoc'),
      roleTier: classifyHrRoleTier(chucVu, `${sectionGroup} ${sectionSub}`),
      extraFields,
      trainings: matrixTrainings.length ? matrixTrainings : undefined,
      sourceFile,
      _avatarRowIdx: r
    });
  }

  return { items, title, extraColNames: Array.from(extraColSet), detectedLayers: Array.from(layerSet) };
}

function expandWorksheetMergesToAoa(ws, xlsxLib) {
  const rows = xlsxLib.utils.sheet_to_json(ws, { header: 1, defval: '' });
  const merges = ws['!merges'] || [];
  for (const mg of merges) {
    const topVal = rows[mg.s.r]?.[mg.s.c];
    if (topVal === undefined || topVal === '') continue;
    // Chỉ lan truyền giá trị cho vùng tiêu đề (<= 20 dòng đầu) hoặc cột gộp dọc ngắn (tên Tổ / Đơn vị),
    // không nhân bản giá trị ngang của dòng tiêu đề nhóm (để nhận diện dòng phân tầng 1 ô duy nhất)
    const isHorizontalFullBanner = mg.s.r === mg.e.r && (mg.e.c - mg.s.c) >= 3 && mg.s.r > 2;
    if (isHorizontalFullBanner) continue;
    for (let r = mg.s.r; r <= mg.e.r; r++) {
      if (!rows[r]) rows[r] = [];
      for (let c = mg.s.c; c <= mg.e.c; c++) {
        if (r === mg.s.r && c === mg.s.c) continue;
        if (rows[r][c] === undefined || rows[r][c] === '') rows[r][c] = topVal;
      }
    }
  }
  return rows;
}

async function parseSmartExcelFile(file) {
  const xlsxLib = await ensureLib('XLSX');
  if (!xlsxLib) throw new Error('Chưa tải được thư viện XLSX.');
  const buf = await file.arrayBuffer();
  const wb = xlsxLib.read(buf, { type: 'array', raw: false });

  const allItems = [];
  const allExtraCols = new Set();
  const allLayers = new Set();
  const scannedSheets = [];
  let detectedTitle = '';
  const specialNangDinh = [];
  const specialDaoTao = [];

  const nonSpecialSheets = wb.SheetNames.filter(n => n !== 'NangDinh_KTVHTB' && n !== 'DaoTao_ChiTiet');
  const multiSheetMode = nonSpecialSheets.length > 1;

  for (const shName of wb.SheetNames) {
    const ws = wb.Sheets[shName];
    if (shName === 'NangDinh_KTVHTB') {
      specialNangDinh.push(...xlsxLib.utils.sheet_to_json(ws, { defval: '' }));
      scannedSheets.push(shName);
      continue;
    }
    if (shName === 'DaoTao_ChiTiet') {
      specialDaoTao.push(...xlsxLib.utils.sheet_to_json(ws, { defval: '' }));
      scannedSheets.push(shName);
      continue;
    }
    const rows = expandWorksheetMergesToAoa(ws, xlsxLib);
    const defaultSec = multiSheetMode && !/^sheet\d+$/i.test(shName.trim()) ? shName.trim() : '';
    const res = scanTabularRowsSmart(rows, { defaultSection: defaultSec, sourceFile: file.name });
    if (res.items.length) {
      scannedSheets.push(`${shName} (${res.items.length})`);
      if (res.title && !detectedTitle) detectedTitle = res.title;
      res.extraColNames.forEach(c => allExtraCols.add(c));
      res.detectedLayers.forEach(l => allLayers.add(l));
      allItems.push(...res.items);
    }
  }

  return {
    items: allItems,
    title: detectedTitle,
    extraColNames: Array.from(allExtraCols),
    detectedLayers: Array.from(allLayers),
    detailNote: `Excel (${scannedSheets.join(', ') || wb.SheetNames.join(', ')})`,
    specialNangDinh,
    specialDaoTao
  };
}

async function parseSmartDocxFile(file) {
  const zipLib = await ensureLib('JSZip');
  if (!zipLib) throw new Error('Chưa tải được thư viện JSZip để đọc file .docx.');

  const buf = await file.arrayBuffer();
  const zip = await zipLib.loadAsync(buf);
  const docEntry = zip.file('word/document.xml');
  if (!docEntry) throw new Error('File .docx không có nội dung word/document.xml.');
  const docXmlStr = await docEntry.async('string');
  const relsStr = zip.file('word/_rels/document.xml.rels') ? await zip.file('word/_rels/document.xml.rels').async('string') : '';

  const relMap = {};
  if (relsStr) {
    const relDoc = new DOMParser().parseFromString(relsStr, 'application/xml');
    Array.from(relDoc.getElementsByTagName('Relationship')).forEach(rel => {
      relMap[rel.getAttribute('Id')] = rel.getAttribute('Target');
    });
  }

  const xmlDoc = new DOMParser().parseFromString(docXmlStr, 'application/xml');
  const body = xmlDoc.getElementsByTagNameNS('*', 'body')[0];
  if (!body) throw new Error('Không đọc được phần thân tài liệu Word.');

  const getParaText = p => Array.from(p.getElementsByTagNameNS('*', 't')).map(t => t.textContent).join('').replace(/\s+/g, ' ').trim();
  const getCellText = tc => Array.from(tc.getElementsByTagNameNS('*', 'p')).map(p =>
    Array.from(p.getElementsByTagNameNS('*', 't')).map(t => t.textContent).join('')
  ).join('\n').trim();

  async function extractCellAvatar(tc) {
    const blips = Array.from(tc.getElementsByTagNameNS('*', 'blip'));
    if (!blips.length) return '';
    const rId = blips[0].getAttribute('r:embed') || blips[0].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
    const target = relMap[rId];
    if (!target) return '';
    const mediaPath = target.startsWith('word/') ? target : `word/${target.replace(/^\/+/, '')}`;
    const imgFile = zip.file(mediaPath);
    if (!imgFile) return '';
    const base64 = await imgFile.async('base64');
    const lowerP = mediaPath.toLowerCase();
    const mime = lowerP.endsWith('.png') ? 'image/png' : (lowerP.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
    return await compressAvatar(`data:${mime};base64,${base64}`);
  }

  function extractDocxTableGrid(tbl) {
    const trs = Array.from(tbl.childNodes).filter(n => n.nodeType === 1 && n.localName === 'tr');
    const grid = [];
    const tcRefs = [];
    let prev = [];
    for (const tr of trs) {
      const row = [], rowTcs = [];
      const tcs = Array.from(tr.childNodes).filter(n => n.nodeType === 1 && n.localName === 'tc');
      for (const tc of tcs) {
        const tcPr = Array.from(tc.childNodes).find(n => n.nodeType === 1 && n.localName === 'tcPr');
        const gsEl = tcPr ? Array.from(tcPr.childNodes).find(n => n.nodeType === 1 && n.localName === 'gridSpan') : null;
        const span = Math.max(1, Number(gsEl?.getAttribute('w:val') || gsEl?.getAttribute('val') || 1));
        const vmEl = tcPr ? Array.from(tcPr.childNodes).find(n => n.nodeType === 1 && n.localName === 'vMerge') : null;
        const vmVal = vmEl ? (vmEl.getAttribute('w:val') || vmEl.getAttribute('val') || 'continue') : null;
        const txt = getCellText(tc);
        const colIdx = row.length;
        const isVCont = vmEl && vmVal !== 'restart' && !txt;
        const finalVal = isVCont && prev[colIdx] ? prev[colIdx] : txt;
        row.push(finalVal);
        rowTcs.push(tc);
        for (let s = 1; s < span; s++) { row.push(''); rowTcs.push(null); }
      }
      prev = row;
      grid.push(row);
      tcRefs.push(rowTcs);
    }
    return { grid, tcRefs };
  }

  const allItems = [];
  const allExtraCols = new Set();
  const allLayers = new Set();
  let detectedTitle = '';
  let cardCount = 0, tableRosterCount = 0, paraCount = 0;

  // Duyệt tuần tự các phần tử con trực tiếp của <w:body> để bắt chính xác tiêu đề mục nằm trước mỗi bảng!
  const children = Array.from(body.childNodes).filter(n => n.nodeType === 1);
  let curDocSection = '';
  let curDocSub = '';
  const looseParas = [];

  for (let idx = 0; idx < children.length; idx++) {
    const node = children[idx];
    if (node.localName === 'p') {
      const txt = getParaText(node);
      if (!txt) continue;
      if (!detectedTitle && /(danh sach|bang tong hop|trich ngang|ho so dao tao|doi cuu hoa|doi chkn)/i.test(norm(txt))) {
        detectedTitle = txt;
      }
      const banner = classifyBannerLevel(txt);
      if (banner) {
        if (banner.level === 1) { curDocSection = banner.label; curDocSub = ''; }
        else { curDocSub = banner.label; }
      } else {
        looseParas.push({ txt, sec: curDocSection, sub: curDocSub });
      }
      continue;
    }

    if (node.localName !== 'tbl') continue;

    // Kiểm tra Mode 1: Thẻ Hồ sơ Đào tạo CHKN chuẩn (có "Mã nhân viên:" và "Họ và tên:")
    const trs = Array.from(node.getElementsByTagNameNS('*', 'tr'));
    if (!trs.length) continue;
    const firstRowCells = Array.from(trs[0].getElementsByTagNameNS('*', 'tc'));
    const fullInfoText = firstRowCells.map(getCellText).join('\n');

    if (norm(fullInfoText).includes('ma nhan vien:') && norm(fullInfoText).includes('ho va ten:')) {
      const collapsedInfo = fullInfoText.replace(/[ \t]+/g, ' ');
      const normalizedBlock = collapsedInfo
        .replace(/\s*•\s*/g, '\n')
        .replace(/(Họ và tên\s*:|Mã nhân viên\s*:|Ngày sinh\s*:|Nơi sinh\s*:|Chức danh công tác\s*:|Chức vụ\s*:|Trình độ chuyên môn\s*:|Giấy phép,\s*năng định KTVHTB\s*:|Trình độ ngoại ngữ\s*\/\s*Tin học\s*:|Số CCCD\s*:|Điện thoại\s*:|Đơn vị\s*:)/gi, '\n$1');

      const lines = normalizedBlock.split(/\n+/).map(l => l.replace(/^[•\-\*\s]+/, '').trim()).filter(Boolean);
      const getField = prefixNorm => {
        const line = lines.find(l => norm(l).startsWith(prefixNorm));
        if (!line) return '';
        const ci = line.indexOf(':');
        return ci >= 0 ? line.slice(ci + 1).replace(/\s+/g, ' ').trim() : '';
      };

      const hoTen = getField('ho va ten');
      const mnv = extractCleanMnv(getField('ma nhan vien'));
      if (!mnv && !hoTen) continue;

      const chucVu = getField('chuc danh cong tac') || getField('chuc vu');
      const donVi = getField('don vi') || 'Đội CHKN';
      const toTruc = extractTeamLabel(chucVu) || extractTeamLabel(curDocSection) || extractTeamLabel(curDocSub) || '';

      let avatarDataUrl = '';
      for (const tc of firstRowCells) {
        const av = await extractCellAvatar(tc);
        if (av) { avatarDataUrl = av; break; }
      }

      const rec = {
        mnv, hoTen,
        ngaySinh: getField('ngay sinh'),
        noiSinh: getField('noi sinh'),
        chucVu,
        donVi,
        sectionGroup: curDocSection,
        sectionSub: curDocSub,
        toTruc,
        cccd: normalizeCccd(getField('so cccd')),
        sdt: getField('dien thoai'),
        trinhDoChuyenMon: getField('trinh do chuyen mon'),
        giayPhepKTVHTB: cleanDirtyDateStr(getField('giay phep, nang dinh ktvhtb')),
        ngoaiNguTinHoc: getField('trinh do ngoai ngu / tin hoc'),
        avatar: avatarDataUrl || '',
        sourceFile: file.name
      };

      // Quét tiếp phía sau (bỏ qua cả đoạn trống lẫn tiêu đề như "I. KẾT QUẢ ĐÀO TẠO, HUẤN LUYỆN ĐỊNH KỲ...") để bắt đúng bảng đào tạo
      let nextTblIdx = -1;
      for (let scan = idx + 1; scan < Math.min(children.length, idx + 16); scan++) {
        const cand = children[scan];
        if (cand.localName === 'p') {
          const pTxt = norm(getParaText(cand));
          if (pTxt.includes('ho so theo doi dao tao') || pTxt.includes('cong hoa xa hoi chu nghia')) break;
          continue;
        }
        if (cand.localName === 'tbl') {
          const candText = norm(getCellText(cand));
          if (candText.includes('ma nhan vien:') && candText.includes('ho va ten:')) break;
          nextTblIdx = scan;
          break;
        }
      }

      if (nextTblIdx >= 0) {
        const tRows = Array.from(children[nextTblIdx].childNodes).filter(n => n.nodeType === 1 && n.localName === 'tr');
        const headerCells = tRows.length
          ? Array.from(tRows[0].childNodes).filter(n => n.nodeType === 1 && n.localName === 'tc').map(tc => norm(getCellText(tc)))
          : [];
        const findCol = (preds, fallback) => {
          const i = headerCells.findIndex(h => preds.some(p => h.includes(p)));
          return i >= 0 ? i : fallback;
        };
        const isTrainingHdr = headerCells.some(h => h.includes('chuyen de') || h.includes('mon hoc') || h.includes('nam hoc') || h.includes('dao tao lai'));
        const sttCol = findCol(['stt', 'tt'], 0);
        const subCol = findCol(['chuyen de', 'mon hoc', 'noi dung', 'khoa hoc'], 1);
        const namCol = findCol(['nam hoc', 'nam cap', 'thoi gian'], 2);
        const dtCol = findCol(['dao tao lai', 'het han', 'gia han', 'hieu luc'], 3);
        const ccCol = findCol(['quyet dinh', 'can cu', 'ma khoa', 'chung chi', 'ghi chu'], 4);

        const parsedTrainings = [];
        for (let rIdx = isTrainingHdr ? 1 : 0; rIdx < tRows.length; rIdx++) {
          const cells = Array.from(tRows[rIdx].childNodes)
            .filter(n => n.nodeType === 1 && n.localName === 'tc')
            .map(tc => getCellText(tc).replace(/\s+/g, ' ').trim());
          if (cells.length >= 4) {
            const sttNum = Number((cells[sttCol] || '').replace(/\D/g, ''));
            const subName = cells[subCol] || '';
            if (subName && subName.length >= 3 && subName.length <= 90 && !/^(ghi chu|tong cong|tong so|chu ky|nguoi lap)/i.test(norm(subName)) && (sttNum >= 1 || isTrainingHdr)) {
              const catEntry = matchSubjectCatalogEntry(subName, sttNum);
              parsedTrainings.push({
                stt: catEntry.stt,
                chuyenDe: catEntry.name,
                namHoc: cells[namCol] || '',
                daoTaoLai: cleanDirtyDateStr(cells[dtCol] || ''),
                canCu: cells[ccCol] || ''
              });
            }
          }
        }
        if (parsedTrainings.length > 0) {
          rec.trainings = parsedTrainings;
          idx = nextTblIdx;
        }
      }
      allItems.push(rec);
      if (curDocSection) allLayers.add(curDocSection);
      cardCount++;
      continue;
    }

    // Mode 2: Bảng danh sách nhân sự Word chuẩn / tự do
    const { grid, tcRefs } = extractDocxTableGrid(node);
    const res = scanTabularRowsSmart(grid, { defaultSection: curDocSection, sourceFile: file.name });
    if (res.items.length) {
      for (const item of res.items) {
        if (!item.sectionSub && curDocSub) item.sectionSub = curDocSub;
        // Trích xuất ảnh thẻ nếu dòng trong bảng có đính kèm ảnh
        const rowTcs = tcRefs[item._avatarRowIdx] || [];
        for (const tc of rowTcs) {
          if (!tc) continue;
          const av = await extractCellAvatar(tc);
          if (av) { item.avatar = av; break; }
        }
      }
      if (res.title && !detectedTitle) detectedTitle = res.title;
      res.extraColNames.forEach(c => allExtraCols.add(c));
      res.detectedLayers.forEach(l => allLayers.add(l));
      allItems.push(...res.items);
      tableRosterCount += res.items.length;
    }
  }

  // Mode 3: Fallback nếu file Word không có bảng mà viết dạng danh sách đánh số (1. Họ tên - Chức vụ - SĐT)
  if (!allItems.length && looseParas.length) {
    for (const lp of looseParas) {
      const m = /^(\d{1,3})[.)\-\s]+([^\-–—,;:(]{4,60})(.*)$/.exec(lp.txt);
      if (!m) continue;
      const hoTen = m[2].trim();
      if (!/\p{L}/u.test(hoTen) || hoTen.split(/\s+/).length < 2 || isFooterOrNoiseRow(hoTen)) continue;
      const rest = m[3] || '';
      const sdtM = rest.match(/(0\d{9,10})/);
      const cccdM = rest.match(/\b(\d{12})\b/);
      const chucVu = rest.replace(/(0\d{9,10})|\b\d{12}\b/g, '').replace(/^[\s\-–—,;:()]+|[\s\-–—,;:()]+$/g, '').trim();
      allItems.push({
        stt: m[1],
        mnv: '',
        hoTen,
        chucVu,
        donVi: 'Đội CHKN',
        sectionGroup: lp.sec,
        sectionSub: lp.sub,
        toTruc: extractTeamLabel(lp.sec) || extractTeamLabel(lp.sub) || '',
        sdt: sdtM ? sdtM[1] : '',
        cccd: cccdM ? cccdM[1] : '',
        sourceFile: file.name
      });
      if (lp.sec) allLayers.add(lp.sec);
      paraCount++;
    }
  }

  const modes = [];
  if (cardCount) modes.push(`${cardCount} hồ sơ đào tạo có ảnh`);
  if (tableRosterCount) modes.push(`${tableRosterCount} nhân sự từ bảng Word`);
  if (paraCount) modes.push(`${paraCount} nhân sự từ danh sách văn bản`);

  return {
    items: allItems,
    title: detectedTitle,
    extraColNames: Array.from(allExtraCols),
    detectedLayers: Array.from(allLayers),
    detailNote: `Word .docx (${modes.join(', ') || 'không nhận diện được bảng nhân sự'})`,
    specialNangDinh: [],
    specialDaoTao: []
  };
}

function renderSmartImportReport(summary) {
  const box = document.getElementById('smartImportReport');
  if (!box) return;
  const layerHtml = summary.layers.length
    ? `<div class="layer-pills"><span class="small muted" style="align-self:center;font-weight:600">Phân tầng:</span>${summary.layers.map(([lbl, cnt]) =>
        `<button type="button" class="f-pill" data-layer="${esc(lbl)}" onclick="resetHrTrainFilter();document.getElementById('inpSearchHrTable').value=this.dataset.layer;renderMainTable();">${esc(lbl)} (${cnt})</button>`
      ).join('')}</div>`
    : '';
  const subjectHtml = (summary.subjectStats && summary.subjectStats.length && summary.totalTrainingCells > 0)
    ? `<div class="layer-pills"><span class="small muted" style="align-self:center;font-weight:600">🎓 Môn đã nhận diện (bấm để lọc):</span>${summary.subjectStats.map(s =>
        `<button type="button" class="f-pill" onclick="filterHrBySubject(${s.stt})" title="${esc(s.name)} — Đã học: ${s.trained}, Hết hạn: ${s.expired}, Chưa học: ${s.untrained}">${s.stt}. ${esc(s.short)}: <b>${s.trained}</b>/${s.required}${s.expired ? ` · 🔴${s.expired}` : ''}</button>`
      ).join('')}</div>`
    : '';
  const extraHtml = summary.extraCols.length
    ? `<div class="small muted"><b>Cột mở rộng tự động giữ nguyên (${summary.extraCols.length}):</b> ${summary.extraCols.map(c => `<code>${esc(c)}</code>`).join(' ')}</div>`
    : '';
  const trainHighlight = summary.totalTrainingCells > 0
    ? ` · 🎓 <b>${summary.trainedProfiles} hồ sơ có lịch sử đào tạo (${summary.totalTrainingCells} lượt môn)</b>${summary.avatarCount ? ` · 🖼️ <b>${summary.avatarCount} ảnh thẻ 3×4</b>` : ''}`
    : '';

  box.innerHTML = `
    <div class="row center between">
      <div>
        <b>✅ Quét &amp; phân tích thông minh hoàn tất:</b> ${esc(summary.sources.join(' + '))}
        — <b>${summary.totalParsed} lượt quét</b> (cập nhật <b>${summary.updated}</b>, thêm mới <b>${summary.added}</b>, tổng <b>${records.length} hồ sơ</b>)${trainHighlight}.
      </div>
      <div class="row center">
        <button type="button" class="btn sm teal" onclick="syncRecordsToScheduleStaff()">🔄 Đồng bộ ngay sang Lịch trực (Tab 1)</button>
        <button type="button" class="btn sm ghost" onclick="this.closest('#smartImportReport').classList.remove('show')">✕</button>
      </div>
    </div>
    ${layerHtml}
    ${subjectHtml}
    ${extraHtml}
  `;
  box.classList.add('show');
}

async function smartImportFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;

  try {
    const mapByMnv = new Map(records.map(r => [r.mnv, { ...r, extraFields: { ...(r.extraFields || {}) } }]));
    const mnvByNormName = new Map();
    for (const r of mapByMnv.values()) {
      if (r.hoTen) mnvByNormName.set(norm(r.hoTen), r.mnv);
    }

    let totalParsed = 0, added = 0, updated = 0, skippedOutside = 0;
    const rosterLocked = (typeof isRosterLocked === 'function' && isRosterLocked() && mapByMnv.size > 0);
    let totalTrainingCells = 0, trainedProfiles = 0, avatarCount = 0;
    let orderCounter = 0;
    const sources = [];
    const allExtraCols = new Set();
    let autoSeq = 1;
    const nextAutoMnv = () => {
      while (mapByMnv.has(`AUTO${String(autoSeq).padStart(3, '0')}`)) autoSeq++;
      return `AUTO${String(autoSeq++).padStart(3, '0')}`;
    };

    const initialRecordsCount = mapByMnv.size;
    for (const file of files) {
      const lower = file.name.toLowerCase();
      let res;
      if (lower.endsWith('.docx')) res = await parseSmartDocxFile(file);
      else if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) res = await parseSmartExcelFile(file);
      else throw new Error(`Định dạng "${file.name}" chưa hỗ trợ. Hãy chọn .xlsx, .xls, .csv hoặc .docx.`);

      const isFullRoster = initialRecordsCount === 0 || res.items.length >= initialRecordsCount;
      sources.push(res.detailNote);
      if (res.title) lastSheetTitle = res.title;
      res.extraColNames.forEach(c => allExtraCols.add(c));

      for (const raw of res.items) {
        totalParsed++;
        orderCounter++;
        const cleanM = extractCleanMnv(raw.mnv);
        const normN = norm(raw.hoTen);
        let keyMnv = (cleanM && mapByMnv.has(cleanM)) ? cleanM : '';
        if (!keyMnv && normN && mnvByNormName.has(normN)) keyMnv = mnvByNormName.get(normN);
        if (!keyMnv && cleanM) keyMnv = cleanM;
        if (rosterLocked && (!keyMnv || !mapByMnv.has(keyMnv))) {
          skippedOutside++;
          continue;
        }
        if (!keyMnv) keyMnv = nextAutoMnv();

        const isExisting = mapByMnv.has(keyMnv);
        const prev = isExisting ? mapByMnv.get(keyMnv) : { mnv: keyMnv };
        const merged = { ...prev, mnv: keyMnv, updatedAt: new Date().toISOString() };

        const fillFields = [
          'stt', 'hoTen', 'ngaySinh', 'noiO', 'queQuan', 'noiSinh',
          'chucVu', 'donVi', 'cccd', 'ngayCap', 'sdt', 'email',
          'trinhDoChuyenMon', 'giayPhepKTVHTB', 'ngoaiNguTinHoc', 'avatar',
          'sectionGroup', 'sectionSub', 'toTruc', 'sourceFile'
        ];
        for (const f of fillFields) {
          const val = String(raw[f] || '').trim();
          if (val) merged[f] = val;
        }
        if (!merged.stt) merged.stt = String(orderCounter);
        if (!isExisting || isFullRoster || merged.hierarchyOrder == null) {
          merged.hierarchyOrder = orderCounter;
        }
        merged.roleTier = classifyHrRoleTier(merged.chucVu, `${merged.sectionGroup || ''} ${merged.sectionSub || ''}`);
        merged.extraFields = { ...(prev.extraFields || {}), ...(raw.extraFields || {}) };

        // Hợp nhất danh sách môn đào tạo theo STT chuyên đề (không làm mất môn cũ khi nạp bổ sung)
        if (Array.isArray(raw.trainings) && raw.trainings.length) {
          const trMap = new Map((prev.trainings || []).map(t => [t.stt, { ...t }]));
          for (const t of raw.trainings) {
            const existingT = trMap.get(t.stt) || { stt: t.stt, chuyenDe: t.chuyenDe, namHoc: '', daoTaoLai: '', canCu: '' };
            trMap.set(t.stt, {
              stt: t.stt,
              chuyenDe: t.chuyenDe || existingT.chuyenDe,
              namHoc: t.namHoc || existingT.namHoc,
              daoTaoLai: t.daoTaoLai || existingT.daoTaoLai,
              canCu: t.canCu || existingT.canCu
            });
          }
          merged.trainings = Array.from(trMap.values()).sort((a, b) => a.stt - b.stt);
          trainedProfiles++;
          totalTrainingCells += raw.trainings.length;
        }
        if (raw.avatar) avatarCount++;

        mapByMnv.set(keyMnv, merged);
        if (merged.hoTen) mnvByNormName.set(norm(merged.hoTen), keyMnv);
        if (isExisting) updated++;
        else added++;
      }

      // Hợp nhất thêm các sheet đặc biệt nếu file Excel có sẵn NangDinh_KTVHTB / DaoTao_ChiTiet
      for (const er of res.specialNangDinh || []) {
        const m = extractCleanMnv(er.MNV);
        if (mapByMnv.has(m)) {
          const rec = mapByMnv.get(m);
          rec.noiSinh = er['Nơi sinh'] || rec.noiSinh || '';
          rec.trinhDoChuyenMon = er['Trình độ chuyên môn'] || rec.trinhDoChuyenMon || '';
          rec.giayPhepKTVHTB = er['Giấy phép KTVHTB'] || rec.giayPhepKTVHTB || '';
          rec.ngoaiNguTinHoc = er['Ngoại ngữ / Tin học'] || rec.ngoaiNguTinHoc || '';
        }
      }
      const specialTrainedSet = new Set();
      for (const tr of res.specialDaoTao || []) {
        const m = extractCleanMnv(tr.MNV);
        const sttMon = Number(tr.STT_Mon);
        const tenMon = String(tr['Chuyên đề / Môn học'] || '').trim();
        const catEntry = matchSubjectCatalogEntry(tenMon, sttMon);
        if (mapByMnv.has(m) && catEntry) {
          const rec = ensureRecordShape(mapByMnv.get(m));
          const idx = rec.trainings.findIndex(x => x.stt === catEntry.stt);
          if (idx >= 0) {
            const nextNam = String(tr['Năm học'] || '').trim();
            const nextDt = String(tr['Đào tạo lại'] || '').trim();
            const nextCc = String(tr['Số Quyết định & Mã khóa học'] || '').trim();
            if (nextNam) rec.trainings[idx].namHoc = nextNam;
            if (nextDt) rec.trainings[idx].daoTaoLai = nextDt;
            if (nextCc) rec.trainings[idx].canCu = nextCc;
            if (nextNam || nextDt || nextCc) {
              totalTrainingCells++;
              specialTrainedSet.add(m);
            }
          }
          mapByMnv.set(m, rec);
        }
      }
      trainedProfiles += specialTrainedSet.size;
    }

    if (!totalParsed) {
      return alert('Không tìm thấy dòng nhân sự hợp lệ nào trong file đã chọn. Hãy kiểm tra lại bảng dữ liệu (cần có ít nhất cột Họ và tên hoặc Mã nhân viên).');
    }

    hrViewMode = 'grouped';
    hrGroupBy = 'auto';
    hrCollapsedGroups.clear();
    const selG = document.getElementById('selHrGroupBy');
    if (selG) selG.value = 'auto';

    await saveAllToDB(Array.from(mapByMnv.values()));
    setHrTableView('grouped');

    // Thống kê các tầng đã tự phân loại & tỷ lệ học theo từng chuyên đề
    const layerCounts = new Map();
    records.forEach(r => {
      const g = resolveRecordGroup(r, 'auto');
      layerCounts.set(g, (layerCounts.get(g) || 0) + 1);
    });
    const subjectStats = subjectCatalog.map(s => {
      let trained = 0, expired = 0, untrained = 0, required = 0;
      records.forEach(r => {
        const t = (r.trainings || []).find(x => x.stt === s.stt);
        const ev = evaluateTrainingItem(t);
        if (ev.status !== 'na') required++;
        if (ev.trained) trained++;
        if (ev.status === 'expired') expired++;
        if (ev.status === 'untrained') untrained++;
      });
      return { stt: s.stt, name: s.name, short: shortSubjectLabel(s.name, s.stt), trained, expired, untrained, required };
    });

    renderSmartImportReport({
      sources,
      totalParsed,
      added,
      updated,
      trainedProfiles,
      totalTrainingCells,
      avatarCount,
      subjectStats,
      layers: Array.from(layerCounts.entries()),
      extraCols: Array.from(allExtraCols)
    });

    markSynced(`Đã quét ${records.length} hồ sơ · ${totalTrainingCells} lượt môn đào tạo`);
    if (typeof syncRosterLockButtonUi === 'function') syncRosterLockButtonUi();
    if (typeof showToast === 'function') {
      const trToast = totalTrainingCells ? ` & đọc ${totalTrainingCells} lượt môn đào tạo` : '';
      if (skippedOutside > 0) {
        showToast(`🔒 Đã khóa DS Đội CHKN: Cập nhật ${updated} nhân sự Đội${trToast} · Tự động bỏ qua ${skippedOutside} người ngoài Đội!`);
      } else {
        showToast(`Đã nạp ${totalParsed} nhân sự${trToast} (${layerCounts.size} tầng)!`);
      }
    }
  } catch (err) {
    alert('Lỗi khi quét file nạp danh sách: ' + (err.message || err));
  }
}

['smartRosterInput', 'docxInput', 'xlsxInput'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('change', async function(e) {
      if (e.target.files && e.target.files.length) {
        await smartImportFiles(e.target.files);
      }
      e.target.value = '';
    });
  }
});

