-- =====================================================================
-- MOQUIZ Datenbank, Version 3: Farbfrage
--   Ein Logo, bei dem eine Farbe grau ist. Die Teams stellen die Farbe
--   mit Reglern ein, gewertet wird der Farbabstand (CIEDE2000).
--
--   color_task = { grey_url, mask_url, pick: [x, y], tol }
--     grey_url  Bild, in dem die gesuchte Farbe grau ist (sehen die Teams)
--     mask_url  Maske: weisse Pixel mit Deckkraft = Anteil der gesuchten Farbe
--     pick, tol Nur für den Editor (wo getippt wurde, wie grosszügig)
--   image_url bleibt das Original, correct_answer die Farbe als #RRGGBB.
--   Die Handys erhalten nur grey_url und mask_url, nie das Original.
-- =====================================================================

alter table private.quiz_questions
  add column color_task jsonb check (
    color_task is null or (
      jsonb_typeof(color_task) = 'object'
      and (color_task->>'grey_url') ~ '^https://' and char_length(color_task->>'grey_url') <= 1000
      and (color_task->>'mask_url') ~ '^https://' and char_length(color_task->>'mask_url') <= 1000));

-- Bereinigt eine Farbaufgabe aus dem Editor; ungültige Angaben ergeben null
create function private.clean_color_task(p jsonb, p_correct text) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when jsonb_typeof(p) = 'object'
      and coalesce(p->>'grey_url', '') ~ '^https://' and char_length(p->>'grey_url') <= 1000
      and coalesce(p->>'mask_url', '') ~ '^https://' and char_length(p->>'mask_url') <= 1000
      and coalesce(p_correct, '') ~* '^#[0-9a-f]{6}$'
    then jsonb_strip_nulls(jsonb_build_object(
      'grey_url', p->>'grey_url',
      'mask_url', p->>'mask_url',
      'pick', case when jsonb_typeof(p->'pick') = 'array' and jsonb_array_length(p->'pick') = 2
                    and jsonb_typeof(p->'pick'->0) = 'number' and jsonb_typeof(p->'pick'->1) = 'number'
               then p->'pick' end,
      'tol', case when jsonb_typeof(p->'tol') = 'number' then p->'tol' end))
  end
$$;

create or replace function public.get_quiz_set_for_edit(p_quiz_set_id uuid, p_owner_secret text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s private.quiz_sets;
begin
  select * into s from private.quiz_sets where id = p_quiz_set_id and owner_id = auth.uid();
  if not found then raise exception 'Quiz nicht gefunden.'; end if;
  return jsonb_build_object(
    'id', s.id, 'title', s.title,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'title', c.title, 'position', c.position,
        'questions', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', q.id, 'position', q.position, 'points', q.points, 'prompt', q.prompt,
            'correct_answer', q.correct_answer, 'image_url', q.image_url, 'audio_url', q.audio_url,
            'color_task', q.color_task,
            'question_type', q.question_type, 'duration_seconds', q.duration_seconds) order by q.position)
          from private.quiz_questions q where q.category_id = c.id), '[]'::jsonb)) order by c.position)
      from private.quiz_categories c where c.quiz_set_id = s.id), '[]'::jsonb));
end $$;

