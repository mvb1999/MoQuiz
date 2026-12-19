-- =====================================================================
-- MOQUIZ Datenbank, Version 16: Versionen eines Quiz
--   Bevor save_quiz_set ein Quiz überschreibt, landet der bisherige Stand
--   (Titel und Board als JSON) in private.quiz_versions. Pro Quiz bleiben die
--   letzten 30 Versionen. Wiederherstellen speichert die Version über
--   save_quiz_set, legt also den aktuellen Stand vorher selbst als Version ab.
--   get_quiz_set_for_edit liefert neu updated_at (für den Entwurf-Dialog).
-- =====================================================================

create table if not exists private.quiz_versions (
  id uuid primary key default gen_random_uuid(),
  quiz_set_id uuid not null references private.quiz_sets(id) on delete cascade,
  title text not null,
  board jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists quiz_versions_set_idx on private.quiz_versions (quiz_set_id, created_at desc);
alter table private.quiz_versions enable row level security;

-- Board im Format, das save_quiz_set annimmt
create or replace function private.quiz_board_json(p_quiz_set_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'title', c.title, 'color', c.color, 'image_url', c.image_url,
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'points', q.points, 'prompt', q.prompt, 'correct_answer', q.correct_answer,
        'image_url', q.image_url, 'audio_url', q.audio_url, 'color_task', q.color_task,
        'question_type', q.question_type) order by q.position)
      from private.quiz_questions q where q.category_id = c.id), '[]'::jsonb)) order by c.position), '[]'::jsonb)
  from private.quiz_categories c where c.quiz_set_id = p_quiz_set_id;
$$;

create or replace function private.snapshot_quiz_set(p_quiz_set_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_title text; v_board jsonb; last private.quiz_versions;
begin
  select title into v_title from private.quiz_sets where id = p_quiz_set_id;
  if not found then return; end if;
  v_board := private.quiz_board_json(p_quiz_set_id);
  if jsonb_array_length(v_board) = 0 then return; end if;   -- neues, noch leeres Quiz
  select * into last from private.quiz_versions where quiz_set_id = p_quiz_set_id order by created_at desc, id desc limit 1;
  if found and last.title = v_title and last.board = v_board then return; end if;   -- unverändert seit der letzten Version
  insert into private.quiz_versions (quiz_set_id, title, board) values (p_quiz_set_id, v_title, v_board);
  delete from private.quiz_versions where id in (
    select id from private.quiz_versions where quiz_set_id = p_quiz_set_id
    order by created_at desc, id desc offset 30);
end $$;
revoke all on function private.snapshot_quiz_set(uuid), private.quiz_board_json(uuid) from public;

create or replace function public.save_quiz_set(p_quiz_set_id uuid, p_owner_secret text, p_title text, p_board jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_title text := trim(coalesce(p_title, ''));
  cat jsonb; ci bigint; q jsonb; qi bigint; v_cat uuid; v_type text; v_img text; v_audio text; v_correct text; v_color jsonb; v_ccol text; v_cimg text;
begin
  perform 1 from private.quiz_sets where id = p_quiz_set_id and owner_id = auth.uid() for update;
  if not found then raise exception 'Quiz nicht gefunden.'; end if;
  if v_title = '' then raise exception 'Bitte einen Titel eingeben.'; end if;
  -- bisherigen Stand als Version ablegen, bevor er überschrieben wird
  perform private.snapshot_quiz_set(p_quiz_set_id);
  if jsonb_typeof(p_board) <> 'array' then raise exception 'Ungültige Quizdaten.'; end if;
  if jsonb_array_length(p_board) > 20 then raise exception 'Ein Quiz kann höchstens 20 Kategorien haben.'; end if;

  update private.quiz_sets set title = left(v_title, 120), updated_at = now() where id = p_quiz_set_id;
  delete from private.quiz_categories where quiz_set_id = p_quiz_set_id;

  for cat, ci in select value, ordinality from jsonb_array_elements(p_board) with ordinality loop
    if jsonb_typeof(cat->'questions') = 'array' and jsonb_array_length(cat->'questions') > 20 then
      raise exception 'Eine Kategorie kann höchstens 20 Fragen haben.';
    end if;
    v_ccol := lower(nullif(trim(coalesce(cat->>'color', '')), ''));
    if v_ccol is not null and v_ccol !~ '^#[0-9a-f]{6}$' then v_ccol := null; end if;
    v_cimg := nullif(trim(coalesce(cat->>'image_url', '')), '');
    if v_cimg is not null and (v_cimg !~ '^https://' or char_length(v_cimg) > 1000) then v_cimg := null; end if;
    insert into private.quiz_categories (quiz_set_id, title, position, color, image_url)
    values (p_quiz_set_id, left(coalesce(nullif(trim(cat->>'title'), ''), 'Kategorie ' || ci), 80), ci, v_ccol, v_cimg)
    returning id into v_cat;
    for q, qi in select value, ordinality from jsonb_array_elements(coalesce(cat->'questions', '[]'::jsonb)) with ordinality loop
      v_type := coalesce(q->>'question_type', 'all');
      if v_type not in ('all', 'team', 'buzzer') then v_type := 'all'; end if;
      v_img := nullif(trim(coalesce(q->>'image_url', '')), '');
      if v_img is not null and (v_img !~ '^https://' or char_length(v_img) > 1000) then v_img := null; end if;
      v_audio := nullif(trim(coalesce(q->>'audio_url', '')), '');
      if v_audio is not null and (v_audio !~ '^https://' or char_length(v_audio) > 1000) then v_audio := null; end if;
      v_correct := left(coalesce(q->>'correct_answer', ''), 20000);
      v_color := private.clean_color_task(q->'color_task', trim(v_correct));
      if v_color is not null then v_correct := upper(trim(v_correct)); end if;
      insert into private.quiz_questions (category_id, position, points, prompt, correct_answer, image_url, audio_url, color_task, question_type, duration_seconds)
      values (
        v_cat, qi,
        least(100000, greatest(0, coalesce((q->>'points')::numeric, 100)::int)),
        left(coalesce(q->>'prompt', ''), 2000),
        v_correct, v_img, v_audio, v_color, v_type,
        45
      );
    end loop;
  end loop;
end $$;


create or replace function public.get_quiz_set_for_edit(p_quiz_set_id uuid, p_owner_secret text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s private.quiz_sets;
begin
  select * into s from private.quiz_sets where id = p_quiz_set_id and owner_id = auth.uid();
  if not found then raise exception 'Quiz nicht gefunden.'; end if;
  return jsonb_build_object(
    'id', s.id, 'title', s.title, 'updated_at', s.updated_at,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'title', c.title, 'position', c.position, 'color', c.color, 'image_url', c.image_url,
        'questions', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', q.id, 'position', q.position, 'points', q.points, 'prompt', q.prompt,
            'correct_answer', q.correct_answer, 'image_url', q.image_url, 'audio_url', q.audio_url,
            'color_task', q.color_task,
            'question_type', q.question_type, 'duration_seconds', q.duration_seconds) order by q.position)
          from private.quiz_questions q where q.category_id = c.id), '[]'::jsonb)) order by c.position)
      from private.quiz_categories c where c.quiz_set_id = s.id), '[]'::jsonb));
