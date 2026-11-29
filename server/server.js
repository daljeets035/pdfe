'use strict';
/*
 * PDFE server — send documents for e-signature by email.  Zero npm dependencies (Node 18+).
 *   node server/server.js        then open http://localhost:8080
 * Settings come from environment variables or a .env file next to package.json (see .env.example).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
loadDotEnv(path.join(ROOT, '.env'));
const { sendMail, provider } = require('./mailer');
const { finalizePdf } = require('./finalize');

const env = process.env;
const PORT = +(env.PORT || 8080);
const DATA = path.resolve(env.DATA_DIR || path.join(ROOT, 'data'));
const BRAND = env.BRAND_NAME || 'PDFE';
const MAX_BODY = 40 * 1024 * 1024;
const REMIND_DAYS = +(env.REMIND_AFTER_DAYS || 3);
const EXPIRE_DAYS = +(env.EXPIRE_AFTER_DAYS || 30);

/* ------------------------------------------------------------------ storage */
const store = require('./storage')(env, DATA);
const db = { envelopes: {} };
const persisted = new Map(); // id -> last saved JSON
let saving = Promise.resolve();
function save() { // write every envelope that changed since it was last saved
  saving = saving.then(async () => {
    for (const e of Object.values(db.envelopes)) {
      const j = JSON.stringify(e); if (persisted.get(e.id) === j) continue;
      try { await store.saveEnvelope(e); persisted.set(e.id, j); } catch (err) { console.error('save failed', e.id, err.message); }
    }
  });
  return saving;
}
let ADMIN_KEY = env.ADMIN_KEY;
async function initStorage() {
  await store.init();
  for (const e of await store.loadEnvelopes()) { db.envelopes[e.id] = e; persisted.set(e.id, JSON.stringify(e)); }
  if (!ADMIN_KEY) { ADMIN_KEY = await store.getKv('admin-key'); if (!ADMIN_KEY) { ADMIN_KEY = crypto.randomBytes(18).toString('base64url'); await store.setKv('admin-key', ADMIN_KEY); } }
}
const fileRes = async (id, name) => { const b = await store.getFile(id, name); if (!b) fail(404, 'File not found'); return b; };

/* ------------------------------------------------------------------ helpers */
const now = () => Date.now();
const token = () => crypto.randomBytes(24).toString('base64url');
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const clip = (s, n) => String(s ?? '').slice(0, n);
function safeEq(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
function clientIp(req) { return (env.TRUST_PROXY !== 'false' && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || ''; }
function baseUrl(req) {
  if (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL) return (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL).replace(/\/+$/, '');
  const proto = (req && req.headers['x-forwarded-proto']) || (req && req.socket.encrypted ? 'https' : 'http');
  return `${proto}://${(req && req.headers.host) || 'localhost:' + PORT}`;
}
const signLink = (base, s) => `${base}/?sign=${s.token}`;
function audit(e, actor, action, ip) { e.audit.push({ t: now(), actor, action, ip: ip || undefined }); }

function send(res, code, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  res.writeHead(code, { 'content-type': isBuf ? 'application/octet-stream' : 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors(res.req), ...headers });
  res.end(isBuf ? body : JSON.stringify(body));
}
function cors(req) {
  const o = req && req.headers.origin; const allow = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!o || !allow.length || !(allow.includes('*') || allow.includes(o))) return {};
  return { 'access-control-allow-origin': o, 'access-control-allow-headers': 'content-type, authorization, x-access-code', 'access-control-allow-methods': 'GET, POST, OPTIONS', vary: 'Origin' };
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > MAX_BODY) { reject(Object.assign(new Error('Document is too large (40 MB max)'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(n ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); } });
    req.on('error', reject);
  });
}
const fail = (status, msg) => { throw Object.assign(new Error(msg), { status }); };
function requireAdmin(req) {
  const h = String(req.headers.authorization || ''); const k = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!k || !safeEq(k, ADMIN_KEY)) fail(401, 'Access key required');
}

