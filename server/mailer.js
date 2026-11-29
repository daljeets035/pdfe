'use strict';
/*
 * Email delivery with no npm dependencies.
 *   EMAIL_PROVIDER=smtp    any SMTP server (Gmail app password, Outlook, Zoho, SES, Mailgun…)
 *   EMAIL_PROVIDER=brevo   Brevo HTTP API (BREVO_API_KEY)
 *   EMAIL_PROVIDER=resend  Resend HTTP API (RESEND_API_KEY)
 *   EMAIL_PROVIDER=console no sending: emails are printed to the log (for local testing)
 * If EMAIL_PROVIDER is not set it is picked from whichever credentials exist.
 */
const net = require('net');
const tls = require('tls');
const os = require('os');
const crypto = require('crypto');

const env = process.env;
const b64 = s => Buffer.from(s).toString('base64');
const isAscii = s => /^[\x20-\x7e]*$/.test(s);
const encHeader = s => (isAscii(s) ? s : '=?UTF-8?B?' + b64(s) + '?=');
const cleanName = s => String(s || '').replace(/["\r\n<>]/g, '').trim();
const addr = (name, email) => (cleanName(name) ? `"${encHeader(cleanName(name))}" <${email}>` : `<${email}>`);
const wrap76 = s => s.replace(/.{1,76}/g, '$&\r\n');
const safeFile = s => String(s || 'document.pdf').replace(/[^\w.\- ]/g, '_');

function provider() {
  const p = (env.EMAIL_PROVIDER || '').toLowerCase();
  if (p) return p;
  if (env.SMTP_HOST) return 'smtp';
  if (env.BREVO_API_KEY) return 'brevo';
  if (env.RESEND_API_KEY) return 'resend';
  return 'console';
}
const fromEmail = () => env.FROM_EMAIL || env.SMTP_USER || 'no-reply@example.com';
const fromName = () => env.FROM_NAME || 'PDFE';

function buildMime({ to, replyTo, subject, html, text, attachments = [] }) {
  const mixed = '=_mix_' + crypto.randomBytes(10).toString('hex');
  const alt = '=_alt_' + crypto.randomBytes(10).toString('hex');
  const domain = fromEmail().split('@')[1] || 'pdfe.local';
  const head = [
    `From: ${addr(fromName(), fromEmail())}`, `To: ${addr(to.name, to.email)}`,
    replyTo ? `Reply-To: ${addr(replyTo.name, replyTo.email)}` : null,
    `Subject: ${encHeader(subject)}`, `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomBytes(16).toString('hex')}@${domain}>`, 'MIME-Version: 1.0',
  ].filter(Boolean).join('\r\n');
  const altPart = `Content-Type: multipart/alternative; boundary="${alt}"\r\n\r\n` +
    `--${alt}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(text))}` +
    `--${alt}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(html))}--${alt}--\r\n`;
  if (!attachments.length) return head + '\r\n' + altPart;
  let out = head + `\r\nContent-Type: multipart/mixed; boundary="${mixed}"\r\n\r\n--${mixed}\r\n` + altPart;
  for (const a of attachments) {
    const fn = safeFile(a.filename);
    out += `--${mixed}\r\nContent-Type: ${a.type || 'application/pdf'}; name="${fn}"\r\nContent-Disposition: attachment; filename="${fn}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(a.content.toString('base64'))}`;
  }
  return out + `--${mixed}--\r\n`;
}

/* ---- minimal SMTP client (EHLO, STARTTLS, AUTH PLAIN/LOGIN, implicit TLS on 465) ---- */
class SmtpConn {
  constructor(sock) { this.pending = []; this.waiters = []; this.lines = []; this.attach(sock); }
  attach(sock) {
    if (this.sock) this.sock.removeAllListeners('data');
    this.sock = sock; this.buf = '';
    sock.on('data', d => { this.buf += d.toString('utf8'); this.pump(); });
    sock.on('error', e => { this.error = e; while (this.waiters.length) this.waiters.shift().rej(e); });
  }
  pump() {
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, ''); this.buf = this.buf.slice(i + 1);
      this.lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) {
        const r = { code: +line.slice(0, 3), text: this.lines.join('\n') }; this.lines = [];
        const w = this.waiters.shift(); w ? w.res(r) : this.pending.push(r);
      }
    }
  }
  read() { if (this.error) return Promise.reject(this.error); if (this.pending.length) return Promise.resolve(this.pending.shift()); return new Promise((res, rej) => this.waiters.push({ res, rej })); }
  async cmd(line, ok, label) {
    if (line != null) this.sock.write(line + '\r\n');
    const r = await this.read();
    if (ok && !ok.includes(r.code)) throw new Error(`SMTP ${label || String(line).split(' ')[0]} failed: ${r.text}`);
    return r;
  }
}

