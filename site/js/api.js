import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { L } from './util.js';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { flowType: 'pkce', detectSessionInUrl: true, experimental: { passkey: true } } });

const ERR = {
  wrong_pin: ['الرقم السري غير صحيح.', 'Incorrect PIN.'],
  locked: ['محاولات كثيرة. انتظر 15 دقيقة ثم حاول.', 'Too many attempts. Wait 15 minutes and try again.'],
  pin_not_set: ['أنشئ رقمك السري أولاً.', 'Create your PIN first.'],
  weak_pin: ['هذا الرقم سهل التخمين. اختر غيره.', 'That PIN is easy to guess. Choose another.'],
  invalid_pin_format: ['الرقم السري أربعة أرقام.', 'The PIN is 4 digits.'],
  reauth_needed: ['لتغيير الرقم السري سجّل الخروج ثم ادخل بحساب Google من جديد.', 'To change the PIN, sign out and sign in with Google again.'],
  invalid_amount: ['المبلغ غير صحيح أو أكبر من المتبقي.', 'The amount is invalid or more than what remains.'],
  invalid_layout: ['تعذّر حفظ الترتيب.', 'Could not save the layout.'],
  invalid_hours: ['أدخل عدد ساعات بين 1 و720.', 'Enter a number of hours from 1 to 720.'],
  date_past: ['اختر تاريخاً ووقتاً لم يمضِ بعد.', 'Choose a date and time that has not passed.'],
  reminder_past: ['وقت التذكير مضى. اختر ساعات أقل.', 'The reminder time has already passed. Choose fewer hours.'],
  too_many_dates: ['الحد الأعلى 200 موعد قادم.', 'You can have up to 200 upcoming appointments.'],
  note_needed: ['اكتب ملاحظتك أولاً.', 'Write your note first.'],
  too_many_reports: ['وصلت 5 بلاغات اليوم. حاول غداً.', 'You sent 5 reports today. Try tomorrow.'],
  guest_exists: ['هذا الاسم موجود في القَطة. ميّزه باسم آخر.', 'That name is already in this qatta. Make it different.'],
  guest_balance: ['لا يمكن إخراجه قبل أن يصير رصيده صفراً.', 'The balance must be zero before removing them.'],
  pay_not_yours: ['المستلم هو من يسجّل هذا التحويل.', 'The receiver records this transfer.'],
  icon_needed: ['اختر أيقونة.', 'Choose an icon.'],
  too_many_bills: ['الحد الأعلى 100 فاتورة.', 'You can have up to 100 bills.'],
  too_many_spends: ['وصلت 1000 مبلغ في هذه الفاتورة. نزّل السجل وصفّر العداد للمتابعة.', 'This bill has 1000 amounts. Download the record and reset to continue.'],
  invalid_quantity: ['العدد غير صحيح أو أكبر من المسموح.', 'The quantity is invalid or too large.'],
  not_enough: ['الكمية الموجودة أقل من ذلك.', 'There is not that much in stock.'],
  invalid_weight: ['أدخل وزناً صحيحاً.', 'Enter a valid weight.'],
  too_many_products: ['الحد الأعلى 500 منتج.', 'You can have up to 500 products.'],
  invalid_days: ['أدخل عدد أيام بين 1 و3650.', 'Enter a number of days from 1 to 3650.'],
  user_not_found: ['لا يوجد مستخدم بهذا المعرّف. اكتبه كاملاً كما هو.', 'No user has that ID. Type it in full.'],
  invalid_username: ['المعرّف من 3 إلى 30: حروف إنجليزية وأرقام ورموز بدون مسافات.', 'The ID is 3 to 30 English letters, digits or symbols, with no spaces.'],
  username_taken: ['هذا المعرّف محجوز. اختر غيره.', 'That ID is taken. Choose another.'],
  google_required: ['ادخل بحساب Google.', 'Sign in with Google.'],
  bad_login: ['البريد أو المعرّف أو كلمة المرور غير صحيحة.', 'Wrong email, ID or password.'],
  invalid_name: ['الاسم فارغ أو فيه رموز غير مسموحة.', 'The name is empty or has symbols that are not allowed.'],
  text_too_long: ['النص أطول من المسموح.', 'The text is too long.'],
  invalid_bank_account: ['اكتب الآيبان (SA ثم 22 رقماً) أو رقم الحساب.', 'Enter the IBAN (SA then 22 digits) or the account number.'],
  not_friends: ['أضف هذا الشخص أولاً وانتظر موافقته.', 'Add this person first and wait for them to accept.'],
  cannot_invite_self: ['هذا معرّفك أنت.', 'That is your own ID.'],
  already_added: ['هذا الشخص مضاف عندك.', 'This person is already added.'],
  already_invited: ['أرسلت له دعوة من قبل ولم يرد بعد.', 'You already invited them. No reply yet.'],
  too_many_invites: ['وصلت الحد اليومي للدعوات. حاول غداً.', 'Daily invite limit reached. Try tomorrow.'],
  too_many_requests: ['وصلت الحد اليومي. حاول غداً.', 'Daily limit reached. Try tomorrow.'],
  too_many_members: ['الحد الأعلى 50 شخصاً في القَطة.', 'A qatta can have up to 50 people.'],
  not_allowed: ['منشئ القَطة لم يعطك هذه الصلاحية.', 'The qatta owner has not given you this permission.'],
  qatta_closed: ['القَطة مغلقة. لا يمكن التسجيل فيها.', 'This qatta is closed to new entries.'],
  invalid_split: ['اختر شخصاً واحداً على الأقل للقسمة.', 'Choose at least one person to split between.'],
  invalid_percent: ['مجموع النسب يجب أن يكون 100%، ولكل شخص نسبة.', 'Percentages must add up to 100%, with a share for everyone.'],
  adds_off: ['هذا الشخص أوقف استقبال طلبات الإضافة.', 'This person is not receiving add requests.'],
  widget_empty: ['اختر شيئاً واحداً على الأقل لتعرضه النافذة.', 'Choose at least one thing to show.'],
  push_unsupported: ['متصفحك لا يدعم إشعارات الجوال. جرّب Chrome أو Safari.', 'This browser cannot receive notifications. Try Chrome or Safari.'],
  invalid_payer: ['اختر من دفع.', 'Choose who paid.'],
  reason_needed: ['اختر رمزاً أو اكتب السبب.', 'Pick a symbol or write the reason.'],
  balance_not_zero: ['لا يمكن الخروج قبل تصفير الرصيد وتأكيد التحويلات.', 'The balance must be zero and transfers confirmed before leaving.'],
  not_found: ['لم نجد هذا الطلب، أو تم الرد عليه.', 'This item was not found or was already answered.'],
};

