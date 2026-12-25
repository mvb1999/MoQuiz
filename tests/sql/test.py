"""Funktionstests der MOQUIZ-Datenbank mit Supabase-ähnlichen Rollen."""
import json, os, sys, time, psycopg

# Verbindung über die üblichen Umgebungsvariablen (PGHOST, PGPORT, PGPASSWORD); siehe run.sh
HOST, PORT = os.environ.get('PGHOST', 'localhost'), os.environ.get('PGPORT', '5432')
DB = os.environ.get('MOQUIZ_TEST_DB', 'moquiz_test')
def dsn(user):
    pw = 'moquiz-test' if user == 'owner' else os.environ.get('PGPASSWORD', '')
    return f"host={HOST} port={PORT} dbname={DB} user={user}" + (f" password={pw}" if pw else '')
DSN = dsn('owner')
U1 = '11111111-1111-1111-1111-111111111111'
U2 = '22222222-2222-2222-2222-222222222222'
fails = 0

def call(role, sql, params=(), uid=None, expect_error=None):
    global fails
    with psycopg.connect(DSN, autocommit=True) as c:
        cur = c.cursor()
        cur.execute(f"set role {role}")
        if uid: cur.execute("select set_config('request.jwt.claims', %s, false)", (json.dumps({'sub': uid}),))
        try:
            cur.execute(sql, params)
            rows = cur.fetchall() if cur.description else None
            if expect_error:
                fails += 1; print('FAIL (kein Fehler erwartet:', expect_error, ')', sql)
            return rows
        except psycopg.Error as e:
            msg = (e.diag.message_primary or str(e))
            if expect_error and expect_error.lower() in msg.lower():
                return msg
            fails += 1; print('FAIL', sql, '->', msg); return None

def check(cond, label):
    global fails
    if cond: print('OK  ', label)
    else: fails += 1; print('FAIL', label)

# ---------- Rechte ----------
call('anon', "select * from private.quiz_sets", expect_error='permission denied')
call('anon', "insert into public.rooms(code) values ('ABCD')", expect_error='permission denied')
call('anon', "select * from public.create_room()", expect_error='permission denied')
call('anon', "select * from public.list_my_quiz_sets()", expect_error='permission denied')
call('authenticated', "select private.random_code()", uid=U1, expect_error='permission denied')
cols = call('anon', "select column_name from information_schema.columns where table_schema='public' and table_name='rooms'")
check(cols is not None and not any('secret' in r[0] for r in cols), 'rooms enthält keine Geheimnisse')

# ---------- Quiz erstellen ----------
qid = call('authenticated', "select quiz_set_id from public.create_quiz_set(%s)", ('Testquiz',), uid=U1)[0][0]
board = [
  {"title": "Geografie", "questions": [
    {"prompt": "Welche Stadt liegt am Bielersee?", "correct_answer": "Biel / Bienne", "image_url": None, "points": 100, "question_type": "all", "duration_seconds": 30},
    {"prompt": "Fluss in Basel?\n\nA) Aare\nB) Rhein", "correct_answer": "B) Rhein", "image_url": "https://x.supabase.co/a.png", "points": 200, "question_type": "buzzer", "duration_seconds": 20},
    {"prompt": "Team-Frage", "correct_answer": "x", "image_url": "javascript:alert(1)", "points": 300, "question_type": "team", "duration_seconds": 3},
  ]},
  {"title": "", "questions": [{"prompt": "Q", "correct_answer": "A", "points": "abc"}]},
]
call('authenticated', "select public.save_quiz_set(%s, '', 'Testquiz 2', %s::jsonb)", (qid, json.dumps(board[:1])), uid=U1)
call('authenticated', "select public.save_quiz_set(%s, '', 'X', %s::jsonb)", (qid, json.dumps(board)), uid=U1, expect_error='invalid input syntax')
call('authenticated', "select public.save_quiz_set(%s, '', 'Testquiz 2', %s::jsonb)", (qid, json.dumps([dict(board[0], color='#FF7A00', image_url='https://x.supabase.co/kat.jpg')] + [{"title": "", "color": "rot; drop table", "image_url": "http://unsicher.ch/a.png", "questions": [{"prompt": "Q", "correct_answer": "A"}]}])), uid=U1)
call('authenticated', "select public.save_quiz_set(%s, '', 'Hack', '[]'::jsonb)", (qid,), uid=U2, expect_error='Quiz nicht gefunden')
lst = call('authenticated', "select * from public.list_my_quiz_sets()", uid=U1)
check(lst and lst[0][1] == 'Testquiz 2', 'Liste zeigt eigenes Quiz')
check(call('authenticated', "select count(*) from public.list_my_quiz_sets()", uid=U2)[0][0] == 0, 'fremde Quiz unsichtbar')
ed = call('authenticated', "select public.get_quiz_set_for_edit(%s, '')", (qid,), uid=U1)[0][0]
qs = ed['categories'][0]['questions']
check(ed['categories'][1]['title'] == 'Kategorie 2', 'leerer Kategoriename wird ersetzt')
check(ed['categories'][0]['color'] == '#ff7a00' and ed['categories'][0]['image_url'] == 'https://x.supabase.co/kat.jpg', 'Version 15: Kategoriefarbe und Bild gespeichert')
check(ed['categories'][1]['color'] is None and ed['categories'][1]['image_url'] is None, 'Version 15: ungültige Farbe und unsichere Bildadresse verworfen')
check(qs[2]['image_url'] is None and all(q['duration_seconds'] == 45 for q in qs), 'unsichere Bild-URL entfernt, immer 45 Sekunden')
check(qs[1]['prompt'].endswith('B) Rhein') and qs[1]['correct_answer'] == 'B) Rhein', 'Multiple Choice bleibt erhalten')
call('authenticated', "select public.get_quiz_set_for_edit(%s, '')", (qid,), uid=U2, expect_error='Quiz nicht gefunden')

# ---------- Raum ----------
room = call('authenticated', "select * from public.create_room()", uid=U1)[0]
rid, code, sec = room
check(len(code) == 4 and len(sec) == 64, f'Raum erstellt ({code})')
call('anon', "select public.host_select_quiz(%s, 'falsch', %s)", (code, qid), expect_error='Kein Zugriff')
other = call('authenticated', "select quiz_set_id from public.create_quiz_set('Fremd')", uid=U2)[0][0]
call('anon', "select public.host_select_quiz(%s, %s, %s)", (code, sec, other), expect_error='Quiz nicht gefunden')
call('anon', "select public.host_select_quiz(%s, %s, %s)", (code, sec, qid))
b = call('anon', "select public.host_get_board(%s, %s)", (code, sec))[0][0]
check(len(b['categories']) == 2 and 'correct_answer' not in json.dumps(b), 'Board ohne Lösungen')
check(b['categories'][0]['color'] == '#ff7a00' and b['categories'][0]['image_url'].endswith('kat.jpg'), 'Version 15: Board liefert Farbe und Bild')
q_all, q_buzz, q_team = [q['id'] for q in b['categories'][0]['questions']]

# ---------- Teams ----------
t1 = call('anon', "select * from public.join_room(%s, %s)", (code.lower(), '🦊 Die Quizzards'))[0]
t2 = call('anon', "select * from public.join_room(%s, %s)", (code, '🐼   Team  Fondue '))[0]
call('anon', "select * from public.join_room(%s, %s)", (code, '🦊 die quizzards'), expect_error='schon vergeben')
call('anon', "select * from public.join_room('ZZZZ', 'x')", expect_error='Raum nicht gefunden')
call('anon', "select * from public.join_room(%s, '   ')", (code,), expect_error='Teamnamen')
names = call('anon', "select name from public.teams where room_id = %s order by joined_at", (rid,))
check([n[0] for n in names] == ['🦊 Die Quizzards', '🐼 Team Fondue'], 'Teamnamen bereinigt')
T1, TOK1 = t1[1], t1[2]; T2, TOK2 = t2[1], t2[2]

