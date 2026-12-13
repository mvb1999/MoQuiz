-- =====================================================================
-- MOQUIZ Datenbank, Version 12: Teams verwalten
--   Der Host kann ein Team umbenennen (Tippfehler, unpassender Name) und
--   entfernen (doppelt beigetreten, Geisterteam). Entfernen löscht das
--   Team samt Antworten, Buzzern und Teambild (on delete cascade); die
--   Handys dieses Teams landen wieder auf der Startseite.
-- =====================================================================

create function public.host_rename_team(p_code text, p_host_secret text, p_team_id uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms := private.host_room(p_code, p_host_secret);
        v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if v_name = '' then raise exception 'Bitte einen Teamnamen eingeben.'; end if;
  if char_length(v_name) > 40 then raise exception 'Der Teamname ist zu lang.'; end if;
  if not exists (select 1 from public.teams where id = p_team_id and room_id = r.id) then raise exception 'Team nicht gefunden.'; end if;
  begin
    update public.teams set name = v_name where id = p_team_id and room_id = r.id;
  exception when unique_violation then
    raise exception 'Dieser Teamname ist schon vergeben.';
  end;
  perform private.touch_room(r.id);
end $$;

create function public.host_remove_team(p_code text, p_host_secret text, p_team_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms := private.host_room(p_code, p_host_secret);
begin
  if not exists (select 1 from public.teams where id = p_team_id and room_id = r.id) then raise exception 'Team nicht gefunden.'; end if;
  delete from public.teams where id = p_team_id and room_id = r.id;
  perform private.touch_room(r.id);
end $$;

revoke all on function public.host_rename_team(text, text, uuid, text), public.host_remove_team(text, text, uuid) from public;
grant execute on function public.host_rename_team(text, text, uuid, text), public.host_remove_team(text, text, uuid) to anon, authenticated;
