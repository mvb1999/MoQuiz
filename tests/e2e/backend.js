// Nachgebildetes Supabase-Backend für die Oberflächentests, dazu ein kleiner
// Webserver, der die Vercel-Weiterleitung (/ABCD -> index.html) nachahmt.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = Number(process.env.MOQUIZ_TEST_PORT || 4173);
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

// Ton (4 s, 440 Hz) als WAV für die Hörfragen-Tests
function testTone() {
  const rate = 8000, n = Math.round(rate * 4), buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 8000), 44 + i * 2);
  return buf;
}

// Kleines PNG-Bild (RGBA) ohne Zusatzbibliotheken
function png(w, h, pixel) {
  const zlib = require('zlib');
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; for (let x = 0; x < w; x++) { const [r, g, b, a] = pixel(x, y); raw.set([r, g, b, a], y * (w * 4 + 1) + 1 + x * 4); } }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// Erfundenes Test-Logo: roter Kreis (gesuchte Farbe #D7263D) und dunkler Balken
const LOGO_RED = [215, 38, 61];
const inWideBars = (x, y) => y >= 30 && y <= 70 && [40, 130, 220, 310, 400].some(x0 => x >= x0 && x <= x0 + 60);
const inCircle = (x, y) => (x - 70) ** 2 + (y - 80) ** 2 <= 52 ** 2, inBar = (x, y) => x >= 140 && x <= 220 && y >= 55 && y <= 105;
const testImages = {
  'logo.png': () => png(240, 160, (x, y) => inCircle(x, y) ? [...LOGO_RED, 255] : inBar(x, y) ? [34, 34, 34, 255] : [0, 0, 0, 0]),
  'grau.png': () => png(240, 160, (x, y) => inCircle(x, y) ? [168, 168, 168, 255] : inBar(x, y) ? [34, 34, 34, 255] : [0, 0, 0, 0]),
  'maske.png': () => png(240, 160, (x, y) => inCircle(x, y) ? [255, 255, 255, 255] : [0, 0, 0, 0]),
  // Breites Test-Logo (5:1): violette Fläche mit weissen Balken
  'breit-grau.png': () => png(500, 100, (x, y) => inWideBars(x, y) ? [255, 255, 255, 255] : [168, 168, 168, 255]),
  'breit-maske.png': () => png(500, 100, (x, y) => inWideBars(x, y) ? [0, 0, 0, 0] : [255, 255, 255, 255]),
};

function startServer(port = PORT) {
  const tone = testTone();
  const images = Object.fromEntries(Object.entries(testImages).map(([k, f]) => [k, f()]));
  const uploads = new Map();
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/__test/ton.wav') { res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': tone.length }); res.end(tone); return; }
    if (p.startsWith('/__test/upload/')) {
      if (req.method === 'POST') { const parts = []; req.on('data', d => parts.push(d)); req.on('end', () => { uploads.set(p, { type: req.headers['content-type'], body: Buffer.concat(parts) }); res.writeHead(200); res.end('{}'); }); return; }
      const f = uploads.get(p); if (!f) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.body.length, 'Access-Control-Allow-Origin': '*' }); res.end(f.body); return;
    }
    const im = p.startsWith('/__test/') && images[p.slice(8)];
    if (im) { res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': im.length, 'Access-Control-Allow-Origin': '*' }); res.end(im); return; }
    if (p === '/' || /^\/[A-Za-z0-9]{4}$/.test(p) || /^\/teilen(\/.*)?$/.test(p)) p = '/index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(port, () => r(server)));
}

const uid = (p) => p + Math.random().toString(36).slice(2, 10);
const BUZZ_WINDOW = 600;   // wie private.buzz_window() in der Datenbank
const BUZZ_OPEN = +(process.env.MOQUIZ_BUZZ_OPEN_MS || 10000), BUZZ_ANSWER = 10000;   // wie private.buzz_open_time() / buzz_answer_time()
const now = () => Date.now();