# ---------- Frage: Alle antworten ----------
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code, sec, q_all))
r = call('anon', "select phase, question_ends_at is not null, active_question_id from public.rooms where id = %s", (rid,))[0]
check(r[0] == 'question' and r[1] and str(r[2]) == q_all, 'Frage läuft mit Timer')
left0 = call('anon', "select extract(epoch from question_ends_at - now()) from public.rooms where id = %s", (rid,))[0][0]
check(43 <= float(left0) <= 45.5, f'45 Sekunden Antwortzeit ({float(left0):.1f})')
pq = call('anon', "select public.player_get_active_question(%s, %s)", (code, TOK1))[0][0]
check(pq['category_title'] == 'Geografie' and 'correct_answer' not in pq and pq['has_buzzed'] is False, 'Spieler sieht Frage ohne Lösung')
check(pq['category_color'] == '#ff7a00', 'Version 15: Handy kennt die Kategoriefarbe')
call('anon', "select public.player_get_active_question(%s, 'falsch')", (code,), expect_error='nicht mehr in diesem Raum')
call('anon', "select public.submit_answer(%s, %s, 'biel')", (code, TOK1))
call('anon', "select public.submit_answer(%s, %s, 'nochmal')", (code, TOK1), expect_error='schon geantwortet')
r1 = call('anon', "select question_revealed, question_ends_at > now() + interval '30 seconds' from public.rooms where id = %s", (rid,))[0]
check(r1 == (False, True), 'nach der ersten von zwei Antworten läuft die Zeit weiter')
call('anon', "select public.submit_answer(%s, %s, 'Bern')", (code, TOK2))
r2 = call('anon', "select question_revealed, question_ends_at <= now(), question_paused from public.rooms where id = %s", (rid,))[0]
check(r2 == (True, True, False), 'alle haben geantwortet: Zeit endet, Antworten aufgedeckt')
mine = call('anon', "select * from public.get_my_submission(%s, %s)", (code, TOK1))
check(mine and mine[0][0] == 'biel', 'eigene Antwort abrufbar')
subs = call('anon', "select * from public.host_get_submissions(%s, %s)", (code, sec))
check(len(subs) == 2, 'Host sieht beide Antworten')
det = call('anon', "select * from public.host_get_question_details(%s, %s, %s)", (code, sec, q_all))
check(det[0][0] == 'Biel / Bienne', 'Host sieht Lösung')
call('anon', "select public.host_reveal_answers(%s, %s)", (code, sec))
call('anon', "select public.host_grade_submission(%s, %s, %s, 100)", (code, sec, T1))
call('anon', "select public.host_grade_submission(%s, %s, %s, 100)", (code, sec, T1))
call('anon', "select public.host_grade_submission(%s, %s, %s, -100)", (code, sec, T2))
call('anon', "select public.host_grade_submission(%s, %s, %s, 0)", (code, sec, T2))
sc = dict(call('anon', "select id::text, score from public.teams where room_id = %s", (rid,)))
check(sc[T1 if isinstance(T1, str) else str(T1)] == 100 and sc[str(T2)] == 0, 'Neu bewerten ersetzt die Punkte (100 / 0)')
# Pause und Zusatzzeit bei einer Frage, die noch niemand beantwortet hat
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code, sec, q_all))
call('anon', "select public.host_toggle_pause(%s, %s)", (code, sec))
p = call('anon', "select question_paused, paused_remaining_seconds from public.rooms where id = %s", (rid,))[0]
check(p[0] and 40 <= p[1] <= 45, 'Pause speichert Restzeit')
call('anon', "select public.host_add_time(%s, %s, 10)", (code, sec))
call('anon', "select public.host_toggle_pause(%s, %s)", (code, sec))
left = call('anon', "select extract(epoch from question_ends_at - now()) from public.rooms where id = %s", (rid,))[0][0]
check(50 <= float(left) <= 56, 'Weiter mit +10 Sekunden')
call('anon', "select public.host_finish_question(%s, %s)", (code, sec))
used = call('anon', "select * from public.host_get_used_questions(%s, %s)", (code, sec))
check([str(u[0]) for u in used] == [q_all], 'gespielte Frage gemerkt')

# ---------- Buzzer ----------
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code, sec, q_buzz))
call('anon', "select public.submit_answer(%s, %s, 'x')", (code, TOK1), expect_error='zuerst gebuzzert')
call('anon', "select public.buzz(%s, %s)", (code, TOK1))
call('anon', "select public.buzz(%s, %s)", (code, TOK2), expect_error='gesperrt')
r = call('anon', "select buzzer_winner_team_id::text, buzzer_open, question_ends_at is not null from public.rooms where id = %s", (rid,))[0]
check(r[0] == str(T1) and r[1] is False and r[2], 'Buzzer-Gewinner, Timer startet')
call('anon', "select public.host_grade_submission(%s, %s, %s, -200)", (code, sec, T1))
call('anon', "select public.host_reopen_buzzer(%s, %s)", (code, sec))
call('anon', "select public.buzz(%s, %s)", (code, TOK1), expect_error='schon gebuzzert')
hb = call('anon', "select public.player_get_active_question(%s, %s)", (code, TOK1))[0][0]
check(hb['has_buzzed'] is True, 'has_buzzed für Team 1')
call('anon', "select public.buzz(%s, %s)", (code, TOK2))
call('anon', "select public.submit_answer(%s, %s, 'B) Rhein')", (code, TOK2))
call('anon', "select public.host_close_buzzer(%s, %s)", (code, sec))
call('anon', "select public.host_finish_question(%s, %s)", (code, sec))

# ---------- Ein Team ----------
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code, sec, q_team), expect_error='Team für diese Frage')
call('anon', "select public.host_start_question(%s, %s, %s, %s)", (code, sec, q_team, T2))
call('anon', "select public.submit_answer(%s, %s, 'x')", (code, TOK1), expect_error='anderes Team')
call('anon', "select public.submit_answer(%s, %s, 'x')", (code, TOK2))
rt = call('anon', "select question_ends_at <= now(), question_revealed from public.rooms where id = %s", (rid,))[0]
check(rt == (True, False), 'Ein-Team-Frage: Zeit endet nach der Antwort des Teams')
call('anon', "select public.host_award_points(%s, %s, %s, 100)", (code, sec, T2))
call('anon', "select public.host_finish_question(%s, %s)", (code, sec))

# ---------- Zeit abgelaufen ----------
call('postgres' if False else 'anon', "select 1")
with psycopg.connect(dsn(os.environ.get('PGUSER', 'postgres')), autocommit=True) as c:
    c.execute("update public.rooms set active_question_id = %s, phase='question', question_ends_at = now() - interval '10 seconds' where id = %s", (q_all, rid))
call('anon', "select public.submit_answer(%s, %s, 'spät')", (code, TOK2), expect_error='Zeit ist abgelaufen')
call('anon', "select public.host_finish_question(%s, %s)", (code, sec))

# ---------- Löschen ----------
call('authenticated', "select public.delete_quiz_set(%s, '')", (qid,), uid=U2, expect_error='Quiz nicht gefunden')
call('authenticated', "select public.delete_quiz_set(%s, '')", (qid,), uid=U1)
r = call('anon', "select quiz_set_id from public.rooms where id = %s", (rid,))[0]
check(r[0] is None, 'Raum verliert gelöschtes Quiz')
final = call('anon', "select name, score from public.teams where room_id = %s order by joined_at", (rid,))
print('Punkte:', final)
check([s for _, s in final] == [-100, 100], 'Endpunkte stimmen (Team 1: 100 - 200, Team 2: 0 + 100)')

