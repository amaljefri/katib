-- «تم السداد»: صاحب المبلغ يسجّل بنفسه أن المدين سدد له، كاملاً أو جزءاً، برقمه السري.
-- هو من يخصم من حقه، فلا يحتاج موافقة المدين. ما أرسله المدين وينتظر التأكيد يبقى بطريقه المعتاد ولا يُحسب مرتين.
create function public.kt_receive_payment(p_id uuid, p_debt uuid, p_amount bigint, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me(); d katib.debts; e text;
begin
  select * into d from katib.debts where id = p_debt and creditor = v for update;
  if not found then raise exception 'not_found'; end if;
  if exists (select 1 from katib.payments where id = p_id and debt_id = p_debt) then return katib.ok(); end if;
  if d.status <> 'active' then raise exception 'not_found'; end if;
  if p_amount is null or p_amount < 1 or p_amount > d.amount - d.paid -
     (select coalesce(sum(amount), 0) from katib.payments where debt_id = p_debt and status = 'pending') then raise exception 'invalid_amount'; end if;
  e := katib.pin_error(v, p_pin);
  if e is not null then return katib.fail(e); end if;
  insert into katib.payments (id, debt_id, amount, status) values (p_id, p_debt, p_amount, 'confirmed');
  update katib.debts set paid = d.paid + p_amount, status = case when d.paid + p_amount = d.amount then 'settled' else 'active' end where id = d.id;
  perform katib.emit('pay_received', v, array[d.debtor], d.debtor, p_amount, null, d.id);
  return katib.ok();
end $$;

do $patch$
declare f text; r record;
begin
  for r in select * from (values
    ('katib.email_text(katib.events, uuid)', $a$      when 'pay_confirm' then 'أكّدت $a$, $b$      when 'pay_received' then 'سجّلت أن ' || o || ' سدد لك ' || m
      when 'pay_confirm' then 'أكّدت $b$),
    ('katib.email_text(katib.events, uuid)', $a$    when 'pay_confirm' then a || $a$, $b$    when 'pay_received' then a || ' سجّل أنك سددت له ' || m
    when 'pay_confirm' then a || $b$)
  ) t (fn, old, new) loop
    f := pg_get_functiondef(r.fn::regprocedure);
    if (length(f) - length(replace(f, r.old, ''))) <> length(r.old) then raise exception 'patch_failed %', r.fn; end if;
    execute replace(f, r.old, r.new);
  end loop;
end $patch$;

revoke all on function public.kt_receive_payment(uuid, uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.kt_receive_payment(uuid, uuid, bigint, text) to authenticated;
