// خادم محلي للتجربة: يعرض الموقع ويحاكي Supabase ودخول Google فوق قاعدة Postgres في الذاكرة.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeDb, rpc, authUser } from './db.mjs';

const ROOT = fileURLToPath(new URL('../site', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export async function serve(port = 5173) {
  const db = await makeDb();
  const tokenFor = async (email, method = 'oauth') => {
    let id = (await db.query('select id from auth.users where email = $1', [email])).rows[0]?.id;
    if (!id) id = await authUser(db, email);
    const now = Math.floor(Date.now() / 1000);
    const access_token = `${b64({ alg: 'none' })}.${b64({ sub: id, exp: now + 86400, amr: [{ method, timestamp: now }] })}.x`;
    return { access_token, refresh_token: access_token, token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, user: { id, email, aud: 'authenticated', role: 'authenticated', created_at: new Date().toISOString() } };
  };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), send = (s, b, t = 'application/json') => { res.writeHead(s, { 'Content-Type': t }); res.end(typeof b === 'string' || Buffer.isBuffer(b) ? b : JSON.stringify(b)); };
    try {
      if (url.pathname === '/auth/v1/settings') return send(200, { external: { google: true }, passkeys_enabled: false });
      if (url.pathname === '/auth/v1/authorize') {
        const email = url.searchParams.get('email') || /dev_email=([^;]+)/.exec(req.headers.cookie || '')?.[1];
        if (!email) return send(200, `<meta charset="utf-8"><form><h3>دخول تجريبي بدل Google</h3><input type="hidden" name="redirect_to" value="${url.searchParams.get('redirect_to')?.replace(/[<>"&]/g, '')}"><input name="email" type="email" value="test@example.com"><button>دخول</button></form>`, TYPES['.html']);
        const to = new URL(url.searchParams.get('redirect_to'));
        if (to.hostname !== 'localhost' && to.hostname !== '127.0.0.1') return send(400, '', 'text/plain');
        to.searchParams.set('code', Buffer.from(decodeURIComponent(email)).toString('base64url'));
        res.writeHead(302, { Location: to.href }); return res.end();
      }
      if (req.method === 'PUT' && url.pathname === '/auth/v1/user') {
        let raw = ''; for await (const c of req) raw += c;
        const { sub } = JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url'));
        await db.query(`update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 6)) where id = $1`, [sub, JSON.parse(raw).password]);
        return send(200, { id: sub, aud: 'authenticated' });
      }
      if (req.method === 'POST') {
        let raw = ''; for await (const c of req) raw += c;
        const body = raw ? JSON.parse(raw) : {};
        if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
          const ok = (await db.query('select 1 from auth.users where email = $1 and encrypted_password = extensions.crypt($2, encrypted_password)', [body.email, body.password])).rows.length;
          return ok ? send(200, await tokenFor(body.email, 'password')) : send(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
        }
        if (url.pathname === '/auth/v1/token') return send(200, await tokenFor(Buffer.from(body.auth_code, 'base64url').toString()));
        if (url.pathname === '/auth/v1/logout') return send(204, '');
        const fn = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1];
        if (fn) {
          let sub, amr; try { ({ sub, amr } = JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url'))); } catch { /* زائر */ }
          try { return send(200, JSON.stringify(await rpc(db, sub, fn, body, { role: sub ? 'authenticated' : 'anon', otpAt: amr?.[0]?.timestamp, method: amr?.[0]?.method }))); } catch (e) { return send(400, { message: e.message, code: e.code }); }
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
if (process.argv[1] === fileURLToPath(import.meta.url)) { await serve(+process.env.PORT || 5173); console.log('http://localhost:5173'); }
