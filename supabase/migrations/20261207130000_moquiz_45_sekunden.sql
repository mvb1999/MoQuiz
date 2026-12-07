-- =====================================================================
-- MOQUIZ Datenbank, Version 4: einheitliche Antwortzeit
--   * Jede Frage hat 45 Sekunden.
--   * Haben alle geantwortet, die antworten dürfen (ein Team, der Buzzer-
--     Gewinner oder bei «Alle antworten» alle Teams), endet die Zeit sofort.
--     Bei «Alle antworten» werden die Antworten dann direkt aufgedeckt.
-- =====================================================================

update private.quiz_questions set duration_seconds = 45 where duration_seconds <> 45;
alter table private.quiz_questions alter column duration_seconds set default 45;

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
        45
      );
    end loop;
  end loop;
end $$;

create or replace function public.submit_answer(p_code text, p_team_token text, p_answer text) returns void
language plpgsql security definer set search_path = '' as $$
declare ctx record; q private.quiz_questions; n int;
begin
  select * into ctx from private.team_room(p_code, p_team_token);
  -- Raum sperren, damit gleichzeitige Abgaben nacheinander zählen
  perform 1 from public.rooms where id = (ctx.r).id for update;
  select * into ctx from private.team_room(p_code, p_team_token);
  q := private.active_question(ctx.r);
  if q.question_type = 'team' and (ctx.r).active_team_id is distinct from ctx.team_id then
    raise exception 'Diese Frage geht an ein anderes Team.';
  end if;
  if q.question_type = 'buzzer' and (ctx.r).buzzer_winner_team_id is distinct from ctx.team_id then
    raise exception 'Nur das Team, das zuerst gebuzzert hat, darf antworten.';
  end if;
  if (ctx.r).question_revealed then raise exception 'Die Antworten wurden bereits aufgedeckt.'; end if;
  if not (ctx.r).question_paused and (ctx.r).question_ends_at is not null and now() > (ctx.r).question_ends_at + interval '5 seconds' then
    raise exception 'Die Zeit ist abgelaufen.';
  end if;
  insert into private.submissions (room_id, question_id, team_id, answer_text, submitted_at)
  values ((ctx.r).id, q.id, ctx.team_id, left(coalesce(p_answer, ''), 1000), now())
  on conflict (room_id, question_id, team_id) do update
    set answer_text = excluded.answer_text, submitted_at = excluded.submitted_at
    where private.submissions.submitted_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Ihr habt schon geantwortet.'; end if;

  -- Alle, die antworten dürfen, haben geantwortet: Zeit sofort beenden
  if q.question_type <> 'all' or not exists (
    select 1 from public.teams t
    where t.room_id = (ctx.r).id
      and not exists (select 1 from private.submissions s
                      where s.room_id = (ctx.r).id and s.question_id = q.id and s.team_id = t.id and s.submitted_at is not null)
  ) then
    update public.rooms set
      question_ends_at = case when question_ends_at is null then now() else least(question_ends_at, now()) end,
      question_paused = false, paused_remaining_seconds = null,
      question_revealed = question_revealed or q.question_type = 'all',
      updated_at = now()
    where id = (ctx.r).id;
  else
    perform private.touch_room((ctx.r).id);
  end if;
end $$;