export class AppError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
function toError(e) {
  const raw = e?.message || String(e);
  if (e?.name === 'TypeError' || /fetch|network|load failed/i.test(raw)) return new AppError('offline', L('لا يوجد اتصال بالخادم. تأكد من الإنترنت وحاول مرة أخرى.', 'Cannot reach the server. Check your connection and try again.'));
  const code = Object.keys(ERR).find((k) => raw === k);
  if (code) return new AppError(code, L(...ERR[code]));
  if (e?.status === 401 || /no_session|JWT/i.test(raw)) return new AppError('no_session', L('انتهت الجلسة. سجّل الدخول من جديد.', 'Session expired. Sign in again.'));
  console.error('katib', raw);
  return new AppError('unknown', L('تعذّر تنفيذ العملية. حاول مرة أخرى.', 'That did not work. Try again.'));
}

export async function rpc(fn, args) {
  let r;
  try { r = await db.rpc('kt_' + fn, args); } catch (e) { throw toError(e); }
  if (r.error) throw toError(r.error);
  if (r.data && r.data.ok === false) throw toError({ message: r.data.error });
  return r.data;
}
export const session = async () => (await db.auth.getSession()).data.session;
async function settings() {
  try { return await (await fetch(SUPABASE_URL + '/auth/v1/settings', { headers: { apikey: SUPABASE_KEY } })).json(); }
  catch { throw toError(new TypeError('fetch')); }
}
export async function signInGoogle() {
  if (!(await settings()).external?.google) throw new AppError('google', L('الدخول بـ Google لم يُفعَّل بعد.', 'Google sign-in is not turned on yet.'));
  const { error } = await db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } });
  if (error) throw toError(error);
}
const down = (e) => e?.name === 'AuthRetryableFetchError';
// البريد أو المعرّف. المعرّف قد يحوي @، فإن فشل كبريد جُرّب كمعرّف.
export async function signInPassword(who, password) {
  const byEmail = async (email) => (await db.auth.signInWithPassword({ email, password })).error;
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(who)) {
    const e = await byEmail(who);
    if (!e) return;
    if (down(e)) throw toError(new TypeError('fetch'));
  }
  const r = await rpc('password_login', { p_username: who, p_password: password });
  if (await byEmail(r.email)) throw toError({ message: 'bad_login' });
}
export async function setPassword(password) {
  const { error } = await db.auth.updateUser({ password });
  if (!error) return;
  if (down(error)) throw toError(new TypeError('fetch'));
  console.error('katib', error.message);
  throw new AppError('password', /different/i.test(error.message) ? L('اختر كلمة مرور غير السابقة.', 'Choose a different password.')
    : /reauth/i.test(error.message) ? L('لتغيير كلمة المرور سجّل الخروج ثم ادخل من جديد.', 'Sign out and in again to change the password.')
    : L('تعذّر حفظ كلمة المرور. اختر كلمة أقوى.', 'Could not save the password. Choose a stronger one.'));
}
async function passkey(action) {
  if (!(await settings()).passkeys_enabled) throw new AppError('passkey', L('الدخول بالبصمة لم يُفعَّل بعد.', 'Biometric sign-in is not turned on yet.'));
  const { error } = await action();
  if (!error) return;
  if (down(error)) throw toError(new TypeError('fetch'));
  console.error('katib', error.message);
  throw new AppError('passkey', /credential_exists|already/i.test(error.code || error.message) ? L('البصمة مفعّلة على هذا الجهاز من قبل.', 'This device is already set up.')
    : L('لم يكتمل التحقق بالبصمة أو الوجه.', 'The biometric check did not finish.'));
}
export const signInPasskey = () => passkey(() => db.auth.signInWithPasskey()).catch((e) => {
  if (e.code !== 'passkey') throw e;
  throw new AppError('passkey', L('لم يكتمل الدخول بالبصمة. فعّلها أولاً: ادخل بـ Google، ثم المزيد، ثم معلوماتي، ثم "تفعيل على هذا الجهاز".', 'Biometric sign-in did not finish. Turn it on first: sign in with Google, then More, My account, "Turn on for this device".'));
});
export const addPasskey = () => passkey(() => db.auth.registerPasskey());
export const signOut = () => db.auth.signOut({ scope: 'local' });
