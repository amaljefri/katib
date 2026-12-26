begin;
-- الدخول ببريد Google، والإضافة بمعرّف يختاره المستخدم بدل رقم الجوال. تُلغى رسائل SMS.
-- يُطبَّق على قاعدة لا حسابات فيها.
do $$ begin
  if exists (select 1 from katib.profiles) then raise exception 'profiles_not_empty'; end if;
end $$;

drop function public.kt_sms_claim(int);
drop function public.kt_sms_done(bigint, text);
drop table katib.sms_outbox;
drop table katib.settings;
drop function katib.wake_sms_worker();
drop function katib.queue_sms(uuid, text, text);
drop function public.kt_save_profile(text, text, text, text);

alter table katib.profiles drop column phone;
alter table katib.profiles add column username text not null unique check (username ~ '^[!-~]{3,30}$' and username = lower(username));
alter table katib.profiles add column email text not null;

alter table katib.profiles add column login_fails int not null default 0;
alter table katib.profiles add column login_locked_until timestamptz;

alter table katib.people drop column phone;
alter table katib.people alter column addressee set not null;
alter table katib.people add unique (requester, addressee);

alter table katib.qatta_members drop column phone;
alter table katib.qatta_members alter column user_id set not null;
alter table katib.qatta_members add unique (qatta_id, user_id);

drop function katib.norm_phone(text);

create function katib.find(p_username text) returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid;
begin
  select id into v from katib.profiles where username = lower(btrim(coalesce(p_username, '')));
  if v is null then raise exception 'user_not_found'; end if;
  return v;
end $$;

create or replace function katib.emit(p_kind text, p_actor uuid, p_audience uuid[], p_other uuid default null, p_amount bigint default null,
  p_days int default null, p_debt uuid default null, p_qatta uuid default null) returns void language sql set search_path = '' as $$
  insert into katib.events (kind, actor, other, audience, amount, days, debt_id, qatta_id)
  values (p_kind, p_actor, p_other, (select array_agg(distinct x) from unnest(p_audience || p_actor) x where x is not null),
          p_amount, p_days, p_debt, p_qatta)
$$;

drop function katib.add_member(uuid, uuid, text, boolean);
create function katib.add_member(p_actor uuid, p_qatta uuid, p_username text, p_can boolean) returns void language plpgsql set search_path = '' as $$
declare v_user uuid; m katib.qatta_members;
begin
  v_user := katib.find(p_username);
  select * into m from katib.qatta_members where qatta_id = p_qatta and user_id = v_user;
  if m.status in ('active', 'invited') then return; end if;
  if (select count(*) from katib.qatta_members where qatta_id = p_qatta and status in ('active', 'invited')) >= 50 then raise exception 'too_many_members'; end if;
  if (select count(*) from katib.qatta_members qm join katib.qattas q on q.id = qm.qatta_id
      where q.owner = p_actor and qm.created_at > now() - interval '1 day') >= 100 then raise exception 'too_many_invites'; end if;
  insert into katib.qatta_members (qatta_id, user_id, can_record) values (p_qatta, v_user, coalesce(p_can, false))
  on conflict (qatta_id, user_id) do update set status = 'invited', can_record = excluded.can_record, created_at = now();
  perform katib.emit('qatta_invite', p_actor, array[v_user], p_other => v_user, p_qatta => p_qatta);
end $$;

