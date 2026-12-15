-- =====================================================================
-- MOQUIZ Datenbank, Version 14: Punkteverlauf
--   Jede Änderung eines Teamstands wird protokolliert (Bewertung einer
--   Antwort, Korrektur einer Bewertung, manuelle Punkte). Der Host kann
--   so rückwirkend nachsehen, wer wann Punkte bekommen oder verloren hat.
--   Das Protokoll hängt am Raum und am Team und verschwindet mit ihnen
--   (on delete cascade). Es enthält keine Personendaten.
-- =====================================================================

create table private.score_log (
  id           bigint generated always as identity primary key,
  room_id      uuid not null references public.rooms(id) on delete cascade,
  team_id      uuid not null references public.teams(id) on delete cascade,
  question_id  uuid,
  delta        int not null,
  score_after  int not null,
  manual       boolean not null default false,
  at           timestamptz not null default now()
);
create index score_log_room_idx on private.score_log (room_id, id);
create index score_log_team_idx on private.score_log (team_id);
alter table private.score_log enable row level security;

/* Trigger: jede Änderung von teams.score landet im Protokoll. Die Frage ist
   die gerade aktive Frage des Raums; manuelle Punkte markiert host_award_points. */
create function private.log_score() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.score is distinct from old.score then
    insert into private.score_log (room_id, team_id, question_id, delta, score_after, manual)
    select new.room_id, new.id, r.active_question_id, new.score - old.score, new.score,
           coalesce(current_setting('moquiz.manual_award', true), '') = 'on'
    from public.rooms r where r.id = new.room_id;
  end if;
  return new;
end $$;
revoke all on function private.log_score() from public;

create trigger teams_score_log after update of score on public.teams
for each row execute function private.log_score();

create or replace function public.host_award_points(p_code text, p_host_secret text, p_team_id uuid, p_delta int) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms := private.host_room(p_code, p_host_secret); d int := least(100000, greatest(-100000, coalesce(p_delta, 0)));
begin
  perform set_config('moquiz.manual_award', 'on', true);
  update public.teams set score = score + d where id = p_team_id and room_id = r.id;
  if not found then raise exception 'Team nicht gefunden.'; end if;
  perform set_config('moquiz.manual_award', '', true);
end $$;

create function public.host_get_score_log(p_code text, p_host_secret text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.rooms := private.host_room(p_code, p_host_secret);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', l.id, 'team_id', l.team_id, 'question_id', l.question_id,
      'delta', l.delta, 'score', l.score_after, 'manual', l.manual, 'at', l.at,
      'category', c.title, 'points', q.points) order by l.id desc)
    from private.score_log l
    left join private.quiz_questions q on q.id = l.question_id
    left join private.quiz_categories c on c.id = q.category_id
    where l.room_id = r.id), '[]'::jsonb);
end $$;

revoke all on function public.host_get_score_log(text, text) from public;
do $$ begin
  execute 'revoke all on function public.host_get_score_log(text, text) from anon, authenticated';
exception when undefined_object then null; end $$;
grant execute on function public.host_get_score_log(text, text), public.host_award_points(text, text, uuid, int) to anon, authenticated;
