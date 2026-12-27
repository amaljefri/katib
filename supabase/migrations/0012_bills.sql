-- فواتير: كل فاتورة لها اسم وأيقونة، وتُضاف إليها مبالغ فيزيد عدّادها. خاصة بصاحبها.
-- التصفير والحذف لا يمحوان الصفوف، بل يخرجانها من العدّاد.
create table katib.bills (
  id uuid primary key,
  owner uuid not null references katib.profiles (id) on delete cascade,
  name text not null,
  icon text not null check (icon ~ '^[a-z]{2,12}$'),
  gone boolean not null default false,
  created_at timestamptz not null default now()
);
create index on katib.bills (owner) where not gone;
create table katib.spends (
  id uuid primary key,
  bill_id uuid not null references katib.bills (id) on delete cascade,
  amount bigint not null check (amount between 1 and 100000000), -- بالهللات
  state text not null default 'counted' check (state in ('counted', 'reset', 'removed')),
  created_at timestamptz not null default now()
);
create index on katib.spends (bill_id) where state = 'counted';
alter table katib.bills enable row level security;
alter table katib.spends enable row level security;
revoke all on katib.bills, katib.spends from public, anon, authenticated;

create function katib.bills_of(v uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'icon', b.icon, 'total', s.total, 'spends', s.list) order by b.created_at, b.id), '[]'::jsonb)
  from katib.bills b cross join lateral (
    select coalesce(sum(amount), 0) total, coalesce(jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'at', created_at) order by created_at desc, id), '[]'::jsonb) list
    from katib.spends where bill_id = b.id and state = 'counted') s
  where b.owner = v and not b.gone
$$;

create function public.kt_bills() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin return katib.bills_of(katib.me()); end $$;

create function public.kt_save_bill(p_id uuid, p_name text, p_icon text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); v_name text := katib.clean(p_name, 40);
begin
  if v_name is null then raise exception 'invalid_name'; end if;
  if p_icon is null or p_icon !~ '^[a-z]{2,12}$' then raise exception 'icon_needed'; end if;
  perform 1 from katib.profiles where id = v for update;
  if not exists (select 1 from katib.bills where id = p_id) and (select count(*) from katib.bills where owner = v and not gone) >= 100 then raise exception 'too_many_bills'; end if;
  insert into katib.bills (id, owner, name, icon) values (p_id, v, v_name, p_icon)
    on conflict (id) do update set name = excluded.name, icon = excluded.icon where bills.owner = v and not bills.gone;
  if not found then raise exception 'not_found'; end if;
  return katib.bills_of(v);
end $$;

create function public.kt_add_spend(p_id uuid, p_bill uuid, p_amount bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  perform 1 from katib.bills where id = p_bill and owner = v and not gone for update;
  if not found then raise exception 'not_found'; end if;
  if p_amount is null or p_amount not between 1 and 100000000 then raise exception 'invalid_amount'; end if;
  if (select count(*) from katib.spends where bill_id = p_bill and state = 'counted') >= 1000 then raise exception 'too_many_spends'; end if;
  insert into katib.spends (id, bill_id, amount) values (p_id, p_bill, p_amount) on conflict (id) do nothing;
  return katib.bills_of(v);
end $$;

create function public.kt_remove_spend(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  update katib.spends s set state = 'removed' from katib.bills b where s.id = p_id and s.state = 'counted' and b.id = s.bill_id and b.owner = v and not b.gone;
  if not found then raise exception 'not_found'; end if;
  return katib.bills_of(v);
end $$;

-- تصفير العداد: يشمل المبالغ التي نُزّلت في السجل فقط، فلا يضيع مبلغ أُضيف أثناء التنزيل من جهاز آخر.
create function public.kt_reset_bills(p_spends uuid[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  update katib.spends s set state = 'reset' from katib.bills b where s.id = any (p_spends) and s.state = 'counted' and b.id = s.bill_id and b.owner = v;
  return katib.bills_of(v);
end $$;

create function public.kt_remove_bill(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  update katib.bills set gone = true where id = p_id and owner = v and not gone;
  if not found then raise exception 'not_found'; end if;
  return katib.bills_of(v);
end $$;

revoke all on function katib.bills_of(uuid), public.kt_bills(), public.kt_save_bill(uuid, text, text), public.kt_add_spend(uuid, uuid, bigint), public.kt_remove_spend(uuid), public.kt_reset_bills(uuid[]), public.kt_remove_bill(uuid) from public, anon, authenticated;
grant execute on function public.kt_bills(), public.kt_save_bill(uuid, text, text), public.kt_add_spend(uuid, uuid, bigint), public.kt_remove_spend(uuid), public.kt_reset_bills(uuid[]), public.kt_remove_bill(uuid) to authenticated;
