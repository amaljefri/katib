# كاتب

موقع للجوال يسجّل الديون والقَطة بموافقة الطرفين.

- `site/` الموقع نفسه (ملفات ثابتة، تُنشر على GitHub Pages دون بناء).
- `supabase/migrations/` قاعدة البيانات وكل قواعد الحماية.
- `tests/` الاختبارات.

## التجربة على الجهاز
`npm ci` ثم `npm run dev` ثم افتح http://localhost:5173 . الدخول بـ Google محاكى محلياً (اكتب أي بريد)، والبيانات مؤقتة تُمسح عند الإيقاف.

## كيف يُمنع التلاعب
- الدخول بحساب Google أول مرة، ثم يختار المستخدم معرّفاً ثابتاً لا يتكرر (3 إلى 30: حروف إنجليزية وأرقام ورموز). وبعدها يدخل بالبريد أو المعرّف مع كلمة المرور، أو بالبصمة والوجه.
- المتصفح لا يصل إلى أي جدول. كل عملية تمر بدالة في قاعدة البيانات تتحقق من صاحبها.
- الدين لا يُسجَّل إلا بموافقة الدائن، ولا ينقص إلا بعد أن يؤكد استلام السداد.
- العمليات المالية تتطلب الرقم السري، ويُقفل 15 دقيقة بعد 5 محاولات خاطئة، وكذلك الدخول بالمعرّف.
- سجل العمليات والمبالغ لا يمكن تعديلها ولا حذفها. الإلغاء يظهر كإلغاء.

## الإعداد (مرة واحدة)
1. في Supabase SQL Editor شغّل ملفات `supabase/migrations/` بالترتيب.
2. في Google Cloud Console أنشئ OAuth Client من نوع Web، وعنوان العودة `https://<project-ref>.supabase.co/auth/v1/callback`.
3. في Supabase من Authentication ثم Providers فعّل Google وضع Client ID و Client Secret. واترك Email مفعّلاً لكلمة المرور.
4. من Authentication ثم URL Configuration اجعل Site URL وRedirect URL عنوان الموقع.
5. للبصمة: من Authentication ثم Passkeys فعّلها، وضع RP ID نطاق الموقع (مثل `amaljefri.github.io`) وOrigin عنوانه بـ https. تغيير RP ID لاحقاً يبطل البصمات المسجلة.
6. تنبيهات البريد: أنشئ حساباً في Brevo ووثّق بريد المرسل، ثم من Supabase افتح Integrations ثم Vault وأضف سرّين: `brevo_api_key` و`email_sender`. وفي Brevo من Security ثم Authorized IPs أوقف حظر العناوين لمفاتيح API. الحصة المجانية 300 رسالة يومياً.
7. إن اختلف المشروع فعدّل `site/js/config.js` (العنوان والمفتاح العام فقط).
8. ارفع المستودع إلى GitHub، ومن Settings ثم Pages اختر المصدر GitHub Actions.

الخطوط Amiri وTajawal برخصة OFL، والأيقونات Lucide برخصة ISC.
