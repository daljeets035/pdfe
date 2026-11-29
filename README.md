# PDFE — PDF editor & e-signature

**Live editor:** https://daljeets035.github.io/pdfe/ (runs in the browser. Sending by email needs the PDFE server below.)

## Send documents to clients to sign by email

1. Upload a PDF, add signer fields (Signature, Name, Date…) for each signer role.
2. Click **Send for signature**, then enter each client's name and email, an optional message, and the signing order.
3. Each client gets an email with a private link. They open it, review, sign in the browser (no account needed) and click **Finish & submit**.
4. With **Sign in this order** ticked, the next signer is emailed automatically after the previous one signs. You get an email each time someone signs.
5. When everyone has signed, **everyone gets the completed PDF as an email attachment**. The PDF includes an audit-trail certificate with server timestamps, IP addresses and the document fingerprint.
6. Use **Sent** to see the status of every document, copy signing links, send reminders, void a request, or download the signed PDF.

Extras: an optional **access code** per signer (a second check, shared by phone or text), **decline to sign** with a reason, **automatic reminders** (every 3 days, up to 3 times), and **expiry** of links.

### Run the server

Needs Node.js 18 or newer and nothing else. There are no npm packages to install.

```bash
cp .env.example .env      # then fill in your email settings
npm start                 # → http://localhost:8080
```

On first start the server prints an **access key** (also saved to `data/admin-key.txt`). Enter it once in the editor when you send your first document. Only people with the key can send documents; your clients don't need it.

### Email settings (choose one)

| Option | Settings |
|---|---|
| **Gmail** (paid hosting or your own server only) | Turn on 2-step verification, create an App Password at myaccount.google.com/apppasswords, then set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER=you@gmail.com`, `SMTP_PASS=<app password>`, `FROM_EMAIL=you@gmail.com` |
| **Brevo** (free 300 per day, works on Render free) | Create an account, verify your sender email, create an API key, then set `BREVO_API_KEY=…` and `FROM_EMAIL=<verified email>` |
| **Any SMTP** (Outlook, Zoho, cPanel hosting, Amazon SES, Mailgun) | `SMTP_HOST`, `SMTP_PORT` (587 or 465), `SMTP_USER`, `SMTP_PASS`, `FROM_EMAIL` |
| **Resend** | `RESEND_API_KEY=…` plus a verified domain |

If no email is configured, the app still works and gives you the signing links to copy and send yourself.

### Put it online for free

Uses three free accounts: **Neon** (stores documents), **Brevo** (sends emails, 300 a day) and **Render** (runs the server). You don't need a credit card for any of them.

1. **Neon** (neon.com): sign up, create a project, click **Connect** and copy the connection string (`postgresql://…neon.tech/neondb?sslmode=require`).
2. **Brevo** (brevo.com): sign up, then go to **Senders, domains & dedicated IPs → Senders** and add and verify the email address your clients will see. Then go to **SMTP & API → API keys** and create a key (`xkeysib-…`).
3. **Render** (render.com): sign up with GitHub, choose **New → Blueprint**, pick this repo and paste the values:
   - `DATABASE_URL` = the Neon connection string
   - `BREVO_API_KEY` = the Brevo key
   - `FROM_EMAIL` = the email you verified in Brevo
4. After it deploys, open `https://<your-service>.onrender.com`. Your **access key** is the `ADMIN_KEY` value on the service's **Environment** tab.

Free-plan limits: the server sleeps after 15 minutes without visits, and the next visit takes about a minute to wake it. Automatic reminders only run while it is awake, but the **Send reminder** button always works. Gmail and other SMTP servers can't be used on Render's free plan because it blocks SMTP ports, so use Brevo.

### Other hosting

- **Paid Render or any VPS:** without `DATABASE_URL`, documents are stored on disk in `DATA_DIR`, so attach a persistent disk. SMTP (Gmail App Password and similar) works on paid plans.
- **Docker:** `docker build -t pdfe . && docker run -p 8080:8080 -v pdfe-data:/data --env-file .env pdfe`
- **Your own server:** `npm start` behind Nginx or Caddy with HTTPS, and set `PUBLIC_URL=https://sign.yourdomain.com`.

To use the GitHub Pages editor with your server, set `ALLOWED_ORIGINS=https://daljeets035.github.io` on the server and `window.PDFE_API = 'https://your-server/'` in `index.html`. Hosting the editor on the server itself (the default) is simpler.


An embeddable PDF editor and e-signature component, similar to signNow's editor. It runs entirely in the browser using **pdf.js** (rendering) and **pdf-lib** (writing PDFs). It has no framework dependency, so it works in React, Next.js, Vue, Angular, Svelte, or plain HTML.

## What's included