create or replace function public.save_quiz_set(p_quiz_set_id uuid, p_owner_secret text, p_title text, p_board jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_title text := trim(coalesce(p_title, ''));
  cat jsonb; ci bigint; q jsonb; qi bigint; v_cat uuid; v_type text; v_img text; v_audio text; v_correct text; v_color jsonb;
begin
  perform 1 from private.quiz_sets where id = p_quiz_set_id and owner_id = auth.uid() for update;
  if not found then raise exception 'Quiz nicht gefunden.'; end if;
  if v_title = '' then raise exception 'Bitte einen Titel eingeben.'; end if;
  if jsonb_typeof(p_board) <> 'array' then raise exception 'Ungültige Quizdaten.'; end if;
  if jsonb_array_length(p_board) > 20 then raise exception 'Ein Quiz kann höchstens 20 Kategorien haben.'; end if;

  update private.quiz_sets set title = left(v_title, 120), updated_at = now() where id = p_quiz_set_id;
  delete from private.quiz_categories where quiz_set_id = p_quiz_set_id;

  for cat, ci in select value, ordinality from jsonb_array_elements(p_board) with ordinality loop
    if jsonb_typeof(cat->'questions') = 'array' and jsonb_array_length(cat->'questions') > 20 then
      raise exception 'Eine Kategorie kann höchstens 20 Fragen haben.';
    end if;
    insert into private.quiz_categories (quiz_set_id, title, position)
    values (p_quiz_set_id, left(coalesce(nullif(trim(cat->>'title'), ''), 'Kategorie ' || ci), 80), ci)
    returning id into v_cat;
    for q, qi in select value, ordinality from jsonb_array_elements(coalesce(cat->'questions', '[]'::jsonb)) with ordinality loop
      v_type := coalesce(q->>'question_type', 'all');
      if v_type not in ('all', 'team', 'buzzer') then v_type := 'all'; end if;
      v_img := nullif(trim(coalesce(q->>'image_url', '')), '');
      if v_img is not null and (v_img !~ '^https://' or char_length(v_img) > 1000) then v_img := null; end if;
      v_audio := nullif(trim(coalesce(q->>'audio_url', '')), '');
      if v_audio is not null and (v_audio !~ '^https://' or char_length(v_audio) > 1000) then v_audio := null; end if;
      v_correct := left(coalesce(q->>'correct_answer', ''), 500);
      v_color := private.clean_color_task(q->'color_task', trim(v_correct));
      if v_color is not null then v_correct := upper(trim(v_correct)); end if;
      insert into private.quiz_questions (category_id, position, points, prompt, correct_answer, image_url, audio_url, color_task, question_type, duration_seconds)
      values (
        v_cat, qi,
        least(100000, greatest(0, coalesce((q->>'points')::numeric, 100)::int)),
        left(coalesce(q->>'prompt', ''), 2000),
        v_correct, v_img, v_audio, v_color, v_type,
        least(600, greatest(5, coalesce((q->>'duration_seconds')::numeric, 30)::int))
      );
    end loop;
  end loop;
end $$;

create or replace function public.host_get_board(p_code text, p_host_secret text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.rooms := private.host_room(p_code, p_host_secret);
begin
  return jsonb_build_object('categories', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'quiz_set_id', c.quiz_set_id, 'title', c.title, 'position', c.position,
      'questions', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', q.id, 'category_id', q.category_id, 'position', q.position, 'points', q.points,
          'prompt', q.prompt, 'image_url', q.image_url, 'audio_url', q.audio_url, 'color_task', q.color_task,
          'question_type', q.question_type, 'duration_seconds', q.duration_seconds) order by q.position)
        from private.quiz_questions q where q.category_id = c.id), '[]'::jsonb)) order by c.position)
    from private.quiz_categories c where c.quiz_set_id = r.quiz_set_id), '[]'::jsonb));
end $$;

-- Handy: bei Farbfragen nur die graue Version und die Maske, nie das Original
create or replace function public.player_get_active_question(p_code text, p_team_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare ctx record; q private.quiz_questions; v_cat text;
begin
  select * into ctx from private.team_room(p_code, p_team_token);
  if (ctx.r).active_question_id is null then return null; end if;
  select * into q from private.quiz_questions where id = (ctx.r).active_question_id;
  if not found then return null; end if;
  select title into v_cat from private.quiz_categories where id = q.category_id;
  return jsonb_build_object(
    'id', q.id, 'category_id', q.category_id, 'category_title', v_cat, 'prompt', q.prompt,
    'image_url', case when q.color_task is null then q.image_url end,
    'color_task', case when q.color_task is not null then
      jsonb_build_object('grey_url', q.color_task->>'grey_url', 'mask_url', q.color_task->>'mask_url') end,
    'has_audio', q.audio_url is not null, 'points', q.points, 'question_type', q.question_type,
    'duration_seconds', q.duration_seconds,
    'has_buzzed', exists (select 1 from private.buzzes b where b.room_id = (ctx.r).id and b.question_id = q.id and b.team_id = ctx.team_id),
    'fifty_hidden', coalesce((select to_jsonb(j.hidden) from private.joker_uses j
      where j.room_id = (ctx.r).id and j.question_id = q.id and j.team_id = ctx.team_id and j.kind = 'fifty'), '[]'::jsonb));
end $$;

revoke all on function private.clean_color_task(jsonb, text) from public;
