-- تنبيه بالبريد لكل طرف في العملية ما عدا من قام بها. يُرسل عبر Brevo، ولا يُرسل شيء قبل حفظ السرّين في Vault:
-- brevo_api_key (مفتاح API) و email_sender (بريد المرسل الموثّق في Brevo).
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then create extension if not exists pg_net; end if;
end $$;

create function katib.email_text(e katib.events, p_to uuid) returns text language plpgsql stable set search_path = '' as $$
declare a text := katib.label(p_to, e.actor); m text := katib.sar(e.amount) || ' ر.س'; o text := katib.label(p_to, e.other); q text;
begin
  select 'قطة ' || name into q from katib.qattas where id = e.qatta_id;
  return case e.kind
    when 'person_invite' then a || ' يطلب إضافتك'
    when 'person_accept' then a || ' قبل إضافتك'
    when 'debt_request' then a || ' يطلب منك ديناً ' || m
    when 'debt_accept' then a || ' قبل طلب الدين ' || m
    when 'debt_reject' then a || ' رفض طلب الدين ' || m
    when 'debt_cancel' then a || ' ألغى طلب الدين ' || m
    when 'debt_extend' then a || ' مدّد مهلة دينك ' || e.days || ' يوم'
    when 'pay' then a || ' سجّل سداد ' || m || ' بانتظار تأكيدك'
    when 'pay_confirm' then a || ' أكّد استلام ' || m
    when 'pay_reject' then a || ' لم يؤكد استلام ' || m
    when 'qatta_invite' then a || ' يدعوك إلى ' || q
    when 'qatta_join' then a || ' انضم إلى ' || q
    when 'qatta_leave' then case when e.other is distinct from e.actor and o is not null then a || ' أخرج ' || o || ' من ' else a || ' خرج من ' end || q
    when 'qatta_close' then a || ' أغلق ' || q
    when 'qatta_open' then a || ' أعاد فتح ' || q
    when 'entry' then a || ' سجّل ' || m || ' في ' || q
    when 'entry_void' then a || ' ألغى تسجيلة ' || m || ' في ' || q
    when 'settle' then a || ' حوّل لك ' || m || ' في ' || q || ' بانتظار تأكيدك'
    when 'settle_confirm' then a || ' أكّد استلام ' || m || ' في ' || q
    when 'settle_reject' then a || ' لم يؤكد استلام ' || m || ' في ' || q
  end;
end $$;

create function katib.email_event() returns trigger language plpgsql set search_path = '' as $$
declare v_key text; v_from text; v_text text; r record;
begin
  if to_regnamespace('net') is null or to_regnamespace('vault') is null then return null; end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'brevo_api_key';
  select decrypted_secret into v_from from vault.decrypted_secrets where name = 'email_sender';
  if v_key is null or v_from is null then return null; end if;
  -- سقوف يومية تمنع الإزعاج واستنزاف الحصة المجانية
  if (select count(*) from katib.events where actor = new.actor and created_at > now() - interval '1 day') > 100 then return null; end if;
  for r in select id, email from katib.profiles where id = any (new.audience) and id <> new.actor loop
    continue when (select count(*) from katib.events where audience @> array[r.id] and actor <> r.id and created_at > now() - interval '1 day') > 40;
    v_text := katib.email_text(new, r.id);
    continue when v_text is null;
    perform net.http_post(
      url := 'https://api.brevo.com/v3/smtp/email',
      headers := jsonb_build_object('Content-Type', 'application/json', 'api-key', btrim(v_key)),
      body := jsonb_build_object('sender', jsonb_build_object('name', 'كاتب', 'email', btrim(v_from)),
        'to', jsonb_build_array(jsonb_build_object('email', r.email)),
        'subject', 'كاتب: ' || v_text,
        'textContent', v_text || E'\n\nافتح كاتب: https://amaljefri.github.io/katib/'));
  end loop;
  return null;
exception when others then
  return null; -- تعذّر الإرسال لا يجوز أن يُفشل تسجيل العملية نفسها
end $$;
create trigger events_email after insert on katib.events for each row execute function katib.email_event();

revoke all on function katib.email_text(katib.events, uuid) from public, anon, authenticated;
revoke all on function katib.email_event() from public, anon, authenticated;
