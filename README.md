# كاتب

موقع للجوال يسجّل الديون والقَطة بموافقة الطرفين.

- `site/` الموقع نفسه (ملفات ثابتة، تُنشر على GitHub Pages دون بناء).
- `supabase/migrations/` قاعدة البيانات وكل قواعد الحماية.
- `supabase/functions/` إرسال رسائل SMS.
- `tests/` الاختبارات.

## التجربة على الجهاز
`npm ci` ثم `npm run dev` ثم افتح http://localhost:5173 . رمز الدخول 123456، والبيانات مؤقتة تُمسح عند الإيقاف.

## كيف يُمنع التلاعب
- المتصفح لا يصل إلى أي جدول. كل عملية تمر بدالة في قاعدة البيانات تتحقق من صاحبها.
- الدين لا يُسجَّل إلا بموافقة الدائن، ولا ينقص إلا بعد أن يؤكد استلام السداد.
- العمليات المالية تتطلب الرقم السري، ويُقفل 15 دقيقة بعد 5 محاولات خاطئة.
- سجل العمليات والمبالغ لا يمكن تعديلها ولا حذفها. الإلغاء يظهر كإلغاء.

## الإعداد (مرة واحدة)
1. في Supabase افتح SQL Editor وشغّل `supabase/migrations/0001_katib.sql`.
2. من Authentication ثم Sign In / Providers فعّل Phone واختر مزوّد الرسائل. للتجربة المجانية أضف أرقاماً تجريبية برموز ثابتة.
3. إن اختلف المشروع فعدّل `site/js/config.js` (العنوان والمفتاح العام فقط).
4. ارفع المستودع إلى GitHub، ومن Settings ثم Pages اختر المصدر GitHub Actions.

## رسائل SMS لكل عملية
1. انشر الدالتين: `supabase functions deploy sms-worker` و`supabase functions deploy send-otp`.
2. أضف الأسرار في Supabase (Edge Functions ثم Secrets): `SMS_PROVIDER` ‏(`taqnyat` أو `twilio`)، `SMS_SENDER`، `KATIB_SMS_SECRET` (نص عشوائي طويل)، ثم `TAQNYAT_TOKEN` أو `TWILIO_ACCOUNT_SID` و`TWILIO_AUTH_TOKEN`.
3. عدّل القيم في `supabase/enable-sms.sql` وشغّله.
4. مع تقنيات: من Authentication ثم Hooks فعّل Send SMS Hook على `send-otp` وضع سره في `SEND_SMS_HOOK_SECRET`.

الخطوط Amiri وTajawal برخصة OFL، والأيقونات Lucide برخصة ISC.
