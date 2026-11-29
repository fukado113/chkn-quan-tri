'use strict';
/* ==========================================================================
   3. BỘ MÁY NÉN ZIP & OPENXML (.XLSX / .DOCX) KHÔNG CẦN THƯ VIỆN NGOÀI
   ========================================================================== */
const CRC_T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++){ let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
async function pipeAll(u8, stream){ const out = new Blob([u8]).stream().pipeThrough(stream); return new Uint8Array(await new Response(out).arrayBuffer()); }

function resolveZipPath(baseFile, target, zipEntries){
  if (!target) return '';
  const clean = target.replace(/^\/+/, '');
  if (target.startsWith('/')) return clean;
  const dir = baseFile.includes('/') ? baseFile.slice(0, baseFile.lastIndexOf('/') + 1) : '';
  const parts = (dir + target).split('/');
  const out = [];
  for (const p of parts){ if (!p || p === '.') continue; if (p === '..') out.pop(); else out.push(p); }
  const rel = out.join('/');
  if (zipEntries && !zipEntries.has(rel) && zipEntries.has(clean)) return clean;
  if (!zipEntries && /^(?:xl|word|docProps)\//i.test(clean)) return clean;
  return rel;
}

async function readZip(buf){
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  let e = u8.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Không phải định dạng nén (.xlsx / .docx) hợp lệ.');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
  const entries = new Map(), dec = new TextDecoder();
  for (let i = 0; i < n; i++){
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Cấu trúc file ZIP bị hỏng.');
    const method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    const ds = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    entries.set(name, { name, method, crc, csize, usize, raw: u8.slice(ds, ds + csize) });
    p += 46 + nl + el + cl;
  }
  return entries;
}
async function entryText(en){
  if (!en) throw new Error('Thiếu dữ liệu XML bên trong file.');
  const u8 = en.method === 0 ? en.raw : await pipeAll(en.raw, new DecompressionStream('deflate-raw'));
  return new TextDecoder().decode(u8);
}
async function setEntryText(en, txt){
  const u8 = new TextEncoder().encode(txt);
  en.raw = await pipeAll(u8, new CompressionStream('deflate-raw'));
  en.method = 8; en.crc = crc32(u8); en.csize = en.raw.length; en.usize = u8.length;
}
async function putZipXml(entries, name, txt){
  const en = { name, method: 8, crc: 0, csize: 0, usize: 0, raw: new Uint8Array() };
  await setEntryText(en, txt);
  entries.set(name, en);
}
function putZipStored(entries, name, u8){
  const raw = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
  entries.set(name, { name, method: 0, crc: crc32(raw), csize: raw.length, usize: raw.length, raw });
}
function writeZip(entries, mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'){
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const now = new Date();
  const dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
  const dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
  for (const en of entries.values()){
    const nm = enc.encode(en.name);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, en.method, true);
    lh.setUint16(10, dt, true); lh.setUint16(12, dd, true); lh.setUint32(14, en.crc, true); lh.setUint32(18, en.csize, true); lh.setUint32(22, en.usize, true);
    lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), nm, en.raw);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, en.method, true);
    ch.setUint16(12, dt, true); ch.setUint16(14, dd, true); ch.setUint32(16, en.crc, true); ch.setUint32(20, en.csize, true); ch.setUint32(24, en.usize, true);
    ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), nm);
    off += 30 + nm.length + en.raw.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const eo = new DataView(new ArrayBuffer(22));
  eo.setUint32(0, 0x06054b50, true); eo.setUint16(8, entries.size, true); eo.setUint16(10, entries.size, true); eo.setUint32(12, cdSize, true); eo.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(eo.buffer)], { type: mimeType });
}