function createWorld() {
  const W = { rooms: {}, teams: {}, subs: {}, quizSets: {}, buzzed: {}, attempts: {}, buzzMs: {}, used: {}, usedAt: {}, fifty: {}, startedAt: {}, pages: [], log: [], scoreLog: {}, versions: {} };

  // ---------- sample quiz ----------
  const qs = { id: 'quiz1', title: 'Freitagabend Quiz', owner: 'u1', categories: [] };
  const cats = ['Geografie', 'Musik', 'Film & Serien', 'Sport', 'Schweiz'];
  qs.categories = cats.map((t, ci) => ({
    id: 'c' + ci, quiz_set_id: 'quiz1', title: t, position: ci,
    questions: [1, 2, 3, 4, 5].map(p => ({
      id: `c${ci}q${p}`, category_id: 'c' + ci, position: p, points: p * 100, image_url: null, duration_seconds: 45,
      question_type: 'all', prompt: `Frage ${t} ${p * 100}`, correct_answer: 'Biel / Bienne',
    })),
  }));
  const set = (id, patch) => Object.assign(qs.categories.flatMap(c => c.questions).find(q => q.id === id), patch);
  set('c0q1', { prompt: 'Welche Stadt liegt am Bielersee?', correct_answer: 'Biel / Bienne' });
  set('c0q2', { prompt: 'Welcher Fluss fliesst durch Basel?\n\nA) Aare\nB) Rhein\nC) Rhone\nD) Limmat', correct_answer: 'B) Rhein' });
  set('c0q3', { prompt: 'Wie hoch ist das Matterhorn in Metern?', correct_answer: '4478' });
  set('c1q1', { prompt: 'Wer singt «Hallelujah» im Original?', question_type: 'buzzer', correct_answer: 'Leonard Cohen' });
  set('c2q1', { prompt: 'In welcher Stadt spielt «Breaking Bad»?', question_type: 'team', correct_answer: 'Albuquerque' });
  set('c4q5', { prompt: 'In welchem Jahr wurde die Eidgenossenschaft gegründet?', correct_answer: '1291' });
  set('c1q2', { prompt: 'Wie heisst dieser Ton?', correct_answer: 'A', audio_url: `http://localhost:${PORT}/__test/ton.wav` });
  set('c1q3', { prompt: 'Tippt das Tempo nach!\n\n[Tempo]', correct_answer: '120 BPM', audio_url: `http://localhost:${PORT}/__test/ton.wav` });
  const T = `http://localhost:${PORT}/__test/`;
  set('c2q4', { prompt: 'Und bei diesem Logo?', correct_answer: '#6E4FB5', image_url: T + 'breit-grau.png', color_task: { grey_url: T + 'breit-grau.png', mask_url: T + 'breit-maske.png', pick: [0.02, 0.5], tol: 18 } });
  set('c2q3', { prompt: 'Welche Farbe fehlt im Logo?', correct_answer: '#D7263D', image_url: T + 'logo.png', color_task: { grey_url: T + 'grau.png', mask_url: T + 'maske.png', pick: [0.29, 0.5], tol: 18 } });
  W.quizSets.quiz1 = qs;
  const allQ = () => Object.values(W.quizSets).flatMap(s => s.categories.flatMap(c => c.questions.map(q => ({ ...q, category_title: c.title, category_color: c.color || null }))));

  // ---------- helpers ----------
  const err = (m) => ({ data: null, error: { message: m } });
  const ok = (d) => ({ data: d, error: null });
  const roomByCode = (code) => Object.values(W.rooms).find(r => r.code === code);
  const hostRoom = (a) => { const r = roomByCode(a.p_code); return r && r.host_secret === a.p_host_secret ? r : null; };
  const teamByToken = (r, tok) => Object.values(W.teams).find(t => t.room_id === r.id && t.team_token === tok);
  const scoreChange = (r, teamId, delta, manual) => {
    const t = W.teams[teamId]; if (!t || !delta) return;
    t.score += delta; const L = W.scoreLog[r.id] || (W.scoreLog[r.id] = []);
    L.push({ id: L.length + 1, team_id: teamId, question_id: r.active_question_id || null, delta, score: t.score, manual, at: new Date(now()).toISOString() });
  };
  const subKey = (r, teamId) => `${r.id}:${r.active_question_id}:${teamId}`;
  const roomPublic = (r) => { const { host_secret, ...rest } = r; return rest; };
  const teamPublic = (t) => { const { team_token, ...rest } = t; return rest; };
  let codeN = 0;

  async function notify(table, roomId) {
    for (const p of W.pages) { if (!p.isClosed()) p.evaluate(([t, r]) => window.__mockNotify && window.__mockNotify(t, r), [table, roomId]).catch(() => {}); }
  }

  const rpc = {
    'select:rooms': (q) => { const r = W.rooms[q.filters.id]; return r ? ok(roomPublic(r)) : { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } }; },
    'select:teams': (q) => ok(Object.values(W.teams).filter(t => t.room_id === q.filters.room_id).sort((a, b) => a.joined_at.localeCompare(b.joined_at)).map(teamPublic)),
    list_my_quiz_sets: (a, me) => ok(Object.values(W.quizSets).filter(s => (s.owner || 'u1') === (me?.uid || 'u1')).map(s => ({ id: s.id, title: s.title }))),
    /* Teilen per Link */
    quiz_share_token: (a, me) => { const s = W.quizSets[a.p_quiz_set_id]; if (!s || (s.owner || 'u1') !== me?.uid) return err('Quiz nicht gefunden.'); if (!s.share_token && a.p_create !== false) s.share_token = [...Array(24)].map(() => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join(''); return ok(s.share_token || null); },
    revoke_quiz_share: (a, me) => { const s = W.quizSets[a.p_quiz_set_id]; if (!s || (s.owner || 'u1') !== me?.uid) return err('Quiz nicht gefunden.'); s.share_token = null; return ok(null); },
    shared_quiz_preview: (a, me) => { const s = Object.values(W.quizSets).find(x => x.share_token && x.share_token === a.p_token); if (!s) return err('Dieser Link ist ungültig oder wurde zurückgezogen.'); return ok({ title: s.title, own: (s.owner || 'u1') === me?.uid, categories: s.categories.map(c => c.title), questions: s.categories.reduce((n, c) => n + c.questions.length, 0) }); },
    import_shared_quiz: (a, me) => {
      if (!me?.uid) return err('Bitte zuerst anmelden.');
      const s = Object.values(W.quizSets).find(x => x.share_token && x.share_token === a.p_token); if (!s) return err('Dieser Link ist ungültig oder wurde zurückgezogen.');
      const id = uid('quiz'), copy = JSON.parse(JSON.stringify(s)); copy.id = id; copy.owner = me.uid; copy.share_token = null;
      copy.categories.forEach(c => { c.id = uid('c'); c.quiz_set_id = id; c.questions.forEach(q => { q.id = uid('q'); q.category_id = c.id; }); });
      W.quizSets[id] = copy; return ok(id);
    },
    claim_legacy_quiz_set: () => ok(false),
    create_room: () => {
      const id = uid('room'); const code = ['K7QF', 'ZX42', 'MOQZ'][codeN++] || uid('').slice(0, 4).toUpperCase();
      W.rooms[id] = { id, code, host_secret: uid('sec'), phase: 'lobby', quiz_set_id: null, active_question_id: null, active_team_id: null, question_ends_at: null, question_paused: false, paused_remaining_seconds: null, question_revealed: false, buzzer_open: false, buzzer_round: 0, buzzer_winner_team_id: null, rebound: false };
      W.used[id] = new Set();
      return ok([{ room_id: id, code, host_secret: W.rooms[id].host_secret }]);
    },
    join_room: (a) => {
      const r = roomByCode(a.p_code); if (!r) return err('Raum nicht gefunden.');
      if (Object.values(W.teams).some(t => t.room_id === r.id && t.name.toLowerCase() === a.p_name.toLowerCase())) return err('Dieser Teamname ist schon vergeben.');
      const t = { id: uid('team'), room_id: r.id, name: a.p_name, score: 0, joined_at: new Date(now() + Object.keys(W.teams).length).toISOString(), team_token: uid('tok'), joker_state: 'available', joker_amount: null, joker_question_id: null, fifty_used: false, avatar_version: 0 };
      W.teams[t.id] = t; notify('teams', r.id);
      return ok([{ room_id: r.id, team_id: t.id, team_token: t.team_token }]);
    },
    host_select_quiz: (a) => {
      const r = hostRoom(a); if (!r) return err('Kein Zugriff');
      if (a.p_quiz_set_id) for (const [id, t] of Object.entries(W.teams)) if (t.room_id === r.id && t.claimed === false) delete W.teams[id];
      r.quiz_set_id = a.p_quiz_set_id; r.phase = a.p_quiz_set_id ? 'board' : 'lobby'; notify('rooms', r.id); notify('teams', r.id); return ok(null);
    },
    // Teams auslosen (wie Version 9 der Datenbank)
    host_set_drawn_teams: (a) => {
      const r = hostRoom(a); if (!r) return err('Kein Zugriff auf diesen Raum.');
      if (r.phase !== 'lobby') return err('Auslosen geht nur vor dem Spiel.');
      if (!Array.isArray(a.p_teams) || a.p_teams.length > 30) return err('Ungültige Auslosung.');
      const keep = Object.values(W.teams).filter(t => t.room_id === r.id && !t.members);
      for (const d of a.p_teams) if (keep.some(t => t.name.toLowerCase() === String(d.name).toLowerCase())) return err(`Der Teamname «${d.name}» ist schon vergeben.`);
      for (const [id, t] of Object.entries(W.teams)) if (t.room_id === r.id && t.members) delete W.teams[id];
      a.p_teams.forEach((d, i) => {
        const t = { id: uid('team'), room_id: r.id, name: d.name, draw_name: d.name, members: d.members.map(m => String(m).trim()).filter(Boolean), claimed: false, score: 0, joined_at: new Date(now() + i).toISOString(), team_token: null, joker_state: 'available', joker_amount: null, joker_question_id: null, fifty_used: false, avatar_version: 0 };
        W.teams[t.id] = t;
      });
      W.log.push(['draw', a.p_teams.map(d => d.name + ':' + d.members.join('+')).join(' | ')]);
      notify('teams', r.id); return ok(null);
    },
    get_drawn_teams: (a) => {
      const r = roomByCode(a.p_code); if (!r || r.phase !== 'lobby') return ok([]);
      return ok(Object.values(W.teams).filter(t => t.room_id === r.id && t.members).sort((x, y) => x.joined_at.localeCompare(y.joined_at)).map(t => ({ id: t.id, name: t.name, members: t.members, claimed: t.claimed !== false })));
    },
    claim_team: (a) => {
      const r = roomByCode(a.p_code); if (!r) return err('Raum nicht gefunden. Prüfe den Code.');
      if (r.phase !== 'lobby') return err('Das Spiel hat schon begonnen. Tretet mit einem eigenen Team bei.');
      const t = W.teams[a.p_team_id]; if (!t || t.room_id !== r.id || !t.members) return err('Dieses Team gibt es nicht mehr. Bitte neu wählen.');
      if (t.claimed !== false) return err('Dieses Team ist schon besetzt.');
      const name = String(a.p_name || '').trim() || t.name;
      if (Object.values(W.teams).some(x => x.room_id === r.id && x.id !== t.id && x.name.toLowerCase() === name.toLowerCase())) return err('Dieser Teamname ist schon vergeben.');
      Object.assign(t, { claimed: true, name, team_token: uid('tok') }); W.log.push(['claim', t.draw_name, name]);
      notify('teams', r.id); return ok([{ room_id: r.id, team_id: t.id, team_token: t.team_token }]);
    },
    host_release_team: (a) => {
      const r = hostRoom(a); if (!r) return err('Kein Zugriff auf diesen Raum.');
      const t = W.teams[a.p_team_id]; if (!t || t.room_id !== r.id || !t.members) return err('Team nicht gefunden.');
      Object.assign(t, { claimed: false, team_token: null, name: t.draw_name, avatar_version: (t.avatar_version || 0) + 1 }); delete W.avatars?.[t.id];
      W.log.push(['release', t.name]); notify('teams', r.id); return ok(null);
    },
    player_release_team: (a) => {
      const r = roomByCode(a.p_code); const t = r && teamByToken(r, a.p_team_token); if (!t) return err('Euer Team ist nicht mehr in diesem Raum.');
      if (r.phase === 'lobby' && t.members) { Object.assign(t, { claimed: false, team_token: null, name: t.draw_name, avatar_version: (t.avatar_version || 0) + 1 }); delete W.avatars?.[t.id]; W.log.push(['leave', t.name]); notify('teams', r.id); }
      return ok(null);
    },
    host_get_board: (a) => { const r = hostRoom(a); if (!r) return err('Kein Zugriff'); const s = W.quizSets[r.quiz_set_id]; return ok({ categories: s.categories.map(c => ({ ...c, questions: c.questions.map(({ correct_answer, ...q }) => q) })) }); },
    host_get_used_questions: (a) => { const r = hostRoom(a); if (!r) return err('Kein Zugriff'); return ok([...W.used[r.id]].map(question_id => ({ question_id }))); },
    host_start_question: (a) => {
      const r = hostRoom(a); if (!r) return err('Kein Zugriff'); const q = allQ().find(x => x.id === a.p_question_id);
      Object.assign(r, { active_question_id: q.id, active_team_id: a.p_team_id || null, rebound: false, question_revealed: false, question_paused: false, paused_remaining_seconds: null, buzzer_winner_team_id: null });
      if (q.question_type === 'buzzer') Object.assign(r, { phase: 'buzzer', buzzer_open: true, buzzer_round: 1, question_ends_at: null, buzzer_opened_at: new Date().toISOString(), buzz_first_at: null });
      else Object.assign(r, { phase: 'question', buzzer_open: false, buzzer_round: 0, question_ends_at: new Date(now() + q.duration_seconds * 1000).toISOString() });
      /* Wie in der Datenbank: Nochmals öffnen löscht die bisherigen Antworten zu dieser Frage */
      for (const k of Object.keys(W.subs)) if (k.startsWith(r.id + ':' + q.id + ':')) delete W.subs[k];
      W.used[r.id].add(q.id); W.usedAt[r.id + ':' + q.id] = new Date().toISOString(); W.buzzed[r.id] = new Set(); W.startedAt[r.id] = now();
      if (!a.p_no_joker && q.question_type !== 'buzzer') {
        for (const t of Object.values(W.teams)) {
          if (t.room_id !== r.id || t.joker_state !== 'armed') continue;
          if (q.question_type === 'team' && t.id !== a.p_team_id) continue;
          Object.assign(t, { joker_state: 'used', joker_question_id: q.id, joker_amount: Math.max(0, Math.min(t.joker_amount || 0, t.score)) });
        }
        notify('teams', r.id);
      }
      notify('rooms', r.id); return ok(null);
    },
    host_finish_question: (a) => { const r = hostRoom(a); Object.assign(r, { active_question_id: null, active_team_id: null, rebound: false, phase: 'board', question_ends_at: null, buzzer_winner_team_id: null, buzzer_open: false }); notify('rooms', r.id); return ok(null); },
    host_open_rebound: (a) => {
      const r = hostRoom(a); const q = allQ().find(x => x.id === r.active_question_id);
      if (!q || q.question_type !== 'team' || !r.active_team_id) return err('Nachbuzzern geht nur bei Fragen an ein Team.');
      if (r.rebound) return err('Die anderen Teams dürfen schon nachbuzzern.');
      Object.assign(r, { phase: 'buzzer', rebound: true, buzzer_open: true, buzzer_winner_team_id: null, buzzer_round: r.buzzer_round + 1, question_ends_at: null, question_paused: false, question_revealed: false, buzzer_opened_at: new Date().toISOString(), buzz_first_at: null });
      W.log.push(['rebound', r.code]); notify('rooms', r.id); return ok(null);
    },
    host_close_buzzer: (a) => { const r = hostRoom(a); r.buzzer_open = false; notify('rooms', r.id); return ok(null); },
    host_reopen_buzzer: (a) => { const r = hostRoom(a); Object.assign(r, { buzzer_open: true, buzzer_winner_team_id: null, buzzer_round: r.buzzer_round + 1, question_ends_at: null, buzzer_opened_at: new Date().toISOString(), buzz_first_at: null }); notify('rooms', r.id); return ok(null); },
    buzz: (a) => {
      const r = roomByCode(a.p_code); const t = teamByToken(r, a.p_team_token);
      if (r.rebound && t.id === r.active_team_id) return err('Ihr wart bei dieser Frage schon an der Reihe.');
      if (!r.buzzer_open || r.buzzer_winner_team_id) return err('Zu spät, jemand war schneller.');
      if (W.buzzed[r.id].has(t.id)) return err('Du hast schon gebuzzert.');
      if (!r.buzz_first_at && r.buzzer_opened_at && now() > new Date(r.buzzer_opened_at).getTime() + BUZZ_OPEN + 1000) return err('Die Zeit zum Buzzern ist abgelaufen.');
      if (a.p_reaction_ms != null) {   // fair: Versuch merken, nach 600 ms entscheidet settle_buzzer
        const first = r.buzz_first_at ? new Date(r.buzz_first_at).getTime() : null;
        if (first && now() > first + BUZZ_WINDOW) return err('Zu spät, ein anderes Team war schneller.');
        const key = `${r.id}:${r.active_question_id}:${r.buzzer_round}`, att = (W.attempts[key] ||= {});
        if (att[t.id]) return err('Ihr habt schon gebuzzert.');
        att[t.id] = { reaction: Math.max(0, Math.min(600000, a.p_reaction_ms)), arrived: now() };
        W.log.push(['buzz-attempt', t.name, a.p_reaction_ms]);
        if (!first) { r.buzz_first_at = new Date().toISOString(); notify('rooms', r.id); }
        return ok({ settle_in_ms: Math.max(0, new Date(r.buzz_first_at).getTime() + BUZZ_WINDOW - now()) });
      }
      W.buzzed[r.id].add(t.id); const q = allQ().find(x => x.id === r.active_question_id);
      (W.buzzMs[r.id] ||= []).push({ team_id: t.id, question_id: q.id, ms: now() - (W.startedAt[r.id] || now()) });
      Object.assign(r, { buzzer_winner_team_id: t.id, buzzer_open: false, question_ends_at: new Date(now() + BUZZ_ANSWER).toISOString() });   // Nachbuzzern: kein Timer
      if (t.joker_state === 'armed' && !r.rebound) { Object.assign(t, { joker_state: 'used', joker_question_id: q.id, joker_amount: Math.max(0, Math.min(t.joker_amount || 0, t.score)) }); notify('teams', r.id); }
      notify('rooms', r.id); return ok(null);
    },
    settle_buzzer: (a) => {
      const r = roomByCode(a.p_code); if (!r) return err('Raum nicht gefunden.');
      if (!r.buzz_first_at || r.buzzer_winner_team_id || r.phase !== 'buzzer') return ok({ done: true });
      const first = new Date(r.buzz_first_at).getTime(), left = first + BUZZ_WINDOW - now();
      if (left > 0) return ok({ wait_ms: left });
      const opened = r.buzzer_opened_at ? new Date(r.buzzer_opened_at).getTime() : null;
      const eff = x => opened == null ? x.reaction : Math.max(100, Math.min(x.reaction, x.arrived - opened), x.arrived - opened - 1500);
      const att = Object.entries(W.attempts[`${r.id}:${r.active_question_id}:${r.buzzer_round}`] || {})
        .filter(([tid, x]) => W.teams[tid] && x.arrived <= first + BUZZ_WINDOW).sort((x, y) => eff(x[1]) - eff(y[1]) || x[1].arrived - y[1].arrived);
      if (!att.length) { r.buzz_first_at = null; notify('rooms', r.id); return ok({ done: true }); }
      const [tid, x] = att[0], t = W.teams[tid], q = allQ().find(z => z.id === r.active_question_id);
      W.buzzed[r.id].add(tid); (W.buzzMs[r.id] ||= []).push({ team_id: tid, question_id: q.id, ms: x.arrived - (W.startedAt[r.id] || x.arrived) });
      Object.assign(r, { buzzer_winner_team_id: tid, buzzer_open: false, question_ends_at: new Date(now() + BUZZ_ANSWER).toISOString() });   // Nachbuzzern: kein Timer
      if (t.joker_state === 'armed' && !r.rebound) { Object.assign(t, { joker_state: 'used', joker_question_id: q.id, joker_amount: Math.max(0, Math.min(t.joker_amount || 0, t.score)) }); notify('teams', r.id); }
      W.log.push(['buzz-winner', t.name, eff(x)]);
      notify('rooms', r.id); return ok({ done: true, winner: tid });
    },
    player_get_active_question: (a) => {
      const r = roomByCode(a.p_code); const t = teamByToken(r, a.p_team_token); const q = allQ().find(x => x.id === r.active_question_id); if (!q) return ok(null);
      const { correct_answer, audio_url, color_task, image_url, ...pub } = q;
      return ok({ ...pub, image_url: color_task ? null : image_url, color_task: color_task ? { grey_url: color_task.grey_url, mask_url: color_task.mask_url } : null,
        has_audio: !!audio_url, has_buzzed: W.buzzed[r.id]?.has(t.id) || false, fifty_hidden: W.fifty[`${r.id}:${q.id}:${t.id}`] || [] });
    },
    host_get_question_details: (a) => { const q = allQ().find(x => x.id === a.p_question_id); return ok([{ correct_answer: q.correct_answer }]); },
    host_get_submissions: (a) => { const r = hostRoom(a); return ok(Object.entries(W.subs).filter(([k]) => k.startsWith(`${r.id}:${r.active_question_id}:`)).map(([, s]) => s)); },
    get_my_submission: (a) => { const r = roomByCode(a.p_code); const t = teamByToken(r, a.p_team_token); const s = W.subs[subKey(r, t.id)]; return ok(s && s.submitted_at ? [s] : []); },
    submit_answer: (a) => {
      const r = roomByCode(a.p_code); const t = teamByToken(r, a.p_team_token); const k = subKey(r, t.id);
      W.submitCalls = (W.submitCalls || 0) + 1;
      if (W.subs[k]?.submitted_at) return err('Schon abgegeben');
      /* Wie in der Datenbank: 5 Sekunden Nachfrist nach Ablauf der Zeit */
      if (!r.question_paused && r.question_ends_at && Date.now() > new Date(r.question_ends_at).getTime() + 5000) return err('Die Zeit ist abgelaufen.');
      if (r.rebound && r.buzzer_winner_team_id !== t.id) return err('Nur das Team, das zuerst gebuzzert hat, darf antworten.');
      W.subs[k] = { team_id: t.id, answer_text: a.p_answer, submitted_at: new Date().toISOString(), points_awarded: 0 };
      W.log.push(['submit', t.name, a.p_answer]);
      // Wie in der Datenbank: Haben alle geantwortet, die antworten dürfen, endet die Zeit sofort
      const q = allQ().find(x => x.id === r.active_question_id);
      const allDone = q.question_type !== 'all' || Object.values(W.teams).filter(x => x.room_id === r.id).every(x => W.subs[subKey(r, x.id)]?.submitted_at);
      if (allDone) {
        const nowIso = new Date().toISOString();
        r.question_ends_at = !r.question_ends_at || r.question_ends_at > nowIso ? nowIso : r.question_ends_at;
        r.question_paused = false; r.paused_remaining_seconds = null;
        if (q.question_type === 'all') r.question_revealed = true;
      }
      notify('rooms', r.id); return ok(null);
    },
    // Version 10: Antwort ändern, bis aufgedeckt, die Zeit um oder bewertet ist
    change_answer: (a) => {
      const r = roomByCode(a.p_code); const t = teamByToken(r, a.p_team_token); const s = W.subs[subKey(r, t.id)];
      if (r.question_revealed) return err('Die Antworten wurden bereits aufgedeckt.');
      if (!r.question_paused && r.question_ends_at && new Date() > new Date(r.question_ends_at)) return err('Die Zeit ist abgelaufen.');
      if (!s?.submitted_at || s.graded) return err('Die Antwort lässt sich nicht mehr ändern.');
      s.answer_text = a.p_answer; s.submitted_at = new Date().toISOString(); W.log.push(['change', t.name, a.p_answer]);
      notify('rooms', r.id); return ok(null);
    },
    host_close_room: (a) => {
      const r = hostRoom(a); if (!r) return err('Kein Zugriff auf diesen Raum.');
      for (const [id, t] of Object.entries(W.teams)) if (t.room_id === r.id) { delete W.teams[id]; delete W.avatars?.[id]; }
      for (const k of Object.keys(W.subs)) if (k.startsWith(r.id + ':')) delete W.subs[k];
      delete W.rooms[r.id]; W.log.push(['close', r.code]); return ok(null);
    },
    host_reveal_answers: (a) => { const r = hostRoom(a); r.question_revealed = true; notify('rooms', r.id); return ok(null); },
    host_add_time: (a) => { const r = hostRoom(a); if (r.question_paused) r.paused_remaining_seconds += a.p_seconds; else r.question_ends_at = new Date(new Date(r.question_ends_at).getTime() + a.p_seconds * 1000).toISOString(); notify('rooms', r.id); return ok(null); },
    host_toggle_pause: (a) => {
      const r = hostRoom(a);
      if (r.question_paused) Object.assign(r, { question_paused: false, question_ends_at: new Date(now() + r.paused_remaining_seconds * 1000).toISOString() });
      else Object.assign(r, { question_paused: true, paused_remaining_seconds: Math.max(0, Math.ceil((new Date(r.question_ends_at) - now()) / 1000)) });
      notify('rooms', r.id); return ok(null);
    },
    host_grade_submission: (a) => {
      const r = hostRoom(a); const k = subKey(r, a.p_team_id); const s = W.subs[k] || (W.subs[k] = { team_id: a.p_team_id, answer_text: null, submitted_at: null, points_awarded: 0 });
      scoreChange(r, a.p_team_id, a.p_delta - (s.points_awarded || 0), false); s.points_awarded = a.p_delta; s.graded = true;
      W.log.push(['grade', W.teams[a.p_team_id].name, a.p_delta]);
      notify('teams', r.id); notify('rooms', r.id); return ok(null);
    },
    is_admin: () => ok(!!W.admin),
    send_feedback: (a) => { const m = String(a.p_message || '').trim(); if (!m) return err('Bitte schreib zuerst eine Nachricht.'); (W.feedback ||= []).unshift({ id: 'fb' + Date.now() + Math.random().toString(36).slice(2, 6), at: new Date().toISOString(), message: m.slice(0, 2000), contact: (a.p_contact || '').trim() || null, context: a.p_context || null, read: false }); return ok(null); },
    admin_feedback: () => W.admin ? ok({ unread: (W.feedback || []).filter(f => !f.read).length, items: W.feedback || [] }) : err('Kein Zugriff.'),
    admin_feedback_unread: () => ok(W.admin ? (W.feedback || []).filter(f => !f.read).length : 0),
    admin_feedback_mark: (a) => { if (!W.admin) return err('Kein Zugriff.'); const f = (W.feedback || []).find(x => x.id === a.p_id); if (f) f.read = a.p_read !== false; return ok(null); },
    admin_feedback_delete: (a) => { if (!W.admin) return err('Kein Zugriff.'); W.feedback = (W.feedback || []).filter(x => x.id !== a.p_id); return ok(null); },
    admin_claim: (a) => String(a.p_code || '').trim().toUpperCase() === 'TESTCODE' ? (W.admin = true, ok(true)) : err('Code ungültig oder schon verwendet.'),
    admin_usage: (a) => {
      if (!W.admin) return err('Kein Zugriff.');
      const ymd = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; const d = new Date(), from = new Date(d); from.setDate(d.getDate() - (a.p_days || 30) + 1); const day = ymd(d);
      return ok({ from: ymd(from), days: [{ day, metric: 'games', value: 3 }, { day, metric: 'signups', value: 2 }, { day, metric: 'quizzes', value: 4 }],
        hosts: [{ day, value: 2 }], totals: { accounts: 7, quizzes: 12, questions: 250, games: 9, rooms_open: 1 } });
    },
    host_rename_team: (a) => {
      const r = hostRoom(a); const t = W.teams[a.p_team_id]; const name = String(a.p_name || '').trim();
      if (!r || !t || t.room_id !== r.id) return err('Team nicht gefunden.');
      if (Object.values(W.teams).some(x => x.room_id === r.id && x.id !== t.id && x.name.toLowerCase() === name.toLowerCase())) return err('Dieser Teamname ist schon vergeben.');
      t.name = name; W.log.push(['rename', name]); notify('teams', r.id); return ok(null);
    },
    host_remove_team: (a) => {
      const r = hostRoom(a); const t = W.teams[a.p_team_id];
      if (!r || !t || t.room_id !== r.id) return err('Team nicht gefunden.');
      delete W.teams[t.id]; for (const k of Object.keys(W.subs)) if (W.subs[k].team_id === t.id) delete W.subs[k];
      if (r.active_team_id === t.id) r.active_team_id = null; if (r.buzzer_winner_team_id === t.id) r.buzzer_winner_team_id = null;
      W.log.push(['remove', t.name]); notify('teams', r.id); notify('rooms', r.id); return ok(null);
    },
    host_award_points: (a) => { const r = hostRoom(a); scoreChange(r, a.p_team_id, a.p_delta, true); notify('teams', r.id); return ok(null); },
    host_get_score_log: (a) => {
      const r = hostRoom(a); if (!r) return err('Kein Zugriff');
      return ok((W.scoreLog[r.id] || []).filter(e => W.teams[e.team_id]).map(e => { const q = e.question_id && allQ().find(x => x.id === e.question_id); return { ...e, category: q?.category_title || null, points: q?.points || null }; }).reverse());
    },
    player_arm_joker: (a) => {
      const r = roomByCode(a.p_code); const t = teamByToken(r, a.p_team_token);
      if (r.active_question_id) return err('Den Joker könnt ihr nur zwischen den Fragen setzen.');
      if (t.joker_state === 'used') return err('Ihr habt euren Joker schon eingesetzt.');
      if (t.score <= 0) return err('Für den Joker braucht ihr zuerst Punkte.');
      if (!(a.p_amount >= 1 && a.p_amount <= t.score)) return err(`Der Einsatz muss zwischen 1 und ${t.score} Punkten liegen.`);
      Object.assign(t, { joker_state: 'armed', joker_amount: a.p_amount, joker_question_id: null }); W.log.push(['joker', t.name, a.p_amount]);
      notify('teams', r.id); return ok(null);
    },
    player_disarm_joker: (a) => {
      const r = roomByCode(a.p_code); const t = teamByToken(r, a.p_team_token);
      if (r.active_question_id) return err('Den Joker könnt ihr nur zwischen den Fragen zurücknehmen.');
      if (t.joker_state !== 'armed') return err('Der Joker ist nicht gesetzt oder schon eingesetzt.');
      Object.assign(t, { joker_state: 'available', joker_amount: null, joker_question_id: null }); notify('teams', r.id); return ok(null);
    },
    player_set_avatar: (a) => {
      const r = roomByCode(a.p_code); const t = r && teamByToken(r, a.p_team_token); if (!t) return err('Ihr seid nicht mehr in diesem Raum.');
      if (a.p_data && (a.p_data.length > 80000 || !/^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(a.p_data))) return err('Das Bild ist zu gross oder ungültig.');
      W.avatars = W.avatars || {}; if (a.p_data) W.avatars[t.id] = a.p_data; else delete W.avatars[t.id];
      t.avatar_version = (t.avatar_version || 0) + 1; W.log.push(['avatar', t.name, (a.p_data || '').length]); notify('teams', r.id); return ok(null);
    },
    get_team_avatars: (a) => {
      const r = roomByCode(a.p_code); if (!r) return ok([]);
      return ok(Object.values(W.teams).filter(t => t.room_id === r.id && W.avatars?.[t.id]).map(t => ({ team_id: t.id, data: W.avatars[t.id] })));
    },
    player_use_fifty: (a) => {
      const r = roomByCode(a.p_code); const t = teamByToken(r, a.p_team_token); const q = allQ().find(x => x.id === r.active_question_id);
      if (t.fifty_used) return err('Ihr habt den 50:50-Joker schon eingesetzt.');
      const letters = [...q.prompt.matchAll(/^\s*([A-F])\)\s+\S/gm)].map(m => m[1]); const correct = (q.correct_answer.match(/^([A-F])\)/) || [])[1];
      if (letters.length < 3 || !correct) return err('Der 50:50-Joker geht nur bei Multiple-Choice-Fragen mit mindestens drei Antworten.');
      const hidden = letters.filter(l => l !== correct).sort(() => Math.random() - .5).slice(0, letters.length - 2);
      W.fifty[`${r.id}:${q.id}:${t.id}`] = hidden; t.fifty_used = true; notify('teams', r.id); return ok(hidden);
    },
    host_get_game_stats: (a) => {
      const r = hostRoom(a); if (!r) return err('Kein Zugriff');
      const questions = [...W.used[r.id]].map(id => { const q = allQ().find(x => x.id === id); return { id, used_at: W.usedAt[r.id + ':' + id], points: q.points, category: q.category_title, question_type: q.question_type }; });
      const results = Object.entries(W.subs).filter(([k]) => k.startsWith(r.id + ':')).map(([k, s]) => ({ team_id: s.team_id, question_id: k.split(':')[1], points_awarded: s.points_awarded, submitted_at: s.submitted_at, graded: true }));
      return ok({ questions, results, buzzes: W.buzzMs[r.id] || [] });
    },
    get_quiz_set_for_edit: (a) => ok(W.quizSets[a.p_quiz_set_id]),
    create_quiz_set: (a, me) => { const id = uid('quiz'); W.quizSets[id] = { id, title: a.p_title, owner: me?.uid || 'u1', categories: [] }; return ok([{ quiz_set_id: id }]); },
    save_quiz_set: (a) => {
      const s = W.quizSets[a.p_quiz_set_id];
      /* Version wie auf dem Server: bisheriger Stand vor dem Überschreiben, höchstens 30 */
      if (s.categories?.length) {
        const board = s.categories.map(c => ({ title: c.title, color: c.color, image_url: c.image_url, questions: (c.questions || []).map(q => ({ points: q.points, prompt: q.prompt, correct_answer: q.correct_answer, image_url: q.image_url, audio_url: q.audio_url, color_task: q.color_task, question_type: q.question_type })) }));
        const vs = W.versions[s.id] = W.versions[s.id] || [], last = vs[0];
        if (!last || last.title !== s.title || JSON.stringify(last.board) !== JSON.stringify(board)) vs.unshift({ id: uid('v'), created_at: new Date(Date.now() + vs.length).toISOString(), title: s.title, board });
        vs.splice(30);
      }
      s.title = a.p_title; s.updated_at = new Date().toISOString();
      s.categories = a.p_board.map((c, ci) => { const cid = uid('c'); return { id: cid, quiz_set_id: s.id, title: c.title, position: ci, color: /^#[0-9a-f]{6}$/.test(c.color || '') ? c.color : null, image_url: /^https?:\/\//.test(c.image_url || '') ? c.image_url : null, questions: c.questions.map((q, qi) => ({ duration_seconds: 45, ...q, id: uid('q'), category_id: cid, position: qi + 1 })) }; });
      W.log.push(['save', JSON.stringify(a.p_board)]);
      return ok(null);
    },
    list_quiz_versions: (a) => ok((W.versions[a.p_quiz_set_id] || []).map(v => ({ id: v.id, created_at: v.created_at, title: v.title, categories: v.board.length, questions: v.board.reduce((n, c) => n + c.questions.length, 0) }))),
    restore_quiz_version: (a) => { const v = (W.versions[a.p_quiz_set_id] || []).find(x => x.id === a.p_version_id); if (!v) return err('Version nicht gefunden.'); return rpc.save_quiz_set({ p_quiz_set_id: a.p_quiz_set_id, p_title: v.title, p_board: JSON.parse(JSON.stringify(v.board)) }); },
    delete_quiz_set: (a) => { delete W.quizSets[a.p_quiz_set_id]; return ok(null); },
  };

  // Attach a whole browser context (so popups opened via window.open work too).
  W.attachContext = async (context, { user = false, userId = 'u1', name = 'ctx', autoConfirm = true } = {}) => {
    const watch = (page) => {
      W.pages.push(page);
      page.on('pageerror', e => console.log(`[${name}] PAGEERROR`, e.message));
      page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) console.log(`[${name}] console.error`, m.text()); });
    };
    context.on('page', watch);
    // MOQUIZ-Bestätigungsfenster automatisch mit OK bestätigen; Texte landen in window.__dialogs
    if (autoConfirm) await context.addInitScript(() => {
      new MutationObserver(() => {
        const m = document.getElementById('dlgModal'); if (!m) return;
        if (m.classList.contains('hidden')) { delete m.dataset.auto; return; }
        if (m.dataset.auto) return;
        m.dataset.auto = '1'; (window.__dialogs ||= []).push(document.getElementById('dlgText').textContent);
        setTimeout(() => document.getElementById('dlgOk').click(), 30);
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
    });
    await context.exposeBinding('__mockRpc', async (src, n, a, me = null) => {
      const f = rpc[n]; if (!f) { console.log('MISSING RPC', n); return err('missing rpc ' + n); }
      if (W.failNext?.[n]) { W.failNext[n]--; return err(W.failText || 'Netzwerkfehler'); }   // Tests: einmal scheitern lassen
      try { return JSON.parse(JSON.stringify(f(a, { uid: me }))); } catch (e) { console.log('RPC ERROR', n, e); return err(String(e)); }
    });
    await context.exposeBinding('__mockSend', async (src, topic, event, payload) => {
      W.log.push(['bc', name, event, JSON.stringify(payload).slice(0, 160)]);
      for (const p of W.pages) { if (p !== src.page && !p.isClosed()) p.evaluate(([t, e, pl]) => window.__mockBroadcast && window.__mockBroadcast(t, e, pl), [topic, event, payload]).catch(() => {}); }
      return true;
    });
    if (user) await context.addInitScript(id => { window.__mockUser = { id, user_metadata: { username: id === 'u1' ? 'moritz' : 'gast' } }; }, userId);
    await context.addInitScript({ path: __dirname + '/mock-client.js' });
  };
  W.rpc = rpc;
  return W;
}

module.exports = { startServer, createWorld, PORT };