async function smtpSend(to, mime) {
  const host = env.SMTP_HOST, port = +(env.SMTP_PORT || 587);
  const secure = env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465;
  const tlsOpts = { servername: host, rejectUnauthorized: env.SMTP_TLS_REJECT_UNAUTHORIZED !== 'false' };
  const sock = await new Promise((res, rej) => {
    const s = secure ? tls.connect({ host, port, ...tlsOpts }, () => res(s)) : net.connect({ host, port }, () => res(s));
    s.once('error', rej); s.setTimeout(30000, () => s.destroy(new Error('SMTP connection timed out')));
  });
  const c = new SmtpConn(sock);
  try {
    await c.cmd(null, [220], 'greeting');
    const name = os.hostname().replace(/[^\w.-]/g, '') || 'localhost';
    let ehlo = await c.cmd('EHLO ' + name, [250]);
    if (!secure && /STARTTLS/i.test(ehlo.text) && env.SMTP_STARTTLS !== 'false') {
      await c.cmd('STARTTLS', [220]);
      const t = await new Promise((res, rej) => { const s = tls.connect({ socket: sock, ...tlsOpts }, () => res(s)); s.once('error', rej); });
      c.attach(t);
      ehlo = await c.cmd('EHLO ' + name, [250]);
    }
    if (env.SMTP_USER) {
      if (/AUTH[ =][^\n]*PLAIN/i.test(ehlo.text)) await c.cmd('AUTH PLAIN ' + b64(`\0${env.SMTP_USER}\0${env.SMTP_PASS || ''}`), [235], 'AUTH');
      else { await c.cmd('AUTH LOGIN', [334]); await c.cmd(b64(env.SMTP_USER), [334], 'AUTH user'); await c.cmd(b64(env.SMTP_PASS || ''), [235], 'AUTH password'); }
    }
    await c.cmd(`MAIL FROM:<${fromEmail()}>`, [250]);
    await c.cmd(`RCPT TO:<${to.email}>`, [250, 251]);
    await c.cmd('DATA', [354]);
    const body = mime.replace(/\r?\n/g, '\r\n').replace(/(^|\r\n)\./g, '$1..');
    c.sock.write(body + (body.endsWith('\r\n') ? '' : '\r\n') + '.\r\n');
    await c.cmd(null, [250], 'DATA end');
    c.sock.write('QUIT\r\n');
  } finally { setTimeout(() => { try { c.sock.destroy(); } catch (e) { /* ignore */ } }, 200); }
}

async function postJson(url, headers, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...headers }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${url} → ${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.json().catch(() => ({}));
}

/** msg: { to:{name,email}, replyTo?:{name,email}, subject, html, text, attachments?:[{filename, content:Buffer}] } */
async function sendMail(msg) {
  const p = provider();
  const att = msg.attachments || [];
  if (p === 'smtp') return smtpSend(msg.to, buildMime(msg));
  if (p === 'brevo') return postJson(env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', { 'api-key': env.BREVO_API_KEY }, {
    sender: { name: fromName(), email: fromEmail() }, to: [{ email: msg.to.email, name: msg.to.name || undefined }],
    replyTo: msg.replyTo ? { email: msg.replyTo.email, name: msg.replyTo.name || undefined } : undefined,
    subject: msg.subject, htmlContent: msg.html, textContent: msg.text,
    attachment: att.length ? att.map(a => ({ name: safeFile(a.filename), content: a.content.toString('base64') })) : undefined });
  if (p === 'resend') return postJson('https://api.resend.com/emails', { authorization: 'Bearer ' + env.RESEND_API_KEY }, {
    from: `${cleanName(fromName())} <${fromEmail()}>`, to: [msg.to.email], reply_to: msg.replyTo ? msg.replyTo.email : undefined,
    subject: msg.subject, html: msg.html, text: msg.text,
    attachments: att.length ? att.map(a => ({ filename: safeFile(a.filename), content: a.content.toString('base64') })) : undefined });
  console.log(`\n[email:console] To: ${msg.to.name} <${msg.to.email}>\nSubject: ${msg.subject}\n${msg.text}\n${att.length ? `(+${att.length} attachment)` : ''}\n`);
}

module.exports = { sendMail, provider, buildMime };