# =================== Version 2: Joker, 50:50, Audio, Rückblick ===================
qid2 = call('authenticated', "select quiz_set_id from public.create_quiz_set('V2')", uid=U1)[0][0]
board2 = [{"title": "Mix", "questions": [
  {"prompt": "Normale Frage", "correct_answer": "ja", "points": 100, "question_type": "all", "duration_seconds": 30, "audio_url": "https://x.supabase.co/song.mp3"},
  {"prompt": "Fluss?\n\nA) Aare\nB) Rhein\nC) Rhone\nD) Limmat", "correct_answer": "B) Rhein", "points": 200, "question_type": "all", "duration_seconds": 30, "audio_url": "http://unsicher.mp3"},
  {"prompt": "Buzzer", "correct_answer": "x", "points": 300, "question_type": "buzzer", "duration_seconds": 30},
  {"prompt": "Team", "correct_answer": "x", "points": 400, "question_type": "team", "duration_seconds": 30},
  {"prompt": "Final", "correct_answer": "x", "points": 500, "question_type": "all", "duration_seconds": 30},
]}]
call('authenticated', "select public.save_quiz_set(%s, '', 'V2', %s::jsonb)", (qid2, json.dumps(board2)), uid=U1)
ed2 = call('authenticated', "select public.get_quiz_set_for_edit(%s, '')", (qid2,), uid=U1)[0][0]
check(ed2['categories'][0]['questions'][0]['audio_url'] == 'https://x.supabase.co/song.mp3' and ed2['categories'][0]['questions'][1]['audio_url'] is None, 'Audio gespeichert, unsichere Audio-URL verworfen')
rm2 = call('authenticated', "select * from public.create_room()", uid=U1)[0]; rid2, code2, sec2 = rm2
a = call('anon', "select * from public.join_room(%s, 'Alpha')", (code2,))[0]; b = call('anon', "select * from public.join_room(%s, 'Beta')", (code2,))[0]
A, TA, B, TB = str(a[1]), a[2], str(b[1]), b[2]
call('anon', "select public.player_arm_joker(%s, %s, 50)", (code2, TA), expect_error='noch nicht begonnen')
call('anon', "select public.host_select_quiz(%s, %s, %s)", (code2, sec2, qid2))
bd = call('anon', "select public.host_get_board(%s, %s)", (code2, sec2))[0][0]
QS = [q['id'] for q in bd['categories'][0]['questions']]
check(bd['categories'][0]['questions'][0]['audio_url'] == 'https://x.supabase.co/song.mp3', 'Host-Board enthält Audio')
call('anon', "select public.player_arm_joker(%s, %s, 50)", (code2, TA), expect_error='zuerst Punkte')
with psycopg.connect(dsn(os.environ.get('PGUSER', 'postgres')), autocommit=True) as c:
    c.execute("update public.teams set score = 300 where room_id = %s", (rid2,))
call('anon', "select public.player_arm_joker(%s, %s, 400)", (code2, TA), expect_error='zwischen 1 und 300')
call('anon', "select public.player_arm_joker(%s, %s, 250)", (code2, TA))
call('anon', "select public.player_arm_joker(%s, %s, 200)", (code2, TA))
st = call('anon', "select joker_state, joker_amount from public.teams where id = %s", (A,))[0]
check(st == ('armed', 200), 'Joker gesetzt und Einsatz geändert (200)')
# Frage 1 (alle): Joker wird eingesetzt
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code2, sec2, QS[0]))
call('anon', "select public.player_arm_joker(%s, %s, 10)", (code2, TB), expect_error='zwischen den Fragen')
st = call('anon', "select joker_state, joker_amount, joker_question_id::text from public.teams where id = %s", (A,))[0]
check(st == ('used', 200, QS[0]), 'Joker bei Fragestart eingesetzt')
pq = call('anon', "select public.player_get_active_question(%s, %s)", (code2, TA))[0][0]
check(pq['has_audio'] is True and 'audio_url' not in pq, 'Spieler weiss von Audio, ohne Datei-Link')
call('anon', "select public.player_use_fifty(%s, %s)", (code2, TA), expect_error='Multiple-Choice')
call('anon', "select public.host_grade_submission(%s, %s, %s, 200)", (code2, sec2, A))
call('anon', "select public.host_finish_question(%s, %s)", (code2, sec2))
call('anon', "select public.player_arm_joker(%s, %s, 100)", (code2, TA), expect_error='schon eingesetzt')
# Frage 2 (MC): 50:50
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code2, sec2, QS[1]))
hid = call('anon', "select public.player_use_fifty(%s, %s)", (code2, TB))[0][0]
check(len(hid) == 2 and 'B' not in hid, f'50:50 blendet zwei falsche Antworten aus {hid}')
pq = call('anon', "select public.player_get_active_question(%s, %s)", (code2, TB))[0][0]
check(sorted(pq['fifty_hidden']) == sorted(hid), '50:50 bleibt nach Neuladen erhalten')
pa = call('anon', "select public.player_get_active_question(%s, %s)", (code2, TA))[0][0]
check(pa['fifty_hidden'] == [], 'andere Teams sehen das 50:50-Ergebnis nicht')
call('anon', "select public.player_use_fifty(%s, %s)", (code2, TB), expect_error='schon eingesetzt')
cols = [r[0] for r in call('anon', "select column_name from information_schema.columns where table_schema='public' and table_name='teams'")]
check('fifty_used' in cols and not any('hidden' in c for c in cols), 'teams zeigt nur, ob 50:50 benutzt wurde')
call('anon', "select public.host_finish_question(%s, %s)", (code2, sec2))
# Buzzer: Joker erst beim Buzzern
call('anon', "select public.player_arm_joker(%s, %s, 100)", (code2, TB))
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code2, sec2, QS[2]))
check(call('anon', "select joker_state from public.teams where id = %s", (B,))[0][0] == 'armed', 'Buzzer: Joker wartet bis zum Buzzern')
call('anon', "select public.buzz(%s, %s)", (code2, TB))
check(call('anon', "select joker_state, joker_question_id::text from public.teams where id = %s", (B,))[0] == ('used', QS[2]), 'Buzzer: Joker beim Buzzern eingesetzt')
call('anon', "select public.host_finish_question(%s, %s)", (code2, sec2))
# Finalrunde: kein Joker-Verbrauch
with psycopg.connect(dsn(os.environ.get('PGUSER', 'postgres')), autocommit=True) as c:
    c.execute("update public.teams set joker_state = 'armed', joker_amount = 50 where id = %s", (B,))
call('anon', "select public.host_start_question(%s, %s, %s, null, true)", (code2, sec2, QS[4]))
check(call('anon', "select joker_state from public.teams where id = %s", (B,))[0][0] == 'armed', 'Finalrunde verbraucht keinen Joker')
call('anon', "select public.player_disarm_joker(%s, %s)", (code2, TB), expect_error='zwischen den Fragen')
call('anon', "select public.host_finish_question(%s, %s)", (code2, sec2))
call('anon', "select public.player_disarm_joker(%s, %s)", (code2, TB))
check(call('anon', "select joker_state from public.teams where id = %s", (B,))[0][0] == 'available', 'Joker zurückgenommen')
# Rückblick
stats = call('anon', "select public.host_get_game_stats(%s, %s)", (code2, sec2))[0][0]
check(len(stats['questions']) == 4 and any(r['points_awarded'] == 200 for r in stats['results']) and len(stats['buzzes']) == 1, 'Rückblick liefert Fragen, Ergebnisse und Buzzer')
call('anon', "select public.host_get_game_stats(%s, 'falsch')", (code2,), expect_error='Kein Zugriff')

