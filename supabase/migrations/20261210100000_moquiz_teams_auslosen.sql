-- =====================================================================
-- MOQUIZ Datenbank, Version 9: Teams auslosen
--   Der Host kann in der Lobby Namen eintippen und Teams auslosen. Die
--   ausgelosten Teams entstehen sofort als «unbesetzte» Teams mit einer
--   Mitgliederliste. Ein Handy tritt bei, indem es sein Team antippt
--   (claim_team) und dabei Teamname und Teambild wählen kann.
--   - members:   Namen der ausgelosten Personen (null = normales Team)
--   - claimed:   false, solange noch kein Handy das Team übernommen hat
--   - draw_name: ursprünglicher Name, damit ein freigegebenes Team
--                wieder so heisst wie bei der Auslosung
--   Beim Spielstart (host_select_quiz) fallen unbesetzte Teams weg.
-- =====================================================================

alter table public.teams
  add column members text[],
  add column claimed boolean not null default true,
  add column draw_name text,
  add constraint teams_members_check check (members is null or cardinality(members) between 1 and 30),
  add constraint teams_unclaimed_drawn check (claimed or members is not null);

-- Host: Auslosung speichern. Ersetzt alle bisher ausgelosten Teams (auch besetzte,
-- deren Handys müssen dann neu beitreten). Ein leeres Array hebt die Auslosung auf.
create function public.host_set_drawn_teams(p_code text, p_host_secret text, p_teams jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms; t jsonb; i int := 0; v_name text; v_members text[];
begin
  r := private.host_room(p_code, p_host_secret);
  if r.phase <> 'lobby' then raise exception 'Auslosen geht nur vor dem Spiel.'; end if;
  if jsonb_typeof(coalesce(p_teams, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_teams) > 30 then
    raise exception 'Ungültige Auslosung.';
  end if;
  delete from public.teams where room_id = r.id and members is not null;
  for t in select value from jsonb_array_elements(p_teams) loop
    i := i + 1;
    v_name := regexp_replace(trim(coalesce(t->>'name', '')), '\s+', ' ', 'g');
    if v_name = '' or char_length(v_name) > 40 then raise exception 'Ungültiger Teamname in der Auslosung.'; end if;
    if jsonb_typeof(t->'members') <> 'array' then raise exception 'Ungültige Namen in der Auslosung.'; end if;
    select coalesce(array_agg(m), '{}') into v_members
    from (select regexp_replace(trim(value), '\s+', ' ', 'g') as m from jsonb_array_elements_text(t->'members')) x
    where m <> '';
    if cardinality(v_members) = 0 or cardinality(v_members) > 30 or exists (select 1 from unnest(v_members) m where char_length(m) > 40) then
      raise exception 'Ungültige Namen in der Auslosung.';
    end if;
    begin
      insert into public.teams (room_id, name, draw_name, members, claimed, joined_at)
      values (r.id, v_name, v_name, v_members, false, now() + i * interval '1 millisecond');
    exception when unique_violation then
      raise exception 'Der Teamname «%» ist schon vergeben.', v_name;
    end;
  end loop;
  if (select count(*) from public.teams where room_id = r.id) > 60 then raise exception 'Dieser Raum ist voll.'; end if;
  update public.rooms set updated_at = now() where id = r.id;
end $$;

-- Handy vor dem Beitreten: ausgeloste Teams des Raums (nur in der Lobby)
create function public.get_drawn_teams(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'members', to_jsonb(t.members), 'claimed', t.claimed) order by t.joined_at), '[]'::jsonb)
  from public.teams t join public.rooms r on r.id = t.room_id
  where r.code = upper(trim(coalesce(p_code, ''))) and r.phase = 'lobby' and t.members is not null
$$;

