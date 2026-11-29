'use strict';
/*
 * Storage for envelopes (JSON) and their PDF files.
 *   DATABASE_URL=postgres://…neon.tech/…  → Neon Postgres over HTTPS (free plan works; nothing to install)
 *   otherwise                             → files in DATA_DIR (needs a persistent disk in production)
 */
const fs = require('fs');
const path = require('path');

function neonStore(url) {
  const u = new URL(url);
  const host = u.hostname.replace('-pooler.', '.'); // the HTTP endpoint lives on the direct host
  u.hostname = host;
  const conn = u.toString();
  async function q(query, params = []) {
    let last;
    for (let attempt = 0; attempt < 3; attempt++) { // the free plan scales to zero; first query may need a retry
      try {
        const r = await fetch(process.env.NEON_SQL_ENDPOINT || `https://${host}/sql`, { // endpoint override is for tests
          method: 'POST',
          headers: { 'content-type': 'application/json', 'Neon-Connection-String': conn, 'Neon-Raw-Text-Output': 'true', 'Neon-Array-Mode': 'true' },
          body: JSON.stringify({ query, params }),
        });
        const text = await r.text(); let j; try { j = JSON.parse(text); } catch (e) { j = { message: text }; }
        if (!r.ok) throw new Error(`Database error (${r.status}): ${j.message || text.slice(0, 200)}`);
        return j.rows || [];
      } catch (e) { last = e; if (/password|authentication|does not exist|syntax/i.test(e.message)) break; await new Promise(res => setTimeout(res, 800 * (attempt + 1))); }
    }
    throw last;
  }
  return {
    kind: 'neon (' + host.split('.')[0] + ')',
    async init() {
      await q('CREATE TABLE IF NOT EXISTS pdfe_envelopes (id text PRIMARY KEY, data text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())');
      await q('CREATE TABLE IF NOT EXISTS pdfe_files (envelope_id text NOT NULL, name text NOT NULL, content text NOT NULL, PRIMARY KEY (envelope_id, name))');
      await q('CREATE TABLE IF NOT EXISTS pdfe_kv (k text PRIMARY KEY, v text NOT NULL)');
    },
    async loadEnvelopes() { return (await q('SELECT data FROM pdfe_envelopes')).map(r => JSON.parse(r[0])); },
    async saveEnvelope(e) { await q('INSERT INTO pdfe_envelopes (id, data, updated_at) VALUES ($1, $2, now()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()', [e.id, JSON.stringify(e)]); },
    async deleteEnvelope(id) { await q('DELETE FROM pdfe_files WHERE envelope_id = $1', [id]); await q('DELETE FROM pdfe_envelopes WHERE id = $1', [id]); },
    async putFile(id, name, buf) { await q('INSERT INTO pdfe_files (envelope_id, name, content) VALUES ($1, $2, $3) ON CONFLICT (envelope_id, name) DO UPDATE SET content = EXCLUDED.content', [id, name, buf.toString('base64')]); },
    async getFile(id, name) { const r = await q('SELECT content FROM pdfe_files WHERE envelope_id = $1 AND name = $2', [id, name]); return r.length ? Buffer.from(r[0][0], 'base64') : null; },
    async getKv(k) { const r = await q('SELECT v FROM pdfe_kv WHERE k = $1', [k]); return r.length ? r[0][0] : null; },
    async setKv(k, v) { await q('INSERT INTO pdfe_kv (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v', [k, v]); },
  };
}

function diskStore(dir) {
  const envDir = path.join(dir, 'envelopes'), fileDir = path.join(dir, 'files');
  const write = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp'; fs.writeFileSync(tmp, data); fs.renameSync(tmp, file); };
  const safe = s => String(s).replace(/[^\w.-]/g, '_');
  return {
    kind: 'disk (' + dir + ')',
    async init() {
      fs.mkdirSync(envDir, { recursive: true }); fs.mkdirSync(fileDir, { recursive: true });
      const old = path.join(dir, 'db.json'); // migrate the single-file format used by v1.1
      if (fs.existsSync(old)) { try { for (const e of Object.values(JSON.parse(fs.readFileSync(old, 'utf8')).envelopes || {})) write(path.join(envDir, safe(e.id) + '.json'), JSON.stringify(e)); fs.renameSync(old, old + '.migrated'); } catch (e) { console.error('db.json migration failed', e.message); } }
    },
    async loadEnvelopes() { return fs.readdirSync(envDir).filter(f => f.endsWith('.json')).map(f => { try { return JSON.parse(fs.readFileSync(path.join(envDir, f), 'utf8')); } catch (e) { return null; } }).filter(Boolean); },
    async saveEnvelope(e) { write(path.join(envDir, safe(e.id) + '.json'), JSON.stringify(e)); },
    async deleteEnvelope(id) { fs.rmSync(path.join(envDir, safe(id) + '.json'), { force: true }); fs.rmSync(path.join(fileDir, safe(id)), { recursive: true, force: true }); },
    async putFile(id, name, buf) { write(path.join(fileDir, safe(id), safe(name)), buf); },
    async getFile(id, name) { try { return fs.readFileSync(path.join(fileDir, safe(id), safe(name))); } catch (e) { return null; } },
    async getKv(k) { try { return fs.readFileSync(path.join(dir, safe(k) + '.txt'), 'utf8').trim(); } catch (e) { return null; } },
    async setKv(k, v) { write(path.join(dir, safe(k) + '.txt'), v + '\n'); },
  };
}

module.exports = (env, dataDir) => (env.DATABASE_URL ? neonStore(env.DATABASE_URL) : diskStore(dataDir));
