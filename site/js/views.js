import { L, html, icon, money, signed, num, cur, dateTime, dateOnly, daysWord, whenText, untilText, hoursWord, dayNum, monthShort, REASONS, BILL_ICONS, reasonText, BANKS, transfers, getLang } from './util.js';

const DAY = 864e5;
let S;
export const bind = (state) => { S = state; };
const me = () => S.st.me;
export const isMe = (id) => id === S.st?.me?.id;
export const who = (id, name) => (isMe(id) ? L('أنا', 'Me') : name || L('شخص', 'Someone'));
const rem = (d) => d.amount - d.paid;
const waiting = (d) => d.payments.filter((p) => p.status === 'pending');
const waitSum = (d) => waiting(d).reduce((a, p) => a + p.amount, 0);
const active = () => S.st.debts.filter((d) => d.status === 'active');
const sum = (mine) => active().filter((d) => d.mine === mine).reduce((a, d) => a + rem(d), 0);
const person = (uid) => S.st.people.find((p) => p.user === uid && p.status === 'accepted');
const friends = () => S.st.people.filter((p) => p.status === 'accepted');
const openQattas = () => S.st.qattas.filter((q) => !q.invited);
const qnet = () => openQattas().reduce((a, q) => a + q.net, 0);

function due(d) {
  if (!d.due) return daysWord(null);
  const n = Math.ceil((new Date(d.due) - Date.now()) / DAY);
  if (n < 0) return html`<span class="neg">${L('متأخر ', 'Overdue ')}${daysWord(-n)}</span>`;
  return n === 0 ? html`<span class="gold">${L('يستحق اليوم', 'Due today')}</span>` : L('متبقي ', 'Due in ') + daysWord(n);
}
const avatar = (name, mine) => html`<span class="av ${mine ? 'mine' : ''}" aria-hidden="true">${(name || '؟').trim()[0]}</span>`;
const empty = (text, btn) => html`<div class="empty"><p>${text}</p>${btn}</div>`;
const err = html`<p class="err" role="alert"></p>`;
const pin = (label) => html`<label for="pin">${label || L('رقمك السري للتأكيد', 'Your PIN to confirm')}</label>
  <input id="pin" name="pin" class="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" required>`;
const title = (t, sub) => html`<h2 id="sheet-title">${t}</h2>${sub ? html`<p class="mut">${sub}</p>` : ''}`;
const seg = (name, label, opts) => html`<div class="tabs seg" role="radiogroup" aria-label="${label}">${opts.map(([v, t], i) => html`<label><input type="radio" name="${name}" value="${v}" ${i ? '' : html`checked`}><span>${t}</span></label>`)}</div>`;
const closeBtn = (t) => html`<button type="button" class="btn ghost" data-act="close">${t || L('إلغاء', 'Cancel')}</button>`;
const amountField = (v, max) => html`<label for="amount">${L('المبلغ', 'Amount')} (${cur()})</label>
  <input id="amount" name="amount" class="big" inputmode="decimal" autocomplete="off" placeholder="0" value="${v ? num(v).replace(/,/g, '') : ''}" required>${max ? html`<p class="mut small">${L('الأعلى', 'Up to')} ${money(max)}</p>` : ''}`;
// open: يسمح بدين بلا مهلة (عند التسجيل، لا عند التمديد)
const terms = (open) => html`<fieldset><legend>${L('المهلة', 'Term')}</legend><div class="chips">
  ${[[1, L('يوم', '1 day')], [3, L('3 أيام', '3 days')], [7, L('أسبوع', '1 week')], [30, L('شهر', '1 month')], ...(open ? [[0, L('بدون مهلة', 'No due date')]] : []), ['c', L('مخصص', 'Custom')]].map(([v, t]) => html`<label class="chip"><input type="radio" name="days" value="${v}" ${v === 7 ? html`checked` : ''}><span>${t}</span></label>`)}</div>
  <div class="custom"><label for="cdays">${L('عدد الأيام', 'Number of days')}</label><input id="cdays" name="cdays" inputmode="numeric" maxlength="4"></div></fieldset>`;
export function bankBox(p) {
  if (p?.guest) return '';
  if (!p?.bank_account) return html`<p class="mut small">${L('لم يضف حسابه البنكي بعد.', 'No bank account added yet.')}</p>`;
  return html`<button type="button" class="bank" data-act="copy" data-v="${p.bank_account}" aria-label="${L('نسخ الحساب', 'Copy account')} ${p.bank_account}">
    ${icon('bank')}<span><small>${p.bank_name || L('الحساب البنكي', 'Bank account')}</small><bdi dir="ltr">${p.bank_account.startsWith('SA') ? p.bank_account.replace(/(.{4})(?=.)/g, '$1 ') : p.bank_account}</bdi></span>${icon('copy')}</button>`;
}

// ───────────── الدخول ─────────────
const VERSE = 'يَا أَيُّهَا الَّذِينَ آمَنُوا إِذَا تَدَايَنتُم بِدَيْنٍ إِلَىٰ أَجَلٍ مُّسَمًّى فَاكْتُبُوهُ وَلْيَكْتُب بَّيْنَكُمْ *كَاتِبٌ *بِالْعَدْلِ'.split(' ');
const logo = html`<img class="logo" src="assets/logo-green.png" width="150" height="113" alt="كاتب">`;
export const land = () => html`<main class="gate land" data-act="skip-verse">${logo}
  <p class="verse" lang="ar" dir="rtl"><span class="w">﴿</span> ${VERSE.map((w) => html`<span class="w ${w[0] === '*' ? 'hl' : ''}">${w.replace('*', '')}</span> `)}<span class="w">﴾</span></p>
  <p class="mut fade">${L('سورة البقرة، الآية ٢٨٢', 'Surat Al-Baqarah, 2:282')}</p>
  <button class="btn fade" data-act="start">${L('ابدأ', 'Start')}</button><a class="mut small fade" href="about.html">${L('ما هو كاتب؟', 'What is Katib?')}</a></main>`;
const gate = (form, body) => html`<main class="gate">${logo}<form data-form="${form}" novalidate>${body}</form></main>`;
const bio = () => (window.PublicKeyCredential ? html`<button type="button" class="btn ghost" data-act="passkey-login">${icon('lock')} ${L('الدخول بالبصمة أو الوجه', 'Use fingerprint or face')}</button>` : '');
export const login = () => gate('login', html`<h1>${L('تسجيل الدخول', 'Sign in')}</h1>
  <label for="who">${L('البريد أو المعرّف', 'Email or ID')}</label><input id="who" name="who" class="ltr" autocomplete="username" autocapitalize="none" spellcheck="false" required>
  <label for="password">${L('كلمة المرور', 'Password')}</label><input id="password" name="password" class="ltr" type="password" autocomplete="current-password" required>
  ${err}<button class="btn">${L('دخول', 'Sign in')}</button>${bio()}
  <p class="mut small" style="margin-block:1.25rem .5rem">${L('أول مرة أو نسيت كلمة المرور؟', 'New here, or forgot your password?')}</p>
  <button type="button" class="btn ghost" data-act="google">${L('الدخول بحساب Google', 'Continue with Google')}</button>
  <button type="button" class="btn text" data-act="lang" data-v="${getLang() === 'ar' ? 'en' : 'ar'}">${getLang() === 'ar' ? 'English' : 'العربية'}</button>
  <p class="mut small" style="text-align:center"><a href="privacy.html">${L('سياسة الخصوصية', 'Privacy')}</a> · <a href="terms.html">${L('شروط الاستخدام', 'Terms')}</a></p>`);
const pwFields = () => html`<label for="password">${L('كلمة المرور', 'Password')}</label><p class="mut small" id="pwh">${L('8 أحرف على الأقل. تدخل بها مع بريدك أو معرّفك.', 'At least 8 characters. Use it with your email or ID.')}</p>
  <input id="password" name="password" class="ltr" type="password" minlength="8" maxlength="72" autocomplete="new-password" aria-describedby="pwh">
  <label for="password2">${L('تأكيد كلمة المرور', 'Confirm password')}</label><input id="password2" name="password2" class="ltr" type="password" maxlength="72" autocomplete="new-password">`;
export const setpin = () => gate('setpin', html`<h1>${L('أنشئ رقمك السري', 'Create your PIN')}</h1><p class="mut">${L('أربعة أرقام تُطلب عند فتح الموقع وعند تأكيد العمليات.', '4 digits, asked when you open the site and confirm actions.')}</p>
  <label for="pin">${L('الرقم السري', 'PIN')}</label><input id="pin" name="pin" class="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required>
  <label for="pin2">${L('أعد كتابته', 'Repeat it')}</label><input id="pin2" name="pin2" class="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required>${err}<button class="btn">${L('متابعة', 'Continue')}</button>`);
export const unlock = () => gate('unlock', html`<h1>${L('أهلاً', 'Welcome')} ${me().first}</h1>
  <label for="pin">${L('أدخل رقمك السري', 'Enter your PIN')}</label><input id="pin" name="pin" class="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" required>${err}<button class="btn">${L('دخول', 'Open')}</button>
  ${bio()}<button type="button" class="btn text" data-act="forgot">${L('نسيت الرقم السري', 'Forgot PIN')}</button>`);
export const failed = () => html`<main class="gate">${logo}<p>${S.fail}</p><button class="btn" data-act="retry">${L('إعادة المحاولة', 'Try again')}</button></main>`;
export const loading = () => html`<main class="gate">${logo}<p class="mut">${L('لحظة…', 'One moment…')}</p></main>`;

const idBox = (u) => html`<button type="button" class="bank" data-act="copy" data-v="${u}" aria-label="${L('نسخ المعرّف', 'Copy ID')} ${u}">
  ${icon('user')}<span><small>${L('معرّفك الخاص', 'Your ID')}</small><bdi dir="ltr">${u}</bdi></span>${icon('copy')}</button>`;
const ident = (p) => p ? html`${idBox(p.username)}<p class="mut small"><bdi dir="ltr">${p.email}</bdi></p>`
  : html`<p class="mut small"><bdi dir="ltr">${S.email}</bdi></p><label for="username">${L('اختر معرّفك الخاص', 'Choose your ID')}</label><p class="mut small" id="uh">${L('3 أحرف على الأقل: حروف إنجليزية وأرقام ورموز. يضيفك الناس به، ولا يمكن تغييره لاحقاً.', 'At least 3: English letters, digits and symbols. People add you with it, and it cannot be changed.')}</p>
  <input id="username" name="username" class="ltr" minlength="3" maxlength="30" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="uh" required>`;
const profileFields = (p) => html`<div class="two"><div><label for="first">${L('الاسم الأول', 'First name')}</label><input id="first" name="first" maxlength="20" autocomplete="given-name" value="${p?.first}" required></div>
  <div><label for="last">${L('الاسم الأخير', 'Last name')}</label><input id="last" name="last" maxlength="20" autocomplete="family-name" value="${p?.last}" required></div></div>
  ${ident(p)}
  <label for="bank_account">${L('حسابك البنكي (اختياري)', 'Bank account (optional)')}</label><p class="mut small" id="bh">${L('أضف حسابك ليتمكن الأشخاص من تحويل الأموال إليك.', 'Add it so people can transfer money to you.')}</p>
  <input id="bank_account" name="bank_account" class="ltr" maxlength="34" autocomplete="off" aria-describedby="bh" placeholder="SA…" value="${p?.bank_account}">
  <label for="bank_name">${L('نوع حسابك البنكي (اختياري)', 'Bank (optional)')}</label><select id="bank_name" name="bank_name"><option value="">${L('اختر البنك', 'Choose the bank')}</option>${BANKS.map((b) => html`<option ${p?.bank_name === b ? html`selected` : ''}>${b}</option>`)}</select>`;
export const register = () => gate('register', html`<h1>${L('عرّفنا بنفسك', 'About you')}</h1>${profileFields()}${pwFields()}${err}<button class="btn">${L('متابعة', 'Continue')}</button>`);

