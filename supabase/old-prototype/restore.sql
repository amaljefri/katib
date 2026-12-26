-- يعيد واجهة النموذج القديم كما كانت قبل disable.sql.
grant execute on function public.change_pin(text, text), public.extend_debt(uuid, integer, text), public.invite_friend(text),
  public.repay_debt(uuid, numeric, text), public.request_debt(uuid, numeric, integer, text), public.respond_debt(uuid, boolean, text),
  public.respond_friend(uuid, boolean), public.set_alias(uuid, text), public.set_pin(text), public.verify_pin(text) to authenticated;
grant select on public.aliases, public.debt_events, public.debts, public.friendships, public.profiles to authenticated;
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path to '' as $function$
declare ph text := public.normalize_phone(new.phone);
begin
  insert into public.profiles (id, phone) values (new.id, ph);
  update public.friendships set addressee = new.id where addressee is null and addressee_phone = ph;
  return new;
end $function$;
