// خادم محلي للتجربة: يعرض الموقع ويحاكي Supabase فوق قاعدة Postgres في الذاكرة. رمز الدخول دائماً 123456.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeDb, rpc } from './db.mjs';

const ROOT = fileURLToPath(new URL('../site', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export async function serve(port = 5173) {
  const db = await makeDb();
  const tokenFor = async (phone) => {
    phone = phone.replace('+', '');
    let id = (await db.query('select id from auth.users where phone = $1', [phone])).rows[0]?.id;
    if (!id) { id = randomUUID(); await db.query('insert into auth.users values ($1, $2)', [id, phone]); }
    const now = Math.floor(Date.now() / 1000);
    const access_token = `${b64({ alg: 'none' })}.${b64({ sub: id, exp: now + 86400, amr: [{ method: 'otp', timestamp: now }] })}.x`;
    return { access_token, refresh_token: access_token, token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, user: { id, phone, aud: 'authenticated', role: 'authenticated', created_at: new Date().toISOString() } };
  };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), send = (s, b, t = 'application/json') => { res.writeHead(s, { 'Content-Type': t }); res.end(typeof b === 'string' || Buffer.isBuffer(b) ? b : JSON.stringify(b)); };
    try {
      if (req.method === 'POST') {
        let raw = ''; for await (const c of req) raw += c;
        const body = raw ? JSON.parse(raw) : {};
        if (url.pathname === '/auth/v1/otp') return send(200, {});
        if (url.pathname === '/auth/v1/verify') return body.token === '123456' ? send(200, await tokenFor(body.phone)) : send(403, { code: 'otp_expired', msg: 'expired' });
        if (url.pathname === '/auth/v1/logout') return send(204, '');
        const fn = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1];
        if (fn) {
          let sub, amr; try { ({ sub, amr } = JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url'))); } catch { /* زائر */ }
          try { return send(200, JSON.stringify(await rpc(db, sub, fn, body, { role: sub ? 'authenticated' : 'anon', otpAt: amr?.[0]?.timestamp }))); } catch (e) { return send(400, { message: e.message, code: e.code }); }
        }
      }
      if (url.pathname === '/js/config.js') return send(200, `export const SUPABASE_URL=location.origin;export const SUPABASE_KEY='dev';`, TYPES['.js']);
      const p = join(ROOT, normalize(url.pathname === '/' ? '/index.html' : url.pathname));
      return p.startsWith(ROOT) ? send(200, await readFile(p), TYPES[extname(p)] || 'application/octet-stream') : send(404, '');
    } catch { return send(404, 'not found', 'text/plain'); }
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  return { server, db };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await serve(+process.env.PORT || 5173); console.log('http://localhost:5173 — رمز الدخول 123456'); }
