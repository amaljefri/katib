-- المواعيد: خاصة بصاحبها، وتذكير اختياري قبل الموعد بعدد ساعات يحدده، يصل كإشعار جوال.
create table katib.appointments (
  id uuid primary key,
  owner uuid not null references katib.profiles (id) on delete cascade,
  name text not null,
  note text,
  at timestamptz not null,
  remind_hours int check (remind_hours between 1 and 720),
  remind_at timestamptz, -- فارغ: لا تذكير، أو أُرسل
  tz text not null default 'Asia/Riyadh',
  gone boolean not null default false,
  created_at timestamptz not null default now()
);
create index on katib.appointments (owner) where not gone;
create index on katib.appointments (remind_at) where remind_at is not null and not gone;
alter table katib.appointments enable row level security;
revoke all on katib.appointments from public, anon, authenticated;

-- القادم أولاً من الأقرب، ثم آخر 20 موعداً مضى من الأحدث.
create function katib.dates_of(v uuid) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'note', note, 'at', at, 'hours', remind_hours, 'reminded', remind_hours is not null and remind_at is null)
    order by past, case when past then -extract(epoch from at) else extract(epoch from at) end, id), '[]'::jsonb)
  from (select d.*, d.at <= now() as past, row_number() over (partition by d.at <= now() order by d.at desc) as n from katib.appointments d where d.owner = v and not d.gone) x
  where not past or n <= 20
$$;

create function public.kt_dates() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin return katib.dates_of(katib.me()); end $$;

create function public.kt_save_date(p_id uuid, p_name text, p_note text, p_at timestamptz, p_hours int, p_tz text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); d katib.appointments; v_name text := katib.clean(p_name, 60); v_note text := katib.clean(p_note, 300); v_remind timestamptz := p_at - p_hours * interval '1 hour'; v_same boolean; v_tz text := 'Asia/Riyadh';
begin
  if v_name is null then raise exception 'invalid_name'; end if;
  if p_hours not between 1 and 720 then raise exception 'invalid_hours'; end if;
  begin perform now() at time zone p_tz; v_tz := coalesce(p_tz, v_tz); exception when others then null; end;
  select * into d from katib.appointments where id = p_id for update;
  if found and (d.owner <> v or d.gone) then raise exception 'not_found'; end if;
  v_same := d.id is not null and d.at = p_at;
  -- تعديل الاسم أو الوصف لموعد مضى مسموح، أما الوقت الجديد فيكون قادماً
  if p_at is null or (not v_same and (p_at <= now() or p_at > now() + interval '10 years')) then raise exception 'date_past'; end if;
  if v_same and d.remind_hours is not distinct from p_hours then v_remind := d.remind_at;
  elsif v_remind <= now() then raise exception 'reminder_past'; end if;
  if d.id is null then
    if (select count(*) from katib.appointments where owner = v and not gone and at > now()) >= 200 then raise exception 'too_many_dates'; end if;
    insert into katib.appointments (id, owner, name, note, at, remind_hours, remind_at, tz) values (p_id, v, v_name, v_note, p_at, p_hours, v_remind, v_tz);
  else
    update katib.appointments set name = v_name, note = v_note, at = p_at, remind_hours = p_hours, remind_at = v_remind, tz = v_tz where id = p_id;
  end if;
  return katib.dates_of(v);
end $$;

create function public.kt_remove_date(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  update katib.appointments set gone = true where id = p_id and owner = v;
  if not found then raise exception 'not_found'; end if;
  return katib.dates_of(v);
end $$;

create function katib.date_text(d katib.appointments) returns text language sql stable set search_path = '' as $$
  select 'تذكير بموعد: ' || d.name || E'\n'
    || case when h = 1 then 'بعد ساعة، ' when h = 2 then 'بعد ساعتين، ' when h <= 10 then 'بعد ' || h || ' ساعات، ' when h < 48 then 'بعد ' || h || ' ساعة، ' else '' end
    || to_char(l, 'YYYY/MM/DD') || ' الساعة ' || to_char(l, 'FMHH12:MI') || case when extract(hour from l) < 12 then ' ص' else ' م' end
  from (select d.at at time zone d.tz as l, greatest(1, round(extract(epoch from d.at - now()) / 3600))::int as h) x
$$;

-- تعمل كل بضع دقائق. كل تذكير يُرسل مرة واحدة إلى أجهزة صاحبه، وما فات وقت موعده لا يُرسل.
create function katib.date_reminders() returns int language plpgsql set search_path = '' as $$
declare v_items jsonb; n int;
begin
  with due as (
    update katib.appointments set remind_at = null
    where id in (select id from katib.appointments where remind_at <= now() and not gone order by remind_at limit 500 for update skip locked)
    returning *)
  select count(*), jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'body', katib.date_text(d), 'url', '#/dates')) filter (where s.endpoint is not null and d.at > now())
    into n, v_items
  from due d left join katib.push_subs s on s.user_id = d.owner;
  perform katib.push_send(v_items);
  return coalesce(jsonb_array_length(v_items), 0);
end $$;

revoke all on function katib.dates_of(uuid), katib.date_text(katib.appointments), katib.date_reminders() from public, anon, authenticated;
revoke all on function public.kt_dates(), public.kt_save_date(uuid, text, text, timestamptz, int, text), public.kt_remove_date(uuid) from public, anon, authenticated;
grant execute on function public.kt_dates(), public.kt_save_date(uuid, text, text, timestamptz, int, text), public.kt_remove_date(uuid) to authenticated;

-- من خصّص لوحاته قبل هذه الميزة تظهر له اللوحة بعد لوحته الأولى، وله إزالتها.
update katib.profiles set layout = jsonb_set(layout, '{home}', jsonb_insert(layout -> 'home', '{0}', '"dates"', true))
where jsonb_array_length(layout -> 'home') between 1 and 11 and not layout -> 'home' ? 'dates';

do $cron$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('katib-dates', '*/5 * * * *', 'select katib.date_reminders()');
  end if;
end $cron$;
