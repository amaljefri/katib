-- يوقف واجهة النموذج القديم (katib-live.html) دون حذف أي جدول أو دالة. للتراجع: restore.sql
-- طُبّق على مشروع Katib Platform يوم 2026-12-26، وكانت جداوله كلها فارغة.
revoke execute on function public.change_pin(text, text), public.extend_debt(uuid, integer, text), public.invite_friend(text),
  public.repay_debt(uuid, numeric, text), public.request_debt(uuid, numeric, integer, text), public.respond_debt(uuid, boolean, text),
  public.respond_friend(uuid, boolean), public.set_alias(uuid, text), public.set_pin(text), public.verify_pin(text) from authenticated;
revoke select on public.aliases, public.debt_events, public.debts, public.friendships, public.profiles from authenticated;
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  return new;
end $function$;
