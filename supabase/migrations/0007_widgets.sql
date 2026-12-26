-- نافذة شاشة الهاتف: كل جهاز له رابط سري للقراءة فقط. يُحفظ بصمته لا نصه، ولا يسمح بتسجيل أي شيء.
create table katib.widget_links (
  hash bytea primary key,
  user_id uuid not null references katib.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on katib.widget_links (user_id);
alter table katib.widget_links enable row level security;
revoke all on katib.widget_links from public, anon, authenticated;
alter table katib.profiles add column widget_show text[] not null default '{debts,qatta,add}'
  check (widget_show <@ array['debts', 'qatta', 'add'] and cardinality(widget_show) between 1 and 3);

create function public.kt_widget_state() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('show', p.widget_show, 'links', (select count(*) from katib.widget_links where user_id = p.id)) from katib.profiles p where p.id = katib.me()
$$;
create function public.kt_widget_show(p_show text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); v_show text[] := array(select x from unnest(array['debts', 'qatta', 'add']) x where x = any (p_show));
begin
  if cardinality(v_show) = 0 then raise exception 'widget_empty'; end if;
  update katib.profiles set widget_show = v_show where id = v;
  return public.kt_widget_state();
end $$;
create function public.kt_widget_link() returns text language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  perform 1 from katib.profiles where id = v for update;
  -- خمسة أجهزة على الأكثر، والأقدم يخرج
  delete from katib.widget_links where hash in (select hash from katib.widget_links where user_id = v order by created_at desc offset 4);
  insert into katib.widget_links (hash, user_id) values (sha256(convert_to(t, 'UTF8')), v);
  return t;
end $$;
create function public.kt_widget_off() returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  delete from katib.widget_links where user_id = v;
  return public.kt_widget_state();
end $$;

-- ما تقرؤه النافذة: ما اختاره صاحبها فقط.
create function public.kt_widget(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid; s text[];
begin
  select w.user_id, p.widget_show into v, s from katib.widget_links w join katib.profiles p on p.id = w.user_id where w.hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
  if v is null then return jsonb_build_object('ok', false, 'error', 'unlinked'); end if;
  return jsonb_build_object('ok', true, 'show', s)
    || case when 'debts' = any (s) then (select jsonb_build_object(
        'owe', coalesce(sum(amount - paid) filter (where debtor = v), 0), 'owed', coalesce(sum(amount - paid) filter (where creditor = v), 0),
        'debts', (select coalesce(jsonb_agg(jsonb_build_object('name', katib.label(v, case when x.debtor = v then x.creditor else x.debtor end), 'mine', x.debtor = v, 'left', x.amount - x.paid, 'due', x.due_at) order by x.due_at), '[]')
          from (select * from katib.debts where (debtor = v or creditor = v) and status = 'active' order by due_at limit 4) x))
      from katib.debts where (debtor = v or creditor = v) and status = 'active') else '{}' end
    || case when 'qatta' = any (s) then (select jsonb_build_object('qatta', coalesce(sum(n.net), 0))
      from katib.qatta_members m, lateral katib.net(m.qatta_id) n where m.user_id = v and m.status = 'active' and n.user_id = v) else '{}' end;
end $$;

revoke all on function public.kt_widget_state(), public.kt_widget_show(text[]), public.kt_widget_link(), public.kt_widget_off(), public.kt_widget(text) from public, anon, authenticated;
grant execute on function public.kt_widget_state(), public.kt_widget_show(text[]), public.kt_widget_link(), public.kt_widget_off() to authenticated;
grant execute on function public.kt_widget(text) to anon;
