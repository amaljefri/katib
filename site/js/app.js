import { L, setLang, getLang, parseAmount, digits, uid, num, cur } from './util.js';
import { rpc, session, signInGoogle, signInPassword, signInPasskey, addPasskey, setPassword, signOut } from './api.js';
import * as V from './views.js';
import { downloadReceipt } from './receipt.js';
import { iosWidget } from './ios-widget.js';
import { pushState, pushOn, pushOff, pushSync } from './push.js';
import { startTour, endTour, tourOn } from './tour.js';

const $ = (s, r = document) => r.querySelector(s);
const app = $('#app'), dlg = $('#sheet');
const S = { stage: 'land', st: null, q: null, route: { name: 'home' }, tab: 'owe', phone: /iPhone|iPad|Macintosh/.test(navigator.userAgent) ? 'ios' : 'android', email: '', found: null, arg: null, fail: '', readFrom: 0, busy: false };
V.bind(S);
setLang(getLang());

// ───────────── العرض والانتقال ─────────────
const DEPTH = { home: 0, pay: 1, qattas: 2, more: 3, log: 5, qatta: 6, people: 6, statement: 6, account: 6, widgets: 6 };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let shown = '';
const markup = () => String(S.stage === 'in' ? V.page() : V[S.stage]());
function paint(keepScroll) {
  const out = markup();
  if (out === shown && keepScroll) return;
  shown = out;
  app.innerHTML = out;
  if (!keepScroll) scrollTo(0, 0);
}
function show(dir = 'fade') {
  document.documentElement.dataset.nav = dir;
  if (document.startViewTransition && !calm.matches && !document.hidden) {
    const t = document.startViewTransition(() => paint());
    t.ready.catch(() => {}); // انتقال أسرع منه قطعه، وهذا طبيعي
    return t.updateCallbackDone;
  }
  paint();
}
async function stage(name) {
  S.stage = name;
  await show('fwd');
  if (name === 'land') playVerse();
  else setTimeout(() => $('input:not([readonly])', app)?.focus(), 350);
}
function readRoute() {
  const [name, id] = location.hash.replace(/^#\//, '').split('/');
  return V.isPage(name) && (name !== 'qatta' || id) ? { name, id } : { name: 'home' };
}
async function route() {
  if (S.stage !== 'in') return;
  if (location.hash === '#/new') return openNew();
  endTour();
  const from = S.route;
  S.route = readRoute();
  S.fail = '';
  if (S.route.name === 'log') { S.readFrom = S.st.me.read_event; markRead(); }
  const a = DEPTH[from.name], b = DEPTH[S.route.name];
  show(a === b ? 'fade' : b > a ? 'fwd' : 'back');
  await loadPage();
}
async function loadPage() {
  if (S.route.name === 'qatta') return loadQatta();
  if (S.route.name === 'more') { S.push = await pushState(); return paint(true); }
  if (S.route.name !== 'widgets') return;
  S.link = null;
  try { S.widget = await rpc('widget_state'); } catch (e) { S.fail = e.message; }
  paint(true);
}
function markRead() {
  const last = S.st.events[0]?.id || 0;
  if (last > S.st.me.read_event) { S.st.me.read_event = last; rpc('mark_read', { p_event: last }).catch(() => {}); }
}
async function loadQatta() {
  const id = S.route.id;
  try { const q = await rpc('qatta', { p_qatta: id }); if (S.route.id === id) { S.q = q; paint(true); } }
  catch (e) { if (S.route.id === id) { S.q = null; S.fail = e.message; paint(true); } }
}
async function refresh() {
  S.st = await rpc('state');
  if (S.route.name === 'qatta' && S.stage === 'in') await loadQatta();
}

// ───────────── الآية الترحيبية ─────────────
let verseTimer;
function playVerse() {
  const words = [...app.querySelectorAll('.w')];
  let i = 0;
  const done = () => { clearInterval(verseTimer); words.forEach((w) => w.classList.add('on')); app.querySelectorAll('.fade').forEach((f) => f.classList.add('on')); };
  clearInterval(verseTimer);
  S.skip = done;
  if (calm.matches) return done();
  verseTimer = setInterval(() => (i < words.length ? words[i++].classList.add('on') : done()), 240);
}

// ───────────── النوافذ السفلية ─────────────
function openSheet(name, arg = null) {
  S.sheet = name; S.arg = arg; S.reqId = uid(); S.fixed = [];
  S.inQatta = name === 'qatta-invite' ? new Set(S.q.members.filter((m) => m.status !== 'left').map((m) => m.username)) : null;
  dlg.innerHTML = String(V.SHEETS[name]());
  dlg.scrollTop = 0;
  if (!dlg.open) { dlg.classList.remove('out'); dlg.showModal(); history.pushState({ sheet: 1 }, ''); }
  if (name === 'entry') preview();
}
function hideSheet() {
  if (!dlg.open || dlg.classList.contains('out')) return;
  dlg.classList.add('out');
  setTimeout(() => { dlg.close(); dlg.innerHTML = ''; dlg.classList.remove('out'); }, calm.matches ? 0 : 200);
}
const closeSheet = () => { hideSheet(); if (history.state?.sheet) history.back(); };
function go(hash) {
  hideSheet();
  if (history.state?.sheet) { history.replaceState(null, '', '#/' + hash); route(); } else location.hash = '#/' + hash;
}
addEventListener('popstate', () => { if (!history.state?.sheet) hideSheet(); });
addEventListener('hashchange', route);
dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
dlg.addEventListener('click', (e) => { if (e.target === dlg) closeSheet(); });

let toastTimer;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 2600); }
function problem(e, root) {
  if (e.code === 'no_session') { S.st = null; closeSheet(); signOut().catch(() => {}); stage('login'); return toast(e.message); }
  const box = root && $('.err', root);
  if (box) { box.textContent = e.message || String(e); box.scrollIntoView({ block: 'nearest' }); } else toast(e.message || String(e));
  const p = root && $('input[name=pin]', root);
  if (p && ['wrong_pin', 'locked'].includes(e.code)) { p.value = ''; p.focus(); }
}
const need = (ok, ar, en) => { if (!ok) throw new Error(L(ar, en)); };

