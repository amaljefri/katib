import test from 'node:test';
import assert from 'node:assert/strict';
import { sendSms, sameSecret } from '../supabase/functions/_shared/sms.ts';
const run = async (vars, status = 201) => { let call; await sendSms('966500000001', 'نص', (k) => vars[k], async (url, o) => { call = { url, o }; return new Response('x', { status }); }); return call; };

test('تقنيات: العنوان والحقول', async () => {
  const { url, o } = await run({ TAQNYAT_TOKEN: 't', SMS_SENDER: 'Katib' });
  assert.equal(url, 'https://api.taqnyat.sa/v1/messages'); assert.equal(o.headers.Authorization, 'Bearer t');
  assert.deepEqual(JSON.parse(o.body), { recipients: [966500000001], body: 'نص', sender: 'Katib' });
});
test('Twilio: الحقول، والفشل يُرمى كخطأ', async () => {
  const v = { SMS_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'x', SMS_SENDER: 'Katib' };
  assert.equal((await run(v)).o.body.get('To'), '+966500000001');
  await assert.rejects(run(v, 401), /provider 401/); await assert.rejects(run({}), /missing/);
});
test('مقارنة السر', async () => { assert.ok(await sameSecret('a', 'a')); assert.ok(!(await sameSecret('', 'a'))); });
