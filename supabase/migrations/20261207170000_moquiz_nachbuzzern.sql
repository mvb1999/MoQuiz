-- =====================================================================
-- MOQUIZ Datenbank, Version 7: Nachbuzzern
--   Antwortet bei «Ein Team» das ausgewählte Team falsch, kann der Host
--   den Buzzer für die übrigen Teams öffnen. Wer zuerst buzzert, antwortet
--   (richtig: halbe Punkte, falsch: halbe Punkte Abzug; die Punkte vergibt
--   der Host wie bisher). Jedes Team buzzert einmal, das ausgewählte Team
--   gar nicht. Ein Einsatz-Joker wird beim Nachbuzzern nicht verbraucht.
-- =====================================================================

alter table public.rooms add column rebound boolean not null default false;

-- Nachbuzzern gilt nur, solange die Buzzer-Phase derselben Frage läuft
create function private.rooms_reset_rebound() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.rebound and (new.active_question_id is distinct from old.active_question_id or new.phase <> 'buzzer') then
    new.rebound := false;
  end if;
  return new;
end $$;
create trigger rooms_reset_rebound before update on public.rooms
  for each row execute function private.rooms_reset_rebound();

create function public.host_open_rebound(p_code text, p_host_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms := private.host_room(p_code, p_host_secret); q private.quiz_questions;
begin
  q := private.active_question(r);
  if q.question_type <> 'team' or r.active_team_id is null then raise exception 'Nachbuzzern geht nur bei Fragen an ein Team.'; end if;
  if r.rebound then raise exception 'Die anderen Teams dürfen schon nachbuzzern.'; end if;
  update public.rooms set
    phase = 'buzzer', rebound = true,
    buzzer_open = true, buzzer_winner_team_id = null, buzzer_round = buzzer_round + 1,
    question_ends_at = null, question_paused = false, paused_remaining_seconds = null,
    question_revealed = false, updated_at = now()
  where id = r.id;
end $$;

create or replace function public.buzz(p_code text, p_team_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare ctx record; q private.quiz_questions;
begin
  select * into ctx from private.team_room(p_code, p_team_token);
  if (ctx.r).phase <> 'buzzer' or (ctx.r).active_question_id is null then raise exception 'Gerade läuft keine Buzzer-Frage.'; end if;
  if (ctx.r).rebound and ctx.team_id = (ctx.r).active_team_id then raise exception 'Ihr wart bei dieser Frage schon an der Reihe.'; end if;
  if exists (select 1 from private.buzzes where room_id = (ctx.r).id and question_id = (ctx.r).active_question_id and team_id = ctx.team_id) then
    raise exception 'Ihr habt bei dieser Frage schon gebuzzert.';
  end if;
  if not (ctx.r).buzzer_open then raise exception 'Der Buzzer ist gerade gesperrt.'; end if;
  q := private.active_question(ctx.r);
  update public.rooms set
    buzzer_winner_team_id = ctx.team_id, buzzer_open = false,
    question_ends_at = now() + make_interval(secs => q.duration_seconds),
    question_paused = false, paused_remaining_seconds = null, updated_at = now()
  where id = (ctx.r).id and buzzer_open and buzzer_winner_team_id is null and active_question_id = q.id;
  if not found then raise exception 'Zu spät, ein anderes Team war schneller.'; end if;
  insert into private.buzzes (room_id, question_id, team_id) values ((ctx.r).id, q.id, ctx.team_id) on conflict do nothing;
  if not (ctx.r).rebound then
    update public.teams set joker_state = 'used', joker_question_id = q.id,
      joker_amount = greatest(0, least(coalesce(joker_amount, 0), score))
    where id = ctx.team_id and joker_state = 'armed';
  end if;
end $$;

create or replace function public.submit_answer(p_code text, p_team_token text, p_answer text) returns void
language plpgsql security definer set search_path = '' as $$
declare ctx record; q private.quiz_questions; n int;
begin
  select * into ctx from private.team_room(p_code, p_team_token);
  -- Raum sperren, damit gleichzeitige Abgaben nacheinander zählen
  perform 1 from public.rooms where id = (ctx.r).id for update;
  select * into ctx from private.team_room(p_code, p_team_token);
  q := private.active_question(ctx.r);
  if (ctx.r).rebound then
    if (ctx.r).buzzer_winner_team_id is distinct from ctx.team_id then
      raise exception 'Nur das Team, das zuerst gebuzzert hat, darf antworten.';
    end if;
  elsif q.question_type = 'team' and (ctx.r).active_team_id is distinct from ctx.team_id then
    raise exception 'Diese Frage geht an ein anderes Team.';
  elsif q.question_type = 'buzzer' and (ctx.r).buzzer_winner_team_id is distinct from ctx.team_id then
    raise exception 'Nur das Team, das zuerst gebuzzert hat, darf antworten.';
  end if;
  if (ctx.r).question_revealed then raise exception 'Die Antworten wurden bereits aufgedeckt.'; end if;
  if not (ctx.r).question_paused and (ctx.r).question_ends_at is not null and now() > (ctx.r).question_ends_at + interval '5 seconds' then
    raise exception 'Die Zeit ist abgelaufen.';
  end if;
  insert into private.submissions (room_id, question_id, team_id, answer_text, submitted_at)
  values ((ctx.r).id, q.id, ctx.team_id, left(coalesce(p_answer, ''), 1000), now())
  on conflict (room_id, question_id, team_id) do update
    set answer_text = excluded.answer_text, submitted_at = excluded.submitted_at
    where private.submissions.submitted_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Ihr habt schon geantwortet.'; end if;

  -- Alle, die antworten dürfen, haben geantwortet: Zeit sofort beenden
  if q.question_type <> 'all' or not exists (
    select 1 from public.teams t
    where t.room_id = (ctx.r).id
      and not exists (select 1 from private.submissions s
                      where s.room_id = (ctx.r).id and s.question_id = q.id and s.team_id = t.id and s.submitted_at is not null)
  ) then
    update public.rooms set
      question_ends_at = case when question_ends_at is null then now() else least(question_ends_at, now()) end,
      question_paused = false, paused_remaining_seconds = null,
      question_revealed = question_revealed or q.question_type = 'all',
      updated_at = now()
    where id = (ctx.r).id;
  else
    perform private.touch_room((ctx.r).id);
  end if;
end $$;

revoke all on function public.host_open_rebound(text, text) from public;
grant execute on function public.host_open_rebound(text, text) to anon, authenticated;