// اختصار الهاتف #/new: الرئيسية ثم نافذة التسجيل مباشرة.
function openNew() {
  history.replaceState(null, '', '#/home');
  S.route = readRoute(); shown = ''; endTour(); paint(); openSheet('add');
}
// ───────────── الدخول ─────────────
async function enter() {
  S.stage = 'in';
  if (location.hash === '#/new') return openNew();
  S.route = readRoute();
  shown = '';
  show('fwd');
  pushSync().catch(() => {}); pushState().then((x) => { S.push = x; });
  await loadPage();
  if (S.route.name === 'home') setTimeout(() => tour(), 500);
}
// الجولة تظهر مرة واحدة لكل حساب على الجهاز، وتُعاد من «المزيد».
function tour(again) {
  const key = 'katib-tour-' + S.st?.me?.id;
  let seen; try { seen = localStorage.getItem(key); } catch { seen = S.toured; }
  if (S.stage !== 'in' || S.route.name !== 'home' || dlg.open || (seen && !again)) return;
  startTour(app, () => { S.toured = 1; try { localStorage.setItem(key, '1'); } catch { /* التخزين محجوب */ } });
}
const store = {
  get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v ? sessionStorage.setItem(k, v) : sessionStorage.removeItem(k); } catch { /* التخزين محجوب */ } },
};
// proven: دخل للتو بكلمة المرور أو البصمة، فلا يُطلب الرقم السري مرة أخرى.
async function afterSession(proven) {
  S.st = await rpc('state');
  if (!S.st.me) { S.st = null; return stage('register'); }
  if (!S.st.me.has_pin || store.get('katib-reset')) return stage('setpin');
  return proven ? enter() : stage('unlock');
}
// كلمة المرور اختيارية: الحقلان فارغان يعنيان بلا تغيير.
const passwordOf = (f) => { const p = String(f.get('password') || ''), p2 = String(f.get('password2') || ''); if (!p && !p2) return ''; need(p.length >= 8 && p.length <= 72, 'كلمة المرور 8 أحرف على الأقل.', 'Use at least 8 characters.'); need(p === p2, 'كلمتا المرور غير متطابقتين.', 'The two passwords do not match.'); return p; };
async function freshSession() { const s = await session(); S.email = s.user.email; await afterSession(true); }
async function start() {
  stage('loading');
  const failed = new URLSearchParams(location.search).has('error');
  try {
    const s = await session();
    if (location.search) history.replaceState(null, '', location.pathname + '#/home');
    if (s) { S.email = s.user.email; await afterSession(); }
    else { await stage('login'); if (failed) toast(L('لم يكتمل الدخول. حاول مرة أخرى.', 'Sign-in did not finish. Try again.')); }
  } catch (e) { if (e.code === 'no_session') return stage('login'); S.fail = e.message; stage('failed'); }
}
async function leave(keepPush) { if (keepPush !== true) await pushOff().catch(() => {}); await signOut(); S.st = S.q = S.widget = S.link = null; history.replaceState(null, '', '#/home'); stage('login'); }