// ───────────── الإطار ─────────────
function header() {
  const n = S.st.events.filter((e) => e.id > me().read_event && !isMe(e.actor)).length;
  return html`<header class="top"><a href="#/home" class="hi"><img src="assets/icon-192.png" width="40" height="40" alt=""><span>${L('أهلاً', 'Hello')} <b>${me().first}</b></span></a>
    <div class="tools"><button class="round" data-act="sheet" data-s="add-person" aria-label="${L('إضافة شخص', 'Add person')}">${icon('userplus')}</button><a class="round bell" href="#/log" aria-label="${L('السجل والتنبيهات', 'Activity')}${n ? ` (${n})` : ''}">${icon('bell')}${n ? html`<i class="badge">${n > 99 ? '99+' : n}</i>` : ''}</a></div></header>`;
}
// ما يمكن وضعه في الشريط السفلي، ولوحات «حسابي». «تسجيل» و«المزيد» ثابتان.
export const NAVS = {
  home: ['user', 'حسابي', 'Account'], bills: ['receipt', 'فواتير', 'Bills'], store: ['store', 'المخزن', 'Stock'], dates: ['dates', 'المواعيد', 'Dates'], pay: ['repay', 'السداد', 'Repay'],
  qattas: ['qatta', 'القَطة', 'Qatta'], people: ['people', 'الأشخاص', 'People'], statement: ['statement', 'الكشف', 'Statement'], log: ['bell', 'التنبيهات', 'Alerts'],
};
export const PANELS = {
  sums: ['repay', 'عليّ ولي', 'Totals'], qatta: ['qatta', 'القَطة', 'Qatta'], bills: ['receipt', 'عداد الفواتير', 'Bills counter'],
  debts: ['debt', 'قائمة الديون', 'Debts list'], dates: ['dates', 'المواعيد', 'Appointments'], store: ['store', 'المخزن', 'Stock'],
};
const LAYOUT = { nav: ['home', 'bills', 'store'], home: ['sums', 'dates', 'qatta', 'bills', 'debts'] };
export function layout() {
  const l = me().layout, pick = (k, all) => (Array.isArray(l?.[k]) ? [...new Set(l[k])].filter((x) => x in all) : LAYOUT[k]);
  return { nav: pick('nav', NAVS).slice(0, 5), home: pick('home', PANELS) };
}
function nav() {
  const ids = layout().nav, r = S.route.name, want = r === 'qatta' ? 'qattas' : r;
  const on = ids.includes(want) ? want : ['log', 'pay', 'qattas'].includes(want) && ids.includes('home') ? 'home' : 'more';
  const b = (k, [i, ar, en]) => html`<a href="#/${k}" class="${on === k ? 'on' : ''}" ${on === k ? html`aria-current="page"` : ''}>${icon(i)}<span>${L(ar, en)}</span></a>`;
  const all = [...ids.map((k) => b(k, NAVS[k])), b('more', ['more', 'المزيد', 'More'])], half = Math.ceil(all.length / 2);
  return html`<nav class="nav" aria-label="${L('التنقل', 'Navigation')}"><div>${all.slice(0, half)}</div>
    <button class="mid" data-act="sheet" data-s="add"><i>${icon('plus')}</i><span>${L('تسجيل', 'Record')}</span></button><div>${all.slice(half)}</div></nav>`;
}
const back = (to, t) => html`<div class="back"><a class="round" href="#/${to}" aria-label="${L('رجوع', 'Back')}">${icon('back', 'flip')}</a><h1>${t}</h1></div>`;

// ───────────── الرئيسية ─────────────
function inbox() {
  const out = [];
  for (const p of S.st.people.filter((x) => x.incoming && x.status === 'pending')) out.push(html`<li>${avatar(p.name)}<div class="grow"><b>${p.name}</b><small>${L('يطلب إضافتك', 'wants to add you')} · <bdi dir="ltr">${p.username}</bdi></small></div>
    <button class="btn mini ghost" data-act="person-no" data-id="${p.id}">${L('رفض', 'Decline')}</button><button class="btn mini" data-act="person-yes" data-id="${p.id}">${L('قبول', 'Accept')}</button></li>`);
  for (const q of S.st.qattas.filter((x) => x.invited)) out.push(html`<li><span class="av">${icon('qatta')}</span><div class="grow"><b>${q.name}</b><small>${q.owner_name} ${L('يدعوك إلى القَطة', 'invites you to this qatta')}</small></div>
    <button class="btn mini ghost" data-act="qatta-no" data-id="${q.id}">${L('رفض', 'Decline')}</button><button class="btn mini" data-act="qatta-yes" data-id="${q.id}">${L('قبول', 'Accept')}</button></li>`);
  for (const d of S.st.debts) {
    if (!d.sent && d.status === 'pending') out.push(html`<li>${avatar(d.name)}<div class="grow"><b>${d.name}</b><small>${d.mine ? L('يطالبك بمبلغ', 'says you owe') : L('يطلب ديناً', 'asks for')} ${money(d.amount)} · ${daysWord(d.days)}</small></div><button class="btn mini" data-act="sheet" data-s="respond" data-id="${d.id}">${L('الرد', 'Reply')}</button></li>`);
    if (!d.mine) for (const p of waiting(d)) out.push(html`<li>${avatar(d.name)}<div class="grow"><b>${d.name}</b><small>${L('يقول إنه سدد', 'says they paid')} ${money(p.amount)}</small></div><button class="btn mini" data-act="sheet" data-s="confirm" data-id="${p.id}">${L('تأكيد', 'Confirm')}</button></li>`);
  }
  for (const q of openQattas()) for (const s of q.to_confirm) out.push(html`<li><span class="av">${icon('qatta')}</span><div class="grow"><b>${s.name}</b><small>${L('حوّل لك', 'sent you')} ${money(s.amount)} · ${q.name}</small></div><button class="btn mini" data-act="sheet" data-s="confirm-settle" data-id="${s.id}">${L('تأكيد', 'Confirm')}</button></li>`);
  return out.length ? html`<section class="card wait"><h2>${L('بانتظار ردك', 'Waiting for you')}</h2><ul class="list">${out}</ul></section>` : '';
}
const debtRow = (d) => html`<li><button class="row" data-act="sheet" data-s="debt" data-id="${d.id}">${avatar(d.name)}<div class="grow"><b>${d.name}</b>
  <small>${d.status === 'pending' ? html`<span class="gold">${d.sent ? L('بانتظار موافقته', 'Waiting for approval') : L('بانتظار ردك', 'Waiting for you')}</span>` : due(d)}${d.note ? ` · ${d.note}` : ''}</small>
  ${waitSum(d) ? html`<small class="gold">${num(waitSum(d))} ${cur()} ${L('بانتظار التأكيد', 'awaiting confirmation')}</small>` : ''}
  ${d.paid ? html`<span class="bar"><i style="width:${Math.round(d.paid / d.amount * 100)}%"></i></span>` : ''}</div>${money(rem(d))}</button></li>`;
const liveQattas = () => openQattas().filter((q) => !q.closed || q.net);
const panels = {
  sums: () => html`<div class="two sums"><button class="card" data-act="tab" data-v="owe"><small>${L('عليّ', 'I owe')}</small><strong class="${sum(true) ? 'neg' : ''}">${num(sum(true))}</strong></button>
    <button class="card" data-act="tab" data-v="owed"><small>${L('لي', 'Owed to me')}</small><strong class="${sum(false) ? 'pos' : ''}">${num(sum(false))}</strong></button></div>`,
  qatta: () => { const qs = liveQattas(); return html`<section class="card qcard"><div class="head"><h2>${icon('qatta')} ${L('القَطة', 'Qatta')}</h2>${qs.length ? html`<span>${L('رصيدي', 'My balance')} ${signed(qnet())}</span>` : ''}</div>
    ${qs.length ? html`<ul class="list">${qs.slice(0, 3).map(qattaRow)}</ul><div class="acts"><a class="btn mini ghost" href="#/qattas">${L('كل القَطّات', 'All qattas')}</a><button class="btn mini" data-act="sheet" data-s="new-qatta">${L('قَطة جديدة', 'New qatta')}</button></div>`
      : html`<p class="mut">${L('اجمع أصحابك في قَطة، وسجّل من دفع، وكاتب يحسب نصيب كل واحد.', 'Bring friends together, record who paid, and Katib works out each share.')}</p><button class="btn" data-act="sheet" data-s="new-qatta">${L('إنشاء قَطة', 'Create a qatta')}</button>`}</section>`; },
  bills: () => { const bs = S.bills || [], top = [...bs].filter((b) => b.total).sort((a, b) => b.total - a.total).slice(0, 3); return html`<section class="card pbills"><div class="head"><h2>${icon('receipt')} ${L('فواتير', 'Bills')}</h2><strong class="billsum">${S.bills ? money(billSum(bs)) : '…'}</strong></div>
    ${top.length ? html`<ul class="list">${top.map(billRow)}</ul>` : html`<p class="mut">${bs.length ? L('العداد على الصفر.', 'The counter is at zero.') : L('سجّل ما تصرفه على كل فاتورة.', 'Track what you spend on each bill.')}</p>`}
    <div class="acts"><a class="btn mini ghost" href="#/bills">${L('كل الفواتير', 'All bills')}</a><button class="btn mini" data-act="sheet" data-s="bill-edit">${L('فاتورة جديدة', 'New bill')}</button></div></section>`; },
  store: () => { const ps = S.store || [], out = ps.filter((p) => !p.qty).length; return html`<section class="card"><a class="row" href="#/store"><span class="av">${icon('store')}</span><div class="grow"><b>${L('المخزن', 'Stock')}</b><small>${!S.store ? '…' : ps.length ? L('عدد المنتجات: ', 'Products: ') + ps.length : L('لا توجد منتجات بعد.', 'No products yet.')}</small></div>${out ? html`<span class="neg">${L('نفد: ', 'Out: ')}${out}</span>` : ''}${icon('next', 'flip mut')}</a></section>`; },
  dates: () => { const ds = upcoming(); return html`<section class="card pdates"><div class="head"><h2>${icon('dates')} ${L('المواعيد', 'Appointments')}</h2>${ds.length > 3 ? html`<span class="mut">${L('القادمة: ', 'Upcoming: ')}${ds.length}</span>` : ''}</div>
    ${ds.length ? html`<ul class="list">${ds.slice(0, 3).map(dateRow)}</ul>` : html`<p class="mut">${S.dates ? L('لا مواعيد قادمة.', 'No upcoming appointments.') : '…'}</p>`}
    <div class="acts"><a class="btn mini ghost" href="#/dates">${L('كل المواعيد', 'All appointments')}</a><button class="btn mini" data-act="sheet" data-s="date-edit">${L('موعد جديد', 'New appointment')}</button></div></section>`; },
  debts: () => { const items = S.st.debts.filter((d) => d.mine === (S.tab === 'owe') && ['active', 'pending'].includes(d.status)); return html`<section class="card"><div class="tabs" role="tablist"><button role="tab" aria-selected="${S.tab === 'owe' ? 'true' : 'false'}" data-act="tab" data-v="owe">${L('أدين لهم', 'I owe')}</button><button role="tab" aria-selected="${S.tab === 'owed' ? 'true' : 'false'}" data-act="tab" data-v="owed">${L('يدينون لي', 'Owed to me')}</button></div>
    ${items.length ? html`<ul class="list">${items.map(debtRow)}</ul>` : empty(S.tab === 'owe' ? L('لا ديون عليك.', 'You owe nothing.') : L('لا أحد مدين لك.', 'Nobody owes you.'))}</section>`; },
};
function home() {
  let ids = layout().home;
  if (ids.includes('qatta') && !liveQattas().length) ids = [...ids.filter((k) => k !== 'qatta'), 'qatta']; // بلا قَطة حالية تنزل لوحتها إلى الآخر
  return html`${inbox()}${ids.length ? ids.map((k) => panels[k]()) : html`<section class="card">${empty(L('لا توجد لوحات في هذه الصفحة.', 'There are no panels on this page.'))}<a class="btn ghost" href="#/layout">${L('تخصيص الواجهة', 'Customize')}</a></section>`}`;
}

// ───────────── السداد ─────────────
function pay() {
  const ds = active().filter((d) => d.mine);
  const qs = openQattas().filter((q) => q.net < 0);
  return html`${layout().nav.includes('pay') ? html`<h1>${L('السداد', 'Repay')}</h1>` : back('home', L('السداد', 'Repay'))}<section class="card">${ds.length ? html`<ul class="list">${ds.map((d) => html`<li>${avatar(d.name)}<div class="grow"><b>${d.name}</b><small>${due(d)}</small>${waitSum(d) ? html`<small class="gold">${num(waitSum(d))} ${L('بانتظار تأكيده', 'awaiting confirmation')}</small>` : ''}</div>${money(rem(d))}
    ${rem(d) > waitSum(d) ? html`<button class="btn mini" data-act="sheet" data-s="repay" data-id="${d.id}">${L('طلب السداد', 'Repay')}</button>` : ''}</li>`)}</ul>` : empty(L('لا توجد ديون للسداد.', 'Nothing to repay.'))}</section>
    ${qs.length ? html`<section class="card"><h2>${L('عليّ في القَطّات', 'Owed in qattas')}</h2><ul class="list">${qs.map(qattaRow)}</ul></section>` : ''}`;
}

