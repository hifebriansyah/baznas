// Run the Worker on this machine against a SQLite file, no Cloudflare needed (Node 22+).
//
//   AUTH_SECRET=dev SQLITE_PATH=/tmp/pendis_dev.db node baznas/worker/dev.mjs      # http://localhost:8787
//
// The file must already have the schema (run backend/app/migrate.py once on it, or point at the dev database the old
// backend made). `env.DB` below behaves like a D1 binding: prepare(sql).bind(...).all() and batch([...]) in one transaction.
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import worker from './api.js';

const path = process.env.SQLITE_PATH || 'pendis.db';
const port = Number(process.env.PORT || 8787);
const sqlite = new DatabaseSync(path);
sqlite.exec('PRAGMA foreign_keys = ON');

class Statement {
  constructor(sql) { this.sql = sql; this.params = []; }
  bind(...params) { this.params = params; return this; }
  async all() { return { results: sqlite.prepare(this.sql).all(...this.params) }; }
}
const DB = {
  prepare: (sql) => new Statement(sql),
  async batch(statements) {
    sqlite.exec('BEGIN');
    try {
      const out = statements.map((s) => ({ results: sqlite.prepare(s.sql).all(...s.params) }));
      sqlite.exec('COMMIT');
      return out;
    } catch (e) {
      sqlite.exec('ROLLBACK');
      throw e;
    }
  },
};
const env = { DB, AUTH_SECRET: process.env.AUTH_SECRET || 'dev', ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS || '*' };

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const request = new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
  const response = await worker.fetch(request, env);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log(`Worker on http://localhost:${port} (${path})`));
