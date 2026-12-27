-- المخزن: منتجات خاصة بكل مستخدم، لا يراها غيره.
-- الكمية تُحفظ دائماً بالحبات، والصناديق تُحسب منها: 49 حبة في صناديق من 10 = 4 صناديق و9 حبات.
create table katib.products (
  id uuid primary key,
  owner uuid not null references katib.profiles (id) on delete cascade,
  name text not null,
  box int check (box between 2 and 100000),          -- كم حبة في الصندوق. فارغ = يُعدّ بالحبة
  qty int not null check (qty between 0 and 100000000),
  weight numeric(12, 3) check (weight > 0),          -- وزن أو حجم الحبة، اختياري
  unit text,                                         -- g أو kg أو ml أو m أو نص مخصص. فارغ = بدون
  gone boolean not null default false,
  created_at timestamptz not null default now()
);
create index on katib.products (owner) where not gone;
alter table katib.products enable row level security;
revoke all on katib.products from public, anon, authenticated;

create function katib.products_of(v uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'box', box, 'qty', qty, 'weight', trim_scale(weight), 'unit', unit) order by created_at desc, id), '[]'::jsonb)
      from katib.products where owner = v and not gone),
    -- منتجات حذفها من قبل، تُعرض خياراً عند الإضافة
    'past', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'box', box, 'weight', trim_scale(weight), 'unit', unit)), '[]'::jsonb)
      from (select name, box, weight, unit from katib.products where owner = v and gone group by name, box, weight, unit order by max(created_at) desc limit 30) x))
$$;

create function public.kt_store() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin return katib.products_of(katib.me()); end $$;

-- إضافة منتج أو تعديله.
create function public.kt_save_product(p_id uuid, p_name text, p_box int, p_qty int, p_weight numeric, p_unit text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); v_name text := katib.clean(p_name, 60); v_unit text := katib.clean(p_unit, 12);
begin
  if v_name is null then raise exception 'invalid_name'; end if;
  if p_qty is null or p_qty not between 0 and 100000000 or p_box not between 2 and 100000 then raise exception 'invalid_quantity'; end if;
  if p_weight <= 0 or p_weight >= 1000000000 or round(p_weight, 3) = 0 then raise exception 'invalid_weight'; end if;
  perform 1 from katib.profiles where id = v for update;
  if not exists (select 1 from katib.products where id = p_id) and (select count(*) from katib.products where owner = v and not gone) >= 500 then raise exception 'too_many_products'; end if;
  insert into katib.products (id, owner, name, box, qty, weight, unit) values (p_id, v, v_name, p_box, p_qty, case when v_unit is not null then p_weight end, v_unit)
    on conflict (id) do update set name = excluded.name, box = excluded.box, qty = excluded.qty, weight = excluded.weight, unit = excluded.unit
    where products.owner = v and not products.gone;
  if not found then raise exception 'not_found'; end if;
  return katib.products_of(v);
end $$;

-- إضافة أو سحب بعدد الحبات (السالب سحب).
create function public.kt_move_product(p_id uuid, p_by int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); q int;
begin
  if p_by is null or p_by not between -100000000 and 100000000 then raise exception 'invalid_quantity'; end if;
  select qty into q from katib.products where id = p_id and owner = v and not gone for update;
  if not found then raise exception 'not_found'; end if;
  if q + p_by < 0 then raise exception 'not_enough'; end if;
  if q + p_by > 100000000 then raise exception 'invalid_quantity'; end if;
  update katib.products set qty = q + p_by where id = p_id;
  return katib.products_of(v);
end $$;

create function public.kt_remove_product(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  update katib.products set gone = true where id = p_id and owner = v and not gone;
  if not found then raise exception 'not_found'; end if;
  return katib.products_of(v);
end $$;

revoke all on function katib.products_of(uuid), public.kt_store(), public.kt_save_product(uuid, text, int, int, numeric, text), public.kt_move_product(uuid, int), public.kt_remove_product(uuid) from public, anon, authenticated;
grant execute on function public.kt_store(), public.kt_save_product(uuid, text, int, int, numeric, text), public.kt_move_product(uuid, int), public.kt_remove_product(uuid) to authenticated;
