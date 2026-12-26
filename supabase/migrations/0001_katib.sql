-- كاتب: قاعدة البيانات كاملة.
-- مبدأ الحماية: كل الجداول في مخطط خاص (katib) لا يصل إليه المتصفح إطلاقاً،
-- وكل قراءة أو كتابة تمر عبر دوال kt_* التي تتحقق من هوية المستخدم وصلاحيته.
-- المبالغ بالهللات (أعداد صحيحة) حتى لا يضيع أي جزء عند القسمة.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists katib;
revoke all on schema katib from public;

-- ───────────── الجداول ─────────────
create table katib.settings (key text primary key, value text not null);

create table katib.profiles (
  id uuid primary key references auth.users (id),
  phone text not null unique check (phone ~ '^9665[0-9]{8}$'),
  first_name text not null,
  last_name text not null,
  bank_account text,
  bank_name text,
  read_event bigint not null default 0,
  created_at timestamptz not null default now()
);

create table katib.pins (
  user_id uuid primary key references katib.profiles (id),
  hash text not null,
  fails int not null default 0,
  locked_until timestamptz
);

create table katib.people (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references katib.profiles (id),
  addressee uuid references katib.profiles (id),
  phone text not null check (phone ~ '^9665[0-9]{8}$'),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (requester, phone),
  check (addressee is distinct from requester)
);
create index on katib.people (addressee);
create index on katib.people (phone) where addressee is null;

create table katib.aliases (
  owner uuid not null references katib.profiles (id),
  person uuid not null references katib.profiles (id),
  alias text not null,
  primary key (owner, person)
);

create table katib.debts (
  id uuid primary key,
  debtor uuid not null references katib.profiles (id),
  creditor uuid not null references katib.profiles (id),
  amount bigint not null check (amount between 1 and 100000000),
  paid bigint not null default 0,
  term_days int not null check (term_days between 1 and 3650),
  due_at timestamptz,
  note text,
  status text not null default 'pending' check (status in ('pending', 'active', 'settled', 'rejected', 'cancelled')),
  created_at timestamptz not null default now(),
  check (debtor <> creditor),
  check (paid between 0 and amount)
);
create index on katib.debts (debtor);
create index on katib.debts (creditor);

create table katib.payments (
  id uuid primary key,
  debt_id uuid not null references katib.debts (id),
  amount bigint not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  created_at timestamptz not null default now()
);
create index on katib.payments (debt_id);

create table katib.qattas (
  id uuid primary key,
  name text not null,
  owner uuid not null references katib.profiles (id),
  record_mode text not null check (record_mode in ('all', 'selected')),
  closed boolean not null default false,
  created_at timestamptz not null default now()
);

create table katib.qatta_members (
  id uuid primary key default gen_random_uuid(),
  qatta_id uuid not null references katib.qattas (id),
  user_id uuid references katib.profiles (id),
  phone text not null check (phone ~ '^9665[0-9]{8}$'),
  status text not null default 'invited' check (status in ('invited', 'active', 'declined', 'left', 'removed')),
  can_record boolean not null default false,
  created_at timestamptz not null default now(),
  unique (qatta_id, phone)
);
create index on katib.qatta_members (user_id);
create index on katib.qatta_members (phone) where user_id is null;

create table katib.entries (
  id uuid primary key,
  qatta_id uuid not null references katib.qattas (id),
  amount bigint not null check (amount between 1 and 100000000),
  payer uuid not null references katib.profiles (id),
  recorder uuid not null references katib.profiles (id),
  icon text,
  reason text,
  voided_by uuid references katib.profiles (id),
  voided_at timestamptz,
  created_at timestamptz not null default now()
);
create index on katib.entries (qatta_id);

create table katib.shares (
  entry_id uuid not null references katib.entries (id),
  user_id uuid not null references katib.profiles (id),
  amount bigint not null check (amount >= 0),
  primary key (entry_id, user_id)
);

create table katib.settlements (
  id uuid primary key,
  qatta_id uuid not null references katib.qattas (id),
  sender uuid not null references katib.profiles (id),
  receiver uuid not null references katib.profiles (id),
  amount bigint not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  created_at timestamptz not null default now(),
  check (sender <> receiver)
);
create index on katib.settlements (qatta_id);

-- سجل العمليات: إضافة فقط، لا تعديل ولا حذف.
create table katib.events (
  id bigint generated always as identity primary key,
  kind text not null,
  actor uuid not null references katib.profiles (id),
  other uuid references katib.profiles (id),
  audience uuid[] not null,
  amount bigint,
  days int,
  debt_id uuid references katib.debts (id),
  qatta_id uuid references katib.qattas (id),
  created_at timestamptz not null default now()
);
create index on katib.events using gin (audience);

create table katib.sms_outbox (
  id bigint generated always as identity primary key,
  phone text not null,
  body text not null,
  actor uuid not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  attempts int not null default 0,
  claimed_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);
create index on katib.sms_outbox (status, created_at);
create index on katib.sms_outbox (phone, created_at);

-- طبقة ثانية لو فُتح المخطط بالخطأ: لا سياسات، فلا وصول.
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'katib' loop
    execute format('alter table katib.%I enable row level security', t.tablename);
  end loop;
end $$;

-- ───────────── منع التلاعب بما سُجّل ─────────────
create function katib.forbid() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'immutable_record'; end $$;