# ---------- Version 3: Farbfrage ----------
qid3 = call('authenticated', "select quiz_set_id from public.create_quiz_set('Farben')", uid=U1)[0][0]
CT = {"grey_url": "https://x.supabase.co/grau.png", "mask_url": "https://x.supabase.co/maske.png", "pick": [0.4, 0.6], "tol": 18, "extra": "weg"}
board3 = [{"title": "Logos", "questions": [
  {"prompt": "Welche Farbe fehlt?", "correct_answer": "#d7263d", "image_url": "https://x.supabase.co/original.png", "color_task": CT, "points": 100},
  {"prompt": "Unsichere Maske", "correct_answer": "#112233", "image_url": "https://x.supabase.co/o.png", "color_task": {**CT, "mask_url": "http://boese.ch/m.png"}, "points": 200},
  {"prompt": "Keine Farbe als Lösung", "correct_answer": "Rot", "image_url": "https://x.supabase.co/o.png", "color_task": CT, "points": 300},
]}]
call('authenticated', "select public.save_quiz_set(%s, '', 'Farben', %s::jsonb)", (qid3, json.dumps(board3)), uid=U1)
eq3 = call('authenticated', "select public.get_quiz_set_for_edit(%s, '')", (qid3,), uid=U1)[0][0]['categories'][0]['questions']
check(eq3[0]['color_task'] == {"grey_url": CT['grey_url'], "mask_url": CT['mask_url'], "pick": [0.4, 0.6], "tol": 18}, 'Farbaufgabe gespeichert, fremde Felder entfernt')
check(eq3[0]['correct_answer'] == '#D7263D', 'Farbcode wird einheitlich gross geschrieben')
check(eq3[1]['color_task'] is None and eq3[2]['color_task'] is None, 'unsichere URL oder fehlender Farbcode ergibt keine Farbaufgabe')
call('authenticated', "select public.save_quiz_set(%s, '', 'Farben', %s::jsonb)", (qid3, json.dumps([{"title": "Logos", "questions": [{**board3[0]['questions'][0], "color_task": "kaputt"}]}])), uid=U1)
check(call('authenticated', "select public.get_quiz_set_for_edit(%s, '')", (qid3,), uid=U1)[0][0]['categories'][0]['questions'][0]['color_task'] is None, 'kaputte Farbaufgabe wird ignoriert')
call('authenticated', "select public.save_quiz_set(%s, '', 'Farben', %s::jsonb)", (qid3, json.dumps(board3)), uid=U1)
rm3 = call('authenticated', "select * from public.create_room()", uid=U1)[0]; rid3, code3, sec3 = rm3
call('anon', "select public.host_select_quiz(%s, %s, %s)", (code3, sec3, qid3))
T3 = call('anon', "select * from public.join_room(%s, 'Farbteam')", (code3,))[0]
b3 = call('anon', "select public.host_get_board(%s, %s)", (code3, sec3))[0][0]['categories'][0]['questions']
check(b3[0]['color_task']['pick'] == [0.4, 0.6] and b3[0]['image_url'].endswith('original.png'), 'Host und Beamer erhalten Original und Farbaufgabe')
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code3, sec3, b3[0]['id']))
pq3 = call('anon', "select public.player_get_active_question(%s, %s)", (code3, T3[2]))[0][0]
check(pq3['image_url'] is None, 'Handy erhält bei Farbfragen kein Originalbild')
check(pq3['color_task'] == {"grey_url": CT['grey_url'], "mask_url": CT['mask_url']}, 'Handy erhält nur graue Version und Maske')
check('correct_answer' not in pq3 and 'D7263D' not in json.dumps(pq3).upper(), 'Handy erhält den Farbcode nicht')
call('anon', "select public.submit_answer(%s, %s, '#C81E3A')", (code3, T3[2]))
check(call('anon', "select answer_text from public.get_my_submission(%s, %s)", (code3, T3[2]))[0][0] == '#C81E3A', 'Farbe wird als Antwort gespeichert')
call('anon', "select public.host_finish_question(%s, %s)", (code3, sec3))
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code3, sec3, b3[1]['id']))
pq3b = call('anon', "select public.player_get_active_question(%s, %s)", (code3, T3[2]))[0][0]
check(pq3b['image_url'] is not None and pq3b['color_task'] is None, 'normale Bildfrage bleibt unverändert')
call('anon', "select public.host_finish_question(%s, %s)", (code3, sec3))

# ---------- Version 5: Teambild ----------
import base64
img = 'data:image/jpeg;base64,' + base64.b64encode(b'\xff\xd8\xff' + b'x' * 3000).decode()
call('anon', "select public.player_set_avatar(%s, %s, %s)", (code3, T3[2], img))
av = call('anon', "select team_id::text, data from public.get_team_avatars(%s)", (code3.lower(),))
check(len(av) == 1 and av[0][1] == img, 'Teambild gespeichert und abrufbar')
check(call('anon', "select avatar_version from public.teams where id = %s", (T3[1],))[0][0] == 1, 'teams zeigt nur die Version des Bildes')
cols = [r[0] for r in call('anon', "select column_name from information_schema.columns where table_schema='public' and table_name='teams'")]
check('avatar_version' in cols and not any('data' == c for c in cols), 'das Bild selbst liegt nicht in public.teams')
call('anon', "select public.player_set_avatar(%s, %s, %s)", (code3, T3[2], 'javascript:alert(1)'), expect_error='ungültig')
call('anon', "select public.player_set_avatar(%s, %s, %s)", (code3, T3[2], 'data:image/jpeg;base64,' + 'A' * 90000), expect_error='zu gross')
call('anon', "select public.player_set_avatar(%s, 'falsch', %s)", (code3, img), expect_error='nicht mehr in diesem Raum')
call('anon', "select * from private.team_avatars", expect_error='permission denied')
with psycopg.connect(dsn(os.environ.get('PGUSER', 'postgres')), autocommit=True) as c:
    c.execute("update private.team_avatars set created_at = now() - interval '3 days'")
check(len(call('anon', "select * from public.get_team_avatars(%s)", (code3,))) == 0, 'alte Teambilder werden nicht mehr ausgeliefert')
T4 = call('anon', "select * from public.join_room(%s, 'Zweites Team')", (code3,))[0]
call('anon', "select public.player_set_avatar(%s, %s, %s)", (code3, T4[2], img))
with psycopg.connect(dsn(os.environ.get('PGUSER', 'postgres')), autocommit=True) as c:
    n_av = c.execute("select count(*) from private.team_avatars").fetchone()[0]
check(n_av == 1, f'alte Teambilder werden gelöscht ({n_av} übrig)')
call('anon', "select public.player_set_avatar(%s, %s, '')", (code3, T4[2]))
check(len(call('anon', "select * from public.get_team_avatars(%s)", (code3,))) == 0, 'Teambild entfernen')

# ---------- Version 6: Raum schliessen ----------
call('anon', "select public.player_set_avatar(%s, %s, %s)", (code3, T4[2], img))
call('anon', "select public.host_close_room(%s, 'falsch')", (code3,), expect_error='Kein Zugriff')
call('anon', "select public.host_close_room(%s, %s)", (code3, sec3))
check(len(call('anon', "select * from public.rooms where id = %s", (rid3,))) == 0, 'Raum ist gelöscht')
check(len(call('anon', "select * from public.teams where room_id = %s", (rid3,))) == 0, 'Teams sind mitgelöscht')
with psycopg.connect(dsn(os.environ.get('PGUSER', 'postgres')), autocommit=True) as c:
    left = c.execute("select (select count(*) from private.team_avatars where room_id = %s) + (select count(*) from private.submissions where room_id = %s) + (select count(*) from private.team_tokens where room_id = %s)", (rid3, rid3, rid3)).fetchone()[0]
check(left == 0, f'Antworten, Teambilder und Zugänge sind mitgelöscht ({left} übrig)')
call('anon', "select * from public.submit_answer(%s, %s, 'x')", (code3, T4[2]), expect_error='nicht mehr in diesem Raum')

# ---------- Version 7: Nachbuzzern ----------
call('anon', "select public.host_finish_question(%s, %s)", (code, sec))
g3 = call('anon', "select * from public.join_room(%s, 'Gamma')", (code,))[0]; TG3 = g3[2]
qidR = call('authenticated', "select quiz_set_id from public.create_quiz_set('Nachbuzzern')", uid=U1)[0][0]
call('authenticated', "select public.save_quiz_set(%s, '', 'Nachbuzzern', %s::jsonb)", (qidR, json.dumps([{"title": "Mix", "questions": [
  {"prompt": "Alle", "correct_answer": "x", "points": 100, "question_type": "all"},
  {"prompt": "Team", "correct_answer": "Rhein", "points": 300, "question_type": "team"},
  {"prompt": "Buzzer", "correct_answer": "x", "points": 200, "question_type": "buzzer"}]}])), uid=U1)
call('anon', "select public.host_select_quiz(%s, %s, %s)", (code, sec, qidR))
q_all, q_team, q_buzz = [q['id'] for q in call('anon', "select public.host_get_board(%s, %s)", (code, sec))[0][0]['categories'][0]['questions']]
call('anon', "select public.host_open_rebound(%s, %s)", (code, sec), expect_error='keine Frage')
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code, sec, q_all))
call('anon', "select public.host_open_rebound(%s, %s)", (code, sec), expect_error='nur bei Fragen an ein Team')
call('anon', "select public.host_finish_question(%s, %s)", (code, sec))
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code, sec, q_buzz))
call('anon', "select public.buzz(%s, %s)", (code, TOK1))
call('anon', "select public.host_open_rebound(%s, %s)", (code, sec), expect_error='nur bei Fragen an ein Team')
check(call('anon', "select rebound from public.rooms where id = %s", (rid,))[0][0] is False, 'kein Nachbuzzern bei Buzzer-Fragen')
call('anon', "select public.host_finish_question(%s, %s)", (code, sec))
with psycopg.connect(dsn(os.environ.get('PGUSER', 'postgres')), autocommit=True) as c:
    c.execute("update public.teams set score = 500 where room_id = %s", (rid,))