/* ------------------------------------------------------------------ emails */
function layout(title, bodyHtml, button) {
  return `<!doctype html><html><body style="margin:0;background:#eef0f4;font-family:Arial,Helvetica,sans-serif;color:#1b2130">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:28px 12px"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#2d5bff;padding:16px 28px;color:#fff;font-weight:bold;font-size:16px">${esc(BRAND)}</td></tr>
<tr><td style="padding:28px">
<h1 style="font-size:20px;margin:0 0 14px">${esc(title)}</h1>${bodyHtml}
${button ? `<p style="margin:26px 0"><a href="${esc(button.href)}" style="background:#2d5bff;color:#fff;text-decoration:none;padding:13px 26px;border-radius:8px;font-weight:bold;display:inline-block">${esc(button.label)}</a></p>
<p style="font-size:12px;color:#8a92a3;margin:0">Or paste this link into your browser:<br><a href="${esc(button.href)}" style="color:#2d5bff;word-break:break-all">${esc(button.href)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e2e5ec;font-size:11.5px;color:#8a92a3">This link is personal to you — please don't forward this email. Sent with ${esc(BRAND)}.</td></tr>
</table></td></tr></table></body></html>`;
}
const msgBlock = m => (m ? `<div style="background:#f4f6fa;border-left:3px solid #2d5bff;padding:12px 14px;margin:14px 0;white-space:pre-wrap;font-size:14px">${esc(m)}</div>` : '');

async function emailInvite(e, s, base, reminder) {
  const link = signLink(base, s);
  const subject = (reminder ? 'Reminder: ' : '') + (e.subject || `${e.sender.name} sent you “${e.title}” to sign`);
  const html = layout(reminder ? `Reminder: “${e.title}” is waiting for your signature` : `Please sign “${e.title}”`,
    `<p style="font-size:15px;line-height:1.5;margin:0">Hi ${esc(s.name)},</p><p style="font-size:15px;line-height:1.5">${esc(e.sender.name)}${e.sender.email ? ` (${esc(e.sender.email)})` : ''} has sent you a document to review and sign.</p>${msgBlock(e.message)}` +
    (e.expiresAt ? `<p style="font-size:13px;color:#5b6375">Please sign by ${new Date(e.expiresAt).toUTCString().slice(0, 16)}.</p>` : ''),
    { href: link, label: 'Review & sign' });
  const text = `Hi ${s.name},\n\n${e.sender.name} has sent you "${e.title}" to sign.\n${e.message ? '\n' + e.message + '\n' : ''}\nReview and sign: ${link}\n\nThis link is personal to you — please don't forward this email.`;
  await sendMail({ to: s, replyTo: e.sender.email ? e.sender : undefined, subject, html, text });
  s.sentAt = s.sentAt || now(); s.lastEmailAt = now(); if (s.status === 'waiting') s.status = 'sent';
  audit(e, 'System', `${reminder ? 'Reminder' : 'Signing invitation'} emailed to ${s.name} <${s.email}>`);
}
async function emailCompleted(e, pdf, base) {
  const recips = [...e.signers.map(s => ({ name: s.name, email: s.email, token: s.token }))];
  if (e.sender.email && !recips.some(r => r.email.toLowerCase() === e.sender.email.toLowerCase())) recips.push({ name: e.sender.name, email: e.sender.email });
  const fn = (e.fileName || e.title).replace(/\.pdf$/i, '') + '_signed.pdf';
  for (const r of recips) {
    const html = layout(`“${e.title}” is complete`, `<p style="font-size:15px;line-height:1.5">Hi ${esc(r.name)},</p><p style="font-size:15px;line-height:1.5">Everyone has signed <b>${esc(e.title)}</b>. The completed document, with its audit trail, is attached to this email.</p>
      <p style="font-size:13px;color:#5b6375">Signed by: ${e.signers.map(s => esc(s.name)).join(', ')}</p>`, r.token ? { href: `${base}/api/sign/${r.token}/final`, label: 'Download signed PDF' } : null);
    try { await sendMail({ to: r, subject: `Completed: ${e.title}`, html, text: `Everyone has signed "${e.title}". The completed PDF is attached.`, attachments: [{ filename: fn, content: pdf }] }); }
    catch (err) { console.error('completion email failed', r.email, err.message); audit(e, 'System', `Could not email the completed document to ${r.email}: ${err.message}`); }
  }
  audit(e, 'System', `Completed document emailed to ${recips.map(r => r.email).join(', ')}`);
}
async function emailSender(e, subject, bodyHtml, text) {
  if (!e.sender.email) return;
  try { await sendMail({ to: e.sender, subject, html: layout(subject, bodyHtml), text }); } catch (err) { console.error('sender email failed', err.message); }
}

/* ------------------------------------------------------------------ envelope logic */
const pendingSigners = e => e.signers.filter(s => s.status !== 'signed');
function currentSigners(e) {
  if (e.status !== 'sent') return [];
  const p = pendingSigners(e); if (!e.sequential) return p;
  const next = Math.min(...p.map(s => s.order)); return p.filter(s => s.order === next);
}
function publicEnvelope(e, base) {
  return {
    id: e.id, title: e.title, fileName: e.fileName, status: e.status, createdAt: e.createdAt, completedAt: e.completedAt, expiresAt: e.expiresAt,
    sequential: e.sequential, sender: e.sender, finalHash: e.finalHash,
    signers: e.signers.map(s => ({ id: s.id, name: s.name, email: s.email, roleName: s.roleName, order: s.order, status: s.status, sentAt: s.sentAt, viewedAt: s.viewedAt, signedAt: s.signedAt, declineReason: s.declineReason, link: base ? signLink(base, s) : undefined })),
  };
}
function findByToken(t) {
  for (const e of Object.values(db.envelopes)) { const s = e.signers.find(x => safeEq(x.token, t)); if (s) return [e, s]; }
  return [null, null];
}
function validateValue(f, v) {
  if (v == null || v === '' || v === false) return null;
  if (f.type === 'checkbox') return v === true;
  if (f.type === 'signature' || f.type === 'initials') {
    if (typeof v !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > 1500000) fail(400, `Invalid ${f.type} image`);
    return v;
  }
  v = clip(String(v).replace(/[\r\n]+/g, ' ').trim(), 500);
  if (f.type === 'dropdown' && !(f.options || []).includes(v)) fail(400, `“${f.label}” must be one of the listed options`);
  if (f.type === 'email' && !EMAIL_RE.test(v)) fail(400, `“${f.label}” must be an email address`);
  return v;
}

async function createEnvelope(body, req) {
  const pdf = Buffer.from(String(body.pdf || ''), 'base64');
  if (pdf.length < 100 || pdf.slice(0, 5).toString() !== '%PDF-') fail(400, 'A PDF document is required');
  const roles = Array.isArray(body.roles) ? body.roles : []; const fields = Array.isArray(body.fields) ? body.fields : [];
  const signersIn = Array.isArray(body.signers) ? body.signers : [];
  if (!signersIn.length) fail(400, 'Add at least one signer');
  if (signersIn.length > 20) fail(400, 'Too many signers (20 max)');
  if (fields.length > 1000) fail(400, 'Too many fields');
  const id = crypto.randomUUID();
  const signers = signersIn.map((s, i) => {
    const email = clip(String(s.email || '').trim(), 200), name = clip(String(s.name || '').trim(), 120);
    if (!name) fail(400, `Signer ${i + 1} needs a name`);
    if (!EMAIL_RE.test(email)) fail(400, `“${email || 'blank'}” is not a valid email address`);
    const role = roles.find(r => r.id === s.roleId); if (!role) fail(400, 'Unknown signer role');
    if (!fields.some(f => f.roleId === s.roleId)) fail(400, `${role.name} has no fields to fill`);
    return { id: 'sg' + i, roleId: role.id, roleName: clip(role.name, 60), name, email, order: body.sequential ? i : 0, token: token(),
      accessCode: s.accessCode ? sha256(String(s.accessCode).trim()) : undefined, status: 'waiting' };
  });
  const cleanFields = fields.map(f => ({
    id: clip(f.id, 40), type: f.type, roleId: f.roleId, pageIndex: f.pageIndex | 0,
    x: +f.x, y: +f.y, w: +f.w, h: +f.h, label: clip(f.label, 120), required: !!f.required, fontSize: +f.fontSize || 11,
    validation: f.validation, options: Array.isArray(f.options) ? f.options.map(o => clip(o, 200)).slice(0, 100) : undefined,
    dateFormat: f.dateFormat, prefill: f.prefill ? clip(f.prefill, 500) : undefined, value: f.prefill ? clip(f.prefill, 500) : undefined,
  })).filter(f => ['signature', 'initials', 'name', 'email', 'date', 'text', 'checkbox', 'dropdown'].includes(f.type) && [f.x, f.y, f.w, f.h].every(Number.isFinite));
  const expDays = Math.min(Math.max(+body.expiresInDays || EXPIRE_DAYS, 1), 365);
  const e = {
    id, title: clip(body.title || 'Document', 160), fileName: clip(body.fileName || 'document.pdf', 160),
    subject: clip(body.subject, 200), message: clip(body.message, 2000),
    sender: { name: clip(body.sender?.name || 'Sender', 120), email: EMAIL_RE.test(body.sender?.email || '') ? clip(body.sender.email, 200) : '' },
    sequential: !!body.sequential, createdAt: now(), expiresAt: now() + expDays * 864e5, status: 'sent',
    roles: roles.map(r => ({ id: r.id, name: clip(r.name, 60), color: /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#2d5bff' })),
    fields: cleanFields, signers, audit: [], originalHash: sha256(pdf),
  };
  await store.putFile(id, 'prepared.pdf', pdf);
  audit(e, e.sender.name, `Created “${e.title}” and sent it for signature to ${signers.map(s => s.name).join(', ')}${e.sequential ? ' (in order)' : ''}`, clientIp(req));
  db.envelopes[id] = e; await save();
  const base = baseUrl(req); const errors = [];
  for (const s of currentSigners(e)) { try { await emailInvite(e, s, base); } catch (err) { errors.push(`${s.email}: ${err.message}`); audit(e, 'System', `Email to ${s.email} failed: ${err.message}`); } }
  await save();
  return { envelope: publicEnvelope(e, base), emailProvider: provider(), emailErrors: errors };
}

async function complete(e, base) {
  e.status = 'completed'; e.completedAt = now();
  audit(e, 'System', 'All parties have signed — document completed');
  const prepared = await fileRes(e.id, 'prepared.pdf');
  const out = Buffer.from(await finalizePdf(e, prepared));
  await store.putFile(e.id, 'final.pdf', out); e.finalHash = sha256(out);
  await save();
  await emailCompleted(e, out, base); await save();
}

async function submitSignature(e, s, body, req) {
  if (e.status !== 'sent') fail(409, `This document is ${e.status}`);
  if (s.status === 'signed') fail(409, 'You have already signed this document');
  if (!currentSigners(e).includes(s)) fail(409, 'It is not your turn to sign yet');
  if (!body.consent) fail(400, 'Please agree to sign electronically');
  const values = body.values || {}; const mine = e.fields.filter(f => f.roleId === s.roleId);
  for (const f of mine) {
    const v = validateValue(f, values[f.id]);
    if (f.required && (v == null)) fail(400, `“${f.label || f.type}” is required`);
    f.value = v ?? undefined;
  }
  const ip = clientIp(req);
  s.status = 'signed'; s.signedAt = now(); s.ip = ip; s.ua = clip(req.headers['user-agent'], 300);
  s.signature = (mine.find(f => f.type === 'signature' && f.value) || mine.find(f => f.type === 'initials' && f.value) || {}).value;
  const filled = mine.filter(f => f.value != null).length;
  audit(e, s.name, `Signed the document (${filled} field${filled === 1 ? '' : 's'} completed)`, ip);
  await save();
  const base = baseUrl(req);
  if (!pendingSigners(e).length) { await complete(e, base); return { completed: true }; }
  for (const n of currentSigners(e)) if (!n.sentAt) { try { await emailInvite(e, n, base); } catch (err) { audit(e, 'System', `Email to ${n.email} failed: ${err.message}`); } }
  await emailSender(e, `${s.name} signed “${e.title}”`, `<p style="font-size:15px">${esc(s.name)} has signed <b>${esc(e.title)}</b>. Still waiting for: ${pendingSigners(e).map(x => esc(x.name)).join(', ')}.</p>`, `${s.name} signed "${e.title}".`);
  await save();
  return { completed: false };
}

/* ------------------------------------------------------------------ routes */
async function api(req, res, url) {
  const m = url.pathname.match(/^\/api\/(.*)$/)[1].split('/').filter(Boolean);
  const M = req.method;
  if (M === 'OPTIONS') return send(res, 204, '');
  if (m[0] === 'config' && M === 'GET') return send(res, 200, { pdfe: true, brand: BRAND, emailProvider: provider(), emailConfigured: provider() !== 'console' });
  if (m[0] === 'health') return send(res, 200, { ok: true });

  // ---- sender (needs access key)
  if (m[0] === 'auth' && M === 'POST') { requireAdmin(req); return send(res, 200, { ok: true }); }
  if (m[0] === 'envelopes') {
    requireAdmin(req); const base = baseUrl(req);
    if (!m[1] && M === 'POST') return send(res, 201, await createEnvelope(await readBody(req), req));
    if (!m[1] && M === 'GET') return send(res, 200, { envelopes: Object.values(db.envelopes).sort((a, b) => b.createdAt - a.createdAt).map(e => publicEnvelope(e, base)) });
    const e = db.envelopes[m[1]]; if (!e) fail(404, 'Not found');
    if (!m[2] && M === 'GET') return send(res, 200, { envelope: publicEnvelope(e, base), audit: e.audit });
    if (m[2] === 'pdf' && M === 'GET') {
      const buf = (e.status === 'completed' && await store.getFile(e.id, 'final.pdf')) || await fileRes(e.id, 'prepared.pdf');
      return send(res, 200, buf, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${e.fileName.replace(/[^\w.-]/g, '_')}"` });
    }
    if (m[2] === 'remind' && M === 'POST') {
      if (e.status !== 'sent') fail(409, `Document is ${e.status}`);
      const sent = []; for (const s of currentSigners(e)) { await emailInvite(e, s, base, true); s.lastReminderAt = now(); sent.push(s.email); }
      save(); return send(res, 200, { reminded: sent });
    }
    if (m[2] === 'void' && M === 'POST') {
      if (e.status !== 'sent') fail(409, `Document is ${e.status}`);
      e.status = 'voided'; audit(e, e.sender.name, 'Voided the document', clientIp(req)); save(); return send(res, 200, { envelope: publicEnvelope(e, base) });
    }
    if (m[2] === 'delete' && M === 'POST') {
      delete db.envelopes[e.id]; persisted.delete(e.id); await store.deleteEnvelope(e.id); return send(res, 200, { ok: true });
    }
    fail(404, 'Not found');
  }

  // ---- signer (token in the emailed link)
  if (m[0] === 'sign' && m[1]) {
    const [e, s] = findByToken(m[1]); if (!e) fail(404, 'This signing link is not valid');
    if (e.status === 'sent' && e.expiresAt && now() > e.expiresAt) { e.status = 'expired'; audit(e, 'System', 'Document expired'); save(); }
    if (m[2] === 'final' && M === 'GET') {
      if (e.status !== 'completed') fail(409, 'The document is not complete yet');
      return send(res, 200, await fileRes(e.id, 'final.pdf'), { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${(e.fileName.replace(/\.pdf$/i, '') + '_signed.pdf').replace(/[^\w.-]/g, '_')}"` });
    }
    if (s.accessCode && !safeEq(sha256(String(req.headers['x-access-code'] || '').trim()), s.accessCode)) {
      if (req.headers['x-access-code']) { audit(e, s.name, 'Entered a wrong access code', clientIp(req)); save(); }
      return send(res, 401, { needsCode: true, error: req.headers['x-access-code'] ? 'That access code is not correct' : undefined });
    }
    if (!m[2] && M === 'GET') {
      if (!s.viewedAt) { s.viewedAt = now(); if (s.status === 'sent' || s.status === 'waiting') s.status = 'viewed'; audit(e, s.name, 'Opened the document', clientIp(req)); save(); }
      const turn = currentSigners(e).includes(s);
      const waitingFor = e.sequential && !turn && s.status !== 'signed' ? currentSigners(e).map(x => x.name) : [];
      return send(res, 200, {
        envelope: { id: e.id, title: e.title, fileName: e.fileName, message: e.message, status: e.status, sender: e.sender, expiresAt: e.expiresAt, sequential: e.sequential },
        signer: { name: s.name, email: s.email, roleId: s.roleId, status: s.status },
        canSign: turn && s.status !== 'signed', waitingFor,
        roles: e.roles, fields: e.fields, signers: e.signers.map(x => ({ name: x.name, roleId: x.roleId, roleName: x.roleName, status: x.status, order: x.order })),
      });
    }
    if (m[2] === 'pdf' && M === 'GET') return send(res, 200, await fileRes(e.id, 'prepared.pdf'), { 'content-type': 'application/pdf' });
    if (m[2] === 'submit' && M === 'POST') return send(res, 200, await submitSignature(e, s, await readBody(req), req));
    if (m[2] === 'decline' && M === 'POST') {
      if (e.status !== 'sent' || s.status === 'signed') fail(409, 'This document can no longer be declined');
      const body = await readBody(req); s.status = 'declined'; s.declineReason = clip(body.reason, 500); e.status = 'declined';
      audit(e, s.name, `Declined to sign${s.declineReason ? ': ' + s.declineReason : ''}`, clientIp(req)); save();
      await emailSender(e, `${s.name} declined to sign “${e.title}”`, `<p style="font-size:15px">${esc(s.name)} (${esc(s.email)}) declined to sign <b>${esc(e.title)}</b>.</p>${msgBlock(s.declineReason)}`, `${s.name} declined to sign "${e.title}". ${s.declineReason || ''}`);
      return send(res, 200, { ok: true });
    }
  }
  fail(404, 'Not found');
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.woff2': 'font/woff2' };
const PUBLIC = new Set(['index.html', 'editor.js', 'editor.css', 'vendor/pdf-lib.min.js', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs', 'standalone/pdfe.html']);
function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  if (!PUBLIC.has(p)) p = 'index.html';
  const file = path.join(ROOT, p);
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': p === 'index.html' ? 'no-cache' : 'public, max-age=3600', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);
  try { await api(req, res, url); }
  catch (e) { if (!e.status) console.error(e); if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Server error: ' + e.message }); }
});

/* ------------------------------------------------------------------ reminders & expiry (hourly) */
async function sweep() {
  for (const e of Object.values(db.envelopes)) {
    if (e.status !== 'sent') continue;
    if (e.expiresAt && now() > e.expiresAt) { e.status = 'expired'; audit(e, 'System', 'Document expired before everyone signed'); continue; }
    if (!REMIND_DAYS) continue;
    for (const s of currentSigners(e)) {
      const last = s.lastReminderAt || s.sentAt || 0; s.reminders = s.reminders || 0;
      if (s.reminders < 3 && now() - last > REMIND_DAYS * 864e5) { try { await emailInvite(e, s, baseUrl(null), true); s.lastReminderAt = now(); s.reminders++; } catch (err) { console.error('reminder failed', err.message); } }
    }
  }
  save();
}
if (require.main === module) {
  initStorage().then(() => server.listen(PORT, () => {
    console.log(`\n  ${BRAND} is running on http://localhost:${PORT}`);
    console.log(`  Email provider: ${provider()}${provider() === 'console' ? '  (emails are printed here — set SMTP_* or BREVO_API_KEY to really send)' : ''}`);
    console.log(`  Storage:        ${store.kind}`);
    console.log(`  Access key:     ${env.ADMIN_KEY ? '(from ADMIN_KEY)' : ADMIN_KEY}\n`);
    if (!env.PUBLIC_URL && !env.RENDER_EXTERNAL_URL) console.log('  Tip: set PUBLIC_URL (e.g. https://sign.yourdomain.com) so reminder emails link to the right address.\n');
    setTimeout(() => sweep().catch(console.error), 20e3); // also catch up after waking from sleep
  })).catch(e => { console.error('\n  Could not start: ' + e.message + '\n'); process.exit(1); });
  setInterval(() => sweep().catch(console.error), 3600e3).unref();
  process.on('SIGTERM', () => { save().finally(() => process.exit(0)); });
}

function loadDotEnv(file) {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i); if (!m || process.env[m[1]] !== undefined) continue;
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch (e) { /* no .env */ }
}

module.exports = { server, sweep };
