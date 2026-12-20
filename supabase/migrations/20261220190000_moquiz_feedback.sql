-- =====================================================================
-- MOQUIZ Datenbank, Version 18: Feedback und Postfach
--   Alle (auch ohne Konto) können über «Feedback geben» eine Nachricht
--   schicken, freiwillig mit Name oder E-Mail für eine Antwort. Dazu
--   speichert die Seite, wo die Nachricht entstand (z.B. «Handy, Raum
--   ABCD»). Lesen, als gelesen markieren und löschen dürfen nur Admins
--   (private.admins, siehe Version 13) im Postfach.
-- =====================================================================

create table private.feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  message text not null check (char_length(message) between 1 and 2000),
  contact text check (contact is null or char_length(contact) <= 200),
  context text check (context is null or char_length(context) <= 200),
  user_id uuid references auth.users(id) on delete set null,
  read_at timestamptz
);
create index feedback_created_idx on private.feedback (created_at desc);
alter table private.feedback enable row level security;

create function public.send_feedback(p_message text, p_contact text default null, p_context text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_msg text := left(trim(coalesce(p_message, '')), 2000);
begin
  if v_msg = '' then raise exception 'Bitte schreib zuerst eine Nachricht.'; end if;
  -- einfache Bremse gegen Massen-Nachrichten
  if (select count(*) from private.feedback where created_at > now() - interval '10 minutes') >= 60 then
    raise exception 'Gerade kommen sehr viele Nachrichten an. Bitte versuch es später nochmals.';
  end if;
  insert into private.feedback (message, contact, context, user_id)
  values (v_msg, nullif(left(trim(coalesce(p_contact, '')), 200), ''), nullif(left(trim(coalesce(p_context, '')), 200), ''), auth.uid());
end $$;

create function public.admin_feedback() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.admins where user_id = auth.uid()) then raise exception 'Kein Zugriff.'; end if;
  return jsonb_build_object(
    'unread', (select count(*) from private.feedback where read_at is null),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'at', f.created_at, 'message', f.message, 'contact', f.contact,
                                                           'context', f.context, 'read', f.read_at is not null) order by f.created_at desc)
                       from (select * from private.feedback order by created_at desc limit 500) f), '[]'::jsonb));
end $$;

create function public.admin_feedback_unread() returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.admins where user_id = auth.uid()) then return 0; end if;
  return (select count(*) from private.feedback where read_at is null);
end $$;

create function public.admin_feedback_mark(p_id uuid, p_read boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.admins where user_id = auth.uid()) then raise exception 'Kein Zugriff.'; end if;
  update private.feedback set read_at = case when p_read then coalesce(read_at, now()) else null end where id = p_id;
end $$;

create function public.admin_feedback_delete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.admins where user_id = auth.uid()) then raise exception 'Kein Zugriff.'; end if;
  delete from private.feedback where id = p_id;
end $$;

revoke all on function public.send_feedback(text, text, text), public.admin_feedback(), public.admin_feedback_unread(),
  public.admin_feedback_mark(uuid, boolean), public.admin_feedback_delete(uuid) from public;
grant execute on function public.send_feedback(text, text, text) to anon, authenticated;
grant execute on function public.admin_feedback(), public.admin_feedback_unread(), public.admin_feedback_mark(uuid, boolean),
  public.admin_feedback_delete(uuid) to authenticated;