// ───────────── القَطة ─────────────
const qattaRow = (q) => html`<li><a class="row" href="#/qatta/${q.id}"><span class="av">${icon('qatta')}</span><div class="grow"><b>${q.name}</b><small>${q.closed ? L('مغلقة · ', 'Closed · ') : ''}${L('المشتركون', 'Members')}: ${q.members} · ${L('المجموع', 'Total')} ${num(q.total)}</small></div>${signed(q.net)}</a></li>`;
const qattas = () => html`<div class="head">${layout().nav.includes('qattas') ? html`<h1>${L('القَطة', 'Qatta')}</h1>` : back('home', L('القَطة', 'Qatta'))}<button class="btn mini" data-act="sheet" data-s="new-qatta">${icon('plus')} ${L('قَطة جديدة', 'New qatta')}</button></div>${inbox()}
  <section class="card">${openQattas().length ? html`<ul class="list">${openQattas().map(qattaRow)}</ul>` : empty(L('لا توجد قَطّات. أنشئ واحدة وادعُ أصحابك إليها.', 'No qattas yet. Create one and invite your friends.'))}</section>`;

function qatta() {
  const q = S.q;
  if (!q || q.id !== S.route.id) return html`${back('qattas', L('القَطة', 'Qatta'))}<p class="empty">${S.fail || L('لحظة…', 'One moment…')}</p>`;
  const mine = q.members.find((m) => isMe(m.user)), total = q.entries.filter((e) => !e.voided).reduce((a, e) => a + e.amount, 0);
  const max = Math.max(1, ...q.members.map((m) => m.share)), tr = transfers(q.members);
  const pend = q.settlements.filter((s) => s.status === 'pending');
  const tone = mine.net > 0 ? 'pos' : mine.net < 0 ? 'neg' : 'zero';
  return html`<div class="back"><a class="round" href="#/qattas" aria-label="${L('رجوع', 'Back')}">${icon('back', 'flip')}</a><h1>${q.name}</h1><button class="round" data-act="sheet" data-s="qatta-settings" aria-label="${L('إعدادات القَطة', 'Qatta settings')}">${icon('gear')}</button></div>
  <section class="hero ${tone}"><small>${mine.net > 0 ? L('لي في القَطة', 'Owed to me') : mine.net < 0 ? L('عليّ في القَطة', 'I owe') : L('رصيدي متوازن', 'I am settled')}</small><strong><bdi dir="ltr">${num(mine.net, true)}</bdi> <small>${cur()}</small></strong>
    <p>${L('مجموع القَطة', 'Qatta total')} ${money(total)}</p></section>
  <div class="acts big">${q.can_record ? html`<button class="btn" data-act="sheet" data-s="entry">${icon('plus')} ${L('تسجيلة', 'Add entry')}</button>` : ''}
    ${mine.net < 0 ? html`<button class="btn ghost" data-act="sheet" data-s="settle">${icon('repay')} ${L('تسديد', 'Settle')}</button>` : ''}<button class="btn ghost" data-act="receipt">${icon('download')} ${L('تنزيل السجل', 'Download')}</button></div>
  ${q.closed ? html`<p class="note">${L('القَطة مغلقة: لا تسجيلات جديدة، والتسديد متاح.', 'Closed: no new entries, settling is still possible.')}</p>` : ''}
  ${pend.length ? html`<section class="card wait"><h2>${L('تحويلات بانتظار التأكيد', 'Transfers awaiting confirmation')}</h2><ul class="list">${pend.map((s) => html`<li><div class="grow"><b>${L('من', 'From')} ${who(s.from, s.from_name)} ${L('إلى', 'to')} ${who(s.to, s.to_name)}</b><small>${dateTime(s.at)}</small></div>${money(s.amount)}${isMe(s.to) ? html`<button class="btn mini" data-act="sheet" data-s="confirm-settle" data-id="${s.id}">${L('تأكيد', 'Confirm')}</button>` : ''}</li>`)}</ul></section>` : ''}
  <section class="card"><div class="head"><h2>${L('المشتركون وقَطّتهم', 'Members and shares')}</h2>${isMe(q.owner) && !q.closed ? html`<button class="btn mini ghost" data-act="sheet" data-s="qatta-invite">${icon('userplus')} ${L('إضافة', 'Add')}</button>` : ''}</div><ul class="list">${q.members.map((m) => html`<li><button class="row" data-act="sheet" data-s="member" data-id="${m.id}">${avatar(m.name || m.username, isMe(m.user))}<div class="grow"><b>${m.user || m.name ? who(m.user, m.name) : html`<bdi dir="ltr">${m.username}</bdi>`}</b>
    ${m.status === 'invited' ? html`<small class="gold">${L('لم يقبل الدعوة بعد', 'Has not accepted yet')}</small>` : html`<small>${L('القَطة', 'Share')} ${num(m.share)} · ${L('المدفوع', 'Paid')} ${num(m.paid)}${m.guest ? L(' · اسم مؤقت', ' · Temporary') : ''}${m.status === 'left' ? L(' · خرج', ' · Left') : ''}</small><span class="bar"><i style="width:${Math.round(m.share / max * 100)}%"></i></span>`}</div>${m.status === 'invited' ? '' : signed(m.net)}</button></li>`)}</ul></section>
  ${tr.length ? html`<section class="card"><h2>${L('من يحوّل لمن', 'Who pays whom')}</h2><ul class="list">${tr.map((x) => html`<li><div class="grow"><b>${who(x.from.user, x.from.name)}</b> <span class="mut">${L('إلى', 'to')}</span> <b>${who(x.to.user, x.to.name)}</b></div>${money(x.amount)}${canPay(x) ? html`<button class="btn mini" data-act="sheet" data-s="guest-pay" data-id="${x.from.user}:${x.to.user}">${L('تم', 'Done')}</button>` : ''}</li>`)}</ul></section>` : ''}
  <section class="card"><h2>${L('التسجيلات', 'Entries')}</h2>${q.entries.length ? html`<ul class="list">${q.entries.map((e) => html`<li class="${e.voided ? 'void' : ''}"><button class="row" data-act="sheet" data-s="entry-info" data-id="${e.id}"><span class="av">${icon(e.icon || 'receipt')}</span><div class="grow"><b>${reasonText(e)}</b>
    <small>${e.voided ? L('ملغاة · ', 'Voided · ') : ''}${L('دفعها', 'Paid by')} ${who(e.payer, e.payer_name)} · ${splitText(e, q)}</small></div>${money(e.amount)}</button></li>`)}</ul>` : empty(q.can_record ? L('لا تسجيلات بعد. سجّل أول مشترياتكم.', 'No entries yet. Record your first purchase.') : L('لا تسجيلات بعد.', 'No entries yet.'))}</section>`;
}
// تحويل طرفه بلا حساب: يسجّله المستلم إن كان له حساب، وإلا المرسل أو منشئ القَطة.
const canPay = (x) => (x.from.guest || x.to.guest) && (x.to.guest ? isMe(x.from.user) || isMe(S.q.owner) : isMe(x.to.user));
function splitText(e, q) {
  if (e.shares.length === 1) return L('على ', 'For ') + who(e.shares[0].user, e.shares[0].name);
  return e.shares.length === q.members.filter((m) => m.status === 'active').length ? L('على الكل', 'For everyone') : L(`مقسومة على ${e.shares.length}`, `Split by ${e.shares.length}`);
}

// ───────────── السجل ─────────────
const EV = {
  person_invite: ['طلب إضافة', 'Add request'], person_accept: ['قبول إضافة', 'Add accepted'], debt_request: ['طلب دين', 'Debt request'], debt_accept: ['قبول دين', 'Debt accepted'],
  claim_direct: ['تسجيل دين مباشر', 'Debt recorded directly'], debt_direct: ['تسجيل دين مباشر', 'Debt recorded directly'],
  claim_request: ['مطالبة بمبلغ', 'Claim'], claim_accept: ['قبول مطالبة', 'Claim accepted'], claim_reject: ['رفض مطالبة', 'Claim rejected'], claim_cancel: ['سحب مطالبة', 'Claim withdrawn'],
  debt_reject: ['رفض دين', 'Debt rejected'], debt_cancel: ['سحب طلب دين', 'Request withdrawn'], debt_extend: ['تمديد المهلة', 'Term extended'], pay: ['سداد بانتظار التأكيد', 'Repayment, unconfirmed'], pay_received: ['تم السداد', 'Marked as paid'], pay_confirm: ['تأكيد سداد', 'Repayment confirmed'],
  pay_reject: ['سداد لم يؤكَّد', 'Repayment rejected'], qatta_create: ['إنشاء قَطة', 'Qatta created'], qatta_invite: ['دعوة إلى قَطة', 'Qatta invite'], qatta_join: ['انضمام إلى قَطة', 'Joined a qatta'], qatta_leave: ['خروج من قَطة', 'Left a qatta'],
  qatta_close: ['إغلاق قَطة', 'Qatta closed'], qatta_open: ['إعادة فتح قَطة', 'Qatta reopened'], entry: ['تسجيلة في قَطة', 'Qatta entry'], entry_void: ['إلغاء تسجيلة', 'Entry voided'], settle: ['تحويل بانتظار التأكيد', 'Transfer, unconfirmed'],
  guest_pay: ['تسجيل تحويل', 'Transfer recorded'], guest_pay_void: ['إلغاء تحويل', 'Transfer voided'],
  settle_confirm: ['تأكيد تحويل', 'Transfer confirmed'], settle_reject: ['تحويل لم يؤكَّد', 'Transfer rejected'],
};
function log() {
  const f = S.route.id, items = S.st.events.filter((e) => !f || e.actor === f || (e.other === f));
  const fp = f && person(f);
  return html`${back('home', L('سجل العمليات', 'Activity'))}${f ? html`<a class="chip-link" href="#/log">${fp?.name || L('شخص', 'Person')} ${icon('close')}</a>` : ''}
  <section class="card">${items.length ? html`<ul class="list">${items.map((e) => { const inQ = e.kind.startsWith('entry'); return html`<li class="${e.id > S.readFrom && !isMe(e.actor) ? 'new' : ''}"><div class="grow"><b>${L(...(EV[e.kind] || [e.kind, e.kind]))}</b>
    <small>${who(e.actor, e.actor_name)}${e.other && e.other !== e.actor && !inQ ? html` ${L('إلى', 'to')} ${who(e.other, e.other_name)}` : ''}${e.qatta_name ? html` · ${e.qatta_name}` : ''}</small><small>${dateTime(e.at)}</small></div>
    ${e.amount ? money(e.amount) : e.days ? html`<span class="amt">+${daysWord(e.days)}</span>` : ''}</li>`; })}</ul>` : empty(L('لا توجد عمليات.', 'No activity yet.'))}</section>`;
}

