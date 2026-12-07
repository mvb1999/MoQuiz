-- =====================================================================
-- MOQUIZ Datenbank, Version 6: Raum schliessen
--   Der Host löscht den Raum. Teams, Antworten, Teambilder und Zugänge
--   werden über "on delete cascade" mitgelöscht. Die Geräte im Raum
--   erfahren es sofort über den Broadcast-Kanal und spätestens bei der
--   nächsten Aktualisierung.
-- =====================================================================

create function public.host_close_room(p_code text, p_host_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  r := private.host_room(p_code, p_host_secret);
  delete from public.rooms where id = r.id;
end $$;

revoke all on function public.host_close_room(text, text) from public;
grant execute on function public.host_close_room(text, text) to anon, authenticated;
