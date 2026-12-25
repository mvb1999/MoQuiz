-- =====================================================================
-- MOQUIZ Datenbank, Version 19: Quiz teilen per Link
--   Der Besitzer erzeugt pro Quiz einen Teilen-Schlüssel (24 Hex-Zeichen,
--   96 Bit Zufall). Wer den Link kennt, sieht eine Vorschau ohne Fragen und
--   Lösungen (Titel, Kategorien, Anzahl Fragen) und kann angemeldet eine
--   eigene, unabhängige Kopie übernehmen. Der Besitzer kann den Link
--   zurückziehen; übernommene Kopien bleiben. Bilder und Audios teilen sich
--   Original und Kopie über dieselben Adressen (gelöscht wird nichts davon).
-- =====================================================================

alter table private.quiz_sets add column if not exists share_token text;
create unique index if not exists quiz_sets_share_token_idx on private.quiz_sets (share_token) where share_token is not null;
alter table private.quiz_sets drop constraint if exists quiz_sets_share_token_check;
alter table private.quiz_sets add constraint quiz_sets_share_token_check check (share_token is null or share_token ~ '^[0-9a-f]{24}$');

-- Liefert den Teilen-Schlüssel eines eigenen Quiz; mit p_create erzeugt sie ihn, falls er fehlt
create function public.quiz_share_token(p_quiz_set_id uuid, p_create boolean default true) returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text;
begin
  select share_token into v_token from private.quiz_sets where id = p_quiz_set_id and owner_id = auth.uid() for update;
  if not found then raise exception 'Quiz nicht gefunden.'; end if;
  if v_token is null and p_create then
    v_token := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12) || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
    update private.quiz_sets set share_token = v_token where id = p_quiz_set_id;
  end if;
  return v_token;
end $$;

create function public.revoke_quiz_share(p_quiz_set_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update private.quiz_sets set share_token = null where id = p_quiz_set_id and owner_id = auth.uid();
  if not found then raise exception 'Quiz nicht gefunden.'; end if;
end $$;

-- Vorschau für den Link: keine Fragen, keine Lösungen, kein Besitzername
create function public.shared_quiz_preview(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s private.quiz_sets;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{24}$' then raise exception 'Dieser Link ist ungültig oder wurde zurückgezogen.'; end if;
  select * into s from private.quiz_sets where share_token = p_token;
  if not found then raise exception 'Dieser Link ist ungültig oder wurde zurückgezogen.'; end if;
  return jsonb_build_object(
    'title', s.title,
    'own', coalesce(s.owner_id = auth.uid(), false),
    'categories', coalesce((select jsonb_agg(c.title order by c.position) from private.quiz_categories c where c.quiz_set_id = s.id), '[]'::jsonb),
    'questions', (select count(*) from private.quiz_questions q join private.quiz_categories c on c.id = q.category_id where c.quiz_set_id = s.id));
end $$;

-- Übernimmt eine eigene Kopie ins Konto des angemeldeten Nutzers
create function public.import_shared_quiz(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); s private.quiz_sets; v_id uuid; c private.quiz_categories; v_cat uuid;
begin
  if uid is null then raise exception 'Bitte zuerst anmelden.'; end if;
  if coalesce(p_token, '') !~ '^[0-9a-f]{24}$' then raise exception 'Dieser Link ist ungültig oder wurde zurückgezogen.'; end if;
  select * into s from private.quiz_sets where share_token = p_token;
  if not found then raise exception 'Dieser Link ist ungültig oder wurde zurückgezogen.'; end if;
  if (select count(*) from private.quiz_sets where owner_id = uid) >= 200 then raise exception 'Du hast bereits 200 Quiz gespeichert.'; end if;
  insert into private.quiz_sets (owner_id, title) values (uid, s.title) returning id into v_id;
  for c in select * from private.quiz_categories where quiz_set_id = s.id order by position loop
    insert into private.quiz_categories (quiz_set_id, title, position, color, image_url)
    values (v_id, c.title, c.position, c.color, c.image_url) returning id into v_cat;
    insert into private.quiz_questions (category_id, position, points, prompt, correct_answer, image_url, audio_url, color_task, question_type, duration_seconds)
    select v_cat, q.position, q.points, q.prompt, q.correct_answer, q.image_url, q.audio_url, q.color_task, q.question_type, q.duration_seconds
    from private.quiz_questions q where q.category_id = c.id;
  end loop;
  return v_id;
end $$;

revoke all on function public.quiz_share_token(uuid, boolean), public.revoke_quiz_share(uuid),
  public.shared_quiz_preview(text), public.import_shared_quiz(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.quiz_share_token(uuid, boolean), public.revoke_quiz_share(uuid), public.import_shared_quiz(text) from anon';
  end if;
end $$;
grant execute on function public.shared_quiz_preview(text) to anon, authenticated;
grant execute on function public.quiz_share_token(uuid, boolean), public.revoke_quiz_share(uuid), public.import_shared_quiz(text) to authenticated;