-- Handy: ausgelostes Team übernehmen. Nur das erste Handy bekommt es.
create function public.claim_team(p_code text, p_team_id uuid, p_name text) returns table (room_id uuid, team_id uuid, team_token text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare r public.rooms; v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'); v_team uuid; v_token text;
begin
  select * into r from public.rooms where code = upper(trim(coalesce(p_code, '')));
  if not found then raise exception 'Raum nicht gefunden. Prüfe den Code.'; end if;
  if r.phase <> 'lobby' then raise exception 'Das Spiel hat schon begonnen. Tretet mit einem eigenen Team bei.'; end if;
  if char_length(v_name) > 40 then raise exception 'Der Teamname ist zu lang.'; end if;
  begin
    update public.teams t set claimed = true, name = case when v_name = '' then t.name else v_name end
    where t.id = p_team_id and t.room_id = r.id and t.members is not null and not t.claimed
    returning t.id into v_team;
  exception when unique_violation then
    raise exception 'Dieser Teamname ist schon vergeben.';
  end;
  if v_team is null then
    if exists (select 1 from public.teams t where t.id = p_team_id and t.room_id = r.id) then
      raise exception 'Dieses Team ist schon besetzt.';
    end if;
    raise exception 'Dieses Team gibt es nicht mehr. Bitte neu wählen.';
  end if;
  v_token := private.random_secret();
  insert into private.team_tokens (team_id, room_id, token) values (v_team, r.id, v_token);
  return query select r.id, v_team, v_token;
end $$;

-- Gemeinsamer Teil: ausgelostes Team wieder freigeben (Zugang, Teambild und Name zurücksetzen)
create function private.release_drawn_team(p_room uuid, p_team uuid) returns void
language plpgsql set search_path = '' as $$
begin
  delete from private.team_tokens where team_id = p_team;
  delete from private.team_avatars where team_id = p_team;
  update public.teams set claimed = false, avatar_version = avatar_version + 1
  where id = p_team and room_id = p_room and members is not null;
  begin
    update public.teams set name = draw_name where id = p_team and draw_name is not null and name <> draw_name;
  exception when unique_violation then null;   -- Name ist inzwischen vergeben: gewählten Namen behalten
  end;
end $$;

-- Host: ein besetztes ausgelostes Team wieder freigeben (z.B. falsch angetippt)
create function public.host_release_team(p_code text, p_host_secret text, p_team_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  r := private.host_room(p_code, p_host_secret);
  if r.phase <> 'lobby' then raise exception 'Teams freigeben geht nur vor dem Spiel.'; end if;
  if not exists (select 1 from public.teams where id = p_team_id and room_id = r.id and members is not null) then
    raise exception 'Team nicht gefunden.';
  end if;
  perform private.release_drawn_team(r.id, p_team_id);
end $$;

-- Handy: «Raum verlassen» in der Lobby gibt ein ausgelostes Team wieder frei
create function public.player_release_team(p_code text, p_team_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare ctx record;
begin
  select * into ctx from private.team_room(p_code, p_team_token);
  if (ctx.r).phase = 'lobby' and exists (select 1 from public.teams where id = ctx.team_id and members is not null) then
    perform private.release_drawn_team((ctx.r).id, ctx.team_id);
  end if;
end $$;

-- Spielstart: unbesetzte Teams fallen weg, damit keine leeren Teams in der Rangliste stehen
create or replace function public.host_select_quiz(p_code text, p_host_secret text, p_quiz_set_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms := private.host_room(p_code, p_host_secret);
begin
  if p_quiz_set_id is not null and not exists (
    select 1 from private.quiz_sets s join private.room_hosts h on h.owner_id = s.owner_id
    where s.id = p_quiz_set_id and h.room_id = r.id) then
    raise exception 'Quiz nicht gefunden.';
  end if;
  if p_quiz_set_id is not null then
    delete from public.teams where room_id = r.id and not claimed;
  end if;
  update public.rooms set
    quiz_set_id = p_quiz_set_id,
    phase = case when p_quiz_set_id is null then 'lobby' else 'board' end,
    active_question_id = null, active_team_id = null, question_ends_at = null,
    question_paused = false, paused_remaining_seconds = null, question_revealed = false,
    buzzer_open = false, buzzer_round = 0, buzzer_winner_team_id = null, updated_at = now()
  where id = r.id;
end $$;

revoke all on function public.host_set_drawn_teams(text, text, jsonb), public.get_drawn_teams(text),
  public.claim_team(text, uuid, text), public.host_release_team(text, text, uuid), public.player_release_team(text, text) from public;
revoke all on function private.release_drawn_team(uuid, uuid) from public;
grant execute on function public.host_set_drawn_teams(text, text, jsonb), public.get_drawn_teams(text),
  public.claim_team(text, uuid, text), public.host_release_team(text, text, uuid), public.player_release_team(text, text) to anon, authenticated;
