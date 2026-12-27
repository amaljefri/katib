import { L, html } from './util.js';

// جولة أول دخول: إطار مضيء ينتقل بين الأزرار ونافذة صغيرة تشرح كل زر.
const STEPS = () => [
  ['.top [data-s=add-person]', L('إضافة الأشخاص', 'Add people'), L('ابدأ من هنا: أضف أصحابك بمعرّفهم لتسجّل معهم.', 'Start here: add friends by their ID.')],
  ['.top .bell', L('التنبيهات', 'Alerts'), L('كل عملية بينك وبين غيرك تجدها هنا، وتصلك على الإيميل.', 'Every operation appears here and is emailed to you.')],
  ['.sums', L('عليّ ولي', 'I owe, owed to me'), L('مجموع ما عليك للناس، ومجموع ما لك عندهم.', 'What you owe people and what they owe you.')],
  ['.qcard', L('القَطة', 'Qatta'), L('اجمع أصحابك، وكاتب يحسب نصيب كل واحد ومن يحوّل لمن.', 'Group your friends; Katib works out who pays whom.')],
  ['.nav [href="#/bills"]', L('فواتير', 'Bills'), L('أضف فاتورة بأيقونة، وسجّل كل مبلغ تصرفه فيها.', 'Add a bill with an icon and record each amount you spend.')],
  ['.nav .mid i', L('تسجيل', 'Record'), L('سجّل ديناً لك أو عليك، أو مصروفاً على القَطة، أو سداداً.', 'Record a debt, a shared cost, or a repayment.')],
  ['.nav [href="#/store"]', L('المخزن', 'Stock'), L('أضف منتجاتك بالحبة أو الصندوق، وتابع كم بقي منها.', 'Add products by piece or box and track what is left.')],
  ['.nav [href="#/more"]', L('المزيد', 'More'), L('معرّفك، وحسابك البنكي، وكشف الحساب، والإعدادات.', 'Your ID, bank account, statement and settings.')],
];
let el = null, app, i = 0, steps, done;
export const tourOn = () => !!el;
export function endTour() {
  if (!el) return;
  el.remove(); el = null; app.inert = false;
  document.body.classList.remove('touring');
  removeEventListener('resize', place); removeEventListener('keydown', key);
}
function finish() { endTour(); done(); }
const key = (e) => { if (e.key === 'Escape') finish(); };
function place() {
  const r = app.querySelector(steps[i][0]).getBoundingClientRect(), [spot, tip] = el.children, pad = 6, w = innerWidth;
  Object.assign(spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
  const up = r.top > innerHeight / 2, mid = r.left + r.width / 2, tw = tip.offsetWidth, left = Math.min(Math.max(mid - tw / 2, 12), w - tw - 12);
  tip.classList.toggle('up', up);
  tip.style.left = left + 'px';
  tip.style.top = (up ? r.top - tip.offsetHeight - 26 : r.bottom + 26) + 'px';
  tip.style.setProperty('--at', mid - left + 'px');
}
function step() {
  const [, t, text] = steps[i], tip = el.children[1];
  tip.innerHTML = String(html`<i class="arrow"></i><h2 id="tour-t">${t}</h2><p id="tour-d">${text}</p><div class="head"><small class="mut">${i + 1} ${L('من', 'of')} ${steps.length}</small><span>${i < steps.length - 1 ? html`<button class="btn text mini" data-tour="skip">${L('تخطي', 'Skip')}</button>` : ''}<button class="btn mini" data-tour="ok">${L('حسناً', 'OK')}</button></span></div>`);
  const target = app.querySelector(steps[i][0]); if (target.closest('main')) target.scrollIntoView({ block: 'center' }); else scrollTo(0, 0);
  place();
  tip.querySelector('[data-tour=ok]').focus({ preventScroll: true });
}
export function startTour(root, onDone) {
  endTour();
  app = root; done = onDone; i = 0; steps = STEPS().filter(([q]) => root.querySelector(q));
  scrollTo(0, 0);
  el = document.createElement('div');
  el.id = 'tour';
  el.innerHTML = '<div class="spot"></div><section class="tip" role="dialog" aria-modal="true" aria-labelledby="tour-t" aria-describedby="tour-d"></section>';
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tour]')?.dataset.tour;
    if (b === 'skip' || (b === 'ok' && i === steps.length - 1)) finish();
    else if (b === 'ok') { i += 1; step(); }
  });
  document.body.append(el);
  document.body.classList.add('touring');
  app.inert = true;
  addEventListener('resize', place); addEventListener('keydown', key);
  step();
}