| Area | Features |
|---|---|
| **Signer fields** | Signature, Initials, Full name, Email, Date signed (auto-filled, 5 formats), Text (with validation: number, email, phone, letters, postcode), Checkbox, Dropdown. Each field has required/optional, label, font size, signer role and a pre-filled value. |
| **Edit & sign (sender)** | Add text (font size, colour, bold, multi-line), sign it yourself, check and cross marks, highlight, whiteout (covers existing text so you can type over it), rectangle, freehand drawing, images, stamps (Approved, Rejected, Paid…). |
| **Signatures** | Draw (smoothed ink, 3 colours), type (6 handwriting fonts) or upload an image (background removed automatically). Signatures can be saved on the device for reuse. Later fields are signed with one click. |
| **Multiple signers** | Unlimited roles, each with its own colour, plus a signing order. Signers sign one after another on the same device, with guided "Next field" navigation, a progress bar, required-field and validation checks, and a hand-off screen between signers. |
| **Audit trail** | Every action is logged with a timestamp. The completed PDF gets a *Certificate of completion* page with the document ID, the SHA-256 of the original file, each signer's name, email, time, device and signature, and the full event history. The document ID is also stamped on every page. |
| **Templates** | Save a field layout as a template (stored in localStorage) and re-apply it to any similar PDF. Templates can be exported and imported as JSON, so you can store them in your own backend. |
| **Pages** | Thumbnails, rotate, reorder, delete, insert a blank page, merge more PDFs (via a button or drag-and-drop). |
| **Editor** | Drag tools onto the page or click to place, move and resize, snap-to-square checkboxes, aspect-locked images, copy to all pages, duplicate, undo and redo (80 steps), keyboard shortcuts, zoom (Ctrl + scroll, fit width), lazy page rendering for large PDFs, responsive layout. |
| **Output** | Flattened PDF (everything burned in), **fillable PDF** (your fields become real AcroForm fields that work in Acrobat or Preview), signed PDF with audit trail, template JSON. Vector content is preserved. Characters outside Latin-1 fall back to an image, so any language renders correctly. |

## Repository layout

```
index.html            demo page (open via a static server)
editor.js / editor.css  the component
vendor/               pdf.js + pdf-lib builds
examples/             React, Vue and Node upload examples
standalone/pdfe.html  single-file build with everything inlined (opens offline)
```

## Quick start (plain HTML)

Open `index.html` through any static server (for example `npx serve .`). It loads the files in `vendor/`. To host it for free, enable **GitHub Pages** on this repo (Settings → Pages → Deploy from branch `main`, root folder).

```html
<link rel="stylesheet" href="editor.css">
<div id="app" style="height:100vh"></div>
<script src="vendor/pdf-lib.min.js"></script>
<script src="editor.js"></script>
<script type="module">
  import * as pdfjsLib from './vendor/pdf.min.mjs';
  pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';
  const editor = PDFSignEditor.mount('#app', { pdfjsLib, PDFLib, userName: 'Alex' });
  // await editor.loadPdf('/files/contract.pdf');
</script>
```

## React, Next.js and Vue

Run `npm i pdfjs-dist pdf-lib`, copy `editor.js` and `editor.css` into your project, then use `examples/PdfSignEditor.jsx` or `examples/PdfSignEditor.vue`. In Next.js, load the component with `dynamic(..., { ssr: false })`.

## API

```js
const editor = PDFSignEditor.mount(elementOrSelector, {
  pdfjsLib, PDFLib,            // required (or set window.pdfjsLib / window.PDFLib)
  brand: 'Your App',           // top-bar name
  userName, userEmail,         // the sender, used in the audit trail and to pre-fill signer 1
  onComplete({ pdfBytes, fileName, audit, signers, template }) {},  // all signers finished
  onTemplateSave(template) {},
});

await editor.loadPdf(fileOrBlobOrArrayBufferOrUrl, 'name.pdf');
await editor.appendPdf(file);                 // merge
editor.applyTemplate(templateJson);           // apply a saved layout
editor.getTemplate();                         // current layout as JSON
await editor.buildPdf({ flatten: true, audit: false });  // Uint8Array
editor.openStartSigning();                    // open the signing flow
editor.destroy();
```

## Making it a full signNow-style service (backend)

The component covers the editor and the signing experience. The parts that need a server are listed below, and the template JSON plus `onComplete` are the hooks for each one.

1. **Send by email or link:** save the PDF and the `getTemplate()` JSON, email each signer a unique tokenised link, then mount the editor with that PDF, apply the template, and call `startSigning([roleId], {...})` for that signer only. Upload the result after each signer finishes.
2. **Server-side evidence:** record the IP address, time and SHA-256 of the final file (see `examples/upload-signed-pdf.js`). For a tamper-evident seal, digitally sign the final PDF with a certificate on the server (for example with `@signpdf/signpdf` or a cloud HSM).
3. **Reminders, expiry, bulk send, payments (Stripe), team workspaces, SSO and Word to PDF conversion** are backend features and sit on top of this.

## Notes

- Password-protected PDFs need to be unlocked before editing.
- Existing form fields in an uploaded PDF are shown but not editable. Add new fields on top of them.
- Timestamps come from the signing device. Use server time in production.
- Licences: pdf.js is Apache-2.0 and pdf-lib is MIT.
