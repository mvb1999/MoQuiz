-- =====================================================================
-- MOQUIZ Datenbank, Version 5: Teambild (Selfie)
--   Das Handy schneidet das Foto quadratisch zu (192 x 192 Pixel, JPEG)
--   und speichert es als Data-URL. Die Bilder liegen getrennt von
--   public.teams, damit Live-Updates klein bleiben; teams.avatar_version
--   zeigt den Geräten nur an, dass sich ein Bild geändert hat.
--   Datenschutz: Teambilder werden nach zwei Tagen gelöscht.
-- =====================================================================

alter table public.teams add column avatar_version int not null default 0;

create table private.team_avatars (
  team_id    uuid primary key references public.teams(id) on delete cascade,
  room_id    uuid not null references public.rooms(id) on delete cascade,
  data       text not null check (char_length(data) <= 80000 and data ~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$'),
  created_at timestamptz not null default now()
);
create index team_avatars_room_idx on private.team_avatars (room_id);
create index team_avatars_created_idx on private.team_avatars (created_at);
alter table private.team_avatars enable row level security;

create function public.player_set_avatar(p_code text, p_team_token text, p_data text) returns void
language plpgsql security definer set search_path = '' as $$
declare ctx record;
begin
  select * into ctx from private.team_room(p_code, p_team_token);
  if coalesce(p_data, '') = '' then
    delete from private.team_avatars where team_id = ctx.team_id;
  else
    if char_length(p_data) > 80000 or p_data !~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$' then
      raise exception 'Das Bild ist zu gross oder ungültig.';
    end if;
    insert into private.team_avatars (team_id, room_id, data) values (ctx.team_id, (ctx.r).id, p_data)
    on conflict (team_id) do update set data = excluded.data, created_at = now();
  end if;
  update public.teams set avatar_version = avatar_version + 1 where id = ctx.team_id;
  -- Datenschutz: alte Teambilder entfernen
  delete from private.team_avatars where created_at < now() - interval '2 days';
end $$;

-- Alle Teambilder eines Raums (die Teams sehen sie ohnehin im Spiel)
create function public.get_team_avatars(p_code text) returns table (team_id uuid, data text)
language sql stable security definer set search_path = '' as $$
  select a.team_id, a.data
  from private.team_avatars a join public.rooms r on r.id = a.room_id
  where r.code = upper(trim(p_code)) and a.created_at > now() - interval '2 days'
$$;

revoke all on function public.player_set_avatar(text, text, text), public.get_team_avatars(text) from public;
grant execute on function public.player_set_avatar(text, text, text), public.get_team_avatars(text) to anon, authenticated;
