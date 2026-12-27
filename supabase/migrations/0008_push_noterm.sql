-- ١) دين بلا مهلة: term_days و due_at فارغان.
-- ٢) إشعارات الجوال: كل جهاز يسجّل عنوانه، وكل عملية ترسل إلى أطرافها غير من قام بها.
alter table katib.debts alter column term_days drop not null;

create table katib.push_subs (
  endpoint text primary key check (length(endpoint) <= 1000 and endpoint ~ '^https://(fcm\.googleapis\.com|[a-z0-9-]+\.push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/'),
  user_id uuid not null references katib.profiles (id) on delete cascade,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now()
);
create index on katib.push_subs (user_id);
-- مفتاح التوقيع تصنعه دالة push أول مرة. السر يثبت لها أن الطلب من هذه القاعدة.
create table katib.push_key (
  one boolean primary key default true check (one),
  secret text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  public_key text,
  private_key jsonb
);
insert into katib.push_key default values;
alter table katib.push_subs enable row level security;
alter table katib.push_key enable row level security;
revoke all on katib.push_subs, katib.push_key from public, anon, authenticated;

create function katib.push_send(p_items jsonb) returns void language plpgsql set search_path = '' as $$
begin
  if to_regnamespace('net') is null or coalesce(jsonb_array_length(p_items), 0) = 0 then return; end if;
  perform net.http_post(url := 'https://hzchlgtiyaiifqdqrptv.supabase.co/functions/v1/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-katib-secret', (select secret from katib.push_key)),
    body := jsonb_build_object('items', p_items));
end $$;
create function katib.push_event() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from katib.events where actor = new.actor and created_at > now() - interval '1 day') > 200 then return null; end if;
  perform katib.push_send((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
      'body', t.x || coalesce(E'\nالسبب: ' || katib.event_reason(new), ''), 'url', case when new.qatta_id is null then '#/home' else '#/qatta/' || new.qatta_id end))
    from katib.push_subs s, lateral (select katib.email_text(new, s.user_id) as x) t
    where s.user_id = any (new.audience) and s.user_id <> new.actor and t.x is not null));
  return null;
exception when others then
  return null; -- تعذّر الإرسال لا يجوز أن يُفشل تسجيل العملية نفسها
end $$;
create trigger events_push after insert on katib.events for each row execute function katib.push_event();

create function public.kt_push_on(p_endpoint text, p_key text, p_auth text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); v_new boolean;
begin
  perform 1 from katib.profiles where id = v for update;
  v_new := not exists (select 1 from katib.push_subs where endpoint = p_endpoint and user_id = v);
  -- الجهاز لمن دخل فيه آخر مرة
  insert into katib.push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, v, p_key, p_auth)
    on conflict (endpoint) do update set user_id = v, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  delete from katib.push_subs where endpoint in (select endpoint from katib.push_subs where user_id = v order by created_at desc, endpoint offset 10);
  if v_new then
    begin
      perform katib.push_send(jsonb_build_array(jsonb_build_object('endpoint', p_endpoint, 'p256dh', p_key, 'auth', p_auth, 'body', 'تعمل الإشعارات على هذا الجهاز.', 'url', '#/home')));
    exception when others then null; end;
  end if;
  return katib.ok();
exception when check_violation or not_null_violation then raise exception 'push_unsupported';
end $$;
create function public.kt_push_off(p_endpoint text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  delete from katib.push_subs where endpoint = p_endpoint and user_id = v;
  return katib.ok();
end $$;
-- للدالة push وحدها
create function public.kt_push_config() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('secret', secret, 'public', public_key, 'private', private_key) from katib.push_key
$$;
create function public.kt_push_init(p_public text, p_private jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update katib.push_key set public_key = p_public, private_key = p_private where public_key is null;
  return public.kt_push_config();
end $$;
create function public.kt_push_gone(p_endpoint text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  delete from katib.push_subs where endpoint = p_endpoint;
  return katib.ok();
end $$;

do $patch$
declare f text; r record;
begin
  for r in select * from (values
    ('public.kt_request_debt(uuid, uuid, bigint, integer, text)', 'if p_days is null or p_days not between', 'if p_days not between'),
    ('public.kt_claim_debt(uuid, uuid, bigint, integer, text)', 'if p_days is null or p_days not between', 'if p_days not between'),
    -- من وافق على دين بلا مهلة لا تُفرض عليه مهلة بعد ذلك
    ('public.kt_extend_debt(uuid, integer, text)', $a$and status = 'active' for update$a$, $b$and status = 'active' and due_at is not null for update$b$),
    ('public.kt_state()', $a$'adds', p.accept_adds$a$, $b$'adds', p.accept_adds, 'push_key', (select public_key from katib.push_key)$b$)
  ) t (fn, old, new) loop
    f := pg_get_functiondef(r.fn::regprocedure);
    if (length(f) - length(replace(f, r.old, ''))) <> length(r.old) then raise exception 'patch_failed %', r.fn; end if;
    execute replace(f, r.old, r.new);
  end loop;
end $patch$;

revoke all on function katib.push_send(jsonb), katib.push_event() from public, anon, authenticated;
revoke all on function public.kt_push_on(text, text, text), public.kt_push_off(text), public.kt_push_config(), public.kt_push_init(text, jsonb), public.kt_push_gone(text) from public, anon, authenticated;
grant execute on function public.kt_push_on(text, text, text), public.kt_push_off(text) to authenticated;
grant execute on function public.kt_push_config(), public.kt_push_init(text, jsonb), public.kt_push_gone(text) to service_role;
