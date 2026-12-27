-- الثقة: من منح الثقة لشخص مضاف، تُسجَّل ديون ذلك الشخص معه مباشرة دون انتظار موافقته.
-- هي باتجاه واحد: لا تُسقط إلا موافقة من منحها. السداد يبقى بتأكيد المستلم.
create table katib.trust (
  user_id uuid not null references katib.profiles (id) on delete cascade,
  trusted uuid not null references katib.profiles (id) on delete cascade,
  active boolean not null,
  changed_at timestamptz not null default now(),
  primary key (user_id, trusted),
  check (user_id <> trusted)
);
alter table katib.trust enable row level security;
revoke all on katib.trust from public, anon, authenticated;

create function public.kt_set_trust(p_person uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  if not exists (select 1 from katib.people where status = 'accepted' and ((requester = v and addressee = p_person) or (addressee = v and requester = p_person)))
    then raise exception 'not_friends'; end if;
  insert into katib.trust (user_id, trusted, active) values (v, p_person, coalesce(p_on, false))
    on conflict (user_id, trusted) do update set active = excluded.active, changed_at = now();
  return katib.ok();
end $$;

-- يُستدعى بعد إدراج الدين: يسجّله فوراً إن منح الطرف الآخر الثقة، وإلا يرسل له طلباً.
create function katib.debt_added(p_type text, p_id uuid, p_actor uuid, p_other uuid, p_amount bigint, p_days int) returns void language plpgsql set search_path = '' as $$
declare v_direct boolean := exists (select 1 from katib.trust where user_id = p_other and trusted = p_actor and active);
begin
  if v_direct then
    update katib.debts set status = 'active', due_at = now() + make_interval(days => p_days) where id = p_id;
  end if;
  perform katib.emit(p_type || case when v_direct then '_direct' else '_request' end, p_actor, array[p_other], p_other, p_amount, p_days, p_id);
end $$;

do $patch$
declare f text; r record;
begin
  for r in select * from (values
    ('public.kt_claim_debt(uuid, uuid, bigint, integer, text)', $a$katib.emit('claim_request', v, array[p_debtor], p_debtor, p_amount, p_days, p_id)$a$, $b$katib.debt_added('claim', p_id, v, p_debtor, p_amount, p_days)$b$),
    ('public.kt_request_debt(uuid, uuid, bigint, integer, text)', $a$katib.emit('debt_request', v, array[p_creditor], p_creditor, p_amount, p_days, p_id)$a$, $b$katib.debt_added('debt', p_id, v, p_creditor, p_amount, p_days)$b$),
    ('public.kt_state()', $a$'status', x.status, 'incoming', x.incoming,$a$, $b$'status', x.status, 'incoming', x.incoming, 'trust', exists (select 1 from katib.trust t where t.user_id = v and t.trusted = x.o and t.active),$b$),
    ('katib.email_text(katib.events, uuid)', $a$      when 'claim_request' then 'طالبت $a$, $b$      when 'claim_direct' then 'سجّلت ' || m || ' على ' || o
      when 'debt_direct' then 'سجّلت عليك ديناً ' || m || ' لـ ' || o
      when 'claim_request' then 'طالبت $b$),
    ('katib.email_text(katib.events, uuid)', $a$    when 'claim_request' then a || $a$, $b$    when 'claim_direct' then a || ' سجّل عليك ' || m || ' مباشرة'
    when 'debt_direct' then a || ' سجّل ديناً لك عليه ' || m || ' مباشرة'
    when 'claim_request' then a || $b$)
  ) t (fn, old, new) loop
    f := pg_get_functiondef(r.fn::regprocedure);
    if (length(f) - length(replace(f, r.old, ''))) <> length(r.old) then raise exception 'patch_failed %', r.fn; end if;
    execute replace(f, r.old, r.new);
  end loop;
end $patch$;

revoke all on function katib.debt_added(text, uuid, uuid, uuid, bigint, int) from public, anon, authenticated;
revoke all on function public.kt_set_trust(uuid, boolean) from public, anon, authenticated;
grant execute on function public.kt_set_trust(uuid, boolean) to authenticated;
