// قاعدة Postgres حقيقية داخل الذاكرة، مع محاكاة بيئة Supabase (الأدوار و auth.uid).
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

export async function makeDb() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, phone text unique);
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`);
  await db.exec(readFileSync(new URL('../supabase/migrations/0001_katib.sql', import.meta.url), 'utf8'));
  return db;
}

// ينفّذ استعلاماً بصلاحيات متصفح المستخدم.
export async function as(db, uid, sql, params = [], { role = 'authenticated', otpAt } = {}) {
  return db.transaction(async (tx) => {
    const claims = uid ? { sub: uid, amr: otpAt ? [{ method: 'otp', timestamp: otpAt }] : [] } : {};
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(`set local role ${role}`);
    return (await tx.query(sql, params)).rows;
  });
}

export async function rpc(db, uid, fn, args = {}, opt) {
  const keys = Object.keys(args);
  const vals = keys.map((k) => { const v = args[k]; return v && typeof v === 'object' && k === 'p_invites' ? JSON.stringify(v) : v; });
  if (!/^kt_[a-z_]+$/.test(fn) || keys.some((k) => !/^p_[a-z_]+$/.test(k))) throw new Error('bad rpc');
  const rows = await as(db, uid, `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, vals, opt);
  return rows[0]?.r;
}

export async function newUser(db, phone, first, last, pin = '2580') {
  const id = randomUUID();
  await db.query('insert into auth.users values ($1, $2)', [id, phone]);
  await rpc(db, id, 'kt_save_profile', { p_first: first, p_last: last });
  if (pin) await rpc(db, id, 'kt_set_pin', { p_pin: pin });
  return id;
}
export const uuid = randomUUID;