// ───────────── النماذج ─────────────
const amountOf = (f) => { const a = parseAmount(f.get('amount')); need(a, 'أدخل مبلغاً صحيحاً.', 'Enter a valid amount.'); return a; };
const pinOf = (f, k = 'pin') => { const p = digits(f.get(k)); need(/^\d{4}$/.test(p), 'أدخل رقمك السري المكوّن من 4 أرقام.', 'Enter your 4-digit PIN.'); return p; };
const daysOf = (f) => { if (f.get('days') === '0') return null; const d = f.get('days') === 'c' ? digits(f.get('cdays')) : f.get('days'); need(/^\d{1,4}$/.test(d) && +d > 0, 'أدخل عدد الأيام.', 'Enter the number of days.'); return +d; };
const idOf = (v) => { const u = String(v || '').trim().toLowerCase(); need(u, 'اكتب المعرّف.', 'Enter the ID.'); return u; };
const invitesOf = (f) => [...new Set([...f.getAll('users'), ...String(f.get('others') || '').toLowerCase().split(/\s+/).filter(Boolean)])].map((username) => ({ username }));
const profileArgs = (f) => ({ p_first: f.get('first'), p_last: f.get('last'), p_username: f.get('username'), p_bank_account: digits(f.get('bank_account')), p_bank_name: f.get('bank_name') });
// ينفّذ ثم يحدّث الشاشة ويغلق النافذة.
async function commit(fn, args, msg, then) {
  await rpc(fn, args);
  await refresh().catch(() => {});
  if (then) then(); else closeSheet();
  paint(true);
  const text = typeof msg === 'function' ? msg() : msg;
  if (text) toast(text);
}
const FORMS = {
  async login(f) {
    const who = String(f.get('who') || '').trim(), pw = String(f.get('password') || '');
    need(who && pw, 'اكتب بريدك أو معرّفك وكلمة المرور.', 'Enter your email or ID and your password.');
    await signInPassword(who, pw); await freshSession();
  },
  async register(f) {
    const pw = passwordOf(f);
    await rpc('save_profile', profileArgs(f));
    if (pw) await setPassword(pw).catch((e) => toast(e.message));
    await afterSession();
  },
  async password(f) { const pw = passwordOf(f); need(pw, 'اكتب كلمة المرور الجديدة.', 'Enter the new password.'); await setPassword(pw); app.querySelector('[data-form=password]')?.reset(); toast(L('حُفظت كلمة المرور', 'Password saved')); },
  async setpin(f) { const p = pinOf(f); need(p === digits(f.get('pin2')), 'الرقمان غير متطابقين.', 'The two PINs do not match.'); await rpc('set_pin', { p_pin: p }); store.set('katib-reset'); await refresh(); await enter(); },
  async unlock(f) { await rpc('check_pin', { p_pin: pinOf(f) }); await enter(); },
  async profile(f) { await commit('save_profile', profileArgs(f), L('حُفظت معلوماتك', 'Details saved'), () => {}); },
  async 'find-person'(f) { S.found = await rpc('find_user', { p_username: idOf(f.get('username')) }); openSheet('found'); },
  async 'add-person'(f) { await commit('invite_person', { p_username: f.get('username') }, null, () => openSheet('invited')); },
  async 'new-debt'(f) { 
    const claim = f.get('type') === 'claim', to = f.get('who');
    need(to, 'اختر الشخص.', 'Choose the person.');
    const args = { p_id: S.reqId, [claim ? 'p_debtor' : 'p_creditor']: to, p_amount: amountOf(f), p_days: daysOf(f), p_note: f.get('note') };
    S.tab = claim ? 'owed' : 'owe';
    await commit(claim ? 'claim_debt' : 'request_debt', args, () => (S.st.debts.find((d) => d.id === args.p_id)?.status === 'active' ? L('سُجّل الدين مباشرة', 'Debt recorded') : claim ? L('أُرسلت المطالبة بانتظار موافقته', 'Claim sent') : L('أُرسل الطلب بانتظار الرد', 'Request sent')));
  },
  async respond(f, v) { await commit('respond_debt', { p_debt: S.arg, p_accept: v === '1', p_pin: pinOf(f) }, v === '1' ? L('سُجّل الدين', 'Debt recorded') : L('رفضت الطلب', 'Request rejected')); },
  async repay(f) { await commit('pay_debt', { p_id: S.reqId, p_debt: S.arg, p_amount: amountOf(f), p_pin: pinOf(f) }, L('سُجّل السداد بانتظار التأكيد', 'Recorded, awaiting confirmation')); },
  async received(f) { await commit('receive_payment', { p_id: S.reqId, p_debt: S.arg, p_amount: amountOf(f), p_pin: pinOf(f) }, L('سُجّل السداد', 'Repayment recorded')); },
  async confirm(f, v) { await commit('respond_payment', { p_payment: S.arg, p_accept: v === '1', p_pin: pinOf(f) }, v === '1' ? L('تأكد السداد', 'Repayment confirmed') : L('سُجّل أنه لم يصلك', 'Marked as not received')); },
  async 'confirm-settle'(f, v) { await commit('respond_settlement', { p_id: S.arg, p_accept: v === '1', p_pin: pinOf(f) }, v === '1' ? L('تأكد التحويل', 'Transfer confirmed') : L('سُجّل أنه لم يصلك', 'Marked as not received')); },
  async extend(f) { await commit('extend_debt', { p_debt: S.arg, p_days: daysOf(f), p_pin: pinOf(f) }, L('مُدّدت المهلة', 'Term extended')); },
  async alias(f) { await commit('set_alias', { p_person: S.arg, p_alias: f.get('alias') }, L('حُفظ الاسم', 'Name saved')); },
  async 'new-qatta'(f) {
    const id = S.reqId; need(f.get('name').trim(), 'اكتب اسم القَطة.', 'Enter the qatta name.');
    await commit('create_qatta', { p_id: id, p_name: f.get('name'), p_mode: f.get('mode'), p_invites: invitesOf(f) }, L('أُنشئت القَطة', 'Qatta created'), () => go('qatta/' + id));
  },
  async 'qatta-settings'(f) { await commit('update_qatta', { p_qatta: S.q.id, p_name: f.get('name'), p_mode: f.get('mode'), p_recorders: f.getAll('rec') }, L('حُفظت الإعدادات', 'Settings saved')); },
  async 'qatta-invite'(f) { const ps = invitesOf(f); need(ps.length, 'اختر شخصاً أو اكتب معرّفه.', 'Choose someone or enter an ID.'); await commit('invite_qatta', { p_qatta: S.q.id, p_invites: ps }, null, () => openSheet('invited')); },
  async entry(f) {
    need(f.get('icon') || f.get('reason').trim(), 'اختر رمزاً أو اكتب السبب.', 'Pick a symbol or write the reason.');
    need(f.getAll('split').length, 'اختر شخصاً واحداً على الأقل.', 'Choose at least one person.');
    const pct = f.get('how') === 'pct' ? percents(f) : null; need(!pct || pct.ok, 'مجموع النسب يجب أن يكون 100%، ولكل شخص نسبة.', 'Percentages must add up to 100%, with a share for everyone.');
    await commit('add_entry_split', { p_id: S.reqId, p_qatta: S.q.id, p_amount: amountOf(f), p_payer: f.get('payer'), p_split: f.getAll('split'), p_percents: pct && pct.rows.map((r) => r.set), p_icon: f.get('icon'), p_reason: f.get('reason') }, L('سُجّلت في القَطة', 'Entry recorded'));
  },
  async void(f) { await commit('void_entry', { p_entry: S.arg, p_pin: pinOf(f) }, L('أُلغيت التسجيلة', 'Entry voided')); },
  async settle(f) { need(f.get('to'), 'اختر المستلم.', 'Choose the receiver.'); await commit('settle', { p_id: S.reqId, p_qatta: S.q.id, p_to: f.get('to'), p_amount: amountOf(f), p_pin: pinOf(f) }, L('سُجّل التحويل بانتظار التأكيد', 'Recorded, awaiting confirmation')); },
};
async function guard(el, root, fn) {
  if (S.busy) return;
  S.busy = true; el?.setAttribute('aria-busy', 'true');
  const box = root && $('.err', root); if (box) box.textContent = '';
  try { await fn(); } catch (e) { problem(e, root); }
  S.busy = false; el?.removeAttribute('aria-busy');
}
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target, btn = e.submitter || $('button:not([type=button])', form);
  guard(btn, form, () => FORMS[form.dataset.form](new FormData(form), btn.value));
});
document.addEventListener('input', (e) => {
  const form = e.target.closest('form'); if (!form) return;
  if (form.dataset.form === 'unlock' && digits(e.target.value).length === 4) form.requestSubmit();
  if (form.dataset.form === 'entry') {
    // آخر نسبة كُتبت تبقى. إن لم يبقَ من يأخذ الباقي عاد أقدم من حُددت نسبته إلى الحساب التلقائي.
    const u = e.target.name === 'pct' && e.target.closest('.pct').dataset.u;
    if (u) { S.fixed = S.fixed.filter((x) => x !== u); if (e.target.value.trim()) S.fixed.push(u); }
    preview();
  }
  if (e.target.name === 'to') { form.amount.value = num(+e.target.dataset.amount).replace(/,/g, ''); $('#settle-bank').innerHTML = String(V.bankBox(S.q.members.find((m) => m.user === e.target.value))); }
});
// نسب التقسيم بأجزاء من مئة من الواحد بالمئة (30% = 3000)، كما يحسبها الخادم.
function percents(f) {
  const ids = f.getAll('split'), a = parseAmount(f.get('amount')) || 0;
  S.fixed = S.fixed.filter((u) => ids.includes(u));
  if (S.fixed.length && S.fixed.length === ids.length) S.fixed.shift();
  const rows = ids.map((u) => {
    const v = digits(dlg.querySelector(`.pct[data-u="${u}"] input`).value).replace(/[٫,]/g, '.').trim();
    return { u, set: !S.fixed.includes(u) ? null : /^\d{1,3}(\.\d{0,2})?$/.test(v) ? Math.round(parseFloat(v) * 100) : NaN };
  });
  const auto = rows.filter((r) => r.set === null).sort((x, y) => (x.u < y.u ? -1 : 1)), rest = 1e4 - rows.reduce((t, r) => t + (r.set || 0), 0);
  let left = a;
  for (const r of rows) if (r.set !== null) { r.pct = r.set; r.amount = Math.floor(a * r.set / 1e4); left -= r.amount; }
  auto.forEach((r, i) => { r.pct = Math.max(0, Math.round(rest / auto.length)); r.amount = Math.max(0, Math.floor(left / auto.length) + (i < left % auto.length ? 1 : 0)); });
  return { rows, ok: rest > 0 && rows.every((r) => r.set === null || r.set > 0), rest };
}
function preview() {
  const f = new FormData($('form', dlg)), a = parseAmount(f.get('amount')), n = f.getAll('split').length, el = $('#per');
  if (f.get('how') === 'pct' && n) {
    const p = percents(f);
    for (const box of dlg.querySelectorAll('.pct')) {
      const r = p.rows.find((x) => x.u === box.dataset.u), input = $('input', box);
      box.hidden = !r; if (!r) { input.value = ''; continue; }
      box.classList.toggle('auto', r.set === null);
      if (r.set === null && input !== document.activeElement) input.value = r.pct / 100;
      $('small', box).textContent = a && p.ok ? `${num(r.amount)} ${cur()}` : '';
    }
    el.classList.toggle('neg', !p.ok);
    el.textContent = !p.ok ? L('عدّل النسب: مجموعها 100% ولكل شخص نسبة.', 'Adjust: they must total 100%, with a share for everyone.') : S.fixed.length ? L('الباقي مقسوم بالتساوي على من لم تحدد نسبته.', 'The rest is split evenly between the others.') : L('اكتب نسبة أي شخص، ويتقسم الباقي على الآخرين.', 'Type anyone’s percentage and the rest is shared out.');
    return;
  }
  el.classList.remove('neg');
  el.textContent = !n ? L('لم تختر أحداً.', 'Nobody selected.') : !a ? L(`تُقسم على ${n}`, `Split by ${n}`) : n === 1 ? L('محسوبة كاملة على شخص واحد', 'Charged fully to one person') : L(`على كل واحد ${num(Math.ceil(a / n))} ${cur()} تقريباً`, `About ${num(Math.ceil(a / n))} ${cur()} each`);
}