call('anon', "select public.player_arm_joker(%s, %s, 100)", (code, TOK1))
call('anon', "select public.host_start_question(%s, %s, %s, %s)", (code, sec, q_team, T2))
call('anon', "select public.buzz(%s, %s)", (code, TOK1), expect_error='keine Buzzer-Frage')
call('anon', "select public.submit_answer(%s, %s, 'falsch')", (code, TOK2))
call('anon', "select public.host_grade_submission(%s, %s, %s, -300)", (code, sec, T2))
call('anon', "select public.host_open_rebound(%s, %s)", (code, sec))
rr = call('anon', "select phase, rebound, buzzer_open, buzzer_winner_team_id is null, question_ends_at is null, active_team_id = %s from public.rooms where id = %s", (T2, rid))[0]
check(rr == ('buzzer', True, True, True, True, True), 'Nachbuzzern: Buzzer offen, ausgewähltes Team bleibt vermerkt ' + str(rr))
call('anon', "select public.buzz(%s, %s)", (code, TOK2), expect_error='schon an der Reihe')
call('anon', "select public.submit_answer(%s, %s, 'x')", (code, TOK1), expect_error='zuerst gebuzzert')
call('anon', "select public.buzz(%s, %s)", (code, TOK1))
check(call('anon', "select question_ends_at between now() + interval '9 seconds' and now() + interval '10 seconds' and not question_paused from public.rooms where id = %s", (rid,))[0][0], 'Nachbuzzern: nach dem Buzzern 10 Sekunden zum Antworten')
call('anon', "select public.submit_answer(%s, %s, 'auch falsch')", (code, TOK1))
check(call('anon', "select joker_state from public.teams where id = %s", (T1,))[0][0] == 'armed', 'Joker wird beim Nachbuzzern nicht verbraucht')
check(call('anon', "select question_ends_at <= now() from public.rooms where id = %s", (rid,))[0][0], 'Zeit endet nach der Antwort beim Nachbuzzern')
call('anon', "select public.host_grade_submission(%s, %s, %s, -150)", (code, sec, T1))
call('anon', "select public.host_reopen_buzzer(%s, %s)", (code, sec))
call('anon', "select public.buzz(%s, %s)", (code, TOK1), expect_error='schon gebuzzert')
# Buzzer mit Zeitlimit: 10 Sekunden nach dem Öffnen (plus 1 Sekunde Kulanz) nimmt der Server keinen Buzz mehr an
with psycopg.connect(DSN, autocommit=True) as c:
    c.execute("update public.rooms set buzzer_opened_at = now() - interval '12 seconds' where id = %s", (rid,))
call('anon', "select public.buzz(%s, %s, 250)", (code, TG3), expect_error='abgelaufen')
with psycopg.connect(DSN, autocommit=True) as c:
    c.execute("update public.rooms set buzzer_opened_at = now() - interval '9 seconds' where id = %s", (rid,))
call('anon', "select public.buzz(%s, %s, 250)", (code, TG3))
time.sleep(0.75)
call('anon', "select public.settle_buzzer(%s)", (code,))
rr = call('anon', "select buzzer_winner_team_id = %s, question_ends_at between now() + interval '9 seconds' and now() + interval '10 seconds' from public.rooms where id = %s", (g3[1], rid))[0]
check(rr == (True, True), 'Nachbuzzern fair entschieden, 10 Sekunden zum Antworten ' + str(rr))

call('anon', "select public.submit_answer(%s, %s, 'x')", (code, TG3))
call('anon', "select public.host_grade_submission(%s, %s, %s, 150)", (code, sec, g3[1]))
sc = dict(call('anon', "select name, score from public.teams where room_id = %s", (rid,)))
check(sc['Gamma'] == 650 and sc['🦊 Die Quizzards'] == 350 and sc['🐼 Team Fondue'] == 200, 'Punkte beim Nachbuzzern ' + str(sc))
call('anon', "select public.host_open_rebound(%s, %s)", (code, sec), expect_error='schon nachbuzzern')
call('anon', "select public.host_finish_question(%s, %s)", (code, sec))
check(call('anon', "select rebound from public.rooms where id = %s", (rid,))[0][0] is False, 'Nachbuzzern endet mit der Frage')

# ---------- Version 9: fairer Buzzer (Reaktionszeit, Entscheidung nach 0,6 Sekunden) ----------
import time
d4 = call('anon', "select * from public.join_room(%s, 'Delta')", (code,))[0]; TD4 = d4[2]
e5 = call('anon', "select * from public.join_room(%s, 'Echo')", (code,))[0]; TE5 = e5[2]
call('anon', "select private.buzz_window()", expect_error='permission denied')
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code, sec, q_buzz))
rb = call('anon', "select buzzer_opened_at is not null, buzz_first_at is null from public.rooms where id = %s", (rid,))[0]
check(rb == (True, True), 'Buzzer geöffnet: Öffnungszeit gesetzt, noch kein Buzz')
time.sleep(1.0)   # Reaktionszeiten müssen zur Zeit seit dem Öffnen passen
s1 = call('anon', "select public.buzz(%s, %s, 900)", (code, TOK1))[0][0]
check(0 < s1['settle_in_ms'] <= 600, 'erster Buzz: Entscheidung in höchstens 0,6 s ' + str(s1))
call('anon', "select public.buzz(%s, %s, 300)", (code, TOK2))
call('anon', "select public.buzz(%s, %s, 200)", (code, TOK1), expect_error='schon gebuzzert')
w0 = call('anon', "select public.settle_buzzer(%s)", (code,))[0][0]
check(w0.get('wait_ms', 0) > 0 and call('anon', "select buzzer_winner_team_id is null from public.rooms where id = %s", (rid,))[0][0], 'vor Ablauf des Zeitfensters keine Entscheidung')
time.sleep(0.7)
call('anon', "select public.settle_buzzer(%s)", (code,))
r8 = call('anon', "select buzzer_winner_team_id::text, buzzer_open, question_ends_at is not null from public.rooms where id = %s", (rid,))[0]
check(r8 == (str(T2), False, True), 'kürzere Reaktionszeit gewinnt, obwohl später angekommen ' + str(r8))
call('anon', "select public.buzz(%s, %s, 100)", (code, TG3), expect_error='gesperrt')
check(call('anon', "select public.player_get_active_question(%s, %s)", (code, TOK2))[0][0]['has_buzzed'] is True, 'Gewinner hat gebuzzert')
check(call('anon', "select public.player_get_active_question(%s, %s)", (code, TOK1))[0][0]['has_buzzed'] is False, 'unterlegenes Team darf in der nächsten Runde wieder')
opened = call('anon', "select buzzer_opened_at from public.rooms where id = %s", (rid,))[0][0]
call('anon', "select public.host_reopen_buzzer(%s, %s)", (code, sec))
rr8 = call('anon', "select buzzer_opened_at > %s, buzz_first_at is null from public.rooms where id = %s", (opened, rid))[0]
check(rr8 == (True, True), 'neu buzzern: Messung beginnt neu')
call('anon', "select public.buzz(%s, %s, 20)", (code, TOK1))
time.sleep(0.7)
call('anon', "select public.buzz(%s, %s, 50)", (code, TG3), expect_error='Zu spät')
call('anon', "select public.settle_buzzer(%s)", (code,))
check(call('anon', "select buzzer_winner_team_id::text from public.rooms where id = %s", (rid,))[0][0] == str(T1), 'nach dem Zeitfenster zählt kein Buzz mehr')
call('anon', "select public.host_reopen_buzzer(%s, %s)", (code, sec))
time.sleep(2.0)
call('anon', "select public.buzz(%s, %s, 480)", (code, TD4))
time.sleep(0.3)
call('anon', "select public.buzz(%s, %s, 100)", (code, TG3))
time.sleep(0.5)
call('anon', "select public.settle_buzzer(%s)", (code,))
check(call('anon', "select buzzer_winner_team_id::text from public.rooms where id = %s", (rid,))[0][0] == str(d4[1]), 'unplausibel kurze Reaktionszeit wird begrenzt')
check(call('anon', "select public.settle_buzzer(%s)", (code,))[0][0] == {'done': True}, 'nochmals entscheiden ändert nichts')
call('anon', "select public.settle_buzzer('ZZZZ')", expect_error='nicht gefunden')
call('anon', "select public.host_reopen_buzzer(%s, %s)", (code, sec))
time.sleep(1.0)
call('anon', "select public.buzz(%s, %s, 50)", (code, TE5))
old = call('anon', "select public.buzz(%s, %s)", (code, TG3))[0][0]
check('settle_in_ms' in old and call('anon', "select buzzer_winner_team_id from public.rooms where id = %s", (rid,))[0][0] is None,
      'ältere Seite gewinnt während einer laufenden Entscheidung nicht sofort ' + str(old))