end $$;


create or replace function public.list_quiz_versions(p_quiz_set_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform 1 from private.quiz_sets where id = p_quiz_set_id and owner_id = auth.uid();
  if not found then raise exception 'Quiz nicht gefunden.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', v.id, 'created_at', v.created_at, 'title', v.title,
      'categories', jsonb_array_length(v.board),
      'questions', (select coalesce(sum(jsonb_array_length(coalesce(c->'questions', '[]'::jsonb))), 0)::int from jsonb_array_elements(v.board) c))
      order by v.created_at desc, v.id desc)
    from private.quiz_versions v where v.quiz_set_id = p_quiz_set_id), '[]'::jsonb);
end $$;

create or replace function public.restore_quiz_version(p_quiz_set_id uuid, p_version_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v private.quiz_versions;
begin
  perform 1 from private.quiz_sets where id = p_quiz_set_id and owner_id = auth.uid();
  if not found then raise exception 'Quiz nicht gefunden.'; end if;
  select * into v from private.quiz_versions where id = p_version_id and quiz_set_id = p_quiz_set_id;
  if not found then raise exception 'Version nicht gefunden.'; end if;
  perform public.save_quiz_set(p_quiz_set_id, '', v.title, v.board);   -- legt den aktuellen Stand vorher als Version ab
end $$;

revoke all on function public.list_quiz_versions(uuid), public.restore_quiz_version(uuid, uuid) from public;
do $$ begin
  execute 'revoke all on function public.list_quiz_versions(uuid), public.restore_quiz_version(uuid, uuid) from anon';
exception when undefined_object then null; end $$;
grant execute on function public.list_quiz_versions(uuid), public.restore_quiz_version(uuid, uuid) to authenticated;
