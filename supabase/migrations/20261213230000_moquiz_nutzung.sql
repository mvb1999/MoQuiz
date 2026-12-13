-- =====================================================================
-- MOQUIZ Datenbank, Version 13: Nutzungsmessung ohne Personendaten
--   Gezählt wird nur pro Tag: neue Konten, neue Quizze, eröffnete Räume,
--   gespielte Abende, Fragen, Teams, Antworten und wie viele Hosts aktiv
--   waren. Keine Namen, keine E-Mail-Adressen, keine Quiztitel, keine
--   Antworten, keine Kennungen, die sich über Tage verknüpfen lassen.
--   Aktive Hosts werden nur als Tages-Hash gezählt (md5 von Konto und Tag)
--   und nach 35 Tagen gelöscht.
--   Lesen darf nur, wer als Admin eingetragen ist (einmaliger Code).
-- =====================================================================

create table private.usage_daily (
  day     date   not null,
  metric  text   not null,
  value   bigint not null default 0,
  primary key (day, metric)
);
create table private.usage_host_day (
  day   date not null,
  hash  text not null,
  primary key (day, hash)
);
create table private.admins (user_id uuid primary key references auth.users(id) on delete cascade);
create table private.admin_setup (code_hash text primary key);
alter table private.usage_daily enable row level security;
alter table private.usage_host_day enable row level security;
alter table private.admins enable row level security;
alter table private.admin_setup enable row level security;

create function private.bump(p_metric text, p_by bigint default 1) returns void
language sql security definer set search_path = '' as $$
  insert into private.usage_daily (day, metric, value) values ((now() at time zone 'Europe/Zurich')::date, p_metric, p_by)
  on conflict (day, metric) do update set value = private.usage_daily.value + excluded.value;
$$;

create function private.usage_room_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform private.bump('rooms'); return new; end $$;
create function private.usage_host_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d date := (now() at time zone 'Europe/Zurich')::date;
begin
  insert into private.usage_host_day (day, hash) values (d, md5(new.owner_id::text || d::text)) on conflict do nothing;
  delete from private.usage_host_day where day < d - 35;
  return new;
end $$;
create function private.usage_team_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform private.bump('teams'); return new; end $$;
create function private.usage_question_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.bump('questions');
  if not exists (select 1 from private.used_questions where room_id = new.room_id and question_id <> new.question_id) then
    perform private.bump('games');
  end if;
  return new;
end $$;
create function private.usage_answer_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform private.bump('answers'); return new; end $$;
create function private.usage_quiz_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform private.bump('quizzes'); return new; end $$;
create function private.usage_user_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform private.bump('signups'); return new; end $$;

create trigger usage_room after insert on public.rooms for each row execute function private.usage_room_insert();
create trigger usage_host after insert on private.room_hosts for each row execute function private.usage_host_insert();
create trigger usage_team after insert on public.teams for each row execute function private.usage_team_insert();
create trigger usage_question after insert on private.used_questions for each row execute function private.usage_question_insert();
create trigger usage_answer after insert on private.submissions for each row execute function private.usage_answer_insert();
create trigger usage_quiz after insert on private.quiz_sets for each row execute function private.usage_quiz_insert();
create trigger usage_user after insert on auth.users for each row execute function private.usage_user_insert();

-- Bisherige Konten und Quizze nachtragen (nur Anzahl pro Tag)
insert into private.usage_daily (day, metric, value)
select (created_at at time zone 'Europe/Zurich')::date, 'signups', count(*) from auth.users group by 1
on conflict (day, metric) do update set value = excluded.value;
insert into private.usage_daily (day, metric, value)
select (created_at at time zone 'Europe/Zurich')::date, 'quizzes', count(*) from private.quiz_sets group by 1
on conflict (day, metric) do update set value = excluded.value;

-- Admin werden: einmaliger Code, danach ist der Code verbraucht. Der Code-Hash wird
-- ausserhalb des Repos eingetragen (insert into private.admin_setup ...), nie hier.

create function public.admin_claim(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Bitte zuerst anmelden.'; end if;
  delete from private.admin_setup where code_hash = encode(sha256(convert_to(upper(trim(coalesce(p_code, ''))), 'UTF8')), 'hex');
  if not found then raise exception 'Code ungültig oder schon verwendet.'; end if;
  insert into private.admins (user_id) values (auth.uid()) on conflict do nothing;
  return true;
end $$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.admins where user_id = auth.uid());
$$;

-- Nur Summen: pro Tag und gesamt, nichts, was auf eine Person zeigt
create function public.admin_usage(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from date := (now() at time zone 'Europe/Zurich')::date - greatest(1, least(coalesce(p_days, 30), 365)) + 1;
begin
  if not exists (select 1 from private.admins where user_id = auth.uid()) then raise exception 'Kein Zugriff.'; end if;
  return jsonb_build_object(
    'from', v_from,
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'metric', d.metric, 'value', d.value) order by d.day)
                      from private.usage_daily d where d.day >= v_from), '[]'::jsonb),
    'hosts', coalesce((select jsonb_agg(jsonb_build_object('day', h.day, 'value', h.n) order by h.day)
                       from (select day, count(*) n from private.usage_host_day where day >= v_from group by day) h), '[]'::jsonb),
    'totals', jsonb_build_object(
      'accounts', (select count(*) from auth.users),
      'quizzes', (select count(*) from private.quiz_sets),
      'questions', (select count(*) from private.quiz_questions),
      'rooms_open', (select count(*) from public.rooms),
      'games', (select coalesce(sum(value), 0) from private.usage_daily where metric = 'games')));
end $$;

revoke all on function public.admin_claim(text), public.is_admin(), public.admin_usage(int) from public;
grant execute on function public.admin_claim(text), public.is_admin(), public.admin_usage(int) to authenticated;
