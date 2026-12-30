'use strict';
/* ==========================================================================
   7. BỘ XUẤT EXCEL KÉP:
      (A) TỰ DỰNG FILE .XLSX ĐỘC LẬP CÓ KẺ KHUNG + MÀU SẮC + CÔNG THỨC ĐỦ MẪU 1·2·3
      (B) ĐIỀN TRỰC TIẾP VÀO FILE EXCEL MẪU GỐC CỦA ĐƠN VỊ
   ========================================================================== */
const xmlEsc = s => String(s ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

/* Style Index cho Workbook độc lập (100% font Times New Roman):
   0: Mặc định (10pt)
   1: Tiêu đề lớn (13pt Bold Teal #0F4C5C, căn giữa)
   2: Tiêu đề phụ / Đơn vị (11pt Bold, căn giữa)
   3: Header bảng nền sáng (10pt Bold, nền #D9E2EC, viền mảnh, căn giữa, wrapText)
   4: Header ngày Lễ/CN (10pt Bold, nền #FCE8E6, chữ #B3261E, viền mảnh, căn giữa)
   5: Ô dữ liệu căn giữa có viền (10pt)
   6: Ô dữ liệu căn trái có viền - Họ tên / Chức danh (10pt)
   7: Ô tổng cộng in đậm căn giữa có viền (10pt Bold, nền #F1F5F9)
   8: Ô số thập phân 0.0# in đậm căn giữa có viền (Quy đổi công)
   9: Ô Ghi chú nhiều dòng (9.5pt Italic, căn trái, wrapText)
   10: Ô nhiều dòng có viền căn trên-trái (10pt)
   11: Header chuẩn chuyên nghiệp (10pt Bold trắng, nền #0F4C5C, viền mảnh, căn giữa, wrapText)
   12: Trạng thái Đạt / Còn hạn (10pt Bold #137333, nền #E6F4EA)
   13: Trạng thái Sắp hết hạn (10pt Bold #B06000, nền #FEF7E0)
   14: Trạng thái Quá hạn (10pt Bold #B3261E, nền #FCE8E6)
   15: Dòng xen kẽ (Zebra) căn trái có viền (nền #F8FAFC)
   16: Dòng xen kẽ (Zebra) căn giữa có viền (nền #F8FAFC)
   17: Họ tên in đậm căn trái có viền (nền trắng)
   18: Họ tên in đậm căn trái có viền (dòng xen kẽ #F8FAFC)
   19: Ô dữ liệu mờ căn giữa (Chưa ĐT / Miễn)
*/
const STANDALONE_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="0.0#"/>
  </numFmts>
  <fonts count="10">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Times New Roman"/></font>
    <font><b/><sz val="13"/><color rgb="FF0F4C5C"/><name val="Times New Roman"/></font>
    <font><b/><sz val="11"/><color rgb="FF1E293B"/><name val="Times New Roman"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Times New Roman"/></font>
    <font><b/><sz val="10"/><color rgb="FFB3261E"/><name val="Times New Roman"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Times New Roman"/></font>
    <font><b/><sz val="10"/><color rgb="FF137333"/><name val="Times New Roman"/></font>
    <font><b/><sz val="10"/><color rgb="FFB06000"/><name val="Times New Roman"/></font>
    <font><i/><sz val="9.5"/><color rgb="FF475569"/><name val="Times New Roman"/></font>
    <font><sz val="9.5"/><color rgb="FF64748B"/><name val="Times New Roman"/></font>
  </fonts>
  <fills count="15">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFD9E2EC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFCE8E6"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F4C5C"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE6F4EA"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF7E0"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE0F2FE"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFEDD5"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDBEAFE"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFD1FAE5"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF3E8FF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF94A3B8"/></left>
      <right style="thin"><color rgb="FF94A3B8"/></right>
      <top style="thin"><color rgb="FF94A3B8"/></top>
      <bottom style="thin"><color rgb="FF94A3B8"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="45">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="3" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="8" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="6" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="7" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="9" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="10" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="10" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="10" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="10" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="3" fillId="10" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="11" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="11" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="11" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="11" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="3" fillId="11" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="12" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="12" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="12" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="12" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="3" fillId="12" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="13" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="13" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="13" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="13" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="3" fillId="13" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="14" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="14" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="14" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="14" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="3" fillId="14" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

/* Bảng màu đại diện từng Tổ khi xuất Excel (Tổ 1 Cam · Tổ 2 Xanh dương · Tổ 3 Xanh lá · Tổ 4 Tím · HC Xám) */
const EXCEL_TEAM_FILL_RGB = {
  1: 'FFFFEDD5',
  2: 'FFDBEAFE',
  3: 'FFD1FAE5',
  4: 'FFF3E8FF',
  5: 'FFF1F5F9'
};

function getStandaloneTeamRowStyles(teamNum, idx, useColor){
  const t = Number(teamNum);
  if (useColor && t >= 1 && t <= 5){
    const base = 20 + (t - 1) * 5;
    return { zC: base, zL: base + 1, zB: base + 2, zTot: base + 3, zDec: base + 4 };
  }
  return {
    zC: idx % 2 === 1 ? 16 : 5,
    zL: idx % 2 === 1 ? 15 : 6,
    zB: idx % 2 === 1 ? 18 : 17,
    zTot: 7,
    zDec: 8
  };
}

function buildWorksheetXml({ cols, rows, merges, landscape = true, freezeRow = 0, freezeCol = 0, fitToHeight = 0 }){
  const normCols = Array.isArray(cols) && cols.length
    ? cols.map((c, idx) => (typeof c === 'number' ? { min: idx + 1, max: idx + 1, w: c } : c))
    : [];
  const colsXml = normCols.length
    ? `<cols>${normCols.map(c => `<col min="${c.min}" max="${c.max}" width="${c.w}" customWidth="1"/>`).join('')}</cols>`
    : '';
  const rowsXml = rows.map(r => {
    const htAttr = r.ht ? ` ht="${r.ht}" customHeight="1"` : '';
    const cellsXml = r.cells.map(c => {
      if (!c) return '';
      const ref = colName(c.c) + r.r;
      const st = c.s != null ? ` s="${c.s}"` : '';
      if (c.f != null){
        const cached = typeof c.v === 'number' && Number.isFinite(c.v) ? `<v>${c.v}</v>` : '';
        return `<c r="${ref}"${st}><f>${xmlEsc(c.f)}</f>${cached}</c>`;
      }
      if (c.v === null || c.v === undefined || c.v === ''){
        return st ? `<c r="${ref}"${st}/>` : '';
      }
      if (typeof c.v === 'number' && Number.isFinite(c.v)){
        return `<c r="${ref}"${st}><v>${c.v}</v></c>`;
      }
      if (Array.isArray(c.rich) && c.rich.length){
        const runs = c.rich.map(run => {
          const boldXml = (run.red || run.bold) ? '<b/>' : '';
          const colorHex = run.red ? 'FFC00000' : (run.color || '');
          const colorXml = colorHex ? `<color rgb="${colorHex}"/>` : '';
          const rPr = `<rPr><rFont val="Times New Roman"/>${boldXml}${colorXml}<sz val="10"/></rPr>`;
          return `<r>${rPr}<t xml:space="preserve">${xmlEsc(run.t)}</t></r>`;
        }).join('');
        return `<c r="${ref}"${st} t="inlineStr"><is>${runs}</is></c>`;
      }
      return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(c.v)}</t></is></c>`;
    }).join('');
    return `<row r="${r.r}"${htAttr}>${cellsXml}</row>`;
  }).join('');
  const mergeXml = merges && merges.length
    ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
    : '';
  let sheetViewXml = '<sheetView workbookViewId="0"/>';
  if (freezeRow > 0 || freezeCol > 0) {
    const xAttr = freezeCol > 0 ? ` xSplit="${freezeCol}"` : '';
    const yAttr = freezeRow > 0 ? ` ySplit="${freezeRow}"` : '';
    const topLeft = `${colName(freezeCol + 1)}${freezeRow + 1}`;
    const activePane = (freezeRow > 0 && freezeCol > 0) ? 'bottomRight' : (freezeRow > 0 ? 'bottomLeft' : 'topRight');
    sheetViewXml = `<sheetView workbookViewId="0"><pane${xAttr}${yAttr} topLeftCell="${topLeft}" activePane="${activePane}" state="frozen"/></sheetView>`;
  }
  const orient = landscape ? 'landscape' : 'portrait';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <sheetViews>${sheetViewXml}</sheetViews>
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
  ${mergeXml}
  <printOptions horizontalCentered="1"/>
  <pageMargins left="0.35" right="0.35" top="0.45" bottom="0.45" header="0.2" footer="0.2"/>
  <pageSetup paperSize="9" orientation="${orient}" fitToWidth="1" fitToHeight="${fitToHeight}"/>
</worksheet>`;
}

async function createMultiSheetWorkbookBlob(sheetDefs){
  const entries = new Map();
  const contentTypes = [
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`,
    `<Default Extension="xml" ContentType="application/xml"/>`,
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`,
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
  ];
  const wbSheets = [], wbRels = [`<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`];
  const definedNames = [];

  for (let i = 0; i < sheetDefs.length; i++){
    const idx = i + 1, sd = sheetDefs[i];
    const safeName = String(sd.name || `Sheet${idx}`).replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || `Sheet${idx}`;
    contentTypes.push(`<Override PartName="/xl/worksheets/sheet${idx}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
    wbSheets.push(`<sheet name="${xmlEsc(safeName)}" sheetId="${idx}" r:id="rId${idx}"/>`);
    wbRels.push(`<Relationship Id="rId${idx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx}.xml"/>`);
    if (sd.repeatRows && sd.repeatRows > 0) {
      const escapedSheet = safeName.replace(/'/g, "''");
      definedNames.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${xmlEsc(escapedSheet)}'!$1:$${sd.repeatRows}</definedName>`);
    }
    await putZipXml(entries, `xl/worksheets/sheet${idx}.xml`, buildWorksheetXml(sd));
  }

  const definedNamesXml = definedNames.length ? `<definedNames>${definedNames.join('')}</definedNames>` : '';
  await putZipXml(entries, '[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${contentTypes.join('')}</Types>`);
  await putZipXml(entries, '_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  await putZipXml(entries, 'xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels.join('')}</Relationships>`);
  await putZipXml(entries, 'xl/styles.xml', STANDALONE_STYLES_XML);
  await putZipXml(entries, 'xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheets.join('')}</sheets>${definedNamesXml}<calcPr fullCalcOnLoad="1"/></workbook>`);
  return writeZip(entries);
}
const buildStandaloneXlsx = createMultiSheetWorkbookBlob;

function buildScheduleSheetsForExport(){
  const { daysList, evByPid } = collectScheduleStatsAndWarnings();
  const staffMap = new Map(state.staff.map(p => [p.id, p]));
  const showSt = state.config.showStation;

  const groupByStationLines = (items, getSt, toLine) => {
    if (!showSt) return items.map(toLine);
    const buckets = [
      { label: '▸ TRẠM 1', color: 'FF0F766E', list: items.filter(it => getSt(it) === 'Trạm 1') },
      { label: '▸ TRẠM 2', color: 'FFB45309', list: items.filter(it => getSt(it) === 'Trạm 2') },
      { label: '▸ CHUNG', color: 'FF475569', list: items.filter(it => getSt(it) !== 'Trạm 1' && getSt(it) !== 'Trạm 2') }
    ].filter(b => b.list.length > 0);
    const out = [];
    buckets.forEach(b => {
      out.push({ t: b.label, bold: true, color: b.color });
      b.list.forEach(it => out.push(toLine(it)));
    });
    return out;
  };

  const roleLbl = p => (typeof formatStaffRoleBadge === 'function' ? formatStaffRoleBadge(p) : (GROUP_SHORT[p.group] || p.group || 'NV'));

  const fmtShiftLines = (d, sIdx) => {
    const eff = getEffectiveShiftRoster(d, sIdx);
    const mainIds = new Set(eff.mainMembers.map(p => p.id));
    const merged = sortStaffByRank([...eff.mainMembers, ...eff.subPersons.filter(p => !mainIds.has(p.id))]);
    const getSt = p => (!mainIds.has(p.id) && eff.subStationMap && eff.subStationMap.has(p.id))
      ? eff.subStationMap.get(p.id)
      : (p.station || '');
    return groupByStationLines(merged, getSt, p => {
      if (!mainIds.has(p.id)){
        return { t: `+ ${staffDisplayName(p)} (${roleLbl(p)}${p.atv ? '·ATV' : ''}, TC)`, red: true };
      }
      const absCode = eff.absentMap.get(p.id);
      return { t: `- ${staffDisplayName(p)} (${roleLbl(p)}${p.atv ? '·ATV' : ''})${absCode ? ` [Vắng: ${absCode}]` : ''}` };
    });
  };

  const fmtRestLines = (d, teamIdx) => {
    const info = getRestTeamRoster(d, (d.teams?.[teamIdx] ?? teamIdx) + 1);
    return groupByStationLines(info.items, it => it.person.station || '', ({ person: p, leaveCode, tcShifts }) => {
      const status = tcShifts.length ? ` [→ TC Ca ${tcShifts.join('+')}]` : (leaveCode ? ` [${leaveCode}]` : '');
      return { t: `- ${staffDisplayName(p)} (${roleLbl(p)}${p.atv ? '·ATV' : ''})${status}` };
    });
  };
  const toRich = lines => lines.map((ln, i) => ({
    t: ln.t + (i < lines.length - 1 ? '\n' : ''),
    red: !!ln.red,
    bold: !!ln.bold,
    color: ln.color || ''
  }));
  const toText = lines => lines.map(ln => ln.t).join('\n');
  const richCell = (c, s, lines) => lines.some(ln => ln.red || ln.bold || ln.color) ? { c, s, v: toText(lines), rich: toRich(lines) } : { c, s, v: toText(lines) };
  const unitTitle = (state.config.unitName || 'ĐỘI CỨU HỎA KHẨN NGUY').toUpperCase();
  const teamShortText = t => (t === 5 ? 'HC' : (t >= 1 && t <= 4 ? `Tổ ${t}` : 'Chưa xếp'));
  const dupGroups = typeof getDuplicateNameGroups === 'function' ? getDuplicateNameGroups() : [];
  const dupSet = new Set(dupGroups.map(g => normVN(g[0].name)));
  const fmtFromName = rawName => {
    if (!rawName) return '';
    const matches = state.staff.filter(x => normVN(x.name) === normVN(rawName));
    if (matches.length === 1) return staffDisplayName(matches[0], dupSet);
    return typeof formatTitleCaseName === 'function' ? formatTitleCaseName(rawName) : rawName;
  };

  // Sheet 1: Lịch trực chi tiết đầy đủ nhân sự 4 cột (Ca Ngày, Ca Đêm, Ra ca, Ngày nghỉ) + Ghi chú
  const detailRows = [
    { r: 1, ht: 26, cells: [{ c: 1, s: 1, v: `LỊCH TRỰC CHI TIẾT ${unitTitle}` }] },
    { r: 3, ht: 28, cells: ['Ngày', 'Thứ', 'Ca Ngày (06h–18h)', 'Ca Đêm (18h–06h)', 'Ra ca', 'Ngày nghỉ', 'Ghi chú (Nghỉ phép · Tăng cường)'].map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];

  // Sheet 2: Tổng hợp lịch trực gọn theo ngày
  const s1Rows = [
    { r: 1, ht: 26, cells: [{ c: 1, s: 1, v: `TỔNG HỢP LỊCH TRỰC ${unitTitle}` }] },
    { r: 3, ht: 28, cells: [
      'Ngày', 'Thứ', 'Ca Ngày (06h–18h)', 'Quân số Ngày', 'Vắng Ca Ngày', 'Tăng cường Ca Ngày',
      'Ca Đêm (18h–06h)', 'Quân số Đêm', 'Vắng Ca Đêm', 'Tăng cường Ca Đêm', 'Tổ Ra ca', 'Tổ Ngày nghỉ'
    ].map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];

  const teamShortLbl = tNum => (typeof teamLabelText === 'function' ? teamLabelText(tNum, true) : teamShortText(tNum));

  daysList.forEach((d, idx) => {
    const o = fromDayNum(toDayNum(d.iso));
    const e0 = getEffectiveShiftRoster(d, 0), e1 = getEffectiveShiftRoster(d, 1);
    const absTxt = eff => Array.from(eff.absentMap.entries()).map(([pid, cd]) => {
      const p = staffMap.get(pid);
      return `${p ? staffDisplayName(p, dupSet) : ''} (${cd})`;
    }).join(', ');
    const subTxt = eff => eff.activeSubs.map(s => {
      const p = staffMap.get(s.rPid);
      return p ? staffDisplayName(p, dupSet) : '';
    }).filter(Boolean).join(', ');
    const zC = idx % 2 === 1 ? 16 : 5;
    const zL = idx % 2 === 1 ? 15 : 6;

    const dayLines = fmtShiftLines(d, 0);
    const nightLines = fmtShiftLines(d, 1);
    const racaLines = fmtRestLines(d, 2);
    const offLines = fmtRestLines(d, 3);
    const combinedNotes = typeof getDayScheduleCombinedNotes === 'function'
      ? getDayScheduleCombinedNotes(d)
      : { leaves: getDayLeaveNotes(d.iso), subs: [] };
    const noteLines = [
      ...combinedNotes.leaves.map(formatLeaveNoteText),
      ...combinedNotes.subs.map(formatSubNoteText).filter(Boolean)
    ];
    const maxLines = Math.max(dayLines.length, nightLines.length, racaLines.length, offLines.length, noteLines.length, 2);
    detailRows.push({
      r: 4 + idx, ht: Math.max(24, maxLines * 14 + 6),
      cells: [
        { c: 1, s: zC, v: fmtDMY(d.iso) },
        { c: 2, s: zC, v: WD_SHORT[o.wd] },
        richCell(3, 10, dayLines),
        richCell(4, 10, nightLines),
        richCell(5, 10, racaLines),
        richCell(6, 10, offLines),
        { c: 7, s: 10, v: noteLines.join('\n') }
      ]
    });

    s1Rows.push({
      r: 4 + idx, ht: 21,
      cells: [
        { c: 1, s: zC, v: fmtDMY(d.iso) },
        { c: 2, s: zC, v: WD_SHORT[o.wd] },
        { c: 3, s: zC, v: teamShortLbl(d.shifts[0].team + 1) },
        { c: 4, s: zC, v: e0.presentCount },
        { c: 5, s: zL, v: absTxt(e0) },
        { c: 6, s: zL, v: subTxt(e0) },
        { c: 7, s: zC, v: teamShortLbl(d.shifts[1].team + 1) },
        { c: 8, s: zC, v: e1.presentCount },
        { c: 9, s: zL, v: absTxt(e1) },
        { c: 10, s: zL, v: subTxt(e1) },
        { c: 11, s: zC, v: teamShortLbl(d.teams[2] + 1) },
        { c: 12, s: zC, v: teamShortLbl(d.teams[3] + 1) }
      ]
    });
  });

  const s2Rows = [
    { r: 1, ht: 26, cells: [{ c: 1, s: 1, v: 'THỐNG KÊ TỔNG HỢP LƯỢT TĂNG CƯỜNG' }] },
    { r: 3, ht: 26, cells: ['STT', 'Mã NV', 'Họ và tên', 'Tổ', 'Nhóm', 'ATVSV', 'Tổng số ca TC', 'Chi tiết các ngày tăng cường'].map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];
  const subStaff = state.staff.filter(p => p.active && (evByPid.get(p.id)?.length || 0) > 0)
    .sort((a, b) => (evByPid.get(b.id).length - evByPid.get(a.id).length) || a.team - b.team);
  subStaff.forEach((p, idx) => {
    const evs = (evByPid.get(p.id) || []).slice().sort((a, b) => a.d.localeCompare(b.d));
    const zC = idx % 2 === 1 ? 16 : 5;
    const zL = idx % 2 === 1 ? 15 : 6;
    const zB = idx % 2 === 1 ? 18 : 17;
    s2Rows.push({
      r: 4 + idx, ht: 21,
      cells: [
        { c: 1, s: zC, v: idx + 1 },
        { c: 2, s: zC, v: p.code || '' },
        { c: 3, s: zB, v: staffDisplayName(p, dupSet) },
        { c: 4, s: zC, v: teamShortText(Number(p.team) || 0) },
        { c: 5, s: zC, v: GROUP_SHORT[p.group] },
        { c: 6, s: zC, v: p.atv ? 'x' : '' },
        { c: 7, s: 7, v: evs.length },
        { c: 8, s: zL, v: evs.map(e => `${fmtDM(e.d)} Ca ${e.ca}${e.src === 'hist' ? ' (đầu kỳ)' : ''}${e.from ? ' (thay ' + fmtFromName(e.from) + ')' : ''}`).join('; ') }
      ]
    });
  });

  return [
    {
      name: 'Lich truc',
      cols: [{ min: 1, max: 1, w: 11 }, { min: 2, max: 2, w: 5 }, { min: 3, max: 6, w: 34 }, { min: 7, max: 7, w: 36 }],
      rows: detailRows,
      merges: ['A1:G1'],
      freezeRow: 3,
      repeatRows: 3
    },
    {
      name: 'Tong hop lich',
      cols: [{ min: 1, max: 1, w: 12 }, { min: 2, max: 2, w: 7 }, { min: 3, max: 4, w: 12 }, { min: 5, max: 6, w: 26 }, { min: 7, max: 8, w: 12 }, { min: 9, max: 10, w: 26 }, { min: 11, max: 12, w: 12 }],
      rows: s1Rows,
      merges: ['A1:L1'],
      freezeRow: 3,
      repeatRows: 3
    },
    {
      name: 'Thong ke TC',
      cols: [{ min: 1, max: 1, w: 6 }, { min: 2, max: 2, w: 11 }, { min: 3, max: 3, w: 24 }, { min: 4, max: 6, w: 10 }, { min: 7, max: 7, w: 14 }, { min: 8, max: 8, w: 55 }],
      rows: s2Rows,
      merges: ['A1:H1'],
      freezeRow: 3,
      repeatRows: 3
    }
  ];
}

async function exportStandaloneAttendanceXlsx(){
  const att = computeMonthAttendance();
  if (!att.rows.length) return alert('Chưa có nhân sự nào để xuất bảng chấm công.');
  const { y, m, dim, holSet, rows } = att;
  const unit = (state.config.unitName || 'ĐỘI CỨU HỎA KHẨN NGUY').toUpperCase();
  const monthStartDn = Date.UTC(y, m - 1, 1) / DAY_MS;

  // ---- SHEET 1: MAU 1 (BẢNG CHẤM CÔNG) ----
  // Cột: A=STT(1), B=Mã NV(2), C=Họ và tên(3), D=Chức danh(4), E..=Ngày 1..dim (cột 5 .. 4+dim)
  // Sau cột ngày: Tổng giờ (+1), Quy công (+2), Phép F (+3), Công tác CT (+4), Ốm/TS (+5), Nghỉ bù NB (+6)
  const d1Col = 5, dEndCol = 4 + dim;
  const colTotH = dEndCol + 1, colWorkD = dEndCol + 2, colF = dEndCol + 3, colCT = dEndCol + 4, colOM = dEndCol + 5, colNB = dEndCol + 6;
  const m1Header1 = [
    { c: 1, s: 11, v: 'STT' }, { c: 2, s: 11, v: 'Mã NV' }, { c: 3, s: 11, v: 'Họ và tên' }, { c: 4, s: 11, v: 'Chức danh' }
  ];
  const m1Header2 = [
    { c: 1, s: 11, v: '' }, { c: 2, s: 11, v: '' }, { c: 3, s: 11, v: '' }, { c: 4, s: 11, v: '' }
  ];
  for (let d = 1; d <= dim; d++){
    const wd = fromDayNum(monthStartDn + d - 1).wd;
    const isSpecial = holSet.has(d) || wd === 0 || wd === 6;
    m1Header1.push({ c: d1Col + d - 1, s: isSpecial ? 4 : 11, v: d });
    m1Header2.push({ c: d1Col + d - 1, s: isSpecial ? 4 : 11, v: WD_SHORT[wd] });
  }
  const sumTitles = ['Tổng giờ', 'Quy công', 'Phép (F)', 'Công tác (CT)', 'Ốm/TS', 'Nghỉ bù (NB)'];
  sumTitles.forEach((t, idx) => {
    m1Header1.push({ c: colTotH + idx, s: 11, v: t });
    m1Header2.push({ c: colTotH + idx, s: 11, v: '' });
  });

  const m1Rows = [
    { r: 1, ht: 20, cells: [{ c: 1, s: 2, v: unit }] },
    { r: 2, ht: 26, cells: [{ c: 1, s: 1, v: `BẢNG CHẤM CÔNG THÁNG ${m} NĂM ${y} (MẪU 1)` }] },
    { r: 4, ht: 22, cells: m1Header1 },
    { r: 5, ht: 18, cells: m1Header2 }
  ];
  const m1Merges = [
    `A1:D1`, `A2:${colName(colNB)}2`,
    'A4:A5', 'B4:B5', 'C4:C5', 'D4:D5',
    ...sumTitles.map((_, idx) => `${colName(colTotH + idx)}4:${colName(colTotH + idx)}5`)
  ];

  const useTeamColor = uiState.attTeamColor !== false;
  const firstDataRow = 6;
  rows.forEach((rObj, idx) => {
    const rn = firstDataRow + idx;
    const rng = `${colName(d1Col)}${rn}:${colName(dEndCol)}${rn}`;
    const { zC, zL, zB, zTot, zDec } = getStandaloneTeamRowStyles(rObj.person.team, idx, useTeamColor);
    const cells = [
      { c: 1, s: zC, v: idx + 1 },
      { c: 2, s: zC, v: rObj.person.code || '' },
      { c: 3, s: zB, v: rObj.person.name },
      { c: 4, s: zL, v: rObj.person.title || '' }
    ];
    for (let d = 1; d <= dim; d++){
      const v = rObj.m1[d];
      cells.push({ c: d1Col + d - 1, s: zC, v: v == null ? '' : v });
    }
    cells.push(
      { c: colTotH, s: zTot, f: `SUM(${rng})`, v: rObj.stats.totalHours },
      { c: colWorkD, s: zDec, f: `${colName(colTotH)}${rn}/8`, v: rObj.stats.workDaysEq },
      { c: colF, s: zTot, f: `COUNTIF(${rng},"F")`, v: rObj.stats.cntF },
      { c: colCT, s: zTot, f: `COUNTIF(${rng},"CT")`, v: rObj.stats.cntCT },
      { c: colOM, s: zTot, f: `COUNTIF(${rng},"OM")+COUNTIF(${rng},"TS")+COUNTIF(${rng},"DS")`, v: rObj.stats.cntOM },
      { c: colNB, s: zTot, f: `COUNTIF(${rng},"NB")`, v: rObj.stats.cntNB }
    );
    m1Rows.push({ r: rn, ht: 20, cells });
  });

  const lastDataRow = firstDataRow + rows.length - 1;
  const noteRowNum = lastDataRow + 2;
  const noteTxt = ($('#txtAttNote').value || buildAttendanceNote(att)).trim();
  const noteLines = noteTxt.split('\n').length;
  m1Rows.push({
    r: noteRowNum,
    ht: Math.max(36, noteLines * 15.5 + 8),
    cells: [{ c: 2, s: 9, v: noteTxt }]
  });
  m1Merges.push(`B${noteRowNum}:${colName(dEndCol)}${noteRowNum}`);

  // ---- SHEET 2: MAU 3 (BẢNG CHẤM CÔNG GIỜ LÀM ĐÊM 22H–06H) ----
  const colM3Tot = dEndCol + 1;
  const m3Header1 = [
    { c: 1, s: 11, v: 'STT' }, { c: 2, s: 11, v: 'Mã NV' }, { c: 3, s: 11, v: 'Họ và tên' }, { c: 4, s: 11, v: 'Chức danh' }
  ];
  const m3Header2 = [
    { c: 1, s: 11, v: '' }, { c: 2, s: 11, v: '' }, { c: 3, s: 11, v: '' }, { c: 4, s: 11, v: '' }
  ];
  for (let d = 1; d <= dim; d++){
    const wd = fromDayNum(monthStartDn + d - 1).wd;
    const isSpecial = holSet.has(d) || wd === 0 || wd === 6;
    m3Header1.push({ c: d1Col + d - 1, s: isSpecial ? 4 : 11, v: d });
    m3Header2.push({ c: d1Col + d - 1, s: isSpecial ? 4 : 11, v: WD_SHORT[wd] });
  }
  m3Header1.push({ c: colM3Tot, s: 11, v: 'Tổng giờ đêm' });
  m3Header2.push({ c: colM3Tot, s: 11, v: '' });

  const m3Rows = [
    { r: 1, ht: 20, cells: [{ c: 1, s: 2, v: unit }] },
    { r: 2, ht: 26, cells: [{ c: 1, s: 1, v: `BẢNG CHẤM CÔNG GIỜ LÀM ĐÊM THÁNG ${m} NĂM ${y} (MẪU 3)` }] },
    { r: 4, ht: 22, cells: m3Header1 },
    { r: 5, ht: 18, cells: m3Header2 }
  ];
  rows.forEach((rObj, idx) => {
    const rn = firstDataRow + idx;
    const rng = `${colName(d1Col)}${rn}:${colName(dEndCol)}${rn}`;
    const { zC, zL, zB, zTot } = getStandaloneTeamRowStyles(rObj.person.team, idx, useTeamColor);
    const cells = [
      { c: 1, s: zC, v: idx + 1 },
      { c: 2, s: zC, v: rObj.person.code || '' },
      { c: 3, s: zB, v: rObj.person.name },
      { c: 4, s: zL, v: rObj.person.title || '' }
    ];
    for (let d = 1; d <= dim; d++){
      const v = rObj.m3[d];
      cells.push({ c: d1Col + d - 1, s: zC, v: v == null ? '' : v });
    }
    cells.push({ c: colM3Tot, s: zTot, f: `SUM(${rng})`, v: rObj.stats.nightHours });
    m3Rows.push({ r: rn, ht: 20, cells });
  });

  // ---- SHEET 3: MAU 2 (BẢNG TỔNG HỢP CÔNG, LÀM THÊM GIỜ, TĂNG CƯỜNG & LỄ TẾT) ----
  // Liên kết trực tiếp bằng công thức Excel sang 'Mau 1' và 'Mau 3'!
  const stdHours = +state.config.normHours || calcStandardMonthHours(y, m);
  const m2Headers = [
    'STT', 'Mã NV', 'Họ và tên', 'Chức danh', 'Tổ',
    'Tổng giờ thực tế', 'Quy đổi ngày công', 'Định mức giờ cá nhân',
    'Giờ vượt định mức', 'Số ca Tăng cường', 'Giờ trực Lễ/Tết',
    'Tổng giờ đêm (Mẫu 3)', 'Nghỉ phép (F)', 'Công tác (CT)', 'Ốm/Chế độ'
  ];
  const m2Rows = [
    { r: 1, ht: 20, cells: [{ c: 1, s: 2, v: unit }] },
    { r: 2, ht: 26, cells: [{ c: 1, s: 1, v: `BẢNG TỔNG HỢP CÔNG & LÀM THÊM GIỜ THÁNG ${m} NĂM ${y} (MẪU 2)` }] },
    { r: 3, ht: 18, cells: [{ c: 1, s: 9, v: `Định mức chuẩn tháng: ${stdHours} giờ (${stdHours / 8} ngày công hành chính)` }] },
    { r: 5, ht: 28, cells: m2Headers.map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];
  rows.forEach((rObj, idx) => {
    const m1Rn = firstDataRow + idx;
    const rn = 6 + idx;
    const m1Rng = `${colName(d1Col)}${m1Rn}:${colName(dEndCol)}${m1Rn}`;
    const m1TotRef = `'Mau 1'!${colName(colTotH)}${m1Rn}`;
    const m1FRef = `'Mau 1'!${colName(colF)}${m1Rn}`;
    const m1CTRef = `'Mau 1'!${colName(colCT)}${m1Rn}`;
    const m1OMRef = `'Mau 1'!${colName(colOM)}${m1Rn}`;
    const m3TotRef = `'Mau 3'!${colName(colM3Tot)}${m1Rn}`;
    const { zC, zL, zB, zTot, zDec } = getStandaloneTeamRowStyles(rObj.person.team, idx, useTeamColor);
    m2Rows.push({
      r: rn, ht: 20,
      cells: [
        { c: 1, s: zC, v: idx + 1 },
        { c: 2, s: zC, v: rObj.person.code || '' },
        { c: 3, s: zB, v: rObj.person.name },
        { c: 4, s: zL, v: rObj.person.title || '' },
        { c: 5, s: zC, v: rObj.person.team === 5 ? 'HC' : (rObj.person.team >= 1 && rObj.person.team <= 4 ? `Tổ ${rObj.person.team}` : 'Chưa xếp') },
        { c: 6, s: zTot, f: m1TotRef, v: rObj.stats.totalHours },
        { c: 7, s: zDec, f: `F${rn}/8`, v: rObj.stats.workDaysEq },
        { c: 8, s: zC, f: `MAX(0,${stdHours}-(M${rn}+N${rn}+COUNTIF('Mau 1'!${m1Rng},"LE"))*8)`, v: rObj.stats.personalNormHours },
        { c: 9, s: zTot, f: `MAX(0,F${rn}-H${rn})`, v: rObj.stats.overtimeHours },
        { c: 10, s: zC, v: rObj.stats.subTotal },
        { c: 11, s: zC, v: rObj.stats.holidayHours },
        { c: 12, s: zTot, f: m3TotRef, v: rObj.stats.nightHours },
        { c: 13, s: zC, f: m1FRef, v: rObj.stats.cntF },
        { c: 14, s: zC, f: m1CTRef, v: rObj.stats.cntCT },
        { c: 15, s: zC, f: m1OMRef, v: rObj.stats.cntOM }
      ]
    });
  });

  const sheetDefs = [
    {
      name: 'Mau 1',
      cols: [
        { min: 1, max: 1, w: 5.5 }, { min: 2, max: 2, w: 10 }, { min: 3, max: 3, w: 23 }, { min: 4, max: 4, w: 22 },
        { min: d1Col, max: dEndCol, w: 4.3 }, { min: colTotH, max: colNB, w: 10.5 }
      ],
      rows: m1Rows,
      merges: m1Merges,
      freezeRow: 5,
      freezeCol: 4,
      repeatRows: 5
    },
    {
      name: 'Mau 2',
      cols: [
        { min: 1, max: 1, w: 5.5 }, { min: 2, max: 2, w: 10 }, { min: 3, max: 3, w: 23 }, { min: 4, max: 4, w: 22 },
        { min: 5, max: 5, w: 8 }, { min: 6, max: 15, w: 12 }
      ],
      rows: m2Rows,
      merges: ['A1:D1', 'A2:O2', 'A3:F3'],
      freezeRow: 5,
      repeatRows: 5
    },
    {
      name: 'Mau 3',
      cols: [
        { min: 1, max: 1, w: 5.5 }, { min: 2, max: 2, w: 10 }, { min: 3, max: 3, w: 23 }, { min: 4, max: 4, w: 22 },
        { min: d1Col, max: dEndCol, w: 4.3 }, { min: colM3Tot, max: colM3Tot, w: 12 }
      ],
      rows: m3Rows,
      merges: ['A1:D1', `A2:${colName(colM3Tot)}2`, 'A4:A5', 'B4:B5', 'C4:C5', 'D4:D5', `${colName(colM3Tot)}4:${colName(colM3Tot)}5`],
      freezeRow: 5,
      freezeCol: 4,
      repeatRows: 5
    },
    ...buildScheduleSheetsForExport()
  ];

  const blob = await createMultiSheetWorkbookBlob(sheetDefs);
  downloadBlob(blob, `Bang_cham_cong_CHKN_T${pad2(m)}_${y}_du_cac_mau.xlsx`);
}

async function exportScheduleOnlyXlsx(){
  const { daysList } = collectScheduleStatsAndWarnings();
  if (!daysList.length) return alert('Chưa có lịch trực nào để xuất. Hãy bấm "Tạo / Cập nhật lịch trực" trước.');
  const blob = await createMultiSheetWorkbookBlob(buildScheduleSheetsForExport());
  downloadBlob(blob, `Lich_truc_CHKN_${state.config.schedStart}.xlsx`);
}

/* ---- CHẾ ĐỘ B: ĐỌC & ĐIỀN VÀO FILE EXCEL MẪU GỐC CỦA ĐƠN VỊ ---- */
const TITLE_RES = [/(tháng\s*)(\d{1,2})(\s*năm\s*)(\d{4})/i, /(tháng\s*)(\d{1,2})(\s*\/\s*)(\d{4})/i];
function findTitleMonthInSheet(sh){
  for (const ref of sh.topCells(9)){
    const t = sh.text(ref);
    for (const re of TITLE_RES){ const m = re.exec(t); if (m) return { m: +m[2], y: +m[4] }; }
  }
  return null;
}
function detectTemplateSheetLayout(sh, fallbackFirstRow){
  let day1Col = 5, maxDayCol = 35, headerRow = fallbackFirstRow - 1;
  for (let r = 1; r <= 12; r++){
    if (!sh.rows.has(r)) continue;
    for (let c = 3; c <= 12; c++){
      if (sh.text(colName(c) + r).trim() === '1' && sh.text(colName(c + 1) + r).trim() === '2' && sh.text(colName(c + 2) + r).trim() === '3'){
        day1Col = c; headerRow = r;
        let last = c + 2;
        for (let d = 4; d <= 31; d++){
          if (sh.text(colName(c + d - 1) + r).trim() === String(d)) last = c + d - 1;
          else break;
        }
        maxDayCol = last;
        break;
      }
    }
    if (headerRow === r && sh.text(colName(day1Col) + r).trim() === '1') break;
  }
  let nameCol = 3, splitLastCol = 0, codeCol = 2, sttCol = 1;
  for (let r = Math.max(1, headerRow - 2); r <= headerRow + 1; r++){
    for (let c = 1; c < day1Col; c++){
      const k = strip(sh.text(colName(c) + r));
      if (k === 'stt' || k === 'tt') sttCol = c;
      else if (k.includes('ma nv') || k.includes('ma nhan vien') || k === 'msnv') codeCol = c;
      else if (k.includes('ho va ten') || k.includes('ho ten')){
        nameCol = c;
        const mg = sh.merges.find(m => m.r1 <= r && r <= m.r2 && m.c1 === c && m.c2 > c && m.c2 < day1Col);
        if (mg) splitLastCol = mg.c2;
      } else if ((k === 'ho dem' || k === 'ho') && c + 1 < day1Col && strip(sh.text(colName(c + 1) + r)) === 'ten'){
        nameCol = c; splitLastCol = c + 1;
      }
    }
  }
  return { firstRow: Math.max(headerRow + 1, fallbackFirstRow - 1), sttCol, codeCol, nameCol, splitLastCol, day1Col, maxDays: maxDayCol - day1Col + 1 };
}
function readTemplateSheetRoster(sh, fallbackFirstRow){
  const lay = detectTemplateSheetLayout(sh, fallbackFirstRow);
  const visible = [], hidden = [];
  const rNums = Array.from(sh.rows.keys()).filter(r => r >= lay.firstRow).sort((a, b) => a - b);
  for (const r of rNums){
    const stt = sh.text(colName(lay.sttCol) + r).trim();
    let full = sh.text(colName(lay.nameCol) + r).trim();
    if (lay.splitLastCol){ const g = sh.text(colName(lay.splitLastCol) + r).trim(); if (g) full = (full + ' ' + g).trim(); }
    if (/^\d+$/.test(stt) && full && /\p{L}/u.test(full)){
      const code = lay.codeCol ? sh.text(colName(lay.codeCol) + r).trim() : '';
      const rowEl = sh.rows.get(r);
      const isHid = rowEl && (rowEl.getAttribute('hidden') === '1' || rowEl.getAttribute('hidden') === 'true');
      (isHid ? hidden : visible).push({ row: r, name: full.replace(/\s+/g, ' '), code });
    }
  }
  return { lay, visible, hidden };
}
function findNoteCellInSheet(sh){
  let best = null;
  for (const k of sh.cells.keys()){
    const { c, r } = splitRef(k); if (c > 4) continue;
    if (/^ghi\s*chú(?![\p{L}\p{N}])/iu.test(sh.text(k).trim()) && (!best || r < best.row)) best = { ref: k, row: r, text: sh.text(k) };
  }
  return best;
}

async function tryRegisterTemplateBuffer(name, buf, silentIfMissing, opts = {}){
  const fromRemote = !!(opts && opts.silentSync) || (typeof isApplyingRemoteDriveSync === 'function' && isApplyingRemoteDriveSync());
  const z = await readZip(buf);
  if (!z.has('xl/workbook.xml')){
    if (!silentIfMissing) throw new Error('File không phải bảng tính .xlsx hợp lệ.');
    return false;
  }
  const wb = parseXml(await entryText(z.get('xl/workbook.xml')));
  const rels = parseXml(await entryText(z.get('xl/_rels/workbook.xml.rels')));
  const relMap = new Map(Array.from(rels.getElementsByTagName('Relationship')).map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const paths = {};
  for (const s of Array.from(wb.getElementsByTagNameNS(NS, 'sheet'))){
    const tg = relMap.get(s.getAttributeNS(NS_R, 'id'));
    if (tg) paths[strip(s.getAttribute('name')).replace(/ /g, '')] = resolveZipPath('xl/workbook.xml', tg, z);
  }
  if (!paths.mau1 || !paths.mau3){
    if (!silentIfMissing) throw new Error(`File mẫu cần có sheet "Mau 1" và "Mau 3" (các sheet hiện có: ${Object.keys(paths).join(', ')}). Nếu chưa có file mẫu, hãy dùng Chế độ A bên trái để xuất trọn bộ bảng chấm công mới.`);
    return false;
  }
  const sst = z.has('xl/sharedStrings.xml') ? sharedStrings(parseXml(await entryText(z.get('xl/sharedStrings.xml')))) : [];
  const s1 = new Sheet(parseXml(await entryText(z.get(paths.mau1))), sst);
  const s3 = new Sheet(parseXml(await entryText(z.get(paths.mau3))), sst);
  const r1 = readTemplateSheetRoster(s1, 5), r3 = readTemplateSheetRoster(s3, 7);
  if (!r1.visible.length){
    if (!silentIfMissing) throw new Error('Sheet Mau 1 không có dòng nhân sự nào đang hiển thị.');
    return false;
  }
  let tm = findTitleMonthInSheet(s1);
  if (!tm && paths.mau2 && z.has(paths.mau2)) tm = findTitleMonthInSheet(new Sheet(parseXml(await entryText(z.get(paths.mau2))), sst));
  tm = tm || findTitleMonthInSheet(s3);
  const nc = findNoteCellInSheet(s1);

  state.template = {
    name, buf, sheets: paths,
    layout1: r1.lay, layout3: r3.lay,
    roster1: r1.visible, roster3: r3.visible,
    hiddenCount: r1.hidden.length,
    titleMonth: tm, noteCell: nc, oldNote: nc ? nc.text : '', error: ''
  };
  await saveTemplateToIdb(name, buf);
  renderTemplateStatus();
  if (!fromRemote && typeof notifyLocalDataChanged === 'function') {
    notifyLocalDataChanged('template');
  }
  return true;
}

function matchPersonToTemplateRoster(person, tplRoster){
  if (person.code){
    const byC = tplRoster.filter(r => r.code && normVN(r.code) === normVN(person.code));
    if (byC.length === 1) return byC[0];
  }
  const byN = tplRoster.filter(r => normVN(r.name) === normVN(person.name));
  if (byN.length === 1) return byN[0];
  return null;
}

function createTemplateTeamStyler(stylesDoc){
  if (!stylesDoc || !stylesDoc.documentElement) return null;
  const fillsEl = stylesDoc.getElementsByTagNameNS(NS, 'fills')[0];
  const cellXfsEl = stylesDoc.getElementsByTagNameNS(NS, 'cellXfs')[0];
  if (!fillsEl || !cellXfsEl) return null;

  const existingFills = kids(fillsEl, 'fill');
  const existingXfs = kids(cellXfsEl, 'xf');
  if (!existingXfs.length) return null;

  const teamFillIds = {};
  let fillCount = existingFills.length;
  for (const teamKey of [1, 2, 3, 4, 5]){
    const rgb = EXCEL_TEAM_FILL_RGB[teamKey];
    const fillEl = stylesDoc.createElementNS(NS, 'fill');
    const patEl = stylesDoc.createElementNS(NS, 'patternFill');
    patEl.setAttribute('patternType', 'solid');
    const fgEl = stylesDoc.createElementNS(NS, 'fgColor');
    fgEl.setAttribute('rgb', rgb);
    patEl.appendChild(fgEl);
    fillEl.appendChild(patEl);
    fillsEl.appendChild(fillEl);
    teamFillIds[teamKey] = fillCount++;
  }
  fillsEl.setAttribute('count', String(fillCount));

  let xfCount = existingXfs.length;
  const xfCache = new Map();
  let modified = false;

  const getTeamStyleIdx = (origIdx, teamNum) => {
    const t = Number(teamNum);
    const fillId = teamFillIds[t];
    if (fillId == null) return origIdx;
    const baseIdx = (Number.isInteger(origIdx) && origIdx >= 0 && origIdx < existingXfs.length) ? origIdx : 0;
    const cacheKey = `${baseIdx}:${t}`;
    if (xfCache.has(cacheKey)) return xfCache.get(cacheKey);

    const cloned = existingXfs[baseIdx].cloneNode(true);
    cloned.setAttribute('fillId', String(fillId));
    cloned.setAttribute('applyFill', '1');
    cellXfsEl.appendChild(cloned);
    const newIdx = xfCount++;
    cellXfsEl.setAttribute('count', String(xfCount));
    xfCache.set(cacheKey, newIdx);
    modified = true;
    return newIdx;
  };

  const colorRow = (sh, rowNum, teamNum, dayStartCol, dayEndCol, fallbackStyle) => {
    const t = Number(teamNum);
    if (!sh || !teamFillIds[t]) return;
    const rowEl = sh.rows.get(rowNum);
    if (!rowEl) return;

    // Bảo đảm toàn bộ ô ngày trong tháng trên dòng đều có cell để dải màu liền mạch không bị thủng ô trắng
    if (dayStartCol && dayEndCol && dayEndCol >= dayStartCol){
      for (let c = dayStartCol; c <= dayEndCol; c++){
        const ref = colName(c) + rowNum;
        if (!sh.cells.has(ref)) sh.cell(ref, fallbackStyle);
      }
    }

    for (const cellEl of kids(rowEl, 'c')){
      const curS = cellEl.getAttribute('s');
      const origIdx = curS != null && curS !== '' ? parseInt(curS, 10) : 0;
      const nextIdx = getTeamStyleIdx(origIdx, t);
      cellEl.setAttribute('s', String(nextIdx));
    }
  };

  return {
    colorRow,
    isModified: () => modified
  };
}

function findTemplateSheetRosterGeneric(sh){
  if (!sh) return [];
  let nameCol = 0, codeCol = 0, headerRow = 0;
  for (let r = 1; r <= 14; r++){
    const rowEl = sh.rows.get(r);
    if (!rowEl) continue;
    for (const cEl of kids(rowEl, 'c')){
      const ref = cEl.getAttribute('r');
      const { c } = splitRef(ref);
      const t = strip(sh.text(ref));
      if (!t) continue;
      if (!nameCol && (t.includes('ho va ten') || t === 'ho ten')) { nameCol = c; headerRow = r; }
      if (!codeCol && (t.includes('ma nv') || t === 'mnv' || t.includes('ma nhan vien') || t.includes('so the'))) codeCol = c;
    }
    if (nameCol) break;
  }
  if (!nameCol) return [];
  const visible = [];
  for (const [r, rowEl] of sh.rows){
    if (r <= headerRow) continue;
    if (rowEl.getAttribute('hidden') === '1') continue;
    const nm = sh.text(colName(nameCol) + r).trim();
    if (!nm || nm.length < 3) continue;
    const st = strip(nm);
    if (st.startsWith('tong') || st.startsWith('ghi chu') || st.startsWith('nguoi lap') || st.startsWith('doi truong')) continue;
    const code = codeCol ? sh.text(colName(codeCol) + r).trim() : '';
    visible.push({ row: r, name: nm, code });
  }
  return visible;
}

async function exportIntoUnitTemplateXlsx(){
  const tpl = state.template;
  if (!tpl.buf){
    switchTab('exp');
    return alert('Bạn chưa chọn File Excel Mẫu gốc (.xlsx có Mau 1 & Mau 3). Bạn có thể tải file mẫu ở Tab 4, hoặc bấm "Xuất ngay Bảng Chấm Công Riêng" để tạo mới hoàn toàn!');
  }
  const att = computeMonthAttendance();
  const z = await readZip(tpl.buf);
  const sst = z.has('xl/sharedStrings.xml') ? sharedStrings(parseXml(await entryText(z.get('xl/sharedStrings.xml')))) : [];
  const openSh = async key => {
    const p = tpl.sheets[key];
    return p && z.has(p) ? { p, sh: new Sheet(parseXml(await entryText(z.get(p))), sst) } : null;
  };
  const m1 = await openSh('mau1'), m3 = await openSh('mau3'), m2 = tpl.sheets.mau2 ? await openSh('mau2') : null;
  const lay1 = tpl.layout1, lay3 = tpl.layout3;

  // Chuẩn bị bộ tô màu theo Tổ trực tiếp trên xl/styles.xml của file mẫu (giữ nguyên 100% font, viền, căn lề, công thức)
  const wantTeamColor = !$('#chkTplTeamColor') || $('#chkTplTeamColor').checked;
  let stylesDoc = null;
  let teamStyler = null;
  if (wantTeamColor && z.has('xl/styles.xml')){
    try {
      stylesDoc = parseXml(await entryText(z.get('xl/styles.xml')));
      teamStyler = createTemplateTeamStyler(stylesDoc);
    } catch (_) {}
  }
  const roster2 = (m2 && teamStyler) ? findTemplateSheetRosterGeneric(m2.sh) : [];

  if ($('#chkTplClear').checked){
    const clearSh = (sh, roster, lay) => {
      const cnt = Math.min(lay.maxDays, 31);
      for (const r of roster){
        const st = sh.findDayStyle(r.row, lay.day1Col, lay.day1Col + cnt - 1);
        for (let d = 1; d <= cnt; d++) sh.set(colName(lay.day1Col + d - 1) + r.row, null, st);
      }
    };
    clearSh(m1.sh, tpl.roster1, lay1);
    clearSh(m3.sh, tpl.roster3, lay3);
  }

  let matchedCount = 0;
  const unmatchedNames = [];
  for (const rObj of att.rows){
    const hit1 = matchPersonToTemplateRoster(rObj.person, tpl.roster1);
    const hit3 = matchPersonToTemplateRoster(rObj.person, tpl.roster3);
    const hit2 = roster2.length ? matchPersonToTemplateRoster(rObj.person, roster2) : null;
    if (!hit1 && !hit3){ unmatchedNames.push(rObj.displayName); continue; }
    matchedCount++;
    const st1 = hit1 ? m1.sh.findDayStyle(hit1.row, lay1.day1Col, lay1.day1Col + Math.min(lay1.maxDays, att.dim) - 1) : null;
    const st3 = hit3 ? m3.sh.findDayStyle(hit3.row, lay3.day1Col, lay3.day1Col + Math.min(lay3.maxDays, att.dim) - 1) : null;
    for (let dom = 1; dom <= att.dim; dom++){
      if (hit1 && dom <= lay1.maxDays && rObj.m1[dom] !== undefined){
        m1.sh.set(colName(lay1.day1Col + dom - 1) + hit1.row, rObj.m1[dom], st1);
      }
      if (hit3 && dom <= lay3.maxDays && rObj.m3[dom] !== undefined){
        m3.sh.set(colName(lay3.day1Col + dom - 1) + hit3.row, rObj.m3[dom], st3);
      }
    }
    if (teamStyler){
      if (hit1) teamStyler.colorRow(m1.sh, hit1.row, rObj.person.team, lay1.day1Col, lay1.day1Col + Math.min(lay1.maxDays, att.dim) - 1, st1);
      if (hit3) teamStyler.colorRow(m3.sh, hit3.row, rObj.person.team, lay3.day1Col, lay3.day1Col + Math.min(lay3.maxDays, att.dim) - 1, st3);
      if (hit2 && m2) teamStyler.colorRow(m2.sh, hit2.row, rObj.person.team);
    }
  }

  if (!matchedCount){
    return alert('Không có nhân sự nào khớp tên/Mã NV với File Mẫu đang lưu. Hãy kiểm tra lại File Mẫu ở Tab 4.');
  }

  if ($('#chkTplNote').checked && tpl.noteCell){
    const txt = ($('#txtAttNote').value || buildAttendanceNote(att)).trim();
    if (m1.sh.set(tpl.noteCell.ref, txt)){
      const rowEl = m1.sh.rowEl(tpl.noteCell.row);
      const needHt = txt.split('\n').length * 15.5 + 6;
      rowEl.setAttribute('ht', String(Math.max(parseFloat(rowEl.getAttribute('ht')) || 0, needHt)));
      rowEl.setAttribute('customHeight', '1');
    }
  }

  if ($('#chkTplTitle').checked){
    for (const x of [m1, m2, m3]){
      if (!x) continue;
      for (const ref of x.sh.topCells(9)){
        const t = x.sh.text(ref);
        for (const re of TITLE_RES){
          if (re.test(t)){ x.sh.set(ref, t.replace(re, (_, a, _m, b) => a + att.m + b + att.y)); break; }
        }
      }
    }
  }

  for (const x of [m1, m2, m3]) if (x) await setEntryText(z.get(x.p), serXml(x.sh.doc));
  if (stylesDoc && teamStyler && teamStyler.isModified()){
    await setEntryText(z.get('xl/styles.xml'), serXml(stylesDoc));
  }

  const wb = parseXml(await entryText(z.get('xl/workbook.xml')));
  let cp = wb.getElementsByTagNameNS(NS, 'calcPr')[0];
  if (!cp){
    cp = wb.createElementNS(NS, 'calcPr');
    const after = ['oleSize','customWorkbookViews','pivotCaches','smartTagPr','smartTagTypes','webPublishing','fileRecoveryPr','webPublishObjects','extLst'];
    const ref = Array.from(wb.documentElement.childNodes).find(n => n.nodeType === 1 && after.includes(n.localName)) || null;
    wb.documentElement.insertBefore(cp, ref);
  }
  cp.setAttribute('fullCalcOnLoad', '1');
  await setEntryText(z.get('xl/workbook.xml'), serXml(wb));

  const outName = tpl.name.replace(/\.xlsx$/i, '') + `_T${pad2(att.m)}_${att.y}.xlsx`;
  downloadBlob(writeZip(z), outName, 'schedExport', { fromUnitTemplate: true });
  if (unmatchedNames.length){
    alert(`Đã tải file "${outName}" (${matchedCount} nhân sự được điền).\nLưu ý: Có ${unmatchedNames.length} nhân sự trên app chưa có dòng tương ứng trong File Mẫu: ${unmatchedNames.join(', ')}.`);
  }
}

/* ==========================================================================
   8. NHẬP LỊCH TRỰC LẺ TỪ FILE WORD (.DOCX) / EXCEL (.XLSX) BÊN NGOÀI
   ========================================================================== */
function docxCellText(tc){
  const paras = [];
  const walk = (node, buf) => {
    for (const ch of Array.from(node.childNodes)){
      if (ch.nodeType !== 1) continue;
      if (ch.namespaceURI === W_NS && ch.localName === 'tbl') continue;
      if (ch.namespaceURI === W_NS && ch.localName === 't') buf.s += ch.textContent;
      else if (ch.namespaceURI === W_NS && ch.localName === 'tab') buf.s += ' ';
      else if (ch.namespaceURI === W_NS && (ch.localName === 'br' || ch.localName === 'cr')) buf.s += '\n';
      else walk(ch, buf);
    }
  };
  for (const p of Array.from(tc.childNodes)){
    if (p.nodeType !== 1 || p.localName !== 'p') continue;
    const buf = { s: '' }; walk(p, buf); paras.push(buf.s);
  }
  return paras.join('\n');
}
const getWVal = el => el ? (el.getAttributeNS(W_NS, 'val') ?? el.getAttribute('w:val') ?? el.getAttribute('val')) : null;

async function parseExternalScheduleDoc(file, opts = {}){
  const fallbackYear = Number(opts.fallbackYear) || Number(state.config.attYear) || new Date().getFullYear();
  const fallbackMonth = Number(opts.fallbackMonth) || Number(state.config.attMonth) || (new Date().getMonth() + 1);
  const buf = await file.arrayBuffer();
  const tables = [];
  const fname = String(file.name || '').toLowerCase();

  let parsedByZip = false;
  if (fname.endsWith('.docx') || fname.endsWith('.xlsx')) {
    try {
      const z = await readZip(buf);
      if (z.has('word/document.xml')){
        parsedByZip = true;
        const doc = parseXml(await entryText(z.get('word/document.xml')));
        for (const tbl of Array.from(doc.getElementsByTagNameNS(W_NS, 'tbl'))){
          let nested = false; for (let n = tbl.parentNode; n; n = n.parentNode) if (n.localName === 'tc'){ nested = true; break; }
          if (nested) continue;
          const gridRows = []; let prev = [];
          for (const tr of kids(tbl, 'tr')){
            const gb = +(getWVal(kids(kids(tr, 'trPr')[0], 'gridBefore')[0]) || 0);
            const cur = Array.from({ length: gb }, () => ({ text: '', vMerged: false }));
            for (const tc of kids(tr, 'tc')){
              const tcPr = kids(tc, 'tcPr')[0];
              const span = Math.max(1, +(getWVal(kids(tcPr, 'gridSpan')[0]) || 1));
              const vmEl = kids(tcPr, 'vMerge')[0], vmVal = vmEl ? (getWVal(vmEl) || 'continue') : null;
              const colIdx = cur.length, rawTxt = docxCellText(tc);
              const isVC = vmEl && vmVal !== 'restart' && !rawTxt.trim();
              cur.push({ text: isVC && prev[colIdx] ? prev[colIdx].text : rawTxt, vMerged: !!isVC });
              for (let s = 1; s < span; s++) cur.push({ text: '', vMerged: !!isVC });
            }
            prev = cur; gridRows.push(cur);
          }
          tables.push(gridRows);
        }
      } else if (z.has('xl/workbook.xml')){
        parsedByZip = true;
        const wb = parseXml(await entryText(z.get('xl/workbook.xml')));
        const rels = parseXml(await entryText(z.get('xl/_rels/workbook.xml.rels')));
        const relMap = new Map(Array.from(rels.getElementsByTagName('Relationship')).map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
        const sst = z.has('xl/sharedStrings.xml') ? sharedStrings(parseXml(await entryText(z.get('xl/sharedStrings.xml')))) : [];
        for (const s of Array.from(wb.getElementsByTagNameNS(NS, 'sheet'))){
          const path = resolveZipPath('xl/workbook.xml', relMap.get(s.getAttributeNS(NS_R, 'id')), z);
          if (!path || !z.has(path)) continue;
          const sh = new Sheet(parseXml(await entryText(z.get(path))), sst);
          const rNums = Array.from(sh.rows.keys()).sort((a, b) => a - b);
          if (!rNums.length) continue;
          const mergeMap = new Map();
          for (const m of sh.merges){
            for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++){
              if (r === m.r1 && c === m.c1) continue;
              mergeMap.set(`${r}:${c}`, { topRef: m.topRef, vMerged: r > m.r1 && c === m.c1, hMerged: c > m.c1 });
            }
          }
          const gridRows = [];
          for (let r = rNums[0]; r <= rNums[rNums.length - 1]; r++){
            let maxC = 0; const rEl = sh.rows.get(r);
            if (rEl) for (const c of kids(rEl, 'c')) maxC = Math.max(maxC, splitRef(c.getAttribute('r')).c);
            for (const m of sh.merges) if (m.r1 <= r && r <= m.r2) maxC = Math.max(maxC, m.c2);
            if (!maxC) continue;
            const arr = [];
            for (let c = 1; c <= maxC; c++){
              const mg = mergeMap.get(`${r}:${c}`);
              if (mg && mg.hMerged){ arr.push({ text: '', vMerged: mg.vMerged }); continue; }
              const info = sh.rawCellInfo(mg ? mg.topRef : colName(c) + r);
              const serialIso = info.isNum && c <= 3 && info.num >= 43831 && info.num <= 73415 ? fmtDMY(Math.floor(info.num) - 25569) : null;
              arr.push({ text: serialIso || info.text, vMerged: !!mg });
            }
            gridRows.push(arr);
          }
          tables.push(gridRows);
        }
      }
    } catch (_) {
      parsedByZip = false;
    }
  }

  // Fallback bằng SheetJS cho .xls, .csv hoặc file Excel đặc biệt
  if (!parsedByZip) {
    if (typeof XLSX === 'undefined' && typeof ensureLib === 'function') {
      try { await ensureLib('XLSX'); } catch (_) {}
    }
    if (typeof XLSX === 'undefined') {
      throw new Error('Chỉ hỗ trợ file lịch Word (.docx), Excel (.xlsx/.xls) hoặc CSV (.csv).');
    }
    const wb = XLSX.read(buf, { type: 'array', cellDates: false });
    for (const sName of wb.SheetNames || []) {
      const ws = wb.Sheets[sName];
      if (!ws || !ws['!ref']) continue;
      const range = XLSX.utils.decode_range(ws['!ref']);
      const mergeMap = new Map();
      for (const m of (ws['!merges'] || [])) {
        for (let r = m.s.r; r <= m.e.r; r++) {
          for (let c = m.s.c; c <= m.e.c; c++) {
            if (r === m.s.r && c === m.s.c) continue;
            mergeMap.set(`${r}:${c}`, { r1: m.s.r, c1: m.s.c, vMerged: r > m.s.r && c === m.s.c, hMerged: c > m.s.c });
          }
        }
      }
      const gridRows = [];
      for (let r = range.s.r; r <= range.e.r; r++) {
        const arr = [];
        for (let c = range.s.c; c <= range.e.c; c++) {
          const mg = mergeMap.get(`${r}:${c}`);
          if (mg && mg.hMerged) { arr.push({ text: '', vMerged: mg.vMerged }); continue; }
          const cell = ws[XLSX.utils.encode_cell(mg ? { r: mg.r1, c: mg.c1 } : { r, c })];
          let txt = '';
          if (cell) {
            if (cell.t === 'n' && c <= 2 && cell.v >= 43831 && cell.v <= 73415) {
              txt = fmtDMY(Math.floor(cell.v) - 25569);
            } else {
              txt = String(cell.w ?? cell.v ?? '');
            }
          }
          arr.push({ text: txt, vMerged: !!mg });
        }
        gridRows.push(arr);
      }
      tables.push(gridRows);
    }
  }

  if (!tables.length) {
    throw new Error('Không đọc được bảng dữ liệu trong file. Hãy chọn file Word (.docx), Excel (.xlsx/.xls) hoặc CSV (.csv).');
  }

  // Tự dò tháng/năm mặc định từ tiêu đề file hoặc dòng đầu bảng (nếu ngày trong bảng chỉ ghi dd/mm)
  let detectedYear = fallbackYear, detectedMonth = fallbackMonth;
  const detectMy = txt => {
    const m = /th[aá]ng\s*(\d{1,2})\s*(?:năm|\/|-|\.)?\s*(20\d{2})/iu.exec(String(txt || ''));
    if (m) {
      const mo = +m[1], yr = +m[2];
      if (mo >= 1 && mo <= 12) { detectedMonth = mo; detectedYear = yr; }
    }
  };
  detectMy(file.name);

  const daysMap = new Map();
  for (const rows of tables){
    rows.slice(0, 4).forEach(r => r.forEach(c => detectMy(c?.text)));
    let cm = null, cur = null, curDn = null;
    for (const row of rows){
      const hdr = {};
      row.forEach((cell, idx) => {
        const k = strip(cell?.text || '');
        if (!k) return;
        if (k.startsWith('ca ngay') || k.includes('truc ngay') || k.includes('06h-18h') || k.includes('06h–18h') || k === 'ca 1') hdr.ngay = idx;
        else if (k.startsWith('ca dem') || k.includes('truc dem') || k.includes('18h-06h') || k.includes('18h–06h') || k === 'ca 2') hdr.dem = idx;
        else if (k === 'ra ca' || k.startsWith('ra ca') || k.includes('nghi ra ca')) hdr.raca = idx;
        else if (k.startsWith('nghi phep') || k.includes('cong tac') || k.startsWith('ghi chu') || k.startsWith('vang') || k.includes('nghi om')) hdr.khac = idx;
        else if (hdr.date == null && (k === 'ngay' || k.startsWith('ngay ') || k.includes('thu ngay') || k.includes('ngay truc') || k.includes('thoi gian') || k === 'ngay/thang')) hdr.date = idx;
      });
      if (hdr.ngay != null && hdr.dem != null){
        // Tránh nhận nhầm sheet Tổng hợp (chỉ ghi "Tổ 1", "Tổ 2") khi đã có sheet Chi tiết cùng tên cột
        const rowTxt = strip(row.map(c => c?.text || '').join(' '));
        if (rowTxt.includes('quan so ngay') && rowTxt.includes('to ra ca')) { cm = null; continue; }
        cm = {
          date: hdr.date ?? Math.max(0, Math.min(hdr.ngay, hdr.dem) - 1),
          ngay: hdr.ngay,
          dem: hdr.dem,
          raca: hdr.raca,
          khac: hdr.khac
        };
        cur = null; curDn = null; continue;
      }
      if (!cm) continue;

      const parseDt = txt => {
        const rawS = String(txt || '').trim();
        if (!rawS) return null;
        // Bỏ tiền tố "Thứ 2..7" / "Chủ nhật" tránh dính số thứ với ngày (VD: "Thứ 21/11/2026" hoặc "Thứ 630/10/2026")
        const s = rawS.replace(/th[ứu]\s*[2-7]\s*/iu, '').replace(/ch[ủu]\s*nh[ậa]t\s*/iu, '').trim();
        if (!s) return null;
        // ISO YYYY-MM-DD
        let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
        if (m) {
          const y = +m[1], mo = +m[2], d = +m[3];
          const dn = Date.UTC(y, mo - 1, d) / DAY_MS;
          return (mo >= 1 && mo <= 12 && fromDayNum(dn).d === d) ? { dn, rawDay: d, rawText: m[0] } : null;
        }
        // DD/MM/YYYY hoặc DD/MM/YY
        m = /(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2,4})/.exec(s);
        if (m) {
          const y = m[3].length === 2 ? 2000 + (+m[3]) : +m[3], mo = +m[2], d = +m[1];
          const dn = Date.UTC(y, mo - 1, d) / DAY_MS;
          return (mo >= 1 && mo <= 12 && fromDayNum(dn).d === d) ? { dn, rawDay: d, rawText: m[0] } : null;
        }
        // DD/MM không năm -> ghép năm mặc định (tránh hiểu nhầm "Ca 1-2", "Tổ 1-2", "Trạm 1-2" thành ngày 01/02)
        const sForDM = s.replace(/(?:^|[\s,;(])(?:ca|t[ổo]|tr[ạa]m|k[íi]p|nh[óo]m|đ[ộo]i|doi|s[ốo])\s*\d{1,2}\s*[-.]\s*\d{1,2}(?=$|[\s,;).])/giu, ' ');
        m = /(?:^|[^\d])(\d{1,2})\s*[\/\-.]\s*(\d{1,2})(?:$|[^\d])/.exec(sForDM);
        if (m) {
          const d = +m[1], mo = +m[2];
          if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
            const dn = Date.UTC(detectedYear, mo - 1, d) / DAY_MS;
            return fromDayNum(dn).d === d ? { dn, rawDay: d, rawText: `${d}/${mo}` } : null;
          }
        }
        // Số ngày thuần 1..31 -> ghép tháng/năm mặc định
        m = /^\s*(\d{1,2})\s*$/.exec(s);
        if (m) {
          const d = +m[1];
          if (d >= 1 && d <= 31) {
            const dn = Date.UTC(detectedYear, detectedMonth - 1, d) / DAY_MS;
            return fromDayNum(dn).d === d ? { dn, rawDay: d, rawText: String(d) } : null;
          }
        }
        return null;
      };

      const dtInfo = parseDt(row[cm.date]?.text) ?? parseDt(row[0]?.text);
      if (!dtInfo){
        if (cur){
          for (const k of ['ngay', 'dem', 'raca', 'khac']){
            if (cm[k] == null) continue;
            const c = row[cm[k]]; if (!c || c.vMerged) continue;
            if (c.text.trim()) cur[k] += (cur[k] ? '\n' : '') + c.text.trim();
          }
        }
        continue;
      }

      let dn = dtInfo.dn;
      let dateFixNote = '';
      // Tự sửa lỗi gõ nhầm tháng theo mạch ngày liên tiếp (VD: "01/1/2026" nằm ngay sau "31/10/2026" -> tự hiểu là "01/11/2026")
      if (curDn != null && Math.abs(dn - curDn) > 15) {
        const expected = curDn + 1;
        if (fromDayNum(expected).d === dtInfo.rawDay) {
          dateFixNote = `${dtInfo.rawText} → ${fmtDMY(expected)}`;
          dn = expected;
        }
      }

      if (daysMap.has(dn)){
        cur = daysMap.get(dn);
        const same = curDn === dn; curDn = dn;
        for (const k of ['ngay', 'dem', 'raca', 'khac']){
          if (cm[k] == null) continue;
          const c = row[cm[k]]; if (!c || (same && c.vMerged)) continue;
          if (c.text.trim()) cur[k] += (cur[k] ? '\n' : '') + c.text.trim();
        }
        if (dateFixNote && !cur.dateFixNote) cur.dateFixNote = dateFixNote;
      } else {
        curDn = dn;
        cur = {
          dn,
          iso: isoOf(dn),
          dateFixNote,
          ngay: String(row[cm.ngay]?.text || '').trim(),
          dem: String(row[cm.dem]?.text || '').trim(),
          raca: cm.raca != null ? String(row[cm.raca]?.text || '').trim() : '',
          khac: cm.khac != null ? String(row[cm.khac]?.text || '').trim() : ''
        };
        daysMap.set(dn, cur);
      }
    }
  }
  return Array.from(daysMap.values()).sort((a, b) => a.dn - b.dn);
}

async function downloadManualScheduleTemplateXlsx(){
  const y = +state.config.attYear || new Date().getFullYear();
  const m = +state.config.attMonth || (new Date().getMonth() + 1);
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const rows = [
    { r: 1, ht: 26, cells: [{ c: 1, s: 1, v: `MẪU LỊCH TRỰC THỦ CÔNG THÁNG ${pad2(m)}/${y} — ${(state.config.unitName || 'ĐỘI CHKN').toUpperCase()}` }] },
    { r: 2, ht: 22, cells: [{ c: 1, s: 9, v: 'Hướng dẫn: Điền mỗi người 1 dòng trong cột Ca Ngày / Ca Đêm (có thể ghi kèm – CB/TT/LX/NV). Cột Ra ca (tùy chọn) giúp tính chuẩn 6h ra ca ngày mùng 1. Cột Ghi chú ghi dạng: Họ tên – Nghỉ phép / Công tác / Nghỉ ốm.' }] },
    { r: 3, ht: 26, cells: ['Ngày', 'Thứ', 'Ca Ngày (06h–18h)', 'Ca Đêm (18h–06h)', 'Ra ca (tùy chọn)', 'Ghi chú (Phép · Công tác · Ốm…)'].map((h, i) => ({ c: i + 1, s: 11, v: h })) }
  ];
  for (let d = 1; d <= dim; d++) {
    const dn = Date.UTC(y, m - 1, d) / DAY_MS;
    const wd = fromDayNum(dn).wd;
    const zC = d % 2 === 0 ? 16 : 5;
    rows.push({
      r: 3 + d,
      ht: d === 1 ? 42 : 24,
      cells: [
        { c: 1, s: zC, v: fmtDMY(dn) },
        { c: 2, s: zC, v: WD_SHORT[wd] },
        { c: 3, s: 10, v: d === 1 ? 'Nguyễn Văn A – TT\nTrần Văn B – LX' : '' },
        { c: 4, s: 10, v: d === 1 ? 'Lê Văn C – TT\nPhạm Văn D – NV' : '' },
        { c: 5, s: 10, v: d === 1 ? '(Người trực đêm ngày cuối tháng trước, nếu có)' : '' },
        { c: 6, s: 10, v: d === 1 ? 'Hoàng Văn E – Nghỉ phép (theo CV số ...)' : '' }
      ]
    });
  }
  const blob = await createMultiSheetWorkbookBlob([{
    name: `Lich_truc_T${pad2(m)}_${y}`,
    cols: [13, 8, 34, 34, 28, 36],
    merges: ['A1:F1', 'A2:F2'],
    rows,
    landscape: true,
    freezeRow: 3,
    repeatRows: 3
  }]);
  downloadBlob(blob, `Mau_Lich_Truc_Thu_Cong_T${pad2(m)}_${y}.xlsx`, 'schedExport');
}