function downloadBlobRaw(blob, filename){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

function downloadBlob(blob, filename, driveFolderKey = 'schedExport', exportOpts = null){
  const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '') || (typeof window !== 'undefined' && window.innerWidth <= 768);
  const driveReady = typeof isDriveBridgeConfigured === 'function' && isDriveBridgeConfigured();
  if (typeof openSmartExportModal === 'function' && (isMobile || driveReady)) {
    openSmartExportModal(blob, filename, driveFolderKey, exportOpts);
    return;
  }
  downloadBlobRaw(blob, filename);
}

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
function parseXml(txt){
  const d = new DOMParser().parseFromString(txt, 'application/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error('Không đọc được cấu trúc XML trong file.');
  return d;
}
const serXml = d => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + new XMLSerializer().serializeToString(d.documentElement);
const kids = (el, name) => el ? Array.from(el.childNodes).filter(n => n.nodeType === 1 && n.localName === name) : [];
function sharedStrings(doc){
  if (!doc) return [];
  return Array.from(doc.getElementsByTagNameNS(NS, 'si')).map(si =>
    Array.from(si.getElementsByTagNameNS(NS, 't')).filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('')
  );
}

class Sheet {
  constructor(doc, sst){
    this.doc = doc; this.sst = sst;
    this.data = doc.getElementsByTagNameNS(NS, 'sheetData')[0];
    this.rows = new Map(); this.cells = new Map();
    for (const r of kids(this.data, 'row')){
      this.rows.set(+r.getAttribute('r'), r);
      for (const c of kids(r, 'c')) this.cells.set(c.getAttribute('r'), c);
    }
    this.merges = [];
    const mc = doc.getElementsByTagNameNS(NS, 'mergeCells')[0];
    if (mc){
      for (const m of kids(mc, 'mergeCell')){
        const [a, b] = (m.getAttribute('ref') || '').split(':');
        if (a && b){ const s = splitRef(a), e = splitRef(b); this.merges.push({ r1: s.r, c1: s.c, r2: e.r, c2: e.c, topRef: a }); }
      }
    }
  }
  rawCellInfo(ref){
    const c = this.cells.get(ref); if (!c) return { text: '', isNum: false, num: NaN };
    const t = c.getAttribute('t'), v = kids(c, 'v')[0];
    if (t === 's') return { text: v ? (this.sst[+v.textContent] ?? '') : '', isNum: false, num: NaN };
    if (t === 'inlineStr'){ const is = kids(c, 'is')[0]; return { text: is ? Array.from(is.getElementsByTagNameNS(NS, 't')).map(x => x.textContent).join('') : '', isNum: false, num: NaN }; }
    if (t === 'str' || t === 'b' || t === 'e') return { text: v ? v.textContent : '', isNum: false, num: NaN };
    const raw = v ? v.textContent.trim() : '';
    const num = raw !== '' ? Number(raw) : NaN;
    return { text: raw, isNum: Number.isFinite(num), num };
  }
  text(ref){ return this.rawCellInfo(ref).text; }
  rowEl(r){
    let el = this.rows.get(r); if (el) return el;
    el = this.doc.createElementNS(NS, 'row'); el.setAttribute('r', String(r));
    let before = null;
    for (const [k, v] of this.rows) if (k > r && (!before || k < +before.getAttribute('r'))) before = v;
    this.data.insertBefore(el, before); this.rows.set(r, el); return el;
  }
  findDayStyle(r, day1Col, maxDayCol){
    for (let c = day1Col; c <= maxDayCol; c++){
      const ex = this.cells.get(colName(c) + r);
      if (ex && ex.getAttribute('s')) return ex.getAttribute('s');
    }
    for (let c = day1Col; c <= maxDayCol; c++){
      const ex = this.cells.get(colName(c) + (r - 1));
      if (ex && ex.getAttribute('s')) return ex.getAttribute('s');
    }
    return null;
  }
  cell(ref, preferredStyle){
    let c = this.cells.get(ref); if (c) return c;
    const { c: col, r } = splitRef(ref), row = this.rowEl(r);
    c = this.doc.createElementNS(NS, 'c'); c.setAttribute('r', ref);
    let before = null, prevCell = null;
    for (const x of kids(row, 'c')){ const xc = splitRef(x.getAttribute('r')).c; if (xc > col){ before = x; break; } prevCell = x; }
    const st = preferredStyle || (prevCell && prevCell.getAttribute('s'));
    if (st) c.setAttribute('s', st);
    row.removeAttribute('spans'); row.insertBefore(c, before); this.cells.set(ref, c); return c;
  }
  set(ref, val, preferredStyle){
    const existing = this.cells.get(ref);
    if (existing && kids(existing, 'f').length) return false;
    if ((val === null || val === undefined || val === '') && !existing) return true;
    const c = this.cell(ref, preferredStyle);
    while (c.firstChild) c.removeChild(c.firstChild);
    c.removeAttribute('t');
    if (val === null || val === undefined || val === '') return true;
    if (typeof val === 'number'){ const v = this.doc.createElementNS(NS, 'v'); v.textContent = String(val); c.appendChild(v); }
    else {
      c.setAttribute('t', 'inlineStr');
      const is = this.doc.createElementNS(NS, 'is'), t = this.doc.createElementNS(NS, 't');
      t.setAttribute('xml:space', 'preserve'); t.textContent = String(val); is.appendChild(t); c.appendChild(is);
    }
    return true;
  }
  topCells(maxRow){ return Array.from(this.cells.keys()).filter(k => splitRef(k).r <= maxRow); }
}