time.sleep(0.7)
call('anon', "select public.settle_buzzer(%s)", (code,))
check(call('anon', "select buzzer_winner_team_id::text from public.rooms where id = %s", (rid,))[0][0] == str(e5[1]), 'ältere Seite zählt mit der Zeit seit dem Öffnen')
call('anon', "select public.host_finish_question(%s, %s)", (code, sec))

# ---------- Version 8: lange Listen für Aufzählfragen ----------
liste = '\n'.join(f'Ort {i} / Lieu {i}' for i in range(900))
call('authenticated', "select public.save_quiz_set(%s, '', 'Liste', %s::jsonb)", (qidR, json.dumps([{"title": "Aufzählen", "questions": [
  {"prompt": "Nenne Orte.\n\nAufzählen: so viele wie möglich", "correct_answer": liste, "points": 100, "question_type": "all"}]}])), uid=U1)
with psycopg.connect(dsn(os.environ.get('PGUSER', 'postgres')), autocommit=True) as c:
    got = c.execute("select q.correct_answer from private.quiz_questions q join private.quiz_categories k on k.id = q.category_id where k.quiz_set_id = %s", (qidR,)).fetchone()[0]
check(got == liste and len(liste) > 10000, f'lange Liste vollständig gespeichert ({len(got)} Zeichen)')

# ---------- Version 9: Teams auslosen ----------
room9 = call('authenticated', "select * from public.create_room()", uid=U1)[0]
rid9, code9, sec9 = room9
draw = [{"name": "Team 1", "members": ["Anna", " Ben  "]}, {"name": "Team 2", "members": ["Carla", "Dario"]}, {"name": "Team 3", "members": ["Eva"]}]
call('anon', "select public.host_set_drawn_teams(%s, 'falsch', %s::jsonb)", (code9, json.dumps(draw)), expect_error='Kein Zugriff')
call('anon', "select public.host_set_drawn_teams(%s, %s, %s::jsonb)", (code9, sec9, json.dumps([{"name": "Leer", "members": []}])), expect_error='Ungültige Namen')
call('anon', "select public.host_set_drawn_teams(%s, %s, %s::jsonb)", (code9, sec9, '{"x": 1}'), expect_error='Ungültige Auslosung')
call('anon', "select public.host_set_drawn_teams(%s, %s, %s::jsonb)", (code9, sec9, json.dumps(draw)))
dt = call('anon', "select public.get_drawn_teams(%s)", (code9,))[0][0]
check([t['name'] for t in dt] == ['Team 1', 'Team 2', 'Team 3'] and dt[0]['members'] == ['Anna', 'Ben'] and not any(t['claimed'] for t in dt), 'Auslosung gespeichert, Reihenfolge und Namen bereinigt')
free = call('anon', "select * from public.join_room(%s, '🐙 Spontan')", (code9,))[0]
c1 = call('anon', "select * from public.claim_team(%s, %s, '🦊 Die Füchse')", (code9, dt[0]['id']))[0]
check(str(c1[1]) == dt[0]['id'] and len(c1[2]) == 64, 'Team 1 übernommen, Zugang erhalten')
call('anon', "select * from public.claim_team(%s, %s, 'Zweites Handy')", (code9, dt[0]['id']), expect_error='schon besetzt')
call('anon', "select * from public.claim_team(%s, %s, '🐙 Spontan')", (code9, dt[1]['id']), expect_error='schon vergeben')
c2 = call('anon', "select * from public.claim_team(%s, %s, '')", (code9, dt[1]['id']))[0]
names9 = dict(call('anon', "select id::text, name from public.teams where room_id = %s", (rid9,)))
check(names9[dt[0]['id']] == '🦊 Die Füchse' and names9[dt[1]['id']] == 'Team 2', 'eigener Name oder Name aus der Auslosung')
call('anon', "select public.player_set_avatar(%s, %s, %s)", (code9, c1[2], img))
call('anon', "select public.host_release_team(%s, %s, %s)", (code9, sec9, dt[0]['id']))
st = call('anon', "select claimed, name from public.teams where id = %s", (dt[0]['id'],))[0]
check(st == (False, 'Team 1'), f'Host gibt Team frei, Name wie bei der Auslosung ({st})')
call('anon', "select public.player_set_avatar(%s, %s, %s)", (code9, c1[2], img), expect_error='nicht mehr in diesem Raum')
check(not any(a[0] == dt[0]['id'] for a in call('anon', "select team_id::text from public.get_team_avatars(%s)", (code9,))), 'Teambild des freigegebenen Teams gelöscht')
c3 = call('anon', "select * from public.claim_team(%s, %s, 'Neu')", (code9, dt[0]['id']))[0]
call('anon', "select public.player_release_team(%s, %s)", (code9, c3[2]))
check(call('anon', "select claimed from public.teams where id = %s", (dt[0]['id'],))[0][0] is False, '«Raum verlassen» gibt das ausgeloste Team frei')
call('anon', "select public.player_release_team(%s, %s)", (code9, free[2]))
check(call('anon', "select count(*) from public.teams where id = %s", (str(free[1]),))[0][0] == 1, 'normales Team bleibt beim Verlassen bestehen')
call('anon', "select public.host_set_drawn_teams(%s, %s, %s::jsonb)", (code9, sec9, json.dumps(draw[:2] + [{"name": "🐙 Spontan", "members": ["X"]}])), expect_error='schon vergeben')
check(len(call('anon', "select public.get_drawn_teams(%s)", (code9,))[0][0]) == 3, 'misslungene Neuauslosung lässt die alte stehen')
call('anon', "select public.host_select_quiz(%s, %s, %s)", (code9, sec9, qidR))
left9 = sorted(n for (n,) in call('anon', "select name from public.teams where room_id = %s", (rid9,)))
check(left9 == ['Team 2', '🐙 Spontan'], f'Spielstart: unbesetzte Teams fallen weg ({left9})')
check(call('anon', "select public.get_drawn_teams(%s)", (code9,))[0][0] == [], 'nach dem Start keine Liste mehr')
call('anon', "select public.host_set_drawn_teams(%s, %s, %s::jsonb)", (code9, sec9, json.dumps(draw)), expect_error='nur vor dem Spiel')
call('anon', "select * from public.claim_team(%s, %s, 'x')", (code9, dt[2]['id']), expect_error='schon begonnen')
call('anon', "select public.host_select_quiz(%s, %s, null)", (code9, sec9))
call('anon', "select public.host_set_drawn_teams(%s, %s, '[]'::jsonb)", (code9, sec9))
check(call('anon', "select count(*) from public.teams where room_id = %s and members is not null", (rid9,))[0][0] == 0, 'leere Auslosung hebt sie auf')

# ---------- Version 10: Antwort ändern ----------
room10 = call('authenticated', "select * from public.create_room()", uid=U1)[0]; rid10, code10, sec10 = room10
a10 = call('anon', "select * from public.join_room(%s, 'Alpha')", (code10,))[0]; b10 = call('anon', "select * from public.join_room(%s, 'Beta')", (code10,))[0]
call('anon', "select public.host_select_quiz(%s, %s, %s)", (code10, sec10, qidR))
q10 = call('anon', "select public.host_get_board(%s, %s)", (code10, sec10))[0][0]['categories'][0]['questions'][0]['id']
call('anon', "select public.host_start_question(%s, %s, %s, null)", (code10, sec10, q10))
call('anon', "select public.change_answer(%s, %s, 'B) Zwei')", (code10, a10[2]), expect_error='nicht mehr ändern')
call('anon', "select public.submit_answer(%s, %s, 'A) Eins')", (code10, a10[2]))
call('anon', "select public.change_answer(%s, %s, 'B) Zwei')", (code10, a10[2]))
s10 = call('anon', "select answer_text from public.get_my_submission(%s, %s)", (code10, a10[2]))[0][0]
check(s10 == 'B) Zwei', f'Antwort geändert ({s10})')
call('anon', "select public.change_answer(%s, 'falsch', 'C) Drei')", (code10,), expect_error='nicht mehr in diesem Raum')
call('anon', "select public.host_grade_submission(%s, %s, %s, 100)", (code10, sec10, str(a10[1])))
call('anon', "select public.change_answer(%s, %s, 'C) Drei')", (code10, a10[2]), expect_error='nicht mehr ändern')
call('anon', "select public.submit_answer(%s, %s, 'A) Eins')", (code10, b10[2]))
call('anon', "select public.change_answer(%s, %s, 'B) Zwei')", (code10, b10[2]), expect_error='aufgedeckt')

