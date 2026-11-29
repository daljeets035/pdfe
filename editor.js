/*!
 * PDF Sign Editor v1.0 — an embeddable PDF editor & e-signature component.
 * Needs pdf.js (window.pdfjsLib or opts.pdfjsLib) for rendering and pdf-lib (window.PDFLib or opts.PDFLib) for output.
 * MIT licence.
 *
 *   const editor = PDFSignEditor.mount(document.getElementById('app'), {
 *     userName: 'Alex Sender',                 // shown in the audit trail as the sender
 *     onComplete: ({ pdfBytes, fileName, audit, signers, template }) => {},  // signed PDF ready
 *     onTemplateSave: (template) => {},       // template saved (also stored in localStorage)
 *   });
 *   await editor.loadPdf(fileOrArrayBufferOrUrl, 'contract.pdf');
 */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ helpers */
  const uid = (p = 'i') => p + Math.random().toString(36).slice(2, 10);
  const uuid = () => (global.crypto && crypto.randomUUID) ? crypto.randomUUID() :
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const COLORS = ['#2d5bff', '#e8702a', '#1f9d6b', '#9b51e0', '#d6336c', '#0aa2c0', '#7a5c00'];
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
    return el;
  }

  const P = {
    sig: '<path d="M3 17c2.5-.5 3.5-7 6-7 2 0 .5 6 3 6 1.8 0 2.2-3 4-3 1.4 0 1.8 1.6 5 1.6"/><path d="M3 21h18"/>',
    initials: '<path d="M4 18l4-12 4 12M5.5 14h5"/><path d="M14 6h3.5a3 3 0 010 6H14zM14 12h4a3 3 0 010 6h-4z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    text: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 10v4"/>',
    checkbox: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>',
    list: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M14 11l2 2 2-2"/><path d="M6 12h5"/>',
    atext: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    checkmark: '<path d="M4 12.5l5 5L20 6.5"/>',
    cross: '<path d="M6 6l12 12M18 6L6 18"/>',
    highlight: '<path d="M9 11l-5 5v4h4l5-5"/><path d="M14 4l6 6-7 7-6-6z"/>',
    eraser: '<path d="M7 21h13"/><path d="M5 14l9-9 6 6-9 9H8z"/><path d="M10 9l6 6"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/>',
    stamp: '<path d="M9 13V9a3 3 0 116 0v4"/><path d="M4 17h16v3H4zM6 13h12v4H6z"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 000 10h3"/>',
    minus: '<path d="M5 12h14"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    template: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
    rotate: '<path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 4v7h-7"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    file: '<path d="M14 3H6a1 1 0 00-1 1v16a1 1 0 001 1h12a1 1 0 001-1V8z"/><path d="M14 3v5h5"/>',
    sparkle: '<path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>',
    next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    check2: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    pages: '<rect x="7" y="3" width="13" height="16" rx="1.5"/><path d="M4 7v13a1 1 0 001 1h10"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    type: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
    blank: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M12 9v6M9 12h6"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  };
  const icon = n => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[n] || ''}</svg>`;
  const ic = n => { const s = document.createElement('span'); s.style.display = 'contents'; s.innerHTML = icon(n); return s.firstChild; };

  // Field (filled by signers) and annotation (added by the sender) types. Sizes are in PDF points.
  const FIELDS = [
    ['signature', 'Signature', 'sig', { w: 170, h: 46 }],
    ['initials', 'Initials', 'initials', { w: 62, h: 38 }],
    ['name', 'Full name', 'user', { w: 170, h: 22 }],
    ['email', 'Email', 'mail', { w: 190, h: 22 }],
    ['date', 'Date signed', 'cal', { w: 96, h: 22 }],
    ['text', 'Text field', 'text', { w: 170, h: 22 }],
    ['checkbox', 'Checkbox', 'checkbox', { w: 16, h: 16 }],
    ['dropdown', 'Dropdown', 'list', { w: 140, h: 22 }],
  ];
  const ANNOS = [
    ['atext', 'Add text', 'atext', { w: 200, h: 18 }],
    ['mysig', 'Sign myself', 'sig', { w: 170, h: 46 }],
    ['check', 'Check mark', 'checkmark', { w: 16, h: 16 }],
    ['cross', 'Cross mark', 'cross', { w: 16, h: 16 }],
    ['highlight', 'Highlight', 'highlight', { drag: 1 }],
    ['whiteout', 'Whiteout', 'eraser', { drag: 1 }],
    ['rect', 'Rectangle', 'rect', { drag: 1 }],
    ['pen', 'Draw', 'pen', { draw: 1 }],
    ['image', 'Image', 'image', { w: 160, h: 100 }],
    ['stamp', 'Stamp', 'stamp', { w: 150, h: 40 }],
  ];
  const DEF = Object.fromEntries([...FIELDS, ...ANNOS].map(([t, label, icn, o]) => [t, { label, icon: icn, ...o }]));
  const FIELD_SET = new Set(FIELDS.map(f => f[0]));
  const isField = t => FIELD_SET.has(t);
  const SQUARE = new Set(['checkbox', 'check', 'cross']);
  const SIG_FONTS = [
    "'Dancing Script', 'Segoe Script', cursive",
    "'Great Vibes', 'Lucida Handwriting', cursive",
    "'Caveat', 'Bradley Hand', cursive",
    "'Homemade Apple', 'Snell Roundhand', cursive",
    "'Brush Script MT', 'Brush Script Std', cursive",
    "'Pacifico', 'Apple Chancery', cursive",
  ];
  const VALIDATORS = {
    none: { label: 'Any text', re: null },
    number: { label: 'Number', re: /^-?\d[\d,]*(\.\d+)?$/ },
    email: { label: 'Email address', re: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
    phone: { label: 'Phone number', re: /^\+?[\d\s().-]{6,}$/ },
    letters: { label: 'Letters only', re: /^[\p{L}\s'.-]+$/u },
    zip: { label: 'ZIP / postcode', re: /^[A-Za-z0-9\s-]{3,10}$/ },
  };
  const DATE_FMTS = ['MM/DD/YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD', 'D MMM YYYY', 'MMMM D, YYYY'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function fmtDate(d, f) {
    const p2 = n => String(n).padStart(2, '0');
    const m = d.getMonth();
    return f.replace('YYYY', d.getFullYear()).replace('MMMM', '\u0001').replace('MMM', '\u0002').replace('MM', p2(m + 1))
      .replace('DD', p2(d.getDate())).replace(/\bD\b/, d.getDate()).replace('\u0001', MONTHS[m]).replace('\u0002', MONTHS[m].slice(0, 3));
  }
  const stamp = d => { const p2 = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
  const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } };
  const hexToRgb = (hex) => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || '#000000') || [0, '00', '00', '00']; return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255]; };
  function smoothPath(pts) {
    const f = n => n.toFixed(2);
    if (pts.length < 3) return 'M' + pts.map(p => f(p[0]) + ' ' + f(p[1])).join(' L');
    let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      d += ` Q${f(pts[i][0])} ${f(pts[i][1])} ${f(mx)} ${f(my)}`;
    }
    const l = pts[pts.length - 1];
    return d + ` L${f(l[0])} ${f(l[1])}`;
  }
  function trimCanvas(c, pad = 8) {
    const ctx = c.getContext('2d'); const { width: W, height: H } = c;
    const d = ctx.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
    const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
    o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
    return o.toDataURL('image/png');
  }
  const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const readFile = (f, as = 'arrayBuffer') => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; as === 'url' ? r.readAsDataURL(f) : r.readAsArrayBuffer(f); });
  async function sha256(bytes) {
    try { const b = await crypto.subtle.digest('SHA-256', bytes); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
    catch (e) { return 'unavailable (needs a secure https context)'; }
  }
  async function downloadBytes(bytes, name, type = 'application/pdf') {
    // Inside a Claude artifact, downloads go through the host's download capability.
    if (global.claude && typeof global.claude.use === 'function') {
      try {
        const dl = await global.claude.use('downloads');
        if (dl) { try { await dl.save({ filename: name, data: new Blob([bytes], { type }) }); } catch (e) { if (e && e.code !== 'declined') console.warn('download failed', e); } return; }
      } catch (e) { /* fall through */ }
    }
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  function wrapLines(text, width, measure) {
    const out = [];
    for (const para of String(text).split('\n')) {
      if (!para) { out.push(''); continue; }
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        const t = line + word;
        if (measure(t.trimEnd()) <= width || !line) { line = t; continue; }
        out.push(line.trimEnd()); line = word.trimStart();
        while (measure(line) > width && line.length > 1) { // break very long words
          let i = line.length; while (i > 1 && measure(line.slice(0, i)) > width) i--;
          out.push(line.slice(0, i)); line = line.slice(i);
        }
      }
      out.push(line.trimEnd());
    }
    return out;
  }

  /* ------------------------------------------------------------------ editor */
  class Editor {
    constructor(root, opts = {}) {
      this.opts = opts;
      this.pdfjs = opts.pdfjsLib || global.pdfjsLib;
      this.PDFLib = opts.PDFLib || global.PDFLib;
      if (!this.pdfjs || !this.PDFLib) throw new Error('PDFSignEditor needs pdf.js (pdfjsLib) and pdf-lib (PDFLib).');
      this.root = root;
      this.sources = []; this.pages = []; this.items = [];
      this.roles = [{ id: 'r1', name: 'Signer 1', color: COLORS[0] }];
      this.activeRole = 'r1'; this.tool = 'select'; this.sel = null; this.editingId = null;
      this.zoom = 1; this.mode = 'prepare'; this.tab = 'props';
      this.undoStack = []; this.redoStack = []; this.audit = [];
      this.docName = 'document.pdf'; this.docId = uuid(); this.docHash = '';
      this.signers = {}; this.signOrder = []; this.signRoleId = null;
      this.pen = { color: '#1d3fb8', w: 2 };
      this.dateFmt = (navigator.language || 'en-US') === 'en-US' ? 'MM/DD/YYYY' : 'DD/MM/YYYY';
      this.user = opts.userName || 'Sender';
      this.pageEls = new Map(); this.pagesSig = '';
      this.api = opts.apiBase != null ? opts.apiBase : '';
      this.server = null; this.remote = null;
      this.build();
      this.renderAll();
      this.initServer();
    }

    /* ---------- shell ---------- */
    build() {
      const r = this.root; r.innerHTML = ''; r.classList.add('pse', 'pse-mode-prepare');
      const B = (cls, iconName, label, onClick, title) => h('button', { class: 'pse-btn ' + cls, title: title || label, onclick: onClick, html: (iconName ? icon(iconName) : '') + (label ? `<span>${label}</span>` : '') });
      this.$file = h('input', { type: 'file', accept: 'application/pdf,.pdf', style: { display: 'none' }, onchange: e => { const f = e.target.files[0]; if (f) (this._appendNext ? this.appendPdf(f) : this.loadPdf(f, f.name)); this._appendNext = false; e.target.value = ''; } });
      this.$docname = h('button', { class: 'pse-docname', title: 'Rename document', onclick: () => this.rename() });
      this.$modeTabs = h('div', { class: 'pse-mode hide-sm' },
        h('button', { onclick: () => this.mode === 'sign' && this.exitSigning() }, 'Edit & prepare'),
        h('button', { onclick: () => this.mode !== 'sign' && this.openStartSigning() }, 'Sign'));
      this.$undo = B('ghost icon', 'undo', '', () => this.undo(), 'Undo (Ctrl+Z)');
      this.$redo = B('ghost icon', 'redo', '', () => this.redo(), 'Redo (Ctrl+Shift+Z)');
      this.$zoomLbl = h('span', null, '100%');
      const zoom = h('div', { class: 'pse-zoom hide-sm' }, B('ghost icon', 'minus', '', () => this.setZoom(this.zoom / 1.15), 'Zoom out'), this.$zoomLbl,
        B('ghost icon', 'plus', '', () => this.setZoom(this.zoom * 1.15), 'Zoom in'), B('ghost icon', 'fit', '', () => this.fitWidth(), 'Fit width'));
      this.$tplBtn = B('hide-sm', 'template', 'Templates', () => this.openTemplates());
      this.$sentBtn = B('hide-sm', 'mail', 'Sent', () => this.openSent(), 'Documents you sent for signature');
      this.$dlBtn = B('', 'download', 'Download', e => this.toggleMenu(e, this.downloadMenu()));
      this.$primary = h('button', { class: 'pse-btn primary', onclick: () => this.mode === 'sign' ? this.finishSigner() : this.openStartSigning() });
      const top = h('div', { class: 'pse-top' },
        h('div', { class: 'pse-brand', html: `<div class="pse-brand-mark">${icon('sig')}</div><span>${this.opts.brand || 'PDFE'}</span>` }),
        this.$docname, this.$modeTabs, h('div', { class: 'pse-spacer' }),
        this.$undo, this.$redo, h('div', { class: 'pse-sep hide-sm' }), zoom, h('div', { class: 'pse-sep hide-sm' }),
        this.$sentBtn, this.$tplBtn, h('div', { class: 'pse-menu-wrap' }, this.$dlBtn), this.$primary);
      this.$left = h('div', { class: 'pse-left' });
      this.$pages = h('div', { class: 'pse-pages' });
      this.$main = h('div', { class: 'pse-main' }, this.$pages);
      this.$tabs = h('div', { class: 'pse-tabs' });
      this.$pane = h('div', { class: 'pse-pane' });
      this.$right = h('div', { class: 'pse-right' }, this.$tabs, this.$pane);
      this.$signbar = h('div', { class: 'pse-signbar', style: { display: 'none' } });
      this.$toasts = h('div', { class: 'pse-toasts' });
      r.append(top, h('div', { class: 'pse-body' }, this.$left, this.$main, this.$right), this.$signbar, this.$toasts, this.$file);

      this.io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && this.renderCanvas(e.target.dataset.id)), { root: this.$main, rootMargin: '900px 0px' });
      // drag & drop: PDF files onto the editor, tools onto pages
      this.$main.addEventListener('dragover', e => { e.preventDefault(); this.$pages.classList.add('drop'); });
      this.$main.addEventListener('dragleave', e => { if (!this.$main.contains(e.relatedTarget)) this.$pages.classList.remove('drop'); });
      this.$main.addEventListener('drop', e => this.onDrop(e));
      this.$main.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.setZoom(this.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); } }, { passive: false });
      this._onKey = e => this.onKey(e);
      document.addEventListener('keydown', this._onKey);
      this._onDocDown = e => { if (this.$menu && !this.$menu.contains(e.target) && !e.target.closest('.pse-menu-wrap')) this.closeMenu(); };
      document.addEventListener('pointerdown', this._onDocDown);
      this._onResize = () => { if (this._autoFit) this.fitWidth(true); };
      global.addEventListener('resize', this._onResize);
    }
    destroy() { document.removeEventListener('keydown', this._onKey); document.removeEventListener('pointerdown', this._onDocDown); global.removeEventListener('resize', this._onResize); this.io.disconnect(); this.root.innerHTML = ''; }

    renderAll() { this.renderTop(); this.renderLeft(); this.renderPages(); this.renderRight(); this.renderSignbar(); }

    renderTop() {
      const signing = this.mode === 'sign';
      this.root.classList.toggle('pse-mode-sign', signing); this.root.classList.toggle('pse-mode-prepare', !signing);
      this.$docname.textContent = this.pages.length ? this.docName : 'No document';
      const [a, b] = this.$modeTabs.children; a.classList.toggle('on', !signing); b.classList.toggle('on', signing);
      this.$undo.disabled = signing || !this.undoStack.length; this.$redo.disabled = signing || !this.redoStack.length;
      this.$zoomLbl.textContent = Math.round(this.zoom * 100) + '%';
      this.$tplBtn.disabled = signing; this.$dlBtn.disabled = !this.pages.length;
      this.$primary.disabled = !this.pages.length;
      this.$primary.innerHTML = signing ? icon('check2') + '<span>Finish</span>' : icon('sig') + `<span>${this.server ? 'Send for signature' : 'Sign document'}</span>`;
      this.$sentBtn.style.display = this.server && !this.remote ? '' : 'none';
      if (this.remote) {
        [this.$modeTabs, this.$undo, this.$redo, this.$tplBtn, this.$dlBtn].forEach(el => { el.style.display = 'none'; });
        this.root.querySelectorAll('.pse-top .pse-sep').forEach(el => { el.style.display = 'none'; });
        const can = this.remote.info && this.remote.info.canSign && this.mode === 'sign' && this.signRoleId !== '__none';
        this.$primary.style.display = can ? '' : 'none';
        this.$docname.textContent = this.remote.info ? this.remote.info.envelope.title : 'Document';
      }
    }

    /* ---------- left: tools ---------- */
    renderLeft() {
      const L = this.$left; L.innerHTML = '';
      if (this.mode === 'sign' && this.remote) { this.renderRemoteLeft(L); return; }
      if (this.mode === 'sign') {
        L.append(h('div', { class: 'pse-h' }, 'Signing'),
          h('p', { class: 'pse-empty-note' }, 'Click the highlighted fields to fill them in. Fields for other signers are dimmed until it is their turn.'),
          h('div', { class: 'pse-h' }, 'Signers'),
          ...this.signOrder.map((rid, i) => { const ro = this.role(rid), s = this.signers[rid] || {};
            const st = s.completedAt ? '✓ Signed' : rid === this.signRoleId ? 'Signing now' : 'Waiting';
            return h('div', { class: 'pse-role', style: { '--rc': ro.color, marginBottom: '6px' } }, h('span', { class: 'n' }, i + 1), h('span', { class: 'pse-dot' }),
              h('div', { style: { flex: 1, minWidth: 0, padding: '4px 0' } }, h('div', { style: { fontWeight: 600, fontSize: '13px' } }, s.name || ro.name), h('div', { style: { fontSize: '11.5px', color: 'var(--ink3)' } }, `${ro.name} · ${st}`)));
          }),
          h('button', { class: 'pse-btn', style: { width: '100%', marginTop: '12px', justifyContent: 'center' }, onclick: () => this.exitSigning() }, 'Back to editing'));
        return;
      }
      const role = this.role(this.activeRole) || this.roles[0];
      const sel = h('select', { onchange: e => { this.activeRole = e.target.value; this.renderLeft(); }, title: 'Fields you add will be filled by this signer' },
        this.roles.map(r => h('option', { value: r.id, selected: r.id === role.id }, r.name)));
      const toolBtn = ([t, label, icn]) => {
        const b = h('button', { class: 'pse-tool' + (this.tool === t ? ' on' : ''), draggable: !DEF[t].drag && !DEF[t].draw ? 'true' : null, title: label,
          onclick: () => this.setTool(this.tool === t ? 'select' : t),
          ondragstart: e => { e.dataTransfer.setData('text/x-pse-tool', t); e.dataTransfer.effectAllowed = 'copy'; } });
        b.innerHTML = icon(icn) + `<span>${label}</span>`; return b;
      };
      L.append(
        h('div', { class: 'pse-h' }, 'Fields for signers'),
        h('div', { class: 'pse-rolepick', style: { '--rc': role.color } }, h('span', { class: 'pse-dot' }), sel,
          h('button', { class: 'pse-btn ghost sm icon', title: 'Add signer role', html: icon('plus'), onclick: () => { this.addRole(); } })),
        h('div', { class: 'pse-tools fields', style: { '--rc': role.color } }, FIELDS.map(toolBtn)),
        h('div', { class: 'pse-h' }, 'Edit & annotate'),
        h('div', { class: 'pse-tools' }, ANNOS.map(toolBtn)));
      if (['pen', 'highlight', 'rect'].includes(this.tool)) {
        const cols = this.tool === 'highlight' ? ['#ffe14d', '#7ef0a5', '#7cd4ff', '#ff9ccf'] : ['#111111', '#1d3fb8', '#d6334a', '#1f9d6b'];
        const key = this.tool === 'highlight' ? 'hl' : 'color';
        if (!cols.includes(this.pen[key])) this.pen[key] = cols[0];
        L.append(h('div', { class: 'pse-penopts' }, cols.map(c => h('button', { class: 'pse-swatch' + (this.pen[key] === c ? ' on' : ''), style: { background: c }, title: c, onclick: () => { this.pen[key] = c; this.renderLeft(); } })),
          this.tool !== 'highlight' ? h('select', { class: 'pse-input', style: { width: '74px', height: '28px', marginLeft: 'auto' }, onchange: e => { this.pen.w = +e.target.value; } },
            [1, 2, 3, 5].map(w => h('option', { value: w, selected: this.pen.w === w }, w + ' pt'))) : null));
      }
      L.append(h('p', { class: 'pse-hint' }, this.tool === 'select' ? 'Pick a tool, then click on the page. You can also drag tools straight onto the page.' :
        DEF[this.tool].drag ? 'Drag on the page to draw the area.' : DEF[this.tool].draw ? 'Draw freehand on the page. Press Esc when done.' : 'Click on the page to place it. Esc to cancel.'));
    }
    setTool(t) {
      this.tool = t; this.editingId = null;
      this.$pages.classList.toggle('placing', t !== 'select' && !DEF[t]?.draw);
      this.$pages.classList.toggle('drawing', !!DEF[t]?.draw || !!DEF[t]?.drag);
      this.renderLeft();
    }

    /* ---------- pages ---------- */
    dims(p) { const t = (p.baseRot + p.rot) % 360; return t % 180 ? [p.ch, p.cw] : [p.cw, p.ch]; }
    pageById(id) { return this.pages.find(p => p.id === id); }
    item(id) { return this.items.find(i => i.id === id); }
    role(id) { return this.roles.find(r => r.id === id); }
    nodeOf(id) { return this.$pages.querySelector(`.pse-item[data-id="${id}"]`); }

    renderPages() {
      const sig = this.pages.map(p => p.id + ':' + p.rot).join('|');
      if (!this.pages.length) {
        this.pagesSig = ''; this.pageEls.clear(); this.$pages.innerHTML = ''; this.$pages.append(this.emptyState()); return;
      }
      if (sig !== this.pagesSig) {
        this.pagesSig = sig; this.$pages.innerHTML = ''; this.io.disconnect(); this.pageEls.clear();
        this.pages.forEach((p, i) => {
          const el = h('div', { class: 'pse-page', 'data-id': p.id });
          const cv = h('canvas'); const layer = h('div', { class: 'pse-layer' });
          el.append(cv, layer, h('div', { class: 'pse-pnum' }, `Page ${i + 1} of ${this.pages.length}`));
          layer.addEventListener('pointerdown', e => this.onLayerDown(e, p.id));
          layer.addEventListener('dblclick', e => this.onLayerDbl(e));
          this.$pages.append(el);
          this.pageEls.set(p.id, { el, cv, layer, key: null });
          this.io.observe(el);
        });
      }
      this.sizePages();
      this.renderLayers();
    }
    sizePages() {
      for (const p of this.pages) {
        const pe = this.pageEls.get(p.id); if (!pe) continue;
        const [dw, dh] = this.dims(p);
        pe.el.style.width = dw * this.zoom + 'px'; pe.el.style.height = dh * this.zoom + 'px'; pe.el.style.setProperty('--s', this.zoom);
      }
    }
    async renderCanvas(pid) {
      const pe = this.pageEls.get(pid), p = this.pageById(pid); if (!pe || !p) return;
      const key = this.zoom + '|' + p.rot; if (pe.key === key) return; pe.key = key;
      const dpr = Math.min(global.devicePixelRatio || 1, 2.5);
      const [dw, dh] = this.dims(p);
      if (p.src < 0) { const cv = pe.cv; cv.width = Math.round(dw * this.zoom * dpr); cv.height = Math.round(dh * this.zoom * dpr); const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); return; }
      try {
        const page = await this.sources[p.src].doc.getPage(p.index + 1);
        if (pe.key !== key) return;
        const vp = page.getViewport({ scale: this.zoom * dpr, rotation: (p.baseRot + p.rot) % 360 });
        const off = document.createElement('canvas'); off.width = Math.floor(vp.width); off.height = Math.floor(vp.height);
        if (pe.task) try { pe.task.cancel(); } catch (e) { /* ignore */ }
        const task = page.render({ canvas: off, canvasContext: off.getContext('2d'), viewport: vp }); pe.task = task;
        await task.promise;
        if (pe.key !== key) return;
        pe.cv.width = off.width; pe.cv.height = off.height; pe.cv.getContext('2d').drawImage(off, 0, 0);
      } catch (e) { if (e && e.name !== 'RenderingCancelledException') console.warn(e); if (pe.key === key) pe.key = null; }
    }
    renderVisible() {
      const mr = this.$main.getBoundingClientRect();
      for (const [pid, pe] of this.pageEls) { const r = pe.el.getBoundingClientRect(); if (r.bottom > mr.top - 900 && r.top < mr.bottom + 900) this.renderCanvas(pid); }
    }
    setZoom(z, keepFit) {
      z = clamp(z, 0.25, 4); if (Math.abs(z - this.zoom) < 0.001) return;
      if (!keepFit) this._autoFit = false;
      const m = this.$main, cy = (m.scrollTop + m.clientHeight / 2) / (m.scrollHeight || 1), cx = (m.scrollLeft + m.clientWidth / 2) / (m.scrollWidth || 1);
      this.zoom = z; this.sizePages(); this.renderTop();
      m.scrollTop = cy * m.scrollHeight - m.clientHeight / 2; m.scrollLeft = cx * m.scrollWidth - m.clientWidth / 2;
      this.renderLayers();
      clearTimeout(this._zt); this._zt = setTimeout(() => this.renderVisible(), 140);
    }
    fitWidth(auto) {
      if (!this.pages.length) return;
      const maxW = Math.max(...this.pages.map(p => this.dims(p)[0]));
      this._autoFit = true;
      this.setZoom(clamp((this.$main.clientWidth - 64) / maxW, 0.3, 1.5), true);
      if (!auto) this._autoFit = true;
    }

    emptyState() {
      const box = h('div', { class: 'pse-emptystate' },
        h('div', { class: 'big', html: icon('upload') }),
        h('h2', null, 'Drop a PDF here to get started'),
        h('p', null, 'Edit, add fillable fields, sign and send — all in your browser. Your file never leaves this device.'),
        h('div', { class: 'acts' },
          h('button', { class: 'pse-btn primary', html: icon('file') + '<span>Upload PDF</span>', onclick: () => this.$file.click() }),
          h('button', { class: 'pse-btn', html: icon('sparkle') + '<span>Try a sample contract</span>', onclick: () => this.loadSample() })),
        h('div', { class: 'pse-feats' }, ['Signature & initials', 'Fillable fields', 'Multiple signers & order', 'Text, images & drawing', 'Whiteout & highlight', 'Templates', 'Merge, rotate & reorder pages', 'Audit trail', 'Fillable PDF export'].map(t => h('span', null, t))));
      return box;
    }

    /* ---------- items ---------- */
    renderLayers() {
      for (const [pid, pe] of this.pageEls) {
        pe.layer.innerHTML = '';
        for (const it of this.items) if (it.pageId === pid) pe.layer.append(this.itemEl(it));
      }
      if (this.editingId) { const n = this.nodeOf(this.editingId); const ta = n && n.querySelector('textarea'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } }
    }
    updateItem(it) { const n = this.nodeOf(it.id); if (n) n.replaceWith(this.itemEl(it)); }
    pos(el, it) { el.style.left = it.x * 100 + '%'; el.style.top = it.y * 100 + '%'; el.style.width = it.w * 100 + '%'; el.style.height = it.h * 100 + '%'; }
    fs(pt) { return `calc(var(--s) * ${pt}px)`; }
    boxPt(it) { const [dw, dh] = this.dims(this.pageById(it.pageId)); return [it.w * dw, it.h * dh]; }
    filled(it) { return it.type === 'checkbox' ? !!it.value : !!(it.value && String(it.value).trim()); }
    vkey(it) { return it.type === 'email' ? 'email' : it.type === 'text' ? (it.validation || 'none') : 'none'; }
    valid(it) { const v = VALIDATORS[this.vkey(it)]; return !v || !v.re || !this.filled(it) || v.re.test(String(it.value).trim()); }

    itemEl(it) {
      const field = isField(it.type), signing = this.mode === 'sign';
      const role = field ? (this.role(it.roleId) || this.roles[0]) : null;
      const el = h('div', { class: `pse-item t-${it.type}${field ? ' is-field' : ''}${this.sel === it.id && !signing ? ' sel' : ''}`, 'data-id': it.id });
      this.pos(el, it);
      if (role) el.style.setProperty('--rc', role.color);
      if (field && !this.filled(it)) el.classList.add('empty');
      const active = signing && field && it.roleId === this.signRoleId;
      if (signing && field) { el.classList.add(active ? 'active' : 'inactive'); if (active && it._invalid) el.classList.add('invalid'); }
      const d = DEF[it.type];
      const ph = (txt) => h('div', { class: 'pse-ph', html: (it.type === 'checkbox' ? '' : icon(d.icon)) + (it.type === 'checkbox' ? '' : `<span>${txt}</span>`) + (it.required && !signing && it.type !== 'checkbox' ? '<span class="req">*</span>' : '') + (!signing && it.h * this.boxPt(it)[1] / it.h > 20 && it.type !== 'checkbox' && this.roles.length > 1 ? `<span class="who">${role.name}</span>` : '') });
      const fsz = this.fs(it.fontSize || 11);
      switch (it.type) {
        case 'signature': case 'initials':
          if (it.value) el.append(h('img', { src: it.value, alt: it.type }));
          else el.append(ph(active ? (it.type === 'signature' ? 'Click to sign' : 'Initial') : it.label || d.label));
          break;
        case 'text': case 'name': case 'email': case 'date': {
          if (active && it.type !== 'date') {
            const inp = h('input', { class: 'pse-in', value: it.value || '', placeholder: it.label || d.label, style: { fontSize: fsz }, 'aria-label': it.label || d.label,
              oninput: e => { it.value = e.target.value; it._invalid = false; el.classList.toggle('empty', !this.filled(it)); el.classList.remove('invalid'); this.renderSignbar(); },
              onchange: () => this.logFill(it) });
            if (it.type === 'email') inp.type = 'email';
            el.append(inp);
          } else if (it.value) el.append(h('div', { class: 'pse-val', style: { fontSize: fsz } }, it.value));
          else el.append(ph(it.label || d.label));
          break;
        }
        case 'dropdown':
          if (active) {
            const s = h('select', { class: 'pse-in', style: { fontSize: fsz }, onchange: e => { it.value = e.target.value; el.classList.toggle('empty', !this.filled(it)); this.renderSignbar(); this.logFill(it); } },
              h('option', { value: '' }, '— ' + (it.label || 'Select') + ' —'), (it.options || []).map(o => h('option', { value: o, selected: o === it.value }, o)));
            el.append(s);
          } else if (it.value) el.append(h('div', { class: 'pse-val', style: { fontSize: fsz } }, it.value));
          else el.append(ph((it.label || d.label) + ' ▾'));
          break;
        case 'checkbox':
          el.append(it.value ? h('div', { class: 'pse-cb', html: `<svg viewBox="0 0 24 24" fill="none" stroke="#111" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="${'M4 12.5l5 5L20 6.5'}"/></svg>` }) : ph(''));
          break;
        case 'atext':
          if (this.editingId === it.id && !signing) {
            const ta = h('textarea', { value: it.text || '', spellcheck: 'true', style: { fontSize: this.fs(it.fontSize), color: it.color, fontWeight: it.bold ? '700' : '400' },
              oninput: e => { if (!this._typed) { this.snapshot(); this._typed = true; } it.text = e.target.value; this.autoGrow(it, e.target, el); },
              onblur: () => { this._typed = false; this.editingId = null; if (!String(it.text || '').trim()) this.removeItem(it.id, true); else this.updateItem(it); this.renderRight(); } });
            el.append(ta);
          } else el.append(h('div', { class: 'pse-txt', style: { fontSize: this.fs(it.fontSize), color: it.color, fontWeight: it.bold ? '700' : '400' } }, it.text || ''));
          break;
        case 'mysig': case 'image': if (it.src) el.append(h('img', { src: it.src, alt: '' })); break;
        case 'check': case 'cross':
          el.innerHTML += `<svg viewBox="0 0 24 24" fill="none" stroke="${it.color || '#111'}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="${it.type === 'check' ? 'M4 12.5l5 5L20 6.5' : 'M5 5l14 14M19 5L5 19'}"/></svg>`; break;
        case 'highlight': el.style.background = it.color || '#ffe14d'; el.style.opacity = '.45'; break;
        case 'rect': el.style.boxShadow = `inset 0 0 0 calc(var(--s) * ${it.sw || 1.5}px) ${it.color || '#111'}`; break;
        case 'pen': {
          const [bw, bh] = this.boxPt(it);
          const d2 = smoothPath(it.points.map(([x, y]) => [x * bw, y * bh]));
          el.innerHTML = `<svg viewBox="0 0 ${bw.toFixed(2)} ${bh.toFixed(2)}" preserveAspectRatio="none"><path d="${d2}" fill="none" stroke="${it.color}" stroke-width="${it.sw}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
          break;
        }
        case 'stamp': {
          const [, bh] = this.boxPt(it);
          el.append(h('div', { class: 'pse-stamp', style: { color: it.color, fontSize: this.fs(bh * 0.42), border: `calc(var(--s) * 2px) solid ${it.color}`, borderRadius: 'calc(var(--s) * 4px)' } }, it.text));
          break;
        }
      }
      if (active && it.required && !this.filled(it) && this._flagId === it.id) el.append(h('div', { class: 'pse-flag' }, it.type === 'signature' ? 'Sign' : it.type === 'initials' ? 'Initial' : 'Fill'));
      if (!signing && this.sel === it.id) el.append(h('div', { class: 'rs', title: 'Resize' }));
      return el;
    }
    autoGrow(it, ta, el) {
      const pe = this.pageEls.get(it.pageId); if (!pe) return;
      const H = pe.el.clientHeight; ta.style.height = '0px'; const need = ta.scrollHeight; ta.style.height = '';
      const nh = Math.min((need + 2) / H, 1 - it.y);
      if (Math.abs(nh - it.h) > 0.001) { it.h = Math.max(nh, 10 / this.dims(this.pageById(it.pageId))[1]); this.pos(el, it); }
    }

    /* ---------- pointer interactions ---------- */
    frac(e, pid) { const r = this.pageEls.get(pid).el.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r]; }
    onLayerDown(e, pid) {
      if (e.button !== 0) return;
      const node = e.target.closest('.pse-item');
      if (this.mode === 'sign') { if (node) this.onSignClick(node.dataset.id, e); return; }
      const [fx, fy, r] = this.frac(e, pid);
      if (this.tool !== 'select') { e.preventDefault(); return this.startTool(this.tool, pid, fx, fy, e, r); }
      if (!node) { if (this.sel) this.select(null); return; }
      const it = this.item(node.dataset.id);
      if (this.editingId === it.id) return;
      if (e.target.closest('input,select,textarea')) return;
      e.preventDefault();
      if (this.sel !== it.id) this.select(it.id);
      this.startDrag(it, e, r, e.target.classList.contains('rs'));
    }
    onLayerDbl(e) {
      if (this.mode === 'sign') return;
      const node = e.target.closest('.pse-item'); if (!node) return;
      const it = this.item(node.dataset.id);
      if (it.type === 'atext') { this.editingId = it.id; this.updateItem(it); const ta = this.nodeOf(it.id).querySelector('textarea'); ta && ta.focus(); }
      else if (it.type === 'mysig') this.resign(it);
      else if (it.type === 'stamp') { this.tab = 'props'; this.renderRight(); const i = this.$pane.querySelector('input'); i && i.focus(); }
    }
    startDrag(it, e, r, resize) {
      const sx = e.clientX, sy = e.clientY, o = { x: it.x, y: it.y, w: it.w, h: it.h }; let moved = false;
      const [dw, dh] = this.dims(this.pageById(it.pageId));
      const move = ev => {
        if (!moved && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 3) return;
        if (!moved) { this.snapshot(); moved = true; }
        const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
        if (resize) {
          it.w = clamp(o.w + dx, 6 / dw, 1 - o.x); it.h = clamp(o.h + dy, 6 / dh, 1 - o.y);
          if (SQUARE.has(it.type)) { const s = Math.min(it.w * dw, it.h * dh, (1 - o.x) * dw, (1 - o.y) * dh); it.w = s / dw; it.h = s / dh; }
          if ((it.type === 'mysig' || it.type === 'image') && it.ar && !ev.shiftKey) { it.h = Math.min(it.w * dw / it.ar / dh, 1 - o.y); it.w = it.h * dh * it.ar / dw; }
        } else { it.x = clamp(o.x + dx, 0, 1 - it.w); it.y = clamp(o.y + dy, 0, 1 - it.h); }
        const n = this.nodeOf(it.id);
        if (n) { if (resize && (it.type === 'pen' || it.type === 'stamp')) n.replaceWith(this.itemEl(it)); else this.pos(n, it); }
      };
      const up = () => { global.removeEventListener('pointermove', move); global.removeEventListener('pointerup', up); if (moved) this.renderRight(); };
      global.addEventListener('pointermove', move); global.addEventListener('pointerup', up);
    }
    startTool(t, pid, fx, fy, e, r) {
      const d = DEF[t]; const [dw, dh] = this.dims(this.pageById(pid));
      if (d.drag) {
        this.snapshot();
        const it = { id: uid(), type: t, pageId: pid, x: fx, y: fy, w: 0, h: 0, color: t === 'highlight' ? this.pen.hl || '#ffe14d' : t === 'rect' ? this.pen.color : undefined, sw: t === 'rect' ? this.pen.w : undefined };
        this.items.push(it); const layer = this.pageEls.get(pid).layer; let node = this.itemEl(it); layer.append(node);
        const move = ev => { const x = clamp((ev.clientX - r.left) / r.width, 0, 1), y = clamp((ev.clientY - r.top) / r.height, 0, 1);
          it.x = Math.min(fx, x); it.y = Math.min(fy, y); it.w = Math.abs(x - fx); it.h = Math.abs(y - fy); this.pos(node, it); };
        const up = () => { global.removeEventListener('pointermove', move); global.removeEventListener('pointerup', up);
          if (it.w * r.width < 5 || it.h * r.height < 5) { // treat as a click: default-size box
            const w = (t === 'highlight' ? 120 : 140) / dw, hh = (t === 'highlight' ? 14 : 60) / dh;
            Object.assign(it, { x: clamp(fx - w / 2, 0, 1 - w), y: clamp(fy - hh / 2, 0, 1 - hh), w, h: hh });
          }
          this.select(it.id);
        };
        global.addEventListener('pointermove', move); global.addEventListener('pointerup', up);
        return;
      }
      if (d.draw) {
        const pts = [[fx, fy]]; const layer = this.pageEls.get(pid).layer;
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', `0 0 ${dw} ${dh}`); svg.setAttribute('preserveAspectRatio', 'none');
        Object.assign(svg.style, { position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' });
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('fill', 'none'); path.setAttribute('stroke', this.pen.color); path.setAttribute('stroke-width', this.pen.w); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
        svg.append(path); layer.append(svg);
        try { e.target.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
        const move = ev => { pts.push([clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1)]); path.setAttribute('d', smoothPath(pts.map(([x, y]) => [x * dw, y * dh]))); };
        const up = () => {
          global.removeEventListener('pointermove', move); global.removeEventListener('pointerup', up); svg.remove();
          if (pts.length === 1) pts.push([fx + 0.5 / dw, fy + 0.5 / dh]);
          const pad = (this.pen.w / 2 + 1);
          let x0 = Math.min(...pts.map(p => p[0])) - pad / dw, x1 = Math.max(...pts.map(p => p[0])) + pad / dw;
          let y0 = Math.min(...pts.map(p => p[1])) - pad / dh, y1 = Math.max(...pts.map(p => p[1])) + pad / dh;
          x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(1, x1); y1 = Math.min(1, y1);
          const w = x1 - x0, hh = y1 - y0;
          this.snapshot();
          this.items.push({ id: uid(), type: 'pen', pageId: pid, x: x0, y: y0, w, h: hh, color: this.pen.color, sw: this.pen.w, points: pts.map(([x, y]) => [(x - x0) / w, (y - y0) / hh]) });
          this.renderLayers(); this.renderTop();
        };
        global.addEventListener('pointermove', move); global.addEventListener('pointerup', up);
        return;
      }
      this.place(t, pid, fx, fy);
    }
    place(t, pid, fx, fy) {
      const p = this.pageById(pid); const [dw, dh] = this.dims(p); const d = DEF[t];
      const w = d.w / dw, hh = d.h / dh;
      const it = { id: uid(), type: t, pageId: pid, x: clamp(fx - w / 2, 0, 1 - w), y: clamp(fy - hh / 2, 0, 1 - hh), w, h: hh };
      if (isField(t)) Object.assign(it, { roleId: this.activeRole, label: d.label, required: t !== 'checkbox', fontSize: 11, value: '' });
      if (t === 'text') it.validation = 'none';
      if (t === 'dropdown') it.options = ['Option 1', 'Option 2', 'Option 3'];
      if (t === 'date') it.dateFormat = this.dateFmt;
      if (t === 'atext') Object.assign(it, { text: '', fontSize: 12, color: '#111111', bold: false, h: 12 * 1.25 / dh + 2 / dh });
      if (t === 'stamp') Object.assign(it, { text: 'Approved', color: '#1f9d6b' });
      if (t === 'check' || t === 'cross') it.color = '#111111';
      this.snapshot(); this.items.push(it); this.tool = 'select'; this.setTool('select');
      if (t === 'atext') this.editingId = it.id;
      this.select(it.id);
      if (t === 'mysig') this.resign(it, true);
      if (t === 'image') this.pickImage().then(async src => {
        if (!src) return this.removeItem(it.id, true);
        const img = await loadImg(src); it.src = src; it.ar = img.width / img.height;
        it.h = Math.min(it.w * dw / it.ar / dh, 1 - it.y); it.w = it.h * dh * it.ar / dw; this.updateItem(it);
      });
      return it;
    }
    async resign(it, isNew) {
      const src = await this.openSigPad({ kind: 'signature', name: this.user === 'Sender' ? '' : this.user, saved: true });
      if (!src) { if (isNew) this.removeItem(it.id, true); return; }
      const img = await loadImg(src); const [dw, dh] = this.dims(this.pageById(it.pageId));
      if (!isNew) this.snapshot();
      it.src = src; it.ar = img.width / img.height; it.h = Math.min(it.w * dw / it.ar / dh, 1 - it.y); it.w = it.h * dh * it.ar / dw;
      this.updateItem(it);
    }
    pickImage() {
      return new Promise(res => {
        const inp = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
        let done = false;
        inp.onchange = async () => {
          done = true; const f = inp.files[0]; if (!f) return res(null);
          const url = await readFile(f, 'url'); const img = await loadImg(url);
          const s = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = h('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/png'));
        };
        global.addEventListener('focus', () => setTimeout(() => { if (!done && !inp.files.length) res(null); }, 800), { once: true });
        inp.click();
      });
    }
    onDrop(e) {
      e.preventDefault(); this.$pages.classList.remove('drop');
      const t = e.dataTransfer.getData('text/x-pse-tool');
      if (t && this.mode === 'prepare') {
        const pageEl = e.target.closest('.pse-page'); if (!pageEl) return;
        const pid = pageEl.dataset.id; const [fx, fy] = this.frac(e, pid); this.place(t, pid, fx, fy); return;
      }
      const f = [...(e.dataTransfer.files || [])].find(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
      if (f) this.pages.length ? this.askDrop(f) : this.loadPdf(f, f.name);
    }
    askDrop(f) {
      const m = this.modal('Add this PDF?', h('p', null, `“${f.name}” — append its pages to the current document, or open it on its own?`), [
        { label: 'Open separately', onClick: () => { m.close(); this.loadPdf(f, f.name); } },
        { label: 'Append pages', primary: true, onClick: () => { m.close(); this.appendPdf(f); } }], 'narrow');
    }
    select(id) {
      if (this.editingId && this.editingId !== id) this.editingId = null;
      this.sel = id; if (id) this.tab = 'props';
      this.renderLayers(); this.renderRight();
    }
    removeItem(id, silent) { if (!silent) this.snapshot(); this.items = this.items.filter(i => i.id !== id); if (this.sel === id) this.sel = null; this.renderLayers(); this.renderRight(); this.renderTop(); }
    duplicate(it) {
      this.snapshot(); const [dw, dh] = this.dims(this.pageById(it.pageId));
      const c = JSON.parse(JSON.stringify(it)); c.id = uid(); c.x = clamp(it.x + 12 / dw, 0, 1 - it.w); c.y = clamp(it.y + 12 / dh, 0, 1 - it.h);
      if (isField(c.type)) c.value = c.type === 'checkbox' ? false : (c.prefill || '');
      this.items.push(c); this.select(c.id); this.renderTop();
    }
    copyToAll(it) {
      this.snapshot(); let n = 0;
      for (const p of this.pages) if (p.id !== it.pageId) { const c = JSON.parse(JSON.stringify(it)); c.id = uid(); c.pageId = p.id; c.x = Math.min(c.x, 1 - c.w); c.y = Math.min(c.y, 1 - c.h); this.items.push(c); n++; }
      this.renderLayers(); this.renderTop(); this.toast(`Copied to ${n} other page${n === 1 ? '' : 's'}`);
    }

    /* ---------- keyboard ---------- */
    onKey(e) {
      if (!this.root.isConnected || this.root.querySelector('.pse-overlay')) return;
      const tag = (e.target.tagName || '').toLowerCase(); const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') { if (this.tool !== 'select') this.setTool('select'); else if (this.editingId) e.target.blur(); else if (this.sel) this.select(null); this.closeMenu(); return; }
      if (typing || this.mode === 'sign') return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); return; }
      const it = this.sel && this.item(this.sel); if (!it) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.removeItem(it.id); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); this.duplicate(it); return; }
      if (e.key === 'Enter' && it.type === 'atext') { e.preventDefault(); this.editingId = it.id; this.updateItem(it); const ta = this.nodeOf(it.id).querySelector('textarea'); ta && ta.focus(); return; }
      const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (arrows[e.key]) {
        e.preventDefault(); const [dw, dh] = this.dims(this.pageById(it.pageId)); const st = e.shiftKey ? 10 : 1;
        if (!this._nudging) { this.snapshot(); this._nudging = true; setTimeout(() => { this._nudging = false; }, 600); }
        it.x = clamp(it.x + arrows[e.key][0] * st / dw, 0, 1 - it.w); it.y = clamp(it.y + arrows[e.key][1] * st / dh, 0, 1 - it.h);
        const n = this.nodeOf(it.id); n && this.pos(n, it);
      }
    }

    /* ---------- undo ---------- */
    stateJSON() { return JSON.stringify({ pages: this.pages, items: this.items, roles: this.roles }); }
    snapshot() { this.undoStack.push(this.stateJSON()); if (this.undoStack.length > 80) this.undoStack.shift(); this.redoStack = []; this.renderTop(); }
    restore(s) { const o = JSON.parse(s); this.pages = o.pages; this.items = o.items; this.roles = o.roles; if (!this.role(this.activeRole)) this.activeRole = this.roles[0].id; this.sel = null; this.editingId = null; this.renderAll(); }
    undo() { if (this.mode === 'sign' || !this.undoStack.length) return; this.redoStack.push(this.stateJSON()); this.restore(this.undoStack.pop()); }
    redo() { if (this.mode === 'sign' || !this.redoStack.length) return; this.undoStack.push(this.stateJSON()); this.restore(this.redoStack.pop()); }

    /* ---------- right panel ---------- */
    renderRight() {
      const tabs = this.remote ? [['pages', 'Pages']] : this.mode === 'sign' ? [['activity', 'Activity'], ['pages', 'Pages']] : [['props', 'Properties'], ['pages', 'Pages'], ['roles', 'Signers'], ['activity', 'Activity']];
      if (!tabs.some(t => t[0] === this.tab)) this.tab = tabs[0][0];
      this.$tabs.innerHTML = '';
      tabs.forEach(([k, l]) => this.$tabs.append(h('button', { class: this.tab === k ? 'on' : '', onclick: () => { this.tab = k; this.renderRight(); } }, l)));
      const P2 = this.$pane; P2.innerHTML = '';
      if (this.tab === 'props') this.renderProps(P2);
      else if (this.tab === 'pages') this.renderThumbs(P2);
      else if (this.tab === 'roles') this.renderRoles(P2);
      else this.renderActivity(P2);
    }
    row(label, ...ctl) { return h('div', { class: 'pse-row' }, label ? h('label', null, label) : null, ...ctl); }
    bindInput(el, it, key, opts = {}) {
      el.addEventListener('focus', () => { this._editSnap = false; });
      el.addEventListener(opts.ev || 'input', e => {
        if (!this._editSnap) { this.snapshot(); this._editSnap = true; }
        let v = el.type === 'checkbox' ? el.checked : el.value;
        if (opts.num) v = clamp(parseFloat(v) || opts.min || 6, opts.min || 4, opts.max || 96);
        if (opts.map) v = opts.map(v);
        it[key] = v; this.updateItem(it);
        if (opts.after) opts.after(v);
      });
      return el;
    }
    renderProps(P2) {
      const it = this.sel && this.item(this.sel);
      if (!it) {
        const fields = this.items.filter(i => isField(i.type));
        P2.append(
          h('div', { class: 'pse-stats' },
            h('div', { class: 'pse-stat' }, h('b', null, this.pages.length), h('span', null, 'Pages')),
            h('div', { class: 'pse-stat' }, h('b', null, fields.length), h('span', null, 'Signer fields')),
            h('div', { class: 'pse-stat' }, h('b', null, this.roles.length), h('span', null, 'Signer roles')),
            h('div', { class: 'pse-stat' }, h('b', null, this.items.length - fields.length), h('span', null, 'Annotations'))),
          h('p', { class: 'pse-empty-note' }, 'Select an item on the page to edit its properties.'),
          h('div', { class: 'pse-h' }, 'Shortcuts'),
          h('div', { class: 'pse-empty-note', html: '<b>Del</b> remove · <b>Ctrl+D</b> duplicate · <b>Arrows</b> nudge (Shift ×10) · <b>Ctrl+Z / Ctrl+Shift+Z</b> undo / redo · <b>Ctrl+scroll</b> zoom · <b>Double-click</b> edit text' }));
        return;
      }
      const d = DEF[it.type]; const field = isField(it.type);
      P2.append(h('div', { class: 'pse-sel-head', html: icon(d.icon) }, h('strong', null, d.label),
        h('button', { class: 'pse-btn sm icon ghost', title: 'Duplicate (Ctrl+D)', html: icon('copy'), onclick: () => this.duplicate(it) }),
        h('button', { class: 'pse-btn sm icon ghost danger', title: 'Delete (Del)', html: icon('trash'), onclick: () => this.removeItem(it.id) })));
      if (field) {
        const rs = this.bindInput(h('select', { class: 'pse-input' }, this.roles.map(r => h('option', { value: r.id, selected: r.id === it.roleId }, r.name))), it, 'roleId', { ev: 'change' });
        P2.append(this.row('Assigned to', rs));
        P2.append(this.row(it.type === 'checkbox' ? 'Label (for your reference)' : 'Label / placeholder', this.bindInput(h('input', { class: 'pse-input', value: it.label || '' }), it, 'label')));
        P2.append(this.row(null, h('label', { class: 'pse-check' }, this.bindInput(h('input', { type: 'checkbox', checked: !!it.required }), it, 'required', { ev: 'change' }), 'Required field')));
        if (!['signature', 'initials', 'checkbox'].includes(it.type)) P2.append(this.row('Font size (pt)', this.bindInput(h('input', { class: 'pse-input', type: 'number', min: 6, max: 48, step: 0.5, value: it.fontSize || 11 }), it, 'fontSize', { num: 1, min: 6, max: 48 })));
        if (it.type === 'text') P2.append(this.row('Validation', this.bindInput(h('select', { class: 'pse-input' }, Object.entries(VALIDATORS).map(([k, v]) => h('option', { value: k, selected: (it.validation || 'none') === k }, v.label))), it, 'validation', { ev: 'change' })));
        if (it.type === 'date') P2.append(this.row('Date format', this.bindInput(h('select', { class: 'pse-input' }, DATE_FMTS.map(f => h('option', { value: f, selected: it.dateFormat === f }, `${f}  (${fmtDate(new Date(), f)})`))), it, 'dateFormat', { ev: 'change' }),
          h('div', { class: 'pse-hint', style: { marginTop: '6px' } }, 'Filled in automatically with the date the signer signs.')));
        if (it.type === 'dropdown') P2.append(this.row('Options (one per line)', this.bindInput(h('textarea', { class: 'pse-input', value: (it.options || []).join('\n') }), it, 'options', { map: v => v.split('\n').map(s => s.trim()).filter(Boolean) })));
        if (it.type === 'text' || it.type === 'name' || it.type === 'email') P2.append(this.row('Pre-filled value (optional)', this.bindInput(h('input', { class: 'pse-input', value: it.prefill || '' }), it, 'prefill', { after: v => { it.value = v; this.updateItem(it); } })));
      }
      if (it.type === 'atext') {
        P2.append(this.row('Text', this.bindInput(h('textarea', { class: 'pse-input', value: it.text || '' }), it, 'text', { after: () => { const n = this.nodeOf(it.id); } })));
        P2.append(h('div', { class: 'pse-grid2' },
          this.row('Size (pt)', this.bindInput(h('input', { class: 'pse-input', type: 'number', min: 5, max: 96, step: 0.5, value: it.fontSize }), it, 'fontSize', { num: 1, min: 5, max: 96 })),
          this.row('Colour', this.bindInput(h('input', { class: 'pse-color', type: 'color', value: it.color || '#111111' }), it, 'color'))));
        P2.append(this.row(null, h('label', { class: 'pse-check' }, this.bindInput(h('input', { type: 'checkbox', checked: !!it.bold }), it, 'bold', { ev: 'change' }), 'Bold')));
      }
      if (it.type === 'stamp') {
        P2.append(this.row('Stamp text', this.bindInput(h('input', { class: 'pse-input', value: it.text }), it, 'text')));
        P2.append(h('div', { class: 'pse-row' }, h('label', null, 'Preset'), h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '6px' } },
          [['Approved', '#1f9d6b'], ['Rejected', '#d6334a'], ['Draft', '#5b6375'], ['Confidential', '#d6334a'], ['Paid', '#2d5bff'], ['Received', '#9b51e0']].map(([t, c]) =>
            h('button', { class: 'pse-btn sm', style: { color: c }, onclick: () => { this.snapshot(); it.text = t; it.color = c; this.updateItem(it); this.renderRight(); } }, t)))));
      }
      if (['stamp', 'check', 'cross', 'rect', 'pen', 'highlight'].includes(it.type)) P2.append(this.row('Colour', this.bindInput(h('input', { class: 'pse-color', type: 'color', value: it.color || '#111111' }), it, 'color')));
      if (it.type === 'rect' || it.type === 'pen') P2.append(this.row('Line width (pt)', this.bindInput(h('input', { class: 'pse-input', type: 'number', min: 0.5, max: 20, step: 0.5, value: it.sw || 1.5 }), it, 'sw', { num: 1, min: 0.5, max: 20 })));
      if (it.type === 'mysig') P2.append(this.row(null, h('button', { class: 'pse-btn', onclick: () => this.resign(it) }, 'Change signature')));
      if (it.type === 'image') P2.append(this.row(null, h('button', { class: 'pse-btn', onclick: async () => { const s = await this.pickImage(); if (s) { this.snapshot(); it.src = s; const img = await loadImg(s); it.ar = img.width / img.height; this.updateItem(it); } } }, 'Replace image')));
      if (this.pages.length > 1) P2.append(this.row(null, h('button', { class: 'pse-btn', html: icon('pages') + '<span>Copy to all pages</span>', onclick: () => this.copyToAll(it) })));
      const [bw, bh] = this.boxPt(it);
      P2.append(h('div', { class: 'pse-hint' }, `Page ${this.pages.findIndex(p => p.id === it.pageId) + 1} · ${Math.round(bw)} × ${Math.round(bh)} pt`));
    }
    renderThumbs(P2) {
      if (!this.pages.length) { P2.append(h('p', { class: 'pse-empty-note' }, 'No document loaded.')); return; }
      const list = h('div', { class: 'pse-thumbs' }); const signing = this.mode === 'sign';
      this.pages.forEach((p, i) => {
        const cv = h('canvas', { title: 'Go to page', onclick: () => this.pageEls.get(p.id).el.scrollIntoView({ behavior: 'smooth', block: 'start' }) });
        const n = this.items.filter(x => x.pageId === p.id).length;
        list.append(h('div', { class: 'pse-thumb' }, cv, h('div', { class: 'pse-thumb-meta' }, h('b', null, `Page ${i + 1}`),
          h('div', { class: 'pse-hint', style: { margin: '0 0 6px' } }, n ? `${n} item${n > 1 ? 's' : ''}` : 'No items'),
          signing ? null : h('div', { class: 'pse-thumb-acts' },
            h('button', { class: 'pse-btn sm icon', title: 'Rotate 90°', html: icon('rotate'), onclick: () => this.rotatePage(p.id) }),
            h('button', { class: 'pse-btn sm icon', title: 'Move up', disabled: i === 0, html: icon('up'), onclick: () => this.movePage(i, -1) }),
            h('button', { class: 'pse-btn sm icon', title: 'Move down', disabled: i === this.pages.length - 1, html: icon('down'), onclick: () => this.movePage(i, 1) }),
            h('button', { class: 'pse-btn sm icon danger', title: 'Delete page', disabled: this.pages.length === 1, html: icon('trash'), onclick: () => this.deletePage(p.id) })))));
        this.thumb(p, cv);
      });
      P2.append(list);
      if (!signing) P2.append(h('div', { style: { display: 'flex', gap: '8px', marginTop: '14px', flexWrap: 'wrap' } },
        h('button', { class: 'pse-btn sm', html: icon('plus') + '<span>Merge PDF</span>', onclick: () => { this._appendNext = true; this.$file.click(); } }),
        h('button', { class: 'pse-btn sm', html: icon('blank') + '<span>Blank page</span>', onclick: () => this.addBlank() })));
    }
    async thumb(p, cv) {
      const [dw, dh] = this.dims(p); const s = 168 / dw; cv.width = 168; cv.height = Math.round(dh * s);
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      if (p.src < 0) return;
      try { const page = await this.sources[p.src].doc.getPage(p.index + 1); await page.render({ canvas: cv, canvasContext: ctx, viewport: page.getViewport({ scale: s, rotation: (p.baseRot + p.rot) % 360 }) }).promise; } catch (e) { /* ignore */ }
    }
    rotatePage(pid) {
      this.snapshot(); const p = this.pageById(pid); p.rot = (p.rot + 90) % 360;
      const [nw, nh] = this.dims(p);
      for (const it of this.items) if (it.pageId === pid) {
        const { x, y, w, h: hh } = it;
        if (['pen', 'highlight', 'whiteout', 'rect'].includes(it.type)) { // shapes rotate with the page
          Object.assign(it, { x: 1 - y - hh, y: x, w: hh, h: w });
          if (it.points) it.points = it.points.map(([px, py]) => [1 - py, px]);
        } else { // text, fields, signatures and images stay upright; only their position follows the page
          const cx = 1 - (y + hh / 2), cy = x + w / 2, W2 = w * nh / nw, H2 = hh * nw / nh;
          Object.assign(it, { w: Math.min(W2, 1), h: Math.min(H2, 1) }); it.x = clamp(cx - it.w / 2, 0, 1 - it.w); it.y = clamp(cy - it.h / 2, 0, 1 - it.h);
        }
      }
      this.renderPages(); this.renderRight(); this.log(`Rotated page ${this.pages.indexOf(p) + 1}`);
    }
    movePage(i, d) { this.snapshot(); const a = this.pages; [a[i], a[i + d]] = [a[i + d], a[i]]; this.renderPages(); this.renderRight(); }
    deletePage(pid) { this.snapshot(); const i = this.pages.findIndex(p => p.id === pid); this.pages.splice(i, 1); this.items = this.items.filter(it => it.pageId !== pid); this.sel = null; this.renderPages(); this.renderRight(); this.log(`Deleted page ${i + 1}`); }
    addBlank() { this.snapshot(); const last = this.pages[this.pages.length - 1]; const [w, hh] = last ? this.dims(last) : [612, 792]; this.pages.push({ id: uid('p'), src: -1, index: 0, baseRot: 0, rot: 0, cw: w, ch: hh }); this.renderPages(); this.renderRight(); }
    renderRoles(P2) {
      const list = h('div', { class: 'pse-roles' });
      this.roles.forEach((r, i) => {
        const n = this.items.filter(it => it.roleId === r.id).length;
        list.append(h('div', { class: 'pse-role', style: { '--rc': r.color } }, h('span', { class: 'n' }, i + 1),
          h('input', { type: 'color', value: r.color, title: 'Colour', oninput: e => { r.color = e.target.value; this.renderLayers(); this.renderLeft(); } }),
          h('input', { type: 'text', value: r.name, onfocus: () => this.snapshot(), oninput: e => { r.name = e.target.value; this.renderLeft(); this.renderLayers(); } }),
          h('span', { class: 'pse-badge', title: 'Fields assigned' }, n),
          h('button', { class: 'pse-btn sm icon ghost', title: 'Move up (signs earlier)', disabled: i === 0, html: icon('up'), onclick: () => { this.snapshot(); [this.roles[i - 1], this.roles[i]] = [this.roles[i], this.roles[i - 1]]; this.renderRight(); this.renderLeft(); } }),
          h('button', { class: 'pse-btn sm icon ghost danger', title: 'Remove role', disabled: this.roles.length === 1, html: icon('trash'), onclick: () => this.deleteRole(r.id) })));
      });
      P2.append(h('p', { class: 'pse-empty-note', style: { marginTop: 0 } }, 'Each signer role gets its own colour. Roles sign in this order.'), list,
        h('button', { class: 'pse-btn sm', style: { marginTop: '12px' }, html: icon('plus') + '<span>Add signer</span>', onclick: () => this.addRole() }));
    }
    addRole() {
      this.snapshot(); const n = this.roles.length + 1; let id; do { id = 'r' + Math.random().toString(36).slice(2, 6); } while (this.role(id));
      this.roles.push({ id, name: 'Signer ' + n, color: COLORS[(n - 1) % COLORS.length] }); this.activeRole = id;
      this.renderLeft(); this.tab = 'roles'; this.renderRight(); this.toast(`Added “Signer ${n}” — new fields go to this signer`);
    }
    deleteRole(id) {
      this.snapshot(); this.roles = this.roles.filter(r => r.id !== id); const to = this.roles[0].id;
      this.items.forEach(it => { if (it.roleId === id) it.roleId = to; }); if (this.activeRole === id) this.activeRole = to;
      this.renderAll();
    }
    renderActivity(P2) {
      if (!this.audit.length) { P2.append(h('p', { class: 'pse-empty-note' }, 'Activity for this document will appear here.')); return; }
      P2.append(h('div', { class: 'pse-hint', style: { margin: '0 0 12px' } }, `Document ID ${this.docId}`),
        h('div', { class: 'pse-log' }, [...this.audit].reverse().map(a => h('div', null, h('time', null, stamp(new Date(a.t))), h('b', null, a.actor), ' — ', a.action))));
    }

    /* ---------- loading ---------- */
    async toBytes(input) {
      if (input instanceof Uint8Array) return input;
      if (input instanceof ArrayBuffer) return new Uint8Array(input);
      if (global.Blob && input instanceof Blob) return new Uint8Array(await readFile(input));
      if (typeof input === 'string') { const r = await fetch(input); if (!r.ok) throw new Error('Could not fetch PDF (' + r.status + ')'); return new Uint8Array(await r.arrayBuffer()); }
      throw new Error('Unsupported input');
    }
    async openSource(bytes) {
      const doc = await this.pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
      const src = this.sources.push({ bytes, doc }) - 1; const pages = [];
      for (let i = 0; i < doc.numPages; i++) {
        const pg = await doc.getPage(i + 1); const vp = pg.getViewport({ scale: 1, rotation: 0 });
        pages.push({ id: uid('p'), src, index: i, baseRot: pg.rotate || 0, rot: 0, cw: vp.width, ch: vp.height });
      }
      return pages;
    }
    async loadPdf(input, name, quiet) {
      const busy = this.busy('Opening PDF…');
      try {
        const bytes = await this.toBytes(input);
        this.sources.forEach(s => s.doc.destroy && s.doc.destroy());
        this.sources = []; this.items = []; this.undoStack = []; this.redoStack = []; this.sel = null; this.mode = 'prepare';
        this.signers = {}; this.signOrder = []; this.docId = uuid(); this.audit = [];
        this.pages = await this.openSource(bytes);
        this.docName = name || (typeof input === 'string' ? input.split('/').pop().split('?')[0] : (input && input.name)) || 'document.pdf';
        this.docHash = await sha256(bytes);
        if (!quiet) this.log(`Uploaded “${this.docName}” (${this.pages.length} page${this.pages.length > 1 ? 's' : ''})`, this.user);
        this.pagesSig = ''; this.renderAll(); this.fitWidth(); this.$main.scrollTop = 0;
      } catch (e) { this.handleLoadError(e); } finally { busy(); }
    }
    async appendPdf(input) {
      const busy = this.busy('Merging…');
      try {
        const bytes = await this.toBytes(input); this.snapshot();
        const pages = await this.openSource(bytes); this.pages.push(...pages);
        this.log(`Merged “${input.name || 'PDF'}” (${pages.length} page${pages.length > 1 ? 's' : ''})`, this.user);
        this.renderAll(); this.toast(`Added ${pages.length} page${pages.length > 1 ? 's' : ''}`);
      } catch (e) { this.handleLoadError(e); } finally { busy(); }
    }
    handleLoadError(e) {
      console.error(e);
      this.toast(e && e.name === 'PasswordException' ? 'This PDF is password-protected. Remove the password and try again.' : 'Could not open this file as a PDF.', true);
    }
    rename() {
      if (!this.pages.length || this.remote) return;
      const inp = h('input', { class: 'pse-input', value: this.docName.replace(/\.pdf$/i, '') });
      const m = this.modal('Rename document', inp, [{ label: 'Cancel', onClick: () => m.close() }, { label: 'Save', primary: true, onClick: () => { const v = inp.value.trim(); if (v) this.docName = v + '.pdf'; m.close(); this.renderTop(); } }], 'narrow');
      setTimeout(() => inp.select(), 30);
    }

    /* ---------- signing ---------- */
    openStartSigning() {
      if (!this.pages.length || this.remote) return;
      if (this.editingId) { this.editingId = null; this.renderLayers(); }
      const roles = this.roles.filter(r => this.items.some(i => isField(i.type) && i.roleId === r.id));
      if (!roles.length) {
        const m = this.modal('No signer fields yet', h('div', null, h('p', null, 'Add Signature, Name, Date or other fields from the left panel so signers know where to sign. You can still download the PDF with your own edits and signature.')),
          [{ label: 'Download PDF', onClick: () => { m.close(); this.download('flat'); } }, { label: 'Add fields', primary: true, onClick: () => { m.close(); this.setTool('signature'); } }], 'narrow');
        return;
      }
      let how = this.server ? 'email' : 'here';
      const inputs = {}; const codeEls = [];
      const list = h('div', { class: 'pse-signers' }, roles.map((r, i) => {
        const prev = this.signers[r.id] || {};
        const nm = h('input', { class: 'pse-input', placeholder: 'Full name', value: prev.name || '' });
        const em = h('input', { class: 'pse-input', type: 'email', placeholder: 'email@example.com', value: prev.email || '' });
        const code = h('input', { class: 'pse-input', placeholder: 'Access code (optional)', title: 'The signer must enter this code to open the document. Share it with them by phone or text.' });
        const codeWrap = h('div', { style: { marginTop: '8px' } }, code); codeEls.push(codeWrap);
        inputs[r.id] = [nm, em, code];
        const n = this.items.filter(it => it.roleId === r.id && isField(it.type)).length;
        return h('div', { class: 'pse-signer', style: { '--rc': r.color } }, h('div', { class: 'pse-signer-h' }, h('span', { class: 'pse-dot' }), `${i + 1}. ${r.name}`, h('small', null, `${n} field${n > 1 ? 's' : ''}`)),
          h('div', { class: 'pse-grid2' }, nm, em), codeWrap);
      }));
      const sender = LS.get('pse.sender', null) || { name: this.opts.userName || '', email: this.opts.userEmail || '' };
      const sName = h('input', { class: 'pse-input', placeholder: 'Your name', value: sender.name || '' });
      const sEmail = h('input', { class: 'pse-input', type: 'email', placeholder: 'Your email (replies & copies)', value: sender.email || '' });
      const title = this.docName.replace(/\.pdf$/i, '');
      const subj = h('input', { class: 'pse-input', value: `Please sign: ${title}` });
      const msg = h('textarea', { class: 'pse-input', placeholder: 'Optional message, e.g. “Hi, please review and sign the attached agreement. Thanks!”' });
      const order = h('input', { type: 'checkbox', checked: roles.length > 1 });
      const exp = h('select', { class: 'pse-input' }, [7, 14, 30, 60, 90].map(d => h('option', { value: d, selected: d === 30 }, `${d} days`)));
      const emailOpts = h('div', null,
        h('div', { class: 'pse-row' }, h('label', null, 'From'), h('div', { class: 'pse-grid2' }, sName, sEmail)),
        this.row('Email subject', subj), this.row('Message', msg),
        h('div', { class: 'pse-grid2' }, this.row('Link expires after', exp),
          roles.length > 1 ? h('div', { class: 'pse-row', style: { display: 'flex', alignItems: 'flex-end', paddingBottom: '8px' } }, h('label', { class: 'pse-check' }, order, 'Sign in this order')) : h('div')),
        this.server && !this.server.emailConfigured ? h('p', { class: 'pse-hint', style: { color: '#9a6700' } }, 'Email sending isn’t configured on the server yet, so you’ll get the signing links to copy and send yourself.') : null);
      const consent = h('input', { type: 'checkbox' });
      const consentRow = h('label', { class: 'pse-check', style: { alignItems: 'flex-start' } }, consent, h('span', null, 'Each signer agrees to do business electronically and that their electronic signature is the legal equivalent of their handwritten signature.'));
      const intro = h('p');
      const segBtns = [['email', 'Send by email'], ['here', 'Sign on this device']].map(([k, l]) => h('button', { onclick: () => { how = k; paint(); } }, l));
      const seg = h('div', { class: 'pse-mode', style: { marginBottom: '14px' } }, segBtns);
      const paint = () => {
        segBtns.forEach((b, i) => b.classList.toggle('on', ['email', 'here'][i] === how));
        emailOpts.style.display = how === 'email' ? '' : 'none'; consentRow.style.display = how === 'here' ? '' : 'none';
        codeEls.forEach(c => { c.style.display = how === 'email' ? '' : 'none'; });
        intro.textContent = how === 'email' ? 'Each signer gets an email with a private link to review and sign. You’ll be emailed the completed PDF.' :
          roles.length > 1 ? 'Signers fill in their fields one after another, in this order, on this device (in-person signing).' : 'Enter the signer’s details. They’ll be recorded in the audit trail.';
        const pb = m && m.el.querySelector('footer .primary'); if (pb) pb.textContent = how === 'email' ? 'Send for signature' : 'Start signing';
      };
      const body = h('div', null, this.server ? seg : null, intro, list, emailOpts, consentRow);
      const m = this.modal(this.server ? 'Send for signature' : 'Start signing', body, [
        { label: 'Cancel', onClick: () => m.close() },
        { label: 'Send', primary: true, onClick: () => {
          const info = {};
          for (const r of roles) {
            const [nm, em, code] = inputs[r.id]; const name = nm.value.trim(), email = em.value.trim();
            if (!name) { nm.focus(); return this.toast(`Enter a name for ${r.name}`, true); }
            if ((how === 'email' || email) && !VALIDATORS.email.re.test(email)) { em.focus(); return this.toast(how === 'email' ? `Enter a valid email for ${r.name}` : 'That email address doesn’t look right', true); }
            info[r.id] = { name, email, code: code.value.trim() };
          }
          if (how === 'here') {
            if (!consent.checked) return this.toast('Please confirm the electronic signature consent', true);
            m.close(); return this.startSigning(roles.map(r => r.id), info);
          }
          if (sEmail.value.trim() && !VALIDATORS.email.re.test(sEmail.value.trim())) { sEmail.focus(); return this.toast('Your email address doesn’t look right', true); }
          m.close();
          this.sendForSignature({ order: roles.map(r => r.id), info, sender: { name: sName.value.trim() || this.user, email: sEmail.value.trim() }, subject: subj.value.trim(), message: msg.value.trim(), sequential: order.checked, expires: +exp.value });
        } }]);
      paint();
      setTimeout(() => { const f = Object.values(inputs)[0][0]; f && f.focus(); }, 30);
    }

    /* ---------- server: sending by email ---------- */
    async initServer() {
      let t = this.opts.signToken; try { t = t || new URLSearchParams(global.location.search).get('sign'); } catch (e) { /* ignore */ }
      if (t) return this.openRemote(t);
      if (global.location && global.location.protocol === 'file:' && !this.api) return;
      try {
        const r = await fetch(this.api + 'api/config', { headers: { accept: 'application/json' } });
        if (r.ok) { const j = await r.json(); if (j && j.pdfe) { this.server = j; this.renderTop(); } }
      } catch (e) { /* no server: editor works offline */ }
    }
    async apiCall(p, { method = 'GET', body, admin, raw, code } = {}) {
      const headers = {}; if (body) headers['content-type'] = 'application/json';
      if (admin) headers.authorization = 'Bearer ' + (LS.get('pse.key', '') || '');
      if (code) headers['x-access-code'] = code;
      const r = await fetch(this.api + 'api/' + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
      if (raw && r.ok) return new Uint8Array(await r.arrayBuffer());
      let j = {}; try { j = await r.json(); } catch (e) { /* not json */ }
      if (!r.ok) throw Object.assign(new Error(j.error || `Request failed (${r.status})`), { status: r.status, data: j });
      return j;
    }
    askKey(msg) {
      return new Promise(res => {
        const inp = h('input', { class: 'pse-input', type: 'password', placeholder: 'Access key', autocomplete: 'current-password' });
        const m = this.modal('Enter your access key', h('div', null, h('p', null, msg || 'Sending needs your PDFE access key. The server prints it when it starts (it’s also in data/admin-key.txt, or the ADMIN_KEY setting). You only need to enter it once on this device.'), inp), [
          { label: 'Cancel', onClick: () => { m.close(); res(false); } },
          { label: 'Continue', primary: true, onClick: async () => {
            const k = inp.value.trim(); if (!k) return; LS.set('pse.key', k);
            try { await this.apiCall('auth', { method: 'POST', admin: true }); m.close(); res(true); }
            catch (e) { LS.set('pse.key', ''); this.toast(e.status === 401 ? 'That access key is not correct' : e.message, true); }
          } }], 'narrow', () => res(false));
        setTimeout(() => inp.focus(), 30);
      });
    }
    async adminCall(p, o = {}) {
      if (!LS.get('pse.key', '') && !(await this.askKey())) throw Object.assign(new Error('cancelled'), { cancelled: true });
      try { return await this.apiCall(p, { ...o, admin: true }); }
      catch (e) {
        if (e.status !== 401) throw e;
        LS.set('pse.key', '');
        if (await this.askKey('That access key was not accepted. Please enter it again.')) return this.apiCall(p, { ...o, admin: true });
        throw Object.assign(new Error('cancelled'), { cancelled: true });
      }
    }
    async sendForSignature(o) {
      const busy = this.busy('Sending…');
      try {
        const bytes = await this.buildPdf({ flatten: true, audit: false, fields: false });
        const t = this.getTemplate(false);
        let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        const payload = { title: this.docName.replace(/\.pdf$/i, ''), fileName: this.docName, subject: o.subject, message: o.message, sequential: o.sequential, expiresInDays: o.expires,
          sender: o.sender, roles: t.roles, fields: t.items,
          signers: o.order.map(rid => ({ roleId: rid, name: o.info[rid].name, email: o.info[rid].email, accessCode: o.info[rid].code || undefined })), pdf: btoa(bin) };
        const r = await this.adminCall('envelopes', { method: 'POST', body: payload });
        LS.set('pse.sender', o.sender);
        o.order.forEach(rid => { this.signers[rid] = { ...(this.signers[rid] || {}), name: o.info[rid].name, email: o.info[rid].email }; });
        this.log(`Sent for signature to ${o.order.map(rid => o.info[rid].email).join(', ')}`, o.sender.name || this.user);
        busy(); this.showSent(r);
      } catch (e) { busy(); if (!e.cancelled) this.toast('Could not send: ' + e.message, true); }
    }
    copyText(text) {
      const ok = () => this.toast('Link copied');
      try { navigator.clipboard.writeText(text).then(ok, () => this.copyFallback(text)); } catch (e) { this.copyFallback(text); }
    }
    copyFallback(text) {
      const m = this.modal('Copy link', h('div', null, h('p', null, 'Select and copy this link:'), h('input', { class: 'pse-input', value: text, readonly: true, onfocus: e => e.target.select() })), [{ label: 'Done', primary: true, onClick: () => m.close() }], 'narrow');
    }
    showSent(r) {
      const e = r.envelope; const emailed = this.server && this.server.emailConfigured && !(r.emailErrors || []).length;
      const rows = e.signers.map(s => h('div', { class: 'pse-tpl' }, ic('mail'), h('div', null, h('b', null, s.name), h('small', null, `${s.email} · ${s.roleName} · ${this.statusLabel(s.status)}`)),
        h('button', { class: 'pse-btn sm', onclick: () => this.copyText(s.link) }, 'Copy link')));
      const m = this.modal('Sent for signature', h('div', null,
        h('div', { class: 'pse-done' }, h('div', { class: 'big', html: icon('check2') })),
        h('p', null, emailed ? `“${e.title}” has been emailed${e.sequential && e.signers.length > 1 ? ' to the first signer. The next signer is emailed automatically when it’s their turn' : ' to your signers'}. You’ll get the completed PDF by email when everyone has signed.`
          : (r.emailErrors || []).length ? `Some emails could not be sent: ${r.emailErrors.join('; ')}. You can copy the signing links below and send them yourself.`
            : 'Email isn’t configured on the server, so send each signer their personal link below (by email, WhatsApp, SMS…).'),
        rows), [{ label: 'View sent documents', onClick: () => { m.close(); this.openSent(); } }, { label: 'Done', primary: true, onClick: () => m.close() }]);
    }
    statusLabel(s) { return ({ waiting: 'Waiting for their turn', sent: 'Email sent', viewed: 'Opened', signed: 'Signed', declined: 'Declined', completed: 'Completed', voided: 'Voided', expired: 'Expired' })[s] || s; }
    async openSent() {
      const list = h('div', null, h('p', { class: 'pse-empty-note' }, 'Loading…'));
      const m = this.modal('Sent documents', list, [{ label: 'Refresh', onClick: () => load() }, { label: 'Done', primary: true, onClick: () => m.close() }], 'wide');
      const act = async (fn, okMsg) => { try { await fn(); if (okMsg) this.toast(okMsg); load(); } catch (e) { if (!e.cancelled) this.toast(e.message, true); } };
      const load = async () => {
        let r; try { r = await this.adminCall('envelopes'); } catch (e) { if (e.cancelled) return m.close(); list.innerHTML = ''; list.append(h('p', { class: 'pse-empty-note' }, e.message)); return; }
        list.innerHTML = '';
        if (!r.envelopes.length) list.append(h('p', { class: 'pse-empty-note' }, 'Nothing sent yet. Prepare a document and click “Send for signature”.'));
        for (const e of r.envelopes) {
          const done = e.signers.filter(s => s.status === 'signed').length;
          list.append(h('div', { class: 'pse-env' },
            h('div', { class: 'pse-env-h' }, h('div', null, h('b', null, e.title), h('small', null, `Sent ${new Date(e.createdAt).toLocaleString()} · ${done}/${e.signers.length} signed`)),
              h('span', { class: 'pse-status s-' + e.status }, this.statusLabel(e.status))),
            h('div', { class: 'pse-env-signers' }, e.signers.map(s => h('div', null, h('span', { class: 'pse-status s-' + s.status }, this.statusLabel(s.status)),
              h('span', { class: 'who' }, `${s.name} `, h('small', null, `${s.email} · ${s.roleName}`)),
              e.status === 'sent' && s.status !== 'signed' ? h('button', { class: 'pse-btn sm ghost', onclick: () => this.copyText(s.link) }, 'Copy link') : null))),
            h('div', { class: 'pse-env-acts' },
              h('button', { class: 'pse-btn sm', html: icon('download') + `<span>${e.status === 'completed' ? 'Signed PDF' : 'PDF'}</span>`, onclick: () => act(async () => downloadBytes(await this.adminCall(`envelopes/${e.id}/pdf`, { raw: true }), e.fileName.replace(/\.pdf$/i, '') + (e.status === 'completed' ? '_signed.pdf' : '.pdf'))) }),
              e.status === 'sent' ? h('button', { class: 'pse-btn sm', onclick: () => act(() => this.adminCall(`envelopes/${e.id}/remind`, { method: 'POST' }), 'Reminder sent') }, 'Send reminder') : null,
              h('button', { class: 'pse-btn sm ghost', onclick: () => act(async () => { const d = await this.adminCall(`envelopes/${e.id}`); this.showEnvAudit(e, d.audit); }) }, 'Activity'),
              e.status === 'sent' ? h('button', { class: 'pse-btn sm ghost danger', onclick: () => { const c = this.modal('Void this document?', h('p', null, `Signers will no longer be able to sign “${e.title}”.`), [{ label: 'Cancel', onClick: () => c.close() }, { label: 'Void', primary: true, onClick: () => { c.close(); act(() => this.adminCall(`envelopes/${e.id}/void`, { method: 'POST' }), 'Document voided'); } }], 'narrow'); } }, 'Void') : null)));
        }
      };
      load();
    }
    showEnvAudit(e, auditList) {
      const m = this.modal(`Activity — ${e.title}`, h('div', { class: 'pse-log' }, auditList.slice().reverse().map(a => h('div', null, h('time', null, stamp(new Date(a.t)) + (a.ip ? ` · IP ${a.ip}` : '')), h('b', null, a.actor), ' — ', a.action))),
        [{ label: 'Close', primary: true, onClick: () => m.close() }]);
    }

    /* ---------- remote signer (opened from the emailed link) ---------- */
    async openRemote(token, code) {
      this.remote = { token, code }; this.mode = 'sign'; this.root.classList.add('pse-remote');
      this.renderTop(); this.$pages.innerHTML = '';
      const busy = this.busy('Loading document…');
      let info;
      try { info = await this.apiCall('sign/' + encodeURIComponent(token), { code }); }
      catch (e) {
        busy();
        if (e.status === 401 && e.data && e.data.needsCode) return this.askCode(token, e.data.error);
        return this.remoteError(e.status === 404 ? 'This signing link is not valid. It may have been mistyped or the document was removed.' : e.message);
      }
      try { await this.loadPdf(await this.apiCall('sign/' + encodeURIComponent(token) + '/pdf', { raw: true, code }), info.envelope.fileName, true); }
      catch (e) { busy(); return this.remoteError('Could not load the document: ' + e.message); }
      busy();
      this.remote.info = info; this.docName = info.envelope.fileName;
      this.roles = info.roles;
      this.items = info.fields.map(f => ({ ...f, pageId: this.pages[f.pageIndex] && this.pages[f.pageIndex].id, value: f.value != null ? f.value : (f.type === 'checkbox' ? false : '') })).filter(i => i.pageId);
      this.signers = {}; this.signOrder = info.signers.map(s => s.roleId);
      info.signers.forEach(s => { this.signers[s.roleId] = { name: s.name, email: s.roleId === info.signer.roleId ? info.signer.email : '', completedAt: s.status === 'signed' ? 1 : undefined }; });
      this.mode = 'sign'; this.undoStack = []; this.audit = [];
      if (!info.canSign) { this.signRoleId = '__none'; this.renderAll(); return this.remoteStatus(); }
      this.signRoleId = info.signer.roleId; this.renderAll();
      const env = info.envelope; const consent = h('input', { type: 'checkbox' });
      const m = this.modal(`${env.sender.name} sent you a document to sign`, h('div', null,
        h('p', null, h('b', null, env.title), env.sender.email ? ` — from ${env.sender.name} (${env.sender.email})` : ''),
        env.message ? h('div', { class: 'pse-quote' }, env.message) : null,
        h('label', { class: 'pse-check', style: { alignItems: 'flex-start', marginTop: '14px' } }, consent, h('span', null, 'I agree to use electronic records and signatures, and that my electronic signature is the legal equivalent of my handwritten signature.'))), [
        { label: 'Decline', onClick: () => { m.close(); this.declineRemote(); } },
        { label: 'Review & sign', primary: true, onClick: () => { if (!consent.checked) return this.toast('Please tick the box to continue', true); m.close(); this.beginRole(info.signer.roleId); } }], 'narrow', () => this.beginRole(info.signer.roleId));
    }
    askCode(token, err) {
      const inp = h('input', { class: 'pse-input', placeholder: 'Access code', autocomplete: 'one-time-code' });
      const m = this.modal('Enter your access code', h('div', null, h('p', null, err || 'The sender protected this document with an access code. They should have shared it with you separately (by phone or text).'), inp),
        [{ label: 'Continue', primary: true, onClick: () => { if (!inp.value.trim()) return; m.close(); this.openRemote(token, inp.value.trim()); } }], 'narrow');
      setTimeout(() => inp.focus(), 30);
    }
    remoteError(msg) {
      this.$pages.innerHTML = '';
      this.$pages.append(h('div', { class: 'pse-emptystate' }, h('div', { class: 'big', html: icon('x') }), h('h2', null, 'Can’t open this document'), h('p', null, msg)));
      this.$left.innerHTML = ''; this.$right.style.display = 'none'; this.renderTop();
    }
    remoteStatus() {
      const i = this.remote.info, e = i.envelope; let title, text, dl = false;
      if (i.signer.status === 'signed') { title = 'You’ve signed this document'; dl = e.status === 'completed'; text = dl ? 'Everyone has signed. You can download the completed document.' : 'We’ll email you the completed document once everyone has signed.'; }
      else if (e.status === 'declined') { title = 'This document was declined'; text = 'One of the signers declined to sign, so signing has stopped.'; }
      else if (e.status === 'voided') { title = 'This document was cancelled'; text = `${e.sender.name} cancelled this signing request.`; }
      else if (e.status === 'expired') { title = 'This signing link has expired'; text = `Please ask ${e.sender.name} to send it again.`; }
      else if (e.status === 'completed') { title = 'This document is complete'; text = 'Everyone has signed.'; dl = true; }
      else { title = 'Not your turn yet'; text = `${(i.waitingFor || []).join(', ') || 'Another signer'} needs to sign first. We’ll email you when it’s your turn.`; }
      const m = this.modal(title, h('div', { class: 'pse-done' }, h('div', { class: 'big', html: icon(dl || i.signer.status === 'signed' ? 'check2' : 'sig') }), h('p', null, text)),
        [dl ? { label: 'Download signed PDF', primary: true, onClick: () => this.remoteDownload() } : { label: 'OK', primary: true, onClick: () => m.close() }], 'narrow');
    }
    async remoteDownload() {
      try { const b = await this.apiCall('sign/' + encodeURIComponent(this.remote.token) + '/final', { raw: true }); downloadBytes(b, this.docName.replace(/\.pdf$/i, '') + '_signed.pdf'); }
      catch (e) { this.toast(e.message, true); }
    }
    async submitRemote(f) {
      const values = {}; for (const x of f) values[x.id] = x.type === 'checkbox' ? !!x.value : (x.value || '');
      const busy = this.busy('Submitting your signature…');
      try {
        const r = await this.apiCall('sign/' + encodeURIComponent(this.remote.token) + '/submit', { method: 'POST', body: { values, consent: true }, code: this.remote.code });
        busy();
        const i = this.remote.info; i.signer.status = 'signed'; i.canSign = false; if (r.completed) i.envelope.status = 'completed';
        const me = i.signers.find(s => s.roleId === i.signer.roleId); if (me) me.status = 'signed';
        this.signRoleId = '__none'; this._flagId = null; this.renderAll(); this.remoteStatus();
      } catch (e) { busy(); this.toast(e.message, true); }
    }
    declineRemote() {
      const reason = h('textarea', { class: 'pse-input', placeholder: 'Reason (optional) — this is sent to the sender' });
      const m = this.modal('Decline to sign?', h('div', null, h('p', null, 'The sender will be notified and signing will stop for everyone.'), reason), [
        { label: 'Cancel', onClick: () => { m.close(); if (this.signRoleId !== '__none') this.beginRole(this.signRoleId); } },
        { label: 'Decline', primary: true, onClick: async () => {
          try { await this.apiCall('sign/' + encodeURIComponent(this.remote.token) + '/decline', { method: 'POST', body: { reason: reason.value.trim() }, code: this.remote.code });
            m.close(); this.remote.info.canSign = false; this.remote.info.envelope.status = 'declined'; this.signRoleId = '__none'; this.renderAll();
            const n = this.modal('You declined to sign', h('p', null, `We’ve let ${this.remote.info.envelope.sender.name} know.`), [{ label: 'OK', primary: true, onClick: () => n.close() }], 'narrow');
          } catch (e) { this.toast(e.message, true); }
        } }], 'narrow');
    }
    renderRemoteLeft(L) {
      const i = this.remote.info; if (!i) return;
      const e = i.envelope;
      L.append(...[h('div', { class: 'pse-h' }, 'From'), h('div', { style: { fontWeight: 600 } }, e.sender.name), e.sender.email ? h('div', { class: 'pse-hint', style: { marginTop: '2px' } }, e.sender.email) : null,
        e.message ? h('div', { class: 'pse-quote', style: { marginTop: '10px', fontSize: '13px' } }, e.message) : null,
        h('div', { class: 'pse-h' }, 'Signers'),
        ...i.signers.map((s, k) => { const ro = this.role(s.roleId) || { color: '#2d5bff', name: s.roleName };
          return h('div', { class: 'pse-role', style: { '--rc': ro.color, marginBottom: '6px' } }, h('span', { class: 'n' }, k + 1), h('span', { class: 'pse-dot' }),
            h('div', { style: { flex: 1, minWidth: 0, padding: '4px 0' } }, h('div', { style: { fontWeight: 600, fontSize: '13px' } }, s.name + (s.roleId === i.signer.roleId ? ' (you)' : '')), h('div', { style: { fontSize: '11.5px', color: 'var(--ink3)' } }, `${s.roleName} · ${this.statusLabel(s.status === 'sent' || s.status === 'waiting' ? 'waiting' : s.status).replace('Waiting for their turn', 'Not signed yet')}`))); }),
        i.canSign && this.signRoleId !== '__none' ? h('button', { class: 'pse-btn ghost danger', style: { width: '100%', marginTop: '12px', justifyContent: 'center' }, onclick: () => this.declineRemote() }, 'Decline to sign') : null,
        i.signer.status === 'signed' && e.status === 'completed' ? h('button', { class: 'pse-btn primary', style: { width: '100%', marginTop: '12px', justifyContent: 'center' }, onclick: () => this.remoteDownload() }, 'Download signed PDF') : null].filter(Boolean));
    }
    startSigning(order, info) {
      this.items.forEach(it => { if (isField(it.type)) it.value = it.type === 'checkbox' ? false : (it.prefill || ''); delete it._invalid; });
      this.result = null; this.completedAt = null;
      this.audit = this.audit.filter(a => a.kind !== 'sign');
      const prevSigs = this.signers;
      this.signers = {}; for (const rid of order) this.signers[rid] = { ...info[rid], sig: prevSigs[rid]?.sig, ini: prevSigs[rid]?.ini, ua: navigator.userAgent };
      this.signOrder = order; this.mode = 'sign'; this.sel = null; this.tool = 'select'; this.setTool('select');
      this.log('Signing started', this.user, 'sign');
      this.beginRole(order[0]);
    }
    beginRole(rid) {
      this.signRoleId = rid; const s = this.signers[rid]; s.startedAt = Date.now();
      this.log(`Opened the document and accepted the e-signature disclosure${s.email ? ' (' + s.email + ')' : ''}`, s.name, 'sign');
      const now = new Date();
      for (const it of this.items) if (it.roleId === rid) {
        if (it.type === 'date') it.value = fmtDate(now, it.dateFormat || this.dateFmt);
        if (it.type === 'name' && !it.value) it.value = s.name;
        if (it.type === 'email' && !it.value && s.email) it.value = s.email;
      }
      this.renderAll();
      setTimeout(() => this.nextField(true), 60);
    }
    myFields() {
      const order = new Map(this.pages.map((p, i) => [p.id, i]));
      return this.items.filter(it => isField(it.type) && it.roleId === this.signRoleId)
        .sort((a, b) => (order.get(a.pageId) - order.get(b.pageId)) || (a.y - b.y) || (a.x - b.x));
    }
    nextField(quiet) {
      const f = this.myFields(); const todo = f.filter(x => x.required && !this.filled(x));
      const target = todo[0] || f.find(x => !this.filled(x));
      if (!target) { if (!quiet) this.toast('All fields are complete — click Finish'); return; }
      this._flagId = target.id; this.renderLayers();
      const n = this.nodeOf(target.id); if (!n) return;
      n.scrollIntoView({ behavior: 'smooth', block: 'center' }); n.classList.add('flash'); setTimeout(() => n.classList.remove('flash'), 2100);
      const inp = n.querySelector('input,select'); if (inp && !quiet) setTimeout(() => inp.focus({ preventScroll: true }), 350);
    }
    onSignClick(id, e) {
      const it = this.item(id); if (!it || !isField(it.type) || it.roleId !== this.signRoleId) return;
      if (it.type === 'signature' || it.type === 'initials') { e.preventDefault(); this.signField(it); }
      else if (it.type === 'checkbox') { e.preventDefault(); it.value = !it.value; this.logFill(it); this.updateItem(it); this.renderSignbar(); }
    }
    async signField(it) {
      const s = this.signers[this.signRoleId]; const kind = it.type; const key = kind === 'signature' ? 'sig' : 'ini';
      let src = s[key];
      if (!src || it.value) {
        src = await this.openSigPad({ kind, name: s.name }); if (!src) return;
        s[key] = src; this.log(`Adopted ${kind === 'signature' ? 'a signature' : 'initials'}`, s.name, 'sign');
      }
      it.value = src; delete it._invalid; this.logFill(it); this.updateItem(it); this.renderSignbar();
      const left = this.myFields().filter(x => x.required && !this.filled(x));
      if (left.length) this.nextField(true); else { this._flagId = null; this.renderLayers(); }
    }
    logFill(it) {
      const s = this.signers[this.signRoleId]; const pg = this.pages.findIndex(p => p.id === it.pageId) + 1;
      const what = it.type === 'signature' ? 'Signed' : it.type === 'initials' ? 'Initialled' : it.type === 'checkbox' ? (it.value ? 'Checked' : 'Unchecked') : 'Filled';
      this.log(`${what} “${it.label || DEF[it.type].label}” on page ${pg}`, s ? s.name : this.user, 'sign');
    }
    renderSignbar() {
      const bar = this.$signbar;
      if (this.mode !== 'sign') { bar.style.display = 'none'; return; }
      const s = this.signers[this.signRoleId], r = this.role(this.signRoleId);
      const f = this.myFields(), req = f.filter(x => x.required), done = req.filter(x => this.filled(x)).length;
      const pct = req.length ? Math.round(done / req.length * 100) : 100;
      bar.style.display = 'flex'; bar.innerHTML = '';
      bar.append(h('div', { class: 'who' }, h('b', null, `Signing as ${s.name}`), h('span', null, `${r.name}${this.signOrder.length > 1 ? ` · signer ${this.signOrder.indexOf(this.signRoleId) + 1} of ${this.signOrder.length}` : ''} · ${done}/${req.length} required`)),
        h('div', { class: 'pse-progress' }, h('i', { style: { width: pct + '%' } })),
        h('button', { class: 'pse-btn', html: icon('next') + '<span>Next field</span>', onclick: () => this.nextField() }),
        h('button', { class: 'pse-btn ok', html: icon('check2') + '<span>Finish</span>', onclick: () => this.finishSigner() }));
    }
    finishSigner() {
      if (this.mode !== 'sign') return;
      const f = this.myFields();
      f.forEach(x => { x._invalid = (x.required && !this.filled(x)) || !this.valid(x); });
      const bad = f.filter(x => x._invalid);
      if (bad.length) {
        this.renderLayers();
        const inv = bad.filter(x => this.filled(x));
        this.toast(inv.length && inv.length === bad.length ? `“${inv[0].label || DEF[inv[0].type].label}” should be a valid ${VALIDATORS[this.vkey(inv[0])].label.toLowerCase()}` : `${bad.length} required field${bad.length > 1 ? 's' : ''} still need${bad.length > 1 ? '' : 's'} to be completed`, true);
        const n = this.nodeOf(bad[0].id); n && n.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (this.remote) return this.submitRemote(f);
      const s = this.signers[this.signRoleId]; s.completedAt = Date.now();
      this.log('Completed signing', s.name, 'sign');
      const idx = this.signOrder.indexOf(this.signRoleId), next = this.signOrder[idx + 1];
      if (next) {
        const ns = this.signers[next];
        const m = this.modal('Pass to the next signer', h('div', { class: 'pse-done' }, h('div', { class: 'big', html: icon('check2') }), h('p', null, `${s.name} has finished. Hand the device to `, h('b', null, ns.name), ` (${this.role(next).name}) to continue.`)),
          [{ label: `Continue as ${ns.name}`, primary: true, onClick: () => { m.close(); this.beginRole(next); } }], 'narrow');
      } else this.complete();
    }
    exitSigning() {
      this.mode = 'prepare'; this.signRoleId = null; this._flagId = null; this.items.forEach(it => delete it._invalid); this.renderAll();
    }
    async complete() {
      const busy = this.busy('Generating signed PDF…');
      try {
        this.completedAt = Date.now();
        this.log('Document completed — all parties have signed', 'System', 'sign');
        const bytes = await this.buildPdf({ flatten: true, audit: true });
        const fileName = this.docName.replace(/\.pdf$/i, '') + '_signed.pdf';
        this.result = { bytes, fileName };
        this.mode = 'prepare'; this.signRoleId = null; this._flagId = null; this.renderAll();
        const m = this.modal('Document completed', h('div', { class: 'pse-done' }, h('div', { class: 'big', html: icon('check2') }),
          h('p', null, 'All signers have finished. The signed PDF includes an audit trail page with timestamps and the document fingerprint.')),
          [{ label: 'Close', onClick: () => m.close() }, { label: 'Download signed PDF', primary: true, onClick: () => downloadBytes(bytes, fileName) }], 'narrow');
        if (this.opts.onComplete) this.opts.onComplete({ pdfBytes: bytes, fileName, audit: this.audit.slice(), signers: this.signerSummary(), template: this.getTemplate() });
      } catch (e) { console.error(e); this.toast('Could not generate the PDF: ' + e.message, true); }
      finally { busy(); }
    }
    signerSummary() { return this.signOrder.map(rid => { const s = this.signers[rid]; return { role: this.role(rid).name, name: s.name, email: s.email, startedAt: s.startedAt, completedAt: s.completedAt }; }); }

    /* ---------- signature pad ---------- */
    openSigPad({ kind = 'signature', name = '', saved: showSaved = false } = {}) {
      return new Promise(resolve => {
        const isIni = kind === 'initials';
        const defText = isIni ? name.split(/\s+/).filter(Boolean).map(w => w[0].toUpperCase()).join('') : name;
        let tab = 'draw', color = '#111827', font = 0, upload = null, ink = false;
        const saved = showSaved ? LS.get('pse.sigs', []).filter(s => s.kind === kind) : [];
        const canvas = h('canvas'); const hint = h('div', { class: 'pse-padhint' }, isIni ? 'Draw your initials' : 'Draw your signature');
        const drawPane = h('div', null, h('div', { class: 'pse-padwrap' }, h('div', { class: 'pse-padline' }), hint, canvas));
        const txt = h('input', { class: 'pse-input', value: defText, placeholder: isIni ? 'Your initials' : 'Your full name', oninput: () => paintFonts() });
        const fonts = h('div', { class: 'pse-fonts' });
        const typePane = h('div', { style: { display: 'none' } }, txt, fonts);
        const rmBg = h('input', { type: 'checkbox', checked: true, onchange: () => processUpload() });
        const uplBox = h('div', { class: 'pse-upl', onclick: () => fi.click() }, h('div', { html: icon('upload') + '<div style="margin-top:6px">Click to upload an image of your signature<br><small>PNG or JPG</small></div>' }));
        const fi = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' }, onchange: async () => { if (fi.files[0]) { upload = await loadImg(await readFile(fi.files[0], 'url')); processUpload(); } } });
        const uplPane = h('div', { style: { display: 'none' } }, uplBox, fi, h('label', { class: 'pse-check', style: { marginTop: '10px' } }, rmBg, 'Remove white background'));
        let uploadUrl = null;
        const processUpload = () => {
          if (!upload) return; const s = Math.min(1, 1200 / Math.max(upload.width, upload.height));
          const c = h('canvas'); c.width = Math.round(upload.width * s); c.height = Math.round(upload.height * s); const x = c.getContext('2d'); x.drawImage(upload, 0, 0, c.width, c.height);
          if (rmBg.checked) { const d = x.getImageData(0, 0, c.width, c.height); for (let i = 0; i < d.data.length; i += 4) { const l = 0.3 * d.data[i] + 0.59 * d.data[i + 1] + 0.11 * d.data[i + 2]; if (l > 200) d.data[i + 3] = 0; else if (l > 150) d.data[i + 3] = Math.round(d.data[i + 3] * (200 - l) / 50); } x.putImageData(d, 0, 0); }
          uploadUrl = trimCanvas(c, 4) || c.toDataURL('image/png'); uplBox.innerHTML = ''; uplBox.append(h('img', { src: uploadUrl }));
        };
        const paintFonts = () => {
          fonts.innerHTML = '';
          SIG_FONTS.forEach((f, i) => fonts.append(h('button', { class: 'pse-font' + (i === font ? ' on' : ''), style: { fontFamily: f, color }, onclick: () => { font = i; paintFonts(); } }, txt.value || (isIni ? 'AB' : 'Your name'))));
        };
        const swatches = h('div', { style: { display: 'flex', gap: '6px' } });
        const paintSw = () => { swatches.innerHTML = ''; ['#111827', '#1d3fb8', '#0b6b4f'].forEach(c => swatches.append(h('button', { class: 'pse-swatch' + (c === color ? ' on' : ''), style: { background: c }, title: 'Ink colour', onclick: () => { color = c; paintSw(); paintFonts(); recolor(); } }))); };
        const strokes = [];
        const ctx = canvas.getContext('2d');
        const redraw = () => {
          ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.strokeStyle = color; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          for (const s of strokes) { ctx.lineWidth = 2.6 * dpr; ctx.beginPath(); ctx.moveTo(s[0][0], s[0][1]);
            if (s.length === 1) ctx.lineTo(s[0][0] + 0.1, s[0][1]);
            for (let i = 1; i < s.length - 1; i++) { const mx = (s[i][0] + s[i + 1][0]) / 2, my = (s[i][1] + s[i + 1][1]) / 2; ctx.quadraticCurveTo(s[i][0], s[i][1], mx, my); }
            if (s.length > 1) ctx.lineTo(s[s.length - 1][0], s[s.length - 1][1]); ctx.stroke(); }
        };
        const recolor = () => redraw();
        const dpr = Math.min(global.devicePixelRatio || 1, 2.5);
        canvas.addEventListener('pointerdown', e => {
          e.preventDefault(); canvas.setPointerCapture(e.pointerId); const r = canvas.getBoundingClientRect();
          const st = [[(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr]]; strokes.push(st); ink = true; hint.style.display = 'none'; redraw();
          const mv = ev => { st.push([(ev.clientX - r.left) * dpr, (ev.clientY - r.top) * dpr]); redraw(); };
          const up = () => { canvas.removeEventListener('pointermove', mv); canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up); };
          canvas.addEventListener('pointermove', mv); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
        });
        const clearBtn = h('button', { class: 'pse-btn sm ghost', onclick: () => { strokes.length = 0; ink = false; hint.style.display = ''; redraw(); } }, 'Clear');
        const undoBtn = h('button', { class: 'pse-btn sm ghost', onclick: () => { strokes.pop(); ink = strokes.length > 0; hint.style.display = ink ? 'none' : ''; redraw(); } }, 'Undo stroke');
        const save = h('input', { type: 'checkbox', checked: showSaved });
        const tabBtns = [['draw', 'pen', 'Draw'], ['type', 'type', 'Type'], ['upload', 'upload', 'Upload']].map(([k, i, l]) => h('button', { 'data-k': k, html: icon(i) + l, onclick: () => setTab(k) }));
        const setTab = k => { tab = k; tabBtns.forEach(b => b.classList.toggle('on', b.dataset.k === k)); drawPane.style.display = k === 'draw' ? '' : 'none'; typePane.style.display = k === 'type' ? '' : 'none'; uplPane.style.display = k === 'upload' ? '' : 'none'; padbar.style.display = k === 'upload' ? 'none' : 'flex'; if (k === 'type') paintFonts(); };
        const padbar = h('div', { class: 'pse-padbar' }, swatches, h('div', { class: 'pse-spacer' }), undoBtn, clearBtn);
        const savedRow = saved.length ? h('div', null, h('div', { class: 'pse-lbl' }, 'Saved'), h('div', { class: 'pse-saved' }, saved.map(s => h('div', null,
          h('button', { class: 'pick', title: 'Use this', onclick: () => { m.close(); resolve(s.src); } }, h('img', { src: s.src })),
          h('button', { class: 'del', title: 'Forget', onclick: e => { e.stopPropagation(); LS.set('pse.sigs', LS.get('pse.sigs', []).filter(x => x.src !== s.src)); e.target.parentNode.remove(); } }, '×'))))) : null;
        const body = h('div', null, savedRow, h('div', { class: 'pse-sigtabs' }, tabBtns), drawPane, typePane, uplPane, padbar,
          h('label', { class: 'pse-check', style: { marginTop: '12px' } }, save, `Remember ${isIni ? 'these initials' : 'this signature'} on this device`),
          h('div', { class: 'pse-legal' }, 'By clicking Adopt & sign, I agree this electronic mark is my legally binding signature.'));
        const result = async () => {
          if (tab === 'draw') { if (!ink) return null; return trimCanvas(canvas, 6); }
          if (tab === 'upload') return uploadUrl;
          const t = txt.value.trim(); if (!t) return null; const f = SIG_FONTS[font];
          try { await document.fonts.load(`72px ${f}`, t); } catch (e) { /* fallback font */ }
          const c = h('canvas'); c.width = 1400; c.height = 260; const x = c.getContext('2d'); x.font = `${isIni ? 120 : 96}px ${f}`; x.fillStyle = color; x.textBaseline = 'middle'; x.fillText(t, 30, 130);
          return trimCanvas(c, 8);
        };
        const m = this.modal(isIni ? 'Add your initials' : 'Add your signature', body, [
          { label: 'Cancel', onClick: () => { m.close(); resolve(null); } },
          { label: 'Adopt & sign', primary: true, onClick: async () => {
            const url = await result(); if (!url) return this.toast(tab === 'upload' ? 'Upload an image first' : tab === 'type' ? 'Type your name first' : 'Draw your signature first', true);
            if (save.checked) { const all = LS.get('pse.sigs', []).filter(s => s.src !== url); all.unshift({ kind, src: url }); LS.set('pse.sigs', all.slice(0, 8)); }
            m.close(); resolve(url);
          } }], '', () => resolve(null));
        paintSw(); setTab('draw');
        requestAnimationFrame(() => { canvas.width = canvas.clientWidth * dpr; canvas.height = canvas.clientHeight * dpr; redraw(); });
      });
    }

    /* ---------- templates ---------- */
    getTemplate(includeAnnos = true) {
      const idx = new Map(this.pages.map((p, i) => [p.id, i]));
      return { kind: 'pse-template', version: 1, name: this.docName.replace(/\.pdf$/i, ''), createdAt: new Date().toISOString(), pageCount: this.pages.length,
        roles: JSON.parse(JSON.stringify(this.roles)),
        items: this.items.filter(i => includeAnnos || isField(i.type)).map(i => { const c = JSON.parse(JSON.stringify(i)); c.pageIndex = idx.get(i.pageId); delete c.pageId; delete c._invalid; if (isField(c.type)) c.value = c.type === 'checkbox' ? false : (c.prefill || ''); return c; }) };
    }
    applyTemplate(t) {
      if (!t || t.kind !== 'pse-template') throw new Error('Not a template file');
      if (!this.pages.length) throw new Error('Open a PDF first');
      this.snapshot(); this.roles = JSON.parse(JSON.stringify(t.roles)); this.activeRole = this.roles[0].id;
      let skipped = 0;
      this.items = t.items.filter(i => { if (i.pageIndex >= this.pages.length) { skipped++; return false; } return true; })
        .map(i => { const c = JSON.parse(JSON.stringify(i)); c.id = uid(); c.pageId = this.pages[i.pageIndex].id; delete c.pageIndex; return c; });
      this.renderAll(); this.log(`Applied template “${t.name}”`, this.user);
      this.toast(`Template applied${skipped ? ` (${skipped} item${skipped > 1 ? 's' : ''} on missing pages skipped)` : ''}`);
    }
    openTemplates() {
      const list = h('div');
      const paint = () => {
        list.innerHTML = ''; const all = LS.get('pse.templates', []);
        if (!all.length) list.append(h('p', { class: 'pse-empty-note' }, 'No saved templates yet. Prepare a document with fields, then save it as a template to reuse the layout on similar PDFs.'));
        all.forEach((t, i) => list.append(h('div', { class: 'pse-tpl' }, ic('template'), h('div', null, h('b', null, t.name), h('small', null, `${t.items.length} items · ${t.roles.length} signer role${t.roles.length > 1 ? 's' : ''} · ${t.pageCount} page${t.pageCount > 1 ? 's' : ''}`)),
          h('button', { class: 'pse-btn sm', disabled: !this.pages.length, onclick: () => { try { this.applyTemplate(t); m.close(); } catch (e) { this.toast(e.message, true); } } }, 'Apply'),
          h('button', { class: 'pse-btn sm icon ghost', title: 'Export JSON', html: icon('download'), onclick: () => downloadBytes(new TextEncoder().encode(JSON.stringify(t, null, 2)), t.name + '.template.json', 'application/json') }),
          h('button', { class: 'pse-btn sm icon ghost danger', title: 'Delete', html: icon('trash'), onclick: () => { const a = LS.get('pse.templates', []); a.splice(i, 1); LS.set('pse.templates', a); paint(); } }))));
      };
      const name = h('input', { class: 'pse-input', placeholder: 'Template name', value: this.pages.length ? this.docName.replace(/\.pdf$/i, '') : '' });
      const annos = h('input', { type: 'checkbox', checked: true });
      const fi = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: async () => {
        try { const t = JSON.parse(new TextDecoder().decode(await readFile(fi.files[0]))); if (t.kind !== 'pse-template') throw new Error('Not a template file');
          const a = LS.get('pse.templates', []); a.unshift(t); LS.set('pse.templates', a); paint(); this.toast('Template imported'); } catch (e) { this.toast('Could not import: ' + e.message, true); } } });
      const body = h('div', null,
        this.pages.length ? h('div', { class: 'pse-row' }, h('label', null, 'Save current layout as a template'), h('div', { style: { display: 'flex', gap: '8px' } }, name,
          h('button', { class: 'pse-btn primary', onclick: () => {
            const t = this.getTemplate(annos.checked); t.name = name.value.trim() || t.name; if (!t.items.length) return this.toast('Add some fields first', true);
            const a = LS.get('pse.templates', []).filter(x => x.name !== t.name); a.unshift(t);
            if (!LS.set('pse.templates', a)) this.toast('Browser storage is unavailable — use Export JSON instead', true); else this.toast('Template saved');
            if (this.opts.onTemplateSave) this.opts.onTemplateSave(t); paint();
          } }, 'Save')), h('label', { class: 'pse-check', style: { marginTop: '8px', fontSize: '13px' } }, annos, 'Include text, images and other annotations')) : null,
        h('div', { class: 'pse-lbl', style: { marginTop: '18px' } }, 'Saved templates'), list, fi);
      const m = this.modal('Templates', body, [{ label: 'Import JSON', onClick: () => fi.click() }, { label: 'Done', primary: true, onClick: () => m.close() }]);
      paint();
    }

    /* ---------- downloads ---------- */
    downloadMenu() {
      const done = !!this.result;
      const it = (iconName, title, sub, fn, dis) => h('button', { disabled: dis, onclick: () => { this.closeMenu(); fn(); }, html: icon(iconName) + `<div>${title}<small>${sub}</small></div>` });
      return h('div', { class: 'pse-menu' },
        done ? it('shield', 'Signed PDF + audit trail', 'The completed, signed document', () => downloadBytes(this.result.bytes, this.result.fileName)) : null,
        it('file', 'Flattened PDF', 'All edits and filled values burned in', () => this.download('flat')),
        it('text', 'Fillable PDF form', 'Fields become real PDF form fields', () => this.download('form'), !this.items.some(i => isField(i.type))),
        it('template', 'Template (.json)', 'Field layout to reuse or store in your backend', () => downloadBytes(new TextEncoder().encode(JSON.stringify(this.getTemplate(), null, 2)), this.docName.replace(/\.pdf$/i, '') + '.template.json', 'application/json')));
    }
    async download(kind) {
      const busy = this.busy('Building PDF…');
      try {
        const bytes = await this.buildPdf({ flatten: kind !== 'form', audit: false });
        downloadBytes(bytes, this.docName.replace(/\.pdf$/i, '') + (kind === 'form' ? '_fillable.pdf' : '_edited.pdf'));
        this.log(kind === 'form' ? 'Downloaded fillable PDF' : 'Downloaded PDF', this.user);
      } catch (e) { console.error(e); this.toast('Could not build the PDF: ' + e.message, true); } finally { busy(); }
    }
    toggleMenu(e, menu) { if (this.$menu) return this.closeMenu(); this.$menu = menu; e.currentTarget.parentNode.append(menu); }
    closeMenu() { if (this.$menu) { this.$menu.remove(); this.$menu = null; } }

    /** Build the output PDF. flatten=false turns signer fields into AcroForm fields. audit=true appends the audit-trail page. */
    async buildPdf({ flatten = true, audit = false, fields = true } = {}) {
      const { PDFDocument, StandardFonts, rgb, degrees, LineCapStyle, BlendMode } = this.PDFLib;
      const out = await PDFDocument.create();
      out.setTitle(this.docName.replace(/\.pdf$/i, '')); out.setProducer('PDFE'); out.setCreator('PDFE');
      const libDocs = []; const libDoc = async i => (libDocs[i] = libDocs[i] || await PDFDocument.load(this.sources[i].bytes, { ignoreEncryption: true, updateMetadata: false }));
      const font = await out.embedFont(StandardFonts.Helvetica), bold = await out.embedFont(StandardFonts.HelveticaBold);
      const imgCache = new Map();
      const png = async src => { if (!imgCache.has(src)) imgCache.set(src, await out.embedPng(src)); return imgCache.get(src); };
      const col = hex => rgb(...hexToRgb(hex));
      const canEncode = (f, s) => { try { f.encodeText(s); return true; } catch (e) { return false; } };
      const textImage = (str, sizePt, color, isBold) => { // fallback for characters the standard fonts can't encode
        const c = document.createElement('canvas'); const k = 4; const x = c.getContext('2d'); const fnt = `${isBold ? 700 : 400} ${sizePt * k}px Helvetica, Arial, sans-serif`;
        x.font = fnt; c.width = Math.ceil(x.measureText(str).width) + 4; c.height = Math.ceil(sizePt * k * 1.3);
        x.font = fnt; x.fillStyle = color; x.textBaseline = 'alphabetic'; x.fillText(str, 2, sizePt * k * 0.97); return { url: c.toDataURL('image/png'), w: c.width / k, h: c.height / k };
      };
      const drawLine1 = async (page, str, x, y, size, f, color, maxW) => { // y = baseline
        if (canEncode(f, str)) { let s = size; while (maxW && f.widthOfTextAtSize(str, s) > maxW && s > 4) s -= 0.25; page.drawText(str, { x, y, size: s, font: f, color: col(color) }); return; }
        const ti = textImage(str, size, color, f === bold); let w = ti.w, hh = ti.h; if (maxW && w > maxW) { hh *= maxW / w; w = maxW; }
        const sc = hh / ti.h; page.drawImage(await png(ti.url), { x: x - 2 * sc, y: y - (hh - 0.97 * size * sc), width: w, height: hh });
      };
      const form = flatten ? null : out.getForm();
      const usedNames = new Set(); const fname = base => { let b = (base || 'field').replace(/[^\w -]/g, '').trim().replace(/\s+/g, '_') || 'field', n = b, i = 2; while (usedNames.has(n)) n = `${b}_${i++}`; usedNames.add(n); return n; };
      const outPages = [];
      for (const p of this.pages) {
        const total = (p.baseRot + p.rot) % 360; let page, ox = 0, oy = 0, DW, DH;
        if (p.src < 0) { [DW, DH] = this.dims(p); page = out.addPage([DW, DH]); }
        else if (total === 0) {
          const [cp] = await out.copyPages(await libDoc(p.src), [p.index]); page = out.addPage(cp); page.setRotation(degrees(0));
          const cb = page.getCropBox(); ox = cb.x; oy = cb.y; DW = cb.width; DH = cb.height;
        } else {
          const sp = (await libDoc(p.src)).getPage(p.index); const cb = sp.getCropBox(); const W = cb.width, H = cb.height;
          const emb = await out.embedPage(sp, { left: cb.x, bottom: cb.y, right: cb.x + W, top: cb.y + H });
          [DW, DH] = total % 180 ? [H, W] : [W, H]; page = out.addPage([DW, DH]);
          const place = { 90: { x: 0, y: W, r: -90 }, 180: { x: W, y: H, r: 180 }, 270: { x: H, y: 0, r: 90 } }[total];
          page.drawPage(emb, { x: place.x, y: place.y, rotate: degrees(place.r) });
        }
        outPages.push(page);
        const box = it => { const x = ox + it.x * DW, w = it.w * DW, hh = it.h * DH, top = oy + DH - it.y * DH; return { x, y: top - hh, w, h: hh, top }; };
        const items = this.items.filter(i => i.pageId === p.id);
        // draw annotations first (whiteout under text), then fields
        const zOrder = t => t === 'whiteout' ? 0 : t === 'highlight' ? 1 : isField(t) ? 3 : 2;
        for (const it of items.slice().sort((a, b) => zOrder(a.type) - zOrder(b.type))) {
          const b = box(it);
          const imgContain = async src => { const im = await png(src); const s = Math.min(b.w / im.width, b.h / im.height); const w = im.width * s, hh = im.height * s; page.drawImage(im, { x: b.x + (b.w - w) / 2, y: b.y + (b.h - hh) / 2, width: w, height: hh }); };
          const tick = (d, color, sw) => page.drawSvgPath(d, { x: b.x, y: b.top, scale: Math.min(b.w, b.h) / 24, borderColor: col(color), borderWidth: sw, borderLineCap: LineCapStyle.Round });
          switch (it.type) {
            case 'whiteout': page.drawRectangle({ x: b.x, y: b.y, width: b.w, height: b.h, color: rgb(1, 1, 1) }); break;
            case 'highlight': page.drawRectangle({ x: b.x, y: b.y, width: b.w, height: b.h, color: col(it.color || '#ffe14d'), opacity: 0.45, blendMode: BlendMode.Multiply }); break;
            case 'rect': { const sw = it.sw || 1.5; page.drawRectangle({ x: b.x + sw / 2, y: b.y + sw / 2, width: b.w - sw, height: b.h - sw, borderColor: col(it.color || '#111111'), borderWidth: sw }); break; }
            case 'pen': page.drawSvgPath(smoothPath(it.points.map(([x, y]) => [x * b.w, y * b.h])), { x: b.x, y: b.top, borderColor: col(it.color), borderWidth: it.sw, borderLineCap: LineCapStyle.Round }); break;
            case 'check': tick('M4 12.5L9 17.5L20 6.5', it.color || '#111111', 2.6); break;
            case 'cross': tick('M5 5L19 19M19 5L5 19', it.color || '#111111', 2.6); break;
            case 'mysig': case 'image': if (it.src) { const im = await png(it.src); page.drawImage(im, { x: b.x, y: b.y, width: b.w, height: b.h }); } break;
            case 'atext': {
              const f = it.bold ? bold : font, fsz = it.fontSize || 12;
              const measure = s => { try { return f.widthOfTextAtSize(s, fsz); } catch (e) { return s.length * fsz * 0.55; } };
              const lines = wrapLines(it.text || '', b.w, measure); let y = b.top - fsz * 0.97;
              for (const ln of lines) { if (ln) await drawLine1(page, ln, b.x, y, fsz, f, it.color || '#111111'); y -= fsz * 1.25; }
              break;
            }
            case 'stamp': {
              const c = it.color || '#1f9d6b'; page.drawRectangle({ x: b.x + 1, y: b.y + 1, width: b.w - 2, height: b.h - 2, borderColor: col(c), borderWidth: 2, opacity: 0 });
              const str = String(it.text || '').toUpperCase(); let s = b.h * 0.42; if (canEncode(bold, str)) { while (bold.widthOfTextAtSize(str, s) > b.w - 8 && s > 4) s -= 0.25; }
              const tw = canEncode(bold, str) ? bold.widthOfTextAtSize(str, s) : str.length * s * 0.6;
              await drawLine1(page, str, b.x + (b.w - tw) / 2, b.y + (b.h - s * 0.72) / 2, s, bold, c, b.w - 8);
              break;
            }
            default: { // signer fields
              if (!fields) break;
              if (!flatten) { this.addFormField(form, page, it, b, font, fname, rgb); break; }
              if (!this.filled(it)) break;
              if (it.type === 'signature' || it.type === 'initials') await imgContain(it.value);
              else if (it.type === 'checkbox') tick('M4 12.5L9 17.5L20 6.5', '#111111', 2.6);
              else { const fsz = it.fontSize || 11; await drawLine1(page, String(it.value), b.x + 2, b.y + (b.h - fsz * 0.72) / 2, fsz, font, '#111111', b.w - 3); }
            }
          }
        }
        if (audit) page.drawText(`Document ID: ${this.docId}`, { x: ox + 14, y: oy + 8, size: 6.5, font, color: rgb(0.55, 0.57, 0.62) });
      }
      if (form) form.updateFieldAppearances(font);
      if (audit) await this.drawAudit(out, font, bold, png);
      return out.save();
    }
    addFormField(form, page, it, b, font, fname, rgb) {
      const rect = { x: b.x, y: b.y, width: b.w, height: b.h, borderWidth: 0, backgroundColor: rgb(0.93, 0.95, 1) };
      const name = fname(it.label || it.type);
      if (it.type === 'checkbox') { const cb = form.createCheckBox(name); cb.addToPage(page, { ...rect, borderWidth: 1, borderColor: rgb(0.4, 0.45, 0.55) }); if (it.value) cb.check(); if (it.required) cb.enableRequired(); return; }
      if (it.type === 'dropdown') { const dd = form.createDropdown(name); dd.addOptions(it.options || []); dd.addToPage(page, { ...rect, font }); if (it.value) dd.select(it.value); dd.setFontSize(it.fontSize || 11); if (it.required) dd.enableRequired(); return; }
      const tf = form.createTextField(name);
      if (it.value && !['signature', 'initials'].includes(it.type)) tf.setText(String(it.value));
      tf.addToPage(page, { ...rect, font }); tf.setFontSize(['signature', 'initials'].includes(it.type) ? 0 : (it.fontSize || 11));
      if (it.required) tf.enableRequired();
    }
    async drawAudit(out, font, bold, png) {
      const { rgb } = this.PDFLib; const W = 612, H = 792, M = 54;
      let page = out.addPage([W, H]), y = H - M;
      const gray = rgb(0.38, 0.41, 0.48), ink = rgb(0.1, 0.13, 0.19), line = rgb(0.86, 0.88, 0.92);
      const safe = s => String(s).replace(/[\u201C\u201D\u201E]/g, '"').replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '?');
      const newPage = () => { page = out.addPage([W, H]); y = H - M; };
      const need = n => { if (y - n < M) newPage(); };
      const txt = (s, x, size = 9.5, f = font, c = ink) => page.drawText(safe(s), { x, y, size, font: f, color: c });
      txt('Audit trail', M, 20, bold); y -= 16; txt('Certificate of completion', M, 10, font, gray); y -= 26;
      page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: line }); y -= 22;
      const kv = (k, v) => { need(16); txt(k, M, 9, font, gray); const lines = wrapLines(safe(v), W - M - 190, s => font.widthOfTextAtSize(s, 9.5)); lines.forEach((l, i) => { if (i) { y -= 13; need(13); } txt(l, 190); }); y -= 17; };
      kv('Document', this.docName); kv('Document ID', this.docId); kv('Pages', String(this.pages.length));
      kv('Original SHA-256', this.docHash || 'n/a');
      kv('Status', 'Completed'); kv('Completed', `${stamp(new Date(this.completedAt || Date.now()))} ${tz()}`);
      kv('Sender', this.user);
      y -= 8; need(30); txt('Signers', M, 13, bold); y -= 20;
      for (const rid of this.signOrder) {
        const s = this.signers[rid]; need(78);
        page.drawRectangle({ x: M, y: y - 60, width: W - 2 * M, height: 70, borderColor: line, borderWidth: 1 });
        const top = y; y -= 6; txt(s.name, M + 12, 11, bold); y -= 14; txt(`${this.role(rid).name}${s.email ? '  ·  ' + s.email : ''}`, M + 12, 9, font, gray);
        y -= 13; txt(`Signed ${s.completedAt ? stamp(new Date(s.completedAt)) : '-'} ${tz()}`, M + 12, 9, font, gray);
        y -= 13; const ua = s.ua || ''; txt(ua.length > 70 ? ua.slice(0, 70) + '...' : ua, M + 12, 7.5, font, gray);
        if (s.sig || s.ini) { const im = await png(s.sig || s.ini); const sc = Math.min(150 / im.width, 44 / im.height); page.drawImage(im, { x: W - M - 12 - im.width * sc, y: top - 52, width: im.width * sc, height: im.height * sc }); }
        y = top - 82;
      }
      y -= 4; need(30); txt('Event history', M, 13, bold); y -= 20;
      for (const a of this.audit) {
        const lines = wrapLines(safe(a.action), W - M - 300, s => font.widthOfTextAtSize(s, 9)); need(13 * lines.length + 6);
        txt(stamp(new Date(a.t)), M, 8.5, font, gray); txt(safe(a.actor).slice(0, 26), M + 110, 9, bold);
        lines.forEach((l, i) => { if (i) y -= 12; txt(l, M + 250, 9); }); y -= 15;
      }
      y -= 10; need(40);
      const note = 'Timestamps are from the signing device clock. The SHA-256 fingerprint identifies the original file that was uploaded for signing.';
      wrapLines(note, W - 2 * M, s => font.widthOfTextAtSize(s, 8)).forEach(l => { txt(l, M, 8, font, gray); y -= 11; });
    }

    /* ---------- sample ---------- */
    async loadSample() {
      const { PDFDocument, StandardFonts, rgb } = this.PDFLib;
      const doc = await PDFDocument.create(); const f = await doc.embedFont(StandardFonts.Helvetica), b = await doc.embedFont(StandardFonts.HelveticaBold);
      const W = 612, H = 792, M = 64; const ink = rgb(0.12, 0.14, 0.2), gray = rgb(0.42, 0.45, 0.52);
      let page = doc.addPage([W, H]), y = H - 72;
      const para = (t, size = 10.5, font = f, color = ink, gap = 8) => { for (const l of wrapLines(t, W - 2 * M, s => font.widthOfTextAtSize(s, size))) { page.drawText(l, { x: M, y, size, font, color }); y -= size * 1.45; } y -= gap; };
      page.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: rgb(0.18, 0.36, 1) });
      page.drawText('NORTHWIND STUDIO PTY LTD', { x: M, y, size: 9, font: b, color: gray }); y -= 30;
      page.drawText('Consulting Services Agreement', { x: M, y, size: 22, font: b, color: ink }); y -= 34;
      para('This Consulting Services Agreement (the "Agreement") is entered into on the date of the last signature below between Northwind Studio Pty Ltd ("Consultant") and the client named below ("Client").');
      page.drawText('Client name:', { x: M, y, size: 10.5, font: b, color: ink }); page.drawLine({ start: { x: M + 72, y: y - 3 }, end: { x: M + 300, y: y - 3 }, thickness: 0.6, color: gray });
      const clientNameY = y; y -= 26;
      page.drawText('Company:', { x: M, y, size: 10.5, font: b, color: ink }); page.drawLine({ start: { x: M + 72, y: y - 3 }, end: { x: M + 300, y: y - 3 }, thickness: 0.6, color: gray });
      const companyY = y; y -= 32;
      const sec = (t, body) => { page.drawText(t, { x: M, y, size: 12, font: b, color: ink }); y -= 18; para(body); };
      sec('1. Services', 'Consultant will provide product design and front-end development services as described in Schedule A, including discovery workshops, interface design, prototyping and implementation support. Changes to scope must be agreed in writing by both parties.');
      sec('2. Fees and payment', 'Client will pay Consultant a fixed fee of AUD 18,500 (plus GST) in three instalments: 40% on signing, 40% on design approval and 20% on delivery. Invoices are payable within 14 days of issue.');
      page.drawText('Payment plan:', { x: M, y, size: 10.5, font: b, color: ink }); const planY = y; y -= 26;
      sec('3. Term', 'This Agreement starts on the effective date and continues until the services are completed, unless terminated earlier under section 6.');
      page.drawRectangle({ x: M, y: y - 30, width: W - 2 * M, height: 42, color: rgb(0.96, 0.97, 0.99) });
      const agreeY = y - 9; page.drawText('I have read and accept the payment terms in section 2.', { x: M + 30, y: agreeY, size: 10.5, font: f, color: ink });
      page.drawText('Initials:', { x: W - M - 120, y: 60, size: 9, font: b, color: gray }); page.drawText('Initials:', { x: W - M - 120, y: 40, size: 9, font: b, color: gray });
      page = doc.addPage([W, H]); y = H - 72;
      sec('4. Intellectual property', 'On full payment, all deliverables created specifically for Client under this Agreement are assigned to Client. Consultant keeps ownership of its pre-existing tools, libraries and know-how, and grants Client a perpetual licence to use them as part of the deliverables.');
      sec('5. Confidentiality', 'Each party will keep the other party\'s confidential information secret and use it only for the purposes of this Agreement. This obligation survives termination for three years.');
      sec('6. Termination', 'Either party may terminate this Agreement with 14 days\' written notice. Client will pay for services performed up to the termination date.');
      sec('7. General', 'This Agreement is governed by the laws of Victoria, Australia. It is the entire agreement between the parties and may be signed electronically and in counterparts.');
      y -= 10; page.drawText('Signed by the parties', { x: M, y, size: 12, font: b, color: ink }); y -= 40;
      const col2 = W / 2 + 10; const sigY = y;
      for (const [x, t] of [[M, 'CLIENT'], [col2, 'CONSULTANT']]) {
        page.drawText(t, { x, y: sigY + 14, size: 8.5, font: b, color: gray });
        [['Signature', 0], ['Name', 58], ['Title', 92], ['Date', 126]].forEach(([l, d]) => { const ly = sigY - 40 - d; page.drawLine({ start: { x, y: ly }, end: { x: x + 220, y: ly }, thickness: 0.6, color: gray }); page.drawText(l, { x, y: ly - 11, size: 8, font: f, color: gray }); });
      }
      const bytes = await doc.save();
      await this.loadPdf(bytes, 'Consulting-Agreement.pdf');
      // pre-place fields to show off the editor
      this.roles = [{ id: 'r1', name: 'Client', color: COLORS[0] }, { id: 'r2', name: 'Consultant', color: COLORS[1] }]; this.activeRole = 'r1';
      const [p1, p2] = this.pages; const T = (pid, type, role, x, yb, w, hh, extra = {}) => {
        const d = DEF[type]; this.items.push({ id: uid(), type, pageId: pid, x: x / W, y: (H - yb - hh) / H, w: w / W, h: hh / H, roleId: role, label: d.label, required: type !== 'checkbox', fontSize: 11, value: '', ...extra });
      };
      T(p1.id, 'name', 'r1', M + 74, clientNameY - 2, 224, 18, { label: 'Client name' });
      T(p1.id, 'text', 'r1', M + 74, companyY - 2, 224, 18, { label: 'Company', validation: 'none' });
      T(p1.id, 'dropdown', 'r1', M + 84, planY - 5, 170, 19, { label: 'Payment plan', options: ['3 instalments (40/40/20)', '50% upfront, 50% on delivery', 'Pay in full upfront (5% off)'] });
      T(p1.id, 'checkbox', 'r1', M + 10, agreeY - 3, 14, 14, { label: 'Accept payment terms', required: true });
      T(p1.id, 'initials', 'r1', W - M - 80, 52, 50, 24, { label: 'Client initials' });
      T(p1.id, 'initials', 'r2', W - M - 80, 32, 50, 24, { label: 'Consultant initials' });
      for (const [x, r] of [[M, 'r1'], [col2, 'r2']]) {
        T(p2.id, 'signature', r, x, sigY - 38, 200, 40);
        T(p2.id, 'name', r, x, sigY - 96, 220, 17);
        T(p2.id, 'text', r, x, sigY - 130, 220, 17, { label: 'Title', required: false, validation: 'none' });
        T(p2.id, 'date', r, x, sigY - 164, 120, 17, { dateFormat: this.dateFmt });
      }
      this.items.push({ id: uid(), type: 'stamp', pageId: p1.id, x: (W - M - 130) / W, y: 56 / H, w: 130 / W, h: 34 / H, text: 'Draft', color: '#5b6375' });
      this.log('Applied sample field layout', this.user);
      this.renderAll();
      this.toast(`Sample loaded — try “${this.server ? 'Send for signature' : 'Sign document'}”, or edit the fields`);
    }

    /* ---------- ui helpers ---------- */
    log(action, actor = 'System', kind = 'doc') { this.audit.push({ t: Date.now(), actor, action, kind }); if (this.tab === 'activity') this.renderRight(); }
    toast(msg, err) { const t = h('div', { class: 'pse-toast' + (err ? ' err' : '') }, msg); this.$toasts.append(t); setTimeout(() => t.remove(), err ? 4200 : 2800); }
    busy(msg) { const b = h('div', { class: 'pse-busy' }, msg); this.root.append(b); return () => b.remove(); }
    modal(title, body, actions = [], cls = '', onDismiss) {
      const close = () => ov.remove();
      const dismiss = () => { close(); onDismiss && onDismiss(); };
      const ov = h('div', { class: 'pse-overlay', onpointerdown: e => { if (e.target === ov) dismiss(); } },
        h('div', { class: 'pse-modal ' + cls, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
          h('header', null, h('h3', null, title), h('button', { class: 'pse-btn ghost icon sm', title: 'Close', html: icon('x'), onclick: dismiss })),
          h('div', { class: 'content' }, body),
          h('footer', null, actions.map(a => h('button', { class: 'pse-btn' + (a.primary ? ' primary' : ''), onclick: a.onClick }, a.label)))));
      ov.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); dismiss(); } if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { const p = actions.find(a => a.primary); p && p.onClick(); } });
      this.root.append(ov);
      return { close, el: ov };
    }
  }

  global.PDFSignEditor = {
    version: '1.0.0',
    mount(el, opts) { return new Editor(typeof el === 'string' ? document.querySelector(el) : el, opts); },
    Editor,
  };
})(typeof window !== 'undefined' ? window : globalThis);
