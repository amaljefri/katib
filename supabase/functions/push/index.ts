// يستقبل من قاعدة البيانات (وحدها) قائمة إشعارات، فيشفّر كل واحد ويرسله إلى جهاز صاحبه.
import { encrypt, newKeys, vapid } from './webpush.js';

const SITE = 'https://amaljefri.github.io/katib/';
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
async function rpc(fn: string, args = {}) {
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn} ${r.status}`);
  return r.json();
}
type Config = { secret: string; public: string | null; private: JsonWebKey | null };
let config: Config | null = null;
// المفتاحان يُصنعان هنا أول مرة ويُحفظان في القاعدة، فلا يراهما أحد.
async function load(): Promise<Config> {
  if (config) return config;
  let c = await rpc('kt_push_config');
  if (!c.public) { const k = await newKeys(); c = await rpc('kt_push_init', { p_public: k.public, p_private: k.private }); }
  return config = c;
}

type Item = { endpoint: string; p256dh: string; auth: string; body: string; url: string };
async function send(i: Item, c: Config) {
  const r = await fetch(i.endpoint, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000),
    headers: { Authorization: await vapid(i.endpoint, c.public, c.private, SITE), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '259200', Urgency: 'high' },
    body: await encrypt(JSON.stringify({ body: i.body, url: i.url }), i) });
  if (r.status === 404 || r.status === 410) await rpc('kt_push_gone', { p_endpoint: i.endpoint }); // الجهاز ألغى الإشعارات
  else if (!r.ok) console.error('push', new URL(i.endpoint).host, r.status, (await r.text()).slice(0, 200));
}

Deno.serve(async (req: Request) => {
  try {
    const c = await load();
    if (req.method !== 'POST' || req.headers.get('x-katib-secret') !== c.secret) return new Response(null, { status: 401 });
    const { items = [] } = await req.json();
    // @ts-ignore متوفر في خوادم Supabase
    EdgeRuntime.waitUntil(Promise.all(items.map((i: Item) => send(i, c).catch((e) => console.error('push', e.message)))));
    return Response.json({ ok: true, n: items.length });
  } catch (e) { console.error('push', (e as Error).message); return new Response(null, { status: 500 }); }
});
