import { ICONS } from './icons.js';

// ── اللغة ──
let lang = 'ar';
try { lang = localStorage.getItem('katib-lang') === 'en' ? 'en' : 'ar'; } catch { /* التخزين محجوب */ }
export const getLang = () => lang;
export function setLang(l) {
  lang = l;
  try { localStorage.setItem('katib-lang', l); } catch { /* التخزين محجوب */ }
  document.documentElement.lang = l;
  document.documentElement.dir = l === 'en' ? 'ltr' : 'rtl';
}
export const L = (ar, en) => (lang === 'en' ? en : ar);

// ── قوالب HTML تهرّب كل قيمة تلقائياً (حماية من حقن الشيفرة) ──
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const put = (v) => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(put).join('') : v == null || v === false || v === true ? '' : String(v).replace(/[&<>"']/g, (c) => escMap[c]);
export const html = (s, ...v) => new Raw(s.reduce((out, part, i) => out + put(v[i - 1]) + part));
export const icon = (n, cls = '') => new Raw(`<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ICONS.receipt}</svg>`);

// ── الأرقام والمبالغ (بالهللات) ──
export const digits = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0);
export function parseAmount(s) {
  const v = digits(s).replace(/٫/g, '.').replace(/[,٬\s]/g, '');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(v)) return null;
  const n = Math.round(parseFloat(v) * 100);
  return n > 0 && n <= 1e8 ? n : null;
}
export const num = (h, sign) => {
  const a = Math.abs(h) / 100;
  const s = a.toLocaleString('en-US', { minimumFractionDigits: h % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return (h < 0 ? '-' : sign && h > 0 ? '+' : '') + s;
};
export const cur = () => L('ر.س', 'SAR');
export const money = (h, sign) => html`<span class="amt"><bdi dir="ltr">${num(h, sign)}</bdi> <small>${cur()}</small></span>`;
export const signed = (h) => html`<span class="${h > 0 ? 'pos' : h < 0 ? 'neg' : 'zero'}">${money(h, true)}</span>`;

const fmt = (o) => (ts) => new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ar-SA-u-nu-latn-ca-gregory', o).format(new Date(ts));
export const dateTime = fmt({ dateStyle: 'medium', timeStyle: 'short' });
export const dateOnly = fmt({ dateStyle: 'medium' });
const timeOnly = fmt({ timeStyle: 'short' }), dayFull = fmt({ weekday: 'long', day: 'numeric', month: 'long' }), dayYear = fmt({ dateStyle: 'full' });
export const dayNum = fmt({ day: 'numeric' }), monthShort = fmt({ month: 'short' });
const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);
// «اليوم 5:00 م»، «غداً 9:00 ص»، «الخميس، 31 ديسمبر، 5:00 م»
export function whenText(at) {
  const n = Math.round((midnight(at) - midnight(Date.now())) / 864e5), far = new Date(at).getFullYear() !== new Date().getFullYear();
  return `${n === 0 ? L('اليوم', 'Today') : n === 1 ? L('غداً', 'Tomorrow') : (far ? dayYear : dayFull)(at)}${L('، ', ', ')}${timeOnly(at)}`;
}
export function untilText(at) {
  const m = Math.max(1, Math.round((new Date(at) - Date.now()) / 6e4)), days = Math.round((midnight(at) - midnight(Date.now())) / 864e5);
  const [n, u] = m < 60 ? [m, 'minute'] : days < 1 || m < 720 ? [Math.round(m / 60), 'hour'] : [days, 'day'];
  return new Intl.RelativeTimeFormat(lang === 'en' ? 'en' : 'ar-u-nu-latn').format(n, u).replace('خلال', 'بعد');
}
export function hoursWord(n) {
  if (n % 24 === 0 && n > 24) return daysWord(n / 24).replace('يومان', 'يومين');
  if (lang === 'en') return n === 1 ? '1 hour' : `${n} hours`;
  return n === 1 ? 'ساعة' : n === 2 ? 'ساعتين' : n % 100 >= 3 && n % 100 <= 10 ? `${n} ساعات` : `${n} ساعة`;
}

export function daysWord(n) {
  if (n == null) return L('بدون مهلة', 'No due date');
  if (lang === 'en') return n === 1 ? '1 day' : `${n} days`;
  return n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : n % 100 >= 3 && n % 100 <= 10 ? `${n} أيام` : `${n} يوماً`;
}
export const uid = () => crypto.randomUUID();

export const REASONS = {
  food: ['مطعم', 'Food'], coffee: ['قهوة', 'Coffee'], grocery: ['مقاضي', 'Groceries'], fuel: ['بنزين', 'Fuel'],
  car: ['مواصلات', 'Transport'], plane: ['سفر', 'Travel'], bed: ['سكن', 'Stay'], camp: ['كشتة', 'Camping'],
  ticket: ['تذاكر', 'Tickets'], gift: ['هدية', 'Gift'], home: ['إيجار', 'Rent'], bill: ['فواتير', 'Bills'],
};
// أيقونات الفواتير
export const BILL_ICONS = {
  bill: ['كهرباء', 'Electricity'], water: ['ماء', 'Water'], gas: ['غاز', 'Gas'], wifi: ['إنترنت', 'Internet'], mobile: ['جوال', 'Phone'], tv: ['اشتراكات', 'Subscriptions'],
  home: ['إيجار', 'Rent'], grocery: ['مقاضي', 'Groceries'], food: ['مطعم', 'Food'], coffee: ['قهوة', 'Coffee'], fuel: ['بنزين', 'Fuel'], car: ['سيارة', 'Car'],
  fix: ['صيانة', 'Repairs'], health: ['صحة', 'Health'], school: ['تعليم', 'Education'], bag: ['تسوق', 'Shopping'], shirt: ['ملابس', 'Clothes'], game: ['ترفيه', 'Fun'],
  baby: ['أطفال', 'Children'], paw: ['حيوانات', 'Pets'], gym: ['رياضة', 'Sport'], card: ['أقساط', 'Installments'], gift: ['هدية', 'Gift'], plane: ['سفر', 'Travel'],
};
export const reasonText = (e) => e.reason || (REASONS[e.icon] ? L(...REASONS[e.icon]) : L('تسجيلة', 'Entry'));

export const BANKS = ['مصرف الراجحي', 'البنك الأهلي السعودي', 'بنك الرياض', 'مصرف الإنماء', 'البنك السعودي الأول', 'البنك السعودي الفرنسي', 'البنك العربي الوطني',
  'بنك البلاد', 'بنك الجزيرة', 'البنك السعودي للاستثمار', 'بنك الخليج الدولي', 'STC Bank', 'D360 Bank', 'بنك آخر'];

// أقل عدد من التحويلات لتصفير الأرصدة.
export function transfers(members) {
  const give = [], take = [];
  for (const m of members) if (m.user && m.net) (m.net < 0 ? give : take).push({ m, left: Math.abs(m.net) });
  give.sort((a, b) => b.left - a.left); take.sort((a, b) => b.left - a.left);
  const out = [];
  for (let i = 0, j = 0; i < give.length && j < take.length;) {
    const amount = Math.min(give[i].left, take[j].left);
    out.push({ from: give[i].m, to: take[j].m, amount });
    if (!(give[i].left -= amount)) i++;
    if (!(take[j].left -= amount)) j++;
  }
  return out;
}
