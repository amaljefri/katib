// توقظه قاعدة البيانات عند كل رسالة جديدة، فيرسل ما في الطابور ويعيد المحاولة حتى ٣ مرات.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { sameSecret, sendSms } from '../_shared/sms.ts';

const env = (k: string) => Deno.env.get(k);
const db = createClient(env('SUPABASE_URL')!, env('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  const secret = env('KATIB_SMS_SECRET');
  if (!secret || !(await sameSecret(req.headers.get('x-katib-secret') ?? '', secret))) return new Response('forbidden', { status: 403 });
  const { data, error } = await db.rpc('kt_sms_claim', { p_limit: 30 });
  if (error) { console.error(error.message); return new Response('claim failed', { status: 500 }); }
  await Promise.all((data ?? []).map(async (m: { id: number; phone: string; body: string }) => {
    let failure: string | null = null;
    try { await sendSms(m.phone, m.body, env); } catch (e) { failure = (e as Error).message; console.error('sms', m.id, failure); }
    await db.rpc('kt_sms_done', { p_id: m.id, p_error: failure });
  }));
  return Response.json({ handled: data?.length ?? 0 });
});
