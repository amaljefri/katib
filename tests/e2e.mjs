// رحلة كاملة في متصفح حقيقي بمقاس جوال: npm run e2e (يحتاج Playwright)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { serve } from './dev-server.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const OUT = process.env.SHOTS, URL_ = 'http://localhost:5199/';
const { server, db } = await serve(5199);
const browser = await chromium.launch({ channel: 'chromium', env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
const errors = [];
async function user(username, first, last, bank) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar-SA', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addCookies([{ name: 'dev_email', value: username + '@example.com', url: URL_ }]);
  const p = await ctx.newPage(); p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => errors.push(first + ': ' + e.message));
  p.on('console', (m) => m.type() === 'error' && !/40[03]/.test(m.text()) && errors.push(first + ': ' + m.text()));
  await p.goto(URL_);
  await p.click('.land'); if (first === 'أحمد') { await p.waitForTimeout(700); await shot(p, '01-verse'); assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.w')).opacity), '1'); }
  await p.click('text=ابدأ'); await p.waitForSelector('text=الدخول بحساب Google'); if (first === 'أحمد') await shot(p, '02-login');
  await p.click('text=الدخول بحساب Google');
  await p.fill('#username', username); await p.fill('#first', first); await p.fill('#last', last);
  if (bank) { await p.fill('#bank_account', bank); await p.selectOption('#bank_name', 'مصرف الراجحي'); }
  if (first === 'أحمد') await shot(p, '03-register');
  if (first !== 'خالد') { await p.fill('#password', 'Secret-' + username); await p.fill('#password2', 'Secret-' + username); }
  await p.click('.btn:text-is("متابعة")'); await p.fill('#pin', '2580'); await p.fill('#pin2', '2580'); await p.click('.btn:text-is("متابعة")');
  await p.waitForSelector('.nav');
  // جولة أول دخول: ثماني خطوات، ثم لا تعود
  await p.waitForSelector('#tour .tip');
  if (first === 'خالد') await p.click('#tour >> text=تخطي');
  else for (let n = 1; n <= 8; n++) { await p.waitForSelector(`#tour >> text="${n} من 8"`); if (first === 'أحمد' && [1, 4, 6, 8].includes(n)) await shot(p, '03-tour-' + n);
    const box = await p.locator('.tip').boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844); await p.click('#tour >> text="حسناً"'); }
  await p.waitForSelector('#tour', { state: 'detached' });
  assert.ok(!p.url().includes('code='), p.url());
  return p;
}
const shot = async (p, n) => { if (OUT) { await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${n}.png` }); } };
const reload = async (p) => { await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(400); };
const pinOk = async (p, btn) => { await p.fill('dialog #pin', '2580'); await p.click(`dialog button:text-is("${btn}")`); await p.waitForSelector('dialog', { state: 'hidden' }); };

const a = await user('ahmed', 'أحمد', 'العتيبي', 'SA0380000000608010167519');
assert.match(await a.textContent('.hi'), /أهلاً أحمد/); await shot(a, '04-home-empty');
const s = await user('sara', 'سارة', 'الحربي', 'SA4420000001234567891234');
const k = await user('khalid', 'خالد', 'القحطاني');

// إضافة شخص وموافقته
await a.click('.top [aria-label="إضافة شخص"]'); await a.fill('dialog #find', 'Sara'); await a.click('dialog button:text-is("بحث")'); await a.waitForSelector('dialog >> text=سارة الحربي'); await shot(a, '05b-found'); await a.click('text=إرسال الدعوة'); await a.click('text=أرسل له الرابط'); const shared = await a.evaluate(() => navigator.clipboard.readText()); assert.match(shared, /موقع لتسجيل الديون/); assert.ok(!shared.includes('ahmed')); await a.click('dialog >> text=تم'); await a.goto(URL_ + '#/people'); await shot(a, '05-people');
await reload(s); await shot(s, '06-inbox'); await s.click('.wait .btn:text-is("قبول")'); await s.waitForSelector('.wait', { state: 'detached' });
await reload(a);
// طلب دين وقبوله وسداده
await a.click('.nav .mid'); assert.equal(await a.locator('dialog .row').count(), 2); await shot(a, '07-add'); await a.click('dialog >> text=تسجيل دين'); assert.ok(await a.isChecked('dialog [value=claim]')); await a.click('dialog .seg label:has-text("تسجيل دين")'); await a.click('dialog .chip:has-text("سارة")'); await a.fill('#amount', '٣٠٠٫٥'); await a.fill('#note', 'غداء'); await shot(a, '08-debt');
await a.click('text=إرسال الطلب'); await a.waitForSelector('dialog', { state: 'hidden' });
await reload(s); await s.click('.wait >> text=الرد'); await s.fill('dialog #pin', '1111'); await s.click('text=قبول وتسجيل الدين'); await s.waitForSelector('dialog .err:has-text("غير صحيح")'); await shot(s, '09-wrong-pin'); await pinOk(s, 'قبول وتسجيل الدين');
assert.match(await s.textContent('.sums'), /300\.50/);
await reload(a); await a.click('.nav .mid'); await a.click('dialog >> text=تسجيل سداد'); await shot(a, '10-pick'); await a.click('dialog .row:has-text("سارة")'); await a.fill('#amount', '100'); await shot(a, '10-repay'); await a.click('dialog .bank'); await pinOk(a, 'إرسال طلب السداد');
assert.equal(await a.evaluate(() => navigator.clipboard.readText()), 'SA4420000001234567891234');
await reload(s); await s.click('.wait >> text=تأكيد'); await pinOk(s, 'نعم، استلمته'); assert.match(await s.textContent('.sums'), /200\.50/);
// مطالبة مبلغ: تُسجَّل على سارة بعد موافقتها
await a.click('.nav .mid'); await a.click('dialog >> text=تسجيل دين'); await a.click('dialog .chip:has-text("سارة")'); await a.fill('#amount', '80'); await shot(a, '08-claim'); await a.click('text=إرسال المطالبة'); await a.waitForSelector('dialog', { state: 'hidden' });
await reload(s); await s.waitForSelector('.wait >> text=يطالبك بمبلغ'); await s.click('.wait >> text=الرد'); await shot(s, '09-claim-reply'); await pinOk(s, 'قبول وتسجيل الدين'); assert.equal(await s.textContent('.sums .neg'), '80');
await a.click('.nav >> text=حسابي'); await reload(a); assert.equal(await a.textContent('.sums .pos'), '80');
// قطة
await a.goto(URL_ + '#/home'); await a.waitForSelector('.sums'); await a.waitForTimeout(400); const lastPanel = () => a.locator('main > section').last().getAttribute('class'); assert.match(await lastPanel(), /qcard/); if (OUT) await a.screenshot({ path: `${OUT}/34-noqatta.png` }); await a.goto(URL_ + '#/qattas'); await a.click('text=قَطة جديدة'); await a.fill('#name', 'رحلة'); await a.click('dialog .chip:has-text("سارة")'); await a.fill('#others', 'khalid'); await a.click('dialog .chip:has-text("أشخاص أحددهم")'); await shot(a, '11-new-qatta'); await a.click('text=إنشاء القَطة');
await a.waitForSelector('.hero'); assert.match(a.url(), /#\/qatta\//);
for (const p of [s, k]) { await reload(p); await p.click('.wait .btn:text-is("قبول")'); await p.waitForSelector('.hero'); assert.equal(await p.locator('.btn:has-text("تسجيلة")').count(), 0); }
await reload(a);
const entry = async (p, amt, pick, payer, only) => { await p.click('.acts .btn:has-text("تسجيلة")'); await p.fill('#amount', amt); if (pick[0] === '#') await p.fill('#reason', pick.slice(1)); else await p.click(`.reasons label:has-text("${pick}")`); if (payer) await p.click(`fieldset:has-text("من دفعها") .chip:has-text("${payer}")`); if (only) { await p.click('text=تحديد الكل أو إلغاؤه'); await p.click(`fieldset:has-text("على من") .chip:has-text("${only}")`); } if (amt === '450') await shot(p, '12-entry'); await p.click('dialog .btn:text-is("تسجيل")'); await p.waitForSelector('dialog', { state: 'hidden' }); };
await entry(a, '450', 'سكن'); await entry(a, '100', 'بنزين', 'سارة'); await entry(a, '75.25', '#تذكرة التلفريك', null, 'خالد');
// تقسيم بالنسبة: تحديد شخص يقسم الباقي، وتحديد الجميع يعيد الأقدم إلى الحساب التلقائي
await a.click('.acts .btn:has-text("تسجيلة")'); await a.fill('#amount', '200'); await a.click('.reasons label:has-text("مطعم")'); await a.click('.seg label:has-text("بالنسبة")');
const pct = (n) => a.locator(`.pct:has-text("${n}") input`), vals = async () => [await pct('أنا').inputValue(), await pct('سارة').inputValue(), await pct('خالد').inputValue()];
await pct('أنا').fill('٥٠'); assert.deepEqual(await vals(), ['٥٠', '25', '25']); await shot(a, '12-percent');
await pct('سارة').fill('30'); assert.deepEqual(await vals(), ['٥٠', '30', '20']); await pct('خالد').fill('40'); assert.deepEqual(await vals(), ['30', '30', '40']);
await pct('خالد').fill('90'); await a.click('dialog .btn:text-is("تسجيل")'); await a.waitForSelector('dialog .err:has-text("100%")'); await pct('خالد').fill('40');
await a.click('dialog .btn:text-is("تسجيل")'); await a.waitForSelector('dialog', { state: 'hidden' });
await a.click('.list .row:has-text("مطعم")'); await a.waitForSelector('dialog >> text=40%'); assert.match(await a.textContent('dialog'), /80/); await shot(a, '12-percent-info'); await a.click('dialog >> text=إلغاء التسجيلة'); await pinOk(a, 'إلغاء التسجيلة');
await a.click('[aria-label="إعدادات القَطة"]'); await a.click('dialog .chip:has-text("سارة")'); await shot(a, '13-settings'); await a.click('dialog .btn:text-is("حفظ")'); await a.waitForSelector('dialog', { state: 'hidden' });
await reload(s); await entry(s, '60', 'قهوة');
await reload(a); await shot(a, '14-qatta'); if (OUT) await a.screenshot({ path: `${OUT}/14-qatta-full.png`, fullPage: true });
// تسوية
await reload(k); await shot(k, '15-qatta-owe'); await k.click('.btn:has-text("تسديد")'); await shot(k, '16-settle'); await pinOk(k, 'تسجيل التحويل');
await reload(a); await a.click('.wait .btn'); await pinOk(a, 'نعم، استلمته');
// التنزيل
const [dl] = await Promise.all([a.waitForEvent('download'), a.click('text=تنزيل السجل')]); assert.match(dl.suggestedFilename(), /رحلة\.pdf$/); if (OUT) await dl.saveAs(`${OUT}/receipt.pdf`);
// الرئيسية والسجل والرجوع
await a.click('.nav >> text=حسابي'); await a.waitForTimeout(400); await shot(a, '17-home'); if (OUT) await a.screenshot({ path: `${OUT}/17-home-full.png`, fullPage: true });
await a.click('.top .bell'); await a.waitForTimeout(400); await shot(a, '18-log'); await a.goBack(); await a.waitForSelector('.sums');
await a.click('.nav .mid'); await a.waitForSelector('dialog .row:has-text("رحلة")'); await shot(a, '32-menu'); await a.click('dialog .row:has-text("رحلة")'); await a.waitForSelector('dialog .reasons'); await a.goBack(); await a.waitForSelector('dialog', { state: 'hidden' }); await a.waitForSelector('.sums');
// إعادة فتح الموقع: الآية ثم الرقم السري
await a.reload(); await a.click('.land'); await a.click('text=ابدأ'); await a.fill('#pin', '2580'); await a.waitForSelector('.nav');
// إيقاف طلبات الإضافة ثم تشغيلها
await k.click('.nav >> text=المزيد'); assert.equal(await k.getAttribute('[role=switch]', 'aria-checked'), 'true'); await k.click('[role=switch]'); await k.waitForSelector('[role=switch][aria-checked=false]'); await shot(k, '23-more');
await a.click('.top [aria-label="إضافة شخص"]'); await a.fill('dialog #find', 'khalid'); await a.click('dialog button:text-is("بحث")'); await a.waitForSelector('dialog .err:has-text("أوقف")'); await a.click('dialog >> text=إلغاء'); await a.waitForSelector('dialog', { state: 'hidden' });
await k.click('[role=switch]'); await k.waitForSelector('[role=switch][aria-checked=true]');
// اختصار الهاتف يفتح التسجيل بعد الرقم السري، والرجوع يعيد إلى الرئيسية
await a.goto('about:blank'); await a.goto(URL_ + '#/new'); await a.click('.land'); await a.click('text=ابدأ'); await a.fill('#pin', '2580'); await a.waitForSelector('dialog >> text=تسجيل سداد', { state: 'attached' }); await a.goBack(); await a.waitForSelector('dialog', { state: 'hidden' }); await a.waitForSelector('.sums');
// نافذة الهاتف: اختيار المحتوى والربط، ثم تشغيل نص الآيفون نفسه على خادم التجربة
await a.click('.nav >> text=المزيد'); await a.click('text=Widgets'); await a.waitForSelector('.wdg'); await shot(a, '24-widgets'); if (OUT) await a.screenshot({ path: `${OUT}/24-widgets-full.png`, fullPage: true });
await a.click('text=تجهيز الربط'); const href = await a.getAttribute('a[href^=intent]', 'href'); assert.match(href, /^intent:\/\/link\?t=[0-9a-f]{64}#Intent;scheme=katib;package=io\.github\.amaljefri\.katib;end$/);
await a.click('[data-act=phone][data-v=ios]'); if (OUT) await a.screenshot({ path: `${OUT}/24-widgets-ios.png`, fullPage: true }); await a.click('text=نسخ النص');
const script = await a.evaluate(() => navigator.clipboard.readText());
async function runIos(size) {
  const out = [], urls = [], node = () => ({ addText: (t) => (out.push(t), { rightAlignText() {} }), addSpacer() {}, addStack: () => Object.defineProperty(node(), 'url', { set: (u) => urls.push(u) }), centerAlignContent() {}, setPadding() {} });
  const w = Object.defineProperty(node(), 'url', { set: (u) => urls.push(u) });
  const env = { config: { widgetFamily: size, runsInWidget: true }, FileManager: { local: () => ({ joinPath: (x, y) => x + y, documentsDirectory: () => '', writeString() {}, fileExists: () => false }) }, Color: class {}, Font: { boldSystemFont() {}, semiboldSystemFont() {}, systemFont() {} },
    Request: class { constructor(u) { this.u = u; } async loadJSON() { return (await fetch(this.u, { method: this.method, headers: this.headers, body: this.body })).json(); } }, ListWidget: class { constructor() { return w; } }, Script: { setWidget() {}, complete() {} } };
  await new (Object.getPrototypeOf(async () => {}).constructor)(...Object.keys(env), script)(...Object.values(env));
  return { out, urls };
}
const owed = (await a.textContent('.wt strong.pos')).trim();
let ios = await runIos('large'); assert.ok(ios.out.includes('تسجيل') && ios.out.includes(owed) && ios.out.some((t) => t.includes('سارة الحربي')), JSON.stringify(ios.out)); assert.deepEqual(ios.urls, [URL_ + '#/home', URL_ + '#/new']);
await a.click('[data-act=widget-show][data-v=debts]'); await a.waitForSelector('[data-v=debts][aria-checked=false]'); ios = await runIos('small'); assert.ok(!ios.out.includes('عليّ') && ios.out.includes('القَطة')); assert.deepEqual(ios.urls, [URL_ + '#/new']);
await a.click('text=إيقاف كل النوافذ'); await a.waitForSelector('text=إيقاف كل النوافذ', { state: 'detached' }); ios = await runIos('medium'); assert.ok(ios.out.some((t) => t.includes('لربط النافذة')));
// دين بلا مهلة: يظهر كذلك للطرفين، ولا زر تمديد عند الدائن
await a.click('.nav .mid'); await a.click('dialog >> text=تسجيل دين'); await a.click('dialog .chip:has-text("سارة")'); await a.fill('#amount', '12'); await a.click('dialog .chip:has-text("بدون مهلة")'); await shot(a, '25-noterm'); await a.click('text=إرسال المطالبة'); await a.waitForSelector('dialog', { state: 'hidden' });
await reload(s); await s.click('.nav >> text=حسابي'); await s.waitForSelector('.wait >> text=بدون مهلة'); await s.click('.wait >> text=الرد'); assert.match(await s.textContent('dialog'), /بدون مهلة/); await pinOk(s, 'قبول وتسجيل الدين');
await a.click('.nav >> text=حسابي'); await reload(a); await a.click('.tabs >> text=لي'); await a.click('.list .row:has-text("بدون مهلة")'); await a.waitForSelector('dialog >> text=المهلة'); await shot(a, '25-noterm-record'); assert.equal(await a.locator('dialog >> text=تمديد').count(), 0); await a.goBack(); await a.waitForSelector('dialog', { state: 'hidden' });
// الثقة: رسالة قبل التشغيل، ثم يُسجَّل الدين دون موافقة سارة، ثم الإيقاف
await s.goto(URL_ + '#/people'); await s.waitForTimeout(400); await s.click('.list .row:has-text("أحمد")'); await shot(s, '27-person'); await s.click('[data-act=trust]'); await s.waitForSelector('dialog >> text=دون أن تُطلب موافقتك'); await shot(s, '27-trust');
await s.click('dialog button:text-is("إلغاء")'); await s.waitForSelector('[data-act=trust][aria-checked=false]'); await s.click('[data-act=trust]'); await s.click('dialog button:text-is("موافق")'); await s.waitForSelector('[data-act=trust][aria-checked=true]'); await shot(s, '27-trust-on');
await a.click('.nav .mid'); await a.click('dialog >> text=تسجيل دين'); await a.click('dialog .chip:has-text("سارة")'); await a.fill('#amount', '9'); await a.click('text=إرسال المطالبة'); await a.waitForSelector('#toast >> text=سُجّل الدين مباشرة');
// تم السداد من صاحب المبلغ: يُخصم فوراً دون انتظار سارة
await a.goto(URL_ + '#/home'); await a.click('[role=tab][data-v=owed]'); await a.click('.list .row:has-text("9")'); await shot(a, '28-debt'); await a.click('dialog button:text-is("تم السداد")'); await a.fill('#amount', '4'); await shot(a, '28-received'); await pinOk(a, 'تم السداد'); await a.waitForSelector('#toast >> text=سُجّل السداد'); await a.waitForSelector('.list .row:has-text("5")'); await shot(a, '28-after');
await s.click('[data-act=trust]'); await s.waitForSelector('[data-act=trust][aria-checked=false]'); assert.equal(await s.locator('dialog .line >> text=5').count() > 0, true); await s.goBack(); await s.waitForSelector('dialog', { state: 'hidden' }); await s.goto(URL_ + '#/home'); await s.waitForSelector('.sums'); assert.equal(await s.locator('.wait').count(), 0);
// المخزن: 5 صناديق × 10، سحب حبة يفتح صندوقاً
await a.goto(URL_ + '#/home'); await a.click('.nav >> text=المخزن'); await a.waitForSelector('text=لا توجد منتجات بعد'); await a.click('text=إضافة منتج'); await a.fill('#name', 'ماء'); await a.click('dialog .chip:has-text("صندوق")'); await a.fill('#boxes', '٥'); await a.fill('#per', '10'); await a.click('dialog .chip:has-text("ml")'); await a.fill('#weight', '330'); await shot(a, '29-new');
await a.click('dialog button:text-is("إضافة")'); const qty = (t) => a.waitForSelector(`.prod .qty:text-is("${t}")`); await qty('5 صناديق × 10'); await a.waitForSelector('dialog', { state: 'hidden' });
await a.click('.prod [data-by="-1"]'); assert.equal(await a.locator('.fly.neg').count(), 1); if (OUT) for (let i = 0; i < 3; i++) await a.screenshot({ path: `${OUT}/31-${i}.png` }); await qty('4 صناديق × 10 و 9 حبات'); await a.waitForSelector('.fly', { state: 'detached' }); for (let i = 0; i < 4; i++) await a.click('.prod [data-by="-1"]'); await qty('4 صناديق × 10 و 5 حبات');
await a.waitForTimeout(500); await a.reload(); await a.click('.land'); await a.click('text=ابدأ'); await a.fill('#pin', '2580'); await qty('4 صناديق × 10 و 5 حبات');
await a.click('text=إضافة منتج'); await a.fill('#name', 'أرز بسمتي'); await a.fill('#qty', '12'); await a.click('dialog .chip:has-text("مخصص")'); await a.fill('#custom', 'كيس'); await a.click('dialog button:text-is("إضافة")'); await qty('12 حبة'); await a.waitForSelector('dialog', { state: 'hidden' }); await a.waitForTimeout(300); await shot(a, '29-store');
await a.click('.prod .row:has-text("ماء")'); await a.click('dialog .seg label:has-text("صندوق")'); await a.fill('#count', '2'); await shot(a, '29-product'); await a.click('dialog button:has-text("سحب")'); await a.waitForSelector('dialog >> text=2 صندوق × 10 و 5 حبات'); await a.fill('#count', '99'); await a.click('dialog button:has-text("سحب")'); await a.waitForSelector('dialog >> text=الكمية الموجودة أقل');
await a.click('text=حذف المنتج'); await a.click('dialog button:text-is("حذف")'); await a.waitForSelector('#toast >> text=حُذف المنتج'); await a.waitForSelector('dialog', { state: 'hidden' }); assert.equal(await a.locator('.prod').count(), 1); // بعد انطواء الصف
// منتجات سابقة: الموجود تُزاد كميته، والمحذوف يعود بتفاصيله
await a.click('text=إضافة منتج'); await shot(a, '29-known'); await a.fill('#name', 'ما'); assert.equal(await a.locator('.known button:visible').count(), 1); await a.click('.known button:has-text("ماء")'); assert.deepEqual([await a.inputValue('#per'), await a.inputValue('#weight')], ['10', '330']); await a.fill('#boxes', '3'); await shot(a, '29-filled'); await a.click('dialog button:text-is("إضافة")'); await qty('3 صناديق × 10'); await a.waitForSelector('dialog', { state: 'hidden' });
await a.click('text=إضافة منتج'); await a.click('.known button:has-text("أرز")'); assert.equal(await a.inputValue('#custom'), 'كيس'); await a.fill('#qty', '3'); await a.click('dialog button:text-is("إضافة")'); await qty('15 حبة'); assert.equal(await a.locator('.prod').count(), 2); await a.waitForSelector('dialog', { state: 'hidden' });
// فواتير: اسم وأيقونة ثم مبالغ، وتنزيل السجل بلا تصفير ثم مع التصفير
await a.click('.nav >> text=فواتير'); await a.click('text=إضافة فاتورة'); await a.fill('#name', 'كهرباء البيت'); await a.click('dialog button:text-is("إضافة")'); await a.waitForSelector('dialog >> text=اختر أيقونة'); await a.click('dialog label[title="كهرباء"]'); await shot(a, '30-new'); await a.click('dialog button:text-is("إضافة")');
for (const v of ['120', '80.5']) { await a.fill('#amount', v); await a.click('text=إضافة المبلغ'); await a.waitForSelector(`.spends >> text="${v === '120' ? '120' : '80.50'}"`); } await a.waitForSelector('dialog .sumline >> text=200.50'); await shot(a, '30-bill'); await a.click('dialog button:text-is("إغلاق")'); await a.waitForSelector('dialog', { state: 'hidden' });
await a.click('text=إضافة فاتورة'); await a.fill('#name', 'قهوة'); await a.click('dialog label[title="قهوة"]'); await a.click('dialog button:text-is("إضافة")'); await a.fill('#amount', '15'); await a.click('text=إضافة المبلغ'); await a.click('dialog .spends .round'); await a.click('dialog button:text-is("حذف")'); await a.waitForSelector('#toast >> text=حُذف المبلغ'); await a.fill('#amount', '18'); await a.click('text=إضافة المبلغ'); await a.waitForSelector('dialog .sumline >> text=18'); await a.click('dialog button:text-is("إغلاق")'); await a.waitForSelector('dialog', { state: 'hidden' });
await a.waitForSelector('.billsum >> text=218.50'); await a.waitForTimeout(2600); await shot(a, '30-bills'); await a.click('main >> text=تنزيل السجل'); await shot(a, '30-log');
for (const [btn, sum] of [['تنزيل السجل فقط', '218.50'], ['تنزيل السجل وتصفير العداد', '0']]) {
  if (sum === '0') await a.click('main >> text=تنزيل السجل');
  const [f] = await Promise.all([a.waitForEvent('download'), a.click(`dialog button:text-is("${btn}")`)]); assert.match(f.suggestedFilename(), /فواتير\.pdf$/); if (OUT) await f.saveAs(`${OUT}/bills.pdf`);
  await a.waitForSelector('dialog', { state: 'hidden' }); await a.waitForSelector(`.billsum bdi:text-is("${sum}")`);
}
assert.equal(await a.locator('main .list li').count(), 2);
// لوحة الفواتير في حسابي، ثم تخصيص الأزرار واللوحات وحفظها مع الحساب
await a.goto(URL_ + '#/bills'); await a.click('.row:has-text("قهوة")'); await a.fill('#amount', '25'); await a.click('text=إضافة المبلغ'); await a.waitForSelector('dialog .sumline >> text=25'); await a.goBack(); await a.waitForSelector('dialog', { state: 'hidden' });
await a.click('.nav >> text=حسابي'); await a.waitForSelector('.pbills .billsum bdi:text-is("25")'); assert.doesNotMatch(await lastPanel(), /qcard/); await a.waitForSelector('.pbills .row:has-text("قهوة")'); if (OUT) { await a.waitForTimeout(500); await a.screenshot({ path: `${OUT}/33-home.png`, fullPage: true }); }
await a.click('.nav >> text=المزيد'); await a.click('text=تخصيص الواجهة'); await a.waitForSelector('.arrange'); await a.waitForTimeout(400); await shot(a, '33-layout');
const nav = () => a.locator('.nav span').allTextContents(); assert.deepEqual(await nav(), ['حسابي', 'فواتير', 'تسجيل', 'المخزن', 'المزيد']);
await a.click('[data-k=nav][data-v=store][data-do=up]'); await a.click('[data-k=nav][data-v=bills][data-do=off]'); await a.click('[data-k=nav][data-v=qattas][data-do=on]'); await a.click('[data-k=nav][data-v=pay][data-do=on]'); await a.click('[data-k=home][data-v=bills][data-do=up]'); await a.click('[data-k=home][data-v=qatta][data-do=off]'); await a.click('[data-k=home][data-v=store][data-do=on]');
assert.deepEqual(await nav(), ['حسابي', 'المخزن', 'القَطة', 'تسجيل', 'السداد', 'المزيد']); await a.waitForTimeout(900); await a.goto(URL_ + '#/home'); await a.reload(); await a.click('.land'); await a.click('text=ابدأ'); await a.fill('#pin', '2580'); await a.waitForSelector('.nav'); assert.deepEqual(await nav(), ['حسابي', 'المخزن', 'القَطة', 'تسجيل', 'السداد', 'المزيد']); assert.equal(await a.locator('.qcard').count(), 0); await a.waitForSelector('main >> text=عدد المنتجات: 2'); await a.waitForTimeout(500); await shot(a, '33-custom');
await a.goto(URL_ + '#/layout'); for (const k of ['people']) await a.click(`[data-k=nav][data-v=${k}][data-do=on]`); await a.waitForSelector('text=الشريط ممتلئ');
// إشعارات الجوال: اشتراك وهمي من المتصفح، ثم رسالة حقيقية لعامل الخدمة
await db.exec(`update katib.push_key set public_key = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'`); await reload(s);
await s.context().grantPermissions(['notifications', 'clipboard-read', 'clipboard-write']);
await s.evaluate(() => { let sub = null; const P = PushManager.prototype;
  P.getSubscription = async () => sub; P.subscribe = async (o) => { if (o.applicationServerKey.length !== 65) throw 1; return (sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/e2e', toJSON: () => ({ endpoint: sub.endpoint, keys: { p256dh: 'B'.repeat(87), auth: 'c'.repeat(22) } }), unsubscribe: async () => { sub = null; } }); }; });
const subs = async () => (await db.query('select 1 from katib.push_subs')).rows.length;
await s.click('.nav >> text=المزيد'); await s.waitForSelector('[data-act=push] >> text=إشعار على جوالك'); await shot(s, '26-push-off'); await s.click('[data-act=push]'); await s.waitForSelector('[data-act=push][aria-checked=true]'); assert.equal(await subs(), 1); await shot(s, '26-push-on');
const cdp = await s.context().newCDPSession(s), regs = []; cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => regs.push(...e.registrations)); await cdp.send('ServiceWorker.enable'); await s.waitForTimeout(300);
await cdp.send('ServiceWorker.deliverPushMessage', { origin: URL_, registrationId: regs[0].registrationId, data: JSON.stringify({ body: 'أحمد يطالبك بمبلغ 12 ر.س', url: '#/log' }) }); await s.waitForTimeout(500);
assert.deepEqual(await s.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body, n.data])), [['كاتب', 'أحمد يطالبك بمبلغ 12 ر.س', '#/log']]);
await s.click('[data-act=push]'); await s.waitForSelector('[data-act=push][aria-checked=false]'); assert.equal(await subs(), 0);
await s.click('[data-act=push]'); await s.waitForSelector('[data-act=push][aria-checked=true]'); // يبقى مفعّلاً حتى تسجيل الخروج أدناه
// عند كل دخول تُطلب الإشعارات ما دامت متوقفة، ولا تُطلب وهي مفعّلة
const later = async (p) => { await p.waitForSelector('dialog >> text=فعّل الإشعارات'); await p.click('dialog >> text=ليس الآن'); await p.waitForSelector('dialog', { state: 'hidden' }); };
// نسيان الرقم السري: رمز جديد ثم رقم جديد
await k.click('.nav >> text=المزيد'); await k.click('text=تغيير الرقم السري'); await k.click('text=الدخول بحساب Google'); await k.fill('#pin', '7391'); await k.fill('#pin2', '7391'); await k.click('.btn:text-is("متابعة")'); await k.waitForSelector('.nav');
// الدخول بكلمة المرور: بالمعرّف ثم بالبريد، دون طلب الرقم السري
const signOut = async (p) => { await p.click('.nav >> text=المزيد'); await p.click('text=تسجيل الخروج'); await p.waitForSelector('#who'); };
const login = async (p, who, pw) => { await p.fill('#who', who); await p.fill('#password', pw); await p.click('.btn:text-is("دخول")'); };
await signOut(s); assert.equal(await subs(), 0); await login(s, 'Sara', 'wrong-pass'); await s.waitForSelector('text=غير صحيحة'); await shot(s, '21-bad-login');
await login(s, 'Sara', 'Secret-sara'); await s.waitForSelector('dialog >> text=فعّل الإشعارات'); await shot(s, '35-ask'); await later(s);
await signOut(s); await login(s, 'sara@example.com', 'Secret-sara'); await s.click('dialog [data-act=push-yes]'); await s.waitForSelector('dialog', { state: 'hidden' }); assert.equal(await subs(), 1);
// تغيير كلمة المرور من معلوماتي
await s.click('.nav >> text=المزيد'); await s.click('text=معلوماتي'); await s.fill('#password', 'Newpass-123'); await s.fill('#password2', 'Newpass-124'); await s.click('text=حفظ كلمة المرور'); await s.waitForSelector('text=غير متطابقتين');
await s.fill('#password2', 'Newpass-123'); await s.click('text=حفظ كلمة المرور'); await s.waitForSelector('text=حُفظت كلمة المرور'); await shot(s, '22-account');
await s.click('text=تفعيل على هذا الجهاز'); await s.waitForSelector('text=لم يُفعَّل بعد');
await signOut(s); await login(s, 'sara', 'Newpass-123'); await later(s);
// المواعيد: لوحة مرتبة من الأقرب، وتذكير اختياري
const day = (n) => { const t = new Date(Date.now() + n * 864e5), z = (x) => String(x).padStart(2, '0'); return `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}`; };
await a.goto(URL_ + '#/dates'); await a.waitForSelector('main >> text=لا مواعيد قادمة');
const addDate = async (name, d, time, note, hours) => { await a.click('main .btn:has-text("إضافة موعد")'); await a.fill('#name', name); await a.fill('#day', d); await a.fill('#time', time); if (note) await a.fill('#note', note); if (hours) { await a.click('.remind'); await a.click('dialog .chip:has-text("ساعات أخرى")'); await a.fill('#chours', hours); await shot(a, '36-date-edit'); } await a.click('dialog .btn:text-is("إضافة")'); };
await addDate('سفر الرياض', day(9), '09:15'); await a.waitForSelector('dialog', { state: 'hidden' });
await addDate('موعد الأسنان', day(2), '17:30', 'عيادة النخيل، الدور الثاني. أحضر الأشعة السابقة', '٥'); await a.waitForSelector('dialog form', { state: 'detached' }); await a.click('dialog [data-act=close]'); await a.waitForSelector('dialog', { state: 'hidden' });
assert.deepEqual(await a.locator('main .list .grow > b').allTextContents(), ['موعد الأسنان', 'سفر الرياض']); assert.match(await a.textContent('main .list li'), /5:30 م/); await shot(a, '37-dates');
await a.click('main .btn:has-text("إضافة موعد")'); await a.fill('#name', 'قديم'); await a.fill('#day', day(-1)); await a.fill('#time', '10:00'); await a.click('dialog .btn:text-is("إضافة")'); await a.waitForSelector('dialog .err:has-text("لم يمضِ")'); await a.click('dialog >> text=إلغاء'); await a.waitForSelector('dialog', { state: 'hidden' });
await a.click('main .row:has-text("الأسنان")'); await a.waitForSelector('dialog >> text=قبل الموعد بـ 5 ساعات'); await shot(a, '38-date'); await a.click('dialog >> text=تعديل'); assert.equal(await a.inputValue('#time'), '17:30'); assert.equal(await a.inputValue('#chours'), '5'); await a.fill('#name', 'طبيب الأسنان'); await a.click('.remind'); await a.click('dialog .btn:text-is("حفظ")'); await a.waitForSelector('dialog', { state: 'hidden' });
await a.goto(URL_ + '#/home'); await a.waitForSelector('.pdates >> text=طبيب الأسنان'); await shot(a, '39-home-dates');
await a.goto(URL_ + '#/dates'); await a.click('main .row:has-text("سفر")'); await a.click('dialog >> text=حذف'); await a.click('dialog [data-act=date-gone]'); await a.waitForSelector('text=سفر الرياض', { state: 'detached' });
// أسماء مؤقتة: تُكتب عند الإنشاء أو لاحقاً، وتدخل في القسمة والدفع والتحويل
await a.goto(URL_ + '#/qattas'); await a.click('main >> text=قَطة جديدة'); await a.fill('#name', 'كشتة'); await a.fill('#guests', 'فهد\nأبو سعد'); await shot(a, '40-new-qatta'); await a.click('dialog >> text=إنشاء القَطة'); await a.waitForSelector('.hero'); await a.waitForSelector('main .row:has-text("فهد") >> text=اسم مؤقت');
await a.click('main [data-s=qatta-invite]'); await a.fill('#guests', 'فهد'); await a.click('dialog .btn:text-is("إضافة")'); await a.waitForSelector('dialog .err:has-text("موجود")'); await a.fill('#guests', 'ناصر'); await a.click('dialog .btn:text-is("إضافة")'); await a.waitForSelector('dialog', { state: 'hidden' });
await entry(a, '400', 'مطعم'); await entry(a, '40', 'قهوة', 'فهد'); await shot(a, '41-guests'); if (OUT) await a.screenshot({ path: `${OUT}/41-guests-full.png`, fullPage: true });
await a.locator('main li:has([data-s=guest-pay])').first().locator('.btn').click(); await shot(a, '42-guest-pay'); await pinOk(a, 'تسجيل التحويل'); assert.equal(await a.locator('main [data-s=guest-pay]').count(), 2);
await a.click('main .row:has-text("أبو سعد")'); await a.waitForSelector('dialog >> text=التحويلات'); await shot(a, '43-guest'); await a.click('dialog [data-s=guest-void]'); await pinOk(a, 'إلغاء التحويل'); assert.equal(await a.locator('main [data-s=guest-pay]').count(), 3);
await a.click('main .row:has-text("ناصر")'); await a.click('dialog >> text=إخراج'); await a.waitForSelector('dialog .err:has-text("صفراً")'); await a.click('dialog >> text=إغلاق'); await a.waitForSelector('dialog', { state: 'hidden' });
const [gdl] = await Promise.all([a.waitForEvent('download'), a.click('text=تنزيل السجل')]); if (OUT) await gdl.saveAs(`${OUT}/guests.pdf`);
// الإبلاغ عن مشكلة
await a.goto(URL_ + '#/more'); await a.click('main >> text=الإبلاغ عن مشكلة'); await a.click('dialog >> text=إرسال البلاغ'); await a.waitForSelector('dialog .err:has-text("اكتب ملاحظتك")');
await a.fill('#note', 'زر الحفظ لا يعمل في صفحة المواعيد'); await shot(a, '44-report'); await a.click('dialog >> text=إرسال البلاغ'); await a.waitForSelector('#toast.on:has-text("أُرسل بلاغك")'); await a.waitForSelector('dialog', { state: 'hidden' }); await shot(a, '45-more');
// لا تمرير أفقي في أي صفحة وبأصغر مقاس
await a.setViewportSize({ width: 320, height: 640 });
for (const lang of ['ar', 'en']) {
  await a.goto(URL_ + '#/more'); await a.click(`.chip-btn[data-v=${lang}]`);
  for (const h of ['home', 'pay', 'qattas', 'log', 'more', 'people', 'statement', 'account', 'widgets', 'store', 'bills', 'layout', 'dates']) { await a.goto(URL_ + '#/' + h); await a.waitForTimeout(350); const w = await a.evaluate(() => document.documentElement.scrollWidth); assert.ok(w <= 320, `${h} ${lang}: ${w}`); if (lang === 'en' && h === 'home') await shot(a, '19-en-small'); }
  await a.goto(URL_ + '#/qattas'); await a.click('.list a.row'); await a.waitForSelector('.hero'); assert.ok(await a.evaluate(() => document.documentElement.scrollWidth) <= 320); await shot(a, '20-small-' + lang);
}
assert.deepEqual(errors, []);
console.log('e2e: ok'); await browser.close(); server.close(); process.exit(0);
