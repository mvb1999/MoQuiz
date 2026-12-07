-- =====================================================================
-- MOQUIZ Datenbank, Version 8: längere Lösungen für Aufzählfragen
--   Eine Aufzählfrage mit eigener Liste speichert alle gültigen Antworten
--   (eine pro Zeile) als Lösung. Dafür reichen 500 Zeichen nicht; neu sind
--   bis 20'000 Zeichen erlaubt. Die Teams sehen die Lösung nie.
-- =====================================================================

alter table private.quiz_questions drop constraint quiz_questions_correct_answer_check;
alter table private.quiz_questions add constraint quiz_questions_correct_answer_check check (char_length(correct_answer) <= 20000);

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
