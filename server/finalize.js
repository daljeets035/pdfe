'use strict';
/* Builds the completed PDF on the server: signer values drawn onto the prepared PDF + an audit-trail certificate. */
const path = require('path');
const PDFLib = require(path.join(__dirname, '..', 'vendor', 'pdf-lib.min.js'));
const { PDFDocument, StandardFonts, rgb, LineCapStyle } = PDFLib;

const pad = n => String(n).padStart(2, '0');
const stamp = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`; };
const ascii = s => String(s ?? '').replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/…/g, '...');

function encodable(font, s) {
  s = ascii(s); let out = '';
  for (const ch of s) { try { font.encodeText(ch); out += ch; } catch (e) { out += '?'; } }
  return out;
}
function wrap(text, width, measure) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const t = line + word;
      if (measure(t.trimEnd()) <= width || !line) { line = t; continue; }
      out.push(line.trimEnd()); line = word.trimStart();
    }
    out.push(line.trimEnd());
  }
  return out;
}

async function finalizePdf(env, preparedBytes) {
  const doc = await PDFDocument.load(preparedBytes);
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  const imgs = new Map(); const png = async src => { if (!imgs.has(src)) imgs.set(src, await doc.embedPng(src)); return imgs.get(src); };
  const tick = (page, b) => page.drawSvgPath('M4 12.5L9 17.5L20 6.5', { x: b.x, y: b.top, scale: Math.min(b.w, b.h) / 24, borderColor: rgb(0.07, 0.07, 0.07), borderWidth: 2.6, borderLineCap: LineCapStyle.Round });

  for (const f of env.fields) {
    const v = f.value; const page = pages[f.pageIndex];
    if (!page || v == null || v === '' || v === false) continue;
    const cb = page.getCropBox(); const DW = cb.width, DH = cb.height;
    const b = { x: cb.x + f.x * DW, w: f.w * DW, h: f.h * DH, top: cb.y + DH - f.y * DH }; b.y = b.top - b.h;
    if (f.type === 'signature' || f.type === 'initials') {
      const im = await png(v); const s = Math.min(b.w / im.width, b.h / im.height); const w = im.width * s, h = im.height * s;
      page.drawImage(im, { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, width: w, height: h });
    } else if (f.type === 'checkbox') tick(page, b);
    else {
      const str = encodable(font, v); let size = f.fontSize || 11;
      while (font.widthOfTextAtSize(str, size) > b.w - 3 && size > 4) size -= 0.25;
      page.drawText(str, { x: b.x + 2, y: b.y + (b.h - size * 0.72) / 2, size, font, color: rgb(0.07, 0.07, 0.07) });
    }
  }
  for (const page of pages) { const cb = page.getCropBox(); page.drawText(`Document ID: ${env.id}`, { x: cb.x + 14, y: cb.y + 8, size: 6.5, font, color: rgb(0.55, 0.57, 0.62) }); }
  await drawAudit(doc, env, font, bold, png);
  doc.setTitle(env.title); doc.setProducer('PDFE'); doc.setCreator('PDFE');
  return doc.save();
}

async function drawAudit(doc, env, font, bold, png) {
  const W = 612, H = 792, M = 54; let page = doc.addPage([W, H]), y = H - M;
  const gray = rgb(0.38, 0.41, 0.48), ink = rgb(0.1, 0.13, 0.19), line = rgb(0.86, 0.88, 0.92);
  const need = n => { if (y - n < M) { page = doc.addPage([W, H]); y = H - M; } };
  const txt = (s, x, size = 9.5, f = font, c = ink) => page.drawText(encodable(f, s), { x, y, size, font: f, color: c });
  txt('Audit trail', M, 20, bold); y -= 16; txt('Certificate of completion', M, 10, font, gray); y -= 26;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: line }); y -= 22;
  const kv = (k, v) => { need(16); txt(k, M, 9, font, gray); const ls = wrap(encodable(font, v), W - M - 190, s => font.widthOfTextAtSize(s, 9.5)); ls.forEach((l, i) => { if (i) { y -= 13; need(13); } txt(l, 190); }); y -= 17; };
  kv('Document', env.fileName || env.title); kv('Document ID', env.id); kv('Original SHA-256', env.originalHash);
  kv('Sent by', `${env.sender.name}${env.sender.email ? ' <' + env.sender.email + '>' : ''}`);
  kv('Sent', stamp(env.createdAt)); kv('Completed', stamp(env.completedAt || Date.now())); kv('Status', 'Completed');
  y -= 8; need(30); txt('Signers', M, 13, bold); y -= 20;
  for (const s of env.signers) {
    need(84); const top = y;
    page.drawRectangle({ x: M, y: y - 66, width: W - 2 * M, height: 76, borderColor: line, borderWidth: 1 });
    y -= 6; txt(s.name, M + 12, 11, bold); y -= 14; txt(`${s.roleName}  ·  ${s.email}`, M + 12, 9, font, gray);
    y -= 13; txt(`Signed ${s.signedAt ? stamp(s.signedAt) : '-'}  ·  IP ${s.ip || '-'}`, M + 12, 9, font, gray);
    y -= 13; txt(`Viewed ${s.viewedAt ? stamp(s.viewedAt) : '-'}  ·  Email verified by unique signing link`, M + 12, 8, font, gray);
    y -= 12; const ua = encodable(font, s.ua || ''); txt(ua.length > 80 ? ua.slice(0, 80) + '...' : ua, M + 12, 7, font, gray);
    if (s.signature) { try { const im = await png(s.signature); const sc = Math.min(150 / im.width, 44 / im.height); page.drawImage(im, { x: W - M - 12 - im.width * sc, y: top - 56, width: im.width * sc, height: im.height * sc }); } catch (e) { /* ignore */ } }
    y = top - 88;
  }
  y -= 4; need(30); txt('Event history', M, 13, bold); y -= 20;
  for (const a of env.audit) {
    const ls = wrap(encodable(font, a.action + (a.ip ? `  (IP ${a.ip})` : '')), W - M - 280, s => font.widthOfTextAtSize(s, 9)); need(13 * ls.length + 6);
    txt(stamp(a.t), M, 8.5, font, gray); txt(String(a.actor).slice(0, 24), M + 120, 9, bold);
    ls.forEach((l, i) => { if (i) y -= 12; txt(l, M + 250, 9); }); y -= 15;
  }
  y -= 10; need(40);
  for (const l of wrap('Timestamps are server time (UTC). Each signer accessed the document through a unique link sent to their email address and agreed to sign electronically. The SHA-256 fingerprint identifies the document as it was sent for signing.', W - 2 * M, s => font.widthOfTextAtSize(s, 8))) { txt(l, M, 8, font, gray); y -= 11; }
}

module.exports = { finalizePdf };
