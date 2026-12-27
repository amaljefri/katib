-- تخصيص الواجهة: أزرار الشريط السفلي ولوحات «حسابي» وترتيبها، محفوظة مع الحساب لتظهر على كل أجهزته.
-- فارغ = الترتيب الأصلي. الأسماء تُراجع في الموقع، والمجهول منها يُتجاهل.
alter table katib.profiles add column layout jsonb;

create function public.kt_set_layout(p_nav text[], p_home text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := katib.me();
begin
  if cardinality(p_nav) > 5 or cardinality(p_home) > 12
     or exists (select 1 from unnest(p_nav || p_home) x where x is null or x !~ '^[a-z]{2,12}$') then raise exception 'invalid_layout'; end if;
  update katib.profiles set layout = case when p_nav is not null and p_home is not null then jsonb_build_object('nav', to_jsonb(p_nav), 'home', to_jsonb(p_home)) end where id = v;
  return katib.ok();
end $$;

do $patch$
declare f text; r record;
begin
  for r in select * from (values
    ('public.kt_state()', $a$'adds', p.accept_adds,$a$, $b$'adds', p.accept_adds, 'layout', p.layout,$b$)
  ) t (fn, old, new) loop
    f := pg_get_functiondef(r.fn::regprocedure);
    if (length(f) - length(replace(f, r.old, ''))) <> length(r.old) then raise exception 'patch_failed %', r.fn; end if;
    execute replace(f, r.old, r.new);
  end loop;
end $patch$;

revoke all on function public.kt_set_layout(text[], text[]) from public, anon, authenticated;
grant execute on function public.kt_set_layout(text[], text[]) to authenticated;
