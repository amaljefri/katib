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
const DEPTH = { home: 0, bills: 1, store: 2, more: 3, dates: 4, pay: 5, qattas: 5, log: 5, qatta: 6, people: 6, statement: 6, account: 6, widgets: 6, layout: 6 };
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
  if (S.route.name === 'home') { const h = V.layout().home; return void await Promise.all([h.includes('bills') && loadBills(), h.includes('store') && loadStore(), h.includes('dates') && loadDates()]); }
  if (S.route.name === 'bills') return loadBills();
  if (S.route.name === 'store') return loadStore();
  if (S.route.name === 'dates') return loadDates();
  if (S.route.name === 'more') { S.push = await pushState(); return paint(true); }
  if (S.route.name !== 'widgets') return;
  S.link = null;
  try { S.widget = await rpc('widget_state'); } catch (e) { S.fail = e.message; }
  paint(true);
}
async function loadBills() {
  try { S.bills = await rpc('bills'); } catch (e) { if (!S.bills) S.fail = e.message; else toast(e.message); }
  paint(true);
}
async function loadDates() {
  try { S.dates = await rpc('dates'); } catch (e) { if (!S.dates) S.fail = e.message; else toast(e.message); }
  paint(true);
}
// التخصيص يظهر فوراً، ويُحفظ آخر ترتيب بعد توقف الضغط.
let layoutTimer;
function setLayout(l) {
  S.st.me.layout = l; paint(true); clearTimeout(layoutTimer);
  layoutTimer = setTimeout(() => { layoutTimer = 0; rpc('set_layout', { p_nav: l?.nav ?? null, p_home: l?.home ?? null }).catch((e) => problem(e)); }, 400);
}
const stocked = (r) => { S.store = r.items; S.past = r.past; };
async function loadStore() {
  try { const r = await rpc('store'); if (!moving) stocked(r); } catch (e) { if (!S.store) S.fail = e.message; else toast(e.message); }
  paint(true);
}
// أزرار + و − في القائمة: تتغير الكمية على الشاشة فوراً، وتُرسل الضغطات المتتابعة مجموعة.
const moves = new Map();
let moving = false;
const prodRow = (id) => app.querySelector(`.prod[data-p="${id}"]`);
// حركة الكمية: الرقم ينزلق مع اتجاه التغيير، و«+1» أو «−1» تطير من الزر.
function bump(id, by) {
  const li = !calm.matches && prodRow(id); if (!li) return;
  const up = by > 0, btn = $(`[data-by="${by}"]`, li), r = btn.getBoundingClientRect(), tag = document.createElement('span');
  $('.qty', li).animate([{ transform: `translateY(${up ? 12 : -12}px)`, opacity: 0, color: up ? 'var(--acc)' : 'var(--neg)' }, { transform: 'none', opacity: 1, color: up ? 'var(--acc)' : 'var(--neg)', offset: 0.55 }, {}], { duration: 420, easing: 'cubic-bezier(.2,.8,.3,1)' });
  btn.animate([{ transform: 'scale(.82)' }, { transform: 'scale(1.12)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
  tag.className = 'fly ' + (up ? 'pos' : 'neg'); tag.textContent = up ? '+1' : '−1'; tag.ariaHidden = 'true';
  tag.style.left = r.left + r.width / 2 + 'px'; tag.style.top = r.top + 'px'; document.body.append(tag);
  tag.animate([{ transform: 'translate(-50%, 6px) scale(.7)', opacity: 0 }, { transform: 'translate(-50%, -8px) scale(1.1)', opacity: 1, offset: 0.3 }, { transform: 'translate(-50%, -34px)', opacity: 0 }], { duration: 650, easing: 'ease-out' }).onfinish = () => tag.remove();
}
// صف المنتج: ينفتح عند الإضافة وينطوي عند الحذف.
const fold = (li, out) => {
  li.style.overflow = 'hidden';
  const shut = { height: 0, opacity: 0, transform: `translateX(${document.dir === 'rtl' ? '' : '-'}40px)` }, open = { height: li.offsetHeight + 'px', opacity: 1, transform: 'none' };
  const a = li.animate(out ? [open, shut] : [shut, open], { duration: 320, easing: 'cubic-bezier(.3,.7,.2,1)', fill: out ? 'forwards' : 'none' });
  return a.finished.catch(() => {}).then(() => { li.style.overflow = ''; });
};
function take(id, by) {
  const p = S.store.find((x) => x.id === id);
  if (!p || p.qty + by < 0) return;
  p.qty += by; moves.set(id, (moves.get(id) || 0) + by); paint(true); bump(id, by);
  if (!moving) sendMoves();
}
async function sendMoves() {
  moving = true;
  try {
    let list;
    while (moves.size) { const [id, by] = moves.entries().next().value; moves.delete(id); if (by) list = await rpc('move_product', { p_id: id, p_by: by }); }
    if (list && S.store) stocked(list);
    moving = false; paint(true);
  } catch (e) { moves.clear(); moving = false; problem(e); if (S.st) await loadStore(); }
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
  const mine = layoutTimer && S.st?.me.layout;
  S.st = await rpc('state');
  if (layoutTimer) S.st.me.layout = mine;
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
  pushSync().catch(() => {});
  const push = pushState().then((x) => { S.push = x; }, () => {});
  await loadPage(); await push;
  setTimeout(() => { if (S.route.name === 'home') tour(); if (!tourOn()) askPush(); }, 500);
}
// عند كل دخول يُطلب تفعيل الإشعارات ما دامت غير مفعّلة على هذا الجهاز. المحظورة لا يستطيع الموقع طلبها.
function askPush() { if (S.stage === 'in' && !dlg.open && ['off', 'ios'].includes(S.push)) openSheet('push-ask'); }
// الجولة تظهر مرة واحدة لكل حساب على الجهاز، وتُعاد من «المزيد».
function tour(again) {
  const key = 'katib-tour-' + S.st?.me?.id;
  let seen; try { seen = localStorage.getItem(key); } catch { seen = S.toured; }
  if (S.stage !== 'in' || S.route.name !== 'home' || dlg.open || (seen && !again)) return;
  startTour(app, () => { S.toured = 1; try { localStorage.setItem(key, '1'); } catch { /* التخزين محجوب */ } if (!again) askPush(); });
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
async function leave(keepPush) { if (keepPush !== true) await pushOff().catch(() => {}); await signOut(); S.st = S.q = S.widget = S.link = S.store = S.bills = S.dates = null; history.replaceState(null, '', '#/home'); stage('login'); }

// ───────────── النماذج ─────────────
const amountOf = (f) => { const a = parseAmount(f.get('amount')); need(a, 'أدخل مبلغاً صحيحاً.', 'Enter a valid amount.'); return a; };
const pinOf = (f, k = 'pin') => { const p = digits(f.get(k)); need(/^\d{4}$/.test(p), 'أدخل رقمك السري المكوّن من 4 أرقام.', 'Enter your 4-digit PIN.'); return p; };
const daysOf = (f) => { if (f.get('days') === '0') return null; const d = f.get('days') === 'c' ? digits(f.get('cdays')) : f.get('days'); need(/^\d{1,4}$/.test(d) && +d > 0, 'أدخل عدد الأيام.', 'Enter the number of days.'); return +d; };
const countOf = (v, min = 0) => { const n = digits(v).trim(); need(/^\d{1,7}$/.test(n) && +n >= min, 'أدخل عدداً صحيحاً.', 'Enter a whole number.'); return +n; };
const idOf = (v) => { const u = String(v || '').trim().toLowerCase(); need(u, 'اكتب المعرّف.', 'Enter the ID.'); return u; };
const invitesOf = (f) => [...new Set([...f.getAll('users'), ...String(f.get('others') || '').toLowerCase().split(/\s+/).filter(Boolean)])].map((username) => ({ username }));
const guestsOf = (f) => [...new Set(String(f.get('guests') || '').split(/[\n,،]+/).map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean))];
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
  async bill(f) {
    need(f.get('name').trim(), 'اكتب الاسم.', 'Enter the name.'); need(f.get('icon'), 'اختر أيقونة.', 'Choose an icon.');
    const id = S.arg || S.reqId; S.bills = await rpc('save_bill', { p_id: id, p_name: f.get('name'), p_icon: f.get('icon') });
    openSheet('bill', id); paint(true);
  },
  async date(f) {
    const [day, time] = [digits(f.get('day')), digits(f.get('time'))], at = new Date(`${day}T${time}`);
    need(f.get('name').trim(), 'اكتب اسم الموعد.', 'Enter the name.'); need(day, 'اختر التاريخ.', 'Choose the date.'); need(time && !isNaN(at), 'اختر الوقت.', 'Choose the time.');
    const h = !f.get('remind') ? null : +digits(f.get('hours') === 'c' ? f.get('chours') : f.get('hours'));
    need(h === null || (Number.isInteger(h) && h > 0), 'أدخل عدد الساعات.', 'Enter the number of hours.');
    S.dates = await rpc('save_date', { p_id: S.arg || S.reqId, p_name: f.get('name'), p_note: f.get('note'), p_at: at.toISOString(), p_hours: h, p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    paint(true); toast(S.arg ? L('حُفظ الموعد', 'Appointment saved') : L('أُضيف الموعد', 'Appointment added'));
    // التذكير إشعار جوال، فلا بد أن تكون الإشعارات مفعّلة
    if (h && ['off', 'ios'].includes(S.push)) return openSheet('push-ask'); if (h && S.push === 'denied') return openSheet('push-help');
    closeSheet();
  },
  async report(f) {
    need(f.get('note').trim(), 'اكتب ملاحظتك أولاً.', 'Write your note first.');
    await rpc('report', { p_id: S.reqId, p_note: f.get('note'), p_device: navigator.userAgent }); closeSheet(); toast(L('أُرسل بلاغك. شكراً لك', 'Report sent. Thank you'));
  },
  async spend(f) { S.bills = await rpc('add_spend', { p_id: S.reqId, p_bill: S.arg, p_amount: amountOf(f) }); openSheet('bill', S.arg); paint(true); toast(L('أُضيف المبلغ', 'Amount added')); },
  async product(f) {
    need(f.get('name').trim(), 'اكتب اسم المنتج.', 'Enter the product name.');
    const box = f.get('kind') === 'box' ? countOf(f.get('per')) : null, u = f.get('unit'), unit = u === 'c' ? f.get('custom').trim() : u;
    need(box === null || box > 1, 'الصندوق فيه حبتان على الأقل.', 'A box holds at least 2 pieces.'); need(u !== 'c' || unit, 'اكتب نوع الوزن.', 'Enter the unit name.');
    const w = digits(f.get('weight')).replace(/[٫,]/g, '.').trim(); need(!unit || !w || (/^\d{0,8}(\.\d{1,3})?$/.test(w) && +w > 0), 'أدخل وزناً صحيحاً.', 'Enter a valid weight.');
    const qty = box ? countOf(f.get('boxes')) * box + countOf(f.get('loose') || 0) : countOf(f.get('qty'));
    const item = { name: f.get('name').trim().replace(/\s+/g, ' '), box, weight: unit && w ? +w : null, unit: unit || null };
    // المنتج نفسه موجود: تُزاد كميته بدل تكراره.
    const same = !S.arg && S.store.find((p) => V.sameProduct(p, item));
    if (same) { need(qty, 'أدخل عدداً صحيحاً.', 'Enter a whole number.'); stocked(await rpc('move_product', { p_id: same.id, p_by: qty })); closeSheet(); paint(true); return toast(L('أُضيفت الكمية إلى ', 'Added to ') + same.name); }
    stocked(await rpc('save_product', { p_id: S.arg || S.reqId, p_name: item.name, p_box: box, p_qty: qty, p_weight: item.weight, p_unit: item.unit }));
    const edit = S.arg, li = (closeSheet(), paint(true), !edit && !calm.matches && prodRow(S.reqId)); if (li) fold(li); toast(edit ? L('حُفظ المنتج', 'Product saved') : L('أُضيف المنتج', 'Product added'));
  },
  async move(f, v) { stocked(await rpc('move_product', { p_id: S.arg, p_by: +v * countOf(f.get('count'), 1) * +f.get('by') })); openSheet('product', S.arg); paint(true); toast(v === '1' ? L('أُضيفت الكمية', 'Quantity added') : L('سُحبت الكمية', 'Quantity removed')); },
  async respond(f, v) { await commit('respond_debt', { p_debt: S.arg, p_accept: v === '1', p_pin: pinOf(f) }, v === '1' ? L('سُجّل الدين', 'Debt recorded') : L('رفضت الطلب', 'Request rejected')); },
  async repay(f) { await commit('pay_debt', { p_id: S.reqId, p_debt: S.arg, p_amount: amountOf(f), p_pin: pinOf(f) }, L('سُجّل السداد بانتظار التأكيد', 'Recorded, awaiting confirmation')); },
  async received(f) { await commit('receive_payment', { p_id: S.reqId, p_debt: S.arg, p_amount: amountOf(f), p_pin: pinOf(f) }, L('سُجّل السداد', 'Repayment recorded')); },
  async confirm(f, v) { await commit('respond_payment', { p_payment: S.arg, p_accept: v === '1', p_pin: pinOf(f) }, v === '1' ? L('تأكد السداد', 'Repayment confirmed') : L('سُجّل أنه لم يصلك', 'Marked as not received')); },
  async 'confirm-settle'(f, v) { await commit('respond_settlement', { p_id: S.arg, p_accept: v === '1', p_pin: pinOf(f) }, v === '1' ? L('تأكد التحويل', 'Transfer confirmed') : L('سُجّل أنه لم يصلك', 'Marked as not received')); },
  async extend(f) { await commit('extend_debt', { p_debt: S.arg, p_days: daysOf(f), p_pin: pinOf(f) }, L('مُدّدت المهلة', 'Term extended')); },
  async alias(f) { await commit('set_alias', { p_person: S.arg, p_alias: f.get('alias') }, L('حُفظ الاسم', 'Name saved')); },
  async 'new-qatta'(f) {
    const id = S.reqId; need(f.get('name').trim(), 'اكتب اسم القَطة.', 'Enter the qatta name.');
    await commit('new_qatta', { p_id: id, p_name: f.get('name'), p_mode: f.get('mode'), p_invites: invitesOf(f), p_guests: guestsOf(f) }, L('أُنشئت القَطة', 'Qatta created'), () => go('qatta/' + id));
  },
  async 'qatta-settings'(f) { await commit('update_qatta', { p_qatta: S.q.id, p_name: f.get('name'), p_mode: f.get('mode'), p_recorders: f.getAll('rec') }, L('حُفظت الإعدادات', 'Settings saved')); },
  async 'qatta-invite'(f) { const ps = invitesOf(f), gs = guestsOf(f); need(ps.length || gs.length, 'اختر شخصاً أو اكتب معرّفه أو اسمه.', 'Choose someone, or enter an ID or a name.'); await commit('add_to_qatta', { p_qatta: S.q.id, p_invites: ps, p_guests: gs }, ps.length ? null : L('أُضيفت الأسماء', 'Names added'), ps.length ? () => openSheet('invited') : null); },
  async 'guest-pay'(f) { const [from, to] = S.arg.split(':'); await commit('guest_pay', { p_id: S.reqId, p_qatta: S.q.id, p_from: from, p_to: to, p_amount: amountOf(f), p_pin: pinOf(f) }, L('سُجّل التحويل', 'Transfer recorded')); },
  async 'guest-void'(f) { await commit('void_guest_pay', { p_id: S.arg, p_pin: pinOf(f) }, L('أُلغي التحويل', 'Transfer voided')); },
  async entry(f) {
    need(f.get('icon') || f.get('reason').trim(), 'اختر رمزاً أو اكتب السبب.', 'Pick a symbol or write the reason.');
    need(f.getAll('split').length, 'اختر شخصاً واحداً على الأقل.', 'Choose at least one person.');
    const pct = f.get('how') === 'pct' ? percents(f) : null; need(!pct || pct.ok, 'مجموع النسب يجب أن يكون 100%، ولكل شخص نسبة.', 'Percentages must add up to 100%, with a share for everyone.');
    await commit('add_entry_split', { p_id: S.reqId, p_qatta: S.q.id, p_amount: amountOf(f), p_payer: f.get('payer'), p_split: f.getAll('split'), p_percents: pct && pct.rows.map((r) => r.set), p_icon: f.get('icon'), p_reason: f.get('reason') }, L('سُجّلت في القَطة', 'Entry recorded'));
  },
  async void(f) { await commit('void_entry', { p_entry: S.arg, p_pin: pinOf(f) }, L('أُلغيت التسجيلة', 'Entry voided')); },
  async settle(f) { need(f.get('to'), 'اختر المستلم.', 'Choose the receiver.');
    if (S.q.members.find((m) => m.user === f.get('to')).guest) return commit('guest_pay', { p_id: S.reqId, p_qatta: S.q.id, p_from: S.st.me.id, p_to: f.get('to'), p_amount: amountOf(f), p_pin: pinOf(f) }, L('سُجّل التحويل', 'Transfer recorded'));
    await commit('settle', { p_id: S.reqId, p_qatta: S.q.id, p_to: f.get('to'), p_amount: amountOf(f), p_pin: pinOf(f) }, L('سُجّل التحويل بانتظار التأكيد', 'Recorded, awaiting confirmation')); },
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
  if (form.dataset.form === 'product' && e.target.name === 'name') {
    const q = e.target.value.trim().toLowerCase(), box = $('.known', form); if (!box) return;
    let any = false; for (const b of box.querySelectorAll('button')) { b.hidden = !b.dataset.n.includes(q); any ||= !b.hidden; }
    box.hidden = !any;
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
  const url = location.href.split('#')[0], text = L('كاتب: موقع لتسجيل الديون والقَطة بين الأصدقاء. سجّل ما لك وما عليك بموافقة الطرفين، وقسّم مصاريفكم المشتركة ويحسب لكم من يحوّل لمن، ويحفظ لكم سجل كل عملية.', 'Katib records debts and shared costs between friends. Both sides approve every debt, group costs are split for you, and every operation is kept in your log.');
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
  async 'push-yes'() { await ACTS.push(); if (S.push === 'on') { closeSheet(); toast(L('فُعّلت الإشعارات على هذا الجهاز', 'Notifications are on for this device')); } else if (S.push === 'off') closeSheet(); },
  phone: (d) => { S.phone = d.v; paint(true); },
  async 'widget-show'(d) { const s = S.widget.show; S.widget = await rpc('widget_show', { p_show: s.includes(d.v) ? s.filter((x) => x !== d.v) : [...s, d.v] }); paint(true); },
  async 'widget-link'() { S.link = await rpc('widget_link'); S.widget.links = Math.min(5, S.widget.links + 1); paint(true); },
  'widget-copy': () => copy(iosWidget(S.link, location.origin + location.pathname), L('نُسخ النص', 'Copied')),
  async 'widget-off'() { S.widget = await rpc('widget_off'); S.link = null; paint(true); toast(L('توقفت كل النوافذ', 'All widgets disconnected')); },
  async 'spend-gone'(d) { S.bills = await rpc('remove_spend', { p_id: d.id }); openSheet('bill', d.bill); paint(true); toast(L('حُذف المبلغ', 'Amount deleted')); },
  async 'date-gone'(d) { S.dates = await rpc('remove_date', { p_id: d.id }); closeSheet(); paint(true); toast(L('حُذف الموعد', 'Appointment deleted')); },
  'guest-gone': (d) => commit('remove_guest', { p_guest: d.id }, L('أُخرج من القَطة', 'Removed from the qatta')),
  async 'bill-gone'(d) { S.bills = await rpc('remove_bill', { p_id: d.id }); closeSheet(); paint(true); toast(L('حُذفت الفاتورة', 'Bill deleted')); },
  // التنزيل أولاً، ثم يُصفَّر ما ظهر في السجل فقط. إن أُغلقت نافذة الحفظ لا يُصفَّر شيء.
  async 'bills-pdf'(d) {
    S.bills = await rpc('bills');
    const list = S.bills.filter((b) => b.total && (!d.id || b.id === d.id));
    need(list.length, 'لا توجد مصاريف لتنزيلها.', 'There is no spending to download.');
    if (await downloadReceipt({ name: d.id ? list[0].name : L('فواتير', 'Bills'), bills: list }, S.st.me) === false) return;
    if (d.reset) S.bills = await rpc('reset_bills', { p_spends: list.flatMap((b) => b.spends.map((s) => s.id)) });
    closeSheet(); paint(true); toast(d.reset ? L('نُزّل السجل وصُفّر العداد', 'Downloaded and reset') : L('نُزّل السجل', 'Record downloaded'));
  },
  arrange(d) {
    const l = structuredClone(V.layout()), a = l[d.k], i = a.indexOf(d.v), to = d.do === 'up' ? i - 1 : i + 1;
    if (d.do === 'on') a.push(d.v); else if (d.do === 'off') a.splice(i, 1); else if (a[to]) [a[i], a[to]] = [a[to], a[i]];
    const top = app.querySelector(`.arrange [data-k="${d.k}"][data-v="${d.v}"]`)?.getBoundingClientRect().top;
    setLayout(l);
    const li = [...app.querySelectorAll('.arrange')][d.k === 'nav' ? 0 : 1].querySelector(`li[data-x="${d.v}"]`);
    if (li && top != null && !calm.matches) { const r = li.getBoundingClientRect(); li.animate([{ transform: `translateY(${top - r.top - 8}px)`, opacity: d.do === 'on' ? 0 : 1 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.3,.7,.2,1)' }); }
    if (li) ($(`[data-do=${d.do}]:not(:disabled)`, li) || $('button:not(:disabled)', li))?.focus({ preventScroll: true });
  },
  'arrange-reset': () => { setLayout(null); toast(L('عاد الترتيب الأصلي', 'Original layout restored')); },
  // اختيار منتج سابق: يعبّئ النموذج كله ما عدا العدد.
  known(d) {
    const p = V.knownProducts()[+d.i], f = $('form', dlg), std = ['g', 'kg', 'ml', 'm'].includes(p.unit);
    f.elements.name.value = p.name; f.elements.kind.value = p.box ? 'box' : 'one'; f.elements.per.value = p.box || '';
    f.elements.unit.value = !p.unit ? '' : std ? p.unit : 'c'; f.elements.custom.value = p.unit && !std ? p.unit : ''; f.elements.weight.value = p.weight || '';
    f.elements[p.box ? 'boxes' : 'qty'].focus();
  },
  take: (d) => { take(d.id, +d.by); },
  async 'product-gone'(d) { stocked(await rpc('remove_product', { p_id: d.id })); closeSheet(); const li = prodRow(d.id); if (li && !calm.matches) await fold(li, true); paint(true); toast(L('حُذف المنتج', 'Product deleted')); },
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
