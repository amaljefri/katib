import test from 'node:test';
import assert from 'node:assert/strict';
import { encrypt, newKeys, vapid, unb64, b64 } from '../supabase/functions/push/webpush.js';
import { makeDb, as, rpc, newUser, authUser, uuid } from './db.mjs';

const PIN = '2580';
const db = await makeDb();
const a = await newUser(db, 'ahmed', 'أحمد', 'العتيبي');
const s = await newUser(db, 'sara', 'سارة', 'الحربي');
const k = await newUser(db, 'khalid', 'خالد', 'القحطاني');
const x = await newUser(db, 'stranger', 'غريب', 'الدخيل');
const call = (u, fn, args, opt) => rpc(db, u, fn, args, opt);
const fails = (p, code) => assert.rejects(p, (e) => { assert.match(e.message, new RegExp(code)); return true; });
const befriend = async (p, q, username) => {
  await call(p, 'kt_invite_person', { p_username: username });
  const inv = (await call(q, 'kt_state')).people.find((y) => y.incoming && y.status === 'pending');
  await call(q, 'kt_respond_person', { p_id: inv.id, p_accept: true });
};
const net = async (viewer, q) => Object.fromEntries((await call(viewer, 'kt_qatta', { p_qatta: q })).members.map((m) => [m.user, m.net]));

test('المتصفح لا يصل إلى الجداول ولا إلى الدوال الداخلية', async () => {
  for (const role of ['anon', 'authenticated']) {
    for (const t of ['profiles', 'pins', 'debts', 'entries', 'events', 'people'])
      await fails(as(db, a, `select * from katib.${t}`, [], { role }), 'permission denied');
    await fails(as(db, a, `update katib.debts set paid = amount`, [], { role }), 'permission denied');
    await fails(as(db, a, `select katib.emit('entry', $1, array[$1]::uuid[])`, [a], { role }), 'permission denied');
  }
  await fails(as(db, null, 'select public.kt_state()', [], { role: 'anon' }), 'permission denied');
  await fails(call(null, 'kt_state'), 'no_session');
});