// ───────────── الأزرار ─────────────
async function shareLink() {
  const url = location.href.split('#')[0], text = L('كاتب: موقع لتسجيل الديون والقَطة بين الأصحاب. سجّل ما لك وما عليك بموافقة الطرفين، وقسّم مصاريفكم المشتركة ويحسب لكم من يحوّل لمن، ويصلكم تنبيه بكل عملية على الإيميل.', 'Katib records debts and shared costs between friends. Both sides approve every debt, group costs are split for you, and each operation is emailed to you.');
  if (navigator.share) { try { await navigator.share({ title: 'كاتب', text, url }); } catch { /* أغلق نافذة المشاركة */ } }
  else await copy(text + ' ' + url, L('نُسخ الرابط', 'Link copied'));
}
async function copy(v, msg) { try { await navigator.clipboard.writeText(v); toast(msg); } catch { toast(L('تعذّر النسخ. اضغط مطولاً على النص.', 'Could not copy. Long-press the text.')); } }
const ACTS = {
  'skip-verse': () => S.skip?.(),
  start, retry: start, close: closeSheet, share: shareLink, 'send-link': shareLink, signout: () => leave(),
  async 'passkey-login'() { await signInPasskey(); await freshSession(); },
  async 'passkey-add'() { await addPasskey(); toast(L('فُعّل الدخول بالبصمة على هذا الجهاز', 'Biometric sign-in is on for this device')); },
  async google() { store.set('katib-oauth', '1'); try { await signInGoogle(); } catch (e) { store.set('katib-oauth'); throw e; } },
  async forgot() { store.set('katib-reset', '1'); await leave(true); toast(L('ادخل من جديد ثم اختر رقماً سرياً.', 'Sign in again, then choose a PIN.')); },
  sheet: (d) => openSheet(d.s, d.id),
  go: (d) => go(d.v),
  adds: () => { const on = !S.st.me.adds; return commit('set_adds', { p_on: on }, on ? L('طلبات الإضافة تعمل', 'Add requests are on') : L('أوقفت طلبات الإضافة', 'Add requests are off'), () => {}); },
  async push() {
    if (S.push === 'none') return toast(V.pushNote());
    if (S.push === 'ios' || S.push === 'denied') return openSheet('push-help');
    if (S.push === 'on') { await pushOff(); toast(L('أوقفت الإشعارات على هذا الجهاز', 'Notifications are off on this device')); }
    else { await pushOn(S.st.me.push_key); }
    S.push = await pushState(); paint(true);
    if (S.push === 'denied') openSheet('push-help');
  },
  phone: (d) => { S.phone = d.v; paint(true); },
  async 'widget-show'(d) { const s = S.widget.show; S.widget = await rpc('widget_show', { p_show: s.includes(d.v) ? s.filter((x) => x !== d.v) : [...s, d.v] }); paint(true); },
  async 'widget-link'() { S.link = await rpc('widget_link'); S.widget.links = Math.min(5, S.widget.links + 1); paint(true); },
  'widget-copy': () => copy(iosWidget(S.link, location.origin + location.pathname), L('نُسخ النص', 'Copied')),
  async 'widget-off'() { S.widget = await rpc('widget_off'); S.link = null; paint(true); toast(L('توقفت كل النوافذ', 'All widgets disconnected')); },
  trust: (d) => (S.st.people.find((p) => p.user === d.id)?.trust ? commit('set_trust', { p_person: d.id, p_on: false }, L('أوقفت الثقة', 'Trust is off'), () => openSheet('person', d.id)) : openSheet('trust', d.id)),
  'trust-on': (d) => commit('set_trust', { p_person: d.id, p_on: true }, L('مُنحت الثقة', 'Trust is on'), () => openSheet('person', d.id)),
  tour: () => { go('home'); setTimeout(() => tour(true), 500); },
  tab: (d) => { S.tab = d.v; paint(true); },
  lang: (d) => { setLang(d.v); show(); },
  copy: (d) => copy(d.v, L('تم النسخ', 'Copied')),
  'person-yes': (d) => commit('respond_person', { p_id: d.id, p_accept: true }, L('تمت الإضافة', 'Added'), () => {}),
  'person-no': (d) => commit('respond_person', { p_id: d.id, p_accept: false }, L('رفضت الطلب', 'Declined'), () => {}),
  'qatta-yes': (d) => commit('respond_qatta', { p_qatta: d.id, p_accept: true }, L('انضممت إلى القَطة', 'You joined'), () => go('qatta/' + d.id)),
  'qatta-no': (d) => commit('respond_qatta', { p_qatta: d.id, p_accept: false }, L('رفضت الدعوة', 'Declined'), () => {}),
  'cancel-debt': (d) => commit('cancel_debt', { p_debt: d.id }, L('سُحب الطلب', 'Request withdrawn')),
  'remove-member': (d) => { const left = S.q.members.find((m) => m.id === d.id)?.user === S.st.me.id; return commit('remove_member', { p_member: d.id }, L('تم', 'Done'), left ? () => go('qattas') : undefined); },
  'toggle-close': () => commit('close_qatta', { p_qatta: S.q.id, p_closed: !S.q.closed }, S.q.closed ? L('أُعيد فتح القَطة', 'Qatta reopened') : L('أُغلقت القَطة', 'Qatta closed')),
  async 'entry-in'(d) { S.q = await rpc('qatta', { p_qatta: d.id }); openSheet('entry'); },
  'split-all': () => { const b = [...dlg.querySelectorAll('[name=split]')], on = !b.every((x) => x.checked); b.forEach((x) => { x.checked = on; }); preview(); },
  receipt: () => downloadReceipt(S.q, S.st.me),
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  guard(el, dlg.contains(el) ? dlg : null, async () => ACTS[el.dataset.act]?.(el.dataset));
});