// ───────────── المزيد ─────────────
const item = (href, i, t) => html`<li><a class="row" href="${href}"><span class="av">${icon(i)}</span><b class="grow">${t}</b>${icon('next', 'flip mut')}</a></li>`;
const act = (a, i, t) => html`<li><button class="row" data-act="${a}"><span class="av">${icon(i)}</span><b class="grow">${t}</b></button></li>`;
const PUSH = {
  on: () => L('تصلك العمليات على هذا الجهاز ولو كان كاتب مغلقاً', 'Activity reaches this device even when Katib is closed'),
  off: () => L('إشعار على جوالك عند كل عملية معك', 'A notification for every record that involves you'),
  ios: () => L('أضف كاتب إلى شاشتك الرئيسية أولاً', 'Add Katib to your home screen first'),
  denied: () => L('محظورة من إعدادات جهازك لهذا الموقع', 'Blocked in your device settings for this site'),
  none: () => L('متصفحك لا يدعمها. جرّب Chrome أو Safari', 'Not supported by this browser. Try Chrome or Safari'),
};
export const pushNote = () => PUSH[S.push]();
const more = () => html`<h1>${L('المزيد', 'More')}</h1>${idBox(me().username)}<section class="card"><ul class="list">${item('#/dates', 'dates', L('المواعيد', 'Appointments'))}${item('#/people', 'people', L('الأشخاص المضافون', 'People'))}${item('#/account', 'user', L('معلوماتي وحسابي البنكي', 'My details and bank'))}${item('#/statement', 'statement', L('كشف الحساب', 'Statement'))}${item('#/log', 'receipt', L('سجل العمليات', 'Activity'))}</ul></section>
  <section class="card"><ul class="list"><li><button class="row" role="switch" aria-checked="${me().adds ? 'true' : 'false'}" data-act="adds"><span class="av">${icon('userplus')}</span><div class="grow"><b>${L('استقبال طلبات الإضافة', 'Receive add requests')}</b><small>${me().adds ? L('يستطيع الناس إضافتك بمعرّفك', 'People can add you by your ID') : L('متوقف: لا يصلك طلب من أحد', 'Off: nobody can send you a request')}</small></div><i class="switch"></i></button></li>
  <li><button class="row" role="switch" aria-checked="${S.push === 'on' ? 'true' : 'false'}" data-act="push"><span class="av">${icon('bell')}</span><div class="grow"><b>${L('تفعيل الإشعارات', 'Phone notifications')}</b><small>${PUSH[S.push]?.() || ''}</small></div><i class="switch"></i></button></li>
  ${item('#/layout', 'gear', L('تخصيص الواجهة: الأزرار واللوحات', 'Customize buttons and panels'))}${item('#/widgets', 'widget', L('Widgets: نافذة على شاشة هاتفك', 'Widgets for your phone'))}${act('tour', 'more', L('شرح الأزرار', 'Show me around'))}${act('share', 'share', L('مشاركة كاتب', 'Share Katib'))}<li><button class="row" data-act="sheet" data-s="report"><span class="av">${icon('report')}</span><b class="grow">${L('الإبلاغ عن مشكلة', 'Report a problem')}</b></button></li><li><span class="av">${icon('lang')}</span><b class="grow">${L('اللغة', 'Language')}</b><div class="chips tight">${[['ar', 'عربي'], ['en', 'English']].map(([v, t]) => html`<button class="chip-btn ${getLang() === v ? 'on' : ''}" aria-pressed="${getLang() === v ? 'true' : 'false'}" data-act="lang" data-v="${v}">${t}</button>`)}</div></li>
  ${act('forgot', 'lock', L('تغيير الرقم السري', 'Change PIN'))}${act('signout', 'out', L('تسجيل الخروج', 'Sign out'))}</ul></section>`;
function people() {
  const ps = S.st.people.filter((p) => !(p.incoming && p.status === 'pending'));
  return html`${back('more', L('الأشخاص المضافون', 'People'))}${inbox()}${idBox(me().username)}<section class="card">${ps.length ? html`<ul class="list">${ps.map((p) => p.status === 'accepted' ? html`<li><button class="row" data-act="sheet" data-s="person" data-id="${p.user}">${avatar(p.name)}<div class="grow"><b>${p.name}</b><small><bdi dir="ltr">${p.username}</bdi></small></div>${icon('next', 'flip mut')}</button></li>`
    : html`<li>${avatar(p.name)}<div class="grow"><b>${p.name}</b><small class="gold">${L('بانتظار موافقته', 'Waiting for approval')}</small></div><button class="btn mini ghost" data-act="send-link">${L('أرسل له الرابط', 'Send link')}</button></li>`)}</ul>` : empty(L('أضف شخصاً بمعرّفه لتبدأ التسجيل معه.', 'Add someone by their ID to start.'))}</section>
  <button class="btn" data-act="sheet" data-s="add-person">${icon('userplus')} ${L('إضافة شخص', 'Add person')}</button>`;
}
function statement() {
  const by = new Map();
  for (const d of active()) { const r = by.get(d.user) || { name: d.name, owe: 0, owed: 0 }; r[d.mine ? 'owe' : 'owed'] += rem(d); by.set(d.user, r); }
  return html`${back('more', L('كشف الحساب', 'Statement'))}<section class="card"><ul class="list">${[...by.values()].map((r) => html`<li>${avatar(r.name)}<div class="grow"><b>${r.name}</b><small>${L('عليّ', 'I owe')} ${num(r.owe)} · ${L('لي', 'Owed')} ${num(r.owed)}</small></div>${signed(r.owed - r.owe)}</li>`)}
    ${openQattas().filter((q) => q.net).map(qattaRow)}<li class="total"><b class="grow">${L('الصافي', 'Net')}</b>${signed(sum(false) - sum(true) + qnet())}</li></ul></section>`;
}
const account = () => html`${back('more', L('معلوماتي', 'My details'))}<form class="card" data-form="profile" novalidate>${profileFields(me())}${err}<button class="btn">${L('حفظ', 'Save')}</button></form>
  <form class="card" data-form="password" novalidate><h2>${L('كلمة المرور', 'Password')}</h2>${pwFields()}${err}<button class="btn">${L('حفظ كلمة المرور', 'Save password')}</button></form>
  ${window.PublicKeyCredential ? html`<section class="card"><h2>${L('البصمة أو الوجه', 'Fingerprint or face')}</h2><p class="mut small">${L('فعّلها على هذا الجهاز لتدخل دون كلمة مرور.', 'Turn it on for this device to sign in without a password.')}</p><button class="btn ghost" data-act="passkey-add">${icon('lock')} ${L('تفعيل على هذا الجهاز', 'Turn on for this device')}</button></section>` : ''}`;

// ───────────── نافذة شاشة الهاتف ─────────────
const step = (n, t, body) => html`<li><span class="av">${n}</span><div class="grow"><b>${t}</b>${body || ''}</div></li>`;
function widgets() {
  const w = S.widget, top = back('more', 'Widgets');
  if (!w) return html`${top}<p class="empty">${S.fail || L('لحظة…', 'One moment…')}</p>`;
  const on = (k) => w.show.includes(k), ios = S.phone === 'ios';
  const row = (k, i, t, sub) => html`<li><button class="row" role="switch" aria-checked="${on(k) ? 'true' : 'false'}" data-act="widget-show" data-v="${k}"><span class="av">${icon(i)}</span><div class="grow"><b>${t}</b><small>${sub}</small></div><i class="switch"></i></button></li>`;
  const tile = (t, n, cls, sign) => html`<div><small>${t}</small><strong class="${cls}"><bdi dir="ltr">${num(n, sign)}</bdi></strong></div>`;
  const make = html`<button class="btn mini" data-act="widget-link">${L('تجهيز الربط', 'Prepare the link')}</button>`;
  return html`${top}<p class="mut">${L('نافذة صغيرة على شاشة هاتفك الرئيسية. اختر ما تعرضه، ثم أضفها.', 'A small panel on your home screen. Choose what it shows, then add it.')}</p>
  <section class="phone" aria-label="${L('معاينة', 'Preview')}"><div class="wdg"><b class="pos">كاتب</b>${on('debts') || on('qatta') ? html`<div class="wt">${on('debts') ? html`${tile(L('عليّ', 'I owe'), sum(true), sum(true) ? 'neg' : '')}${tile(L('لي', 'Owed to me'), sum(false), sum(false) ? 'pos' : '')}` : ''}${on('qatta') ? tile(L('القَطة', 'Qatta'), qnet(), qnet() < 0 ? 'neg' : qnet() ? 'pos' : '', true) : ''}</div>` : ''}${on('add') ? html`<span class="wb">${L('تسجيل', 'Record')}</span>` : ''}</div></section>
  <section class="card"><h2>${L('ماذا تعرض؟', 'What should it show?')}</h2><ul class="list">${row('debts', 'debt', L('الديون', 'Debts'), L('ما عليك وما لك', 'What you owe and are owed'))}${row('qatta', 'qatta', L('القَطة', 'Qatta'), L('رصيدك في كل القَطّات', 'Your balance in all qattas'))}${row('add', 'plus', L('زر التسجيل السريع', 'Quick record button'), L('يفتح التسجيل في كاتب مباشرة', 'Opens recording in Katib'))}</ul></section>
  <section class="card"><h2>${L('أضفها إلى هاتفك', 'Add it to your phone')}</h2><div class="tabs" role="tablist"><button role="tab" aria-selected="${ios ? 'false' : 'true'}" data-act="phone" data-v="android">${L('أندرويد', 'Android')}</button><button role="tab" aria-selected="${ios ? 'true' : 'false'}" data-act="phone" data-v="ios">${L('آيفون', 'iPhone')}</button></div>
  <ol class="list steps">${ios ? html`${step(1, L('حمّل Scriptable المجاني', 'Get the free Scriptable app'), html`<a class="btn mini ghost" href="https://apps.apple.com/app/scriptable/id1405459188" rel="noopener">App Store</a>`)}
    ${step(2, L('انسخ نص النافذة', 'Copy the widget text'), S.link ? html`<button class="btn mini" data-act="widget-copy">${icon('copy')} ${L('نسخ النص', 'Copy')}</button>` : make)}
    ${step(3, L('ألصقه في Scriptable ثم اضغط Done', 'Paste it in Scriptable, then Done'), html`<a class="btn mini ghost" href="scriptable:///add">${L('فتح Scriptable', 'Open Scriptable')}</a>`)}
    ${step(4, L('أضف النافذة', 'Add the widget'), html`<small>${L('اضغط مطولاً على شاشتك، ثم + ثم Scriptable. بعدها اضغط مطولاً على النافذة، ثم تعديل الأداة، واختر النص من خانة Script.', 'Long-press your screen, tap +, choose Scriptable. Then long-press the widget, Edit Widget, and pick the script.')}</small>`)}`
    : html`${step(1, L('حمّل تطبيق النافذة', 'Get the widget app'), html`<small>${L('سيطلب هاتفك السماح بالتثبيت من المتصفح لأنه من خارج المتجر.', 'Your phone will ask to allow installs from the browser, as it is not from the store.')}</small><small>${L('في سامسونج: إن ظهر "Unknown app blocked"، أوقف "الحظر التلقائي" (Auto Blocker) من الإعدادات ثم الأمان والخصوصية، وثبّت التطبيق، ثم أعد تشغيله.', 'On Samsung: if you see "Unknown app blocked", turn off Auto Blocker in Settings, Security and privacy, install the app, then turn it back on.')}</small><a class="btn mini ghost" href="app/katib.apk" download>${icon('download')} ${L('تحميل', 'Download')}</a>`)}
    ${step(2, L('اربطه بحسابك', 'Link it to your account'), S.link ? html`<a class="btn mini" href="intent://link?t=${S.link}#Intent;scheme=katib;package=io.github.amaljefri.katib;end">${L('ربط التطبيق', 'Link the app')}</a>` : make)}
    ${step(3, L('اضغط "إضافة النافذة إلى الشاشة"', 'Tap "Add" in the app'), html`<small>${L('يظهر الزر في التطبيق بعد الربط.', 'The button appears in the app once linked.')}</small>`)}`}</ol></section>
  <p class="mut small">${L('أي شخص يرى شاشتك يرى أرقام النافذة. لا يمكن التسجيل منها دون الدخول إلى كاتب.', 'Anyone who sees your screen sees these numbers. Nothing can be recorded without signing in.')}</p>
  ${w.links ? html`<button class="btn bad" data-act="widget-off">${L('إيقاف كل النوافذ المرتبطة', 'Disconnect all widgets')}</button>` : ''}`;
}

// ───────────── المخزن ─────────────
const product = (id) => S.store.find((p) => p.id === id);
const few = (n) => n % 100 >= 3 && n % 100 <= 10;
const boxes = (n) => `${n.toLocaleString('en')} ${L(few(n) ? 'صناديق' : 'صندوق', n === 1 ? 'box' : 'boxes')}`;
const pieces = (n) => `${n.toLocaleString('en')} ${L(few(n) ? 'حبات' : 'حبة', n === 1 ? 'piece' : 'pieces')}`;
// 49 حبة في صناديق من 10: «4 صناديق × 10 و 9 حبات»
function stock(p) {
  if (!p.qty) return html`<span class="neg">${L('نفدت الكمية', 'Out of stock')}</span>`;
  const b = p.box ? Math.floor(p.qty / p.box) : 0, r = p.qty - b * (p.box || 0);
  return [b && `${boxes(b)} × ${p.box}`, r && pieces(r)].filter(Boolean).join(L(' و ', ' + '));
}
const weightOf = (p) => (p.unit ? html`<bdi>${p.weight ? p.weight + ' ' : ''}${p.unit}</bdi>` : '');
export const sameProduct = (a, b) => a.name === b.name && a.box === b.box && a.weight === b.weight && a.unit === b.unit;
export const knownProducts = () => [...S.store, ...S.past.filter((p) => !S.store.some((x) => sameProduct(x, p)))];
function store() {
  const add = html`<button class="btn" data-act="sheet" data-s="product-edit">${icon('plus')} ${L('إضافة منتج', 'Add product')}</button>`;
  return html`<h1>${L('المخزن', 'Stock')}</h1><section class="card">${!S.store ? html`<p class="mut">${S.fail || L('لحظة…', 'One moment…')}</p>` : S.store.length ? html`<ul class="list">${S.store.map((p) => html`<li class="prod" data-p="${p.id}"><button class="row" data-act="sheet" data-s="product" data-id="${p.id}"><span class="grow"><b>${p.name}</b>${p.unit ? html` <span class="mut small">${weightOf(p)}</span>` : ''}<small class="qty">${stock(p)}</small></span></button>
    <button class="round" data-act="take" data-id="${p.id}" data-by="-1" aria-label="${L('سحب حبة من', 'Remove one piece of')} ${p.name}" ${p.qty ? '' : html`disabled`}>${icon('minus')}</button><button class="round" data-act="take" data-id="${p.id}" data-by="1" aria-label="${L('إضافة حبة إلى', 'Add one piece of')} ${p.name}">${icon('plus')}</button></li>`)}</ul>` : empty(L('لا توجد منتجات بعد.', 'No products yet.'))}</section>${S.store ? add : ''}`;
}

