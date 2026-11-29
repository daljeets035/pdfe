// React / Next.js wrapper.  npm i pdfjs-dist pdf-lib
// Copy editor.js + editor.css into your project (e.g. src/pdf-sign/) and import them.
// In Next.js render this component with dynamic(() => import('./PdfSignEditor'), { ssr: false }).
import { useEffect, useRef } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import * as PDFLib from 'pdf-lib';
import './pdf-sign/editor.css';
import './pdf-sign/editor.js'; // defines window.PDFSignEditor

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

export default function PdfSignEditor({ file, fileName, user, onComplete, onTemplateSave, template, height = '100vh' }) {
  const host = useRef(null);
  const editor = useRef(null);

  useEffect(() => {
    editor.current = window.PDFSignEditor.mount(host.current, {
      pdfjsLib, PDFLib,
      userName: user?.name, userEmail: user?.email,
      onComplete: (r) => onComplete?.(r),
      onTemplateSave: (t) => onTemplateSave?.(t),
    });
    return () => editor.current?.destroy();
  }, []);

  useEffect(() => {
    if (!file || !editor.current) return;
    editor.current.loadPdf(file, fileName).then(() => {
      if (template) editor.current.applyTemplate(template);
    });
  }, [file]);

  return <div ref={host} style={{ height }} />;
}

/* Usage:
  <PdfSignEditor
    file="/api/documents/123/file"            // URL, File, Blob or ArrayBuffer
    fileName="contract.pdf"
    user={{ name: 'Alex Sender', email: 'alex@example.com' }}
    onComplete={async ({ pdfBytes, fileName, audit, signers }) => {
      const fd = new FormData();
      fd.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), fileName);
      fd.append('meta', JSON.stringify({ audit, signers }));
      await fetch('/api/documents/123/signed', { method: 'POST', body: fd });
    }}
  />
*/
