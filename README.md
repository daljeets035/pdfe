# PDFE — PDF editor & e-signature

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
