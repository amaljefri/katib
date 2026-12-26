// Send SMS Hook: يرسل رمز الدخول عبر المزوّد نفسه. يُستخدم فقط مع مزوّد لا يدعمه Supabase مباشرة مثل تقنيات.
import { Webhook } from 'npm:standardwebhooks@1.0.0';
import { sendSms } from '../_shared/sms.ts';

Deno.serve(async (req) => {
  const raw = await req.text();
  let phone: string, otp: string;
  try {
    const wh = new Webhook(Deno.env.get('SEND_SMS_HOOK_SECRET')!.replace('v1,whsec_', ''));
    const e = wh.verify(raw, Object.fromEntries(req.headers)) as { user: { phone: string }; sms: { otp: string } };
    phone = e.user.phone.replace('+', ''); otp = e.sms.otp;
  } catch { return Response.json({ error: { http_code: 401, message: 'invalid signature' } }, { status: 401 }); }
  if (!/^9665\d{8}$/.test(phone)) return Response.json({ error: { http_code: 400, message: 'unsupported country' } }, { status: 400 });
  try { await sendSms(phone, `رمز الدخول إلى كاتب: ${otp}\nلا تعطه لأحد.`, (k) => Deno.env.get(k)); return new Response(null, { status: 200 }); }
  catch (e) { console.error((e as Error).message); return Response.json({ error: { http_code: 502, message: 'sms failed' } }, { status: 502 }); }
});