create function public.kt_save_profile(p_first text, p_last text, p_username text default null, p_bank_account text default null, p_bank_name text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := auth.uid(); v_email text; v_acc text; v_bank text; v_name text; v_first text; v_last text;
begin
  if v is null then raise exception 'no_session'; end if;
  -- البريد من Supabase نفسه، ولا يُقبل من المتصفح
  select email into v_email from auth.users where id = v and email_confirmed_at is not null
    and coalesce(raw_app_meta_data -> 'providers', '[]'::jsonb) ? 'google';
  if v_email is null then raise exception 'google_required'; end if;
  v_acc := upper(regexp_replace(coalesce(p_bank_account, ''), '[\s-]', '', 'g'));
  v_acc := nullif(translate(v_acc, '٠١٢٣٤٥٦٧٨٩', '0123456789'), '');
  if v_acc is not null and v_acc !~ '^(SA[0-9]{22}|[0-9]{6,24})$' then raise exception 'invalid_bank_account'; end if;
  v_bank := katib.clean(p_bank_name, 40);
  v_first := katib.clean_name(p_first, 20);
  v_last := katib.clean_name(p_last, 20);
  update katib.profiles set first_name = v_first, last_name = v_last, bank_account = v_acc, bank_name = v_bank, email = v_email where id = v;
  if found then return katib.ok(); end if;  -- المعرّف يُختار مرة واحدة ولا يتغير
  v_name := lower(btrim(coalesce(p_username, '')));
  if v_name !~ '^[!-~]{3,30}$' then raise exception 'invalid_username'; end if;
  begin
    insert into katib.profiles (id, username, email, first_name, last_name, bank_account, bank_name)
    values (v, v_name, v_email, v_first, v_last, v_acc, v_bank);
  exception when unique_violation then raise exception 'username_taken';
  end;
  return katib.ok();
end $$;

create function public.kt_find_user(p_username text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := katib.me(); u uuid := katib.find(p_username);
begin
  if u = v then raise exception 'cannot_invite_self'; end if;
  return (select jsonb_build_object('username', username, 'name', first_name || ' ' || last_name) from katib.profiles where id = u);
end $$;

create or replace function public.kt_set_pin(p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); v_at bigint;
begin
  if p_pin !~ '^[0-9]{4}$' or p_pin is null then raise exception 'invalid_pin_format'; end if;
  if p_pin ~ '^(.)\1{3}$' or p_pin in ('1234', '4321', '0123') then raise exception 'weak_pin'; end if;
  if exists (select 1 from katib.pins where user_id = v) then
    -- إعادة التعيين مسموحة فقط خلال ١٥ دقيقة من دخول جديد بـ Google أو كلمة المرور أو البصمة
    select max((a ->> 'timestamp')::bigint) into v_at
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a where a ->> 'method' in ('oauth', 'password', 'passkey', 'webauthn');
    if v_at is null or v_at < extract(epoch from now()) - 900 then raise exception 'reauth_needed'; end if;
  end if;
  insert into katib.pins (user_id, hash) values (v, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)))
  on conflict (user_id) do update set hash = excluded.hash, fails = 0, locked_until = null;
  return katib.ok();
end $$;

drop function public.kt_invite_person(text);
create function public.kt_invite_person(p_username text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); v_user uuid; r katib.people;
begin
  v_user := katib.find(p_username);
  if v_user = v then raise exception 'cannot_invite_self'; end if;
  perform 1 from katib.profiles where id = v for update;
  if (select count(*) from katib.people where requester = v and created_at > now() - interval '1 day') >= 30 then raise exception 'too_many_invites'; end if;
  select * into r from katib.people where requester = v_user and addressee = v and status in ('pending', 'accepted');
  if r.status = 'accepted' then raise exception 'already_added'; end if;
  if r.status = 'pending' then return public.kt_respond_person(r.id, true); end if;
  select * into r from katib.people where requester = v and addressee = v_user;
  if r.status = 'accepted' then raise exception 'already_added'; end if;
  if r.status = 'pending' then raise exception 'already_invited'; end if;
  insert into katib.people (requester, addressee) values (v, v_user)
  on conflict (requester, addressee) do update set status = 'pending', created_at = now();
  perform katib.emit('person_invite', v, array[v_user], p_other => v_user);
  return katib.ok();
end $$;

create or replace function public.kt_create_qatta(p_id uuid, p_name text, p_mode text, p_invites jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); i jsonb;
begin
  if exists (select 1 from katib.qattas where id = p_id and owner = v) then return katib.ok(); end if;
  if p_mode is null or p_mode not in ('all', 'selected') then raise exception 'invalid_mode'; end if;
  if (select count(*) from katib.qattas where owner = v and created_at > now() - interval '1 day') >= 20 then raise exception 'too_many_requests'; end if;
  insert into katib.qattas (id, name, owner, record_mode) values (p_id, katib.clean_name(p_name, 30), v, p_mode);
  insert into katib.qatta_members (qatta_id, user_id, status, can_record) values (p_id, v, 'active', true);
  perform katib.emit('qatta_create', v, array[v], p_qatta => p_id);
  for i in select * from jsonb_array_elements(coalesce(p_invites, '[]'::jsonb)) loop
    perform katib.add_member(v, p_id, i ->> 'username', (i ->> 'can_record')::boolean);
  end loop;
  return katib.ok();