create trigger events_locked before update or delete on katib.events for each row execute function katib.forbid();
create trigger shares_locked before update or delete on katib.shares for each row execute function katib.forbid();
create trigger entries_no_delete before delete on katib.entries for each row execute function katib.forbid();
create trigger debts_no_delete before delete on katib.debts for each row execute function katib.forbid();
create trigger payments_no_delete before delete on katib.payments for each row execute function katib.forbid();
create trigger settlements_no_delete before delete on katib.settlements for each row execute function katib.forbid();
create trigger entries_fixed before update of id, qatta_id, amount, payer, recorder, icon, reason, created_at on katib.entries
  for each row execute function katib.forbid();
create trigger debts_fixed before update of id, debtor, creditor, amount, note, created_at on katib.debts
  for each row execute function katib.forbid();
create trigger payments_fixed before update of id, debt_id, amount, created_at on katib.payments
  for each row execute function katib.forbid();
create trigger settlements_fixed before update of id, qatta_id, sender, receiver, amount, created_at on katib.settlements
  for each row execute function katib.forbid();

-- ───────────── دوال داخلية ─────────────
create function katib.me() returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'no_session'; end if;
  if not exists (select 1 from katib.profiles where id = v) then raise exception 'no_profile'; end if;
  return v;
end $$;

create function katib.label(p_viewer uuid, p_user uuid) returns text language sql stable set search_path = '' as $$
  select coalesce((select alias from katib.aliases where owner = p_viewer and person = p_user),
                  (select first_name || ' ' || last_name from katib.profiles where id = p_user))
$$;

create function katib.sar(p bigint) returns text language sql immutable set search_path = '' as $$
  select case when p % 100 = 0 then (p / 100)::text else to_char(p / 100.0, 'FM999999990.00') end
$$;

