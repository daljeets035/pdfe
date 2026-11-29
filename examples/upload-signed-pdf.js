// Minimal Node/Express endpoint that receives the signed PDF from onComplete.
// npm i express multer
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');

const app = express();
const upload = multer({ limits: { fileSize: 50 * 1024 * 1024 } });
fs.mkdirSync('signed', { recursive: true });

app.post('/api/documents/:id/signed', upload.single('file'), (req, res) => {
  const meta = JSON.parse(req.body.meta || '{}');
  const hash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  const path = `signed/${req.params.id}-${Date.now()}.pdf`;
  fs.writeFileSync(path, req.file.buffer);
  // Store server-side evidence too: who, when, IP, and the final file's hash.
  const record = { documentId: req.params.id, path, sha256: hash, ip: req.ip, receivedAt: new Date().toISOString(), ...meta };
  fs.writeFileSync(path + '.json', JSON.stringify(record, null, 2));
  res.json({ ok: true, sha256: hash });
});

app.listen(3000, () => console.log('Listening on http://localhost:3000'));