end $$;

create or replace function public.kt_invite_qatta(p_qatta uuid, p_invites jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); q katib.qattas := katib.lock_qatta(p_qatta, v); i jsonb;
begin
  if q.owner <> v then raise exception 'not_allowed'; end if;
  if q.closed then raise exception 'qatta_closed'; end if;
  for i in select * from jsonb_array_elements(coalesce(p_invites, '[]'::jsonb)) loop
    perform katib.add_member(v, p_qatta, i ->> 'username', (i ->> 'can_record')::boolean);
  end loop;
  return katib.ok();
end $$;

create or replace function public.kt_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := auth.uid(); p katib.profiles;
begin
  if v is null then raise exception 'no_session'; end if;
  select * into p from katib.profiles where id = v;
  if not found then return jsonb_build_object('me', null); end if;
  return jsonb_build_object(
    'me', jsonb_build_object('id', v, 'username', p.username, 'email', p.email, 'first', p.first_name, 'last', p.last_name, 'bank_account', p.bank_account,
      'bank_name', p.bank_name, 'has_pin', exists (select 1 from katib.pins where user_id = v), 'read_event', p.read_event),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'user', x.o, 'username', rp.username,
        'name', katib.label(v, x.o), 'status', x.status, 'incoming', x.incoming,
        'bank_account', case when x.status = 'accepted' then rp.bank_account end, 'bank_name', case when x.status = 'accepted' then rp.bank_name end) order by x.created_at), '[]')
      from (select f.*, f.requester <> v as incoming, case when f.requester = v then f.addressee else f.requester end as o
            from katib.people f where (f.requester = v or f.addressee = v) and f.status <> 'declined') x
      join katib.profiles rp on rp.id = x.o),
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

create or replace function public.kt_qatta(p_qatta uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := katib.me(); q katib.qattas;
begin
  select * into q from katib.qattas where id = p_qatta;
  if not found or not v = any (katib.active_members(p_qatta)) then raise exception 'not_found'; end if;
  return jsonb_build_object('id', q.id, 'name', q.name, 'owner', q.owner, 'mode', q.record_mode, 'closed', q.closed, 'at', q.created_at,
    'can_record', not q.closed and (q.record_mode = 'all' or (select can_record from katib.qatta_members where qatta_id = q.id and user_id = v)),
    'members', (select jsonb_agg(jsonb_build_object('id', m.id, 'user', case when m.status <> 'invited' then m.user_id end,
        'name', case when m.status <> 'invited' or exists (select 1 from katib.people f where f.status = 'accepted'
                  and ((f.requester = v and f.addressee = m.user_id) or (f.addressee = v and f.requester = m.user_id))) or v = q.owner then katib.label(v, m.user_id) end,
        'username', pr.username,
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

-- الدخول بالمعرّف: يُعاد البريد فقط لمن يعرف كلمة المرور، ثم يُنشئ المتصفح الجلسة به.
create function public.kt_password_login(p_username text, p_password text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  select p.id, p.login_fails, p.login_locked_until, u.email, u.encrypted_password into r
  from katib.profiles p join auth.users u on u.id = p.id
  where p.username = lower(btrim(coalesce(p_username, ''))) for update of p;
  if not found or coalesce(r.encrypted_password, '') = '' then return katib.fail('bad_login'); end if;
  if r.login_locked_until > now() then return katib.fail('locked'); end if;
  if p_password is not null and extensions.crypt(p_password, r.encrypted_password) = r.encrypted_password then
    update katib.profiles set login_fails = 0, login_locked_until = null where id = r.id;
    return jsonb_build_object('ok', true, 'email', r.email);
  end if;
  update katib.profiles set login_fails = case when r.login_fails >= 4 then 0 else r.login_fails + 1 end,
    login_locked_until = case when r.login_fails >= 4 then now() + interval '15 minutes' end where id = r.id;
  return katib.fail(case when r.login_fails >= 4 then 'locked' else 'bad_login' end);
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'katib' or (n.nspname = 'public' and p.proname like 'kt\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
grant execute on function public.kt_password_login(text, text) to anon;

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

commit;
select 'تم' as result;
