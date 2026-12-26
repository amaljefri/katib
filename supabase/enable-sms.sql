-- يُنفَّذ مرة واحدة بعد نشر sms-worker وتوفّر حساب SMS. استبدل القيم الثلاث بين القوسين.
create extension if not exists pg_net;
insert into katib.settings (key, value) values
  ('site_url', '<رابط الموقع>'),
  ('sms_worker_url', 'https://<مشروعك>.supabase.co/functions/v1/sms-worker'),
  ('sms_worker_secret', '<نفس قيمة KATIB_SMS_SECRET>'),
  ('sms_enabled', 'true')
on conflict (key) do update set value = excluded.value;
-- للإيقاف: update katib.settings set value = 'false' where key = 'sms_enabled';