# ---------- Version 12: Teams verwalten ----------
call('anon', "select public.host_rename_team(%s, %s, %s, '  Alpha   Neu ')", (code10, sec10, str(a10[1])))
check(call('anon', "select name from public.teams where id = %s", (str(a10[1]),))[0][0] == 'Alpha Neu', 'Team umbenannt (Leerzeichen bereinigt)')
call('anon', "select public.host_rename_team(%s, %s, %s, 'beta')", (code10, sec10, str(a10[1])), expect_error='schon vergeben')
call('anon', "select public.host_rename_team(%s, 'falsch', %s, 'X')", (code10, str(a10[1])), expect_error='Zugriff')
call('anon', "select public.host_remove_team(%s, %s, %s)", (code10, sec10, str(b10[1])))
check(call('anon', "select count(*) from public.teams where room_id = %s", (rid10,))[0][0] == 1, 'Team entfernt')
call('anon', "select public.submit_answer(%s, %s, 'x')", (code10, b10[2]), expect_error='nicht mehr in diesem Raum')
call('anon', "select public.host_remove_team(%s, %s, %s)", (code10, sec10, str(b10[1])), expect_error='nicht gefunden')

# ---------- Version 13: Nutzungsmessung ----------
call('authenticated', "select public.admin_usage(30)", uid=U1, expect_error='Kein Zugriff')
call('anon', "select public.admin_usage(30)", expect_error='Kein Zugriff')
call('authenticated', "select * from private.usage_daily", uid=U1, expect_error='permission denied')
with psycopg.connect(DSN, autocommit=True) as cx: cx.execute("insert into private.admin_setup values (encode(sha256(convert_to('TESTCODE1', 'UTF8')), 'hex'))")
call('authenticated', "select public.admin_claim('falsch')", uid=U1, expect_error='ungültig')
check(call('authenticated', "select public.admin_claim(' testcode1 ')", uid=U1)[0][0] is True, 'Admin per Code')
call('authenticated', "select public.admin_claim('TESTCODE1')", uid=U2, expect_error='ungültig')
u = call('authenticated', "select public.admin_usage(30)", uid=U1)[0][0]
m = {}
for r in u['days']: m[r['metric']] = m.get(r['metric'], 0) + r['value']
print('     Nutzung:', m, 'Hosts:', sum(h['value'] for h in u['hosts']), 'Total:', u['totals'])
check(m.get('rooms', 0) > 0 and m.get('teams', 0) > 0 and m.get('answers', 0) > 0 and m.get('games', 0) > 0 and m.get('questions', 0) >= m.get('games', 0), 'Zähler laufen mit')
check(len(u['hosts']) > 0 and u['totals']['quizzes'] > 0, 'Aktive Hosts und Summen')
check(call('authenticated', "select public.is_admin()", uid=U2)[0][0] is False, 'Andere sind kein Admin')
txt = json.dumps(u)
check(U1 not in txt and U2 not in txt and '@' not in txt, 'Keine Kennungen oder Adressen in der Auswertung')

# ---------- Version 14: Punkteverlauf ----------
log = call('anon', "select public.host_get_score_log(%s, %s)", (code, sec))[0][0]
print('     Verlauf:', len(log), 'Einträge')
t1 = [e for e in log if e['team_id'] == str(T1)]
t2 = [e for e in log if e['team_id'] == str(T2)]
check(len(log) > 0 and all(set(e) >= {'delta', 'score', 'manual', 'at', 'category', 'points'} for e in log), 'Verlauf mit allen Feldern')
check([e['id'] for e in log] == sorted([e['id'] for e in log], reverse=True), 'Neueste Einträge zuerst')
first2 = sorted(t2, key=lambda e: e['id'])[:2]
check([e['delta'] for e in first2] == [-100, 100] and first2[1]['score'] == 0, 'Korrektur erscheint als eigener Eintrag (-100, dann +100)')
check(any(e['manual'] and e['delta'] == 100 for e in t2), 'Manuelle Punkte markiert')
check(not any(e['manual'] for e in t1 if e['category']), 'Bewertungen sind nicht manuell')
check(all(e['delta'] != 0 for e in log), 'Nur echte Änderungen im Verlauf')
call('anon', "select public.host_get_score_log(%s, %s)", (code, 'falsch'), expect_error='Kein Zugriff')
call('anon', "select * from private.score_log", expect_error='permission denied')

# ---------- Versionen ----------
qv = call('authenticated', "select quiz_set_id from public.create_quiz_set(%s)", ('Versionen',), uid=U1)[0][0]
mk = lambda n, t='Kat': [{"title": t, "color": "#ff7a00", "questions": [{"prompt": f"Frage {i}", "correct_answer": "x", "points": 100 * (i + 1), "question_type": "all"} for i in range(n)]}]
call('authenticated', "select public.save_quiz_set(%s, '', 'V1', %s::jsonb)", (qv, json.dumps(mk(1))), uid=U1)
vs = call('authenticated', "select public.list_quiz_versions(%s)", (qv,), uid=U1)[0][0]
check(vs == [], 'Erstes Speichern eines leeren Quiz legt keine Version an')
call('authenticated', "select public.save_quiz_set(%s, '', 'V2', %s::jsonb)", (qv, json.dumps(mk(3))), uid=U1)
call('authenticated', "select public.save_quiz_set(%s, '', 'V2', %s::jsonb)", (qv, json.dumps(mk(3))), uid=U1)
vs = call('authenticated', "select public.list_quiz_versions(%s)", (qv,), uid=U1)[0][0]
check(len(vs) == 2 and vs[0]['title'] == 'V2' and vs[1]['title'] == 'V1' and vs[1]['questions'] == 1 and vs[0]['questions'] == 3 and vs[0]['categories'] == 1, 'Vor jedem Speichern liegt der alte Stand als Version vor (neueste zuerst)')
call('authenticated', "select public.save_quiz_set(%s, '', 'V3', %s::jsonb)", (qv, json.dumps(mk(5, 'Neu'))), uid=U1)
v1 = [v for v in call('authenticated', "select public.list_quiz_versions(%s)", (qv,), uid=U1)[0][0] if v['title'] == 'V1'][0]
call('authenticated', "select public.restore_quiz_version(%s, %s)", (qv, v1['id']), uid=U1)
ed = call('authenticated', "select public.get_quiz_set_for_edit(%s, '')", (qv,), uid=U1)[0][0]
check(ed['title'] == 'V1' and len(ed['categories'][0]['questions']) == 1 and ed['categories'][0]['color'] == '#ff7a00' and ed.get('updated_at'), 'Wiederherstellen setzt den alten Stand, Bearbeiten liefert updated_at')
vs = call('authenticated', "select public.list_quiz_versions(%s)", (qv,), uid=U1)[0][0]
check(vs[0]['title'] == 'V3' and vs[0]['questions'] == 5, 'Vor dem Wiederherstellen wird der aktuelle Stand selbst zur Version')
call('authenticated', "select public.list_quiz_versions(%s)", (qv,), uid=U2, expect_error='Quiz nicht gefunden')
call('authenticated', "select public.restore_quiz_version(%s, %s)", (qv, v1['id']), uid=U2, expect_error='Quiz nicht gefunden')
qo = call('authenticated', "select quiz_set_id from public.create_quiz_set(%s)", ('Anderes',), uid=U1)[0][0]
call('authenticated', "select public.restore_quiz_version(%s, %s)", (qo, v1['id']), uid=U1, expect_error='Version nicht gefunden')
call('anon', "select public.list_quiz_versions(%s)", (qv,), expect_error='permission denied')
call('anon', "select * from private.quiz_versions", expect_error='permission denied')
call('authenticated', "select private.snapshot_quiz_set(%s)", (qv,), uid=U1, expect_error='permission denied')
for i in range(35): call('authenticated', "select public.save_quiz_set(%s, '', %s, %s::jsonb)", (qv, f'S{i}', json.dumps(mk(2))), uid=U1)
vs = call('authenticated', "select public.list_quiz_versions(%s)", (qv,), uid=U1)[0][0]
check(len(vs) == 30 and vs[0]['title'] == 'S33', 'Höchstens 30 Versionen pro Quiz, die ältesten fallen weg')