// ───────────── فواتير ─────────────
const billOf = (id) => S.bills.find((b) => b.id === id);
const billRow = (b) => html`<li><button class="row" data-act="sheet" data-s="bill" data-id="${b.id}"><span class="av">${icon(b.icon)}</span><div class="grow"><b>${b.name}</b><small>${b.spends.length ? L('آخر مبلغ ', 'Last on ') + dateOnly(b.spends[0].at) : L('لا مصاريف بعد', 'Nothing spent yet')}</small></div>${money(b.total)}</button></li>`;
const billSum = (list) => list.reduce((a, b) => a + b.total, 0);
function bills() {
  if (!S.bills) return html`<h1>${L('فواتير', 'Bills')}</h1><section class="card"><p class="mut">${S.fail || L('لحظة…', 'One moment…')}</p></section>`;
  const total = billSum(S.bills);
  return html`<h1>${L('فواتير', 'Bills')}</h1>${S.bills.length ? html`<section class="card"><div class="head"><span class="mut">${L('مجموع المصاريف', 'Total spent')}</span><strong class="billsum">${money(total)}</strong></div>
    <ul class="list">${S.bills.map(billRow)}</ul></section>`
    : html`<section class="card">${empty(L('لا توجد فواتير بعد.', 'No bills yet.'))}</section>`}
    <button class="btn" data-act="sheet" data-s="bill-edit">${icon('plus')} ${L('إضافة فاتورة', 'Add bill')}</button>${total ? html`<button class="btn ghost" data-act="sheet" data-s="bills-log">${icon('download')} ${L('تنزيل السجل', 'Download record')}</button>` : ''}`;
}

// ───────────── المواعيد ─────────────
const dateOf = (id) => S.dates.find((d) => d.id === id);
const isPast = (d) => new Date(d.at) <= Date.now();
const upcoming = () => (S.dates || []).filter((d) => !isPast(d));
const dateRow = (d) => html`<li class="${isPast(d) ? 'gone' : ''}"><button class="row" data-act="sheet" data-s="date" data-id="${d.id}"><span class="day" aria-hidden="true"><b>${dayNum(d.at)}</b><small>${monthShort(d.at)}</small></span>
  <div class="grow"><b>${d.name}</b><small>${whenText(d.at)}</small>${d.note ? html`<small class="cut">${d.note}</small>` : ''}</div>${isPast(d) ? '' : html`<span class="soon">${d.hours && !d.reminded ? icon('bell') : ''}${untilText(d.at)}</span>`}</button></li>`;
function dates() {
  const top = layout().nav.includes('dates') ? html`<h1>${L('المواعيد', 'Appointments')}</h1>` : back('more', L('المواعيد', 'Appointments'));
  if (!S.dates) return html`${top}<section class="card"><p class="mut">${S.fail || L('لحظة…', 'One moment…')}</p></section>`;
  const next = upcoming(), past = S.dates.filter(isPast);
  return html`${top}<section class="card">${next.length ? html`<ul class="list">${next.map(dateRow)}</ul>` : empty(L('لا مواعيد قادمة. أضف موعداً ليظهر هنا مرتباً من الأقرب.', 'No upcoming appointments. Add one and it appears here, nearest first.'))}</section>
    <button class="btn" data-act="sheet" data-s="date-edit">${icon('plus')} ${L('إضافة موعد', 'Add appointment')}</button>
    ${past.length ? html`<section class="card"><h2>${L('مواعيد مضت', 'Past')}</h2><ul class="list">${past.map(dateRow)}</ul></section>` : ''}`;
}

// ───────────── تخصيص الواجهة ─────────────
function customize() {
  const l = layout();
  const part = (k, all, name, note, max) => {
    const rest = Object.keys(all).filter((x) => !l[k].includes(x)), full = l[k].length >= max;
    const label = (x) => L(all[x][1], all[x][2]);
    const btn = (what, x, i, t, off) => html`<button class="round" data-act="arrange" data-k="${k}" data-v="${x}" data-do="${what}" aria-label="${t} ${label(x)}" ${off ? html`disabled` : ''}>${icon(i)}</button>`;
    return html`<section class="card arrange"><h2>${name}</h2><p class="mut small">${note}</p><ul class="list">${l[k].map((x, i) => html`<li data-x="${x}"><span class="av">${icon(all[x][0])}</span><b class="grow">${label(x)}</b>${btn('up', x, 'up', L('تقديم', 'Move up'), !i)}${btn('down', x, 'down', L('تأخير', 'Move down'), i === l[k].length - 1)}${btn('off', x, 'close', L('إزالة', 'Remove'))}</li>`)}</ul>
    ${rest.length ? html`<h3>${L('يمكنك إضافتها', 'Available to add')}</h3>${full ? html`<p class="mut small">${L('الشريط ممتلئ. أزل زراً لتضيف غيره.', 'The bar is full. Remove a button to add another.')}</p>` : ''}<div class="chips">${rest.map((x) => html`<button class="chip-btn" data-act="arrange" data-k="${k}" data-v="${x}" data-do="on" ${full ? html`disabled` : ''}>${icon('plus')} ${label(x)}</button>`)}</div>` : ''}</section>`;
  };
  return html`${back('more', L('تخصيص الواجهة', 'Customize'))}${part('nav', NAVS, L('أزرار الشريط السفلي', 'Bottom bar buttons'), L('زرّا «تسجيل» و«المزيد» ثابتان.', '"Record" and "More" always stay.'), 5)}${part('home', PANELS, L('لوحات حسابي', 'Account panels'), L('تظهر في «حسابي» بهذا الترتيب.', 'Shown on Account in this order.'), 99)}
    ${me().layout ? html`<button class="btn ghost" data-act="arrange-reset">${L('استعادة الترتيب الأصلي', 'Restore the original layout')}</button>` : ''}`;
}

const PAGES = { layout: customize, bills, store, dates, widgets, home, pay, qattas, qatta, log, more, people, statement, account };
export const isPage = (n) => n in PAGES;
export const page = () => html`${header()}<main class="page">${PAGES[S.route.name]()}</main>${nav()}`;

// ───────────── النوافذ السفلية ─────────────
const debt = (id) => S.st.debts.find((d) => d.id === id);
const line = (a, b) => html`<div class="line"><span class="mut">${a}</span><span>${b}</span></div>`;
const memberChip = (type, name, m, on) => html`<label class="chip"><input type="${type}" name="${name}" value="${m.user}" ${on ? html`checked` : ''}><span>${who(m.user, m.name)}</span></label>`;
const invitees = () => html`${friends().length ? html`<fieldset><legend>${L('من الأشخاص المضافين', 'From your people')}</legend><div class="chips">${friends().filter((p) => !S.inQatta?.has(p.username)).map((p) => html`<label class="chip"><input type="checkbox" name="users" value="${p.username}"><span>${p.name}</span></label>`)}</div></fieldset>` : ''}
  <label for="others">${L('معرّفات أخرى، كل معرّف في سطر', 'Other IDs, one per line')}</label><textarea id="others" name="others" class="ltr" rows="2" autocapitalize="none" spellcheck="false"></textarea>
  <label for="guests">${L('أسماء بلا حساب، كل اسم في سطر', 'Names without an account, one per line')}</label><p class="mut small" id="gh">${L('أسماء مؤقتة تبقى داخل هذه القَطة فقط.', 'Temporary names that stay inside this qatta only.')}</p><textarea id="guests" name="guests" rows="2" autocomplete="off" aria-describedby="gh"></textarea>`;
const modes = (mode) => html`<fieldset><legend>${L('من يسجّل المشتريات؟', 'Who can record purchases?')}</legend><div class="chips"><label class="chip"><input type="radio" name="mode" value="all" ${mode === 'all' ? html`checked` : ''}><span>${L('كل المشتركين', 'Everyone')}</span></label>
  <label class="chip"><input type="radio" name="mode" value="selected" ${mode !== 'all' ? html`checked` : ''}><span>${L('أشخاص أحددهم', 'People I choose')}</span></label></div></fieldset>`;

