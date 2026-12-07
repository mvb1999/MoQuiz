-- =====================================================================
-- MOQUIZ Datenbank, Version 8: fairer Buzzer
--   Bisher gewann das Buzzern, das zuerst beim Server ankam. Damit
--   entschieden auch Handy und WLAN mit: Wer den Buzzer später angezeigt
--   bekam oder ein langsameres Netz hatte, verlor knappe Duelle.
--
--   Neu misst jedes Handy die Reaktionszeit ab dem Moment, in dem der
--   Buzzer dort aufleuchtet, und schickt sie mit (p_reaction_ms).
--   Nach dem ersten Buzzern nimmt der Server 0,6 Sekunden lang weitere
--   Buzzer an (buzz_attempts). Danach entscheidet settle_buzzer: Die
--   kürzeste Reaktionszeit gewinnt, bei Gleichstand wer zuerst ankam.
--   Plausibel ist eine Reaktionszeit ab 0,1 Sekunden, und sie darf
--   höchstens 1,5 Sekunden kürzer sein als die vom Server gemessene Zeit
--   seit dem Öffnen des Buzzers (Verzögerung von Anzeige und Netz).
--
--   settle_buzzer rufen das Handy, das gebuzzert hat, und Host bzw. Beamer
--   auf; wer zuerst nach Ablauf des Zeitfensters kommt, entscheidet.
--   Ohne Reaktionszeit (ältere Seite im Browser) gilt wie bisher: Wer
--   zuerst ankommt, gewinnt sofort. Läuft bereits eine faire Entscheidung,
--   zählt ein solcher Buzz dort mit der Zeit seit dem Öffnen.
-- =====================================================================

alter table public.rooms
  add column buzzer_opened_at timestamptz,
  add column buzz_first_at timestamptz;

create table private.buzz_attempts (
  room_id     uuid not null references public.rooms(id) on delete cascade,
  question_id uuid not null references private.quiz_questions(id) on delete cascade,
  round       int not null,
  team_id     uuid not null references public.teams(id) on delete cascade,
  reaction_ms int check (reaction_ms is null or reaction_ms between 0 and 600000),
  arrived_at  timestamptz not null default clock_timestamp(),
  primary key (room_id, question_id, round, team_id)
);
create index buzz_attempts_team_idx on private.buzz_attempts (team_id);
create index buzz_attempts_question_idx on private.buzz_attempts (question_id);
alter table private.buzz_attempts enable row level security;

-- So lange nimmt der Server nach dem ersten Buzzern weitere Buzzer an
create function private.buzz_window() returns interval
language sql immutable set search_path = '' as $$ select interval '600 milliseconds' $$;

-- Gewertete Reaktionszeit in Millisekunden (siehe oben)
create function private.buzz_effective_ms(p_reaction int, p_arrived timestamptz, p_opened timestamptz) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when p_opened is null then coalesce(p_reaction, 600000)::numeric
    else greatest(
      100,
      least(coalesce(p_reaction, 600000)::numeric, extract(epoch from (p_arrived - p_opened)) * 1000),
      extract(epoch from (p_arrived - p_opened)) * 1000 - 1500)
  end
$$;

-- Öffnet sich der Buzzer (neue Frage, neue Runde, wieder freigegeben), beginnt die Messung neu
create function private.rooms_buzzer_opened() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.buzzer_open and (not old.buzzer_open
      or new.buzzer_round is distinct from old.buzzer_round
      or new.active_question_id is distinct from old.active_question_id) then
    new.buzzer_opened_at := now();
    new.buzz_first_at := null;
  end if;
  return new;
end $$;
create trigger rooms_buzzer_opened before update on public.rooms
  for each row execute function private.rooms_buzzer_opened();

drop function public.buzz(text, text);
create function public.buzz(p_code text, p_team_token text, p_reaction_ms int default null) returns jsonb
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
  q := private.active_question(ctx.r);

  -- Ältere Seite ohne Reaktionszeit: wer zuerst ankommt, gewinnt sofort.
  -- Läuft schon eine faire Entscheidung, zählt der Buzz dort mit (gewertet wird die Zeit seit dem Öffnen).
  if p_reaction_ms is null and (ctx.r).buzz_first_at is null then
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
    return jsonb_build_object('winner', true);
  end if;

  -- Fair: Versuch mit Reaktionszeit speichern, entschieden wird nach dem Zeitfenster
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

-- Nach dem Zeitfenster: kürzeste gewertete Reaktionszeit gewinnt. Darf jeder im Raum aufrufen.
create function public.settle_buzzer(p_code text) returns jsonb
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
    question_ends_at = now() + make_interval(secs => q.duration_seconds),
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

revoke all on function private.buzz_window(), private.buzz_effective_ms(int, timestamptz, timestamptz), private.rooms_buzzer_opened() from public;
revoke all on function public.buzz(text, text, int), public.settle_buzzer(text) from public;
grant execute on function public.buzz(text, text, int), public.settle_buzzer(text) to anon, authenticated;