create function katib.clean(p text, p_max int) returns text language plpgsql immutable set search_path = '' as $$
declare v text := nullif(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')), '');
begin
  if v is not null and char_length(v) > p_max then raise exception 'text_too_long'; end if;
  return v;
end $$;

-- أسماء تظهر داخل رسائل SMS: تُمنع الروابط حتى لا تُستغل الرسائل في الاحتيال.
create function katib.clean_name(p text, p_max int) returns text language plpgsql immutable set search_path = '' as $$
declare v text := katib.clean(p, p_max);
begin
  if v is null or v ~ '[./\\:@<>]' or v ~* '(http|www)' then raise exception 'invalid_name'; end if;
  return v;
end $$;

create function katib.norm_phone(p text) returns text language plpgsql immutable set search_path = '' as $$
declare v text := regexp_replace(translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g');
begin
  v := regexp_replace(v, '^00', '');
  if v ~ '^05[0-9]{8}$' then v := '966' || substr(v, 2);
  elsif v ~ '^5[0-9]{8}$' then v := '966' || v;
  end if;
  if v !~ '^9665[0-9]{8}$' then raise exception 'invalid_phone'; end if;
  return v;
end $$;

-- تعيد null إن كان الرقم السري صحيحاً، وإلا رمز الخطأ. لا ترمي استثناءً كي يبقى عدّاد المحاولات محفوظاً.
create function katib.pin_error(p_user uuid, p_pin text) returns text language plpgsql set search_path = '' as $$
declare r katib.pins;
begin
  select * into r from katib.pins where user_id = p_user for update;
  if not found then return 'pin_not_set'; end if;
  if r.locked_until > now() then return 'locked'; end if;
  if p_pin is not null and extensions.crypt(p_pin, r.hash) = r.hash then
    if r.fails > 0 or r.locked_until is not null then
      update katib.pins set fails = 0, locked_until = null where user_id = p_user;
    end if;
    return null;
  end if;
  if r.fails + 1 >= 5 then
    update katib.pins set fails = 0, locked_until = now() + interval '15 minutes' where user_id = p_user;
    return 'locked';
  end if;
  update katib.pins set fails = r.fails + 1 where user_id = p_user;
  return 'wrong_pin';
end $$;

create function katib.fail(p text) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', false, 'error', p)
$$;
create function katib.ok() returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', true)
$$;

create function katib.queue_sms(p_actor uuid, p_phone text, p_body text) returns void language plpgsql set search_path = '' as $$
declare v_url text;
begin
  if (select value from katib.settings where key = 'sms_enabled') is distinct from 'true' then return; end if;
  -- سقوف يومية تمنع الإزعاج واستنزاف الرصيد.
  if (select count(*) from katib.sms_outbox where actor = p_actor and created_at > now() - interval '1 day') >= 200 then return; end if;
  if (select count(*) from katib.sms_outbox where phone = p_phone and created_at > now() - interval '1 day') >= 40 then return; end if;
  if not exists (select 1 from katib.profiles where phone = p_phone)
     and (select count(*) from katib.sms_outbox where phone = p_phone and created_at > now() - interval '1 day') >= 3 then return; end if;
  select value into v_url from katib.settings where key = 'site_url';
  insert into katib.sms_outbox (actor, phone, body) values (p_actor, p_phone, 'كاتب: ' || p_body || coalesce(E'\n' || v_url, ''));
end $$;

create function katib.emit(p_kind text, p_actor uuid, p_audience uuid[], p_other uuid default null, p_amount bigint default null,
  p_days int default null, p_debt uuid default null, p_qatta uuid default null) returns void language plpgsql set search_path = '' as $$
declare u uuid; v_actor text; v_amt text := katib.sar(p_amount) || ' ر.س'; v_q text; v_body text;
begin
  insert into katib.events (kind, actor, other, audience, amount, days, debt_id, qatta_id)
  values (p_kind, p_actor, p_other, (select array_agg(distinct x) from unnest(p_audience || p_actor) x where x is not null),
          p_amount, p_days, p_debt, p_qatta);
  select name into v_q from katib.qattas where id = p_qatta;
  for u in select distinct x from unnest(p_audience) x where x is not null and x <> p_actor loop
    v_actor := katib.label(u, p_actor);
    v_body := case p_kind
      when 'person_invite' then v_actor || ' يطلب إضافتك'
      when 'person_accept' then v_actor || ' قبل إضافتك'
      when 'debt_request' then v_actor || ' يطلب منك ديناً ' || v_amt
      when 'debt_accept' then v_actor || ' قبل طلب الدين ' || v_amt
      when 'debt_reject' then v_actor || ' رفض طلب الدين ' || v_amt
      when 'debt_extend' then v_actor || ' مدّد مهلة دينك ' || p_days || ' يوم'
      when 'pay' then v_actor || ' سجّل سداد ' || v_amt || ' بانتظار تأكيدك'
      when 'pay_confirm' then v_actor || ' أكّد استلام ' || v_amt
      when 'pay_reject' then v_actor || ' لم يؤكد استلام ' || v_amt
      when 'qatta_invite' then v_actor || ' يدعوك إلى قطة ' || v_q
      when 'qatta_join' then v_actor || ' انضم إلى قطة ' || v_q
      when 'entry' then 'تسجيلة ' || v_amt || ' في قطة ' || v_q
      when 'entry_void' then 'أُلغيت تسجيلة ' || v_amt || ' في قطة ' || v_q
      when 'settle' then v_actor || ' حوّل لك ' || v_amt || ' في قطة ' || v_q || ' بانتظار تأكيدك'
      when 'settle_confirm' then v_actor || ' أكّد استلام ' || v_amt || ' في قطة ' || v_q
      when 'settle_reject' then v_actor || ' لم يؤكد استلام ' || v_amt || ' في قطة ' || v_q
    end;
    if v_body is not null then
      perform katib.queue_sms(p_actor, (select phone from katib.profiles where id = u), v_body);
    end if;
  end loop;
end $$;

create function katib.wake_sms_worker() returns trigger language plpgsql set search_path = '' as $$
declare v_url text; v_secret text;
begin
  select value into v_url from katib.settings where key = 'sms_worker_url';
  select value into v_secret from katib.settings where key = 'sms_worker_secret';
  if v_url is not null and v_secret is not null and to_regnamespace('net') is not null then
    execute 'select net.http_post(url := $1, headers := $2, body := $3)'
      using v_url, jsonb_build_object('Content-Type', 'application/json', 'x-katib-secret', v_secret), '{}'::jsonb;
  end if;
  return null;
exception when others then
  return null; -- تعذّر الإرسال لا يجوز أن يُفشل تسجيل العملية نفسها
end $$;
create trigger sms_queued after insert on katib.sms_outbox for each statement execute function katib.wake_sms_worker();

create function katib.net(p_qatta uuid) returns table (user_id uuid, paid bigint, share bigint, net bigint) language sql stable set search_path = '' as $$
  with e as (select * from katib.entries where qatta_id = p_qatta and voided_at is null),
  p as (select payer u, sum(amount) a from e group by 1),
  s as (select sh.user_id u, sum(sh.amount) a from katib.shares sh join e on e.id = sh.entry_id group by 1),
  o as (select sender u, sum(amount) a from katib.settlements where qatta_id = p_qatta and status = 'confirmed' group by 1),
  i as (select receiver u, sum(amount) a from katib.settlements where qatta_id = p_qatta and status = 'confirmed' group by 1)
  select m.user_id, coalesce(p.a, 0)::bigint, coalesce(s.a, 0)::bigint,
         (coalesce(p.a, 0) - coalesce(s.a, 0) + coalesce(o.a, 0) - coalesce(i.a, 0))::bigint
  from katib.qatta_members m
  left join p on p.u = m.user_id left join s on s.u = m.user_id
  left join o on o.u = m.user_id left join i on i.u = m.user_id
  where m.qatta_id = p_qatta and m.user_id is not null and m.status in ('active', 'left')
$$;

create function katib.active_members(p_qatta uuid) returns uuid[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(user_id), '{}') from katib.qatta_members where qatta_id = p_qatta and status = 'active'
$$;

-- يقفل القطة ويتحقق أن المستخدم عضو فعّال فيها.
create function katib.lock_qatta(p_qatta uuid, p_user uuid) returns katib.qattas language plpgsql set search_path = '' as $$
declare q katib.qattas;
begin
  select * into q from katib.qattas where id = p_qatta for update;
  if not found or not p_user = any (katib.active_members(p_qatta)) then raise exception 'not_found'; end if;
  return q;
end $$;

create function katib.add_member(p_actor uuid, p_qatta uuid, p_phone text, p_can boolean) returns void language plpgsql set search_path = '' as $$
declare v_phone text := katib.norm_phone(p_phone); v_user uuid; m katib.qatta_members;
begin
  select id into v_user from katib.profiles where phone = v_phone;
  select * into m from katib.qatta_members where qatta_id = p_qatta and phone = v_phone;
  if m.status in ('active', 'invited') then return; end if;
  if (select count(*) from katib.qatta_members where qatta_id = p_qatta and status in ('active', 'invited')) >= 50 then raise exception 'too_many_members'; end if;
  if (select count(*) from katib.qatta_members qm join katib.qattas q on q.id = qm.qatta_id
      where q.owner = p_actor and qm.created_at > now() - interval '1 day') >= 100 then raise exception 'too_many_invites'; end if;
  insert into katib.qatta_members (qatta_id, user_id, phone, can_record) values (p_qatta, v_user, v_phone, coalesce(p_can, false))
  on conflict (qatta_id, phone) do update set status = 'invited', user_id = excluded.user_id, can_record = excluded.can_record, created_at = now();
  if v_user is not null then
    perform katib.emit('qatta_invite', p_actor, array[v_user], p_other => v_user, p_qatta => p_qatta);
  else
    perform katib.queue_sms(p_actor, v_phone, katib.label(p_actor, p_actor) || ' يدعوك إلى قطة ' || (select name from katib.qattas where id = p_qatta));
  end if;
end $$;

-- ───────────── الحساب ─────────────
create function public.kt_save_profile(p_first text, p_last text, p_bank_account text default null, p_bank_name text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := auth.uid(); v_phone text; v_acc text; v_bank text;
begin
  if v is null then raise exception 'no_session'; end if;
  select phone into v_phone from auth.users where id = v;  -- الرقم الموثّق فقط، لا يُقبل من المتصفح
  v_phone := katib.norm_phone(v_phone);
  v_acc := upper(regexp_replace(coalesce(p_bank_account, ''), '[\s-]', '', 'g'));
  v_acc := nullif(translate(v_acc, '٠١٢٣٤٥٦٧٨٩', '0123456789'), '');
  if v_acc is not null and v_acc !~ '^(SA[0-9]{22}|[0-9]{6,24})$' then raise exception 'invalid_bank_account'; end if;
  v_bank := katib.clean(p_bank_name, 40);
  insert into katib.profiles (id, phone, first_name, last_name, bank_account, bank_name)
  values (v, v_phone, katib.clean_name(p_first, 20), katib.clean_name(p_last, 20), v_acc, v_bank)
  on conflict (id) do update set first_name = excluded.first_name, last_name = excluded.last_name,
    bank_account = excluded.bank_account, bank_name = excluded.bank_name;
  -- ربط الدعوات التي أُرسلت إلى هذا الرقم قبل التسجيل
  update katib.people set addressee = v where phone = v_phone and addressee is null and requester <> v;
  update katib.qatta_members set user_id = v where phone = v_phone and user_id is null;
  return katib.ok();
end $$;

create function public.kt_set_pin(p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); v_otp bigint;
begin
  if p_pin !~ '^[0-9]{4}$' or p_pin is null then raise exception 'invalid_pin_format'; end if;
  if p_pin ~ '^(.)\1{3}$' or p_pin in ('1234', '4321', '0123') then raise exception 'weak_pin'; end if;
  if exists (select 1 from katib.pins where user_id = v) then
    -- إعادة التعيين مسموحة فقط خلال ١٥ دقيقة من التحقق من الجوال
    select max((a ->> 'timestamp')::bigint) into v_otp
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a where a ->> 'method' = 'otp';
    if v_otp is null or v_otp < extract(epoch from now()) - 900 then raise exception 'reauth_needed'; end if;
  end if;
  insert into katib.pins (user_id, hash) values (v, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)))
  on conflict (user_id) do update set hash = excluded.hash, fails = 0, locked_until = null;
  return katib.ok();
end $$;

create function public.kt_check_pin(p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare e text := katib.pin_error(katib.me(), p_pin);
begin
  if e is not null then return katib.fail(e); end if;
  return katib.ok();
end $$;

-- ───────────── الأشخاص ─────────────
create function public.kt_invite_person(p_phone text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); v_phone text := katib.norm_phone(p_phone); v_user uuid; r katib.people;
begin
  if v_phone = (select phone from katib.profiles where id = v) then raise exception 'cannot_invite_self'; end if;
  perform 1 from katib.profiles where id = v for update;
  if (select count(*) from katib.people where requester = v and created_at > now() - interval '1 day') >= 30 then raise exception 'too_many_invites'; end if;
  select id into v_user from katib.profiles where phone = v_phone;
  if v_user is not null then
    select * into r from katib.people where requester = v_user and addressee = v and status in ('pending', 'accepted');
    if r.status = 'accepted' then raise exception 'already_added'; end if;
    if r.status = 'pending' then return public.kt_respond_person(r.id, true); end if;
  end if;
  select * into r from katib.people where requester = v and phone = v_phone;
  if r.status = 'accepted' then raise exception 'already_added'; end if;
  if r.status = 'pending' then raise exception 'already_invited'; end if;
  insert into katib.people (requester, addressee, phone) values (v, v_user, v_phone)
  on conflict (requester, phone) do update set status = 'pending', addressee = excluded.addressee, created_at = now();
  if v_user is not null then perform katib.emit('person_invite', v, array[v_user], p_other => v_user);
  else perform katib.queue_sms(v, v_phone, katib.label(v, v) || ' يدعوك لتسجيل الديون معه في كاتب'); end if;
  return katib.ok();
end $$;

create function public.kt_respond_person(p_id uuid, p_accept boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); r katib.people;
begin
  update katib.people set status = case when p_accept then 'accepted' else 'declined' end
  where id = p_id and addressee = v and status = 'pending' returning * into r;
  if not found then raise exception 'not_found'; end if;
  if p_accept then perform katib.emit('person_accept', v, array[r.requester], p_other => r.requester); end if;
  return katib.ok();
end $$;

create function public.kt_set_alias(p_person uuid, p_alias text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  if not exists (select 1 from katib.people where status = 'accepted' and ((requester = v and addressee = p_person) or (addressee = v and requester = p_person)))
    then raise exception 'not_found'; end if;
  if katib.clean(p_alias, 30) is null then delete from katib.aliases where owner = v and person = p_person;
  else insert into katib.aliases values (v, p_person, katib.clean_name(p_alias, 30))
    on conflict (owner, person) do update set alias = excluded.alias; end if;
  return katib.ok();
end $$;

-- ───────────── الديون ─────────────
create function public.kt_request_debt(p_id uuid, p_creditor uuid, p_amount bigint, p_days int, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  if exists (select 1 from katib.debts where id = p_id and debtor = v) then return katib.ok(); end if;
  if p_amount is null or p_amount not between 1 and 100000000 then raise exception 'invalid_amount'; end if;
  if p_days is null or p_days not between 1 and 3650 then raise exception 'invalid_days'; end if;
  if not exists (select 1 from katib.people where status = 'accepted' and ((requester = v and addressee = p_creditor) or (addressee = v and requester = p_creditor)))
    then raise exception 'not_friends'; end if;
  if (select count(*) from katib.debts where debtor = v and created_at > now() - interval '1 day') >= 50 then raise exception 'too_many_requests'; end if;
  insert into katib.debts (id, debtor, creditor, amount, term_days, note) values (p_id, v, p_creditor, p_amount, p_days, katib.clean(p_note, 60));
  perform katib.emit('debt_request', v, array[p_creditor], p_creditor, p_amount, p_days, p_id);
  return katib.ok();
end $$;

create function public.kt_respond_debt(p_debt uuid, p_accept boolean, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); d katib.debts; e text;
begin
  select * into d from katib.debts where id = p_debt and creditor = v and status = 'pending' for update;
  if not found then raise exception 'not_found'; end if;
  e := katib.pin_error(v, p_pin);
  if e is not null then return katib.fail(e); end if;
  update katib.debts set status = case when p_accept then 'active' else 'rejected' end,
    due_at = case when p_accept then now() + make_interval(days => d.term_days) end where id = p_debt;
  perform katib.emit(case when p_accept then 'debt_accept' else 'debt_reject' end, v, array[d.debtor], d.debtor, d.amount, null, d.id);
  return katib.ok();
end $$;

create function public.kt_cancel_debt(p_debt uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); d katib.debts;
begin
  update katib.debts set status = 'cancelled' where id = p_debt and debtor = v and status = 'pending' returning * into d;
  if not found then raise exception 'not_found'; end if;
  perform katib.emit('debt_cancel', v, array[d.creditor], d.creditor, d.amount, null, d.id);
  return katib.ok();
end $$;

create function public.kt_pay_debt(p_id uuid, p_debt uuid, p_amount bigint, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); d katib.debts; e text;
begin
  select * into d from katib.debts where id = p_debt and debtor = v for update;
  if not found then raise exception 'not_found'; end if;
  if exists (select 1 from katib.payments where id = p_id and debt_id = p_debt) then return katib.ok(); end if;
  if d.status <> 'active' then raise exception 'not_found'; end if;
  if p_amount is null or p_amount < 1 or p_amount > d.amount - d.paid -
     (select coalesce(sum(amount), 0) from katib.payments where debt_id = p_debt and status = 'pending') then raise exception 'invalid_amount'; end if;
  e := katib.pin_error(v, p_pin);
  if e is not null then return katib.fail(e); end if;
  insert into katib.payments (id, debt_id, amount) values (p_id, p_debt, p_amount);
  perform katib.emit('pay', v, array[d.creditor], d.creditor, p_amount, null, d.id);
  return katib.ok();
end $$;

create function public.kt_respond_payment(p_payment uuid, p_accept boolean, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); d katib.debts; p katib.payments; e text;
begin
  select x.* into d from katib.debts x join katib.payments y on y.debt_id = x.id where y.id = p_payment and x.creditor = v for update of x;
  if not found then raise exception 'not_found'; end if;
  select * into p from katib.payments where id = p_payment and status = 'pending' for update;
  if not found then raise exception 'not_found'; end if;
  e := katib.pin_error(v, p_pin);
  if e is not null then return katib.fail(e); end if;
  update katib.payments set status = case when p_accept then 'confirmed' else 'rejected' end where id = p_payment;
  if p_accept then
    update katib.debts set paid = d.paid + p.amount, status = case when d.paid + p.amount = d.amount then 'settled' else 'active' end where id = d.id;
  end if;
  perform katib.emit(case when p_accept then 'pay_confirm' else 'pay_reject' end, v, array[d.debtor], d.debtor, p.amount, null, d.id);
  return katib.ok();
end $$;

create function public.kt_extend_debt(p_debt uuid, p_days int, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); d katib.debts; e text;
begin
  if p_days is null or p_days not between 1 and 3650 then raise exception 'invalid_days'; end if;
  select * into d from katib.debts where id = p_debt and creditor = v and status = 'active' for update;
  if not found then raise exception 'not_found'; end if;
  e := katib.pin_error(v, p_pin);
  if e is not null then return katib.fail(e); end if;
  update katib.debts set due_at = due_at + make_interval(days => p_days) where id = p_debt;
  perform katib.emit('debt_extend', v, array[d.debtor], d.debtor, null, p_days, d.id);
  return katib.ok();
end $$;

-- ───────────── القَطة ─────────────
create function public.kt_create_qatta(p_id uuid, p_name text, p_mode text, p_invites jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); v_phone text; i jsonb;
begin
  if exists (select 1 from katib.qattas where id = p_id and owner = v) then return katib.ok(); end if;
  if p_mode is null or p_mode not in ('all', 'selected') then raise exception 'invalid_mode'; end if;
  if (select count(*) from katib.qattas where owner = v and created_at > now() - interval '1 day') >= 20 then raise exception 'too_many_requests'; end if;
  select phone into v_phone from katib.profiles where id = v;
  insert into katib.qattas (id, name, owner, record_mode) values (p_id, katib.clean_name(p_name, 30), v, p_mode);
  insert into katib.qatta_members (qatta_id, user_id, phone, status, can_record) values (p_id, v, v_phone, 'active', true);
  perform katib.emit('qatta_create', v, array[v], p_qatta => p_id);
  for i in select * from jsonb_array_elements(coalesce(p_invites, '[]'::jsonb)) loop
    perform katib.add_member(v, p_id, i ->> 'phone', (i ->> 'can_record')::boolean);
  end loop;
  return katib.ok();
end $$;

create function public.kt_invite_qatta(p_qatta uuid, p_invites jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); q katib.qattas := katib.lock_qatta(p_qatta, v); i jsonb;
begin
  if q.owner <> v then raise exception 'not_allowed'; end if;
  if q.closed then raise exception 'qatta_closed'; end if;
  for i in select * from jsonb_array_elements(coalesce(p_invites, '[]'::jsonb)) loop
    perform katib.add_member(v, p_qatta, i ->> 'phone', (i ->> 'can_record')::boolean);
  end loop;
  return katib.ok();
end $$;

create function public.kt_respond_qatta(p_qatta uuid, p_accept boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  perform 1 from katib.qattas where id = p_qatta for update;
  update katib.qatta_members set status = case when p_accept then 'active' else 'declined' end
  where qatta_id = p_qatta and user_id = v and status = 'invited';
  if not found then raise exception 'not_found'; end if;
  if p_accept then perform katib.emit('qatta_join', v, array[(select owner from katib.qattas where id = p_qatta)], p_qatta => p_qatta); end if;
  return katib.ok();
end $$;

create function public.kt_update_qatta(p_qatta uuid, p_name text, p_mode text, p_recorders uuid[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); q katib.qattas := katib.lock_qatta(p_qatta, v);
begin
  if q.owner <> v then raise exception 'not_allowed'; end if;
  if p_mode is null or p_mode not in ('all', 'selected') then raise exception 'invalid_mode'; end if;
  update katib.qattas set name = katib.clean_name(p_name, 30), record_mode = p_mode where id = p_qatta;
  update katib.qatta_members set can_record = (user_id is not distinct from v or id = any (coalesce(p_recorders, '{}'))) where qatta_id = p_qatta;
  return katib.ok();
end $$;

-- المنشئ يسحب دعوة لم تُقبل، أو يخرج عضواً رصيده صفر. والعضو يخرج نفسه إذا كان رصيده صفراً.
create function public.kt_remove_member(p_member uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); m katib.qatta_members; q katib.qattas;
begin
  select * into m from katib.qatta_members where id = p_member;
  if not found then raise exception 'not_found'; end if;
  q := katib.lock_qatta(m.qatta_id, v);
  select * into m from katib.qatta_members where id = p_member;
  if m.user_id = q.owner or m.status not in ('active', 'invited') then raise exception 'not_allowed'; end if;
  if q.owner <> v and m.user_id is distinct from v then raise exception 'not_allowed'; end if;
  if m.status = 'active' then
    if (select n.net from katib.net(q.id) n where n.user_id = m.user_id) <> 0
       or exists (select 1 from katib.settlements where qatta_id = q.id and status = 'pending' and m.user_id in (sender, receiver))
      then raise exception 'balance_not_zero'; end if;
    perform katib.emit('qatta_leave', v, katib.active_members(q.id), m.user_id, p_qatta => q.id);
  end if;
  update katib.qatta_members set status = case when m.status = 'invited' then 'removed' else 'left' end where id = p_member;
  return katib.ok();
end $$;

create function public.kt_close_qatta(p_qatta uuid, p_closed boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); q katib.qattas := katib.lock_qatta(p_qatta, v);
begin
  if q.owner <> v then raise exception 'not_allowed'; end if;
  if q.closed is not distinct from p_closed or p_closed is null then return katib.ok(); end if;
  update katib.qattas set closed = p_closed where id = p_qatta;
  perform katib.emit(case when p_closed then 'qatta_close' else 'qatta_open' end, v, katib.active_members(p_qatta), p_qatta => p_qatta);
  return katib.ok();
end $$;

create function public.kt_add_entry(p_id uuid, p_qatta uuid, p_amount bigint, p_payer uuid, p_split uuid[], p_icon text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); q katib.qattas := katib.lock_qatta(p_qatta, v); v_active uuid[]; v_split uuid[]; n int; v_reason text;
begin
  if exists (select 1 from katib.entries where id = p_id and recorder = v) then return katib.ok(); end if;
  if q.closed then raise exception 'qatta_closed'; end if;
  if q.record_mode <> 'all' and not exists (select 1 from katib.qatta_members where qatta_id = p_qatta and user_id = v and can_record)
    then raise exception 'not_allowed'; end if;
  if p_amount is null or p_amount not between 1 and 100000000 then raise exception 'invalid_amount'; end if;
  v_active := katib.active_members(p_qatta);
  select array_agg(distinct x order by x) into v_split from unnest(p_split) x;
  n := coalesce(array_length(v_split, 1), 0);
  if n = 0 or not v_split <@ v_active then raise exception 'invalid_split'; end if;
  if p_payer is null or not p_payer = any (v_active) then raise exception 'invalid_payer'; end if;
  v_reason := katib.clean(p_reason, 60);
  if p_icon is not null and p_icon !~ '^[a-z]{2,12}$' then raise exception 'invalid_reason'; end if;
  if p_icon is null and v_reason is null then raise exception 'reason_needed'; end if;
  insert into katib.entries (id, qatta_id, amount, payer, recorder, icon, reason) values (p_id, p_qatta, p_amount, p_payer, v, p_icon, v_reason);
  -- الهللات الباقية من القسمة توزَّع واحدة واحدة، فمجموع الأنصبة يساوي المبلغ تماماً
  insert into katib.shares (entry_id, user_id, amount)
  select p_id, x, p_amount / n + case when o <= p_amount % n then 1 else 0 end from unnest(v_split) with ordinality t (x, o);
  perform katib.emit('entry', v, v_active, p_payer, p_amount, p_qatta => p_qatta);
  return katib.ok();
end $$;

create function public.kt_void_entry(p_entry uuid, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); x katib.entries; q katib.qattas; e text;
begin
  select * into x from katib.entries where id = p_entry;
  if not found then raise exception 'not_found'; end if;
  q := katib.lock_qatta(x.qatta_id, v);
  if v not in (x.recorder, q.owner) then raise exception 'not_allowed'; end if;
  e := katib.pin_error(v, p_pin);
  if e is not null then return katib.fail(e); end if;
  update katib.entries set voided_by = v, voided_at = now() where id = p_entry and voided_at is null;
  if not found then raise exception 'not_found'; end if;
  perform katib.emit('entry_void', v, katib.active_members(q.id), x.payer, x.amount, p_qatta => q.id);
  return katib.ok();
end $$;

create function public.kt_settle(p_id uuid, p_qatta uuid, p_to uuid, p_amount bigint, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); q katib.qattas := katib.lock_qatta(p_qatta, v); v_net bigint; v_to bigint; e text;
begin
  if exists (select 1 from katib.settlements where id = p_id and sender = v) then return katib.ok(); end if;
  if p_to is null or p_to = v or not p_to = any (katib.active_members(p_qatta)) then raise exception 'not_found'; end if;
  select net into v_net from katib.net(p_qatta) where user_id = v;
  select net into v_to from katib.net(p_qatta) where user_id = p_to;
  v_net := v_net + (select coalesce(sum(amount), 0) from katib.settlements where qatta_id = p_qatta and sender = v and status = 'pending');
  v_to := v_to - (select coalesce(sum(amount), 0) from katib.settlements where qatta_id = p_qatta and receiver = p_to and status = 'pending');
  if p_amount is null or p_amount < 1 or p_amount > -v_net or p_amount > v_to then raise exception 'invalid_amount'; end if;
  e := katib.pin_error(v, p_pin);
  if e is not null then return katib.fail(e); end if;
  insert into katib.settlements (id, qatta_id, sender, receiver, amount) values (p_id, p_qatta, v, p_to, p_amount);
  perform katib.emit('settle', v, array[p_to], p_to, p_amount, p_qatta => p_qatta);
  return katib.ok();
end $$;

create function public.kt_respond_settlement(p_id uuid, p_accept boolean, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); s katib.settlements; q katib.qattas; e text;
begin
  select * into s from katib.settlements where id = p_id and receiver = v;
  if not found then raise exception 'not_found'; end if;
  q := katib.lock_qatta(s.qatta_id, v);
  e := katib.pin_error(v, p_pin);
  if e is not null then return katib.fail(e); end if;
  update katib.settlements set status = case when p_accept then 'confirmed' else 'rejected' end where id = p_id and status = 'pending';
  if not found then raise exception 'not_found'; end if;
  perform katib.emit(case when p_accept then 'settle_confirm' else 'settle_reject' end, v, array[s.sender], s.sender, s.amount, p_qatta => q.id);
  return katib.ok();
end $$;

-- ───────────── القراءة ─────────────
create function public.kt_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := auth.uid(); p katib.profiles;
begin
  if v is null then raise exception 'no_session'; end if;
  select * into p from katib.profiles where id = v;
  if not found then return jsonb_build_object('me', null); end if;
  return jsonb_build_object(
    'me', jsonb_build_object('id', v, 'phone', p.phone, 'first', p.first_name, 'last', p.last_name, 'bank_account', p.bank_account,
      'bank_name', p.bank_name, 'has_pin', exists (select 1 from katib.pins where user_id = v), 'read_event', p.read_event),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'user', case when x.show then x.o end, 'phone', case when x.incoming then rp.phone else x.phone end,
        'name', case when x.show then katib.label(v, x.o) end, 'status', x.status, 'incoming', x.incoming,
        'bank_account', case when x.status = 'accepted' then rp.bank_account end, 'bank_name', case when x.status = 'accepted' then rp.bank_name end) order by x.created_at), '[]')
      from (select f.*, f.requester <> v as incoming, case when f.requester = v then f.addressee else f.requester end as o,
              (f.status = 'accepted' or f.requester <> v) as show
            from katib.people f where (f.requester = v or f.addressee = v) and f.status <> 'declined') x
      left join katib.profiles rp on rp.id = x.o),
    'debts', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'mine', d.debtor = v, 'user', o.id, 'name', katib.label(v, o.id), 'amount', d.amount,
        'paid', d.paid, 'days', d.term_days, 'due', d.due_at, 'note', d.note, 'status', d.status, 'at', d.created_at,
        'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'amount', y.amount, 'status', y.status, 'at', y.created_at) order by y.created_at), '[]')
                     from katib.payments y where y.debt_id = d.id)) order by d.created_at desc), '[]')
      from katib.debts d join katib.profiles o on o.id = case when d.debtor = v then d.creditor else d.debtor end
      where (d.debtor = v or d.creditor = v) and (d.status in ('pending', 'active') or d.created_at > now() - interval '1 year')),
    'qattas', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'owner', q.owner, 'owner_name', katib.label(v, q.owner), 'closed', q.closed,
        'invited', m.status = 'invited', 'members', (select count(*) from katib.qatta_members z where z.qatta_id = q.id and z.status = 'active'),
        'can_record', not q.closed and m.status = 'active' and (q.record_mode = 'all' or m.can_record),
        'net', case when m.status = 'active' then (select n.net from katib.net(q.id) n where n.user_id = v) end,
        'total', case when m.status = 'active' then (select coalesce(sum(amount), 0) from katib.entries where qatta_id = q.id and voided_at is null) end,
        'to_confirm', case when m.status = 'active' then (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', katib.label(v, s.sender), 'amount', s.amount)), '[]')
                       from katib.settlements s where s.qatta_id = q.id and s.receiver = v and s.status = 'pending') end)
        order by q.closed, q.created_at desc), '[]')
      from katib.qatta_members m join katib.qattas q on q.id = m.qatta_id where m.user_id = v and m.status in ('active', 'invited')),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'actor', e.actor, 'actor_name', katib.label(v, e.actor), 'other', e.other,
        'other_name', katib.label(v, e.other), 'amount', e.amount, 'days', e.days, 'debt', e.debt_id, 'qatta', e.qatta_id,
        'qatta_name', (select name from katib.qattas where id = e.qatta_id), 'at', e.created_at) order by e.id desc), '[]')
      from (select * from katib.events where audience @> array[v] order by id desc limit 200) e)
  );
