-- البريد لثلاث حالات فقط وبنص ثابت: دين سُجّل عليك، دين سُجّل لك، ومبلغ سُجّل في قطة.
-- الدين يُعد مسجلاً عند الموافقة عليه، أو فوراً مع الثقة. إشعارات الجوال لا تتغير وتبقى على email_text.
create function katib.mail_text(e katib.events, p_to uuid) returns text language sql stable set search_path = '' as $$
  select case
    when e.kind in ('claim_accept', 'debt_accept', 'claim_direct', 'debt_direct') then (
      select 'تم تسجيل دين بمبلغ ' || katib.sar(d.amount) || ' ر.س ' || case p_to
          when d.debtor then 'عليك من ' || katib.label(p_to, d.creditor)
          when d.creditor then 'على ' || katib.label(p_to, d.debtor) end
      from katib.debts d where d.id = e.debt_id)
    -- التسجيلة تُعرف بوقتها لأنها كُتبت في العملية نفسها
    when e.kind = 'entry' then (
      select 'تم تسجيل مبلغ ' || katib.sar(x.amount) || ' ر.س في قطة ' || q.name || E' على:\n'
          || (select string_agg(katib.label(p_to, s.user_id) || ': ' || katib.sar(s.amount) || ' ر.س', E'\n' order by s.amount desc, katib.label(p_to, s.user_id))
              from katib.shares s where s.entry_id = x.id)
      from katib.entries x join katib.qattas q on q.id = x.qatta_id
      where x.qatta_id = e.qatta_id and x.amount = e.amount and x.payer = e.other and x.created_at = e.created_at limit 1)
  end
$$;
revoke all on function katib.mail_text(katib.events, uuid) from public, anon, authenticated;

do $patch$
declare f text; r record;
begin
  for r in select * from (values
    ('katib.email_event()', $a$v_text := katib.email_text(new, r.id);$a$, $b$v_text := katib.mail_text(new, r.id);$b$),
    ('katib.email_event()', $a$  v_reason := E'\nالسبب: ' || katib.event_reason(new);$a$, ''),
    ('katib.email_event()', $a$'كاتب: ' || v_text,$a$, $b$'كاتب: ' || regexp_replace(split_part(v_text, E'\n', 1), ' على:$', ''),$b$),
    ('katib.email_event()', $a$v_text || coalesce(v_reason, '') || E'\n\n$a$, $b$v_text || E'\n\n$b$),
    ('katib.email_event()', $a$v_text || coalesce(v_reason, '')))$a$, $b$v_text))$b$),
    ('katib.email_event()', $a$ v_reason text;$a$, ''),
    -- الأسطر بعد الأول كلها في مقطع واحد، وتُحذف جملة التذييل
    ('katib.email_html(text)', $a$replace(replace(replace(replace(replace(p_text, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'),
    E'\n', '<br><span style="color:#9AABA3;font-size:16px;font-weight:normal;">') || case when p_text like E'%\n%' then '</span>' else '' end)$a$,
      $b$replace(regexp_replace(replace(replace(replace(replace(p_text, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'),
    E'^([^\n]*)\n(.*)$', '\1<br><span style="color:#C4D0CA;font-size:16px;font-weight:normal;">\2</span>'), E'\n', '<br>'))$b$),
    ('katib.email_html(text)', $a$<tr><td dir="rtl" align="center" style="padding-top:18px;color:#9AABA3;font-size:12px;line-height:1.8;">وصلك هذا التنبيه لأنك طرف في العملية.</td></tr>$a$, '')
  ) t (fn, old, new) loop
    f := pg_get_functiondef(r.fn::regprocedure);
    if (length(f) - length(replace(f, r.old, ''))) <> length(r.old) then raise exception 'patch_failed % %', r.fn, r.old; end if;
    execute replace(f, r.old, r.new);
  end loop;
end $patch$;
