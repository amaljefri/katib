-- ١) مطالبة مبلغ: الدائن يسجّل ديناً على غيره، ولا يُحسب قبل موافقة المدين برقمه السري.
-- ٢) تقسيم تسجيلة القَطة بالنسبة المئوية.
-- ٣) إيقاف طلبات الإضافة لمن يريد.
-- ٤) البريد: السبب إن وُجد، وبلا عبارة الآية في آخره.
alter table katib.debts add column by_creditor boolean not null default false;
create or replace trigger debts_fixed before update of id, debtor, creditor, amount, note, by_creditor, created_at on katib.debts
  for each row execute function katib.forbid();

create function public.kt_claim_debt(p_id uuid, p_debtor uuid, p_amount bigint, p_days int, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  if exists (select 1 from katib.debts where id = p_id and creditor = v and by_creditor) then return katib.ok(); end if;
  if p_amount is null or p_amount not between 1 and 100000000 then raise exception 'invalid_amount'; end if;
  if p_days is null or p_days not between 1 and 3650 then raise exception 'invalid_days'; end if;
  if not exists (select 1 from katib.people where status = 'accepted' and ((requester = v and addressee = p_debtor) or (addressee = v and requester = p_debtor)))
    then raise exception 'not_friends'; end if;
  if (select count(*) from katib.debts where creditor = v and by_creditor and created_at > now() - interval '1 day') >= 50 then raise exception 'too_many_requests'; end if;
  insert into katib.debts (id, debtor, creditor, amount, term_days, note, by_creditor) values (p_id, p_debtor, v, p_amount, p_days, katib.clean(p_note, 60), true);
  perform katib.emit('claim_request', v, array[p_debtor], p_debtor, p_amount, p_days, p_id);
  return katib.ok();
end $$;

create or replace function public.kt_request_debt(p_id uuid, p_creditor uuid, p_amount bigint, p_days int, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  if exists (select 1 from katib.debts where id = p_id and debtor = v and not by_creditor) then return katib.ok(); end if;
  if p_amount is null or p_amount not between 1 and 100000000 then raise exception 'invalid_amount'; end if;
  if p_days is null or p_days not between 1 and 3650 then raise exception 'invalid_days'; end if;
  if not exists (select 1 from katib.people where status = 'accepted' and ((requester = v and addressee = p_creditor) or (addressee = v and requester = p_creditor)))
    then raise exception 'not_friends'; end if;
  if (select count(*) from katib.debts where debtor = v and not by_creditor and created_at > now() - interval '1 day') >= 50 then raise exception 'too_many_requests'; end if;
  insert into katib.debts (id, debtor, creditor, amount, term_days, note) values (p_id, v, p_creditor, p_amount, p_days, katib.clean(p_note, 60));
  perform katib.emit('debt_request', v, array[p_creditor], p_creditor, p_amount, p_days, p_id);
  return katib.ok();
end $$;

-- يرد من لم يُنشئ الطلب: الدائن على طلب الدين، والمدين على المطالبة.
create or replace function public.kt_respond_debt(p_debt uuid, p_accept boolean, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); d katib.debts; e text; v_other uuid;
begin
  select * into d from katib.debts where id = p_debt and status = 'pending' and case when by_creditor then debtor else creditor end = v for update;
  if not found then raise exception 'not_found'; end if;
  e := katib.pin_error(v, p_pin);
  if e is not null then return katib.fail(e); end if;
  v_other := case when d.by_creditor then d.creditor else d.debtor end;
  update katib.debts set status = case when p_accept then 'active' else 'rejected' end,
    due_at = case when p_accept then now() + make_interval(days => d.term_days) end where id = p_debt;
  perform katib.emit(case when d.by_creditor then 'claim_' else 'debt_' end || case when p_accept then 'accept' else 'reject' end,
    v, array[v_other], v_other, d.amount, null, d.id);
  return katib.ok();
end $$;

create or replace function public.kt_cancel_debt(p_debt uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); d katib.debts; v_other uuid;
begin
  update katib.debts set status = 'cancelled' where id = p_debt and status = 'pending' and case when by_creditor then creditor else debtor end = v returning * into d;
  if not found then raise exception 'not_found'; end if;
  v_other := case when d.by_creditor then d.debtor else d.creditor end;
  perform katib.emit(case when d.by_creditor then 'claim_cancel' else 'debt_cancel' end, v, array[v_other], v_other, d.amount, null, d.id);
  return katib.ok();
end $$;

-- p_percents يقابل p_split بالترتيب، بأجزاء من مئة من الواحد بالمئة (30% = 3000).
-- من نسبته null يتقاسم الباقي بالتساوي. و p_percents كله null يعني قسمة متساوية.
create function public.kt_add_entry_split(p_id uuid, p_qatta uuid, p_amount bigint, p_payer uuid, p_split uuid[], p_percents int[], p_icon text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); q katib.qattas := katib.lock_qatta(p_qatta, v); v_active uuid[]; v_reason text; n int; v_pct int[]; v_sum bigint; v_auto int; v_fixed bigint; v_left bigint;
begin
  if exists (select 1 from katib.entries where id = p_id and recorder = v) then return katib.ok(); end if;
  if q.closed then raise exception 'qatta_closed'; end if;
  if q.record_mode <> 'all' and not exists (select 1 from katib.qatta_members where qatta_id = p_qatta and user_id = v and can_record)
    then raise exception 'not_allowed'; end if;
  if p_amount is null or p_amount not between 1 and 100000000 then raise exception 'invalid_amount'; end if;
  v_active := katib.active_members(p_qatta);
  n := coalesce(cardinality(p_split), 0);
  if n = 0 or n <> (select count(distinct x) from unnest(p_split) x) or not p_split <@ v_active then raise exception 'invalid_split'; end if;
  v_pct := coalesce(p_percents, array_fill(null::int, array[n]));
  if cardinality(v_pct) <> n or exists (select 1 from unnest(v_pct) x where x not between 1 and 10000) then raise exception 'invalid_percent'; end if;
  select coalesce(sum(x), 0), count(*) filter (where x is null), coalesce(sum(p_amount * x / 10000), 0) into v_sum, v_auto, v_fixed from unnest(v_pct) x;
  if v_sum > 10000 or (v_auto = 0 and v_sum <> 10000) or (v_auto > 0 and v_sum = 10000) then raise exception 'invalid_percent'; end if;
  if p_payer is null or not p_payer = any (v_active) then raise exception 'invalid_payer'; end if;
  v_reason := katib.clean(p_reason, 60);
  if p_icon is not null and p_icon !~ '^[a-z]{2,12}$' then raise exception 'invalid_reason'; end if;
  if p_icon is null and v_reason is null then raise exception 'reason_needed'; end if;
  insert into katib.entries (id, qatta_id, amount, payer, recorder, icon, reason) values (p_id, p_qatta, p_amount, p_payer, v, p_icon, v_reason);
  -- الهللات الباقية من القسمة توزَّع واحدة واحدة، فمجموع الأنصبة يساوي المبلغ تماماً
  v_left := p_amount - v_fixed;
  insert into katib.shares (entry_id, user_id, amount)
  select p_id, u, case
      when v_auto = 0 then p_amount * pct / 10000 + case when o <= v_left then 1 else 0 end
      when pct is not null then p_amount * pct / 10000
      else v_left / v_auto + case when o <= v_left % v_auto then 1 else 0 end end
  from (select u, pct, row_number() over (partition by pct is null order by u) as o from unnest(p_split, v_pct) t (u, pct)) x;
  perform katib.emit('entry', v, v_active, p_payer, p_amount, p_qatta => p_qatta);
  return katib.ok();
end $$;

create or replace function public.kt_add_entry(p_id uuid, p_qatta uuid, p_amount bigint, p_payer uuid, p_split uuid[], p_icon text, p_reason text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.kt_add_entry_split(p_id, p_qatta, p_amount, p_payer, p_split, null, p_icon, p_reason)
$$;

-- من أوقف الطلبات لا يصله طلب إضافة ولا دعوة قَطة، إلا ممن أضافهم أو طلب هو إضافتهم.
alter table katib.profiles add column accept_adds boolean not null default true;
create function katib.check_open(p_user uuid, p_from uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  if not (select accept_adds from katib.profiles where id = p_user)
     and not exists (select 1 from katib.people where (requester = p_user and addressee = p_from and status in ('pending', 'accepted'))
                                                   or (requester = p_from and addressee = p_user and status = 'accepted'))
    then raise exception 'adds_off'; end if;
end $$;
create function public.kt_set_adds(p_on boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  update katib.profiles set accept_adds = coalesce(p_on, true) where id = v;
  return katib.ok();
end $$;

-- إضافات صغيرة على دوال طويلة: يُستبدل السطر المطلوب فقط، ويفشل التحديث كله إن لم يوجد.
do $patch$
declare f text; r record;
begin
  for r in select * from (values
    ('public.kt_state()', $a$'mine', d.debtor = v,$a$, $b$'mine', d.debtor = v, 'sent', d.by_creditor = (d.creditor = v),$b$),
    ('public.kt_state()', $a$'read_event', p.read_event$a$, $b$'read_event', p.read_event, 'adds', p.accept_adds$b$),
    ('public.kt_find_user(text)', $a$raise exception 'cannot_invite_self'; end if;$a$, $b$raise exception 'cannot_invite_self'; end if;
  perform katib.check_open(u, v);$b$),
    ('public.kt_invite_person(text)', $a$raise exception 'cannot_invite_self'; end if;$a$, $b$raise exception 'cannot_invite_self'; end if;
  perform katib.check_open(v_user, v);$b$),
    ('katib.add_member(uuid, uuid, text, boolean)', $a$then return; end if;$a$, $b$then return; end if;
  perform katib.check_open(v_user, p_actor);$b$),
    ('katib.email_text(katib.events, uuid)', $a$      when 'debt_extend' then 'مدّدت$a$, $b$      when 'claim_request' then 'طالبت ' || o || ' بمبلغ ' || m
      when 'claim_accept' then 'وافقت على مطالبة ' || o || ' بمبلغ ' || m
      when 'claim_reject' then 'رفضت مطالبة ' || o || ' بمبلغ ' || m
      when 'claim_cancel' then 'سحبت مطالبتك لـ ' || o || ' بمبلغ ' || m
      when 'debt_extend' then 'مدّدت$b$),
    ('katib.email_text(katib.events, uuid)', $a$    when 'debt_extend' then a ||$a$, $b$    when 'claim_request' then a || ' يطالبك بمبلغ ' || m || ' بانتظار موافقتك'
    when 'claim_accept' then a || ' وافق على مطالبتك بمبلغ ' || m
    when 'claim_reject' then a || ' رفض مطالبتك بمبلغ ' || m
    when 'claim_cancel' then a || ' سحب مطالبته بمبلغ ' || m
    when 'debt_extend' then a ||$b$)
  ) t (fn, old, new) loop
    f := pg_get_functiondef(r.fn::regprocedure);
    if (length(f) - length(replace(f, r.old, ''))) <> length(r.old) then raise exception 'patch_failed %', r.fn; end if;
    execute replace(f, r.old, r.new);
  end loop;
end $patch$;

-- السبب المكتوب في الدين أو التسجيلة. التسجيلة تُعرف بوقتها لأنها كُتبت في العملية نفسها.
create function katib.event_reason(e katib.events) returns text language sql stable set search_path = '' as $$
  select case
    when e.debt_id is not null then (select note from katib.debts where id = e.debt_id)
    when e.kind in ('entry', 'entry_void') then (
      select coalesce(x.reason, case x.icon when 'food' then 'مطعم' when 'coffee' then 'قهوة' when 'grocery' then 'مقاضي' when 'fuel' then 'بنزين'
        when 'car' then 'مواصلات' when 'plane' then 'سفر' when 'bed' then 'سكن' when 'camp' then 'كشتة' when 'ticket' then 'تذاكر' when 'gift' then 'هدية' when 'home' then 'إيجار' when 'bill' then 'فواتير' end)
      from katib.entries x where x.qatta_id = e.qatta_id and x.amount = e.amount and case e.kind when 'entry' then x.created_at else x.voided_at end = e.created_at limit 1) end
$$;
-- السطر الأول عنوان، وما بعده (السبب) بخط أخف.
create or replace function katib.email_html(p_text text) returns text language sql immutable set search_path = '' as $$
  select replace($h$<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark"></head>
<body style="margin:0;padding:0;background:#0E1512;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0E1512" style="background:#0E1512;"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;font-family:Tajawal,Tahoma,Arial,sans-serif;">
<tr><td align="center" style="padding-bottom:20px;"><img src="https://amaljefri.github.io/katib/assets/logo-white.png" width="96" alt="كاتب" style="display:block;border:0;color:#4FD19A;font-size:28px;font-weight:bold;"></td></tr>
<tr><td dir="rtl" align="right" bgcolor="#17201C" style="background:#17201C;border:1px solid #2A3731;border-radius:16px;padding:24px;">
<p style="margin:0 0 20px;color:#EDF4F0;font-size:19px;font-weight:bold;line-height:1.7;">{{text}}</p>
<a href="https://amaljefri.github.io/katib/" style="display:block;text-align:center;background:#17805A;color:#FFFFFF;text-decoration:none;font-size:16px;font-weight:bold;border-radius:12px;padding:14px;">افتح كاتب</a>
</td></tr>
<tr><td dir="rtl" align="center" style="padding-top:18px;color:#9AABA3;font-size:12px;line-height:1.8;">وصلك هذا التنبيه لأنك طرف في العملية.</td></tr>
</table></td></tr></table></body></html>$h$, '{{text}}', replace(replace(replace(replace(replace(p_text, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'),
    E'\n', '<br><span style="color:#9AABA3;font-size:16px;font-weight:normal;">') || case when p_text like E'%\n%' then '</span>' else '' end)
$$;
create or replace function katib.email_event() returns trigger language plpgsql set search_path = '' as $$
declare v_key text; v_from text; v_text text; v_reason text; r record;
begin
  if to_regnamespace('net') is null or to_regnamespace('vault') is null then return null; end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'brevo_api_key';
  select decrypted_secret into v_from from vault.decrypted_secrets where name = 'email_sender';
  if v_key is null or v_from is null then return null; end if;
  -- سقوف يومية تمنع الإزعاج واستنزاف الحصة المجانية
  if (select count(*) from katib.events where actor = new.actor and created_at > now() - interval '1 day') > 100 then return null; end if;
  v_reason := E'\nالسبب: ' || katib.event_reason(new);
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
        'textContent', v_text || coalesce(v_reason, '') || E'\n\nافتح كاتب: https://amaljefri.github.io/katib/',
        'htmlContent', katib.email_html(v_text || coalesce(v_reason, ''))));
  end loop;
  return null;
exception when others then
  return null; -- تعذّر الإرسال لا يجوز أن يُفشل تسجيل العملية نفسها
end $$;

revoke all on function katib.check_open(uuid, uuid), katib.event_reason(katib.events) from public, anon, authenticated;
revoke all on function public.kt_set_adds(boolean), public.kt_claim_debt(uuid, uuid, bigint, int, text), public.kt_add_entry_split(uuid, uuid, bigint, uuid, uuid[], int[], text, text) from public, anon;
grant execute on function public.kt_set_adds(boolean), public.kt_claim_debt(uuid, uuid, bigint, int, text), public.kt_add_entry_split(uuid, uuid, bigint, uuid, uuid[], int[], text, text) to authenticated;