end $$;

create function public.kt_qatta(p_qatta uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := katib.me(); q katib.qattas;
begin
  select * into q from katib.qattas where id = p_qatta;
  if not found or not v = any (katib.active_members(p_qatta)) then raise exception 'not_found'; end if;
  return jsonb_build_object('id', q.id, 'name', q.name, 'owner', q.owner, 'mode', q.record_mode, 'closed', q.closed, 'at', q.created_at,
    'can_record', not q.closed and (q.record_mode = 'all' or (select can_record from katib.qatta_members where qatta_id = q.id and user_id = v)),
    'members', (select jsonb_agg(jsonb_build_object('id', m.id, 'user', case when m.status <> 'invited' then m.user_id end,
        'name', case when m.status <> 'invited' or exists (select 1 from katib.people f where f.status = 'accepted'
                  and ((f.requester = v and f.addressee = m.user_id) or (f.addressee = v and f.requester = m.user_id))) then katib.label(v, m.user_id) end,
        'phone', case when m.status <> 'invited' or v = q.owner then m.phone end,
        'status', m.status, 'can_record', m.can_record, 'paid', coalesce(n.paid, 0), 'share', coalesce(n.share, 0), 'net', coalesce(n.net, 0),
        'bank_account', case when m.status = 'active' then pr.bank_account end, 'bank_name', case when m.status = 'active' then pr.bank_name end)
        order by m.user_id is distinct from v, m.created_at)
      from katib.qatta_members m left join katib.net(q.id) n on n.user_id = m.user_id left join katib.profiles pr on pr.id = m.user_id
      where m.qatta_id = q.id and m.status in ('active', 'invited', 'left')),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'amount', x.amount, 'payer', x.payer, 'payer_name', katib.label(v, x.payer),
        'recorder', x.recorder, 'recorder_name', katib.label(v, x.recorder), 'icon', x.icon, 'reason', x.reason, 'voided', x.voided_at is not null,
        'voided_by', x.voided_by, 'voided_name', katib.label(v, x.voided_by), 'at', x.created_at,
        'shares', (select jsonb_agg(jsonb_build_object('user', s.user_id, 'name', katib.label(v, s.user_id), 'amount', s.amount)) from katib.shares s where s.entry_id = x.id))
        order by x.created_at desc), '[]') from katib.entries x where x.qatta_id = q.id),
    'settlements', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'from', s.sender, 'from_name', katib.label(v, s.sender), 'to', s.receiver,
        'to_name', katib.label(v, s.receiver), 'amount', s.amount, 'status', s.status, 'at', s.created_at) order by s.created_at desc), '[]')
      from katib.settlements s where s.qatta_id = q.id));
