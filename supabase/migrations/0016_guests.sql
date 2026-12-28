-- أسماء مؤقتة داخل القَطة: أشخاص بلا حساب، يكتبهم منشئ القَطة، ولا وجود لهم خارجها.
-- تُحفظ أنصبتهم ودفعاتهم في جداول منفصلة، فتبقى جداول الحسابات مرتبطة بأصحاب الحسابات وحدهم.
create table katib.guests (
  id uuid primary key default gen_random_uuid(),
  qatta_id uuid not null references katib.qattas (id),
  name text not null,
  gone boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index on katib.guests (qatta_id, lower(name)) where not gone;
create table katib.guest_shares (
  entry_id uuid not null references katib.entries (id),
  guest_id uuid not null references katib.guests (id),
  amount bigint not null check (amount >= 0),
  primary key (entry_id, guest_id)
);
-- تحويل أحد طرفيه بلا حساب: يُحسب فوراً لأنه لا يوجد من يؤكده.
create table katib.guest_pays (
  id uuid primary key,
  qatta_id uuid not null references katib.qattas (id),
  sender uuid not null,
  receiver uuid not null,
  amount bigint not null check (amount > 0),
  recorder uuid not null references katib.profiles (id),
  voided_by uuid references katib.profiles (id),
  created_at timestamptz not null default now(),
  check (sender <> receiver)
);
create index on katib.guest_pays (qatta_id);
-- الدافع بلا حساب: يبقى payer هو المسجِّل، والدافع الفعلي هنا.
alter table katib.entries add column payer_guest uuid references katib.guests (id);
alter table katib.guests enable row level security;
alter table katib.guest_shares enable row level security;
alter table katib.guest_pays enable row level security;
create trigger guest_shares_locked before update or delete on katib.guest_shares for each row execute function katib.forbid();
create trigger guest_pays_no_delete before delete on katib.guest_pays for each row execute function katib.forbid();
create trigger guest_pays_fixed before update of id, qatta_id, sender, receiver, amount, recorder, created_at on katib.guest_pays for each row execute function katib.forbid();
create trigger entries_guest_fixed before update of payer_guest on katib.entries for each row execute function katib.forbid();

create view katib.all_shares as select entry_id, user_id, amount from katib.shares union all select entry_id, guest_id, amount from katib.guest_shares;
create view katib.all_pays as
  select id, qatta_id, sender, receiver, amount, status, null::uuid as recorder, created_at from katib.settlements
  union all select id, qatta_id, sender, receiver, amount, case when voided_by is null then 'confirmed' else 'voided' end, recorder, created_at from katib.guest_pays;
revoke all on katib.guests, katib.guest_shares, katib.guest_pays, katib.all_shares, katib.all_pays from public, anon, authenticated;

create function katib.active_guests(p_qatta uuid) returns uuid[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(id), '{}') from katib.guests where qatta_id = p_qatta and not gone
$$;

create or replace function katib.label(p_viewer uuid, p_user uuid) returns text language sql stable set search_path = '' as $$
  select coalesce((select alias from katib.aliases where owner = p_viewer and person = p_user),
                  (select first_name || ' ' || last_name from katib.profiles where id = p_user),
                  (select name from katib.guests where id = p_user))
$$;

create or replace function katib.net(p_qatta uuid) returns table (user_id uuid, paid bigint, share bigint, net bigint) language sql stable set search_path = '' as $$
  with e as (select * from katib.entries where qatta_id = p_qatta and voided_at is null),
  p as (select coalesce(payer_guest, payer) u, sum(amount) a from e group by 1),
  s as (select sh.user_id u, sum(sh.amount) a from katib.all_shares sh join e on e.id = sh.entry_id group by 1),
  o as (select sender u, sum(amount) a from katib.all_pays where qatta_id = p_qatta and status = 'confirmed' group by 1),
  i as (select receiver u, sum(amount) a from katib.all_pays where qatta_id = p_qatta and status = 'confirmed' group by 1),
  m as (select user_id u from katib.qatta_members where qatta_id = p_qatta and user_id is not null and status in ('active', 'left')
        union all select id from katib.guests where qatta_id = p_qatta)
  select m.u, coalesce(p.a, 0)::bigint, coalesce(s.a, 0)::bigint, (coalesce(p.a, 0) - coalesce(s.a, 0) + coalesce(o.a, 0) - coalesce(i.a, 0))::bigint
  from m left join p on p.u = m.u left join s on s.u = m.u left join o on o.u = m.u left join i on i.u = m.u
$$;

create function katib.add_guests(p_qatta uuid, p_names text[]) returns void language plpgsql set search_path = '' as $$
declare x text; v_name text;
begin
  foreach x in array coalesce(p_names, '{}') loop
    v_name := katib.clean_name(x, 30);
    if exists (select 1 from katib.guests where qatta_id = p_qatta and not gone and lower(name) = lower(v_name)) then raise exception 'guest_exists'; end if;
    if (select count(*) from katib.guests where qatta_id = p_qatta and not gone)
       + (select count(*) from katib.qatta_members where qatta_id = p_qatta and status in ('active', 'invited')) >= 50 then raise exception 'too_many_members'; end if;
    insert into katib.guests (qatta_id, name) values (p_qatta, v_name);
  end loop;
end $$;

create function public.kt_new_qatta(p_id uuid, p_name text, p_mode text, p_invites jsonb, p_guests text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); r jsonb;
begin
  if exists (select 1 from katib.qattas where id = p_id and owner = v) then return katib.ok(); end if;
  r := public.kt_create_qatta(p_id, p_name, p_mode, p_invites);
  perform katib.add_guests(p_id, p_guests);
  return r;
end $$;

create function public.kt_add_to_qatta(p_qatta uuid, p_invites jsonb, p_guests text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  r := public.kt_invite_qatta(p_qatta, p_invites); -- يتحقق أنه المنشئ وأن القَطة مفتوحة ويقفلها
  perform katib.add_guests(p_qatta, p_guests);
  return r;
end $$;

create function public.kt_remove_guest(p_guest uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); g katib.guests; q katib.qattas;
begin
  select * into g from katib.guests where id = p_guest;
  if not found then raise exception 'not_found'; end if;
  q := katib.lock_qatta(g.qatta_id, v);
  if q.owner <> v then raise exception 'not_allowed'; end if;
  if (select n.net from katib.net(q.id) n where n.user_id = g.id) <> 0 then raise exception 'guest_balance'; end if;
  update katib.guests set gone = true where id = g.id and not gone;
  return katib.ok();
end $$;

-- من يسجّل: المستلم صاحب الحساب يسجّل ما وصله. وإن كان المستلم بلا حساب سجّله المرسل أو منشئ القَطة.
create function public.kt_guest_pay(p_id uuid, p_qatta uuid, p_from uuid, p_to uuid, p_amount bigint, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); q katib.qattas := katib.lock_qatta(p_qatta, v); g uuid[] := katib.active_guests(p_qatta); a uuid[] := katib.active_members(p_qatta); v_from bigint; v_to bigint; e text;
begin
  if exists (select 1 from katib.guest_pays where id = p_id and recorder = v) then return katib.ok(); end if;
  if p_from is null or p_to is null or p_from = p_to or not p_from = any (a || g) or not p_to = any (a || g) or not (p_from = any (g) or p_to = any (g)) then raise exception 'not_found'; end if;
  if (p_to = any (a) and v <> p_to) or (p_to = any (g) and v not in (p_from, q.owner)) then raise exception 'pay_not_yours'; end if;
  select net into v_from from katib.net(p_qatta) where user_id = p_from;
  select net into v_to from katib.net(p_qatta) where user_id = p_to;
  v_from := v_from + (select coalesce(sum(amount), 0) from katib.settlements where qatta_id = p_qatta and sender = p_from and status = 'pending');
  v_to := v_to - (select coalesce(sum(amount), 0) from katib.settlements where qatta_id = p_qatta and receiver = p_to and status = 'pending');
  if p_amount is null or p_amount < 1 or p_amount > -v_from or p_amount > v_to then raise exception 'invalid_amount'; end if;
  e := katib.pin_error(v, p_pin);
  if e is not null then return katib.fail(e); end if;
  insert into katib.guest_pays (id, qatta_id, sender, receiver, amount, recorder) values (p_id, p_qatta, p_from, p_to, p_amount, v);
  perform katib.emit('guest_pay', v, a, p_amount => p_amount, p_qatta => p_qatta);
  return katib.ok();
end $$;

create function public.kt_void_guest_pay(p_id uuid, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); s katib.guest_pays; q katib.qattas; e text;
begin
  select * into s from katib.guest_pays where id = p_id;
  if not found then raise exception 'not_found'; end if;
  q := katib.lock_qatta(s.qatta_id, v);
  if v <> s.recorder then raise exception 'not_allowed'; end if;
  e := katib.pin_error(v, p_pin);
  if e is not null then return katib.fail(e); end if;
  update katib.guest_pays set voided_by = v where id = p_id and voided_by is null;
  if not found then raise exception 'not_found'; end if;
  perform katib.emit('guest_pay_void', v, katib.active_members(q.id), p_amount => s.amount, p_qatta => q.id);
  return katib.ok();
end $$;

-- التسجيلة: الدافع ومن تُحسب عليهم قد يكونون بلا حساب، أما التنبيه فلأصحاب الحسابات.
CREATE OR REPLACE FUNCTION public.kt_add_entry_split(p_id uuid, p_qatta uuid, p_amount bigint, p_payer uuid, p_split uuid[], p_percents integer[], p_icon text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := katib.me(); q katib.qattas := katib.lock_qatta(p_qatta, v); v_active uuid[]; v_guests uuid[] := katib.active_guests(p_qatta); v_payer uuid; v_reason text; n int; v_pct int[]; v_sum bigint; v_auto int; v_fixed bigint; v_left bigint;
begin
  if exists (select 1 from katib.entries where id = p_id and recorder = v) then return katib.ok(); end if;
  if q.closed then raise exception 'qatta_closed'; end if;
  if q.record_mode <> 'all' and not exists (select 1 from katib.qatta_members where qatta_id = p_qatta and user_id = v and can_record)
    then raise exception 'not_allowed'; end if;
  if p_amount is null or p_amount not between 1 and 100000000 then raise exception 'invalid_amount'; end if;
  v_active := katib.active_members(p_qatta);
  n := coalesce(cardinality(p_split), 0);
  if n = 0 or n <> (select count(distinct x) from unnest(p_split) x) or not p_split <@ (v_active || v_guests) then raise exception 'invalid_split'; end if;
  v_pct := coalesce(p_percents, array_fill(null::int, array[n]));
  if cardinality(v_pct) <> n or exists (select 1 from unnest(v_pct) x where x not between 1 and 10000) then raise exception 'invalid_percent'; end if;
  select coalesce(sum(x), 0), count(*) filter (where x is null), coalesce(sum(p_amount * x / 10000), 0) into v_sum, v_auto, v_fixed from unnest(v_pct) x;
  if v_sum > 10000 or (v_auto = 0 and v_sum <> 10000) or (v_auto > 0 and v_sum = 10000) then raise exception 'invalid_percent'; end if;
  if p_payer is null or not p_payer = any (v_active || v_guests) then raise exception 'invalid_payer'; end if;
  v_payer := case when p_payer = any (v_guests) then v else p_payer end;
  v_reason := katib.clean(p_reason, 60);
  if p_icon is not null and p_icon !~ '^[a-z]{2,12}$' then raise exception 'invalid_reason'; end if;
  if p_icon is null and v_reason is null then raise exception 'reason_needed'; end if;
  insert into katib.entries (id, qatta_id, amount, payer, payer_guest, recorder, icon, reason)
  values (p_id, p_qatta, p_amount, v_payer, case when p_payer = any (v_guests) then p_payer end, v, p_icon, v_reason);
  -- الهللات الباقية من القسمة توزَّع واحدة واحدة، فمجموع الأنصبة يساوي المبلغ تماماً
  v_left := p_amount - v_fixed;
  with z as (select u, case
      when v_auto = 0 then p_amount * pct / 10000 + case when o <= v_left then 1 else 0 end
      when pct is not null then p_amount * pct / 10000
      else v_left / v_auto + case when o <= v_left % v_auto then 1 else 0 end end as a
  from (select u, pct, row_number() over (partition by pct is null order by u) as o from unnest(p_split, v_pct) t (u, pct)) x),
  g as (insert into katib.guest_shares (entry_id, guest_id, amount) select p_id, u, a from z where u = any (v_guests))
  insert into katib.shares (entry_id, user_id, amount) select p_id, u, a from z where not u = any (v_guests);
  perform katib.emit('entry', v, v_active, v_payer, p_amount, p_qatta => p_qatta);
  return katib.ok();
end $function$
;

CREATE OR REPLACE FUNCTION public.kt_qatta(p_qatta uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := katib.me(); q katib.qattas;
begin
  select * into q from katib.qattas where id = p_qatta;
  if not found or not v = any (katib.active_members(p_qatta)) then raise exception 'not_found'; end if;
  return jsonb_build_object('id', q.id, 'name', q.name, 'owner', q.owner, 'mode', q.record_mode, 'closed', q.closed, 'at', q.created_at,
    'can_record', not q.closed and (q.record_mode = 'all' or (select can_record from katib.qatta_members where qatta_id = q.id and user_id = v)),
    'members', (select jsonb_agg(z.j order by z.guest, z.mine desc, z.created_at) from (
      select m.user_id is not distinct from v as mine, false as guest, m.created_at, jsonb_build_object('id', m.id, 'user', case when m.status <> 'invited' then m.user_id end,
        'name', case when m.status <> 'invited' or exists (select 1 from katib.people f where f.status = 'accepted'
                  and ((f.requester = v and f.addressee = m.user_id) or (f.addressee = v and f.requester = m.user_id))) or v = q.owner then katib.label(v, m.user_id) end,
        'username', pr.username,
        'status', m.status, 'can_record', m.can_record, 'paid', coalesce(n.paid, 0), 'share', coalesce(n.share, 0), 'net', coalesce(n.net, 0),
        'bank_account', case when m.status = 'active' then pr.bank_account end, 'bank_name', case when m.status = 'active' then pr.bank_name end) as j
      from katib.qatta_members m left join katib.net(q.id) n on n.user_id = m.user_id left join katib.profiles pr on pr.id = m.user_id
      where m.qatta_id = q.id and m.status in ('active', 'invited', 'left')
      union all
      select false, true, g.created_at, jsonb_build_object('id', g.id, 'user', g.id, 'guest', true, 'name', g.name, 'status', case when g.gone then 'left' else 'active' end,
        'paid', n.paid, 'share', n.share, 'net', n.net)
      from katib.guests g join katib.net(q.id) n on n.user_id = g.id
      where g.qatta_id = q.id and (not g.gone or n.paid <> 0 or n.share <> 0 or n.net <> 0)) z),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'amount', x.amount, 'payer', coalesce(x.payer_guest, x.payer), 'payer_name', katib.label(v, coalesce(x.payer_guest, x.payer)),
        'recorder', x.recorder, 'recorder_name', katib.label(v, x.recorder), 'icon', x.icon, 'reason', x.reason, 'voided', x.voided_at is not null,
        'voided_by', x.voided_by, 'voided_name', katib.label(v, x.voided_by), 'at', x.created_at,
        'shares', (select jsonb_agg(jsonb_build_object('user', s.user_id, 'name', katib.label(v, s.user_id), 'amount', s.amount)) from katib.all_shares s where s.entry_id = x.id))
        order by x.created_at desc), '[]') from katib.entries x where x.qatta_id = q.id),
    'settlements', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'from', s.sender, 'from_name', katib.label(v, s.sender), 'to', s.receiver,
        'to_name', katib.label(v, s.receiver), 'amount', s.amount, 'status', s.status, 'recorder', s.recorder, 'at', s.created_at) order by s.created_at desc), '[]')
      from katib.all_pays s where s.qatta_id = q.id));
