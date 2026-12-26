import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { L } from './util.js';

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { flowType: 'pkce', detectSessionInUrl: true } });

const ERR = {
  wrong_pin: ['الرقم السري غير صحيح.', 'Incorrect PIN.'],
  locked: ['محاولات كثيرة. انتظر 15 دقيقة ثم حاول.', 'Too many attempts. Wait 15 minutes and try again.'],
  pin_not_set: ['أنشئ رقمك السري أولاً.', 'Create your PIN first.'],
  weak_pin: ['هذا الرقم سهل التخمين. اختر غيره.', 'That PIN is easy to guess. Choose another.'],
  invalid_pin_format: ['الرقم السري أربعة أرقام.', 'The PIN is 4 digits.'],
  reauth_needed: ['لتغيير الرقم السري سجّل الخروج ثم ادخل بحساب Google من جديد.', 'To change the PIN, sign out and sign in with Google again.'],
  invalid_amount: ['المبلغ غير صحيح أو أكبر من المتبقي.', 'The amount is invalid or more than what remains.'],
  invalid_days: ['أدخل عدد أيام بين 1 و3650.', 'Enter a number of days from 1 to 3650.'],
  user_not_found: ['لا يوجد مستخدم بهذا المعرّف. اكتبه كاملاً كما هو.', 'No user has that ID. Type it in full.'],
  invalid_username: ['المعرّف من 3 إلى 30: حروف إنجليزية وأرقام ورموز بدون مسافات.', 'The ID is 3 to 30 English letters, digits or symbols, with no spaces.'],
  username_taken: ['هذا المعرّف محجوز. اختر غيره.', 'That ID is taken. Choose another.'],
  google_required: ['ادخل بحساب Google.', 'Sign in with Google.'],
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
export async function signInGoogle() {
  let enabled;
  try { enabled = (await (await fetch(SUPABASE_URL + '/auth/v1/settings', { headers: { apikey: SUPABASE_KEY } })).json()).external?.google; }
  catch { throw toError(new TypeError('fetch')); }
  if (!enabled) throw new AppError('google', L('الدخول بـ Google لم يُفعَّل بعد.', 'Google sign-in is not turned on yet.'));
  const { error } = await db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } });
  if (error) throw toError(error);
}
export const signOut = () => db.auth.signOut({ scope: 'local' });