function guest(q, m) {
  const pays = q.settlements.filter((s) => s.recorder && s.status === 'confirmed' && [s.from, s.to].includes(m.user));
  return html`${title(m.name, L('اسم مؤقت بلا حساب، موجود في هذه القَطة فقط.', 'A temporary name with no account, only in this qatta.'))}${line(L('القَطة', 'Share'), money(m.share))}${line(L('المدفوع', 'Paid'), money(m.paid))}${line(L('الرصيد', 'Balance'), signed(m.net))}
    ${pays.length ? html`<h3>${L('التحويلات', 'Transfers')}</h3><ul class="list">${pays.map((s) => html`<li><div class="grow"><b>${who(s.from, s.from_name)} ${L('إلى', 'to')} ${who(s.to, s.to_name)}</b><small>${dateTime(s.at)}</small></div>${money(s.amount)}${isMe(s.recorder) ? html`<button class="round" data-act="sheet" data-s="guest-void" data-id="${s.id}" aria-label="${L('إلغاء تحويل', 'Void')} ${num(s.amount)}">${icon('trash')}</button>` : ''}</li>`)}</ul>` : ''}
    <p class="err" role="alert"></p><div class="stack">${isMe(q.owner) && m.status === 'active' ? html`<button class="btn bad" data-act="guest-gone" data-id="${m.id}">${L('إخراج من القَطة', 'Remove from qatta')}</button>` : ''}${closeBtn(L('إغلاق', 'Close'))}</div>`;
}
export const SHEETS = {
  add: () => {
    const row = (act, d, i, t, sub) => html`<li><button class="row" data-act="${act}" ${d}><span class="av">${icon(i)}</span><div class="grow"><b>${t}</b><small>${sub}</small></div>${icon('next', 'flip')}</button></li>`;
    return html`${title(L('تسجيل', 'Record'))}<ul class="list">${row('sheet', html`data-s="add-debt"`, 'debt', L('تسجيل دين', 'Record a debt'), L('مبلغ لك أو عليك', 'Money owed to you or by you'))}
    ${openQattas().filter((q) => q.can_record && !q.closed).map((q) => row('entry-in', html`data-id="${q.id}"`, 'qatta', L('تسجيل على القَطة', 'Record in the qatta'), q.name))}
    ${row('sheet', html`data-s="add-pay"`, 'repay', L('تسجيل سداد', 'Record a repayment'), L('سداد عليك، أو سداد استلمته', 'One you made or received'))}</ul>${closeBtn()}`;
  },
  'add-pay': () => {
    const open = active().filter((d) => rem(d) > waitSum(d)), qs = openQattas().filter((q) => q.net < 0);
    const row = (d) => html`<li><button class="row" data-act="sheet" data-s="${d.mine ? 'repay' : 'received'}" data-id="${d.id}">${avatar(d.name)}<div class="grow"><b>${d.name}</b><small>${due(d)}${d.note ? ` · ${d.note}` : ''}</small></div>${money(rem(d) - waitSum(d))}</button></li>`;
    const part = (t, list) => (list.length ? html`<h3>${t}</h3><ul class="list">${list}</ul>` : '');
    return html`${title(L('تسجيل سداد', 'Record a repayment'))}${open.length || qs.length ? '' : empty(L('لا توجد ديون لتسجيل سدادها.', 'There are no debts to repay.'))}
    ${part(L('عليّ: طلب السداد', 'I owe: repay'), open.filter((d) => d.mine).map(row))}${part(L('لي: تم السداد', 'Owed to me: mark as paid'), open.filter((d) => !d.mine).map(row))}
    ${part(L('عليّ في القَطة', 'I owe in a qatta'), qs.map((q) => html`<li><button class="row" data-act="go" data-v="qatta/${q.id}"><span class="av">${icon('qatta')}</span><div class="grow"><b>${q.name}</b></div>${money(-q.net)}</button></li>`))}<div class="stack">${closeBtn()}</div>`;
  },
  // «مطالبة مبلغ» (لي على غيري) هي الأولى، و«تسجيل دين» (عليّ لغيري). النص يتبدل من CSS.
  'add-debt': () => { const alt = (a, b) => html`<span class="if-claim">${a}</span><span class="if-debt">${b}</span>`; return html`${title(L('تسجيل دين', 'Record a debt'))}
    ${friends().length ? html`<form data-form="new-debt" novalidate>${seg('type', L('نوع التسجيل', 'Type'), [['claim', L('مطالبة مبلغ', 'Claim money')], ['debt', L('تسجيل دين', 'Record a debt')]])}
    <p class="mut">${alt(L('مبلغ لك على شخص. يُسجَّل عليه بعد موافقته.', 'Money someone owes you. Recorded once they accept.'), L('مبلغ عليك لشخص. يُسجَّل عليك بعد موافقته.', 'Money you owe someone. Recorded once they accept.'))}</p>
    <fieldset><legend>${alt(L('من عليه المبلغ؟', 'Who owes you?'), L('لمن المبلغ؟', 'Who do you owe?'))}</legend><div class="chips">${friends().map((p) => html`<label class="chip"><input type="radio" name="who" value="${p.user}" ${S.arg === p.user ? html`checked` : ''}><span>${p.name}</span></label>`)}</div></fieldset>
    ${amountField()}<label for="note">${L('السبب (اختياري)', 'Reason (optional)')}</label><input id="note" name="note" maxlength="60">${terms(true)}${err}<button class="btn">${alt(L('إرسال المطالبة', 'Send claim'), L('إرسال الطلب', 'Send request'))}</button></form>`
    : html`${empty(L('لتطالب بمبلغ أو تسجّل ديناً، أضف الشخص بمعرّفه أولاً.', 'To claim money or record a debt, add the person by their ID first.'))}<button class="btn" data-act="sheet" data-s="add-person">${icon('userplus')} ${L('إضافة شخص', 'Add person')}</button>`}
    ${closeBtn()}`; },
  'add-person': () => html`${title(L('إضافة شخص', 'Add person'), L('ابحث بمعرّفه الخاص كاملاً.', 'Search for their exact ID.'))}<form data-form="find-person" novalidate><label for="find">${L('المعرّف', 'ID')}</label><input id="find" name="username" class="ltr big" maxlength="30" autocomplete="off" autocapitalize="none" spellcheck="false" required>${err}<button class="btn">${L('بحث', 'Search')}</button>${closeBtn()}</form>`,
  found: () => html`${title(S.found.name)}<p class="mut"><bdi dir="ltr">${S.found.username}</bdi></p><p class="mut small">${L('يُضاف بعد موافقته.', 'They are added once they accept.')}</p><form data-form="add-person" novalidate><input type="hidden" name="username" value="${S.found.username}">${err}<button class="btn">${L('إرسال الدعوة', 'Send invite')}</button>${closeBtn()}</form>`,
  invited: () => html`${title(L('أُرسلت الدعوة', 'Invite sent'), L('تظهر له عند دخوله إلى كاتب.', 'They will see it when they open Katib.'))}<button class="btn ghost" data-act="send-link">${icon('share')} ${L('أرسل له الرابط', 'Send the link')}</button>${closeBtn(L('تم', 'Done'))}`,
  debt: () => { const d = debt(S.arg), me_ = L('أنا', 'Me'); return html`${title(L('وثيقة دين', 'Debt record'))}
    ${line(L('الدائن', 'Lender'), d.mine ? d.name : me_)}${line(L('المدين', 'Borrower'), d.mine ? me_ : d.name)}${line(L('المبلغ', 'Amount'), money(d.amount))}${line(L('المسدد', 'Repaid'), money(d.paid))}${line(L('المتبقي', 'Remaining'), money(rem(d)))}${waitSum(d) ? line(L('سداد بانتظار التأكيد', 'Awaiting confirmation'), money(waitSum(d))) : ''}
    ${line(L('سُجّل في', 'Recorded'), dateTime(d.at))}${d.due ? line(L('الاستحقاق', 'Due'), dateOnly(d.due)) : line(L('المهلة', 'Term'), daysWord(d.days))}${d.note ? line(L('السبب', 'Reason'), d.note) : ''}
    <div class="stack">${d.status === 'pending' ? d.sent ? html`<button class="btn bad" data-act="cancel-debt" data-id="${d.id}">${d.mine ? L('سحب الطلب', 'Withdraw request') : L('سحب المطالبة', 'Withdraw claim')}</button>` : html`<button class="btn" data-act="sheet" data-s="respond" data-id="${d.id}">${L('الرد على الطلب', 'Reply')}</button>` : ''}
    ${d.status === 'active' ? d.mine ? rem(d) > waitSum(d) ? html`<button class="btn" data-act="sheet" data-s="repay" data-id="${d.id}">${L('طلب السداد', 'Repay')}</button>` : '' : html`${waiting(d).map((p) => html`<button class="btn" data-act="sheet" data-s="confirm" data-id="${p.id}">${L('تأكيد استلام', 'Confirm receipt of')} ${money(p.amount)}</button>`)}${rem(d) > waitSum(d) ? html`<button class="btn" data-act="sheet" data-s="received" data-id="${d.id}">${L('تم السداد', 'Mark as paid')}</button>` : ''}${d.due && html`<button class="btn ghost" data-act="sheet" data-s="extend" data-id="${d.id}">${L('تمديد المهلة', 'Extend term')}</button>`}` : ''}${closeBtn(L('إغلاق', 'Close'))}</div>`; },
  respond: () => { const d = debt(S.arg); return html`${d.mine ? title(L('مطالبة من ', 'Claim from ') + d.name, L('إذا وافقت سُجّل المبلغ ديناً عليك.', 'If you accept, it is recorded as your debt.')) : title(L('طلب دين من ', 'Debt request from ') + d.name)}<p class="sumline">${money(d.amount)}</p>${line(L('المهلة', 'Term'), daysWord(d.days))}${d.note ? line(L('السبب', 'Reason'), d.note) : ''}<form data-form="respond" novalidate>${pin()}${err}<button class="btn" value="1">${L('قبول وتسجيل الدين', 'Accept and record')}</button><button class="btn bad" value="0">${L('رفض', 'Reject')}</button></form>`; },
  repay: () => { const d = debt(S.arg), left = rem(d) - waitSum(d); return html`${title(L('سداد إلى ', 'Repay ') + d.name, L('حوّل المبلغ ثم سجّله هنا. يُخصم من دينك بعد أن يؤكد استلامه.', 'Transfer the money, then record it. It is deducted once they confirm.'))}${bankBox(person(d.user))}<form data-form="repay" novalidate>${amountField(left, left)}${pin()}${err}<button class="btn">${L('إرسال طلب السداد', 'Send for confirmation')}</button>${closeBtn()}</form>`; },
  received: () => { const d = debt(S.arg), left = rem(d) - waitSum(d); return html`${title(L('سداد من ', 'Repayment from ') + d.name, L('سجّل ما استلمته. يُخصم من دينه فوراً.', 'Record what you received. It is deducted right away.'))}<form data-form="received" novalidate>${amountField(left, left)}${pin()}${err}<button class="btn">${L('تم السداد', 'Mark as paid')}</button>${closeBtn()}</form>`; },
  confirm: () => { const d = S.st.debts.find((x) => x.payments.some((p) => p.id === S.arg)), p = d.payments.find((x) => x.id === S.arg); return html`${title(L('هل استلمت المبلغ من ', 'Did you receive this from ') + d.name + L('؟', '?'))}<p class="sumline">${money(p.amount)}</p><form data-form="confirm" novalidate>${pin()}${err}<button class="btn" value="1">${L('نعم، استلمته', 'Yes, received')}</button><button class="btn bad" value="0">${L('لم يصلني', 'Not received')}</button></form>`; },
  'confirm-settle': () => { let s = S.q?.settlements.find((x) => x.id === S.arg), name = s?.from_name; for (const q of openQattas()) for (const c of q.to_confirm) if (c.id === S.arg) { s = c; name = c.name; } return html`${title(L('هل استلمت المبلغ من ', 'Did you receive this from ') + name + L('؟', '?'))}<p class="sumline">${money(s.amount)}</p><form data-form="confirm-settle" novalidate>${pin()}${err}<button class="btn" value="1">${L('نعم، استلمته', 'Yes, received')}</button><button class="btn bad" value="0">${L('لم يصلني', 'Not received')}</button></form>`; },
  'push-ask': () => html`<div class="billhead"><span class="av">${icon('bell')}</span>${title(L('فعّل الإشعارات', 'Turn on notifications'))}</div><p class="mut">${L('يصلك إشعار على هذا الجهاز عند كل عملية يسجلها غيرك معك، ولو كان كاتب مغلقاً.', 'Get a notification on this device whenever someone records something with you, even when Katib is closed.')}</p>
    <div class="stack"><button class="btn" data-act="push-yes">${L('تفعيل', 'Turn on')}</button>${closeBtn(L('ليس الآن', 'Not now'))}</div>`,
  'push-help': () => html`${title(L('تفعيل الإشعارات', 'Phone notifications'))}${S.push === 'ios' ? html`<p class="mut">${L('الآيفون يسمح بالإشعارات للمواقع المضافة إلى الشاشة الرئيسية فقط (iOS 16.4 أو أحدث).', 'iPhone allows notifications only for sites on the Home Screen (iOS 16.4 or later).')}</p><ol class="list steps">${step(1, L('افتح كاتب في Safari', 'Open Katib in Safari'))}${step(2, L('اضغط زر المشاركة، ثم "إضافة إلى الشاشة الرئيسية"', 'Tap Share, then "Add to Home Screen"'))}${step(3, L('افتح كاتب من أيقونته الجديدة', 'Open Katib from its new icon'))}${step(4, L('ارجع إلى المزيد وشغّل "تفعيل الإشعارات"', 'Go to More and turn on "Phone notifications"'))}</ol>`
    : html`<p class="mut">${L('حُظرت إشعارات كاتب على هذا الجهاز. افتح إعدادات الموقع في متصفحك (أو إعدادات التطبيق إن أضفته إلى شاشتك)، واسمح بالإشعارات، ثم ارجع وشغّلها.', 'Katib notifications are blocked on this device. Open the site settings in your browser (or the app settings if you installed it), allow notifications, then come back and turn them on.')}</p>`}${closeBtn(L('إغلاق', 'Close'))}`,
  extend: () => { const d = debt(S.arg); return html`${title(L('تمديد المهلة لـ ', 'Extend term for ') + d.name, L('التمديد يزيد الأيام ولا ينقصها.', 'Extending only adds days.'))}<form data-form="extend" novalidate>${terms()}${pin()}${err}<button class="btn">${L('تمديد', 'Extend')}</button>${closeBtn()}</form>`; },
  person: () => { const p = person(S.arg), ds = active().filter((d) => d.user === p.user); return html`${title(p.name)}<p class="mut"><bdi dir="ltr">${p.username}</bdi></p>${bankBox(p)}<ul class="list"><li><button class="row" role="switch" aria-checked="${p.trust ? 'true' : 'false'}" data-act="trust" data-id="${p.user}"><span class="av">${icon('trust')}</span><b class="grow">${L('ثقة', 'Trust')}</b><i class="switch"></i></button></li></ul>${ds.map((d) => html`<div class="line"><span>${d.mine ? L('عليّ', 'I owe') : L('لي', 'Owed to me')} ${money(rem(d))} <small class="mut">${due(d)}</small></span><button class="btn mini ghost" data-act="sheet" data-s="debt" data-id="${d.id}">${L('عرض', 'View')}</button></div>`)}
    <form data-form="alias" novalidate><label for="alias">${L('الاسم الذي يظهر لك', 'Name shown to you')}</label><div class="join"><input id="alias" name="alias" maxlength="30" value="${p.name}"><button class="btn mini">${L('حفظ', 'Save')}</button></div>${err}</form>
    <div class="stack"><button class="btn" data-act="sheet" data-s="add-debt" data-id="${p.user}">${L('تسجيل مبلغ بيننا', 'Record an amount')}</button><button class="btn ghost" data-act="go" data-v="log/${p.user}">${L('السجل بيننا', 'Our history')}</button>${closeBtn(L('إغلاق', 'Close'))}</div>`; },
  trust: () => { const p = person(S.arg); return html`${title(L('منح الثقة لـ ', 'Trust ') + p.name + L('؟', '?'))}<p class="mut">${L('يستطيع هذا الشخص تسجيل ديون بينكما، عليك أو لك، دون أن تُطلب موافقتك. تُحسب الديون فوراً ويصلك تنبيه بكل واحد منها.', 'This person can record debts between you, in either direction, without asking for your approval. They count right away and you are notified of each one.')}</p><p class="mut">${L('إيقاف الثقة لاحقاً لا يلغي ما سُجّل قبله.', 'Turning trust off later does not undo what was already recorded.')}</p>
    <div class="stack"><button class="btn" data-act="trust-on" data-id="${p.user}">${L('موافق', 'OK')}</button><button class="btn ghost" data-act="sheet" data-s="person" data-id="${p.user}">${L('إلغاء', 'Cancel')}</button></div>`; },
  product: () => { const p = product(S.arg); return html`${title(p.name)}<p class="sumline stockline">${stock(p)}</p>${p.box ? [line(L('المجموع', 'Total'), pieces(p.qty)), line(L('الصندوق', 'Box'), pieces(p.box))] : ''}${p.unit ? line(L('الوزن', 'Weight'), weightOf(p)) : ''}
    <form data-form="move" novalidate>${p.box ? seg('by', L('الوحدة', 'Unit'), [['1', L('حبة', 'Piece')], [p.box, L('صندوق', 'Box')]]) : html`<input type="hidden" name="by" value="1">`}<label for="count">${L('العدد', 'Count')}</label><input id="count" name="count" class="big" inputmode="numeric" maxlength="7" autocomplete="off" value="1" required>${err}
    <div class="acts"><button class="btn" value="1">${icon('plus')} ${L('إضافة', 'Add')}</button><button class="btn ghost" value="-1">${icon('minus')} ${L('سحب', 'Remove')}</button></div></form>
    <div class="acts"><button class="btn ghost" data-act="sheet" data-s="product-edit" data-id="${p.id}">${L('تعديل المنتج', 'Edit')}</button><button class="btn bad" data-act="sheet" data-s="product-remove" data-id="${p.id}">${L('حذف المنتج', 'Delete')}</button></div>${closeBtn(L('إغلاق', 'Close'))}`; },
  'product-edit': () => {
    const p = S.arg ? product(S.arg) : null, kind = p?.box ? 'box' : 'one', known = ['g', 'kg', 'ml', 'm'], u = !p?.unit ? '' : known.includes(p.unit) ? p.unit : 'c';
    const radio = (name, v, t, on) => html`<label class="chip"><input type="radio" name="${name}" value="${v}" ${on ? html`checked` : ''}><span>${t}</span></label>`;
    const n = (id, label, v, req) => html`<div><label for="${id}">${label}</label><input id="${id}" name="${id}" inputmode="numeric" maxlength="7" autocomplete="off" value="${v}" ${req ? html`required` : ''}></div>`;
    return html`${title(p ? L('تعديل المنتج', 'Edit product') : L('إضافة منتج', 'Add product'))}<form data-form="product" novalidate>
    <label for="name">${L('اسم المنتج', 'Product name')}</label><input id="name" name="name" maxlength="60" autocomplete="off" value="${p?.name}" required>
    ${!p && knownProducts().length ? html`<div class="known"><p class="mut small">${L('أضفتها من قبل', 'Added before')}</p><div class="chips">${knownProducts().map((k, i) => html`<button type="button" class="chip-btn" data-act="known" data-i="${i}" data-n="${k.name.toLowerCase()}">${k.name}${k.unit ? html` <small>${weightOf(k)}</small>` : ''}${k.box ? html` <small>× ${k.box}</small>` : ''}</button>`)}</div></div>` : ''}
    <fieldset><legend>${L('نوع المنتج', 'Counted by')}</legend><div class="chips">${radio('kind', 'one', L('حبة', 'Piece'), kind === 'one')}${radio('kind', 'box', L('صندوق', 'Box'), kind === 'box')}</div></fieldset>
    <div class="if-one">${n('qty', L('عدد الحبات', 'Pieces'), p ? p.qty : '')}</div>
    <div class="if-box"><div class="two">${n('boxes', L('عدد الصناديق', 'Boxes'), p?.box ? Math.floor(p.qty / p.box) : '')}${n('per', L('كم حبة في الصندوق؟', 'Pieces per box'), p?.box)}</div>${n('loose', L('حبات خارج الصناديق (اختياري)', 'Loose pieces (optional)'), p?.box ? p.qty % p.box || '' : '')}</div>
    <fieldset><legend>${L('نوع الوزن', 'Weight unit')}</legend><div class="chips">${[['', L('بدون', 'None')], ['g', 'g'], ['kg', 'kg'], ['ml', 'ml'], ['m', 'm'], ['c', L('مخصص', 'Custom')]].map(([v, t]) => radio('unit', v, t, v === u))}</div></fieldset>
    <div class="if-custom"><label for="custom">${L('اكتب النوع', 'Unit name')}</label><input id="custom" name="custom" maxlength="12" autocomplete="off" value="${u === 'c' ? p.unit : ''}"></div>
    <div class="if-unit"><label for="weight">${L('وزن الحبة (اختياري)', 'Weight per piece (optional)')}</label><input id="weight" name="weight" inputmode="decimal" maxlength="12" autocomplete="off" value="${p?.weight}"></div>
    ${err}<button class="btn">${p ? L('حفظ', 'Save') : L('إضافة', 'Add')}</button>${closeBtn()}</form>`;
  },
  'product-remove': () => { const p = product(S.arg); return html`${title(L('حذف ', 'Delete ') + p.name + L('؟', '?'), L('يُحذف المنتج وكميته من مخزنك.', 'The product and its quantity are removed from your stock.'))}<div class="stack"><button class="btn bad" data-act="product-gone" data-id="${p.id}">${L('حذف', 'Delete')}</button><button class="btn ghost" data-act="sheet" data-s="product" data-id="${p.id}">${L('إلغاء', 'Cancel')}</button></div>`; },
  bill: () => { const b = billOf(S.arg); return html`<div class="billhead"><span class="av">${icon(b.icon)}</span>${title(b.name)}</div><p class="sumline">${money(b.total)}</p>
    <form data-form="spend" novalidate>${amountField()}${err}<button class="btn">${icon('plus')} ${L('إضافة المبلغ', 'Add amount')}</button></form>
    ${b.spends.length ? html`<h3>${L('المصاريف', 'Spending')}</h3><ul class="list spends">${b.spends.map((s) => html`<li><div class="grow">${money(s.amount)}<small>${dateTime(s.at)}</small></div><button class="round" data-act="sheet" data-s="spend-remove" data-id="${s.id}" aria-label="${L('حذف مبلغ', 'Delete')} ${num(s.amount)}">${icon('trash')}</button></li>`)}</ul>
    <button class="btn ghost" data-act="sheet" data-s="bills-log" data-id="${b.id}">${icon('download')} ${L('تنزيل السجل', 'Download record')}</button>` : ''}
    <div class="acts"><button class="btn ghost" data-act="sheet" data-s="bill-edit" data-id="${b.id}">${L('تعديل', 'Edit')}</button><button class="btn bad" data-act="sheet" data-s="bill-remove" data-id="${b.id}">${L('حذف', 'Delete')}</button></div><div class="stack">${closeBtn(L('إغلاق', 'Close'))}</div>`; },
  date: () => { const d = dateOf(S.arg), old = isPast(d); return html`${title(d.name)}<p class="when">${whenText(d.at)}</p>${old ? '' : html`<p class="mut">${untilText(d.at)}</p>`}${d.note ? html`<p class="note">${d.note}</p>` : ''}
    ${d.hours && !old ? line(L('التذكير', 'Reminder'), d.reminded ? L('أُرسل', 'Sent') : html`${L('قبل الموعد بـ ', '')}${hoursWord(d.hours)}${L('', ' before')}`) : ''}
    <div class="acts"><button class="btn ghost" data-act="sheet" data-s="date-edit" data-id="${d.id}">${L('تعديل', 'Edit')}</button><button class="btn bad" data-act="sheet" data-s="date-remove" data-id="${d.id}">${L('حذف', 'Delete')}</button></div><div class="stack">${closeBtn(L('إغلاق', 'Close'))}</div>`; },
  'date-edit': () => {
    const d = S.arg ? dateOf(S.arg) : null, pad = (n) => String(n).padStart(2, '0'), day = (t) => `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`, at = d && new Date(d.at);
    const h = d?.hours, known = [1, 3, 24], pick = !h ? 1 : known.includes(h) ? h : 'c';
    return html`${title(d ? L('تعديل الموعد', 'Edit appointment') : L('إضافة موعد', 'Add appointment'))}<form data-form="date" novalidate><label for="name">${L('الاسم', 'Name')}</label><input id="name" name="name" maxlength="60" autocomplete="off" placeholder="${L('مثل: موعد الأسنان', 'e.g. Dentist')}" value="${d?.name}" required>
    <div class="two"><div><label for="day">${L('التاريخ', 'Date')}</label><input id="day" name="day" type="date" min="${day(new Date())}" value="${at ? day(at) : ''}" required></div><div><label for="time">${L('الوقت', 'Time')}</label><input id="time" name="time" type="time" value="${at ? `${pad(at.getHours())}:${pad(at.getMinutes())}` : ''}" required></div></div>
    <label for="note">${L('الوصف (اختياري)', 'Description (optional)')}</label><textarea id="note" name="note" rows="2" maxlength="300">${d?.note}</textarea>
    <label class="row remind"><span class="av">${icon('bell')}</span><span class="grow"><b>${L('ذكّرني قبل الموعد', 'Remind me before')}</b><small>${L('يصلك إشعار على جوالك', 'A notification on your phone')}</small></span><input type="checkbox" role="switch" name="remind" value="1" ${h ? html`checked` : ''}><i class="switch"></i></label>
    <fieldset class="if-remind"><legend>${L('قبل الموعد بكم؟', 'How long before?')}</legend><div class="chips">${[...known.map((n) => [n, n === 24 ? L('يوم', '1 day') : hoursWord(n)]), ['c', L('ساعات أخرى', 'Other')]].map(([v, t]) => html`<label class="chip"><input type="radio" name="hours" value="${v}" ${v === pick ? html`checked` : ''}><span>${t}</span></label>`)}</div>
      <div class="if-hours"><label for="chours">${L('عدد الساعات', 'Number of hours')}</label><input id="chours" name="chours" inputmode="numeric" maxlength="3" autocomplete="off" value="${pick === 'c' ? h : ''}"></div></fieldset>
    ${err}<button class="btn">${d ? L('حفظ', 'Save') : L('إضافة', 'Add')}</button>${closeBtn()}</form>`;
  },
  report: () => html`${title(L('الإبلاغ عن مشكلة', 'Report a problem'))}<form data-form="report" novalidate><label for="note">${L('ملاحظاتك', 'Your notes')}</label><textarea id="note" name="note" rows="5" maxlength="1000" placeholder="${L('ماذا حدث؟ وفي أي صفحة؟', 'What happened, and on which page?')}" aria-describedby="rh" required></textarea>
    <p class="mut small" id="rh">${L('يصلنا البلاغ مع اسمك ومعرّفك وبريدك ونوع جهازك لنرد عليك. لا تكتب رقمك السري.', 'We receive it with your name, ID, email and device type so we can reply. Do not include your PIN.')}</p>${err}<button class="btn">${L('إرسال البلاغ', 'Send report')}</button>${closeBtn()}</form>`,
  'date-remove': () => { const d = dateOf(S.arg); return html`${title(L('حذف ', 'Delete ') + d.name + L('؟', '?'), L('يُحذف الموعد ولا يصلك تذكيره.', 'The appointment and its reminder are removed.'))}<div class="stack"><button class="btn bad" data-act="date-gone" data-id="${d.id}">${L('حذف', 'Delete')}</button><button class="btn ghost" data-act="sheet" data-s="date" data-id="${d.id}">${L('إلغاء', 'Cancel')}</button></div>`; },
  'bill-edit': () => { const b = S.arg ? billOf(S.arg) : null; return html`${title(b ? L('تعديل الفاتورة', 'Edit bill') : L('إضافة فاتورة', 'Add bill'))}<form data-form="bill" novalidate><label for="name">${L('الاسم', 'Name')}</label><input id="name" name="name" maxlength="40" autocomplete="off" value="${b?.name}" required>
    <fieldset><legend>${L('الأيقونة', 'Icon')}</legend><div class="reasons icons">${Object.entries(BILL_ICONS).map(([k, t]) => html`<label title="${L(...t)}"><input type="radio" name="icon" value="${k}" aria-label="${L(...t)}" ${b?.icon === k ? html`checked` : ''}>${icon(k)}</label>`)}</div></fieldset>${err}<button class="btn">${b ? L('حفظ', 'Save') : L('إضافة', 'Add')}</button>${closeBtn()}</form>`; },
  'bills-log': () => html`${title(L('تنزيل السجل', 'Download record'), S.arg ? billOf(S.arg).name : L('كل الفواتير', 'All bills'))}<p class="mut">${L('هل تريد مسح المصاريف السابقة بعد التنزيل؟ المسح يصفّر العداد فقط، وتبقى الفاتورة باسمها وأيقونتها.', 'Clear past spending after the download? This only resets the counter; the bill keeps its name and icon.')}</p>
    <div class="stack"><button class="btn" data-act="bills-pdf" data-id="${S.arg}">${L('تنزيل السجل فقط', 'Download only')}</button><button class="btn bad" data-act="bills-pdf" data-id="${S.arg}" data-reset="1">${L('تنزيل السجل وتصفير العداد', 'Download and reset')}</button>${closeBtn()}</div>`,
  'spend-remove': () => { const b = S.bills.find((x) => x.spends.some((s) => s.id === S.arg)), s = b.spends.find((x) => x.id === S.arg); return html`${title(L('حذف هذا المبلغ؟', 'Delete this amount?'), L('يُخصم من مصاريف ', 'It is taken off ') + b.name)}<p class="sumline">${money(s.amount)}</p><div class="stack"><button class="btn bad" data-act="spend-gone" data-id="${s.id}" data-bill="${b.id}">${L('حذف', 'Delete')}</button><button class="btn ghost" data-act="sheet" data-s="bill" data-id="${b.id}">${L('إلغاء', 'Cancel')}</button></div>`; },
  'bill-remove': () => { const b = billOf(S.arg); return html`${title(L('حذف ', 'Delete ') + b.name + L('؟', '?'), L('تُحذف الفاتورة ومصاريفها. نزّل السجل أولاً إن كنت تحتاجه.', 'The bill and its spending are removed. Download the record first if you need it.'))}<div class="stack"><button class="btn bad" data-act="bill-gone" data-id="${b.id}">${L('حذف', 'Delete')}</button><button class="btn ghost" data-act="sheet" data-s="bill" data-id="${b.id}">${L('إلغاء', 'Cancel')}</button></div>`; },
  'new-qatta': () => html`${title(L('قَطة جديدة', 'New qatta'))}<form data-form="new-qatta" novalidate><label for="name">${L('اسم القَطة', 'Qatta name')}</label><input id="name" name="name" maxlength="30" placeholder="${L('مثل: رحلة', 'e.g. Trip')}" required>${invitees()}<p class="mut small">${L('من له حساب لا يُحسب عليه شيء قبل أن يوافق على الدعوة.', 'People with an account are charged nothing before accepting.')}</p>${modes('all')}<p class="mut small">${L('الأشخاص المسموح لهم تحددهم من إعدادات القَطة.', 'You choose the allowed people in the qatta settings.')}</p>${err}<button class="btn">${L('إنشاء القَطة', 'Create qatta')}</button>${closeBtn()}</form>`,
  'qatta-settings': () => { const q = S.q, own = isMe(q.owner), mine = q.members.find((m) => isMe(m.user)); return html`${title(L('إعدادات القَطة', 'Qatta settings'))}${own ? html`<form data-form="qatta-settings" novalidate><label for="name">${L('اسم القَطة', 'Qatta name')}</label><input id="name" name="name" maxlength="30" value="${q.name}" required>${modes(q.mode)}
      <div class="recorders">${q.members.filter((m) => !isMe(m.user) && !m.guest && m.status !== 'left').length ? html`<div class="chips">${q.members.filter((m) => !isMe(m.user) && !m.guest && m.status !== 'left').map((m) => html`<label class="chip"><input type="checkbox" name="rec" value="${m.id}" ${m.can_record ? html`checked` : ''}><span>${m.name || m.username}</span></label>`)}</div>` : html`<p class="mut small">${L('أنت وحدك تسجّل حتى تدعو أشخاصاً.', 'Only you can record until you invite people.')}</p>`}</div>${err}<button class="btn">${L('حفظ', 'Save')}</button></form>
      <div class="stack">${q.closed ? '' : html`<button class="btn ghost" data-act="sheet" data-s="qatta-invite">${icon('userplus')} ${L('إضافة أشخاص', 'Add people')}</button>`}<button class="btn ghost" data-act="toggle-close">${q.closed ? L('إعادة فتح القَطة', 'Reopen qatta') : L('إغلاق القَطة', 'Close qatta')}</button>${closeBtn(L('إلغاء', 'Cancel'))}</div>`
    : html`${line(L('المنشئ', 'Owner'), q.members.find((m) => m.user === q.owner)?.name)}${line(L('التسجيل', 'Recording'), q.can_record ? L('مسموح لك', 'You can record') : L('غير مسموح لك', 'Not allowed for you'))}<p class="err" role="alert"></p><div class="stack"><button class="btn bad" data-act="remove-member" data-id="${mine.id}">${L('الخروج من القَطة', 'Leave qatta')}</button>${closeBtn(L('إغلاق', 'Close'))}</div>`}`; },
  'qatta-invite': () => html`${title(L('إضافة إلى ', 'Add to ') + S.q.name)}<form data-form="qatta-invite" novalidate>${invitees()}${err}<button class="btn">${L('إضافة', 'Add')}</button>${closeBtn()}</form>`,
  'guest-pay': () => { const [from, to] = S.arg.split(':'), t = transfers(S.q.members).find((x) => x.from.user === from && x.to.user === to); return html`${title(isMe(to) ? L('استلمت من ', 'Received from ') + t.from.name : isMe(from) ? L('دفعت إلى ', 'Paid to ') + t.to.name : L(`تحويل من ${t.from.name} إلى ${t.to.name}`, `Transfer from ${t.from.name} to ${t.to.name}`), L('يُحسب التحويل فور تسجيله لأن أحد الطرفين بلا حساب.', 'It counts right away, because one side has no account.'))}
    <form data-form="guest-pay" novalidate>${amountField(t.amount, t.amount)}${pin()}${err}<button class="btn">${L('تسجيل التحويل', 'Record transfer')}</button>${closeBtn()}</form>`; },
  'guest-void': () => { const s = S.q.settlements.find((x) => x.id === S.arg); return html`${title(L('إلغاء هذا التحويل؟', 'Void this transfer?'), html`${L('من', 'From')} ${who(s.from, s.from_name)} ${L('إلى', 'to')} ${who(s.to, s.to_name)}`)}<p class="sumline">${money(s.amount)}</p><form data-form="guest-void" novalidate>${pin()}${err}<button class="btn bad">${L('إلغاء التحويل', 'Void transfer')}</button>${closeBtn(L('رجوع', 'Back'))}</form>`; },
  member: () => { const q = S.q, m = q.members.find((x) => x.id === S.arg), mine = isMe(m.user); if (m.guest) return guest(q, m); return html`${title(m.user || m.name ? who(m.user, m.name) : m.username)}${m.status === 'invited' ? html`<p class="gold">${L('لم يقبل الدعوة بعد', 'Has not accepted yet')}</p>` : html`${line(L('القَطة', 'Share'), money(m.share))}${line(L('المدفوع', 'Paid'), money(m.paid))}${line(L('الرصيد', 'Balance'), signed(m.net))}${mine ? '' : bankBox(m)}`}
    <p class="err" role="alert"></p><div class="stack">${m.status === 'invited' && isMe(q.owner) ? html`<button class="btn ghost" data-act="send-link">${L('أرسل له الرابط', 'Send link')}</button><button class="btn bad" data-act="remove-member" data-id="${m.id}">${L('سحب الدعوة', 'Withdraw invite')}</button>` : ''}${m.status === 'active' && isMe(q.owner) && !mine ? html`<button class="btn bad" data-act="remove-member" data-id="${m.id}">${L('إخراج من القَطة', 'Remove from qatta')}</button>` : ''}${closeBtn(L('إغلاق', 'Close'))}</div>`; },
  entry: () => { const ms = S.q.members.filter((m) => m.status === 'active'); return html`${title(L('تسجيلة في ', 'Entry in ') + S.q.name)}<form data-form="entry" novalidate>${amountField()}
    <fieldset><legend>${L('السبب', 'Reason')}</legend><div class="reasons">${Object.entries(REASONS).map(([k, t]) => html`<label><input type="radio" name="icon" value="${k}">${icon(k)}<span>${L(...t)}</span></label>`)}</div></fieldset>
    <label for="reason">${L('أو اكتب السبب', 'Or write the reason')}</label><input id="reason" name="reason" maxlength="60">
    <fieldset><legend>${L('من دفعها في البداية؟', 'Who paid first?')}</legend><div class="chips">${ms.map((m) => memberChip('radio', 'payer', m, isMe(m.user)))}</div></fieldset>
    <fieldset><legend>${L('على من تُحسب؟', 'Who is it for?')}</legend><div class="chips">${ms.map((m) => memberChip('checkbox', 'split', m, true))}</div><button type="button" class="btn text" data-act="split-all">${L('تحديد الكل أو إلغاؤه', 'Select or clear all')}</button>
      ${seg('how', L('طريقة القسمة', 'How to split'), [['even', L('بالتساوي', 'Evenly')], ['pct', L('بالنسبة %', 'By percent')]])}
      <div class="pcts">${ms.map((m) => html`<label class="pct" data-u="${m.user}"><span class="grow">${who(m.user, m.name)}<small></small></span><input name="pct" inputmode="decimal" maxlength="6" autocomplete="off"><b>%</b></label>`)}</div>
      <p class="note" id="per" aria-live="polite"></p></fieldset>
    ${err}<button class="btn">${L('تسجيل', 'Record')}</button>${closeBtn()}</form>`; },
  'entry-info': () => { const e = S.q.entries.find((x) => x.id === S.arg); return html`${title(reasonText(e))}<p class="sumline ${e.voided ? 'struck' : ''}">${money(e.amount)}</p>${line(L('دفعها', 'Paid by'), who(e.payer, e.payer_name))}${line(L('سجّلها', 'Recorded by'), who(e.recorder, e.recorder_name))}${line(L('الوقت', 'Time'), dateTime(e.at))}
    <h3>${L('محسوبة على', 'Split between')}</h3>${e.shares.map((s) => line(who(s.user, s.name), html`${e.shares.length > 1 ? html`<small class="mut">${Math.round(s.amount / e.amount * 1000) / 10}%</small> ` : ''}${money(s.amount)}`))}${e.voided ? html`<p class="note">${L('ألغاها', 'Voided by')} ${who(e.voided_by, e.voided_name)}</p>` : ''}
    <div class="stack">${!e.voided && (isMe(e.recorder) || isMe(S.q.owner)) ? html`<button class="btn bad" data-act="sheet" data-s="void" data-id="${e.id}">${L('إلغاء التسجيلة', 'Void entry')}</button>` : ''}${closeBtn(L('إغلاق', 'Close'))}</div>`; },
  void: () => html`${title(L('إلغاء التسجيلة؟', 'Void this entry?'), L('تخرج من الحساب وتبقى ظاهرة كملغاة، ولا يمكن إرجاعها.', 'It stops counting but stays visible as voided. This cannot be undone.'))}<form data-form="void" novalidate>${pin()}${err}<button class="btn bad">${L('إلغاء التسجيلة', 'Void entry')}</button>${closeBtn(L('رجوع', 'Back'))}</form>`,
  settle: () => { const mine = transfers(S.q.members).filter((t) => isMe(t.from.user)); return html`${title(L('تسديد قَطّتي', 'Settle my share'), L('حوّل المبلغ ثم سجّله هنا. يُحسب بعد أن يؤكد المستلم، ومن لا حساب له يُحسب تحويله فوراً.', 'Transfer the money, then record it. It counts once the receiver confirms, or right away if they have no account.'))}<form data-form="settle" novalidate>
    <fieldset><legend>${L('إلى من؟', 'To whom?')}</legend><div class="chips">${mine.map((t, i) => html`<label class="chip"><input type="radio" name="to" value="${t.to.user}" data-amount="${t.amount}" ${i === 0 ? html`checked` : ''}><span>${t.to.name} · ${num(t.amount)}</span></label>`)}</div></fieldset><div id="settle-bank">${bankBox(mine[0]?.to)}</div>
    ${amountField(mine[0]?.amount)}${pin()}${err}<button class="btn">${L('تسجيل التحويل', 'Record transfer')}</button>${closeBtn()}</form>`; },
};