end $function$
;

do $patch$
declare f text; r record;
begin
  for r in select * from (values
    ('katib.mail_text(katib.events, uuid)', 'from katib.shares s', 'from katib.all_shares s'),
    ('katib.email_text(katib.events, uuid)', $a$      when 'settle' then 'حوّلت '$a$, $b$      when 'guest_pay' then 'سجّلت تحويلاً ' || m || ' في ' || q
      when 'guest_pay_void' then 'ألغيت تحويلاً ' || m || ' في ' || q
      when 'settle' then 'حوّلت '$b$),
    ('katib.email_text(katib.events, uuid)', $a$    when 'settle' then a || ' حوّل$a$, $b$    when 'guest_pay' then a || ' سجّل تحويلاً ' || m || ' في ' || q
    when 'guest_pay_void' then a || ' ألغى تحويلاً ' || m || ' في ' || q
    when 'settle' then a || ' حوّل$b$),
    ('public.kt_state()', $a$z.status = 'active'),$a$, $b$z.status = 'active') + cardinality(katib.active_guests(q.id)),$b$)
  ) t (fn, old, new) loop
    f := pg_get_functiondef(r.fn::regprocedure);
    if (length(f) - length(replace(f, r.old, ''))) <> length(r.old) then raise exception 'patch_failed % %', r.fn, r.old; end if;
    execute replace(f, r.old, r.new);
  end loop;
end $patch$;

revoke all on function katib.active_guests(uuid), katib.add_guests(uuid, text[]) from public, anon, authenticated;
revoke all on function public.kt_new_qatta(uuid, text, text, jsonb, text[]), public.kt_add_to_qatta(uuid, jsonb, text[]), public.kt_remove_guest(uuid),
  public.kt_guest_pay(uuid, uuid, uuid, uuid, bigint, text), public.kt_void_guest_pay(uuid, text) from public, anon, authenticated;
grant execute on function public.kt_new_qatta(uuid, text, text, jsonb, text[]), public.kt_add_to_qatta(uuid, jsonb, text[]), public.kt_remove_guest(uuid),
  public.kt_guest_pay(uuid, uuid, uuid, uuid, bigint, text), public.kt_void_guest_pay(uuid, text) to authenticated;
