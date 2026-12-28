-- الإبلاغ عن مشكلة: يُحفظ البلاغ ثم يُرسل إلى بريد الموقع، والرد عليه يصل إلى صاحبه مباشرة.
-- بريد الاستقبال سرّ في Vault باسم report_inbox، فلا يظهر في الشيفرة العامة.
create table katib.reports (
  id uuid primary key,
  user_id uuid not null references katib.profiles (id) on delete cascade,
  note text not null,
  device text,
  created_at timestamptz not null default now()
);
create index on katib.reports (user_id, created_at);
alter table katib.reports enable row level security;
revoke all on katib.reports from public, anon, authenticated;

create function katib.report_email() returns trigger language plpgsql set search_path = '' as $$
declare v_key text; v_from text; v_to text; v_text text; p katib.profiles;
begin
  if to_regnamespace('net') is null or to_regnamespace('vault') is null then return null; end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'brevo_api_key';
  select decrypted_secret into v_from from vault.decrypted_secrets where name = 'email_sender';
  select decrypted_secret into v_to from vault.decrypted_secrets where name = 'report_inbox';
  if v_key is null or v_from is null or v_to is null then return null; end if;
  select * into p from katib.profiles where id = new.user_id;
  v_text := 'بلاغ عن مشكلة من ' || p.first_name || ' ' || p.last_name || E'\n' || new.note
    || E'\n\nالمعرّف: ' || p.username || E'\nالبريد: ' || p.email || coalesce(E'\nالجهاز: ' || new.device, '');
  perform net.http_post(
    url := 'https://api.brevo.com/v3/smtp/email',
    headers := jsonb_build_object('Content-Type', 'application/json', 'api-key', btrim(v_key)),
    body := jsonb_build_object('sender', jsonb_build_object('name', 'كاتب', 'email', btrim(v_from)),
      'to', jsonb_build_array(jsonb_build_object('email', btrim(v_to))),
      'replyTo', jsonb_build_object('email', p.email, 'name', p.first_name || ' ' || p.last_name),
      'subject', 'كاتب: ' || split_part(v_text, E'\n', 1),
      'textContent', v_text,
      'htmlContent', katib.email_html(v_text)));
  return null;
exception when others then
  return null; -- البلاغ محفوظ في الجدول ولو تعذّر الإرسال
end $$;
create trigger reports_email after insert on katib.reports for each row execute function katib.report_email();

create function public.kt_report(p_id uuid, p_note text, p_device text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); v_note text := nullif(btrim(regexp_replace(replace(coalesce(p_note, ''), E'\r', ''), '\n{3,}', E'\n\n', 'g'), E' \t\n'), '');
begin
  if exists (select 1 from katib.reports where id = p_id and user_id = v) then return katib.ok(); end if;
  if v_note is null then raise exception 'note_needed'; end if;
  if char_length(v_note) > 1000 then raise exception 'text_too_long'; end if;
  perform 1 from katib.profiles where id = v for update;
  if (select count(*) from katib.reports where user_id = v and created_at > now() - interval '1 day') >= 5 then raise exception 'too_many_reports'; end if;
  insert into katib.reports (id, user_id, note, device) values (p_id, v, v_note, left(katib.clean(left(p_device, 300), 300), 300));
  return katib.ok();
end $$;

revoke all on function katib.report_email() from public, anon, authenticated;
revoke all on function public.kt_report(uuid, text, text) from public, anon, authenticated;
grant execute on function public.kt_report(uuid, text, text) to authenticated;
