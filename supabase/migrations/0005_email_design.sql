-- شكل البريد بثيم الموقع. النص يُهرَّب لأن فيه أسماء يكتبها المستخدمون.
create function katib.email_html(p_text text) returns text language sql immutable set search_path = '' as $$
  select replace($h$<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark"></head>
<body style="margin:0;padding:0;background:#0E1512;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0E1512" style="background:#0E1512;"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;font-family:Tajawal,Tahoma,Arial,sans-serif;">
<tr><td align="center" style="padding-bottom:20px;"><img src="https://amaljefri.github.io/katib/assets/logo-white.png" width="96" alt="كاتب" style="display:block;border:0;color:#4FD19A;font-size:28px;font-weight:bold;"></td></tr>
<tr><td dir="rtl" align="right" bgcolor="#17201C" style="background:#17201C;border:1px solid #2A3731;border-radius:16px;padding:24px;">
<p style="margin:0 0 20px;color:#EDF4F0;font-size:19px;font-weight:bold;line-height:1.7;">{{text}}</p>
<a href="https://amaljefri.github.io/katib/" style="display:block;text-align:center;background:#4FD19A;color:#04211A;text-decoration:none;font-size:16px;font-weight:bold;border-radius:12px;padding:14px;">افتح كاتب</a>
</td></tr>
<tr><td dir="rtl" align="center" style="padding-top:18px;color:#9AABA3;font-size:12px;line-height:1.8;">وَلْيَكْتُب بَّيْنَكُمْ كَاتِبٌ بِالْعَدْلِ<br>وصلك هذا التنبيه لأنك طرف في العملية.</td></tr>
</table></td></tr></table></body></html>$h$, '{{text}}', replace(replace(replace(replace(p_text, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'))
$$;
revoke all on function katib.email_html(text) from public, anon, authenticated;

create or replace function katib.email_event() returns trigger language plpgsql set search_path = '' as $$
declare v_key text; v_from text; v_text text; r record;
begin
  if to_regnamespace('net') is null or to_regnamespace('vault') is null then return null; end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'brevo_api_key';
  select decrypted_secret into v_from from vault.decrypted_secrets where name = 'email_sender';
  if v_key is null or v_from is null then return null; end if;
  -- سقوف يومية تمنع الإزعاج واستنزاف الحصة المجانية
  if (select count(*) from katib.events where actor = new.actor and created_at > now() - interval '1 day') > 100 then return null; end if;
  for r in select id, email from katib.profiles where id = any (new.audience) loop
    continue when r.id <> new.actor and
      (select count(*) from katib.events where audience @> array[r.id] and actor <> r.id and created_at > now() - interval '1 day') > 40;
    v_text := katib.email_text(new, r.id);
    continue when v_text is null;
    perform net.http_post(
      url := 'https://api.brevo.com/v3/smtp/email',
      headers := jsonb_build_object('Content-Type', 'application/json', 'api-key', btrim(v_key)),
      body := jsonb_build_object('sender', jsonb_build_object('name', 'كاتب', 'email', btrim(v_from)),
        'to', jsonb_build_array(jsonb_build_object('email', r.email)),
        'subject', 'كاتب: ' || v_text,
        'textContent', v_text || E'\n\nافتح كاتب: https://amaljefri.github.io/katib/',
        'htmlContent', katib.email_html(v_text)));
  end loop;
  return null;
exception when others then
  return null; -- تعذّر الإرسال لا يجوز أن يُفشل تسجيل العملية نفسها
end $$;