# ---------- Feedback und Postfach (Version 18) ----------
call('anon', "select public.send_feedback('   ')", expect_error='Nachricht')
call('anon', "select public.send_feedback('Super Abend, aber der Buzzer war knapp.', ' anna@example.ch ', 'Handy, Raum ABCD')")
call('authenticated', "select public.send_feedback(%s)", ('x' * 3000,), uid=U2)
call('anon', "select * from private.feedback", expect_error='permission denied')
call('anon', "select public.admin_feedback()", expect_error='Kein Zugriff')
call('authenticated', "select public.admin_feedback()", uid=U2, expect_error='Kein Zugriff')
check(call('authenticated', "select public.admin_feedback_unread()", uid=U2)[0][0] == 0, 'Postfach-Zähler für Nicht-Admins 0')
fb = call('authenticated', "select public.admin_feedback()", uid=U1)[0][0]
check(fb['unread'] == 2 and len(fb['items']) == 2, 'Admin sieht zwei ungelesene Nachrichten ' + str(fb['unread']))
first = [i for i in fb['items'] if i['contact']][0]
check(first['contact'] == 'anna@example.ch' and first['context'] == 'Handy, Raum ABCD', 'Kontakt und Ort gespeichert')
check(max(len(i['message']) for i in fb['items']) == 2000, 'Nachricht auf 2000 Zeichen gekürzt')
call('authenticated', "select public.admin_feedback_mark(%s, true)", (first['id'],), uid=U2, expect_error='Kein Zugriff')
call('authenticated', "select public.admin_feedback_mark(%s, true)", (first['id'],), uid=U1)
check(call('authenticated', "select public.admin_feedback_unread()", uid=U1)[0][0] == 1, 'Als gelesen markiert')
call('authenticated', "select public.admin_feedback_delete(%s)", (first['id'],), uid=U2, expect_error='Kein Zugriff')
call('authenticated', "select public.admin_feedback_delete(%s)", (first['id'],), uid=U1)
check(len(call('authenticated', "select public.admin_feedback()", uid=U1)[0][0]['items']) == 1, 'Nachricht gelöscht')

# ---------- Quiz teilen per Link (Version 19) ----------
qs_ = call('authenticated', "select quiz_set_id from public.create_quiz_set(%s)", ('Geteilt',), uid=U1)[0][0]
board_ = [{"title": "Musik", "color": "#ff7a00", "questions": [{"prompt": "Wer singt?", "correct_answer": "Geheim", "points": 100, "question_type": "buzzer"},
          {"prompt": "Farbe", "correct_answer": "#AA0000", "points": 200, "question_type": "all", "image_url": "https://x.supabase.co/a.png",
           "color_task": {"grey_url": "https://x.supabase.co/g.png", "mask_url": "https://x.supabase.co/m.png", "pick": [0.5, 0.5], "tol": 30}}]},
          {"title": "Sport", "questions": [{"prompt": "Wo?", "correct_answer": "Bern", "points": 300}]}]
call('authenticated', "select public.save_quiz_set(%s, '', 'Geteilt', %s::jsonb)", (qs_, json.dumps(board_)), uid=U1)
call('authenticated', "select public.quiz_share_token(%s)", (qs_,), uid=U2, expect_error='Quiz nicht gefunden')
check(call('authenticated', "select public.quiz_share_token(%s, false)", (qs_,), uid=U1)[0][0] is None, 'Ohne Teilen gibt es keinen Schlüssel')
tok = call('authenticated', "select public.quiz_share_token(%s)", (qs_,), uid=U1)[0][0]
check(isinstance(tok, str) and len(tok) == 24 and all(ch in '0123456789abcdef' for ch in tok), 'Schlüssel: 24 Hex-Zeichen ' + str(tok))
check(call('authenticated', "select public.quiz_share_token(%s)", (qs_,), uid=U1)[0][0] == tok, 'Zweiter Aufruf liefert denselben Schlüssel')
pv = call('anon', "select public.shared_quiz_preview(%s)", (tok,))[0][0]
check(pv['title'] == 'Geteilt' and pv['categories'] == ['Musik', 'Sport'] and pv['questions'] == 3 and pv['own'] is False, 'Vorschau ' + json.dumps(pv))
check('Geheim' not in json.dumps(pv) and 'Wer singt' not in json.dumps(pv), 'Vorschau ohne Fragen und Lösungen')
check(call('authenticated', "select public.shared_quiz_preview(%s)", (tok,), uid=U1)[0][0]['own'] is True, 'Vorschau erkennt das eigene Quiz')
call('anon', "select public.shared_quiz_preview('abc')", expect_error='ungültig')
call('anon', "select public.shared_quiz_preview(%s)", ('0' * 24,), expect_error='ungültig')
call('anon', "select public.import_shared_quiz(%s)", (tok,), expect_error='permission denied')
call('anon', "select public.quiz_share_token(%s)", (qs_,), expect_error='permission denied')
cp = call('authenticated', "select public.import_shared_quiz(%s)", (tok,), uid=U2)[0][0]
mine = call('authenticated', "select id, title from public.list_my_quiz_sets()", uid=U2)
check(any(str(r[0]) == str(cp) and r[1] == 'Geteilt' for r in mine), 'Kopie liegt in der Liste der Empfängerin')
orig = call('authenticated', "select public.get_quiz_set_for_edit(%s)", (qs_,), uid=U1)[0][0]
copy = call('authenticated', "select public.get_quiz_set_for_edit(%s)", (cp,), uid=U2)[0][0]
strip = lambda b: [{k: v for k, v in c.items() if k not in ('id',)} | {'questions': [{k: v for k, v in q.items() if k != 'id'} for q in c['questions']]} for c in b['categories']]
check(strip(orig) == strip(copy), 'Kopie entspricht dem Original (Fragen, Lösungen, Farbfrage, Medien)')
check(copy['categories'][0]['questions'][1]['color_task']['grey_url'] == 'https://x.supabase.co/g.png', 'Farbaufgabe kopiert')
check(call('authenticated', "select public.quiz_share_token(%s, false)", (cp,), uid=U2)[0][0] is None, 'Die Kopie ist nicht mitgeteilt')
call('authenticated', "select public.save_quiz_set(%s, '', 'Meins', %s::jsonb)", (cp, json.dumps(board_[:1])), uid=U2)
check(call('authenticated', "select public.get_quiz_set_for_edit(%s)", (qs_,), uid=U1)[0][0]['title'] == 'Geteilt', 'Änderungen an der Kopie lassen das Original unverändert')
call('authenticated', "select public.revoke_quiz_share(%s)", (qs_,), uid=U2, expect_error='Quiz nicht gefunden')
call('authenticated', "select public.revoke_quiz_share(%s)", (qs_,), uid=U1)
call('anon', "select public.shared_quiz_preview(%s)", (tok,), expect_error='zurückgezogen')
call('authenticated', "select public.import_shared_quiz(%s)", (tok,), uid=U2, expect_error='zurückgezogen')
check(call('authenticated', "select public.get_quiz_set_for_edit(%s)", (cp,), uid=U2)[0][0]['title'] == 'Meins', 'Kopie bleibt nach dem Zurückziehen')
tok2 = call('authenticated', "select public.quiz_share_token(%s)", (qs_,), uid=U1)[0][0]
check(tok2 != tok, 'Neu geteilt gibt es einen neuen Schlüssel')
call('authenticated', "select public.delete_quiz_set(%s, '')", (qs_,), uid=U1)
check(call('authenticated', "select public.get_quiz_set_for_edit(%s)", (cp,), uid=U2)[0][0]['title'] == 'Meins', 'Kopie bleibt, wenn das Original gelöscht wird')
call('anon', "select public.shared_quiz_preview(%s)", (tok2,), expect_error='ungültig')

print('FEHLER:', fails); sys.exit(1 if fails else 0)
