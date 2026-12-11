-- MOQUIZ Version 10: Antwort ändern, solange die Frage läuft.
-- Ein Team darf seine abgegebene Antwort (vor allem bei Multiple Choice) ersetzen, bis die Antworten
-- aufgedeckt sind, die Zeit abgelaufen ist oder der Host bewertet hat. submit_answer bleibt unverändert,
-- damit ein zweites Handy des Teams eine Antwort nie aus Versehen überschreibt.

create function public.change_answer(p_code text, p_team_token text, p_answer text) returns void
language plpgsql security definer set search_path = '' as $$
declare ctx record; q private.quiz_questions; n int;
begin
  select * into ctx from private.team_room(p_code, p_team_token);
  -- Raum sperren, damit eine Änderung nicht mit dem Aufdecken kollidiert
  perform 1 from public.rooms where id = (ctx.r).id for update;
  select * into ctx from private.team_room(p_code, p_team_token);
  q := private.active_question(ctx.r);
  if (ctx.r).question_revealed then raise exception 'Die Antworten wurden bereits aufgedeckt.'; end if;
  if not (ctx.r).question_paused and (ctx.r).question_ends_at is not null and now() > (ctx.r).question_ends_at then
    raise exception 'Die Zeit ist abgelaufen.';
  end if;
  update private.submissions
     set answer_text = left(coalesce(p_answer, ''), 1000), submitted_at = now()
   where room_id = (ctx.r).id and question_id = q.id and team_id = ctx.team_id
     and submitted_at is not null and graded_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Die Antwort lässt sich nicht mehr ändern.'; end if;
  perform private.touch_room((ctx.r).id);
end $$;

revoke all on function public.change_answer(text, text, text) from public;
grant execute on function public.change_answer(text, text, text) to anon, authenticated;
