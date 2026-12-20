-- =====================================================================
-- MOQUIZ Datenbank, Version 17: Buzzer mit Zeitlimit
--   Nach dem Öffnen des Buzzers (Buzzer-Frage, Nachbuzzern, neu buzzern)
--   haben die Teams 10 Sekunden zum Buzzern. Wer gewinnt, hat 10 Sekunden,
--   um die Antwort einzutippen; das gilt jetzt auch beim Nachbuzzern
--   (bisher ohne Timer, mündlich) und bei Buzzer-Fragen (bisher die volle
--   Antwortzeit der Frage).
--   Geändert sind buzz und settle_buzzer; neu sind zwei Hilfsfunktionen.
--   Die Seite schliesst den Buzzer nach Ablauf selbst; der Server lehnt
--   späte Buzzes zusätzlich ab (1 Sekunde Kulanz für die Übertragung).
-- =====================================================================

-- So lange dürfen die Teams nach dem Öffnen buzzern
create function private.buzz_open_time() returns interval
language sql immutable set search_path = '' as $$ select interval '10 seconds' $$;

-- So lange hat das Team, das gebuzzert hat, für die Antwort
create function private.buzz_answer_time() returns interval
language sql immutable set search_path = '' as $$ select interval '10 seconds' $$;

create or replace function public.buzz(p_code text, p_team_token text, p_reaction_ms integer default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ctx record; q private.quiz_questions; v_now timestamptz := clock_timestamp(); v_first timestamptz;
begin
  select * into ctx from private.team_room(p_code, p_team_token);
  if (ctx.r).phase <> 'buzzer' or (ctx.r).active_question_id is null then raise exception 'Gerade läuft keine Buzzer-Frage.'; end if;
  if (ctx.r).rebound and ctx.team_id = (ctx.r).active_team_id then raise exception 'Ihr wart bei dieser Frage schon an der Reihe.'; end if;
  if exists (select 1 from private.buzzes where room_id = (ctx.r).id and question_id = (ctx.r).active_question_id and team_id = ctx.team_id) then
    raise exception 'Ihr habt bei dieser Frage schon gebuzzert.';
  end if;
  if not (ctx.r).buzzer_open or (ctx.r).buzzer_winner_team_id is not null then raise exception 'Der Buzzer ist gerade gesperrt.'; end if;
  -- Neu: 10 Sekunden ab dem Öffnen (läuft schon eine faire Entscheidung, zählt deren Fenster)
  if (ctx.r).buzz_first_at is null and (ctx.r).buzzer_opened_at is not null
     and v_now > (ctx.r).buzzer_opened_at + private.buzz_open_time() + interval '1 second' then
    raise exception 'Die Zeit zum Buzzern ist abgelaufen.';
  end if;
  q := private.active_question(ctx.r);

  if p_reaction_ms is null and (ctx.r).buzz_first_at is null then
    update public.rooms set
      buzzer_winner_team_id = ctx.team_id, buzzer_open = false,
      question_ends_at = now() + private.buzz_answer_time(),
      question_paused = false, paused_remaining_seconds = null, updated_at = now()
    where id = (ctx.r).id and buzzer_open and buzzer_winner_team_id is null and active_question_id = q.id;
    if not found then raise exception 'Zu spät, ein anderes Team war schneller.'; end if;
    insert into private.buzzes (room_id, question_id, team_id) values ((ctx.r).id, q.id, ctx.team_id) on conflict do nothing;
    if not (ctx.r).rebound then
      update public.teams set joker_state = 'used', joker_question_id = q.id,
        joker_amount = greatest(0, least(coalesce(joker_amount, 0), score))
      where id = ctx.team_id and joker_state = 'armed';
    end if;
    return jsonb_build_object('winner', true);
  end if;

  if (ctx.r).buzz_first_at is not null and v_now > (ctx.r).buzz_first_at + private.buzz_window() then
    raise exception 'Zu spät, ein anderes Team war schneller.';
  end if;
  insert into private.buzz_attempts (room_id, question_id, round, team_id, reaction_ms, arrived_at)
  values ((ctx.r).id, q.id, (ctx.r).buzzer_round, ctx.team_id,
          case when p_reaction_ms is null then null else greatest(0, least(p_reaction_ms, 600000)) end, v_now)
  on conflict do nothing;
  if not found then raise exception 'Ihr habt schon gebuzzert.'; end if;
  update public.rooms set buzz_first_at = v_now, updated_at = now()
  where id = (ctx.r).id and buzz_first_at is null and buzzer_open and buzzer_winner_team_id is null;
  select buzz_first_at into v_first from public.rooms where id = (ctx.r).id;
  return jsonb_build_object('settle_in_ms',
    greatest(0, ceil(extract(epoch from (coalesce(v_first, v_now) + private.buzz_window() - clock_timestamp())) * 1000)));
end $$;

create or replace function public.settle_buzzer(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.rooms; q private.quiz_questions; w private.buzz_attempts; v_left numeric;
begin
  select * into r from public.rooms where code = upper(trim(coalesce(p_code, ''))) for update;
  if not found then raise exception 'Raum nicht gefunden.'; end if;
  if r.buzz_first_at is null or r.buzzer_winner_team_id is not null or r.phase <> 'buzzer' or r.active_question_id is null then
    return jsonb_build_object('done', true);
  end if;
  v_left := extract(epoch from (r.buzz_first_at + private.buzz_window() - clock_timestamp())) * 1000;
  if v_left > 0 then return jsonb_build_object('wait_ms', ceil(v_left)); end if;
  q := private.active_question(r);
  select a.* into w from private.buzz_attempts a
  where a.room_id = r.id and a.question_id = q.id and a.round = r.buzzer_round
    and a.arrived_at <= r.buzz_first_at + private.buzz_window()
    and exists (select 1 from public.teams t where t.id = a.team_id and t.room_id = r.id)
  order by private.buzz_effective_ms(a.reaction_ms, a.arrived_at, r.buzzer_opened_at), a.arrived_at
  limit 1;
  if not found then
    update public.rooms set buzz_first_at = null, updated_at = now() where id = r.id;
    return jsonb_build_object('done', true);
  end if;
  update public.rooms set
    buzzer_winner_team_id = w.team_id, buzzer_open = false,
    question_ends_at = now() + private.buzz_answer_time(),
    question_paused = false, paused_remaining_seconds = null, updated_at = now()
  where id = r.id;
  insert into private.buzzes (room_id, question_id, team_id, buzzed_at) values (r.id, q.id, w.team_id, w.arrived_at) on conflict do nothing;
  if not r.rebound then
    update public.teams set joker_state = 'used', joker_question_id = q.id,
      joker_amount = greatest(0, least(coalesce(joker_amount, 0), score))
    where id = w.team_id and joker_state = 'armed';
  end if;
  return jsonb_build_object('done', true, 'winner', w.team_id);
end $$;

revoke all on function private.buzz_open_time(), private.buzz_answer_time() from public;
