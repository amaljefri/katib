// تشفير إشعارات الويب وتوقيعها (RFC 8291 و RFC 8292) بأدوات التشفير المدمجة، دون مكتبات خارجية.
const te = new TextEncoder(), S = crypto.subtle, EC = { name: 'ECDH', namedCurve: 'P-256' };
export const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const cat = (...a) => { const r = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { r.set(x, o); o += x.length; } return r; };
async function hkdf(salt, ikm, info, bytes) {
  return new Uint8Array(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await S.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), bytes * 8));
}

// يعيد جسم الرسالة المشفّر الذي لا يفتحه إلا جهاز المستلم.
export async function encrypt(text, { p256dh, auth }, { salt = crypto.getRandomValues(new Uint8Array(16)), keys } = {}) {
  const ua = unb64(p256dh), k = keys || await S.generateKey(EC, true, ['deriveBits']);
  const pub = new Uint8Array(await S.exportKey('raw', k.publicKey));
  const shared = new Uint8Array(await S.deriveBits({ name: 'ECDH', public: await S.importKey('raw', ua, EC, false, []) }, k.privateKey, 256));
  const ikm = await hkdf(unb64(auth), shared, cat(te.encode('WebPush: info\0'), ua, pub), 32);
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const body = await S.encrypt({ name: 'AES-GCM', iv: nonce }, await S.importKey('raw', cek, 'AES-GCM', false, ['encrypt']), cat(te.encode(text), new Uint8Array([2])));
  return cat(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, new Uint8Array(body)); // حجم السجل 4096
}

const SIGN = { name: 'ECDSA', namedCurve: 'P-256' };
export async function newKeys() {
  const k = await S.generateKey(SIGN, true, ['sign', 'verify']);
  return { public: b64(await S.exportKey('raw', k.publicKey)), private: await S.exportKey('jwk', k.privateKey) };
}
// توقيع يثبت لخدمة الإشعارات أن المرسل هو كاتب.
export async function vapid(endpoint, pub, jwk, subject, now = Date.now()) {
  const j = (o) => b64(te.encode(JSON.stringify(o)));
  const head = `${j({ typ: 'JWT', alg: 'ES256' })}.${j({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const key = await S.importKey('jwk', { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }, SIGN, false, ['sign']);
  return `vapid t=${head}.${b64(await S.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(head)))}, k=${pub}`;
}