end $$;

create function public.kt_mark_read(p_event bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update katib.profiles set read_event = greatest(read_event, least(p_event, (select coalesce(max(id), 0) from katib.events))) where id = katib.me();
  return katib.ok();
end $$;

-- ───────────── مرسل الرسائل (للخادم فقط) ─────────────
create function public.kt_sms_claim(p_limit int default 20) returns table (id bigint, phone text, body text) language sql security definer set search_path = '' as $$
  update katib.sms_outbox o set status = 'sending', attempts = attempts + 1, claimed_at = now()
  where o.id in (select x.id from katib.sms_outbox x
    where x.attempts < 3 and x.created_at > now() - interval '6 hours'
      and (x.status = 'queued' or (x.status = 'sending' and x.claimed_at < now() - interval '5 minutes'))
    order by x.id limit p_limit for update skip locked)
  returning o.id, o.phone, o.body
$$;
create function public.kt_sms_done(p_id bigint, p_error text default null) returns void language sql security definer set search_path = '' as $$
  update katib.sms_outbox set error = left(p_error, 300),
    status = case when p_error is null then 'sent' when attempts >= 3 then 'failed' else 'queued' end where id = p_id
$$;

-- ───────────── الصلاحيات ─────────────
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'katib' or (n.nspname = 'public' and p.proname like 'kt\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' and f.proname like 'kt\_sms\_%' then execute format('grant execute on function %s to service_role', f.sig);
    elsif f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
revoke all on all tables in schema katib from public, anon, authenticated;