// ───────────── التحديث التلقائي والقفل ─────────────
async function tick() { if (S.stage === 'in' && !S.busy && !dlg.open && !tourOn() && !document.hidden) { try { await refresh(); paint(true); } catch (e) { if (e.code === 'no_session') problem(e); } } }
setInterval(tick, 20000);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (S.stage === 'in' && hiddenAt && Date.now() - hiddenAt > 5 * 60e3) { endTour(); hideSheet(); stage('unlock'); } else tick();
});

if (window.top !== window.self) document.body.textContent = ''; // لا يُعرض الموقع داخل موقع آخر
else if (store.get('katib-oauth')) { store.set('katib-oauth'); start(); } // العودة من Google تكمل الدخول نفسه
else stage('land');
// كل نشر جديد يصل للصفحات المفتوحة: تُحمَّل النسخة الجديدة حين لا يكون المستخدم في منتصف عمل.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const sw = navigator.serviceWorker, had = !!sw.controller;
  let fresh = false;
  const swap = () => { if (fresh && !dlg.open && !S.busy && (S.stage === 'land' || (S.stage === 'in' && document.hidden))) location.reload(); };
  sw.addEventListener('controllerchange', () => { fresh = had; swap(); });
  sw.register('sw.js', { updateViaCache: 'none' }).then((reg) => document.addEventListener('visibilitychange', () => { if (document.hidden) swap(); else reg.update().catch(() => {}); })).catch(() => {});
}