test('لا تبقى دالة kt_ متاحة للزائر', async () => {
  const { rows } = await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.proname like 'kt\\_%' and p.proname not in ('kt_password_login', 'kt_widget') and has_function_privilege('anon', p.oid, 'execute')`);
  assert.deepEqual(rows, []);
});

test('الحساب: الاسم والحساب البنكي يُتحقق منهما', async () => {
  await fails(call(a, 'kt_save_profile', { p_first: 'اربح http', p_last: 'x' }), 'invalid_name');
  await fails(call(a, 'kt_save_profile', { p_first: 'www.a.com', p_last: 'x' }), 'invalid_name');
  await fails(call(a, 'kt_save_profile', { p_first: '', p_last: 'x' }), 'invalid_name');
  await fails(call(a, 'kt_save_profile', { p_first: 'أحمد', p_last: 'العتيبي', p_bank_account: 'SA12' }), 'invalid_bank_account');
  await call(a, 'kt_save_profile', { p_first: 'أحمد', p_last: 'العتيبي', p_bank_account: 'sa03 8000 0000 6080 1016 7519', p_bank_name: 'مصرف الراجحي' });
  assert.equal((await call(a, 'kt_state')).me.bank_account, 'SA0380000000608010167519');
});

test('الرقم السري: قفل بعد ٥ محاولات، وإعادة التعيين بعد تحقق حديث فقط', async () => {
  const u = await newUser(db, 'layla', 'ليلى', 'سالم');
  for (let i = 0; i < 4; i++) assert.equal((await call(u, 'kt_check_pin', { p_pin: '0001' })).error, 'wrong_pin');
  assert.equal((await call(u, 'kt_check_pin', { p_pin: '0001' })).error, 'locked');
  assert.equal((await call(u, 'kt_check_pin', { p_pin: PIN })).error, 'locked');
  await fails(call(u, 'kt_set_pin', { p_pin: '7391' }), 'reauth_needed');
  const now = Math.floor(Date.now() / 1000);
  await fails(call(u, 'kt_set_pin', { p_pin: '7391' }, { otpAt: now - 3600 }), 'reauth_needed');
  await fails(call(u, 'kt_set_pin', { p_pin: '1111' }, { otpAt: now }), 'weak_pin');
  await fails(call(u, 'kt_set_pin', { p_pin: '7391' }, { otpAt: now, method: 'token_refresh' }), 'reauth_needed');
  await call(u, 'kt_set_pin', { p_pin: '7391' }, { otpAt: now });
  assert.equal((await call(u, 'kt_check_pin', { p_pin: '7391' })).ok, true);
});

test('الإضافة تحتاج موافقة، والحساب البنكي لا يظهر قبلها', async () => {
  await fails(call(a, 'kt_invite_person', { p_username: 'ahmed' }), 'cannot_invite_self');
  await fails(call(a, 'kt_invite_person', { p_username: 'nobody' }), 'user_not_found');
  await fails(call(a, 'kt_find_user', { p_username: 'ahm' }), 'user_not_found'); // المطابقة كاملة فقط
  assert.deepEqual(await call(a, 'kt_find_user', { p_username: ' SARA ' }), { username: 'sara', name: 'سارة الحربي' });
  await call(s, 'kt_invite_person', { p_username: 'Ahmed' });
  await fails(call(s, 'kt_invite_person', { p_username: 'ahmed' }), 'already_invited');
  let p = (await call(s, 'kt_state')).people[0];
  assert.equal(p.status, 'pending'); assert.equal(p.bank_account, null); assert.equal(p.username, 'ahmed');
  await fails(call(x, 'kt_respond_person', { p_id: p.id, p_accept: true }), 'not_found');
  await fails(call(s, 'kt_respond_person', { p_id: p.id, p_accept: true }), 'not_found');
  await call(a, 'kt_respond_person', { p_id: p.id, p_accept: true });
  p = (await call(s, 'kt_state')).people[0];
  assert.equal(p.bank_account, 'SA0380000000608010167519'); assert.equal(p.name, 'أحمد العتيبي');
  await befriend(a, k, 'khalid');
});

test('دورة الدين كاملة، ولا يُنقص المدين دينه دون تأكيد الدائن', async () => {
  const d = uuid(), req = { p_id: d, p_creditor: s, p_amount: 30050, p_days: 7, p_note: 'غداء' };
  await fails(call(x, 'kt_request_debt', { ...req, p_id: uuid() }), 'not_friends');
  await fails(call(a, 'kt_request_debt', { ...req, p_amount: -5 }), 'invalid_amount');
  await call(a, 'kt_request_debt', req); await call(a, 'kt_request_debt', req); // ضغطة مكررة
  assert.equal((await call(a, 'kt_state')).debts.length, 1);
  await fails(call(a, 'kt_respond_debt', { p_debt: d, p_accept: true, p_pin: PIN }), 'not_found');
  assert.equal((await call(s, 'kt_respond_debt', { p_debt: d, p_accept: true, p_pin: '0000' })).error, 'wrong_pin');
  assert.equal((await call(s, 'kt_state')).debts[0].status, 'pending');
  await call(s, 'kt_respond_debt', { p_debt: d, p_accept: true, p_pin: PIN });
  const p1 = uuid();
  await call(a, 'kt_pay_debt', { p_id: p1, p_debt: d, p_amount: 10000, p_pin: PIN });
  assert.equal((await call(a, 'kt_state')).debts[0].paid, 0);
  await fails(call(a, 'kt_pay_debt', { p_id: uuid(), p_debt: d, p_amount: 25000, p_pin: PIN }), 'invalid_amount');
  await fails(call(a, 'kt_respond_payment', { p_payment: p1, p_accept: true, p_pin: PIN }), 'not_found');
  await call(s, 'kt_respond_payment', { p_payment: p1, p_accept: true, p_pin: PIN });
  await fails(call(s, 'kt_respond_payment', { p_payment: p1, p_accept: true, p_pin: PIN }), 'not_found');
  assert.equal((await call(a, 'kt_state')).debts[0].paid, 10000);
  await fails(call(a, 'kt_extend_debt', { p_debt: d, p_days: 3, p_pin: PIN }), 'not_found');
  await call(s, 'kt_extend_debt', { p_debt: d, p_days: 3, p_pin: PIN });
  const p2 = uuid();
  await call(a, 'kt_pay_debt', { p_id: p2, p_debt: d, p_amount: 20050, p_pin: PIN });
  await call(s, 'kt_respond_payment', { p_payment: p2, p_accept: true, p_pin: PIN });
  assert.equal((await call(a, 'kt_state')).debts[0].status, 'settled');
  assert.equal((await call(x, 'kt_state')).debts.length, 0);
});

test('المطالبة: لا تُحسب على المدين إلا بموافقته ورقمه السري', async () => {
  const d = uuid(), claim = { p_id: d, p_debtor: s, p_amount: 7500, p_days: 7, p_note: 'عشاء' };
  await fails(call(x, 'kt_claim_debt', { ...claim, p_id: uuid() }), 'not_friends');
  await call(a, 'kt_claim_debt', claim); await call(a, 'kt_claim_debt', claim);
  const of = async (u) => (await call(u, 'kt_state')).debts.filter((y) => y.id === d);
  assert.deepEqual((await of(a)).map((y) => [y.mine, y.sent, y.status]), [[false, true, 'pending']]);
  assert.deepEqual((await of(s)).map((y) => [y.mine, y.sent]), [[true, false]]);
  await fails(call(a, 'kt_respond_debt', { p_debt: d, p_accept: true, p_pin: PIN }), 'not_found'); // لا يوافق عن غيره
  await fails(call(s, 'kt_cancel_debt', { p_debt: d }), 'not_found');
  await fails(call(s, 'kt_pay_debt', { p_id: uuid(), p_debt: d, p_amount: 100, p_pin: PIN }), 'not_found');
  assert.equal((await call(s, 'kt_respond_debt', { p_debt: d, p_accept: true, p_pin: '0000' })).error, 'wrong_pin');
  await call(s, 'kt_respond_debt', { p_debt: d, p_accept: true, p_pin: PIN });
  const [y] = await of(s); assert.equal(y.status, 'active'); assert.ok(y.due);
  const d2 = uuid(); await call(a, 'kt_claim_debt', { ...claim, p_id: d2 }); await call(a, 'kt_cancel_debt', { p_debt: d2 });
  const d3 = uuid(); await call(a, 'kt_claim_debt', { ...claim, p_id: d3 }); await call(s, 'kt_respond_debt', { p_debt: d3, p_accept: false, p_pin: PIN });
  await fails(db.query('update katib.debts set by_creditor = false where id = $1', [d]), 'immutable_record');
});

test('القطة: دعوة، صلاحية تسجيل، قسمة دقيقة، رصيد، تسوية', async () => {
  const q = uuid();
  await call(a, 'kt_create_qatta', { p_id: q, p_name: 'رحلة', p_mode: 'selected', p_invites: [{ username: 'sara', can_record: true }, { username: 'khalid', can_record: false }] });
  const e = (u, o = {}) => call(u, 'kt_add_entry', { p_id: uuid(), p_qatta: q, p_amount: 10000, p_payer: a, p_split: [a, s, k], p_icon: 'food', p_reason: null, ...o });
  await fails(e(s), 'not_found'); // لم تقبل بعد
  await fails(e(a), 'invalid_split'); // لا يُحمَّل من لم يوافق
  await fails(call(x, 'kt_qatta', { p_qatta: q }), 'not_found');
  await call(s, 'kt_respond_qatta', { p_qatta: q, p_accept: true });
  await call(k, 'kt_respond_qatta', { p_qatta: q, p_accept: true });
  await fails(e(k), 'not_allowed');
  await fails(e(x), 'not_found');
  await fails(e(a, { p_split: [a, x] }), 'invalid_split');
  await fails(e(a, { p_payer: x }), 'invalid_payer');
  await fails(e(a, { p_icon: null }), 'reason_needed');
  await fails(e(a, { p_split: [] }), 'invalid_split');
  await e(a);
  let n = await net(a, q);
  assert.equal(n[a] + n[s] + n[k], 0);
  assert.ok(n[a] > 0 && [-3333, -3334].includes(n[s]));
  assert.equal((await call(a, 'kt_qatta', { p_qatta: q })).entries[0].shares.reduce((t, y) => t + y.amount, 0), 10000);
  // نسب مئوية: المحدد يأخذ نسبته والباقي بالتساوي، والمجموع لا يزيد ولا ينقص هللة
  const pct = async (split, percents, amount = 10000) => {
    const id = uuid(); await call(a, 'kt_add_entry_split', { p_id: id, p_qatta: q, p_amount: amount, p_payer: a, p_split: split, p_percents: percents, p_icon: 'food', p_reason: null });
    const sh = (await call(a, 'kt_qatta', { p_qatta: q })).entries.find((y) => y.id === id).shares;
    await call(a, 'kt_void_entry', { p_entry: id, p_pin: PIN });
    assert.equal(sh.reduce((t, y) => t + y.amount, 0), amount);
    return split.map((u) => sh.find((y) => y.user === u).amount);
  };
  assert.deepEqual(await pct([a, s, k], [5000, null, null]), [5000, 2500, 2500]);
  assert.deepEqual(await pct([a, s, k], [2000, 3000, 5000]), [2000, 3000, 5000]);
  assert.deepEqual(await pct([k, a], [null, 1250], 8000), [7000, 1000]);
  await pct([a, s, k], [3333, 3333, 3334], 101); await pct([a, s, k], [3333, null, null], 100001);
  for (const bad of [[6000, 5000, null], [10000, null, null], [2000, 3000, 4000], [-1, null, null], [0, null, null], [5000, 5000]]) await fails(pct([a, s, k], bad), 'invalid_percent');
  await fails(pct([a, a], [5000, 5000]), 'invalid_split');
  await e(s, { p_payer: s, p_split: [k], p_amount: 5000, p_icon: null, p_reason: 'تذكرة خالد' }); // لشخص واحد
  n = await net(a, q);
  assert.equal(n[a] + n[s] + n[k], 0); assert.ok(n[s] > 0);
  await fails(call(k, 'kt_update_qatta', { p_qatta: q, p_name: 'x', p_mode: 'all', p_recorders: [] }), 'not_allowed');
  await call(a, 'kt_update_qatta', { p_qatta: q, p_name: 'رحلة ٢', p_mode: 'all', p_recorders: [] });
  await e(k, { p_payer: k, p_split: [k], p_amount: 100 });
  // تسوية
  const st = uuid(), owe = -(await net(k, q))[k];
  await fails(call(k, 'kt_settle', { p_id: uuid(), p_qatta: q, p_to: a, p_amount: owe + 1, p_pin: PIN }), 'invalid_amount');
  await fails(call(a, 'kt_settle', { p_id: uuid(), p_qatta: q, p_to: k, p_amount: 1, p_pin: PIN }), 'invalid_amount');
  await call(k, 'kt_settle', { p_id: st, p_qatta: q, p_to: a, p_amount: 6000, p_pin: PIN });
  assert.equal(-(await net(k, q))[k], owe);
  await fails(call(k, 'kt_respond_settlement', { p_id: st, p_accept: true, p_pin: PIN }), 'not_found');
  await call(a, 'kt_respond_settlement', { p_id: st, p_accept: true, p_pin: PIN });
  await fails(call(a, 'kt_respond_settlement', { p_id: st, p_accept: true, p_pin: PIN }), 'not_found');
  assert.equal(-(await net(k, q))[k], owe - 6000);
  // لا خروج برصيد مفتوح
  const mk = (await call(k, 'kt_qatta', { p_qatta: q })).members.find((m) => m.user === k).id;
  await fails(call(k, 'kt_remove_member', { p_member: mk }), 'balance_not_zero');
  await fails(call(x, 'kt_remove_member', { p_member: mk }), 'not_found');
  // إلغاء تسجيلة يبقى ظاهراً
  const en = (await call(a, 'kt_qatta', { p_qatta: q })).entries.find((y) => y.reason === 'تذكرة خالد');
  await fails(call(k, 'kt_void_entry', { p_entry: en.id, p_pin: PIN }), 'not_allowed');
  await call(s, 'kt_void_entry', { p_entry: en.id, p_pin: PIN });
  const after = (await call(a, 'kt_qatta', { p_qatta: q })).entries.find((y) => y.id === en.id);
  assert.equal(after.voided, true);
  await call(a, 'kt_close_qatta', { p_qatta: q, p_closed: true });
  await fails(e(a), 'qatta_closed');
  // لا يُنشأ شيء إن كان أحد المعرّفات غير موجود
  const q2 = uuid();
  await fails(call(a, 'kt_create_qatta', { p_id: q2, p_name: 'x', p_mode: 'all', p_invites: [{ username: 'nobody' }] }), 'user_not_found');
  await fails(call(a, 'kt_qatta', { p_qatta: q2 }), 'not_found');
});

test('السجل لا يُعدَّل ولا يُحذف حتى من مالك القاعدة', async () => {
  for (const sql of ['delete from katib.events', 'update katib.events set amount = 1', 'update katib.debts set amount = 1', 'delete from katib.debts',
    'update katib.entries set amount = 1', 'update katib.shares set amount = 1', 'delete from katib.settlements', 'update katib.payments set amount = 1'])
    await fails(db.exec(sql), 'immutable_record');
});

test('المعرّف: ثلاثة أحرف على الأقل، إنجليزي وأرقام ورموز، دون تكرار، ولا يتغير', async () => {
  const save = (id, username) => call(id, 'kt_save_profile', { p_first: 'نورة', p_last: 'الشهري', p_username: username });
  const n = await authUser(db, 'n@example.com');
  for (const bad of ['ab', 'أحمد', 'a b c', 'abc١', '', 'x'.repeat(31)]) await fails(save(n, bad), 'invalid_username');
  await fails(save(n, 'AHMED'), 'username_taken');
  await save(n, 'No_ra.9!');
  assert.equal((await call(n, 'kt_state')).me.username, 'no_ra.9!');
  await save(n, 'other');
  assert.equal((await call(n, 'kt_state')).me.username, 'no_ra.9!');
});

test('الحساب يتطلب Google ببريد موثّق', async () => {
  for (const o of [{ provider: 'email' }, { confirmed: false }]) {
    const id = await authUser(db, `${uuid()}@example.com`, o);
    await fails(call(id, 'kt_save_profile', { p_first: 'أ', p_last: 'ب', p_username: 'zzz' }), 'google_required');
  }
});

test('الدخول بالمعرّف وكلمة المرور: البريد لا يُعطى إلا بكلمة صحيحة، وقفل بعد ٥ محاولات', async () => {
  const id = await newUser(db, 'fahad', 'فهد', 'العلي', null);
  const login = (p_username, p_password) => rpc(db, null, 'kt_password_login', { p_username, p_password }, { role: 'anon' });
  assert.equal((await login('fahad', 'Secret-123')).error, 'bad_login'); // لم يضع كلمة مرور بعد
  await db.query(`update auth.users set encrypted_password = extensions.crypt('Secret-123', extensions.gen_salt('bf', 6)) where id = $1`, [id]);
  assert.deepEqual(await login(' FAHAD ', 'Secret-123'), { ok: true, email: 'fahad@example.com' });
  assert.deepEqual(await login('nobody', 'Secret-123'), { ok: false, error: 'bad_login' });
  for (let i = 0; i < 4; i++) assert.equal((await login('fahad', 'wrong')).error, 'bad_login');
  assert.equal((await login('fahad', 'wrong')).error, 'locked');
  assert.deepEqual(await login('fahad', 'Secret-123'), { ok: false, error: 'locked' });
});

test('البريد: ثلاث رسائل فقط بنصها، وفشل الإرسال لا يوقف العملية', async () => {
  const d = await makeDb();
  const a = await newUser(d, 'mail1', 'علي', 'السالم'), b = await newUser(d, 'mail2', 'هند', 'الفهد');
  await d.exec(`create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
    create schema net; create table net.sent (headers jsonb, body jsonb);
    create function net.http_post(url text, body jsonb default null, params jsonb default null, headers jsonb default null, timeout_milliseconds int default 5000)
      returns bigint language sql as $$ insert into net.sent values (headers, body); select 1::bigint $$;`);
  const sent = async () => (await d.query('delete from net.sent returning body')).rows.map((r) => r.body);
  const texts = async () => Object.fromEntries((await sent()).map((m) => [m.to[0].email.split('@')[0], m.textContent.split('\n\n')[0]]));
  const claim = async (p_note = null) => { const id = uuid(); assert.equal((await rpc(d, a, 'kt_claim_debt', { p_id: id, p_debtor: b, p_amount: 5000, p_days: 7, p_note })).ok, true); return id; };
  const both = { mail1: 'تم تسجيل دين بمبلغ 50 ر.س على هند الفهد', mail2: 'تم تسجيل دين بمبلغ 50 ر.س عليك من علي السالم' };
  await rpc(d, a, 'kt_invite_person', { p_username: 'mail2' });
  await rpc(d, b, 'kt_respond_person', { p_id: (await rpc(d, b, 'kt_state')).people[0].id, p_accept: true });
  await rpc(d, b, 'kt_respond_debt', { p_debt: await claim(), p_accept: true, p_pin: PIN }); assert.deepEqual(await sent(), []); // لا مفتاح بعد
  await d.exec(`insert into vault.decrypted_secrets values ('brevo_api_key', 'k'), ('email_sender', 'katib@example.com')`);
  // الطلب والرفض والسداد بلا بريد، والدين يُرسل عند تسجيله فقط ودون السبب
  await rpc(d, b, 'kt_respond_debt', { p_debt: await claim(), p_accept: false, p_pin: PIN }); assert.deepEqual(await sent(), []);
  const d1 = await claim('عشاء'); assert.deepEqual(await sent(), []);
  await rpc(d, b, 'kt_respond_debt', { p_debt: d1, p_accept: true, p_pin: PIN }); assert.deepEqual(await texts(), both);
  await rpc(d, b, 'kt_pay_debt', { p_id: uuid(), p_debt: d1, p_amount: 1000, p_pin: PIN }); assert.deepEqual(await sent(), []);
  const d2 = uuid(); await rpc(d, b, 'kt_request_debt', { p_id: d2, p_creditor: a, p_amount: 5000, p_days: 7, p_note: null }); assert.deepEqual(await sent(), []);
  await rpc(d, a, 'kt_respond_debt', { p_debt: d2, p_accept: true, p_pin: PIN }); assert.deepEqual(await texts(), both);
  await rpc(d, b, 'kt_set_trust', { p_person: a, p_on: true }); await claim(); assert.deepEqual(await texts(), both);
  // القطة: الاسم ونصيب كل شخص، والعنوان بلا الأسماء
  const q1 = uuid(), e1 = uuid(); await rpc(d, a, 'kt_create_qatta', { p_id: q1, p_name: 'بيت', p_mode: 'all', p_invites: [{ username: 'mail2' }] });
  await rpc(d, b, 'kt_respond_qatta', { p_qatta: q1, p_accept: true }); assert.deepEqual(await sent(), []);
  assert.equal((await rpc(d, a, 'kt_add_entry_split', { p_id: e1, p_qatta: q1, p_amount: 9000, p_payer: a, p_split: [a, b], p_percents: [3000, null], p_icon: 'fuel', p_reason: null })).ok, true);
  const mails = await sent(); assert.equal(mails.length, 2);
  for (const m of mails) {
    assert.equal(m.subject, 'كاتب: تم تسجيل مبلغ 90 ر.س في قطة بيت');
    assert.equal(m.textContent.split('\n\n')[0], 'تم تسجيل مبلغ 90 ر.س في قطة بيت على:\nهند الفهد: 63 ر.س\nعلي السالم: 27 ر.س');
    assert.match(m.htmlContent, /قطة بيت على:<br><span[^>]*>هند الفهد: 63 ر\.س<br>علي السالم: 27 ر\.س<\/span><\/p>/); assert.doesNotMatch(m.htmlContent, /السبب|وصلك|كَاتِبٌ/);
  }
  await rpc(d, a, 'kt_void_entry', { p_entry: e1, p_pin: PIN }); assert.deepEqual(await sent(), []);
  // البلاغ: يُحفظ دائماً، ويُرسل إلى بريد الموقع وحده، والرد يصل إلى صاحبه
  const report = (p_note, p_id = uuid()) => rpc(d, a, 'kt_report', { p_id, p_note, p_device: 'Android' });
  await report('قبل ضبط البريد'); assert.deepEqual(await sent(), []);
  await d.exec(`insert into vault.decrypted_secrets values ('report_inbox', 'inbox@example.com')`);
  const rid = uuid(); await report(' الزر <b>لا</b> يعمل\r\nفي القَطة \n', rid); await report('مكرر', rid);
  const [rm, ...rest] = await sent(); assert.equal(rest.length, 0);
  assert.deepEqual(rm.to, [{ email: 'inbox@example.com' }]); assert.match(rm.replyTo.email, /^mail1@/); assert.equal(rm.subject, 'كاتب: بلاغ عن مشكلة من علي السالم');
  assert.match(rm.textContent, /^بلاغ عن مشكلة من علي السالم\nالزر <b>لا<\/b> يعمل\nفي القَطة\n\nالمعرّف: mail1\nالبريد: mail1@.*\nالجهاز: Android$/); assert.match(rm.htmlContent, /&lt;b&gt;لا/);
  await assert.rejects(report(' \n '), /note_needed/); await assert.rejects(report('س'.repeat(1001)), /text_too_long/);
  for (let i = 0; i < 3; i++) await report('بلاغ ' + i); await assert.rejects(report('سادس'), /too_many_reports/); await sent();
  await d.exec('drop table net.sent');
  assert.equal((await rpc(d, a, 'kt_add_entry', { p_id: uuid(), p_qatta: q1, p_amount: 900, p_payer: a, p_split: [a], p_icon: 'fuel', p_reason: null })).ok, true);
});

test('لكل نوع عملية نص إشعار', async () => {
  const rows = (await db.query(`select distinct e.kind, u = e.actor as mine from katib.events e, unnest(e.audience) u where katib.email_text(e, u) is null`)).rows;
  assert.deepEqual(rows, []);
});

test('بريد HTML يهرّب ما يكتبه المستخدم', async () => {
  const { rows } = await db.query(`select katib.email_html('a <b> & "c"') as h`);
  assert.match(rows[0].h, /a &lt;b&gt; &amp; &quot;c&quot;/);
});

test('إيقاف طلبات الإضافة: يمنع الغرباء، ولا يمنع من طلبتُ أنا إضافته', async () => {
  const n = await newUser(db, 'noura', 'نورة', 'السبيعي'), m = await newUser(db, 'majed', 'ماجد', 'الشمري');
  assert.equal((await call(n, 'kt_state')).me.adds, true);
  await call(n, 'kt_set_adds', { p_on: false });
  assert.equal((await call(n, 'kt_state')).me.adds, false);
  await fails(call(m, 'kt_find_user', { p_username: 'noura' }), 'adds_off');
  await fails(call(m, 'kt_invite_person', { p_username: 'noura' }), 'adds_off');
  const q = { p_name: 'رحلة', p_mode: 'all', p_invites: [{ username: 'noura' }] };
  await fails(call(m, 'kt_create_qatta', { ...q, p_id: uuid() }), 'adds_off');
  await call(n, 'kt_invite_person', { p_username: 'majed' });
  await call(m, 'kt_invite_person', { p_username: 'noura' }); // طلب متبادل = قبول
  await call(m, 'kt_create_qatta', { ...q, p_id: uuid() });
  await call(n, 'kt_set_adds', { p_on: true });
  assert.equal((await call(x, 'kt_find_user', { p_username: 'noura' })).username, 'noura');
});

test('نافذة الهاتف: رابط للقراءة فقط يعرض ما اختاره صاحبه، ويتوقف فوراً', async () => {
  const anon = (t) => rpc(db, null, 'kt_widget', { p_token: t }, { role: 'anon' });
  const m = await newUser(db, 'widg1', 'منى', 'العلي'), n = await newUser(db, 'widg2', 'بدر', 'الزهراني');
  await call(m, 'kt_invite_person', { p_username: 'widg2' }); await call(n, 'kt_invite_person', { p_username: 'widg1' });
  const d = uuid(); await call(m, 'kt_claim_debt', { p_id: d, p_debtor: n, p_amount: 4000, p_days: 7 });
  const t = await call(m, 'kt_widget_link'); assert.match(t, /^[0-9a-f]{64}$/);
  assert.equal((await anon(t)).owed, 0); // غير الموافق عليه لا يُحسب
  await call(n, 'kt_respond_debt', { p_debt: d, p_accept: true, p_pin: PIN });
  const w = await anon(t); assert.deepEqual([w.ok, w.owe, w.owed, w.qatta, w.debts.length, w.debts[0].name, w.debts[0].mine], [true, 0, 4000, 0, 1, 'بدر الزهراني', false]);
  await call(m, 'kt_widget_show', { p_show: ['add', 'qatta', 'x'] });
  assert.deepEqual(await anon(t), { ok: true, show: ['qatta', 'add'], qatta: 0 });
  await fails(call(m, 'kt_widget_show', { p_show: [] }), 'widget_empty');
  for (const bad of [null, '', 'x', t.slice(1)]) assert.equal((await anon(bad)).error, 'unlinked');
  await assert.rejects(rpc(db, null, 'kt_widget_link', {}, { role: 'anon' }), /permission denied/);
  for (let i = 0; i < 6; i++) await call(m, 'kt_widget_link');
  assert.equal((await call(m, 'kt_widget_state')).links, 5); assert.equal((await anon(t)).ok, false);
  const t2 = await call(m, 'kt_widget_link'); assert.equal((await call(m, 'kt_widget_off')).links, 0); assert.equal((await anon(t2)).ok, false);
});

test('دين بلا مهلة: يُقبل بلا تاريخ استحقاق، ولا تُفرض عليه مهلة لاحقاً', async () => {
  const d = uuid(); await call(a, 'kt_claim_debt', { p_id: d, p_debtor: s, p_amount: 1500, p_days: null });
  const get = async () => (await call(s, 'kt_state')).debts.find((y) => y.id === d);
  assert.equal((await get()).days, null);
  await call(s, 'kt_respond_debt', { p_debt: d, p_accept: true, p_pin: PIN });
  const y = await get(); assert.deepEqual([y.status, y.due], ['active', null]);
  await fails(call(a, 'kt_extend_debt', { p_debt: d, p_days: 3, p_pin: PIN }), 'not_found');
  await call(s, 'kt_request_debt', { p_id: uuid(), p_creditor: a, p_amount: 100, p_days: null });
  await fails(call(s, 'kt_request_debt', { p_id: uuid(), p_creditor: a, p_amount: 100, p_days: 0 }), 'invalid_days');
});

test('الثقة: تُسقط موافقة من منحها فقط، وللمضافين فقط، وتتوقف فوراً', async () => {
  const m = await newUser(db, 'trust1', 'علي', 'السالم'), n = await newUser(db, 'trust2', 'هند', 'الفهد');
  await fails(call(m, 'kt_set_trust', { p_person: n, p_on: true }), 'not_friends');
  await call(m, 'kt_invite_person', { p_username: 'trust2' }); await fails(call(n, 'kt_set_trust', { p_person: m, p_on: true }), 'not_friends');
  await call(n, 'kt_invite_person', { p_username: 'trust1' });
  const claim = (u, o, days = 7) => { const id = uuid(); return call(u, 'kt_claim_debt', { p_id: id, p_debtor: o, p_amount: 5000, p_days: days }).then(() => id); };
  const get = async (u, id) => (await call(u, 'kt_state')).debts.find((y) => y.id === id);
  const before = await claim(m, n);
  await call(n, 'kt_set_trust', { p_person: m, p_on: true });
  assert.equal((await get(n, before)).status, 'pending'); // القديم ينتظر الرد
  assert.equal((await call(n, 'kt_state')).people[0].trust, true); assert.equal((await call(m, 'kt_state')).people[0].trust, false);
  let d = await get(n, await claim(m, n)); assert.equal(d.status, 'active'); assert.ok(d.due); assert.equal(d.mine, true);
  d = await get(n, await claim(m, n, null)); assert.deepEqual([d.status, d.due], ['active', null]);
  const r = uuid(); await call(m, 'kt_request_debt', { p_id: r, p_creditor: n, p_amount: 700, p_days: 3 }); assert.equal((await get(n, r)).status, 'active');
  assert.equal((await get(m, await claim(n, m))).status, 'pending'); // الاتجاه الآخر يحتاج موافقة
  const pay = uuid(); await call(m, 'kt_pay_debt', { p_id: pay, p_debt: r, p_amount: 700, p_pin: PIN }); assert.equal((await get(m, r)).paid, 0); // السداد يبقى بتأكيد
  await call(n, 'kt_set_trust', { p_person: m, p_on: false }); assert.equal((await get(n, await claim(m, n))).status, 'pending');
  await fails(as(db, m, 'select * from katib.trust'), 'permission denied');
});

test('تم السداد: صاحب المبلغ وحده يسجّله، ولا يتجاوز المتبقي ولا ما ينتظر التأكيد', async () => {
  const m = await newUser(db, 'paid1', 'ماجد', 'السالم'), n = await newUser(db, 'paid2', 'لمى', 'الفهد'), d = uuid();
  await call(m, 'kt_invite_person', { p_username: 'paid2' }); await call(n, 'kt_invite_person', { p_username: 'paid1' });
  await call(m, 'kt_claim_debt', { p_id: d, p_debtor: n, p_amount: 1000, p_days: 7 });
  const get = (u, p_amount, o = {}) => call(u, 'kt_receive_payment', { p_id: uuid(), p_debt: d, p_amount, p_pin: PIN, ...o });
  const st = async () => (await call(n, 'kt_state')).debts.find((y) => y.id === d);
  await fails(get(m, 100), 'not_found'); // لم يوافق المدين بعد
  await call(n, 'kt_respond_debt', { p_debt: d, p_accept: true, p_pin: PIN });
  await fails(get(n, 100), 'not_found'); await fails(get(x, 100), 'not_found');
  for (const bad of [0, -5, 1001, null]) await fails(get(m, bad), 'invalid_amount');
  assert.equal((await get(m, 100, { p_pin: '0000' })).error, 'wrong_pin'); assert.equal((await st()).paid, 0);
  const same = uuid(); await get(m, 300, { p_id: same }); await get(m, 300, { p_id: same }); // ضغطة مكررة
  assert.deepEqual([(await st()).paid, (await st()).status], [300, 'active']);
  const p = uuid(); await call(n, 'kt_pay_debt', { p_id: p, p_debt: d, p_amount: 200, p_pin: PIN });
  await fails(get(m, 700), 'invalid_amount'); await get(m, 500);
  await call(m, 'kt_respond_payment', { p_payment: p, p_accept: true, p_pin: PIN });
  assert.deepEqual([(await st()).paid, (await st()).status], [1000, 'settled']);
  await fails(get(m, 1), 'not_found');
});

test('المخزن: الكمية بالحبات، ولا تنزل تحت الصفر، وكل مستخدم يرى منتجاته فقط', async () => {
  const m = await newUser(db, 'store1', 'سعد', 'السالم'), n = await newUser(db, 'store2', 'نوف', 'الفهد'), id = uuid();
  const item = { p_id: id, p_name: ' ماء  7.5 ', p_box: 10, p_qty: 50, p_weight: 330.5, p_unit: 'ml' };
  await call(m, 'kt_save_product', item);
  let l = (await call(m, 'kt_save_product', item)).items; assert.deepEqual(l, [{ id, name: 'ماء 7.5', box: 10, qty: 50, weight: 330.5, unit: 'ml' }]);
  l = (await call(m, 'kt_move_product', { p_id: id, p_by: -1 })).items; assert.equal(l[0].qty, 49);
  await fails(call(m, 'kt_move_product', { p_id: id, p_by: -50 }), 'not_enough');
  assert.deepEqual(await call(n, 'kt_store'), { items: [], past: [] });
  for (const [fn, a] of [['kt_move_product', { p_id: id, p_by: 1 }], ['kt_remove_product', { p_id: id }], ['kt_save_product', { ...item, p_name: 'سرقة' }]]) await fails(call(n, fn, a), 'not_found');
  const bad = (o) => call(m, 'kt_save_product', { ...item, p_id: uuid(), ...o });
  await fails(bad({ p_name: ' ' }), 'invalid_name'); await fails(bad({ p_qty: -1 }), 'invalid_quantity'); await fails(bad({ p_box: 1 }), 'invalid_quantity'); await fails(bad({ p_weight: 0 }), 'invalid_weight'); await fails(bad({ p_unit: 'x'.repeat(13) }), 'text_too_long');
  l = (await call(m, 'kt_save_product', { ...item, p_box: null, p_unit: null })).items; assert.deepEqual([l[0].box, l[0].weight, l[0].unit], [null, null, null]);
  assert.deepEqual(await call(m, 'kt_remove_product', { p_id: id }), { items: [], past: [{ name: 'ماء 7.5', box: null, weight: null, unit: null }] }); await fails(call(m, 'kt_move_product', { p_id: id, p_by: 1 }), 'not_found');
  await fails(as(db, m, 'select * from katib.products'), 'permission denied');
});

test('فواتير: المبالغ تزيد العداد، والتصفير يشمل المحدد فقط، وكل مستخدم يرى فواتيره فقط', async () => {
  const m = await newUser(db, 'bills1', 'زيد', 'السالم'), n = await newUser(db, 'bills2', 'مها', 'الفهد'), id = uuid(), s1 = uuid(), s2 = uuid(), s3 = uuid();
  await call(m, 'kt_save_bill', { p_id: id, p_name: 'كهرباء', p_icon: 'bill' });
  await call(m, 'kt_add_spend', { p_id: s1, p_bill: id, p_amount: 5000 }); await call(m, 'kt_add_spend', { p_id: s1, p_bill: id, p_amount: 5000 }); // ضغطة مكررة
  await call(m, 'kt_add_spend', { p_id: s2, p_bill: id, p_amount: 2550 });
  let [b] = await call(m, 'kt_add_spend', { p_id: s3, p_bill: id, p_amount: 100 }); assert.equal(b.total, 7650); assert.equal(b.spends.length, 3);
  assert.deepEqual(await call(n, 'kt_bills'), []);
  await fails(call(n, 'kt_add_spend', { p_id: uuid(), p_bill: id, p_amount: 1 }), 'not_found'); await fails(call(n, 'kt_remove_spend', { p_id: s1 }), 'not_found'); await fails(call(n, 'kt_remove_bill', { p_id: id }), 'not_found'); await fails(call(n, 'kt_save_bill', { p_id: id, p_name: 'x', p_icon: 'bill' }), 'not_found');
  await call(n, 'kt_reset_bills', { p_spends: [s1, s2] }); assert.equal((await call(m, 'kt_bills'))[0].total, 7650);
  for (const bad of [0, -1, null, 100000001]) await fails(call(m, 'kt_add_spend', { p_id: uuid(), p_bill: id, p_amount: bad }), 'invalid_amount');
  await fails(call(m, 'kt_save_bill', { p_id: uuid(), p_name: ' ', p_icon: 'bill' }), 'invalid_name'); await fails(call(m, 'kt_save_bill', { p_id: uuid(), p_name: 'x', p_icon: null }), 'icon_needed');
  [b] = await call(m, 'kt_remove_spend', { p_id: s3 }); assert.equal(b.total, 7550);
  [b] = await call(m, 'kt_reset_bills', { p_spends: [s1] }); assert.deepEqual([b.name, b.total], ['كهرباء', 2550]);
  assert.deepEqual(await call(m, 'kt_remove_bill', { p_id: id }), []);
  await fails(as(db, m, 'select * from katib.spends'), 'permission denied');
});

test('تخصيص الواجهة: يُحفظ لصاحبه، ويرفض ما لا يصلح', async () => {
  const m = await newUser(db, 'layout1', 'رنا', 'السالم'), of = async (u) => (await call(u, 'kt_state')).me.layout;
  assert.equal(await of(m), null);
  await call(m, 'kt_set_layout', { p_nav: ['store', 'home'], p_home: [] }); assert.deepEqual(await of(m), { nav: ['store', 'home'], home: [] }); assert.equal(await of(a), null);
  await fails(call(m, 'kt_set_layout', { p_nav: ['<b>'], p_home: [] }), 'invalid_layout'); await fails(call(m, 'kt_set_layout', { p_nav: Array(6).fill('home'), p_home: [] }), 'invalid_layout');
  await call(m, 'kt_set_layout', { p_nav: null, p_home: null }); assert.equal(await of(m), null);
});

test('الإشعارات: للطرف الآخر فقط، ولأجهزة خدمات معروفة، ولا يقرأ المفتاح أحد', async () => {
  const d = await makeDb(), m = await newUser(d, 'push1', 'علي', 'السالم'), n = await newUser(d, 'push2', 'هند', 'الفهد');
  await d.exec(`create schema net; create table net.sent (url text, headers jsonb, body jsonb);
    create function net.http_post(url text, body jsonb default null, params jsonb default null, headers jsonb default null, timeout_milliseconds int default 5000)
      returns bigint language sql as $$ insert into net.sent values (url, headers, body); select 1::bigint $$;`);
  const sent = async () => (await d.query('select headers, body from net.sent')).rows, P = 'B'.repeat(87), A = 'c'.repeat(22);
  const on = (u, e) => rpc(d, u, 'kt_push_on', { p_endpoint: e, p_key: P, p_auth: A });
  const E = 'https://fcm.googleapis.com/fcm/send/1', E2 = 'https://web.push.apple.com/Qx';
  await on(m, E); await on(n, E2); await on(n, E2);
  assert.equal((await sent()).length, 2); // إشعار تجربة لكل جهاز جديد مرة واحدة
  for (const bad of ['http://fcm.googleapis.com/x', 'https://evil.com/fcm.googleapis.com/', 'https://fcm.googleapis.com.evil.com/x', 'https://127.0.0.1/', 'https://fcm.googleapis.com@evil.com/']) await fails(on(m, bad), 'push_unsupported');
  await rpc(d, m, 'kt_invite_person', { p_username: 'push2' }); await rpc(d, n, 'kt_invite_person', { p_username: 'push1' });
  await d.exec('delete from net.sent');
  await rpc(d, m, 'kt_claim_debt', { p_id: uuid(), p_debtor: n, p_amount: 5000, p_days: null, p_note: 'عشاء' });
  const [x1, ...rest] = await sent(); assert.equal(rest.length, 0);
  assert.match(x1.headers['x-katib-secret'], /^[0-9a-f]{64}$/);
  assert.deepEqual(x1.body.items.map((i) => [i.endpoint, i.url]), [[E2, '#/home']]); assert.match(x1.body.items[0].body, /^علي السالم يطالبك بمبلغ 50 ر\.س.*\nالسبب: عشاء$/);
  // الجهاز نفسه لمستخدم آخر ينتقل إليه، والإيقاف لصاحبه فقط
  await on(m, E2); await rpc(d, n, 'kt_push_off', { p_endpoint: E2 });
  assert.deepEqual((await d.query('select user_id from katib.push_subs where endpoint = $1', [E2])).rows, [{ user_id: m }]);
  await rpc(d, m, 'kt_push_off', { p_endpoint: E2 }); assert.equal((await d.query('select 1 from katib.push_subs')).rows.length, 1);
  for (const role of ['anon', 'authenticated']) for (const f of ['kt_push_config()', `kt_push_init('x', '{}')`, `kt_push_gone('x')`]) await fails(as(d, m, 'select public.' + f, [], { role }), 'permission denied');
  await rpc(d, null, 'kt_push_init', { p_public: 'PUB', p_private: { d: 'x' } }, { role: 'service_role' });
  assert.equal((await rpc(d, null, 'kt_push_init', { p_public: 'NEW', p_private: { d: 'y' } }, { role: 'service_role' })).public, 'PUB');
  assert.equal((await rpc(d, m, 'kt_state')).me.push_key, 'PUB');
  // تعطّل الإرسال لا يوقف التسجيل
  await d.exec('drop table net.sent'); await on(n, E2); await rpc(d, m, 'kt_claim_debt', { p_id: uuid(), p_debtor: n, p_amount: 100, p_days: 7 });
});

test('تشفير الإشعار يطابق مثال المعيار RFC 8291، والتوقيع صحيح', async () => {
  const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', raw = unb64(pub), EC = { name: 'ECDH', namedCurve: 'P-256' };
  const jwk = { kty: 'EC', crv: 'P-256', x: b64(raw.slice(1, 33)), y: b64(raw.slice(33)), d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' };
  const keys = { publicKey: await crypto.subtle.importKey('raw', raw, EC, true, []), privateKey: await crypto.subtle.importKey('jwk', jwk, EC, false, ['deriveBits']) };
  const out = await encrypt('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { salt: unb64('DGv6ra1nlYgDCS1FRnbzlw'), keys });
  assert.equal(b64(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  const k = await newKeys(), [, t] = (await vapid('https://web.push.apple.com/abc', k.public, k.private, 'https://x.y/')).match(/^vapid t=(.+), k=/), [h, c, sig] = t.split('.');
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, 'https://web.push.apple.com');
  const vk = await crypto.subtle.importKey('raw', unb64(k.public), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, vk, unb64(sig), new TextEncoder().encode(h + '.' + c)));
});

test('المواعيد: ترتيب من الأقرب، تذكير مرة واحدة، وخصوصية', async () => {
  const at = (h) => new Date(Date.now() + h * 36e5).toISOString();
  const save = (u, o) => call(u, 'kt_save_date', { p_id: uuid(), p_name: 'موعد', p_note: null, p_at: at(48), p_hours: null, p_tz: 'Asia/Riyadh', ...o });
  const id = uuid();
  await save(a, { p_name: 'بعيد' });
  let l = await save(a, { p_id: id, p_name: 'طبيب', p_note: 'خذ التقرير', p_at: at(5), p_hours: 2 });
  assert.deepEqual(l.map((d) => [d.name, d.note, d.hours, d.reminded]), [['طبيب', 'خذ التقرير', 2, false], ['بعيد', null, null, false]]);
  assert.deepEqual(await call(s, 'kt_dates'), []);
  await fails(save(a, { p_at: at(-1) }), 'date_past'); await fails(save(a, { p_at: at(1.5), p_hours: 2 }), 'reminder_past');
  await fails(save(a, { p_hours: 0 }), 'invalid_hours'); await fails(save(a, { p_name: ' ' }), 'invalid_name');
  await fails(save(s, { p_id: id }), 'not_found'); await fails(call(s, 'kt_remove_date', { p_id: id }), 'not_found');
  await call(a, 'kt_push_on', { p_endpoint: 'https://fcm.googleapis.com/fcm/send/dates', p_key: 'B'.repeat(87), p_auth: 'a'.repeat(22) });
  const run = async () => (await db.query('select katib.date_reminders() n')).rows[0].n;
  assert.equal(await run(), 0);
  await db.query(`update katib.appointments set at = '2030-01-01 14:30Z', remind_at = now() - interval '1 minute' where id = $1`, [id]);
  assert.match((await db.query('select katib.date_text(d) t from katib.appointments d where id = $1', [id])).rows[0].t, /^تذكير بموعد: طبيب\n2030\/01\/01 الساعة 5:30 م$/);
  assert.equal(await run(), 1); assert.equal(await run(), 0); // مرة واحدة فقط
  // تعديل الاسم لا يعيد التذكير، وتغيير الوقت يعيده
  l = await save(a, { p_id: id, p_name: 'طبيب الأسنان', p_at: '2030-01-01T14:30:00Z', p_hours: 2, p_tz: 'خطأ' }); assert.equal(l.find((d) => d.id === id).reminded, true);
  l = await save(a, { p_id: id, p_name: 'طبيب الأسنان', p_at: at(30), p_hours: 2 }); assert.equal(l[0].reminded, false);
  await db.query(`update katib.appointments set at = now() - interval '1 minute', remind_at = now() - interval '2 hour' where id = $1`, [id]);
  assert.equal(await run(), 0); // فات وقته
  assert.deepEqual((await call(a, 'kt_dates')).map((d) => d.name), ['بعيد', 'طبيب الأسنان']); // الماضي في الآخر
  assert.equal((await call(a, 'kt_remove_date', { p_id: id })).length, 1);
  await call(a, 'kt_push_off', { p_endpoint: 'https://fcm.googleapis.com/fcm/send/dates' });
});

test('أسماء مؤقتة في القطة: قسمة ودفع وتحويل بلا حساب', async () => {
  const q = uuid(), P = { p_pin: PIN };
  await call(a, 'kt_new_qatta', { p_id: q, p_name: 'كشتة', p_mode: 'all', p_invites: [{ username: 'sara' }], p_guests: ['فهد', 'أبو سعد'] });
  await call(s, 'kt_respond_qatta', { p_qatta: q, p_accept: true });
  const get = (u = a) => call(u, 'kt_qatta', { p_qatta: q });
  const all = await get(), [f, b] = ['فهد', 'أبو سعد'].map((n) => all.members.find((m) => m.name === n));
  assert.deepEqual([f.guest, f.status, f.username, all.members[0].user, all.members.length], [true, 'active', undefined, a, 4]);
  assert.equal((await call(a, 'kt_state')).qattas.find((y) => y.id === q).members, 4);
  const add = (names) => call(a, 'kt_add_to_qatta', { p_qatta: q, p_invites: [], p_guests: names });
  await fails(add(['فهد']), 'guest_exists'); await fails(add(['<b>']), 'invalid_name');
  await fails(call(s, 'kt_add_to_qatta', { p_qatta: q, p_invites: [], p_guests: ['سعد'] }), 'not_allowed');
  const e = (u, o) => call(u, 'kt_add_entry_split', { p_id: uuid(), p_qatta: q, p_amount: 10000, p_payer: a, p_split: [a, s, f.user, b.user], p_percents: null, p_icon: 'food', p_reason: null, ...o });
  await e(a); // دفعها أحمد: على كل واحد 2500
  const ev = (await db.query(`select e.*, katib.mail_text(e, $1) m, katib.email_text(e, $2) t from katib.events e where kind = 'entry' order by id desc limit 1`, [s, s])).rows[0];
  assert.match(ev.m, /فهد: 25 ر\.س/); assert.deepEqual([...ev.audience].sort(), [a, s].sort());
  await e(s, { p_payer: f.user, p_split: [s, f.user], p_amount: 1001 }); // دفعها فهد
  let n = await net(a, q);
  assert.equal(Object.values(n).reduce((x1, y) => x1 + y, 0), 0); assert.ok([-2500 + 500, -2500 + 501].includes(n[f.user])); assert.equal(n[b.user], -2500);
  assert.equal((await get()).entries[0].payer_name, 'فهد'); assert.equal((await get()).entries[0].shares.length, 2);
  await fails(e(a, { p_payer: uuid() }), 'invalid_payer');
  // التحويل: يسجّله المستلم، ولا يسجّل أحد عن مستلم له حساب
  const pay = (u, from, to, amount, id = uuid()) => call(u, 'kt_guest_pay', { p_id: id, p_qatta: q, p_from: from, p_to: to, p_amount: amount, ...P });
  await fails(pay(s, b.user, a, 2500), 'pay_not_yours'); await fails(pay(a, b.user, a, 2501), 'invalid_amount'); await fails(pay(a, s, a, 100), 'not_found'); await fails(pay(x, b.user, a, 1), 'not_found');
  assert.equal((await call(a, 'kt_guest_pay', { p_id: uuid(), p_qatta: q, p_from: b.user, p_to: a, p_amount: 100, p_pin: '0000' })).error, 'wrong_pin');
  await fails(call(a, 'kt_remove_guest', { p_guest: b.user }), 'guest_balance');
  const id = uuid(); await pay(a, b.user, a, 2500, id); await pay(a, b.user, a, 2500, id); // الإعادة لا تكرر
  assert.equal((await net(a, q))[b.user], 0);
  await fails(call(s, 'kt_void_guest_pay', { p_id: id, ...P }), 'not_allowed');
  await call(a, 'kt_void_guest_pay', { p_id: id, ...P }); assert.equal((await net(a, q))[b.user], -2500); await fails(call(a, 'kt_void_guest_pay', { p_id: id, ...P }), 'not_found');
  await pay(a, b.user, a, 2500); await fails(call(s, 'kt_remove_guest', { p_guest: b.user }), 'not_allowed'); await call(a, 'kt_remove_guest', { p_guest: b.user });
  assert.equal((await get()).members.find((m) => m.user === b.user).status, 'left');
  await fails(e(a, { p_split: [a, b.user] }), 'invalid_split');
  await add(['أبو سعد']); // الاسم متاح من جديد
  const spare = (await get()).members.find((m) => m.name === 'أبو سعد' && m.status === 'active'); await call(a, 'kt_remove_guest', { p_guest: spare.user });
  assert.equal((await get()).members.filter((m) => m.name === 'أبو سعد').length, 1); // من لم يُسجَّل عليه شيء يختفي
  assert.ok(!(await call(a, 'kt_state')).people.some((y) => y.name === 'فهد'));
  await fails(call(a, 'kt_find_user', { p_username: 'فهد' }), 'invalid_username|user_not_found');
  await fails(db.query('update katib.guest_shares set amount = 1'), 'immutable_record');
});
