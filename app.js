'use strict';
/* MOQUIZ Frontend
   Backend: Supabase (RPC-Funktionen, Tabellen rooms und teams, Realtime)
   Hosting: Vercel (statisch, vercel.json leitet /ABCD auf index.html um)

   Rollen:
   - host:   Steuerung (Laptop oder Handy)
   - screen: Beamer-Ansicht ohne Lösungen und Steuerknöpfe (?beamer)
   - player: Teams auf dem Handy

   Zusätzlicher Zustand ohne Datenbank (Lösung zeigen, Rangliste,
   Finalrunde, Siegerehrung) wird vom Host über einen Supabase-Broadcast-Kanal verteilt. */

/* =========================================================
   Konfiguration
   ========================================================= */
const SUPABASE_URL = 'https://ottfpxtkgjkesidwfoxn.supabase.co';
const SUPABASE_KEY = 'sb_publishable_QL_3phtu_z8r8NMaIhBtig_yvxyOV6V';
const SUPABASE_SCRIPTS = ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', 'https://unpkg.com/@supabase/supabase-js@2'];
const TEAM_EMOJIS = ['🦊', '🐙', '🦄', '🐸', '🐼', '🦁', '🐝', '🦖', '🍕', '🔥'];
const SESSION_KEY = 'quizDuellSession', HOST_KEY = 'moquizHostSession';
const OWNER_SECRETS_KEY = 'quizDuellOwnerSecrets';

/* =========================================================
   Hilfsfunktionen
   ========================================================= */
const $ = id => document.getElementById(id);
const safe = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));
const normaliseCode = v => String(v ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
const typeLabel = t => ({ buzzer: 'Buzzer', all: 'Alle antworten', team: 'Ein Team' }[t] || t);
const MC_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const TYPES = [['all', 'Alle antworten'], ['team', 'Ein Team'], ['buzzer', 'Buzzer']];
/* Spielanleitung für Hosts (Editor, Lobby, Menü): wer antwortet und was die Formate tun */
const GUIDE_TYPES = {
  all: 'Alle Teams tippen ihre Antwort aufs Handy. Jedes Team mit richtiger Antwort erhält die Punkte, falsch kostet nichts.',
  team: 'Du wählst ein Team, nur dieses antwortet. Richtig gibt die Punkte, falsch kostet die Hälfte. Danach dürfen die übrigen Teams nachbuzzern: richtig gibt die Hälfte, falsch kostet die Hälfte.',
  buzzer: 'Alle haben 10 Sekunden zum Buzzern. Das schnellste Team hat 10 Sekunden, um die Antwort einzutippen. Richtig gibt die Punkte, falsch kostet die Hälfte, danach wird neu gebuzzert.',
};
const GUIDE_FORMATS = {
  text: 'Die Teams tippen eine Antwort. Ist eine Lösung hinterlegt, schlägt MOQUIZ die Wertung vor und toleriert Tippfehler; sonst bewertest du selbst.',
  mc: 'Vier Antworten zum Antippen (A bis D). Wird automatisch bewertet.',
  estimate: 'Die Teams schätzen eine Zahl, auf Wunsch mit Einheit und Bild (z.B. «Wie teuer ist dieser Schuh?»). Bei «Alle antworten» gewinnt die nächste Zahl.',
  list: 'In 45 Sekunden so viele passende Begriffe wie möglich nennen. Bei «Alle antworten» gewinnt, wer am meisten gültige nennt.',
  chain: 'Alle Teams spielen. Reihum nennt jedes Team einen Begriff, 10 Sekunden pro Zug. Wer nichts Gültiges nennt, scheidet aus; das letzte Team gewinnt.',
  color: 'Ein Logo mit einer grauen Fläche. Die Teams mischen die fehlende Farbe auf dem Handy. Bei «Alle antworten» gewinnt die genaueste Farbe, sonst zählt ab 90 % als richtig.',
  image: 'Eine Frage zu einem Bild, das auf Beamer und Handy erscheint.',
  outline: 'Der Umriss eines Landes oder einer Figur aus einem eigenen Bild erscheint, die Teams nennen den Namen. Bei eigenen Bildern zeigt die Lösung das Original.',
  audio: 'Ein Ausschnitt läuft auf dem Beamer. Der Timer startet, wenn er einmal ganz gelaufen ist.',
  tempo: 'Ein Song läuft, danach tippen die Teams den Takt auf dem Handy nach. Bei «Alle antworten» gewinnt die kleinste Abweichung, sonst zählt ±5 % als richtig.',
  angle: 'Die Teams neigen das Handy, bis der Winkel stimmt (z.B. die Steilheit einer Piste). Bei «Alle antworten» gewinnt der nächste Winkel, sonst zählen ±3°.',
  pin: 'Die Teams setzen einen Pin auf der Karte. Bei «Alle antworten» gewinnt der nächste Pin, sonst zählen bis 10 km als richtig.',
  compass: 'Die Teams halten das Handy flach und richten es in eine Himmelsrichtung oder zu einem Ort aus («In welcher Richtung liegt Rom?»). Bei «Alle antworten» gewinnt die kleinste Abweichung, sonst zählen ±15°.',
};
/* Wer antwortet, wird pro Kategorie festgelegt. Gespeichert wird es weiterhin bei jeder Frage;
   bei älteren Quizzes mit gemischten Arten gilt die häufigste Art der Kategorie. */
function categoryType(qs) {
  const n = {}; for (const q of qs) n[q.question_type || 'all'] = (n[q.question_type || 'all'] || 0) + 1;
  return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || 'all';
}
function storageGet(key) { try { return window.localStorage?.getItem(key) ?? null; } catch { return null; } }
function storageSet(key, value) { try { window.localStorage?.setItem(key, value); return true; } catch { return false; } }
function storageRemove(key) { try { window.localStorage?.removeItem(key); return true; } catch { return false; } }
function storageJson(key, fallback) { try { const v = JSON.parse(storageGet(key) || 'null'); return v ?? fallback; } catch { return fallback; } }
function setMsg(id, text = '') { const el = $(id); if (el) el.textContent = text; }
function toast(text, ms = 2200) { const el = $('toast'); el.textContent = text; el.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), ms); }
function formatTime(sec) { if (sec == null) return '--:--'; const s = Math.max(0, sec), m = Math.floor(s / 60), r = s % 60; return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0'); }
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n);
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
function errText(e) { return e?.message || String(e || 'Unbekannter Fehler'); }

/* Einfaches Cache für innerHTML, damit Eingaben, Fokus und Animationen erhalten bleiben */
const viewCache = {};
/* Fokus über das Neuzeichnen retten: gleiches Element (id, onclick, data-*) oder Nachbar an gleicher Stelle */
function focusKey(el) {
  if (!el || el === document.body) return null;
  if (el.id) return '#' + CSS.escape(el.id);
  for (const a of ['onclick', 'data-mc', 'data-grade', 'data-q', 'aria-label']) { const v = el.getAttribute(a); if (v) return `${el.tagName.toLowerCase()}[${a}="${CSS.escape(v)}"]`; }
  return null;
}
/* Neuen Inhalt in den bestehenden einarbeiten, statt alles zu ersetzen: Elemente, Bilder und laufende
   Animationen bleiben stehen, nur Geändertes wird angepasst (sonst flackert der Beamer bei jeder Abgabe). */
const sameNode = (a, b) => a.nodeType === b.nodeType && (a.nodeType !== 1 || (a.tagName === b.tagName && (a.id || '') === (b.id || '') && (a.getAttribute('data-key') || '') === (b.getAttribute('data-key') || '')));
function morphChildren(from, to) {
  const next = [...to.childNodes];
  next.forEach((t, i) => {
    const f = from.childNodes[i];
    if (!f) from.appendChild(document.importNode(t, true));
    else if (sameNode(f, t)) morphNode(f, t);
    else from.replaceChild(document.importNode(t, true), f);
  });
  while (from.childNodes.length > next.length) from.removeChild(from.lastChild);
}
function morphNode(f, t) {
  if (f.nodeType !== 1) { if (f.nodeValue !== t.nodeValue) f.nodeValue = t.nodeValue; return; }
  for (const { name } of [...f.attributes]) if (!t.hasAttribute(name)) f.removeAttribute(name);
  for (const { name, value } of [...t.attributes]) if (f.getAttribute(name) !== value) f.setAttribute(name, value);
  morphChildren(f, t);
}
function morphHtml(el, html) {
  const tpl = document.createElement('template'); tpl.innerHTML = html;
  morphChildren(el, tpl.content);
}
function setHtml(id, html, { morph = false } = {}) {
  const el = $(id); if (!el) return false;
  if (viewCache[id] === html && el.innerHTML) return false;
  if (morph && el.firstChild) { viewCache[id] = html; morphHtml(el, html); return true; }
  const act = document.activeElement, inside = act && act !== document.body && el.contains(act);
  const key = inside ? focusKey(act) : null;
  const idx = inside ? [...el.querySelectorAll('button,a[href],input,textarea,select,[tabindex]')].indexOf(act) : -1;
  viewCache[id] = html; el.innerHTML = html;
  if (inside && !['INPUT', 'TEXTAREA'].includes(act.tagName)) {
    let next = null; try { next = key && el.querySelector(key); } catch { next = null; }
    if (!next && idx >= 0) next = el.querySelectorAll('button,a[href],input,textarea,select,[tabindex]')[idx] || null;
    next?.focus({ preventScroll: true });
  }
  return true;
}

/* =========================================================
   Datenbank
   ========================================================= */
let db = null, supabaseLoadPromise = null;
function loadExternalScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = () => resolve(); s.onerror = () => { s.remove(); reject(new Error('Script konnte nicht geladen werden')); };
    document.head.appendChild(s);
  });
}
async function ensureDb() {
  if (db) return db;
  if (window.supabase) { db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY); return db; }
  if (!supabaseLoadPromise) {
    supabaseLoadPromise = (async () => {
      let lastError = null;
      for (const src of SUPABASE_SCRIPTS) { try { await loadExternalScript(src); if (window.supabase) break; } catch (e) { lastError = e; } }
      if (!window.supabase) throw lastError || new Error('Supabase konnte nicht geladen werden');
      db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
      return db;
    })();
  }
  try { return await supabaseLoadPromise; } catch (e) { supabaseLoadPromise = null; throw e; }
}
const connectionErrorText = () => 'Verbindung konnte nicht hergestellt werden. Prüfe die Internetverbindung und lade die Seite neu.';
/* RPC mit einheitlicher Fehlerbehandlung: wirft bei Fehler */
const NET_ERROR = 'Keine Verbindung zum Server. Prüft das WLAN und versucht es nochmals.';
async function rpc(name, args) {
  try { await ensureDb(); } catch { throw new Error(connectionErrorText()); }
  let res;
  try { res = await db.rpc(name, args); } catch { throw new Error(NET_ERROR); }
  const { data, error } = res;
  /* Netzwerkfehler (WLAN weg) verständlich statt «Failed to fetch» (F59) */
  if (error) throw new Error(/fetch|network|load failed|timeout|ECONN/i.test(error.message || '') || !error.message ? NET_ERROR : error.message);
  return data;
}
const hostArgs = (extra = {}) => ({ p_code: current.code, p_host_secret: current.hostSecret, ...extra });
const teamArgs = (extra = {}) => ({ p_code: current.code, p_team_token: current.teamToken, ...extra });

/* =========================================================
   Ton und Vibration
   ========================================================= */
const Sfx = (() => {
  let ctx = null, enabled = storageGet('moquizSound') !== 'off';
  function ensure() {
    if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; try { ctx = new AC(); } catch { return null; } }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  function tone(freq, dur, { type = 'sine', vol = .2, delay = 0, slide = null } = {}) {
    const c = ensure(); if (!c || c.state !== 'running') return;
    const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  const sounds = {
    tick: () => tone(880, .07, { type: 'square', vol: .06 }),
    end: () => { tone(220, .5, { type: 'sawtooth', vol: .14 }); tone(165, .65, { type: 'sawtooth', vol: .1, delay: .05 }); },
    start: () => { tone(440, .12, { type: 'triangle', vol: .14 }); tone(660, .2, { type: 'triangle', vol: .14, delay: .1 }); },
    buzz: () => { tone(140, .5, { type: 'sawtooth', vol: .22 }); tone(147, .5, { type: 'square', vol: .1 }); },
    join: () => tone(660, .14, { type: 'triangle', vol: .12, slide: 990 }),
    correct: () => { tone(523, .12, { type: 'triangle', vol: .16 }); tone(659, .12, { type: 'triangle', vol: .16, delay: .1 }); tone(784, .28, { type: 'triangle', vol: .16, delay: .2 }); },
    wrong: () => { tone(311, .18, { type: 'square', vol: .1 }); tone(233, .38, { type: 'square', vol: .1, delay: .16 }); },
    double: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, .15, { type: 'triangle', vol: .15, delay: i * .1 })),
    fanfare: () => [392, 523, 659, 784, 659, 784].forEach((f, i) => tone(f, i === 5 ? .7 : .16, { type: 'triangle', vol: .17, delay: i * .15 })),
    pop: () => tone(520 + Math.random() * 380, .07, { type: 'triangle', vol: .07, slide: 900 }),
    shuffle: () => [0, 1, 2, 3, 4, 5].forEach(i => tone(240 + Math.random() * 160, .05, { type: 'square', vol: .035, delay: i * .07 })),
    whoosh: () => tone(260, .3, { type: 'sine', vol: .1, slide: 820 }),
    land: () => { tone(330, .09, { type: 'triangle', vol: .13 }); tone(660, .14, { type: 'triangle', vol: .1, delay: .05 }); },
    drumroll: () => { for (let i = 0; i < 26; i++) tone(120 + i * 4, .06, { type: 'square', vol: .03 + i * .003, delay: i * .072 }); },
  };
  /* Der Beamer wird vom Host-Fenster geöffnet. Hat der Beamer selbst noch keine Freigabe
     für Ton (der Browser verlangt einen Klick im Fenster), spielt das Host-Fenster die Töne.
     Beide laufen auf demselben Laptop, der Ton kommt also aus denselben Lautsprechern. */
  const ownRunning = () => !!ctx && ctx.state === 'running';
  function opener() { try { const o = window.opener; return o && !o.closed && o.moquizSfx?.ownRunning() ? o.moquizSfx : null; } catch { return null; } }
  const api = {
    play(name) {
      if (!enabled || !sounds[name]) return;
      const o = !ownRunning() && opener();
      if (o) { o.playRaw(name); return; }
      try { sounds[name](); } catch { /* ignorieren */ }
    },
    playRaw(name) { try { sounds[name]?.(); } catch { /* ignorieren */ } },
    ownRunning,
    unlock() { ensure(); },
    get enabled() { return enabled; },
    set enabled(v) { enabled = !!v; storageSet('moquizSound', v ? 'on' : 'off'); if (v) ensure(); },
    sync(v) { enabled = !!v; },
    get running() { return ownRunning() || !!opener(); },
  };
  window.moquizSfx = api;
  return api;
})();
function vibrate(pattern) { try { navigator.vibrate?.(pattern); } catch { /* nicht unterstützt */ } }

/* =========================================================
   Konfetti
   ========================================================= */
function confetti(ms = 4000) {
  if (reducedMotion()) return;
  const cv = document.createElement('canvas'); cv.className = 'confetti'; document.body.appendChild(cv);
  const g = cv.getContext('2d'), dpr = window.devicePixelRatio || 1;
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  const colors = ['#f36fc6', '#ffd426', '#8fd39a', '#a7adff', '#ff7448', '#7ad8d2'];
  const parts = Array.from({ length: 170 }, () => ({
    x: Math.random() * cv.width, y: -Math.random() * cv.height * .6, w: (6 + Math.random() * 8) * dpr, h: (9 + Math.random() * 10) * dpr,
    vy: (2.5 + Math.random() * 4) * dpr, vx: (Math.random() - .5) * 3 * dpr, r: Math.random() * 6, vr: (Math.random() - .5) * .25,
    c: colors[Math.random() * colors.length | 0],
  }));
  const t0 = performance.now();
  (function frame(t) {
    g.clearRect(0, 0, cv.width, cv.height);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.r += p.vr;
      if (p.y > cv.height && t - t0 < ms - 1200) { p.y = -20; p.x = Math.random() * cv.width; }
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      g.lineWidth = 1.5 * dpr; g.strokeStyle = '#111'; g.strokeRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
    }
    if (t - t0 < ms) requestAnimationFrame(frame); else cv.remove();
  })(t0);
}

/* =========================================================
   QR-Code
   ========================================================= */
function qrSvg(text, label = 'QR-Code zum Beitreten') {
  if (typeof window.qrcode !== 'function') return `<svg class="qr" viewBox="0 0 10 10" role="img" aria-label="${safe(label)}"><rect width="10" height="10" fill="#fff"/></svg>`;
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 2; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges" role="img" aria-label="${safe(label)}"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#111"/></svg>`;
}

/* =========================================================
   Antworten: Vergleich mit Lösung, Schätzfragen, Einsatz
   ========================================================= */
/* Multiple Choice wird als lesbarer Text in der Frage gespeichert:
   Fragetext, Leerzeile, danach Zeilen "A) ...", "B) ..." usw. */
function parseMC(prompt) {
  const lines = String(prompt ?? '').replace(/\r/g, '').split('\n');
  let i = lines.length - 1; while (i >= 0 && !lines[i].trim()) i--;
  const opts = [];
  while (i >= 0) { const m = lines[i].match(/^\s*([A-F])\)\s+(.+?)\s*$/); if (!m) break; opts.unshift({ letter: m[1], text: m[2] }); i--; }
  if (opts.length < 2 || !opts.every((o, k) => o.letter === MC_LETTERS[k])) return null;
  return { text: lines.slice(0, i + 1).join('\n').trim(), options: opts };
}
function composeMC(text, options) { return (String(text || '').trim() + '\n\n' + options.map((o, k) => MC_LETTERS[k] + ') ' + o).join('\n')).trim(); }
function mcLetter(s) { const m = String(s ?? '').trim().match(/^([A-F])(?:\)|:|\.|\s|$)/i); return m ? m[1].toUpperCase() : null; }
/* Bildtext: optionale Zeile «[Bildtext: …]» ganz am Anfang der Frage; erscheint als Schriftzug über dem Bild */
const CAPTION_RE = /^\[Bildtext:\s*([^\]\n]*)\]\s*\n?/;
const imageCaption = q => CAPTION_RE.exec(q?.prompt || '')?.[1]?.trim() || '';
const captionHtml = q => { const t = imageCaption(q); return t ? `<span class="img-caption">${safe(t)}</span>` : ''; };
function promptText(q) {
  if (q && CAPTION_RE.test(q.prompt || '')) q = { ...q, prompt: q.prompt.replace(CAPTION_RE, '') }; const mc = parseMC(q?.prompt); if (mc) return mc.text; const est = parseEstimate(q?.prompt) || parseList(q?.prompt) || parseChain(q?.prompt); if (est) return est.text; const tp = parseTempo(q?.prompt) || parseAngle(q?.prompt) || parsePin(q?.prompt) || parseCompass(q?.prompt); return tp ? tp.text : (q?.prompt || ''); }
/* =========================================================
   Aufzählfrage: In 45 Sekunden so viele Antworten wie möglich nennen
   Die letzte Zeile der Frage lautet «Aufzählen: so viele wie möglich». Die Lösung ist
   entweder eine fertige Liste (z.B. «@ortschaften-ch») oder eine eigene Liste mit einer
   Antwort pro Zeile; Varianten derselben Antwort stehen mit / getrennt auf einer Zeile.
   Gewertet wird pro Team die Zahl der erkannten Antworten, Schreibfehler werden toleriert.
   ========================================================= */
const LIST_HINT = 'Aufzählen: so viele wie möglich';
const LIST_BUILTIN = { '@ortschaften-ch': { label: 'Ortschaften der Schweiz', src: '/vendor/ortschaften-ch.js', global: 'MOQUIZ_ORTE' } };
function parseList(prompt) {
  const lines = String(prompt ?? '').replace(/\r/g, '').trimEnd().split('\n');
  return lines.length > 1 && lines.at(-1).trim() === LIST_HINT ? { text: lines.slice(0, -1).join('\n').trim() } : null;
}
const composeList = text => String(text || '').trim() + '\n\n' + LIST_HINT;
/* Vereinheitlichen: Gross/Klein, Akzente, ä/ae, ß/ss, St./Sankt/Saint, Satzzeichen */
const listKey = s => String(s ?? '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u').replace(/\b(sankt|saint|sainte|ste)\b/g, 'st').replace(/[^a-z0-9]/g, '');
/* Erlaubte Tippfehler: bis 4 Zeichen keiner, bis 8 Zeichen einer, sonst zwei */
const listTolerance = len => len <= 4 ? 0 : len <= 8 ? 1 : 2;
function editDistance(a, b, max) {   /* Damerau-Levenshtein (Vertauschung zählt als ein Fehler) */
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let pp = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let rowMin = i;
    for (let k = 1; k <= b.length; k++) {
      let v = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
      if (pp && i > 1 && k > 1 && a[i - 1] === b[k - 2] && a[i - 2] === b[k - 1]) v = Math.min(v, pp[k - 2] + 1);
      cur.push(v); if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    pp = prev; prev = cur;
  }
  return prev[b.length];
}
function buildListIndex(text) {
  const items = [], exact = new Map(), byLen = new Map(), byName = new Map();
  for (const line of String(text || '').split('\n')) {
    const parts = line.split('/').map(s => s.trim()).filter(Boolean); if (!parts.length) continue;
    // Gleichnamige Einträge (z.B. Biel VS und Biel/Bienne) zählen als eine Antwort
    let i = byName.get(listKey(parts[0]));
    if (i === undefined) { i = items.length; items.push(parts[0]); byName.set(listKey(parts[0]), i); }
    for (const k of new Set(parts.map(listKey).filter(Boolean))) {
      if (!exact.has(k)) exact.set(k, i);
      if (!byLen.has(k.length)) byLen.set(k.length, []); byLen.get(k.length).push([k, i]);
    }
  }
  return { items, exact, byLen };
}
function matchListEntry(idx, raw) {
  const k = listKey(raw); if (!k) return null;
  if (idx.exact.has(k)) return { i: idx.exact.get(k), d: 0 };
  const max = listTolerance(k.length); if (!max) return null;
  let best = null;
  for (let len = k.length - max; len <= k.length + max; len++) for (const [key, i] of idx.byLen.get(len) || []) {
    const lim = Math.min(max, listTolerance(key.length)); if (!lim) continue;
    const d = editDistance(k, key, lim);
    if (d <= lim && (!best || d < best.d)) best = { i, d };
  }
  return best;
}
const listEntries = text => String(text ?? '').split('\n').map(s => s.trim()).filter(Boolean);
/* Auswertung eines Teams: ok = erkannt, fix = mit Tippfehler erkannt, dup = doppelt, no = unbekannt */
function evalListAnswer(idx, text, over = {}) {
  const seen = new Set(), items = [];
  listEntries(text).forEach((t, n) => {
    const m = matchListEntry(idx, t), o = over[n];
    let it = !m ? { t, s: 'no' } : { t, s: m.d ? 'fix' : 'ok', m: idx.items[m.i], i: m.i };
    if (o === 'no' && it.s !== 'no') it = { t, s: 'no', o: 1 };
    else if (o === 'ok' && it.s === 'no') it = { t, s: 'ok', m: t, i: 'x' + listKey(t), o: 1 };
    if (it.s !== 'no' && seen.has(it.i)) it = { t, s: 'dup', m: it.m };
    if (it.s === 'ok' || it.s === 'fix') seen.add(it.i);
    delete it.i; items.push(it);
  });
  return { n: seen.size, items };
}
const listIndexCache = new Map();
async function listIndexFor(correct) {
  const key = String(correct || '').trim(); if (listIndexCache.has(key)) return listIndexCache.get(key);
  let text = key;
  const b = LIST_BUILTIN[key];
  if (b) { if (!window[b.global]) await loadScriptOnce(b.src); text = window[b.global] || ''; }
  const idx = buildListIndex(text); listIndexCache.set(key, idx); return idx;
}
const listSourceLabel = correct => LIST_BUILTIN[String(correct || '').trim()]?.label || null;
/* Host: Ergebnisse berechnen und an Beamer und Handys verteilen (ui.list) */
let listBusy = false;
async function updateListResults() {
  if (current.mode !== 'host' || listBusy) return;
  const q = activeQuestion; if (!q || !parseList(q.prompt) || !hostQuestionDetails) return;
  listBusy = true;
  try {
    const idx = await listIndexFor(hostQuestionDetails.correct_answer);
    if (activeQuestion?.id !== q.id) return;
    const over = ui.list?.qid === q.id ? ui.list.over || {} : {}, res = {};
    for (const s of hostSubmissions) if (s.submitted_at) res[s.team_id] = evalListAnswer(idx, answerOnly(s.answer_text), over[s.team_id]);
    const next = { qid: q.id, res, over };
    if (JSON.stringify(next) !== JSON.stringify(ui.list)) setUi({ list: next });
  } catch (e) { toast(errText(e)); }
  finally { listBusy = false; }
}
/* Host korrigiert einen Eintrag: erkannt ↔ nicht erkannt */
function toggleListItem(teamId, n) {
  const q = activeQuestion; if (!q || ui.list?.qid !== q.id) return;
  const it = ui.list.res[teamId]?.items[n]; if (!it || it.s === 'dup') return;
  const over = structuredClone(ui.list.over || {}); over[teamId] = over[teamId] || {};
  if (it.o) delete over[teamId][n]; else over[teamId][n] = it.s === 'no' ? 'ok' : 'no';
  setUi({ list: { ...ui.list, over } }); updateListResults();
}
function listChips(r, { teamId = null } = {}) {
  if (!r) return '';
  return `<div class="lchips">${r.items.map((it, n) => {
    const title = it.s === 'fix' ? `erkannt als ${it.m}` : it.s === 'dup' ? 'doppelt' : it.s === 'no' ? 'nicht erkannt' : '';
    const label = it.s === 'fix' ? `${safe(it.m)}<small>${safe(it.t)}</small>` : safe(it.t);
    return teamId && it.s !== 'dup' ? `<button type="button" class="lchip ${it.s}" title="${title}, antippen zum Ändern" onclick="toggleListItem('${teamId}',${n})">${label}</button>` : `<span class="lchip ${it.s}" title="${title}">${label}</span>`;
  }).join('')}</div>`;
}
/* =========================================================
   Reihum: Die Teams nennen nacheinander je einen Begriff aus der Liste, 10 Sekunden pro Zug.
   Wer in dieser Zeit nichts Gültiges abgibt, scheidet aus; das letzte Team gewinnt die Punkte.
   Die letzte Zeile der Frage lautet «Reihum: 10 Sekunden pro Team», die Lösung ist eine Liste
   wie bei der Aufzählfrage (gleiche Toleranz für Tippfehler). Schiedsrichter ist der Host: Er
   prüft die Begriffe, führt die Zeit und verteilt den Spielstand als ui.chain an alle Geräte.
   Die Handys schicken ihre Versuche über den Broadcast-Kanal ('chain').
   ========================================================= */
const CHAIN_HINT = 'Reihum: 10 Sekunden pro Team';
const CHAIN_MS = 10000, CHAIN_GRACE = 700;
function parseChain(prompt) {
  const lines = String(prompt ?? '').replace(/\r/g, '').trimEnd().split('\n');
  return lines.length > 1 && lines.at(-1).trim() === CHAIN_HINT ? { text: lines.slice(0, -1).join('\n').trim() } : null;
}
const composeChain = text => String(text || '').trim() + '\n\n' + CHAIN_HINT;
const isChain = q => !!q && !!parseChain(q.prompt);
/* Reihum, Host: Spiel starten, Versuche prüfen, Zeit führen */
let chainTimer = 0, chainIdx = null, chainLocalUntil = 0, chainPending = null, chainDraft = '', chainFocusNext = false, chainLastTick = null;
async function chainIndex(q) {
  if (chainIdx?.qid === q.id) return chainIdx.idx;
  if (!hostQuestionDetails) await refreshState();
  const idx = await listIndexFor(hostQuestionDetails?.correct_answer || '');
  chainIdx = { qid: q.id, idx }; return idx;
}
async function startChain(q) {
  const order = shuffled(teamsState.map(t => t.id));
  if (!order.length) { toast('Noch keine Teams im Raum'); return; }
  try { await chainIndex(q); } catch (e) { toast(errText(e)); return; }
  const now = Date.now();
  setUi({ intro: { qid: q.id }, chain: { qid: q.id, order, out: [], turn: order[0], seq: 1, until: now + CHAIN_MS, used: [], tries: [], winner: null, over: false, paused: false, left: 0, points: q.points } });
  playFx('start'); runChainClock();
}
function runChainClock() { clearInterval(chainTimer); chainTimer = setInterval(chainTick, 200); }
function chainTick() {
  const c = ui.chain, q = activeQuestion;
  if (current.mode !== 'host' || !c || c.over || !q || c.qid !== q.id) { clearInterval(chainTimer); chainTimer = 0; return; }
  if (!c.paused && Date.now() > c.until + CHAIN_GRACE) chainEliminate(c.turn, c.seq);
}
function chainNext(c, fromId) {
  const i = c.order.indexOf(fromId);
  for (let s = 1; s <= c.order.length; s++) { const id = c.order[(i + s) % c.order.length]; if (!c.out.includes(id)) return id; }
  return null;
}
function chainEliminate(teamId, seq) {
  const c = structuredClone(ui.chain); if (!c || c.over || c.turn !== teamId || c.seq !== seq) return;
  c.out.push(teamId);
  const alive = c.order.filter(id => !c.out.includes(id));
  if (c.order.length > 1 && alive.length <= 1) return finishChain(c, alive[0] || null);
  if (!alive.length) return finishChain(c, null);
  Object.assign(c, { turn: chainNext(c, teamId), seq: c.seq + 1, until: Date.now() + CHAIN_MS, tries: [] });
  setUi({ chain: c }); playFx('wrong');
}
async function finishChain(c, winnerId) {
  Object.assign(c, { over: true, winner: winnerId, turn: null, seq: c.seq + 1, tries: [] });
  clearInterval(chainTimer); chainTimer = 0;
  setUi({ chain: c });
  if (winnerId) { playFx('correct'); await hostCall('host_award_points', { p_team_id: winnerId, p_delta: c.points || 0 }); await refreshState(); }
}
async function onChainAttempt(p) {
  const q = activeQuestion; let c = ui.chain;
  if (!p || !c || c.over || !q || c.qid !== q.id || p.qid !== q.id) return;
  if (c.used.some(u => u.id === p.id) || c.tries.some(t => t.id === p.id)) { broadcastUi(); return; }
  if (p.team !== c.turn || p.seq !== c.seq || c.paused || Date.now() > c.until + CHAIN_GRACE) return;
  const idx = await chainIndex(q);
  c = ui.chain; if (!c || c.over || p.team !== c.turn || p.seq !== c.seq) return;
  const text = String(p.text || '').trim().slice(0, 60); if (!text) return;
  const m = matchListEntry(idx, text);
  if (!m) return chainTry(p, text, 'unbekannt');
  if (c.used.some(u => u.k === m.i)) return chainTry(p, text, 'doppelt');
  chainAccept(p, text, idx.items[m.i], m.i);
}
function chainTry(p, text, why) { const c = structuredClone(ui.chain); c.tries = [...c.tries, { t: p.team, text, why, id: p.id }].slice(-6); setUi({ chain: c }); }
function chainAccept(p, text, label, key) {
  const c = structuredClone(ui.chain);
  c.used.push({ t: p.team, text, m: label, k: key, id: p.id });
  Object.assign(c, { turn: chainNext(c, p.team), seq: c.seq + 1, until: Date.now() + CHAIN_MS, tries: [] });
  setUi({ chain: c }); playFx('join');
}
/* Host lässt einen abgelehnten Begriff doch gelten (z.B. ein Name, der in der Liste fehlt) */
function chainAllow(id) {
  const c = ui.chain; const t = c?.tries.find(x => x.id === id); if (!t || c.over || t.t !== c.turn) return;
  chainAccept({ team: t.t, id: t.id }, t.text, t.text, 'x' + listKey(t.text) + ':' + t.id);
}
function chainTogglePause() {
  const c = structuredClone(ui.chain); if (!c || c.over) return;
  if (c.paused) Object.assign(c, { paused: false, until: Date.now() + (c.left || CHAIN_MS) });
  else Object.assign(c, { paused: true, left: Math.max(0, c.until - Date.now()) });
  setUi({ chain: c });
}
/* Alle Geräte: Restzeit des laufenden Zugs (die Uhren der Geräte gehen nie ganz gleich) */
function syncChainClock(prev) {
  const c = ui.chain;
  if (c?.sentAt) chainLocalUntil = Date.now() + (c.until - c.sentAt);
  if (chainPending && (!c || c.seq !== chainPending.seq || c.tries.some(t => t.id === chainPending.id))) chainPending = null;
  if (current.mode === 'player' && c && !c.over && c.turn === current.teamId && (prev?.chain?.turn !== c.turn || prev?.chain?.seq !== c.seq)) { vibrate(70); chainFocusNext = true; chainDraft = ''; }
}
function chainLeftMs() {
  const c = ui.chain; if (!c || c.over) return 0;
  if (c.paused) return c.left || 0;
  return Math.max(0, (current.mode === 'host' ? c.until : chainLocalUntil) - Date.now());
}
function updateChainClocks() {
  const els = document.querySelectorAll('[data-chain-clock]'); if (!els.length) return;
  const ms = chainLeftMs(), s = Math.ceil(ms / 1000), paused = !!ui.chain?.paused;
  els.forEach(el => {
    el.style.setProperty('--p', Math.min(1, ms / CHAIN_MS).toFixed(3));
    el.classList.toggle('is-low', !paused && ms <= 3000);
    const t = el.querySelector('[data-chain-left]'); if (t) t.textContent = paused ? 'Pause' : String(s);
  });
  const key = ui.chain ? ui.chain.seq + ':' + s : null;
  if (!paused && s > 0 && s <= 3 && key !== chainLastTick) { chainLastTick = key; playFx('tick'); }
}
/* Handy: Begriff abschicken; ohne Antwort des Hosts wird zweimal nachgefragt */
function sendChainAttempt(text) {
  const c = ui.chain; if (!c || c.over || c.turn !== current.teamId) return;
  const p = { qid: c.qid, team: current.teamId, seq: c.seq, text: text.slice(0, 60), id: Math.random().toString(36).slice(2, 10) };
  chainPending = p; sendBroadcast('chain', p); render();
  const again = n => setTimeout(() => {
    const cc = ui.chain; if (chainPending?.id !== p.id || cc?.seq !== p.seq) return;
    sendBroadcast('chain', p); if (n < 2) again(n + 1);
  }, 1300);
  again(1);
}
const chainClock = (big = false) => `<div class="chain-clock ${big ? 'big' : ''}" data-chain-clock><span data-chain-left></span></div>`;
const teamEmoji = t => (t && splitTeam(t.name).emoji) || '';
function chainTerms(c, { last = 0, cls = 'lchip ok', newest = false } = {}) {
  let list = last ? c.used.slice(-last) : c.used; if (newest) list = [...list].reverse();
  return list.map(u => `<span class="${cls}">${teamEmoji(getTeam(u.t)) ? `<i aria-hidden="true">${teamEmoji(getTeam(u.t))}</i>` : ''}${safe(u.m || u.text)}</span>`).join('');
}
function hostChainHtml(q) {
  const c = ui.chain?.qid === q.id ? ui.chain : null;
  const head = `<div class="question-meta"><div class="chips">${questionBadges(q, { forHost: true })}</div></div><div class="question-prompt">${safe(promptText(q))}</div>`;
  if (!c) return `<div class="question-stage">${head}<div class="status-line">Spiel wird gestartet …</div></div>`;
  const turn = getTeam(c.turn), w = getTeam(c.winner);
  const order = c.order.map(id => getTeam(id)).filter(Boolean).map(t => `<span class="chain-team ${c.out.includes(t.id) ? 'is-out' : ''} ${t.id === c.turn ? 'is-turn' : ''} ${t.id === c.winner ? 'is-win' : ''}">${teamBadge(t)}</span>`).join('');
  const tries = !c.over ? c.tries.filter(t => t.t === c.turn).map(t => `<div class="chain-try"><span><s>${safe(t.text)}</s> <small>${t.why === 'doppelt' ? 'schon genannt' : 'nicht in der Liste'}</small></span><button class="btn smallbtn" onclick="chainAllow('${t.id}')">Gelten lassen</button></div>`).join('') : '';
  const tools = c.over ? `<button class="btn primary" onclick="backToBoard()">Zurück zum Board</button>`
    : `<button class="btn ${c.paused ? 'primary' : ''}" onclick="chainTogglePause()">${c.paused ? 'Weiter' : 'Pause'}</button><button class="btn" onclick="backToBoard()">Zurück zum Board</button>`;
  return `<div class="question-stage chain-stage">${head}
    ${c.over ? `<div class="winner">${w ? `${teamBadge(w)} ist das letzte Team und erhält ${c.points} Punkte.` : 'Kein Team ist übrig.'}</div>` : `<div class="chain-now">${turn ? teamBadge(turn) : ''}<span>ist dran</span>${chainClock()}</div>`}
    <div class="chain-order">${order}</div>
    ${tries ? `<div class="chain-tries">${tries}</div>` : ''}
    <div class="chain-count">${plural(c.used.length, 'Begriff', 'Begriffe')}${c.used.length > 8 ? ', die neuesten:' : ''}</div>
    <div class="lchips chain-terms">${chainTerms(c, { last: 8, newest: true })}</div>
    <div class="question-controls"><div class="toolbar">${tools}</div></div>
  </div>`;
}
function screenChain(q) {
  const c = ui.chain?.qid === q.id ? ui.chain : null;
  if (!c) return `<div class="scr-q"><div class="scr-prompt">${safe(promptText(q))}</div></div>`;
  const turn = getTeam(c.turn), w = getTeam(c.winner), max = 60, more = Math.max(0, c.used.length - max);
  const order = c.order.map(id => getTeam(id)).filter(Boolean).map(t => `<span class="sc-team ${c.out.includes(t.id) ? 'is-out' : ''} ${t.id === c.turn ? 'is-turn' : ''} ${t.id === c.winner ? 'is-win' : ''}">${teamBadge(t)}</span>`).join('');
  const tries = !c.over ? c.tries.filter(t => t.t === c.turn).slice(-3).map(t => `<s>${safe(t.text)}</s>`).join('') : '';
  return `<div class="scr-q scr-chain">
    <div class="sc-top"><div class="sc-prompt">${safe(promptText(q))}</div>${c.over ? '' : `<div class="sc-now">${turn ? `<div class="sc-who">${teamBadge(turn)}</div>` : ''}${chainClock(true)}</div>`}</div>
    <div class="sc-order">${order}</div>
    ${c.over ? `<div class="sc-win">🏆 ${w ? `${teamBadge(w)} gewinnt` : 'Kein Team ist übrig'}</div>` : tries ? `<div class="sc-tries">${tries}</div>` : ''}
    <div class="sc-terms">${chainTerms({ used: c.used.slice(-max) }, { cls: 'sc-term', newest: true })}${more ? `<span class="sc-more">+${more}</span>` : ''}</div>
  </div>`;
}
function playerChain(q) {
  const c = ui.chain?.qid === q.id ? ui.chain : null, me = current.teamId;
  const head = `<div class="player-prompt chain-prompt">${safe(promptText(q))}</div>`;
  if (!c) return head + `<div class="status-big muted">Gleich geht es los</div>`;
  const recent = c.used.length ? `<div class="lchips chain-recent">${chainTerms(c, { last: 12, newest: true })}</div>` : '';
  const turn = getTeam(c.turn), w = getTeam(c.winner);
  if (c.over) return head + (w ? (w.id === me ? `<div class="chain-end"><div class="big-emoji">🏆</div><div class="status-big ok">Ihr seid das letzte Team.</div></div>` : `<div class="chain-end"><div class="status-big">${safe(teamLabel(w))} gewinnt</div></div>`) : `<div class="status-big">Kein Team ist übrig</div>`) + recent;
  if (!c.order.includes(me)) return head + `<div class="status-big muted">Diese Runde spielt ihr nicht mit</div>` + recent;
  if (c.out.includes(me)) return head + `<div class="status-big muted">Ihr seid ausgeschieden</div>${turn ? `<div class="waiting">${safe(teamLabel(turn))} ist dran</div>` : ''}` + recent;
  if (c.turn !== me) return head + `<div class="chain-turn"><div class="status-big">${safe(teamLabel(turn))} ist dran</div>${chainClock()}</div>` + recent;
  const no = c.tries.filter(t => t.t === me).slice(-1)[0];
  const pending = chainPending && chainPending.seq === c.seq;
  return head + `<div class="chain-turn is-me"><div class="status-big ok">Ihr seid dran.</div>${chainClock()}</div>
    <form id="chainForm" class="chain-form" autocomplete="off"><input id="chainInput" placeholder="Begriff eintippen" autocapitalize="sentences" autocorrect="off" spellcheck="false" enterkeyhint="send" maxlength="60" aria-label="Begriff"><button class="btn primary" type="submit" ${c.paused ? 'disabled' : ''}>Abgeben</button></form>
    <div class="chain-msg ${pending ? '' : no ? 'is-no' : ''}">${pending ? `«${safe(chainPending.text)}» wird geprüft …` : no ? `«${safe(no.text)}» ${no.why === 'doppelt' ? 'wurde schon genannt' : 'zählt nicht'}` : ''}</div>` + recent;
}
/* Schätzfrage: Die letzte Zeile der Frage nennt das Format der Angabe, z.B. "Angabe in kg"
   oder "Angabe als Zahl". Die Lösung ist eine Zahl; gewertet wird, wer am nächsten liegt. */
function parseEstimate(prompt) {
  const lines = String(prompt ?? '').replace(/\r/g, '').trimEnd().split('\n');
  const m = lines.length > 1 && lines.at(-1).match(/^\s*Angabe (?:in (.+?)|als Zahl)\s*$/);
  return m ? { text: lines.slice(0, -1).join('\n').trim(), unit: (m[1] || '').trim() } : null;
}
const composeEstimate = (text, unit) => String(text || '').trim() + '\n\n' + (String(unit || '').trim() ? 'Angabe in ' + String(unit).trim() : 'Angabe als Zahl');
const estimateHint = est => est.unit ? 'Angabe in ' + est.unit : 'Angabe als Zahl';
/* Antwort mit Einheit anzeigen, z.B. "5500 kg" */
function answerWithUnit(q, raw) {
  if (isCompass(q)) { const t = compassTarget(raw); const g = parseGeo(raw); return t ? compassLabel(t) : g ? `${g.label || 'Ort'} (Spielort fehlt)` : String(raw ?? ''); }
  if (isAngle(q)) return angleSolutionLabel(raw);
  if (isPin(q)) return pinSolutionLabel(raw); const est = parseEstimate(q?.prompt), t = String(raw ?? '').trim(); return est && est.unit && t && parseNumber(t) != null && !t.toLowerCase().endsWith(est.unit.toLowerCase()) ? t + ' ' + est.unit : t; }

/* Tempofrage: wird wie Multiple Choice ohne eigene Datenbankspalte gespeichert.
   Die letzte Zeile der Frage ist «[Tempo]», die Lösung das Tempo, z.B. «128 BPM».
   Die Teams tippen den Takt auf dem Handy, erst wenn der Song fertig ist. */
const TEMPO_MARK = '[Tempo]';
const TEMPO_PASS = 5;          // Ein-Team- und Buzzer-Fragen: bis ±5 % gilt das Tempo als richtig
const TEMPO_WINDOW = 8000;     // So lange wird nach dem ersten Tipp gemessen (Millisekunden)
function parseTempo(prompt) {
  const lines = String(prompt ?? '').replace(/\r/g, '').split('\n');
  let i = lines.length - 1; while (i >= 0 && !lines[i].trim()) i--;
  if (i < 0 || lines[i].trim().toLowerCase() !== TEMPO_MARK.toLowerCase()) return null;
  return { text: lines.slice(0, i).join('\n').trim() };
}
const composeTempo = text => (String(text || '').trim() + '\n\n' + TEMPO_MARK).trim();
const isTempo = q => !!parseTempo(q?.prompt);

/* Winkelfrage: Die Teams legen das Handy flach hin und heben es an einer Kante an. Gemessen wird gegen die
   Schwerkraft: 0° = flach, 90° = senkrecht, egal welche Kante und ob der Tisch schief ist.
   Letzte Zeile «[Winkel]», Lösung in Grad («37») oder als Steigung («12 %»). */
const ANGLE_MARK = '[Winkel]';
const ANGLE_PASS = 3;            // Ein-Team- und Buzzer-Fragen: bis ±3° gilt als richtig
/* Kartenfrage: Pin auf einer Karte. Letzte Zeile «[Karte]» (Schweiz), «[Karte: Europa]» oder «[Karte: Welt]»,
   Lösung «46.6242, 8.0414 | Grindelwald». */
const PIN_MARK = '[Karte]';
const pinMark = key => key && key !== 'schweiz' ? `[Karte: ${MAPS[key].name}]` : PIN_MARK;
function parseMarked(prompt, mark) {
  const lines = String(prompt ?? '').replace(/\r/g, '').split('\n');
  let i = lines.length - 1; while (i >= 0 && !lines[i].trim()) i--;
  if (i < 0 || lines[i].trim().toLowerCase() !== mark.toLowerCase()) return null;
  return { text: lines.slice(0, i).join('\n').trim() };
}
const composeMarked = (text, mark) => (String(text || '').trim() + '\n\n' + mark).trim();
const parseAngle = p => parseMarked(p, ANGLE_MARK);
function parsePin(p) {
  const lines = String(p ?? '').replace(/\r/g, '').split('\n');
  let i = lines.length - 1; while (i >= 0 && !lines[i].trim()) i--;
  const m = i >= 0 && lines[i].trim().match(/^\[karte(?:\s*:\s*(schweiz|europa|welt))?\]$/i);
  return m ? { text: lines.slice(0, i).join('\n').trim(), map: (m[1] || 'schweiz').toLowerCase() } : null;
}
const isAngle = q => !!parseAngle(q?.prompt), isPin = q => !!parsePin(q?.prompt);
function angleTarget(correct) {
  const t = String(correct ?? '').trim(), n = parseNumber(t); if (n == null) return null;
  const deg = /%/.test(t) && !/°/.test(t) ? Math.atan(n / 100) * 180 / Math.PI : n;
  return deg >= 0 && deg <= 180 ? deg : null;
}
const fmtDeg = d => (Math.round(d * 10) / 10).toLocaleString('de-CH', { maximumFractionDigits: 1 }) + '°';
const fmtDegDiff = d => (Math.abs(d) < 0.05 ? '±0' : (d > 0 ? '+' : '−') + (Math.round(Math.abs(d) * 10) / 10).toLocaleString('de-CH', { maximumFractionDigits: 1 })) + '°';
function angleSolutionLabel(correct) {
  const t = String(correct ?? '').trim(), d = angleTarget(t); if (d == null) return t;
  return /%/.test(t) && !/°/.test(t) ? `${(parseNumber(t)).toLocaleString('de-CH')} % Steigung (${fmtDeg(d)})` : fmtDeg(d);
}
/* Kompassfrage: Die Teams richten das Handy in eine Himmelsrichtung oder zu einem Ort aus.
   Letzte Zeile «[Kompass]» oder «[Kompass: Europa]» / «[Kompass: Welt]» (Karte zum Bearbeiten des Orts).
   Lösung: eine Himmelsrichtung («N», «SO», «Westen», «270») oder ein Ort («41.9028, 12.4964 | Rom»).
   Zu einem Ort rechnet MOQUIZ die Richtung vom Spielort aus (Standort des Host-Geräts oder auf der Karte gewählt, ui.venue). */
const COMPASS_PASS = 15;   // Ein-Team- und Buzzer-Fragen: bis ±15° gilt als richtig
function parseCompass(p) {
  const lines = String(p ?? '').replace(/\r/g, '').split('\n');
  let i = lines.length - 1; while (i >= 0 && !lines[i].trim()) i--;
  const m = i >= 0 && lines[i].trim().match(/^\[kompass(?:\s*:\s*(schweiz|europa|welt))?\]$/i);
  return m ? { text: lines.slice(0, i).join('\n').trim(), map: (m[1] || 'schweiz').toLowerCase() } : null;
}
const isCompass = q => !!parseCompass(q?.prompt);
const compassMark = key => key && key !== 'schweiz' ? `[Kompass: ${MAPS[key].name}]` : '[Kompass]';
const CARDINALS = [['N', 'Norden'], ['NO', 'Nordosten'], ['O', 'Osten'], ['SO', 'Südosten'], ['S', 'Süden'], ['SW', 'Südwesten'], ['W', 'Westen'], ['NW', 'Nordwesten']];
const normDeg = d => ((d % 360) + 360) % 360;
function cardinalDeg(t) {
  const s = String(t ?? '').trim().toLowerCase(); if (!s) return null;
  const i = CARDINALS.findIndex(([k, n]) => k.toLowerCase() === s || n.toLowerCase() === s); if (i >= 0) return i * 45;
  const n = parseNumber(s); return n != null && n >= 0 && n <= 360 ? normDeg(n) : null;
}
const cardinalName = d => CARDINALS[Math.round(normDeg(d) / 45) % 8][1];
const cardinalShort = d => CARDINALS[Math.round(normDeg(d) / 45) % 8][0];
const fmtHeading = d => `${fmtDeg(normDeg(d))} ${cardinalShort(d)}`;
/* Richtung von a nach b auf der Kugel, in Grad ab Norden im Uhrzeigersinn */
function geoBearing(a, b) {
  const r = x => x * Math.PI / 180, dl = r(b.lon - a.lon);
  const y = Math.sin(dl) * Math.cos(r(b.lat)), x = Math.cos(r(a.lat)) * Math.sin(r(b.lat)) - Math.sin(r(a.lat)) * Math.cos(r(b.lat)) * Math.cos(dl);
  return normDeg(Math.atan2(y, x) * 180 / Math.PI);
}
const angDiff = (a, b) => ((a - b) % 360 + 540) % 360 - 180;   // −180 … +180
const compassNeedsVenue = correct => !!parseGeo(correct);
function compassTarget(correct, venue = ui.venue) {
  const g = parseGeo(correct);
  if (g) return venue ? { deg: geoBearing(venue, g), label: g.label || 'Ziel', place: true } : null;
  const d = cardinalDeg(correct); if (d == null) return null;
  return { deg: d, label: /^\s*[\d.,]+\s*°?\s*$/.test(String(correct)) ? '' : cardinalName(d), place: false };
}
const compassLabel = t => t.label ? `${t.label} (${fmtDeg(t.deg)}${t.place ? ', ' + cardinalName(t.deg) : ''})` : `${fmtDeg(t.deg)} (${cardinalName(t.deg)})`;
/* Lösung für alle: «Grad|Beschriftung» */
const compassSolText = t => `${t.deg.toFixed(1)}|${compassLabel(t)}`;
function parseCompassSol(s) { const [d, ...r] = String(s ?? '').split('|'); const n = parseFloat(d); return Number.isFinite(n) ? { deg: n, label: r.join('|') } : null; }
function parseGeo(s) {
  const [pos, ...rest] = String(s ?? '').split('|'); const m = pos.match(/(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return null; const lat = +m[1], lon = +m[2];
  return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 ? { lat, lon, label: rest.join('|').trim() } : null;
}
const geoText = (lat, lon, label = '') => `${lat.toFixed(4)}, ${lon.toFixed(4)}${label ? ' | ' + label : ''}`;
function geoKm(a, b) {
  const r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const fmtKm = km => km < 1 ? Math.round(km * 1000) + ' m' : (km < 10 ? (Math.round(km * 10) / 10).toLocaleString('de-CH') : Math.round(km).toLocaleString('de-CH')) + ' km';
const pinSolutionLabel = correct => { const g = parseGeo(correct); return g ? (g.label || 'Punkt auf der Karte') : String(correct ?? ''); };
/* Lösung so, wie sie Teams und Host lesen (die Kartenlösung trägt intern die Koordinaten) */
const solutionDisplay = (q, text) => isPin(q) ? pinSolutionLabel(text) : text;
/* Karten (Ordner karten/): dieselbe einfache Zylinderprojektion wie in brand/quelle/build_map.py und build_world_maps.py.
   zoom: wie weit man hineinzoomen kann; passKm: Ein-Team- und Buzzer-Fragen gelten bis hierhin als richtig */
const MAPS = Object.fromEntries(Object.entries({
  schweiz: { name: 'Schweiz', lon0: 5.9559, lon1: 10.4921, latMax: 47.8084, latRef: 46.8, h: 665, zoom: 400, passKm: 10, credit: 'Karte: BFS GEOSTAT', label: 'Karte der Schweiz' },
  europa: { name: 'Europa', lon0: -25, lon1: 45, latMax: 72, latRef: 53, h: 926, zoom: 6000, passKm: 50, credit: 'Karte: Natural Earth', label: 'Karte von Europa' },
  welt: { name: 'Welt', lon0: -180, lon1: 180, latMax: 84, latRef: 0, h: 424, zoom: 30000, passKm: 250, credit: 'Karte: Natural Earth', label: 'Weltkarte' },
}).map(([key, m]) => { const k = Math.cos(m.latRef * Math.PI / 180); return [key, { ...m, key, k, s: 1000 / ((m.lon1 - m.lon0) * k), pad: 12, w: 1024 }]; }));
const pinMapKey = q => parsePin(q?.prompt)?.map || 'schweiz';
/* Ohne Angabe gilt die Karte der laufenden Frage (Host, Beamer, Handy zeigen immer nur eine Frage) */
const curMap = () => MAPS[pinMapKey(activeQuestion)] || MAPS.schweiz;
const mapOf = M => typeof M === 'string' ? MAPS[M] || MAPS.schweiz : M || curMap();
const geoToMap = (lat, lon, M) => { M = mapOf(M); return { x: (lon - M.lon0) * M.k * M.s + M.pad, y: (M.latMax - lat) * M.s + M.pad }; };
const mapToGeo = (x, y, M) => { M = mapOf(M); return { lat: M.latMax - (y - M.pad) / M.s, lon: (x - M.pad) / (M.s * M.k) + M.lon0 }; };
const mapInner = {}, mapLoading = {};
function loadMap(M) {
  M = mapOf(M); const key = M.key;
  if (mapInner[key] != null || mapLoading[key]) return mapLoading[key];
  mapLoading[key] = fetch(`/karten/${key}.svg`).then(r => { if (!r.ok) throw new Error('Karte'); return r.text(); }).then(t => {
    mapInner[key] = t.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    document.querySelectorAll(`svg.ch-map[data-empty][data-map="${key}"]`).forEach(el => {
      el.insertAdjacentHTML('afterbegin', mapInner[key]); el.removeAttribute('data-empty');
      const land = mapInner[key].match(/<path class="ch-land" d="([^"]+)"/)?.[1];
      el.parentElement?.querySelector('.map-inset .mi-land')?.setAttribute('d', land || '');
    });
  }).catch(() => { mapLoading[key] = null; });
  return mapLoading[key];
}
function mapSvg(overlay = '', { cls = '', attrs = '', view = null, map = null } = {}) {
  const M = mapOf(map), inner = mapInner[M.key];
  if (inner == null) loadMap(M);
  const vb = view ? `${view.x.toFixed(4)} ${view.y.toFixed(4)} ${view.w.toFixed(4)} ${view.h.toFixed(4)}` : `0 0 ${M.w} ${M.h}`;
  return `<svg class="ch-map map-${M.key} ${cls}" viewBox="${vb}" data-map="${M.key}" ${inner == null ? 'data-empty' : ''} ${attrs} role="img" aria-label="${M.label}">${inner || ''}${overlay}</svg>`;
}
const mapCredit = M => `<span class="map-credit" data-credit="${mapOf(M).credit}">${mapOf(M).credit}</span>`;
/* Kartenausschnitt: Zoom je nach Karte; die Seitenverhältnisse bleiben immer gleich */
const mapMinW = M => { M = mapOf(M); return M.w / M.zoom; };
const fullView = M => { M = mapOf(M); return { x: 0, y: 0, w: M.w, h: M.h }; };
function clampView(v, M) {
  M = mapOf(M);
  const w = Math.max(mapMinW(M), Math.min(M.w, v.w)), h = w * M.h / M.w;
  return { w, h, x: Math.max(0, Math.min(M.w - w, v.x)), y: Math.max(0, Math.min(M.h - h, v.y)) };
}
/* Ausschnitt, der alle Punkte mit etwas Rand zeigt (mindestens minW breit) */
function fitView(points, minW, M) {
  M = mapOf(M); if (minW == null) minW = M.w / 3;
  if (!points.length) return fullView(M);
  const xs = points.map(p => p.x), ys = points.map(p => p.y), pad = 70 * Math.max(minW / M.w * 3, .25);
  const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad * 1.4, y1 = Math.max(...ys) + pad * .6;
  const w = Math.max(minW, x1 - x0, (y1 - y0) * M.w / M.h), h = w * M.h / M.w;
  return clampView({ w, x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2 }, M);
}
/* Karten mit data-fit gleiten vom aktuellen Ausschnitt sanft zum Zielausschnitt */
let lastMapFit = null;
function zoomMapsToFit(root) {
  const maps = root ? [...root.querySelectorAll('svg.ch-map[data-fit]')] : [];
  if (!maps.length) { lastMapFit = null; return; }
  maps.forEach(svg => {
    if (svg.dataset.at === svg.dataset.fit) return;
    const to = svg.dataset.fit.split(' ').map(Number), from = (svg.dataset.at || lastMapFit || svg.getAttribute('viewBox')).split(' ').map(Number);
    svg.dataset.at = lastMapFit = svg.dataset.fit;
    const set = a => svg.setAttribute('viewBox', a.map(n => n.toFixed(4)).join(' '));
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { set(to); return; }
    const t0 = performance.now(), dur = 1400;
    const step = now => {
      if (!svg.isConnected) return;
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      set(from.map((f, i) => f + (to[i] - f) * e));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
const viewScale = (v, M) => { M = mapOf(M); return (v?.w || M.w) / M.w; };
/* Zoomen und Verschieben: zwei Finger oder Mausrad zoomen, ein Finger verschiebt den Ausschnitt,
   ein kurzer Tipp setzt den Punkt, Ziehen an der eigenen Nadel verschiebt sie */
function attachMapZoom(svg, { view = null, onView = null, onTap = null, pinSel = null, getPin = null, onPinDrag = null } = {}) {
  const M = mapOf(svg.dataset.map), MIN = mapMinW(M);
  let v = clampView(view || fullView(M), M), mode = null, start = null, offset = { x: 0, y: 0 };
  const pts = new Map();
  const apply = () => {
    svg.setAttribute('viewBox', `${v.x.toFixed(4)} ${v.y.toFixed(4)} ${v.w.toFixed(4)} ${v.h.toFixed(4)}`); onView?.(v);
  };
  const toSvg = (cx, cy) => { const r = svg.getBoundingClientRect(); return { x: v.x + (cx - r.left) / r.width * v.w, y: v.y + (cy - r.top) / r.height * v.h }; };
  const zoomAt = (factor, cx, cy) => {
    const p = toSvg(cx, cy), w = Math.max(MIN, Math.min(M.w, v.w / factor)), f = v.w / w;
    v = clampView({ w, x: p.x - (p.x - v.x) / f, y: p.y - (p.y - v.y) / f }, M); apply();
  };
  svg.onpointerdown = e => {
    e.preventDefault(); try { svg.setPointerCapture(e.pointerId); } catch { /* synthetische Ereignisse */ }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) {
      const onPin = pinSel && e.target.closest?.(pinSel), p = toSvg(e.clientX, e.clientY), pin = onPin && getPin?.();
      mode = onPin ? 'pin' : 'tap'; offset = pin ? { x: pin.x - p.x, y: pin.y - p.y } : { x: 0, y: 0 };
      start = { x: e.clientX, y: e.clientY, t: Date.now(), v: { ...v } };
    } else if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      mode = 'pinch'; start = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, m: toSvg((a.x + b.x) / 2, (a.y + b.y) / 2), v: { ...v } };
    }
  };
  svg.onpointermove = e => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mode === 'pin') { const p = toSvg(e.clientX, e.clientY); onPinDrag?.({ x: p.x + offset.x, y: p.y + offset.y }); return; }
    if (mode === 'tap' && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) mode = 'pan';
    if (mode === 'pan') {
      const r = svg.getBoundingClientRect();
      v = clampView({ w: start.v.w, x: start.v.x - (e.clientX - start.x) / r.width * start.v.w, y: start.v.y - (e.clientY - start.y) / r.height * start.v.h }, M); apply();
    } else if (mode === 'pinch' && pts.size >= 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (!d) return;
      const w = Math.max(MIN, Math.min(M.w, start.v.w * start.d / d)), h = w * M.h / M.w;
      const r = svg.getBoundingClientRect(), mx = ((a.x + b.x) / 2 - r.left) / r.width, my = ((a.y + b.y) / 2 - r.top) / r.height;
      v = clampView({ w, x: start.m.x - mx * w, y: start.m.y - my * h }, M); apply();
    }
  };
  const end = e => {
    if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId);
    if (mode === 'tap' && !pts.size && Date.now() - start.t < 700) onTap?.(toSvg(e.clientX, e.clientY));
    if (!pts.size) mode = null; else if (mode === 'pinch') mode = 'done';   // nach dem Zoomen kein versehentlicher Pin
  };
  svg.onpointerup = end;
  svg.onpointercancel = e => { pts.delete(e.pointerId); if (!pts.size) mode = null; };
  svg.onwheel = e => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, e.clientX, e.clientY); };
  const center = f => { const r = svg.getBoundingClientRect(); zoomAt(f, r.left + r.width / 2, r.top + r.height / 2); };
  return { zoomIn: () => center(2), zoomOut: () => center(1 / 2), reset: () => { v = fullView(M); apply(); }, get view() { return v; }, map: M };
}
const ICON_PLUS = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
const ICON_MINUS = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
/* Kleine Übersichtskarte unten links, solange gezoomt ist: zeigt, wo der Ausschnitt liegt */
function mapInsetHtml(M) {
  M = mapOf(M);
  const land = (mapInner[M.key] || '').match(/<path class="ch-land" d="([^"]+)"/)?.[1] || '';
  return `<svg class="map-inset hidden map-${M.key}" viewBox="0 0 ${M.w} ${M.h}" aria-hidden="true"><path class="mi-land" d="${land}"/><rect class="mi-view" x="0" y="0" width="${M.w}" height="${M.h}"/></svg>`;
}
function mapZoomButtons(zoomed) {
  return `<div class="map-zoom"><button type="button" data-zoom="in" aria-label="Hineinzoomen">${ICON_PLUS}</button><button type="button" data-zoom="out" aria-label="Herauszoomen" ${zoomed ? '' : 'disabled'}>${ICON_MINUS}</button><button type="button" data-zoom="reset" class="map-zoom-all ${zoomed ? '' : 'hidden'}">Ganze Karte</button></div>`;
}
function bindZoomButtons(wrap, ctl) {
  wrap?.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => { ctl[{ in: 'zoomIn', out: 'zoomOut', reset: 'reset' }[b.dataset.zoom]](); });
}
function syncZoomButtons(wrap, v, M) {
  M = mapOf(M ?? wrap?.querySelector('svg.ch-map')?.dataset.map);
  const zoomed = v.w < M.w - 1;
  const inset = wrap?.querySelector('.map-inset'), r = inset?.querySelector('.mi-view');
  if (inset) { inset.classList.toggle('hidden', !zoomed); r.setAttribute('x', v.x.toFixed(1)); r.setAttribute('y', v.y.toFixed(1)); r.setAttribute('width', v.w.toFixed(1)); r.setAttribute('height', v.h.toFixed(1)); }
  const out = wrap?.querySelector('[data-zoom="out"]'); if (out) out.disabled = !zoomed;
  wrap?.querySelector('[data-zoom="reset"]')?.classList.toggle('hidden', !zoomed);
  const inn = wrap?.querySelector('[data-zoom="in"]'); if (inn) inn.disabled = v.w <= mapMinW(M) + 1;
}
/* Kartennadel: Spitze genau auf dem Punkt, oben ein Kreis mit Emoji oder Punkt */
function pinMarker(lat, lon, { label = '', cls = '', size = 1, color = '', map = null } = {}) {
  const p = geoToMap(lat, lon, map);
  return `<g class="map-pin ${cls}" transform="translate(${p.x.toFixed(4)} ${p.y.toFixed(4)}) scale(${size})"${color ? ` style="--pin:${color}"` : ''}><path d="M0 0C-3-12-16-20-16-33a16 16 0 1 1 32 0C16-20 3-12 0 0Z"/>${label ? `<text x="0" y="-32" text-anchor="middle" dominant-baseline="central">${safe(label)}</text>` : '<circle cx="0" cy="-33" r="6"/>'}</g>`;
}

function normAnswer(s) {
  return String(s ?? '').toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/^(der|die|das|den|dem|des|ein|eine|einen|the|a|an|le|la|les|l|il|lo|gli|el|los|las)\s+/, '');
}
function acceptedAnswers(correct) { return String(correct ?? '').split(/\s*(?:\/|;|\||\boder\b)\s*/i).map(normAnswer).filter(Boolean); }
function levenshtein(a, b) {
  if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function textMatch(answer, correct) {
  const a = normAnswer(answer); if (!a) return null;
  const acc = acceptedAnswers(correct);
  if (acc.includes(a)) return 'match';
  for (const c of acc) {
    const tol = c.length <= 4 ? 0 : c.length <= 8 ? 1 : 2;
    if (tol && levenshtein(a, c) <= tol) return 'close';
    if (c.length >= 3 && (' ' + a + ' ').includes(' ' + c + ' ')) return 'close';
  }
  return null;
}
function parseNumber(s) {
  let t = String(s ?? '').replace(/(\d)['’’   _](?=\d{3}\b)/g, '$1');
  const m = t.match(/-?\d+(?:[.,]\d+)*/); if (!m) return null;
  let v = m[0];
  if (/^-?\d{1,3}(?:\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
  else if (/^-?\d{1,3}(?:,\d{3})+$/.test(v)) v = v.replace(/,/g, '');
  else v = v.replace(',', '.');
  const n = parseFloat(v); return Number.isFinite(n) ? n : null;
}
function isNumericSolution(correct) {
  const c = String(correct ?? '').trim(); if (!c || parseNumber(c) == null) return false;
  return c.replace(/[\d'’.,\s-]/g, '').length <= 6;
}
const tempoTarget = correct => { const n = parseNumber(correct); return n > 0 ? n : null; };
/* Halbes oder doppeltes Tempo zählt: gewertet wird die Variante, die am nächsten liegt */
function tempoFold(bpm, target) {
  if (!(bpm > 0) || !(target > 0)) return null;
  let best = null;
  for (const f of [0.5, 1, 2]) { const d = (bpm * f - target) / target * 100; if (!best || Math.abs(d) < Math.abs(best.d)) best = { f, d }; }
  return best;
}
/* Tempo aus den Tipps: Median der Abstände, Ausreisser (Doppeltipps, verpasste Schläge) weglassen, Mittelwert */
function tapsToBpm(t) {
  if (!t || t.length < 4) return null;
  const iv = []; for (let i = 1; i < t.length; i++) iv.push(t[i] - t[i - 1]);
  const med = [...iv].sort((a, b) => a - b)[iv.length >> 1];
  const k = iv.filter(x => x > med * 0.7 && x < med * 1.3);
  if (k.length < 3) return null;
  return 60000 / (k.reduce((a, b) => a + b, 0) / k.length);
}
const tempoAnswer = bpm => (Math.round(bpm * 10) / 10).toFixed(1) + ' BPM';
const fmtBpm = n => (Math.round(n * 10) / 10).toLocaleString('de-CH', { maximumFractionDigits: 1 }) + ' BPM';
const fmtDev = d => (Math.abs(d) < 0.05 ? '±' : d > 0 ? '+' : '−') + Math.abs(d).toLocaleString('de-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %';
const foldNote = f => f === 2 ? ' (×2)' : f === 0.5 ? ' (×½)' : '';
function fmtNum(n) { return Number.isInteger(n) ? n.toLocaleString('de-CH') : n.toLocaleString('de-CH', { maximumFractionDigits: 2 }); }
/* Vorschläge für die Bewertung. rows: [{team, sub}] */
function suggestionsFor(q, correct, rows) {
  const out = {}; if (!q || !correct) return out;
  const answered = rows.filter(r => r.sub?.submitted_at && String(answerOnly(r.sub.answer_text)).trim());
  if (colorTaskOf(q) && isHexColor(correct)) {
    const scored = answered.map(r => ({ r, p: colorScore(answerOnly(r.sub.answer_text), correct) })).filter(x => x.p != null);
    const single = q.question_type !== 'all', best = Math.max(0, ...scored.map(x => x.p));
    for (const x of scored) {
      const win = single ? x.p >= COLOR_PASS : x.p === best && x.p > 0;
      out[x.r.team.id] = win ? { kind: single ? 'match' : 'nearest', label: (single ? 'Nahe genug' : 'Am nächsten') + ' (' + fmtPct(x.p) + ')' } : { kind: 'wrong', label: fmtPct(x.p) };
    }
    return out;
  }
  if (parseList(q.prompt)) {
    const L = ui.list?.qid === q.id ? ui.list.res : null; if (!L) return out;
    const ns = answered.map(r => [r, L[r.team.id]?.n ?? 0]), max = Math.max(0, ...ns.map(x => x[1]));
    for (const [r, n] of ns) {
      const lbl = `${n} erkannt`;
      out[r.team.id] = qType(q) !== 'all' ? { kind: 'info', label: lbl } : n === max && n > 0 ? { kind: 'nearest', label: 'Am meisten, ' + lbl } : { kind: 'wrong', label: lbl };
    }
    return out;
  }
  const est = parseEstimate(q.prompt);
  if (est && isNumericSolution(correct)) {
    const target = parseNumber(correct), unit = est.unit ? ' ' + est.unit : '';
    const nums = answered.map(r => ({ r, n: parseNumber(answerOnly(r.sub.answer_text)) })).filter(x => x.n != null);
    const best = Math.min(...nums.map(x => Math.abs(x.n - target)));
    for (const x of nums) {
      const d = Math.abs(x.n - target), lbl = d === 0 ? 'Exakt richtig' : fmtNum(d) + unit + ' daneben';
      if (qType(q) === 'all') out[x.r.team.id] = d === best ? { kind: 'nearest', label: (d === 0 ? lbl : 'Am nächsten, ' + lbl) } : { kind: 'wrong', label: lbl };
      else out[x.r.team.id] = d === 0 ? { kind: 'match', label: lbl } : { kind: 'info', label: lbl };
    }
    return out;
  }
  if (isCompass(q)) {
    const t = compassTarget(correct); if (!t) return out;
    const scored = answered.map(r => ({ r, n: parseNumber(answerOnly(r.sub.answer_text)) })).filter(x => x.n != null).map(x => ({ ...x, e: Math.abs(angDiff(x.n, t.deg)) }));
    const single = q.question_type !== 'all', best = Math.min(...scored.map(x => x.e));
    for (const x of scored) {
      const lbl = fmtDeg(x.e) + ' daneben', win = single ? x.e <= COMPASS_PASS : x.e === best;
      out[x.r.team.id] = win ? { kind: single ? 'match' : 'nearest', label: (single ? 'Nahe genug, ' : 'Am nächsten, ') + lbl } : { kind: 'wrong', label: lbl };
    }
    return out;
  }
  if (isAngle(q) || isPin(q)) {
    const ang = isAngle(q), target = ang ? angleTarget(correct) : parseGeo(correct); if (target == null) return out;
    const err = a => { if (ang) { const n = parseNumber(a); return n == null ? null : Math.abs(n - target); } const g = parseGeo(a); return g ? geoKm(g, target) : null; };
    const scored = answered.map(r => ({ r, e: err(answerOnly(r.sub.answer_text)) })).filter(x => x.e != null);
    const single = q.question_type !== 'all', best = Math.min(...scored.map(x => x.e)), pass = ang ? ANGLE_PASS : MAPS[pinMapKey(q)].passKm;
    for (const x of scored) {
      const lbl = (ang ? fmtDeg(x.e) : fmtKm(x.e)) + ' daneben', win = single ? x.e <= pass : x.e === best;
      out[x.r.team.id] = win ? { kind: single ? 'match' : 'nearest', label: (single ? 'Nahe genug, ' : 'Am nächsten, ') + lbl } : { kind: 'wrong', label: lbl };
    }
    return out;
  }
  if (isTempo(q)) {
    const target = tempoTarget(correct); if (!target) return out;
    const scored = answered.map(r => ({ r, fo: tempoFold(parseNumber(answerOnly(r.sub.answer_text)), target) })).filter(x => x.fo);
    const single = q.question_type !== 'all', best = Math.min(...scored.map(x => Math.abs(x.fo.d)));
    for (const x of scored) {
      const a = Math.abs(x.fo.d), win = single ? a <= TEMPO_PASS : a === best;
      out[x.r.team.id] = win ? { kind: single ? 'match' : 'nearest', label: (single ? 'Nahe genug' : 'Am nächsten') + ' (' + fmtDev(x.fo.d) + foldNote(x.fo.f) + ')' } : { kind: 'wrong', label: fmtDev(x.fo.d) + foldNote(x.fo.f) };
    }
    return out;
  }
  const mc = parseMC(q.prompt);
  if (mc) {
    let cl = mcLetter(correct);
    if (!cl) { const hit = mc.options.find(o => normAnswer(o.text) === normAnswer(correct)); cl = hit?.letter || null; }
    if (!cl) return out;
    for (const r of answered) out[r.team.id] = mcLetter(answerOnly(r.sub.answer_text)) === cl ? { kind: 'match', label: 'Richtige Option' } : { kind: 'wrong', label: 'Falsche Option' };
    return out;
  }
  if (isNumericSolution(correct)) {
    const target = parseNumber(correct);
    const nums = answered.map(r => ({ r, n: parseNumber(answerOnly(r.sub.answer_text)) })).filter(x => x.n != null);
    if (nums.length > 1) {
      const best = Math.min(...nums.map(x => Math.abs(x.n - target)));
      for (const x of nums) {
        const d = Math.abs(x.n - target);
        if (d === best) out[x.r.team.id] = { kind: 'nearest', label: d === 0 ? 'Exakt richtig' : 'Am nächsten (' + fmtNum(d) + ' daneben)' };
      }
      return out;
    }
    for (const x of nums) if (x.n === target) out[x.r.team.id] = { kind: 'match', label: 'Exakt richtig' };
    return out;
  }
  for (const r of answered) {
    const m = textMatch(answerOnly(r.sub.answer_text), correct);
    if (m === 'match') out[r.team.id] = { kind: 'match', label: 'Passt zur Lösung' };
    else if (m === 'close') out[r.team.id] = { kind: 'close', label: 'Ähnlich wie Lösung' };
  }
  return out;
}
/* Finalrunde: Einsatz wird vor die Antwort geschrieben, z.B. "Einsatz 300 | Biel" */
function parseWager(text) { const m = String(text ?? '').match(/^Einsatz\s+(\d+)\s*\|\s?([\s\S]*)$/); return m ? { wager: +m[1], answer: m[2] } : { wager: null, answer: String(text ?? '') }; }
const answerOnly = t => parseWager(t).answer;

/* Farben: HSV, Hex, CIELAB und Farbabstand CIEDE2000 (Sharma, Wu und Dalal 2005) */
const clamp01 = x => Math.max(0, Math.min(1, x));
function hsvToRgb(h, s, v) {
  const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)].map(x => Math.round(clamp01(x) * 255));
}
function rgbToHsv([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
}
const rgbToHex = rgb => '#' + rgb.map(x => Math.round(x).toString(16).padStart(2, '0')).join('').toUpperCase();
function hexToRgb(hex) { const m = String(hex ?? '').trim().match(/^#?([0-9a-f]{6})$/i); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
const isHexColor = s => /^#[0-9a-f]{6}$/i.test(String(s ?? '').trim());
function rgbToLab([r, g, b]) {
  const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047;
  const Y = 0.2126729 * R + 0.7151522 * G + 0.0721750 * B;
  const Z = (0.0193339 * R + 0.1191920 * G + 0.9503041 * B) / 1.08883;
  const f = t => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116;
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function deltaE00([L1, a1, b1], [L2, a2, b2]) {
  const rad = Math.PI / 180, C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2, C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const hp = (a, b) => (a === 0 && b === 0) ? 0 : (Math.atan2(b, a) / rad + 360) % 360;
  const h1p = hp(a1p, b1), h2p = hp(a2p, b2);
  const dLp = L2 - L1, dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p) { dhp = h2p - h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp / 2 * rad);
  const Lmp = (L1 + L2) / 2, Cmp = (C1p + C2p) / 2;
  let hmp = h1p + h2p;
  if (C1p * C2p) { if (Math.abs(h1p - h2p) <= 180) hmp /= 2; else hmp = h1p + h2p < 360 ? (hmp + 360) / 2 : (hmp - 360) / 2; }
  const T = 1 - 0.17 * Math.cos((hmp - 30) * rad) + 0.24 * Math.cos(2 * hmp * rad) + 0.32 * Math.cos((3 * hmp + 6) * rad) - 0.20 * Math.cos((4 * hmp - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hmp - 275) / 25) ** 2));
  const RC = 2 * Math.sqrt(Cmp ** 7 / (Cmp ** 7 + 25 ** 7));
  const SL = 1 + 0.015 * (Lmp - 50) ** 2 / Math.sqrt(20 + (Lmp - 50) ** 2), SC = 1 + 0.045 * Cmp, SH = 1 + 0.015 * Cmp * T;
  const RT = -Math.sin(2 * dTheta * rad) * RC;
  return Math.sqrt((dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH));
}
/* Prozent = 100 minus Farbabstand (0 bis 100) */
function colorScore(guess, target) {
  const a = hexToRgb(guess), b = hexToRgb(target); if (!a || !b) return null;
  return Math.max(0, 100 - deltaE00(rgbToLab(a), rgbToLab(b)));
}
const COLOR_PASS = 90;                       // Ein-Team- und Buzzer-Fragen: ab 90 % gilt die Farbe als richtig
const fmtPct = p => p == null ? '' : p.toLocaleString('de-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %';
const colorTaskOf = q => (q?.color_task && typeof q.color_task === 'object' && q.color_task.grey_url && q.color_task.mask_url) ? q.color_task : null;
const cssUrl = u => 'url("' + String(u).replace(/["\\\n\r]/g, c => encodeURIComponent(c)) + '")';
/* Logo mit eingefärbtem Bereich: graues Bild plus Farbschicht, die durch die Maske ausgeschnitten wird */
function tintHtml(ct, hex, cls = '') {
  const m = cssUrl(ct.mask_url);
  return `<span class="tint ${cls}"><img src="${safe(ct.grey_url)}" alt="" draggable="false"><span class="tint-layer" style="${safe(`background:${isHexColor(hex) ? hex : 'transparent'};-webkit-mask-image:${m};mask-image:${m}`)}"></span></span>`;
}
const hexChip = hex => isHexColor(hex) ? `<span class="hexchip"><span class="swatch" style="background:${hex}"></span>${safe(hex.toUpperCase())}</span>` : '<span class="muted">(keine Farbe)</span>';

/* =========================================================
   Teams und Emojis
   ========================================================= */
/* Emoji am Namensanfang: Flaggen, Hautfarben, Tastenkappen und zusammengesetzte Emojis */
const EMOJI_PREFIX = /^(\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|(?:\p{Extended_Pictographic}|\p{Emoji_Presentation})(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D(?:\p{Extended_Pictographic}|\p{Emoji_Presentation})(?:\uFE0F|\p{Emoji_Modifier})?)*)\s+(.+)$/u;
function splitTeam(name) {
  const s = String(name ?? '').trim();
  const m = s.match(EMOJI_PREFIX);
  return m ? { emoji: m[1], label: m[2] } : { emoji: null, label: s };
}
/* Teambilder: werden pro Raum geladen und zwischengespeichert */
const avatarCache = new Map(), avatarVersion = new Map();
let avatarLoading = false;
async function loadAvatars() {
  const need = teamsState.some(t => (t.avatar_version || 0) !== (avatarVersion.get(t.id) || 0));
  if (!need || avatarLoading || !current.code) return;
  avatarLoading = true;
  try {
    const rows = await rpc('get_team_avatars', { p_code: current.code });
    const got = new Map((rows || []).map(r => [r.team_id, r.data]));
    teamsState.forEach(t => { avatarVersion.set(t.id, t.avatar_version || 0); if (got.has(t.id)) avatarCache.set(t.id, got.get(t.id)); else avatarCache.delete(t.id); });
    render();
  } catch { /* Teambilder sind ein Extra, das Spiel läuft auch ohne */ }
  finally { avatarLoading = false; }
}
function teamBadge(t) {
  if (!t) return '';
  const { emoji, label } = splitTeam(t.name), av = avatarCache.get(t.id);
  if (av) return `<span class="tb"><img class="tb-emoji tb-avatar" src="${safe(av)}" alt=""><span class="tb-name">${safe(label)}</span></span>`;
  return `<span class="tb">${emoji ? `<span class="tb-emoji" aria-hidden="true">${emoji}</span>` : `<span class="tb-emoji tb-initial" aria-hidden="true">${safe(label.slice(0, 1).toUpperCase())}</span>`}<span class="tb-name">${safe(label)}</span></span>`;
}
const teamLabel = t => t ? splitTeam(t.name).label : 'Ein Team';

/* =========================================================
   Zustand
   ========================================================= */
let current = emptySession();
function emptySession() { return { mode: null, roomId: null, code: null, hostSecret: null, teamId: null, teamToken: null }; }
let roomState = null, teamsState = [], quizSets = [];
let drawnState = [];   // ausgeloste Teams des Raums (besetzt oder frei); teamsState enthält nur besetzte Teams
let boardQuizId = null, boardCategories = [], boardQuestions = [], usedQuestionIds = new Set();
let activeQuestion = null, activeCategory = null, hostQuestionDetails = null, hostSubmissions = [], mySubmission = null;
let draftAnswer = '', activeRoundKey = null, autoSubmitBusy = false;
let refreshBusy = false, refreshAgain = false, refreshFailed = false, pendingTeamQuestion = null, submittedRound = null, submittedAt = 0;
let builderState = null, builderReturn = 'home', builderDirty = false, builderOpen = new Set();
let authUser = null, pendingAfterAuth = null;
let ownerSecrets = storageJson(OWNER_SECRETS_KEY, {}) || {};

/* Vom Host gesteuerter, geteilter Anzeigezustand */
const defaultUi = () => ({ rev: 0, ranking: false, podium: false, podiumStep: null, recap: null, showJoin: false, lobbyQr: false, venue: null, solution: null, final: null, quizTitle: '', tempo: null, audioGo: null });
let ui = defaultUi();
let hostWagers = {};
let localGrades = {};          // Host und Beamer: Runde -> Team -> Punkte
let myWager = null, wagerDraft = null, lastGrade = null;
let lastBuzzExpired = false, autoClosedKey = null;
let roundTotal = 0, lastRem = null, prevWinner = undefined, prevFirst = undefined, prevTeamIds = null, lastScreenAlive = 0;
let selectedEmoji = TEAM_EMOJIS[Math.random() * TEAM_EMOJIS.length | 0];
let pgChannel = null, uiChannel = null, liveGen = 0, liveOk = true, reconnectTimer = null;
let audioEl = null, audioSrc = null, audioBlocked = false, remoteAudioPlaying = false; // Audiofragen

const hostLike = () => current.mode === 'host' || current.mode === 'screen';
function sortedTeams() { return [...teamsState].sort((a, b) => b.score - a.score || new Date(a.joined_at) - new Date(b.joined_at)); }
function getTeam(id) { return teamsState.find(t => t.id === id); }
function rankOf(teamId) { const t = getTeam(teamId); if (!t) return null; return 1 + teamsState.filter(x => x.score > t.score).length; }
function currentRoundKey() { if (!roomState?.active_question_id) return null; return roomState.active_question_id + ':' + (roomState.phase === 'buzzer' ? roomState.buzzer_round : 0); }
function remainingSeconds() {
  if (!roomState?.active_question_id) return null;
  if (roomState.question_paused) return Math.max(0, roomState.paused_remaining_seconds ?? 0);
  if (!roomState.question_ends_at) return null;
  return Math.max(0, Math.ceil((new Date(roomState.question_ends_at).getTime() - Date.now()) / 1000));
}
/* Millisekunden seit Ablauf der Zeit (null, solange kein Timer läuft oder er pausiert ist) */
function msSinceEnd() {
  if (!roomState?.active_question_id || roomState.question_paused || !roomState.question_ends_at) return null;
  return Date.now() - new Date(roomState.question_ends_at).getTime();
}
/* Der Server nimmt Antworten bis 5 Sekunden nach Ablauf an; danach ist Abgeben vorbei */
const AUTO_SUBMIT_MS = 5000;
const answerClosed = () => (msSinceEnd() ?? -1) > AUTO_SUBMIT_MS + 1000;
/* Raum ohne Bewegung (Host weg): Handys sollen ihn trotzdem verlassen können */
const roomStale = () => !!roomState?.updated_at && Date.now() - new Date(roomState.updated_at).getTime() > 20 * 60000;
/* «Raum verlassen» nur ausblenden, solange eine Frage wirklich läuft (Schutz vor Fehlklicks) */
const playerFootHidden = () => !!(roomState?.active_question_id && activeQuestion) && !roomState.question_revealed && !answerClosed() && !roomStale();
const hasContent = q => !!((q?.prompt || '').trim() || q?.image_url || q?.audio_url);
const isFinalActive = () => !!roomState?.active_question_id && ui.final?.qid === roomState.active_question_id;
const tempoOpen = q => !!q && ui.tempo?.qid === q.id && ui.tempo.stage === 'open';
const tempoExplain = q => !!q && ui.tempo?.qid === q.id && ui.tempo.stage === 'explain';
const TEMPO_HOWTO = 'Tippt auf dem Handy im Takt des Songs auf die gelbe Fläche. Halbes oder doppeltes Tempo zählt auch.';
const joinHost = () => (location.host || 'moquiz').replace(/^www\./, '');
const joinUrl = (code = current.code) => location.protocol + '//' + joinHost() + '/' + code;
/* Nachbuzzern: Antwortet bei «Ein Team» das ausgewählte Team falsch, buzzern die übrigen
   Teams um die halben Punkte. Die Frage läuft dann wie eine Buzzer-Frage. */
const isRebound = () => !!roomState?.rebound && activeQuestion?.question_type === 'team';
const qType = q => (q && q.question_type === 'team' && roomState?.rebound) ? 'buzzer' : q?.question_type;
const reboundPoints = () => Math.round((Number(activeQuestion?.points) || 0) / 2);
/* Buzzer mit Zeitlimit: 10 Sekunden zum Buzzern ab dem Öffnen, danach 10 Sekunden zum Antworten
   (wie private.buzz_open_time() und private.buzz_answer_time() in der Datenbank) */
const BUZZ_OPEN_MS = 10000, BUZZ_ANSWER_MS = 10000;
/* Millisekunden, die zum Buzzern noch bleiben (null, wenn gerade kein offenes Buzzer-Fenster läuft) */
function buzzLeftMs() {
  if (!roomState?.active_question_id || qType(activeQuestion) !== 'buzzer' || roomState.buzzer_winner_team_id) return null;
  if (!roomState.buzzer_open || roomState.buzz_first_at || !roomState.buzzer_opened_at) return null;
  return Math.max(0, new Date(roomState.buzzer_opened_at).getTime() + BUZZ_OPEN_MS - Date.now());
}
/* Das Fenster ist abgelaufen, ohne dass jemand gebuzzert hat */
const buzzExpired = () => buzzLeftMs() === 0;
const buzzOpenNow = () => !!roomState?.buzzer_open && !buzzExpired();
function canAnswerNow() {
  if (!activeQuestion || !roomState || introPending(activeQuestion)) return false;
  const t = qType(activeQuestion);
  return t === 'all' || (t === 'team' && roomState.active_team_id === current.teamId) || (t === 'buzzer' && roomState.buzzer_winner_team_id === current.teamId);
}
function pointsFor(teamId, sub) {
  const q = activeQuestion; if (!q) return 0;
  if (isFinalActive()) { const w = parseWager(sub?.answer_text).wager; return w ?? hostWagers[teamId] ?? 0; }
  if (isRebound() && teamId !== roomState.active_team_id) return reboundPoints();
  return Number(q.points) || 0;
}
/* Abzug bei falscher Antwort: immer die halben Punkte der Frage (500er-Frage: −250), auch beim
   Nachbuzzern und bei Buzzer-Fragen; in der Finalrunde der Einsatz */
function penaltyFor(teamId, sub) {
  if (!activeQuestion) return 0;
  if (isFinalActive()) return pointsFor(teamId, sub);
  return Math.round((Number(activeQuestion.points) || 0) / 2);
}

/* =========================================================
   Ansichten umschalten
   ========================================================= */
const SECTIONS = ['home', 'builder', 'host', 'player', 'screen'];
function show(which) {
  SECTIONS.forEach(id => $(id).classList.toggle('hidden', id !== which));
  document.body.dataset.mode = which;
  if (which === 'home') updateResumeHost();
  setBeamerScale();
}
/* Beamer: alle vier Schriftstufen und Abstände wachsen mit einem gemeinsamen Faktor (1920 x 1080 entspricht 2.4) */
function setBeamerScale() {
  if (document.body.dataset.mode !== 'screen') { document.body.style.removeProperty('--beamer-scale'); return; }
  const s = Math.max(1.25, Math.min(4.8, Math.min(innerWidth / 1920, innerHeight / 1080) * 2.4));
  document.body.style.setProperty('--beamer-scale', s.toFixed(3));
}
addEventListener('resize', () => setBeamerScale());

/* =========================================================
   Konto
   ========================================================= */
function accountName() { return authUser?.user_metadata?.username || 'Konto'; }
/* Konten mit Benutzername: Supabase Auth braucht eine E-Mail-Adresse. Daraus wird eine
   feste, interne Adresse abgeleitet (Hash des Benutzernamens). Es werden nie E-Mails verschickt.
   Gleicher Algorithmus wie in supabase/functions/signup-username/index.ts */
function normUsername(u) { return String(u ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase(); }
async function usernameToEmail(username) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('moquiz:' + normUsername(username)));
  return 'u' + [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40) + '@users.moquiz.ch';
}
function authErrorText(e, fallback) {
  const m = String(e?.message || e || '');
  if (/invalid login credentials/i.test(m)) return 'Benutzername oder Passwort ist falsch.';
  if (/already (been )?registered|already exists|user_already_exists/i.test(m)) return 'Dieser Benutzername ist schon vergeben.';
  if (/email not confirmed/i.test(m)) return 'Das Konto ist noch nicht freigeschaltet. Bitte versuche es in einer Minute nochmals.';
  if (/rate limit|too many/i.test(m)) return 'Zu viele Versuche. Bitte kurz warten und nochmals probieren.';
  if (/password/i.test(m)) return 'Das Passwort ist zu kurz oder zu einfach.';
  if (/failed to fetch|load failed|networkerror/i.test(m)) return connectionErrorText();
  return m || fallback;
}
async function loginWithUsername(username, password) {
  try { await ensureDb(); } catch { throw new Error(connectionErrorText()); }
  const { data, error } = await db.auth.signInWithPassword({ email: await usernameToEmail(username), password });
  if (error) throw new Error(authErrorText(error, 'Anmeldung fehlgeschlagen.'));
  return data.user;
}
/* Konto erstellen: zuerst über die Edge Function (Konto sofort freigeschaltet),
   sonst direkt über Supabase Auth (funktioniert, wenn «Confirm email» ausgeschaltet ist). */
async function createAccount(username, password) {
  await ensureDb();
  let res = null;
  try {
    res = await fetch(SUPABASE_URL + '/functions/v1/signup-username', {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY }, body: JSON.stringify({ username, password }),
    });
  } catch { res = null; }
  if (res && res.status !== 404) {
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(authErrorText(result.error, 'Konto konnte nicht erstellt werden.'));
    return;
  }
  const { data, error } = await db.auth.signUp({ email: await usernameToEmail(username), password, options: { data: { username } } });
  if (error) throw new Error(authErrorText(error, 'Konto konnte nicht erstellt werden.'));
  if (!data.session) throw new Error('Konto erstellt, aber Supabase verlangt eine E-Mail-Bestätigung. Im Supabase-Projekt unter Authentication die Option «Confirm email» ausschalten.');
}
/* Kopfzeile: rundes Profilbild mit Menü. Konten haben kein Bild, darum der erste Buchstabe des Benutzernamens. */
const ICON_PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.6" r="3.9" fill="currentColor"/><path d="M4.6 20.2c.9-3.9 3.9-6 7.4-6s6.5 2.1 7.4 6" fill="currentColor"/></svg>';
function updateAuthUI() {
  if (!$('profileButton')) return;
  const name = authUser ? accountName() : '';
  const av = $('profileAvatar');
  av.classList.toggle('is-signed', !!authUser);
  av.innerHTML = authUser ? safe((name.trim()[0] || '?').toUpperCase()) : ICON_PERSON;
  $('profileButton').setAttribute('aria-label', authUser ? `Konto: ${name}` : 'Konto: nicht angemeldet');
  $('profileName').textContent = name;
  ['profileName', 'openBuilder', 'profileSep', 'openPassword', 'accountButton'].forEach(id => $(id).classList.toggle('hidden', !authUser));
  ['menuLogin', 'menuSignup'].forEach(id => $(id).classList.toggle('hidden', !!authUser));
  /* «Statistik» nur für das Admin-Konto */
  $('openGuideMenu').classList.toggle('hidden', !authUser);   // Spielanleitung nur für Hosts (mit Konto)
  if (!authUser) { isAdmin = false; $('openStats').classList.add('hidden'); $('openInbox').classList.add('hidden'); }
  else {
    const adminUi = () => { $('openStats').classList.toggle('hidden', !isAdmin); $('openInbox').classList.toggle('hidden', !isAdmin); if (isAdmin) refreshInboxCount(); };
    adminUi(); rpc('is_admin', {}).then(v => { isAdmin = !!v; adminUi(); }).catch(() => {});
  }
}
function profileMenuOpen() { return !$('profileMenu').classList.contains('hidden'); }
function toggleProfileMenu(open = !profileMenuOpen(), focusFirst = false) {
  $('profileMenu').classList.toggle('hidden', !open);
  $('profileButton').setAttribute('aria-expanded', String(open));
  if (open && focusFirst) [...$('profileMenu').querySelectorAll('.pm-item')].find(b => !b.classList.contains('hidden'))?.focus();
}
function bindProfileMenu() {
  $('profileButton').onclick = e => { e.stopPropagation(); toggleProfileMenu(undefined, e.detail === 0); };
  /* Schliesst bei Klick ausserhalb, bei Esc und nach der Auswahl */
  document.addEventListener('pointerdown', e => { if (profileMenuOpen() && !$('profile').contains(e.target)) toggleProfileMenu(false); });
  $('profileMenu').addEventListener('click', e => { if (e.target.closest('.pm-item')) toggleProfileMenu(false); });
  $('profileMenu').addEventListener('keydown', e => {
    const items = [...$('profileMenu').querySelectorAll('.pm-item')].filter(b => !b.classList.contains('hidden'));
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    if (e.key === 'Escape') { e.stopPropagation(); toggleProfileMenu(false); $('profileButton').focus(); }
  });
}
/* Passwort ändern: das aktuelle Passwort wird auf dem Server geprüft (Edge Function change-password),
   weil Konten keine E-Mail haben und sich Passwörter nicht zurücksetzen lassen. */
function pwFieldError(id, text = '') { const el = $(id + 'Err'); el.textContent = text; $(id).setAttribute('aria-invalid', text ? 'true' : 'false'); }
function openPasswordDialog() {
  if (!authUser) { openAuthModal(); return; }
  ['pwCurrent', 'pwNew', 'pwNew2'].forEach(id => { $(id).value = ''; pwFieldError(id); });
  setMsg('pwError'); $('pwSave').disabled = false;
  $('pwModal').classList.remove('hidden'); setTimeout(() => $('pwCurrent').focus(), 30);
}
function closePasswordDialog() { $('pwModal').classList.add('hidden'); }
async function savePassword() {
  const cur = $('pwCurrent').value, next = $('pwNew').value, rep2 = $('pwNew2').value;
  ['pwCurrent', 'pwNew', 'pwNew2'].forEach(id => pwFieldError(id)); setMsg('pwError');
  let bad = false;
  if (!cur) { pwFieldError('pwCurrent', 'Bitte das aktuelle Passwort eingeben.'); bad = true; }
  if (next.length < 6 || next.length > 72) { pwFieldError('pwNew', 'Das neue Passwort muss 6 bis 72 Zeichen lang sein.'); bad = true; }
  else if (rep2 !== next) { pwFieldError('pwNew2', 'Die neuen Passwörter stimmen nicht überein.'); bad = true; }
  if (bad) { $(['pwCurrent', 'pwNew', 'pwNew2'].find(id => $(id).getAttribute('aria-invalid') === 'true')).focus(); return; }
  $('pwSave').disabled = true;
  try {
    await ensureDb();
    const { data } = await db.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) throw new Error('Bitte melde dich nochmals an.');
    let res;
    try {
      res = await fetch(SUPABASE_URL + '/functions/v1/change-password', {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token },
        body: JSON.stringify({ current: cur, password: next }),
      });
    } catch { throw new Error(connectionErrorText()); }
    const r = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (r.field === 'current') { pwFieldError('pwCurrent', r.error || 'Das aktuelle Passwort stimmt nicht.'); $('pwCurrent').focus(); return; }
      if (r.field === 'new') { pwFieldError('pwNew', r.error); $('pwNew').focus(); return; }
      throw new Error(r.error || 'Das Passwort konnte nicht geändert werden.');
    }
    closePasswordDialog(); toast('Passwort geändert');
  } catch (e) { setMsg('pwError', errText(e)); }
  finally { $('pwSave').disabled = false; }
}
/* =========================================================
   Statistik (nur Admin): Summen pro Tag, ohne Personendaten.
   Aufruf über «Statistik» oben (für Admins) oder moquiz.ch/?statistik
   ========================================================= */
let isAdmin = false, statsDays = 30;
const STAT_ROWS = [['signups', 'Neue Konten'], ['quizzes', 'Neue Quizze'], ['hosts', 'Aktive Hosts'], ['rooms', 'Eröffnete Räume'], ['games', 'Gespielte Abende'], ['questions', 'Gespielte Fragen'], ['teams', 'Teams'], ['answers', 'Antworten']];
function statsShell(inner, title = 'Statistik') {
  let el = $('statsPage');
  if (!el) { el = document.createElement('section'); el.id = 'statsPage'; el.className = 'stats-page'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'statsTitle'); document.body.appendChild(el); }
  el.innerHTML = `<div class="stats-inner"><div class="stats-head"><h2 id="statsTitle">${safe(title)}</h2><button class="btn ghost smallbtn" id="statsClose">Schliessen</button></div>${inner}</div>`;
  $('statsClose').onclick = closeStats;
  return el;
}
/* =========================================================
   Feedback: Alle können über das Menü (oder auf dem Handy unten) eine Nachricht schicken.
   Admins lesen sie im Postfach (Menü «Postfach»).
   ========================================================= */
function feedbackContext() {
  const where = current.mode === 'player' ? 'Handy' : current.mode === 'host' ? 'Host' : current.mode === 'screen' ? 'Beamer' : document.body.dataset.mode === 'builder' ? 'Editor' : 'Startseite';
  return where + (current.code ? ', Raum ' + current.code : '');
}
function openFeedback() {
  $('fbMessage').value = ''; setMsg('fbError'); setMsg('fbMessageErr'); $('fbMessage').removeAttribute('aria-invalid'); $('fbSend').disabled = false;
  $('fbModal').classList.remove('hidden'); setTimeout(() => $('fbMessage').focus(), 30);
}
const closeFeedback = () => $('fbModal').classList.add('hidden');
async function sendFeedback() {
  const msg = $('fbMessage').value.trim(); setMsg('fbError'); setMsg('fbMessageErr'); $('fbMessage').removeAttribute('aria-invalid');
  if (!msg) { setMsg('fbMessageErr', 'Bitte schreib zuerst eine Nachricht.'); $('fbMessage').setAttribute('aria-invalid', 'true'); $('fbMessage').focus(); return; }
  $('fbSend').disabled = true;
  try { await rpc('send_feedback', { p_message: msg, p_contact: $('fbContact').value.trim() || null, p_context: feedbackContext() }); closeFeedback(); toast('Danke für dein Feedback'); }
  catch (e) { setMsg('fbError', errText(e)); }
  finally { $('fbSend').disabled = false; }
}
async function refreshInboxCount() {
  if (!isAdmin) return;
  let n = 0; try { n = +(await rpc('admin_feedback_unread', {})) || 0; } catch { /* still */ }
  const el = $('inboxCount'); el.textContent = n || ''; el.classList.toggle('hidden', !n);
  $('openInbox').setAttribute('aria-label', n ? `Postfach, ${plural(n, 'neue Nachricht', 'neue Nachrichten')}` : 'Postfach');
}
async function openInbox() {
  if (!isAdmin) return;
  let d; try { d = await rpc('admin_feedback', {}); } catch (e) { statsShell(`<p class="error">${safe(errText(e))}</p>`, 'Postfach'); return; }
  const items = d?.items || [];
  const fmt = t => new Date(t).toLocaleString('de-CH', { day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  const list = items.length ? `<div class="fb-list">${items.map(i => `<article class="fb-item ${i.read ? 'is-read' : ''}">
      <div class="fb-meta"><span>${fmt(i.at)}</span>${i.context ? `<span>${safe(i.context)}</span>` : ''}${i.read ? '' : '<span class="chip">Neu</span>'}</div>
      <p class="fb-msg">${safe(i.message)}</p>
      ${i.contact ? `<p class="fb-contact">${safe(i.contact)}</p>` : ''}
      <div class="toolbar"><button class="btn smallbtn" onclick="markFeedback('${i.id}',${!i.read})">${i.read ? 'Als ungelesen markieren' : 'Als gelesen markieren'}</button><button class="btn ghost smallbtn" onclick="deleteFeedback('${i.id}')">Löschen</button></div>
    </article>`).join('')}</div>` : '<p class="muted">Noch keine Nachrichten.</p>';
  statsShell(`<p class="muted" style="margin-top:0">${d?.unread ? plural(d.unread, 'neue Nachricht', 'neue Nachrichten') : 'Alles gelesen'}</p>${list}`, 'Postfach');
  refreshInboxCount();
}
async function markFeedback(id, read) { try { await rpc('admin_feedback_mark', { p_id: id, p_read: read }); } catch (e) { toast(errText(e)); } openInbox(); }
async function deleteFeedback(id) {
  if (!(await askConfirm('Diese Nachricht löschen?', { ok: 'Löschen', danger: true }))) return;
  try { await rpc('admin_feedback_delete', { p_id: id }); } catch (e) { toast(errText(e)); } openInbox();
}
/* Spielanleitung (nur für Hosts: Editor, Lobby und Menü mit Konto) */
function guideHtml() {
  const fl = Object.fromEntries(FORMATS);
  return `<section><h4>So läuft ein Abend</h4><ol class="guide-steps">
      <li>Raum erstellen und die Beamer-Ansicht öffnen. Der Beamer begrüsst zuerst alle.</li>
      <li>Teams einteilen: Stehen sie fest, zeigst du den QR-Code. Sonst Namen eintippen und auslosen, danach erscheint der QR-Code von selbst.</li>
      <li>Die Teams treten mit dem Handy bei und wählen ein Teambild.</li>
      <li>Quiz wählen. Auf dem Board wählt ihr Kategorie und Punkte; mehr Punkte heisst schwieriger.</li>
      <li>Wer will, spielt am Schluss eine Finalrunde: Jedes Team setzt einen Teil seiner Punkte. Dann folgt die Siegerehrung.</li>
    </ol></section>
    <section><h4>Wer antwortet</h4><p class="muted">Gilt pro Kategorie, im Editor unter «Wer antwortet».</p><dl class="guide-list">${TYPES.map(([t, l]) => `<dt>${l}</dt><dd>${GUIDE_TYPES[t]}</dd>`).join('')}</dl></section>
    <section><h4>Formate</h4><p class="muted">Gilt pro Frage, im Editor oben in jeder Frage.</p>${FORMAT_GROUPS.map(([g, fs]) => `<h5>${g}</h5><dl class="guide-list">${fs.map(f => `<dt>${fl[f]}</dt><dd>${GUIDE_FORMATS[f]}</dd>`).join('')}</dl>`).join('')}</section>`;
}
function openGuide() {
  setHtml('guideBody', guideHtml());
  $('guideModal').classList.remove('hidden'); setTimeout(() => $('closeGuide').focus(), 30);
}
const closeGuide = () => $('guideModal').classList.add('hidden');
function closeStats() { $('statsPage')?.remove(); if (new URL(location.href).searchParams.has('statistik')) history.replaceState(null, '', '/'); }
async function openStats() {
  if (!authUser) { statsShell('<p>Bitte zuerst mit deinem Konto anmelden.</p>'); openAuthModal(() => openStats()); return; }
  if (!isAdmin) { try { isAdmin = !!(await rpc('is_admin', {})); } catch { /* weiter */ } }
  if (!isAdmin) {
    statsShell(`<p>Die Statistik sehen nur Admins. Gib einmalig deinen Einrichtungscode ein.</p>
      <div class="answer-row"><input id="adminCode" autocomplete="off" aria-label="Einrichtungscode" placeholder="Code"><button class="btn yellow" id="adminClaim">Freischalten</button></div><p class="error" id="adminError"></p>`);
    $('adminClaim').onclick = async () => {
      try { await rpc('admin_claim', { p_code: $('adminCode').value }); isAdmin = true; updateAuthUI(); openStats(); }
      catch (e) { $('adminError').textContent = errText(e); }
    };
    return;
  }
  statsShell('<p class="muted">Lädt …</p>');
  let d; try { d = await rpc('admin_usage', { p_days: statsDays }); } catch (e) { statsShell(`<p class="error">${safe(errText(e))}</p>`); return; }
  const from = new Date(d.from + 'T00:00:00'), days = [];
  const ymd = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;   // lokales Datum, nicht UTC
  for (let i = 0; i < statsDays; i++) { const x = new Date(from); x.setDate(x.getDate() + i); days.push(ymd(x)); }
  const val = {}; STAT_ROWS.forEach(([k]) => { val[k] = Object.fromEntries(days.map(x => [x, 0])); });
  d.days.forEach(r => { if (val[r.metric]) val[r.metric][r.day] = Number(r.value); });
  d.hosts.forEach(r => { val.hosts[r.day] = Number(r.value); });
  const sum = k => Object.values(val[k]).reduce((a, b) => a + b, 0);
  const games = days.map(x => val.games[x]), max = Math.max(1, ...games);
  const bars = `<svg class="stats-bars" viewBox="0 0 ${statsDays * 10} 60" preserveAspectRatio="none" role="img" aria-label="Gespielte Abende pro Tag">${games.map((g, i) => `<rect x="${i * 10 + 1}" y="${60 - g / max * 56}" width="8" height="${g / max * 56}" rx="1.5"><title>${days[i]}: ${g}</title></rect>`).join('')}</svg>`;
  const t = d.totals;
  statsShell(`<div class="stats-range" role="group" aria-label="Zeitraum">${[7, 30, 90, 365].map(n => `<button class="btn ${n === statsDays ? 'primary' : 'ghost'} smallbtn" onclick="statsDays=${n};openStats()">${n === 365 ? '1 Jahr' : n + ' Tage'}</button>`).join('')}</div>
    <div class="stats-tiles">${[['Konten total', t.accounts], ['Quizze total', t.quizzes], ['Fragen in Quizzen', t.questions], ['Abende seit Messbeginn', t.games], ['Räume gerade offen', t.rooms_open]].map(([l, v]) => `<div class="stats-tile"><b>${Number(v).toLocaleString('de-CH')}</b><span>${l}</span></div>`).join('')}</div>
    <h3>Letzte ${statsDays === 365 ? '365' : statsDays} Tage</h3>
    <table class="stats-table"><tbody>${STAT_ROWS.map(([k, l]) => `<tr><th scope="row">${l}</th><td>${sum(k).toLocaleString('de-CH')}</td></tr>`).join('')}</tbody></table>
    <h3>Gespielte Abende pro Tag</h3>${bars}<div class="stats-axis"><span>${days[0].split('-').reverse().join('.')}</span><span>heute</span></div>
    <p class="stats-note">Gezählt werden nur Summen pro Tag. Keine Namen, E-Mail-Adressen, Quiztitel oder Antworten. Aktive Hosts zählt die Datenbank mit einem Tagesschlüssel, der nach 35 Tagen gelöscht wird und sich nicht über Tage verknüpfen lässt. Räume, Abende, Teams und Antworten werden seit dem 13.12.2026 gezählt; Konten und Quizze sind nachgetragen.</p>`);
}
/* Bestätigungsfenster im MOQUIZ-Stil statt der Browser-Pop-ups */
let dlgResolve = null;
function askConfirm(text, { ok = 'OK', cancel = 'Abbrechen', danger = false, value = null, edit = false, label = 'Link', detail = '', warn = '', focusCancel = false } = {}) {
  return new Promise(resolve => {
    if (dlgResolve) dlgResolve(false);
    dlgResolve = resolve;
    $('dlgText').textContent = text;
    $('dlgDetail').textContent = detail; $('dlgDetail').classList.toggle('hidden', !detail);
    $('dlgWarn').textContent = warn; $('dlgWarn').classList.toggle('hidden', !warn);
    const inp = $('dlgInput'); inp.classList.toggle('hidden', value == null); inp.value = value ?? ''; inp.readOnly = !edit; inp.setAttribute('aria-label', label);
    $('dlgOk').textContent = ok; $('dlgOk').className = 'btn ' + (danger ? 'danger' : 'primary');
    $('dlgCancel').textContent = cancel || ''; $('dlgCancel').classList.toggle('hidden', !cancel);
    $('dlgModal').classList.remove('hidden');
    /* Bei gefährlichen Aktionen liegt der Fokus auf «Abbrechen», damit Enter nichts zerstört */
    setTimeout(() => { if (value != null) { inp.focus(); inp.select(); } else ((danger || focusCancel) && cancel ? $('dlgCancel') : $('dlgOk')).focus(); }, 30);
  });
}
function closeDlg(result) { $('dlgModal').classList.add('hidden'); const r = dlgResolve; dlgResolve = null; r?.(result); }
let authMode = 'login';
function openAuthModal(after = null, mode = 'login') {
  pendingAfterAuth = after || pendingAfterAuth; setMsg('authError');
  authMode = mode;
  $('authTitle').textContent = mode === 'signup' ? 'Konto erstellen' : 'Anmelden';
  $('authRepeatRow').classList.toggle('hidden', mode !== 'signup');
  $('authPassword').setAttribute('autocomplete', mode === 'signup' ? 'new-password' : 'current-password');
  $('authLogin').classList.toggle('primary', mode !== 'signup'); $('authLogin').classList.toggle('secondary', mode === 'signup');
  $('authSignup').classList.toggle('primary', mode === 'signup'); $('authSignup').classList.toggle('secondary', mode !== 'signup');
  $('authModal').classList.remove('hidden'); setTimeout(() => $('authUsername').focus(), 30);
}
function closeAuthModal() { $('authModal').classList.add('hidden'); if (!authUser) pendingAfterAuth = null; }
function requireAccount(after) { if (authUser) return true; openAuthModal(after); return false; }
async function claimLegacyQuizSets() {
  if (!authUser) return; let changed = false;
  for (const [id, secret] of Object.entries(ownerSecrets)) {
    try { const { data, error } = await db.rpc('claim_legacy_quiz_set', { p_quiz_set_id: id, p_owner_secret: secret }); if (!error && data) { delete ownerSecrets[id]; changed = true; } } catch { /* weiter */ }
  }
  if (changed) storageSet(OWNER_SECRETS_KEY, JSON.stringify(ownerSecrets));
}
async function finishAccountLogin() {
  await claimLegacyQuizSets(); try { await loadQuizSets(); } catch { /* später */ }
  updateAuthUI(); $('authModal').classList.add('hidden');
  const next = pendingAfterAuth; pendingAfterAuth = null; if (next) await Promise.resolve(next());
}
function authInputs() { return { username: $('authUsername').value.trim(), password: $('authPassword').value }; }
function setAuthBusy(b) { $('authLogin').disabled = $('authSignup').disabled = b; }
async function loginAccount() {
  setMsg('authError'); const { username, password } = authInputs();
  if (!username || !password) { setMsg('authError', 'Bitte Benutzername und Passwort eingeben.'); return; }
  setAuthBusy(true);
  try { authUser = await loginWithUsername(username, password); await finishAccountLogin(); }
  catch (e) { setMsg('authError', errText(e) || 'Anmeldung fehlgeschlagen.'); }
  finally { setAuthBusy(false); }
}
async function signupAccount() {
  setMsg('authError'); const { username, password } = authInputs();
  if (!username || !password) { setMsg('authError', 'Bitte Benutzername und Passwort eingeben.'); return; }
  if (username.length < 3 || username.length > 24) { setMsg('authError', 'Der Benutzername muss 3 bis 24 Zeichen lang sein.'); return; }
  if (!/^[\p{L}\p{N}._ -]+$/u.test(username)) { setMsg('authError', 'Erlaubt sind Buchstaben, Zahlen, Leerzeichen, Punkt, Unterstrich und Bindestrich.'); return; }
  if (password.length < 6) { setMsg('authError', 'Das Passwort muss mindestens 6 Zeichen haben.'); return; }
  /* Tippfehler beim Erstellen abfangen: Passwort zweimal (F4) */
  if ($('authRepeatRow').classList.contains('hidden')) { openAuthModal(null, 'signup'); $('authUsername').value = username; $('authPassword').value = password; $('authRepeatRow').classList.remove('hidden'); $('authPassword2').focus(); setMsg('authError', 'Bitte das Passwort zur Sicherheit wiederholen.'); return; }
  if ($('authPassword2').value !== password) { setMsg('authError', 'Die beiden Passwörter stimmen nicht überein.'); $('authPassword2').focus(); return; }
  setAuthBusy(true);
  try {
    await createAccount(username, password);
    authUser = await loginWithUsername(username, password); await finishAccountLogin();
  } catch (e) { setMsg('authError', errText(e) || 'Konto konnte nicht erstellt werden.'); }
  finally { setAuthBusy(false); }
}
async function signOutAccount() {
  if (current.mode === 'host' && current.roomId && !(await askConfirm('Abmelden beendet deine Steuerung dieses Raums. Teams und Beamer bleiben im Raum, bis du ihn schliesst. Trotzdem abmelden?', { ok: 'Abmelden', danger: true }))) return;
  try { await ensureDb(); } catch { toast(connectionErrorText()); return; }
  if (current.mode === 'host') { leaveRoom(); show('home'); }
  await db.auth.signOut(); authUser = null; quizSets = []; updateAuthUI(); toast('Abgemeldet');
}
async function loadQuizSets() {
  try { await ensureDb(); } catch { throw new Error(connectionErrorText()); }
  if (!authUser) { quizSets = []; return quizSets; }
  const { data, error } = await db.rpc('list_my_quiz_sets'); if (error) throw error;
  quizSets = data || []; return quizSets;
}

/* =========================================================
   Sitzung und Links
   ========================================================= */
function saveSession() {
  if (current.mode === 'host') storageSet(HOST_KEY, JSON.stringify(current));
  if (current.mode === 'host' || current.mode === 'player') storageSet(SESSION_KEY, JSON.stringify(current));
  else if (!current.mode) { storageRemove(SESSION_KEY); clearListStore(); }
}
function readSavedSession() { const s = storageJson(SESSION_KEY, null); return s?.roomId && s?.mode ? s : null; }
/* Wer einen eigenen Raum leitet und mit einem fremden Code mitspielt, landet beim Mitspielen statt in der Steuerung.
   Der eigene Raum bleibt gemerkt; die Startseite bietet «Zur Steuerung» an, bis er geschlossen ist. */
function savedHostSession() { const s = storageJson(HOST_KEY, null); return s?.roomId && s.mode === 'host' && s.hostSecret ? s : null; }
function updateResumeHost() {
  const el = $('resumeHost'); if (!el) return;
  const h = current.mode ? null : savedHostSession();
  el.classList.toggle('hidden', !h); if (h) $('resumeHostCode').textContent = h.code;
}
async function backToOwnRoom() {
  const h = savedHostSession(); if (!h) { updateResumeHost(); return; }
  if (!authUser) { openAuthModal(backToOwnRoom); return; }
  current = { ...h }; saveSession(); await resumeHost();
}
function resetRoomState() {
  roomState = null; teamsState = []; drawnState = []; boardQuizId = null; boardCategories = []; boardQuestions = []; usedQuestionIds = new Set();
  activeQuestion = null; activeCategory = null; mySubmission = null; hostSubmissions = []; hostQuestionDetails = null;
  activeRoundKey = null; ui = defaultUi(); hostWagers = {}; localGrades = {}; myWager = null; wagerDraft = null; lastGrade = null;
  prevWinner = undefined; prevTeamIds = null; Object.keys(viewCache).forEach(k => delete viewCache[k]);
}
function leaveRoom() {
  const wasScreen = current.mode === 'screen';
  if (current.mode === 'host') storageRemove(HOST_KEY);
  liveGen++; stopChannels();
  if (!wasScreen) { current = emptySession(); saveSession(); } else current = emptySession();
  resetRoomState(); setLive(true);
}
function encodeToken(o) { return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function decodeToken(t) {
  try { const s = t.replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(decodeURIComponent(escape(atob(s + '='.repeat((4 - s.length % 4) % 4))))); } catch { return null; }
}
const hostToken = () => encodeToken({ r: current.roomId, c: current.code, s: current.hostSecret });
const controlToken = () => encodeToken({ r: current.roomId, c: current.code, s: current.hostSecret });

/* =========================================================
   Live-Verbindung
   ========================================================= */
async function startLive() {
  try { await ensureDb(); } catch { setLive(false); scheduleReconnect(5000); return; }
  const gen = ++liveGen;
  stopChannels();
  await refreshState();
  if (gen !== liveGen || !current.roomId) return;
  pgChannel = db.channel('quiz-' + current.roomId + '-' + Math.random().toString(36).slice(2))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: 'id=eq.' + current.roomId }, () => refreshState())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'teams', filter: 'room_id=eq.' + current.roomId }, () => refreshState())
    .subscribe(status => onLiveStatus(gen, status));
  uiChannel = db.channel('moquiz-ui-' + current.roomId, { config: { broadcast: { self: false } } })
    .on('broadcast', { event: '*' }, msg => onBroadcast(msg.event, msg.payload || {}))
    .subscribe(status => {
      if (gen !== liveGen || status !== 'SUBSCRIBED') return;
      if (current.mode === 'host') broadcastUi(); else sendBroadcast('hello', { mode: current.mode });
      if (current.mode === 'screen') sendBroadcast('screen-alive', {});
    });
}
function stopChannels() {
  for (const ch of [pgChannel, uiChannel]) if (ch && db) { try { db.removeChannel(ch); } catch { /* egal */ } }
  pgChannel = null; uiChannel = null;
}
function onLiveStatus(gen, status) {
  if (gen !== liveGen) return;
  if (status === 'SUBSCRIBED') { setLive(true); refreshState(); }
  else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') { setLive(false); scheduleReconnect(); }
}
function setLive(ok) { liveOk = ok; $('liveBanner').classList.toggle('hidden', ok || !current.roomId); }
function scheduleReconnect(delay = 2500) {
  if (reconnectTimer || !current.roomId) return;
  reconnectTimer = setTimeout(() => { reconnectTimer = null; if (current.roomId) startLive().catch(() => scheduleReconnect(5000)); }, delay);
}
function sendBroadcast(event, payload) {
  if (!uiChannel) return;
  try { const p = uiChannel.send({ type: 'broadcast', event, payload }); p?.catch?.(() => {}); } catch { /* offline */ }
}
/* Nach dem Entsperren des Handys oder bei wiederkehrendem Netz sofort aktualisieren */
function wakeUp() { if (!current.roomId) return; if (!liveOk) startLive(); else refreshState(); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wakeUp(); });
window.addEventListener('online', wakeUp);
window.addEventListener('pageshow', e => { if (e.persisted) wakeUp(); });
setInterval(() => { if (current.roomId && document.visibilityState === 'visible') refreshState(); }, 15000);

/* =========================================================
   Geteilter Anzeigezustand (Broadcast)
   ========================================================= */
const uiKey = () => 'moquizUi:' + current.roomId;
function loadHostUi() { const saved = storageJson(uiKey(), null); ui = { ...defaultUi(), ...(saved || {}) }; hostWagers = storageJson('moquizWagers:' + current.roomId, {}) || {}; }
function broadcastUi() { sendBroadcast('ui', ui.chain ? { ...ui, chain: { ...ui.chain, sentAt: Date.now() } } : ui); }
function setUi(patch) {
  const prev = ui;
  ui = { ...ui, ...patch, rev: (ui.rev || 0) + 1 };
  storageSet(uiKey(), JSON.stringify(ui));
  broadcastUi(); uiEffects(prev); render();
}
function applyUi(next) {
  const prev = ui; ui = { ...defaultUi(), ...next };
  syncChainClock(prev);
  if (current.mode === 'player' && ui.final?.stage === 'wager' && myWager != null && !(ui.final.ready || []).includes(current.teamId)) {
    sendBroadcast('wager', { teamId: current.teamId, amount: myWager, qid: ui.final.qid });
  }
  uiEffects(prev); render();
}
function uiEffects(prev) {
  if (current.mode === 'screen' && ui.drawSeq && ui.drawSeq !== prev.drawSeq) startDrawAnimation();
  if (ui.podium && ui.podiumStep != null && ui.podiumStep !== prev.podiumStep && ui.podiumStep > 0) {
    const winner = ui.podiumStep >= podiumSlots();
    playFx(winner ? 'drumroll' : 'land');
    if (winner) setTimeout(() => playFx('fanfare'), reducedMotion() ? 0 : 1700);
  }
  if (ui.podium && !prev.podium) {
    if (current.mode === 'player') vibrate([80, 60, 80, 60, 160]);
  }
  if (ui.final?.qid && ui.final.qid !== prev.final?.qid) {
    const stored = storageGet('moquizWager:' + current.roomId + ':' + ui.final.qid);
    myWager = stored != null ? +stored : null; wagerDraft = null;
  }
}
function onBroadcast(event, p) {
  switch (event) {
    case 'ui':
      if (current.mode === 'host') { if ((p.rev || 0) > (ui.rev || 0)) { ui = { ...defaultUi(), ...p }; storageSet(uiKey(), JSON.stringify(ui)); render(); } }
      else applyUi(p);
      break;
    case 'hello': if (current.mode === 'host') { broadcastUi(); sendBroadcast('sound', { on: Sfx.enabled }); } break;
    case 'sound': if (hostLike() && !!p.on !== Sfx.enabled) { Sfx.enabled = !!p.on; render(); } break;
    case 'tlist': onTeamList(p); break;
    case 'chain': if (current.mode === 'host') onChainAttempt(p); break;
    case 'room-closed': if (current.mode !== 'host') roomGone('Der Raum wurde geschlossen.'); break;
    case 'screen-alive': lastScreenAlive = Date.now(); try { if (current.roomId) sessionStorage.setItem('moquizScreenSeen', current.roomId); } catch { /* egal */ } if (current.mode === 'host') { $('host').classList.add('screen-on'); $('openScreen').textContent = 'Beamer ist offen'; } break;
    case 'grade': onGradeEvent(p); break;
    case 'award': if (current.mode === 'player' && p.teamId === current.teamId) toast(signed(p.delta) + ' Punkte vom Host'); break;
    case 'audio':
      if (current.mode === 'screen' && p.qid && p.qid === roomState?.active_question_id) {
        if (p.cmd === 'fallback') { audioBlocked = false; if (audioPlaying()) audioEl.pause(); render(); }   // läuft jetzt beim Host
        else audioCmd(p.cmd);
      }
      break;
    case 'audio-state':
      if (current.mode === 'host') {
        if (p.blocked) { onScreenAudioBlocked(p.qid); break; }
        remoteAudioPlaying = !!p.playing && p.qid === roomState?.active_question_id; render();
        if (p.ended && p.qid) onSongEnded(p.qid);
      }
      break;
    case 'wager':
      if (current.mode === 'host' && ui.final?.qid && p.qid === ui.final.qid) {
        hostWagers[p.teamId] = Math.max(0, Number(p.amount) || 0);
        storageSet('moquizWagers:' + current.roomId, JSON.stringify(hostWagers));
        const ready = [...new Set([...(ui.final.ready || []), p.teamId])];
        setUi({ final: { ...ui.final, ready } });
      } else if (current.mode === 'player' && p.teamId === current.teamId && ui.final?.qid === p.qid) {
        myWager = Math.max(0, Number(p.amount) || 0); wagerDraft = null;               // zweites Handy desselben Teams
        storageSet('moquizWager:' + current.roomId + ':' + p.qid, String(myWager)); render();
      }
      break;
  }
}
function onGradeEvent(p) {
  const rk = p.rk || activeRoundKey;
  (localGrades[rk] ||= {})[p.teamId] = p.delta;
  if (current.mode === 'player') {
    if (p.teamId !== current.teamId) return;
    lastGrade = { rk, delta: p.delta };
    vibrate(30);   // keine Punkte-Einblendung auf dem Handy
    render();
  } else {
    playFx(p.delta > 0 ? 'correct' : p.delta < 0 ? 'wrong' : '');
    render();
  }
}
/* Bild vergrössern: antippen öffnet die Vollansicht, zwei Finger oder Doppeltippen zoomen */
let zoom = { s: 1 };
function openZoom() {
  const sq = activeQuestion, src = (isOwnOutline(sq) && ui.solution?.qid === sq?.id && ui.solution.image) || sq?.image_url; if (!src) return;
  const m = $('zoomModal'), img = $('zoomImg'); zoom = { s: 1, base: 0 };
  /* Startgrösse: ganzes Bild sichtbar */
  img.onload = () => { const st = $('zoomStage'); zoom.base = Math.min(st.clientWidth, st.clientHeight * img.naturalWidth / img.naturalHeight); img.style.width = zoom.base + 'px'; };
  img.src = src; m.classList.remove('hidden'); $('zoomClose').focus();
}
function closeZoom() { $('zoomModal').classList.add('hidden'); $('zoomImg').removeAttribute('src'); }
function setZoom(s, cx, cy) {
  const st = $('zoomStage'), img = $('zoomImg'), old = zoom.s;
  s = Math.max(1, Math.min(5, s)); if (s === old) return;
  const r = st.getBoundingClientRect(), px = (cx ?? r.left + r.width / 2) - r.left, py = (cy ?? r.top + r.height / 2) - r.top;
  const fx = (st.scrollLeft + px) / old, fy = (st.scrollTop + py) / old;
  zoom.s = s; img.style.width = (zoom.base * s) + 'px';
  st.scrollLeft = fx * s - px; st.scrollTop = fy * s - py;
}
function bindZoom() {
  const st = $('zoomStage'), pts = new Map(); let pinch = null, lastTap = 0;
  st.addEventListener('pointerdown', e => { pts.set(e.pointerId, e); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), s: zoom.s }; } });
  st.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e);
    if (pinch && pts.size === 2) { const [a, b] = [...pts.values()]; setZoom(pinch.s * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.d, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2); }
  });
  const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
  st.addEventListener('pointerup', e => { up(e); const now = Date.now(); if (now - lastTap < 300) { setZoom(zoom.s > 1 ? 1 : 2.5, e.clientX, e.clientY); lastTap = 0; } else lastTap = now; });
  st.addEventListener('pointercancel', up);
  st.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); setZoom(zoom.s * (e.deltaY < 0 ? 1.15 : 0.87), e.clientX, e.clientY); }, { passive: false });
  $('zoomClose').onclick = closeZoom;
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('zoomModal').classList.contains('hidden')) closeZoom(); });
}
/* Töne spielen auf dem Beamer. Ist keiner offen, spielt die Host-Steuerung. */
/* Ton läuft immer am Beamer. Host (Laptop oder Handy-Steuerung) spielt nur ab, wenn in diesem Raum noch nie
   ein Beamer da war und seit dem Laden mindestens 12 Sekunden keiner gemeldet hat. */
const pageStart = Date.now();
function screenEverSeen() { try { return !!current.roomId && sessionStorage.getItem('moquizScreenSeen') === current.roomId; } catch { return false; } }
function soundOwner() { return current.mode === 'screen' || (current.mode === 'host' && !lastScreenAlive && !screenEverSeen() && Date.now() - pageStart > 12000); }
function playFx(name) { if (name && soundOwner()) Sfx.play(name); }
/* Ton ein oder aus: gilt für Host, Beamer und Handy-Steuerung gleichzeitig */
function setSound(on) {
  Sfx.enabled = on;
  if (current.roomId && hostLike()) sendBroadcast('sound', { on });
  setTimeout(render, 80);
}
setInterval(() => { if (current.mode === 'screen' && current.roomId) sendBroadcast('screen-alive', {}); }, 4000);

/* Hörfragen: Das Audio läuft dort, wo auch die Töne laufen (Beamer, sonst Host). */
function audioPlaying() { return !!audioEl && !!audioSrc && !audioEl.paused && !audioEl.ended; }
function onAudioState() {
  if (current.mode === 'screen') sendBroadcast('audio-state', { playing: audioPlaying(), ended: !!audioEl?.ended, qid: roomState?.active_question_id || null });
  if (current.mode === 'host' && audioEl?.ended) onSongEnded(roomState?.active_question_id);
  render();
}
function audioFor(q) {
  if (!q?.audio_url) return null;
  if (!audioEl) { audioEl = new Audio(); audioEl.preload = 'auto'; ['play', 'pause', 'ended'].forEach(ev => audioEl.addEventListener(ev, onAudioState)); }
  if (audioSrc !== q.audio_url) { audioEl.src = q.audio_url; audioSrc = q.audio_url; }
  return audioEl;
}
async function audioCmd(cmd) {
  const a = audioFor(activeQuestion); if (!a) return;
  if (cmd === 'pause' || (cmd === 'toggle' && audioPlaying())) { a.pause(); return; }
  if (cmd === 'restart') a.currentTime = 0;
  a.muted = false;
  try { await a.play(); audioBlocked = false; }
  catch {
    audioBlocked = true;
    /* Der Browser des Beamers blockiert Ton ohne Klick: Der Host spielt das Audio dann selbst ab */
    if (current.mode === 'screen') sendBroadcast('audio-state', { playing: false, blocked: true, qid: roomState?.active_question_id || null });
  }
  render();
}
function stopAudio() {
  if (audioEl) { audioEl.pause(); audioEl.removeAttribute('src'); audioEl.load(); }
  audioSrc = null; audioBlocked = false; remoteAudioPlaying = false;
}
/* Hörfragen: Zuerst steht nur die Frage da, der Timer wartet. Er startet, wenn das Audio zum ersten Mal
   ganz abgespielt ist (der Host kann ihn auch vorher von Hand starten).
   Blockiert der Beamer den Ton (noch kein Klick im Beamer-Fenster), spielt der Host das Audio selbst ab. */
let audioHereQid = null, audioAskedAt = 0;
const audioHere = () => soundOwner() || (!!audioHereQid && audioHereQid === roomState?.active_question_id);
const heldForAudio = q => !!q && (!!q.audio_url || isTempo(q)) && q.question_type !== 'buzzer';
/* Aufgaben mit mehreren Schritten (Farbe mischen, aufzählen): zuerst erklären Beamer und Handys
   die Aufgabe, der Timer wartet; der Host startet mit «Aufgabe starten». */
/* «Wo war das?» (Kartenfrage mit Bild): zuerst nur das Bild, die Karte erscheint erst mit «Timer starten» */
const isPhotoPin = q => !!q && isPin(q) && !!q.image_url;
const needsIntro = q => !!q && (isChain(q) || ((!!colorTaskOf(q) || !!parseList(q.prompt) || isPhotoPin(q)) && q.question_type !== 'buzzer' && !(q.question_type === 'team' && roomState?.rebound)));
const introPending = q => needsIntro(q) && ui.intro?.qid !== q.id;
function introText(q) {
  const all = qType(q) === 'all';
  if (isChain(q)) return 'Reihum nennt jedes Team einen passenden Begriff, pro Zug habt ihr 10 Sekunden. Wer nichts Gültiges abgibt, scheidet aus. Schon genannte Begriffe zählen nicht, Tippfehler sind erlaubt. Das letzte Team gewinnt.';
  if (colorTaskOf(q)) return '';   // Farbfrage: der Host erklärt die Regeln mündlich
  if (isPhotoPin(q)) return '';     // «Wo ist das?»: zuerst nur das Bild
  return 'Tippt in 45 Sekunden so viele Antworten wie möglich ein, jede mit Enter. Tippfehler sind erlaubt, doppelte zählen einmal. ' + (all ? 'Das Team mit den meisten gültigen Antworten gewinnt.' : '') + ' Mehrere Handys im selben Team zählen zusammen.';
}
async function startIntro() {
  const q = activeQuestion;
  if (current.mode !== 'host' || !introPending(q)) return;
  if (isChain(q)) return startChain(q);
  setUi({ intro: { qid: q.id } }); playFx('start');
  if (roomState.question_paused) await hostCall('host_toggle_pause');
  await refreshState();
}
function hostAudio(cmd) {
  const q = activeQuestion; if (!q?.audio_url) return;
  if (audioHere()) audioCmd(cmd);
  else {
    audioAskedAt = Date.now(); primeAudio(q);
    sendBroadcast('audio', { cmd, qid: roomState?.active_question_id });
    if (cmd !== 'pause') remoteAudioPlaying = cmd === 'restart' || !remoteAudioPlaying;
    render();
  }
}
/* Im Klick des Hosts den Ton hier freischalten, damit das Audio notfalls hier laufen darf */
function primeAudio(q) {
  const a = audioFor(q); if (!a || !a.paused) return;
  a.muted = true;
  const p = a.play();
  if (p?.then) p.then(() => { if (!audioHere()) a.pause(); a.muted = false; }).catch(() => { a.muted = false; });
}
function onScreenAudioBlocked(qid) {
  if (current.mode !== 'host' || audioHere() || qid !== roomState?.active_question_id || Date.now() - audioAskedAt > 6000) return;
  /* Ton bleibt am Beamer: Der Browser dort braucht einmal einen Klick, der Beamer zeigt dafür einen grossen Knopf */
  toast('Der Beamer-Browser blockiert den Ton. Einmal auf «Ton einschalten» am Beamer klicken.', 5000);
}
async function audioTimerGo() {
  const q = activeQuestion;
  if (current.mode !== 'host' || !q?.audio_url || isTempo(q) || !heldForAudio(q) || ui.audioGo === q.id) return;
  setUi({ audioGo: q.id });
  if (roomState?.question_paused) await togglePause();
}
/* Audio fertig: Bei der Tempofrage folgt jetzt die Erklärung, bei der Hörfrage startet der Timer */
function onSongEnded(qid) {
  const q = activeQuestion;
  if (current.mode !== 'host' || !q || q.id !== qid) return;
  if (isTempo(q)) { if (ui.tempo?.qid !== q.id) advanceTempo(); }
  else audioTimerGo();
}
const screenAudioPlay = () => audioCmd('play');

/* =========================================================
   Daten laden
   ========================================================= */
async function refreshState() {
  if (!current.roomId) return;
  try { await ensureDb(); } catch { setLive(false); return; }
  if (refreshBusy) { refreshAgain = true; return; }
  refreshBusy = true;
  const refreshStart = performance.now();
  try {
    const [{ data: room, error: re }, { data: teams, error: te }] = await Promise.all([
      db.from('rooms').select('*').eq('id', current.roomId).single(),
      db.from('teams').select('*').eq('room_id', current.roomId).order('joined_at'),
    ]);
    if (re) { if (re.code === 'PGRST116') { roomGone(); return; } throw re; }
    if (te) throw te;
    const prevRoom = roomState;
    const all = teams || [];
    roomState = room; drawnState = all.filter(t => Array.isArray(t.members)); teamsState = all.filter(t => t.claimed !== false);
    if (current.mode === 'player' && !teamsState.some(t => t.id === current.teamId) && (room.phase === 'lobby' || !all.some(t => t.id === current.teamId))) { teamGone(room.phase === 'lobby' && drawnState.length); return; }
    loadAvatars();

    if (hostLike()) {
      if (roomState.quiz_set_id) {
        if (boardQuizId !== roomState.quiz_set_id) await loadBoard(roomState.quiz_set_id);
        await loadUsedQuestions();
      } else { boardQuizId = null; boardCategories = []; boardQuestions = []; usedQuestionIds = new Set(); }
      activeQuestion = roomState.active_question_id ? boardQuestions.find(q => q.id === roomState.active_question_id) || null : null;
      activeCategory = activeQuestion ? boardCategories.find(c => c.id === activeQuestion.category_id) : null;
      if (current.mode === 'host') syncQuizTitle();
    } else {
      if (roomState.active_question_id) {
        const q = await rpc('player_get_active_question', teamArgs());
        activeQuestion = q || null; activeCategory = activeQuestion ? { id: activeQuestion.category_id, title: activeQuestion.category_title, color: activeQuestion.category_color || null } : null;
      } else { activeQuestion = null; activeCategory = null; }
    }

    const rk = currentRoundKey();
    if (rk !== activeRoundKey) { const was = activeRoundKey; activeRoundKey = rk; onRoundChange(was, rk); }

    if (hostLike() && roomState.active_question_id) {
      const [d, s] = await Promise.all([
        rpc('host_get_question_details', hostArgs({ p_question_id: roomState.active_question_id })).catch(() => null),
        rpc('host_get_submissions', hostArgs()).catch(() => []),
      ]);
      hostQuestionDetails = d?.[0] || null; hostSubmissions = s || [];
      if (hostQuestionDetails) { const o = splitOriginal(hostQuestionDetails.correct_answer); if (o.url) hostQuestionDetails = { ...hostQuestionDetails, correct_answer: o.text, original_url: o.url }; }
    } else { hostQuestionDetails = null; hostSubmissions = []; }
    if (current.mode === 'host') { setTimeout(maybeAutoColor, 0); if (activeQuestion && parseList(activeQuestion.prompt)) updateListResults().then(maybeAutoColor); }

    if (current.mode === 'player') {
      if (roomState.active_question_id) { const d = await rpc('get_my_submission', teamArgs()); mySubmission = d?.[0] || null; }
      else mySubmission = null;
      /* Hat der Host dieselbe Frage nochmals geöffnet, ist die frühere Abgabe gelöscht: wieder abgeben lassen.
         Nur wenn diese Abfrage nach der Abgabe begann, sonst wäre die Abgabe vielleicht nur noch nicht sichtbar. */
      if (!mySubmission && submittedRound === activeRoundKey && refreshStart > submittedAt) submittedRound = null;
    }
    detectEffects(prevRoom);
    if (refreshFailed) { refreshFailed = false; setMsg(errorTarget(), ''); }
    render();
  } catch (e) {
    refreshFailed = true;
    if (current.mode === 'screen') toast(errText(e), 5000); else setMsg(errorTarget(), errText(e));
  } finally {
    refreshBusy = false;
    if (refreshAgain) { refreshAgain = false; refreshState(); }
  }
}
const errorTarget = () => ({ host: 'hostError', player: 'playerError', screen: 'hostError' }[current.mode] || 'hostHomeError');
let closingRoom = false;
function roomGone(text = 'Dieser Raum existiert nicht mehr.') {
  if (closingRoom || !current.roomId) return;
  const mode = current.mode, closed = /geschlossen/.test(text);
  /* Schlussrang merken, bevor der Raum weg ist */
  const me = mode === 'player' ? getTeam(current.teamId) : null, anyPoints = teamsState.some(t => t.score !== 0);
  const place = me && anyPoints && teamsState.length > 1 ? `Ihr seid auf Platz ${rankOf(me.id)} von ${teamsState.length} gelandet.` : '';
  leaveRoom(); show('home');
  if (mode === 'player' && closed) { showFarewell(me, place); return; }
  ['teamModal', 'teamPhoneModal', 'emojiModal', 'phoneModal', 'finalModal', 'keysModal', 'historyModal'].forEach(id => $(id)?.classList.add('hidden'));
  setMsg(mode === 'host' ? 'hostHomeError' : 'joinError', text);
  if (mode === 'screen') { show('screen'); setHtml('screenBody', closed ? screenFarewell() : screenMessage(text)); }
}
/* Handy nach dem Schliessen: Abschied mit Teambild und Schlussrang statt roter Fehlermeldung */
function showFarewell(me, place) {
  const em = me ? (teamEmoji(me) || '👏') : '👏';
  setHtml('farewell', `<div class="fw-emoji">${safe(em)}</div><h2>Danke fürs Mitspielen.</h2><p>Der Raum wurde geschlossen.${place ? ' ' + safe(place) : ''}</p><button type="button" class="btn primary big" onclick="hideFarewell()">Neuem Spiel beitreten</button>`);
  $('farewell').classList.remove('hidden'); $('home').classList.add('is-farewell');
}
function hideFarewell() { $('farewell').classList.add('hidden'); $('home').classList.remove('is-farewell'); $('joinCode').value = ''; $('joinCode').focus(); }
function screenFarewell() {
  return `<div class="scr-farewell"><img src="/brand/moquiz-logo.svg" alt="MOQUIZ" width="489" height="181"><h1>Danke fürs Mitspielen.</h1><p>Der Raum wurde geschlossen.</p></div>`;
}
async function loadBoard(quizSetId) {
  const data = await rpc('host_get_board', hostArgs());
  const cats = data?.categories || [];
  boardCategories = cats.map(c => ({ id: c.id, quiz_set_id: c.quiz_set_id, title: c.title, position: c.position, color: c.color || null, image_url: c.image_url || null }));
  boardQuestions = cats.flatMap(c => c.questions || []);
  boardQuizId = quizSetId;
}
async function loadUsedQuestions() { const data = await rpc('host_get_used_questions', hostArgs()); usedQuestionIds = new Set((data || []).map(x => x.question_id)); }
function syncQuizTitle() {
  const t = quizSets.find(q => q.id === roomState?.quiz_set_id)?.title || '';
  if (t && t !== ui.quizTitle) { ui = { ...ui, quizTitle: t, rev: ui.rev + 1 }; storageSet(uiKey(), JSON.stringify(ui)); broadcastUi(); }
}
function onRoundChange(was, rk) {
  submittedRound = null;
  draftAnswer = ''; listDraft = []; listPeers = {}; clearListStore(rk && current.mode === 'player' ? listStoreKey() : null); mySubmission = null; roundTotal = 0; lastRem = null; autoSubmitBusy = false; tempoDraft = null;
  if (current.mode === 'player') lastGrade = null;
  const isNew = rk && (!was || was.split(':')[0] !== rk.split(':')[0]);
  if (!rk || isNew) stopAudio();
  if (isNew) {
    playFx('start');
    if (current.mode === 'player') vibrate(40);
    audioHereQid = null;
  }
}
function detectEffects(prevRoom) {
  const winner = roomState?.buzzer_winner_team_id || null, first = roomState?.buzz_first_at || null;
  /* Fairer Buzzer: Beim ersten Buzz ertönt der Ton sofort, die Musik stoppt, und Host und Beamer
     lassen nach dem Zeitfenster entscheiden, wer die kürzeste Reaktionszeit hatte */
  if (prevFirst !== undefined && first && first !== prevFirst && !winner) {
    playFx('buzz');
    if (soundOwner() && audioPlaying()) audioEl.pause();
    if (hostLike()) scheduleSettle(BUZZ_WINDOW_MS);
  }
  prevFirst = first;
  if (prevWinner !== undefined && winner && winner !== prevWinner) {
    if (!first) playFx('buzz');
    if (soundOwner() && audioPlaying()) audioEl.pause();                             // Buzzer stoppt die Musik
    if (current.mode === 'host' && isTempo(activeQuestion)) advanceTempo();          // und gibt bei der Tempofrage das Tippen frei
    if (current.mode === 'player' && winner === current.teamId) vibrate([80, 40, 80]);
  }
  prevWinner = winner;
  const ids = new Set(teamsState.map(t => t.id));
  if (prevTeamIds && [...ids].some(id => !prevTeamIds.has(id))) playFx('join');
  prevTeamIds = ids;
}

/* =========================================================
   Rendering: gemeinsame Bausteine
   ========================================================= */
function render() {
  if (document.body.dataset.mode === 'builder') return;   // Editor offen: Live-Updates holen den Host nicht aus dem Editor
  if (current.mode === 'host') renderHost();
  else if (current.mode === 'player') renderPlayer();
  else if (current.mode === 'screen') renderScreen();
  updateTimers();
}
function timerBlock(cls = '') {
  return `<div class="timer-block ${cls}"><div class="timer" data-timer></div><div class="tbar" data-tbar><i></i></div></div>`;
}
function updateTimers() {
  updateChainClocks();
  const rem = remainingSeconds();
  const buzzWait = qType(activeQuestion) === 'buzzer' && !roomState?.buzzer_winner_team_id;
  /* Buzzern: 10 Sekunden ab dem Öffnen; danach 10 Sekunden für die Antwort (auch beim Nachbuzzern) */
  const bl = buzzLeftMs(), buzzSecs = bl == null ? null : Math.ceil(bl / 1000);
  const noClock = (buzzWait && buzzSecs == null) || (!buzzWait && rem === 0 && !roomState?.question_paused && (qType(activeQuestion) !== 'all' || roomState?.question_revealed));
  document.querySelectorAll('[data-timer]').forEach(el => {
    el.textContent = buzzWait ? (buzzSecs == null ? 'Buzz' : formatTime(buzzSecs)) : formatTime(rem);
    el.classList.toggle('paused', !!roomState?.question_paused);
    el.closest('.timer-block, .scr-timer-row, .ph-timer')?.classList.toggle('no-clock', noClock);
  });
  /* Handy: Solange der Timer auf das erste ganze Abspielen des Audios wartet, steht noch keine Zeit da */
  const full = Number(activeQuestion?.duration_seconds) || 0;
  const audioWait = !!roomState?.question_paused && full > 0 && rem != null && rem >= full;   // Timer noch nie gelaufen
  document.querySelectorAll('.ph-timer').forEach(el => el.classList.toggle('waiting', audioWait));
  document.querySelectorAll('[data-tbar]').forEach(el => {
    const r = buzzWait ? buzzSecs : rem;
    const idle = (buzzWait ? buzzSecs == null : rem == null) || noClock;
    el.classList.toggle('idle', idle);
    el.classList.toggle('urgent', !idle && r > 0 && r <= 5 && !roomState?.question_paused);
    el.classList.toggle('done', !idle && r === 0);
    if (el.classList.contains('ph-time')) el.dataset.secs = !idle && r > 0 && r <= 10 && !roomState?.question_paused ? r : '';
  });
  kickBars();
}
/* Zeitbalken stufenlos: Der Anteil kommt aus der genauen Restzeit in Millisekunden und wird pro Bild
   gesetzt (transform statt Breite, ohne CSS-Übergang). Bisher sprang der Balken einmal pro Sekunde. */
function barFrac() {
  if (!roomState?.active_question_id || !activeQuestion) return null;
  if (qType(activeQuestion) === 'buzzer') {   // Buzzern und Antworten nach dem Buzz: je 10 Sekunden
    const bl = buzzLeftMs();
    if (bl != null) return bl / BUZZ_OPEN_MS;
    if (!roomState.buzzer_winner_team_id) return null;
    const ms = roomState.question_paused ? (roomState.paused_remaining_seconds ?? 0) * 1000 : roomState.question_ends_at ? new Date(roomState.question_ends_at).getTime() - Date.now() : null;
    return ms == null ? null : Math.max(0, Math.min(1, ms / Math.max(BUZZ_ANSWER_MS, roundTotal * 1000)));
  }
  let ms;
  if (roomState.question_paused) ms = (roomState.paused_remaining_seconds ?? 0) * 1000;
  else if (roomState.question_ends_at) ms = new Date(roomState.question_ends_at).getTime() - Date.now();
  else return null;
  const total = Math.max(roundTotal, Number(activeQuestion.duration_seconds) || 0) * 1000;
  return total > 0 ? Math.max(0, Math.min(1, ms / total)) : null;
}
let barRaf = 0;
function paintBars() {
  const f = barFrac(), bars = document.querySelectorAll('[data-tbar]>i');
  bars.forEach(i => { i.style.transform = f == null ? '' : `scaleX(${f.toFixed(4)})`; });
  return bars.length > 0 && f != null && f > 0 && !roomState.question_paused && !document.hidden;
}
function barLoop() { barRaf = 0; if (paintBars() && !reducedMotion()) barRaf = requestAnimationFrame(barLoop); }
function kickBars() { if (!barRaf) barLoop(); }
/* Handy: wortlose Rückmeldung. Häkchen = Antwort angekommen; nach der Bewertung grün (richtig) oder orange (nicht richtig) */
const ICON_CHECK = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.6 10.4l3.6 3.6 7.2-7.8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/* Bewertung auf dem Beamer: schlichtes Zeichen im Kreis (Haken, Kreuz oder 0) */
const markHtml = g => `<span class="mark" role="img" aria-label="${g > 0 ? 'Richtig' : g < 0 ? 'Falsch' : 'Keine Punkte'}">${g > 0 ? ICON_CHECK : g < 0 ? ICON_CROSS : '0'}</span>`;
const ICON_CROSS = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.8 5.8l8.4 8.4M14.2 5.8l-8.4 8.4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>';
function myGrade() {
  const g = lastGrade?.rk === activeRoundKey ? lastGrade.delta : mySubmission?.points_awarded ? mySubmission.points_awarded : undefined;
  return g === undefined ? '' : g > 0 ? 'is-good' : 'is-bad';
}
function myDelta() { return lastGrade?.rk === activeRoundKey ? lastGrade.delta : mySubmission?.points_awarded || undefined; }
function receivedMark(cls = myGrade()) {
  const label = cls === 'is-good' ? 'Richtig' : cls === 'is-bad' ? 'Nicht richtig' : 'Antwort angekommen, wartet auf Auflösung';
  const d = cls ? myDelta() : undefined;
  /* Wertung mit Punkten (F20); vor der Wertung ein Hohlkreis statt Haken, damit «angekommen» nicht wie «richtig» aussieht (F21) */
  return `<span class="rcv ${cls || 'is-sent'}" role="img" aria-label="${label}${d ? ', ' + signed(d) + ' Punkte' : ''}">${cls === 'is-bad' ? ICON_CROSS : ICON_CHECK}</span>`;   // Punkte bleiben wortlos (Entscheid: Häkchen und Färbung), nur für Screenreader
}
function mcGrid(mc, { correctLetter = null, chosen = null, buttons = false, dimOthers = false, mark = null } = {}) {
  return `<div class="mc-grid">${mc.options.map((o, i) => {
    const cls = ['mc-opt', mark && chosen === o.letter ? mark : '', correctLetter === o.letter ? 'is-correct' : '', dimOthers && correctLetter && correctLetter !== o.letter && chosen !== o.letter ? 'is-dim' : '', chosen === o.letter ? 'is-chosen' : '', correctLetter && chosen === o.letter && correctLetter !== o.letter ? 'is-wrong' : ''].filter(Boolean).join(' ');
    const inner = `<span class="mc-letter">${o.letter}</span><span>${safe(o.text)}</span>${mark != null && chosen === o.letter ? receivedMark(mark) : ''}`;
    return buttons ? `<button type="button" class="${cls}" data-mc="${o.letter}">${inner}</button>` : `<div class="${cls}">${inner}</div>`;
  }).join('')}</div>`;
}
/* Kategoriefarbe wie im Board (Spalte 1 pink, 2 gelb, 3 grün, 4 blau, dann von vorne) */
const CAT_COLORS = ['var(--pink)', 'var(--yellow)', 'var(--green)', 'var(--blue)', 'var(--cyan)'];
/* Wie im CSS: reihum Pink, Gelb, Grün, Blau; die fünfte Kategorie Cyan, damit nicht zwei pinke nebeneinander stehen */
const defaultCatColor = i => i === 4 ? CAT_COLORS[4] : CAT_COLORS[Math.max(0, i) % 4];
function catColor(catId) {
  const i = boardCategories.findIndex(c => c.id === catId), own = boardCategories[i]?.color || (activeCategory?.id === catId ? activeCategory.color : null);
  return own || defaultCatColor(i);
}
/* Eigene Kategoriefarbe: dunkle Farben bekommen weisse Schrift */
const CAT_PALETTE = [['#ff86c8', 'Pink'], ['#ffd52e', 'Gelb'], ['#6fdc8c', 'Grün'], ['#8fb6ff', 'Blau'], ['#6ee3e8', 'Cyan'], ['#ff9a4d', 'Orange'], ['#c3a3ff', 'Violett'], ['#ff6b6b', 'Rot'], ['#1f2a44', 'Nachtblau'], ['#111111', 'Schwarz']];
function isDarkHex(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return false;
  const n = parseInt(m[1], 16), lin = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); };
  return .2126 * lin(n >> 16) + .7152 * lin((n >> 8) & 255) + .0722 * lin(n & 255) < .22;
}
/* Stil für eine Kategoriefläche: Farbe, bei Bild ein dunkler Verlauf darüber für lesbare Schrift */
function catStyle(c, i) {
  const col = c?.color || defaultCatColor(i), img = c?._imagePreview || c?.image_url;
  const dark = img || isDarkHex(c?.color);
  return { style: `--cat:${col};${img ? `--cat-img:url('${String(img).replace(/'/g, '%27')}');` : ''}`, cls: `${img ? 'has-img' : ''} ${dark ? 'is-dark' : ''}` };
}
function questionBadges(q, { forHost = false } = {}) {
  const chips = [];
  const me = current.mode === 'player' ? getTeam(current.teamId) : null;
  if (me) {   /* Handy: nur Besonderes (Finalrunde, Nachbuzzern) */
    if (isFinalActive()) return '<span class="chip ink">Finalrunde</span>';
    if (isRebound()) return me.id === roomState.active_team_id ? '' : `<span class="chip pink">Nachbuzzern: ±${reboundPoints()} Punkte</span>`;
    return '';
  }
  if (activeCategory?.title) { const col = catColor(activeCategory.id); chips.push(`<span class="chip catchip" style="--cat:${col};${isDarkHex(col) ? 'color:#fff' : ''}">${safe(activeCategory.title)}</span>`); }
  if (isFinalActive()) chips.push(`<span class="chip ink">Finalrunde</span>`);
  else chips.push(`<span class="chip yellow">${q.points} Punkte</span>`);
  if (q.audio_url || q.has_audio) chips.push(`<span class="chip">🎵 Hörfrage</span>`);
  if (current.mode === 'player') return chips.join(' ');
  if (isRebound()) chips.push(`<span class="chip pink">Nachbuzzern: ±${reboundPoints()} Punkte</span>`);
  else chips.push(`<span class="chip">${isChain(q) ? 'Reihum' : typeLabel(q.question_type)}</span>`);
  return chips.join(' ');
}
/* Siegerehrung, vom Host getaktet (Overdrive): Schritt 0 zeigt das leere Podest und die Plätze ab 4,
   dann Platz 3, Platz 2 und mit Trommelwirbel der Sieg; ein gelbes Etikett stempelt den Siegerblock.
   Mit weniger als drei Teams gibt es nur so viele Säulen, zentriert. */
const podiumSlots = () => Math.min(3, sortedTeams().length);
const podiumStep = () => ui.podiumStep ?? 99;
const podiumDone = () => podiumStep() >= podiumSlots();
function podiumHtml() {
  const teams = sortedTeams(); const n = podiumSlots(), top = teams.slice(0, n), restN = Math.max(0, teams.length - 3), step = podiumStep();
  /* Bei Gleichstand zeigt der Block den geteilten Platz (z. B. zweimal 2) */
  const col = place => {
    const t = top[place - 1], at = n - place + 1, shown = step >= at, fresh = step === at && ui.podiumStep != null;
    return `<div class="podium-col p${place} ${shown ? 'is-shown' : 'is-hidden'} ${fresh ? 'is-new' : ''}"><div class="podium-team">${teamBadge(t)}<div class="podium-score">${t.score} Punkte</div></div><div class="podium-block">${rankOf(t.id)}${place === 1 && shown ? '<span class="podium-stamp" aria-hidden="true">Sieg</span>' : ''}</div></div>`;
  };
  const order = n === 3 ? [2, 1, 3] : n === 2 ? [2, 1] : n === 1 ? [1] : [];
  const rest = teams.slice(3).map(t => `<div class="pr-row"><b class="pr-rank">${rankOf(t.id)}.</b>${teamBadge(t)}<span class="score">${t.score}</span></div>`).join('');
  const k = restN <= 0 ? 1 : restN <= 3 ? .85 : restN <= 8 ? .7 : .58;
  return `<div class="podium ${k < .8 ? 'is-dense' : ''}" style="--k:${k};--cols:${n}">${order.map(col).join('')}</div>${rest ? `<div class="podium-rest ${restN > 6 ? 'is-dense' : ''}" style="--n:${restN}">${rest}</div>` : ''}`;
}
function nextPodium() { if (!podiumDone()) setUi({ podiumStep: Math.min(podiumSlots(), (ui.podiumStep ?? 0) + 1) }); }
function rowsForQuestion(q) {
  if (isRebound()) {   /* ausgewähltes Team zuerst, dann alle, die nachgebuzzert haben */
    const ids = [roomState.active_team_id, ...hostSubmissions.filter(s => s.submitted_at || s.points_awarded).map(s => s.team_id), roomState.buzzer_winner_team_id];
    return [...new Set(ids.filter(Boolean))].map(getTeam).filter(Boolean).map(t => ({ team: t, sub: hostSubmissions.find(x => x.team_id === t.id) }));
  }
  if (q.question_type === 'buzzer') { const w = getTeam(roomState.buzzer_winner_team_id); return w ? [{ team: w, sub: hostSubmissions.find(x => x.team_id === w.id) }] : []; }
  if (q.question_type === 'team') { const t = getTeam(roomState.active_team_id); return t ? [{ team: t, sub: hostSubmissions.find(x => x.team_id === t.id) }] : []; }
  return teamsState.map(t => ({ team: t, sub: hostSubmissions.find(x => x.team_id === t.id) }));
}
const answersVisible = (q, rem) => q.question_type !== 'all' || roomState.question_revealed || rem === 0;
function gradeOf(teamId, sub) {
  const g = localGrades[activeRoundKey]?.[teamId];
  if (g !== undefined) return g;
  return sub?.points_awarded ? sub.points_awarded : undefined;
}

/* =========================================================
   Rendering: Host
   ========================================================= */
function renderHost() {
  show('host');
  $('hostCode').textContent = current.code || '----';
  $('hostJoinHost').textContent = joinHost();
  const quizName = ui.quizTitle || quizSets.find(q => q.id === roomState?.quiz_set_id)?.title || (roomState?.quiz_set_id ? 'Quiz' : '');
  $('hostQuizName').textContent = quizName; $('hostQuizName').classList.toggle('hidden', !quizName);
  soundButton('soundToggle', Sfx.enabled, Sfx.enabled ? 'Ton ausschalten' : 'Ton einschalten');
  renderTeamList();
  if (!roomState) return;
  const view = ui.podium ? 'podium' : !roomState.quiz_set_id ? 'lobby' : roomState.active_question_id ? 'question' : ui.final?.stage === 'wager' ? 'final' : 'board';
  const ids = { lobby: 'hostLobby', board: 'hostBoard', question: 'hostQuestion', final: 'hostFinal', podium: 'hostPodium' };
  Object.entries(ids).forEach(([v, id]) => $(id).classList.toggle('hidden', v !== view));
  $('host').classList.toggle('in-lobby', view === 'lobby');
  if (view === 'lobby') renderHostLobby();
  else if (view === 'board') renderHostBoard();
  else if (view === 'question') renderHostQuestion();
  else if (view === 'final') renderHostFinal();
  else renderHostPodium();
}
function renderTeamList() {
  const teams = sortedTeams();
  $('teamCount').textContent = plural(teams.length, 'Team', 'Teams');
  $('openHistory').classList.toggle('hidden', !teams.length);
  /* Teamstände geändert: offenen Verlauf nachladen */
  const sig = teams.map(t => t.id + ':' + t.score).join('|');
  if (sig !== renderTeamList.sig) { renderTeamList.sig = sig; if (historyOpen()) loadHistory(); else historyLog = null; }
  const q = activeQuestion, turnId = q && roomState?.active_question_id === q.id && qType(q) === 'team' ? roomState.active_team_id : null;
  $('hostTeams').classList.toggle('is-dense', teams.length > 8);
  setHtml('hostTeams', teams.length ? teams.map(t => `<div class="teamrow${t.id === turnId ? ' is-turn' : ''}"${t.id === turnId ? ' aria-current="true" title="Ist an der Reihe"' : ''}><span class="rank">${rankOf(t.id)}.</span><button type="button" class="tr-name" data-team-menu="${t.id}" aria-haspopup="menu" aria-expanded="false" aria-label="${safe(t.name)}: Umbenennen oder Entfernen">${teamBadge(t)}</button><span class="score">${t.score}</span><span class="score-actions"><button class="btn ghost smallbtn" onclick="manualAward('${t.id}',-100)" aria-label="${safe(t.name)}: 100 Punkte abziehen">−100</button><button class="btn ghost smallbtn" onclick="manualAward('${t.id}',100)" aria-label="${safe(t.name)}: 100 Punkte geben">+100</button></span></div>`).join('') : '<p class="muted small">Noch keine Teams.</p>');
}
const setLobbyQr = on => setUi({ lobbyQr: !!on });
function joinPanelHtml() {
  /* Der Beamer zeigt zuerst «Herzlich willkommen». Nach der Auslosung erscheint der QR-Code von selbst. */
  const drawn = drawnState.length, qrOn = drawn || ui.lobbyQr, fixed = drawPrefs().mode !== 'draw';
  const beamer = drawn ? 'Beamer zeigt den QR-Code und die ausgelosten Teams.' : qrOn ? 'Beamer zeigt den QR-Code.' : fixed ? 'Beamer zeigt «Herzlich willkommen».' : 'Beamer zeigt «Herzlich willkommen», nach der Auslosung den QR-Code.';
  const toggle = drawn ? '' : ui.lobbyQr ? `<button class="btn secondary" onclick="setLobbyQr(false)">Willkommen zeigen</button>` : `<button class="btn secondary" onclick="setLobbyQr(true)">QR-Code zeigen</button>`;
  return `<div class="card join-panel">
    <div class="eyebrow"><span class="step-no">1</span>Teams beitreten lassen${teamsState.length ? ` <span class="step-state">${plural(teamsState.length, 'Team', 'Teams')} dabei</span>` : ''}</div>
    <div class="join-panel-body">
      <div class="qr-box">${qrSvg(joinUrl())}</div>
      <div><div class="join-url">${safe(joinHost())}/<wbr>${safe(current.code)}</div><p class="join-beamer muted">${beamer}</p></div>
    </div>
    <div class="toolbar" style="margin-top:var(--space-4)">${toggle}<button class="btn ghost" onclick="copyJoinLink()">Link kopieren</button></div>
  </div>`;
}
/* Aus der Quizübersicht «Spielen» (F33): Raum eröffnen, das gewählte Quiz steht in der Lobby zuoberst */
let preferQuiz = null;
const preferredFirst = list => preferQuiz ? [...list].sort((a, b) => (b.id === preferQuiz) - (a.id === preferQuiz)) : list;
async function playQuiz(id) {
  preferQuiz = id; closeBuilder();
  if (current.mode === 'host' && current.roomId) { viewCache.hostLobby = null; render(); return; }
  await createRoom();
}
function renderHostLobby() {
  const list = quizSets.length
    ? `<div class="quiz-list">${preferredFirst(quizSets).map((q, i) => `<div class="quiz-row${preferQuiz === q.id ? ' is-preferred' : ''}"><strong>${safe(q.title)}</strong><button class="btn ${!preferQuiz || preferQuiz === q.id ? 'yellow' : 'secondary'} smallbtn" onclick="selectQuiz('${q.id}')">Dieses Quiz spielen</button></div>`).join('')}</div>`
    : `<div class="empty-state"><p><strong>Noch kein Quiz gespeichert.</strong></p></div>`;
  setHtml('hostLobby', `<div class="lobby-grid">${joinPanelHtml()}
    <div class="card"><div class="eyebrow"><span class="step-no">3</span>Quiz wählen und starten</div>${list}
      <div class="toolbar" style="margin-top:var(--space-4)"><button class="btn secondary" onclick="openBuilder('host')">Neues Quiz erstellen</button><button class="btn ghost" onclick="openGuide()">Spielanleitung</button></div>
    </div><div class="card teams-card" id="teamsCard"></div></div>`);
  renderTeamsCard();
  if (authUser && !renderHostLobby.loaded) { renderHostLobby.loaded = true; loadQuizSets().then(() => render()).catch(e => setMsg('hostError', errText(e))); }
}
function boardGridHtml({ interactive }) {
  if (!boardCategories.length) return '<div class="card"><p class="muted">Dieses Quiz hat noch keine Kategorien.</p></div>';
  /* Alle Kacheln gleich gross: ein gemeinsames Raster (Subgrid) für Kopf und Fragen aller Kategorien */
  const rows = Math.max(1, ...boardCategories.map(c => boardQuestions.filter(q => q.category_id === c.id).length));
  return `<div class="board-wrap"><div class="board" style="--rows:${rows}">${boardCategories.map(c => {
    const qs = boardQuestions.filter(q => q.category_id === c.id).sort((a, b) => a.position - b.position);
    const ctype = categoryType(qs);
    const cs = catStyle(c, boardCategories.indexOf(c));
    return `<div class="category-col"><div class="category-title ${cs.cls}" style="${cs.style}" title="${safe(c.title)}"><span class="ct-text">${safe(c.title)}</span></div>${qs.map(q => {
      const used = usedQuestionIds.has(q.id), empty = !hasContent(q);
      if (!interactive) return `<div class="qcell ${used ? 'used' : ''}">${used ? '' : q.points}</div>`;
      const tags = [q.question_type !== ctype && !isChain(q) ? typeLabel(q.question_type) : '', parseMC(q.prompt) ? 'Multiple Choice' : '', parseEstimate(q.prompt) ? 'Schätzfrage' : '', parseList(q.prompt) ? 'Aufzählen' : '', isChain(q) ? 'Reihum' : '', colorTaskOf(q) ? 'Farbe' : '', outlineCodeOf(q.image_url) || isOwnOutline(q) ? 'Umriss' : '', isAngle(q) ? 'Winkel' : '', isPin(q) ? 'Karte' : '', isCompass(q) ? 'Kompass' : '', isTempo(q) ? 'Tempo' : q.audio_url ? 'Audio' : ''].filter(Boolean).join(', ');
      return `<button class="qcell ${used ? 'used' : ''} ${empty ? 'empty' : ''}" onclick="chooseQuestion('${q.id}')" aria-label="${safe(c.title)} ${q.points} Punkte${used ? ', gespielt' : ''}"${used ? ' title="Gespielt. Klicken, um die Frage nochmals zu öffnen."' : ''}>${empty ? 'Noch leer' : q.points}${tags ? `<span class="type-dot">${tags}</span>` : ''}</button>`;
    }).join('')}</div>`;
  }).join('')}</div></div>`;
}
function renderHostBoard() {
  const strip = ui.ranking ? `<div class="leaderboard-strip">${sortedTeams().map(t => `<div class="leader-chip"><strong>${rankOf(t.id)}. ${safe(teamLabel(t))}</strong> ${t.score}</div>`).join('')}</div>` : '';
  setHtml('hostBoard', `<div class="section-title board-tools">
      <div class="toolbar">
        <button class="btn smallbtn ${ui.ranking ? 'is-on' : ''}" onclick="toggleRanking()">${ui.ranking ? 'Rangliste ausblenden' : 'Rangliste zeigen'}</button>
        <button class="btn secondary smallbtn" onclick="openFinalPicker()">Finalrunde</button>
        <button class="btn ghost smallbtn end-game" onclick="showPodium()">Spiel beenden</button>
      </div>
    </div>${strip}${boardGridHtml({ interactive: true })}
`);
}
function renderHostQuestion() {
  const q = activeQuestion; if (!q) { setHtml('hostQuestion', '<div class="card"><p>Frage wird geladen …</p></div>'); return; }
  if (isChain(q) && !introPending(q)) { setHtml('hostQuestion', hostChainHtml(q)); if (ui.chain?.qid === q.id && !ui.chain.over && !chainTimer) runChainClock(); return; }
  const mc = parseMC(q.prompt), rem = remainingSeconds(), winner = getTeam(roomState.buzzer_winner_team_id), ct = colorTaskOf(q);
  const tp = isTempo(q), tStage = tp ? (tempoOpen(q) ? 'open' : tempoExplain(q) ? 'explain' : 'listen') : null;
  const correct = hostQuestionDetails?.correct_answer || '';
  const rows = rowsForQuestion(q), visible = answersVisible(q, rem);
  const sugg = visible ? suggestionsFor(q, correct, rows) : {};
  const submittedCount = rows.filter(r => r.sub?.submitted_at).length;
  let status = '';
  const closedLabel = roomState.buzzer_opened_at ? 'Niemand hat gebuzzert' : 'Buzzer gesperrt';
  if (isRebound()) status = winner ? '' : roomState.buzz_first_at ? 'Buzz. Das schnellste Team wird ermittelt' : buzzOpenNow() ? 'Nachbuzzern für halbe Punkte, 10 Sekunden' : closedLabel;
  else if (q.question_type === 'all') status = `${submittedCount} von ${teamsState.length} haben geantwortet`;
  else if (q.question_type === 'buzzer' && !winner) status = roomState.buzz_first_at ? 'Buzz. Das schnellste Team wird ermittelt' : buzzOpenNow() ? 'Buzzer offen, 10 Sekunden' : closedLabel;
  if (!winner && tStage === 'listen') status = 'Nach dem Song erscheint die Aufgabe';
  else if (!winner && tStage === 'explain') status = 'Die Teams lesen die Aufgabe';
  else if (!tp && heldForAudio(q) && ui.audioGo !== q.id && roomState.question_paused) status = 'Der Timer startet, wenn das Audio einmal ganz gelaufen ist';
  if (introPending(q) && !winner) status = isPhotoPin(q) ? 'Die Teams sehen nur das Bild. Mit «Timer starten» erscheint die Karte.' : 'Die Teams lesen die Aufgabe. Starte, wenn alle bereit sind.';

  /* Antworten als kompakte Kacheln: Team, Antwort, Vorschlag, Wertung */
  const lq = parseList(q.prompt);
  const subsHtml = rows.map(({ team, sub }) => {
    const submitted = !!sub?.submitted_at, pts = pointsFor(team.id, sub), g = gradeOf(team.id, sub), s = sugg[team.id];
    const wager = isFinalActive() ? (parseWager(sub?.answer_text).wager ?? hostWagers[team.id]) : null;
    /* Wer gebuzzert hat, tippt die Antwort immer ein. Kommt in den 10 Sekunden nichts,
       kann der Host trotzdem «falsch» geben. */
    const noAnswer = !submitted && qType(q) === 'buzzer' && roomState.buzzer_winner_team_id === team.id && rem === 0 && answerClosed();
    const shown = (submitted && visible) || noAnswer;
    const lr = lq && ui.list?.qid === q.id ? ui.list.res[team.id] : null;
    const ans = noAnswer ? `<div class="submission-answer"><span class="muted">Keine Antwort</span></div>` : shown ? `<div class="submission-answer">${lq ? (lr ? listChips(lr, { teamId: team.id }) : '<span class="muted">Wird ausgewertet …</span>') : ct ? hexChip(answerOnly(sub.answer_text).trim()) : isCompass(q) ? `<span class="a">${(n => n == null ? '(leer)' : fmtHeading(n))(parseNumber(answerOnly(sub.answer_text)))}</span>` : isAngle(q) ? `<span class="a">${(n => n == null ? '(leer)' : fmtDeg(n))(parseNumber(answerOnly(sub.answer_text)))}</span>` : isPin(q) ? `<span class="a">${parseGeo(answerOnly(sub.answer_text)) ? 'Pin gesetzt' : '(leer)'}</span>` : `<span class="a">${safe(answerWithUnit(q, answerOnly(sub.answer_text)) || '(leer)')}</span>`}${s ? `<span class="sug ${s.kind}">${s.label}</span>` : ''}${wager != null ? `<span class="sug">Einsatz ${wager}</span>` : ''}</div>
` : '';
    const grade = shown ? `<div class="grade" role="group" aria-label="Wertung für ${safe(teamLabel(team))}">
        <button class="btn green smallbtn ${g === pts && g !== 0 ? 'is-chosen' : ''}" onclick="gradeSubmission('${team.id}',${pts})" aria-label="Richtig, ${signed(pts)} Punkte" title="Richtig">${signed(pts)}</button>
        <button class="btn ghost smallbtn ${g === 0 ? 'is-chosen' : ''}" onclick="gradeSubmission('${team.id}',0)" aria-label="Keine Punkte" title="Keine Punkte">0</button>
        ${noMinus(q) ? '' : `<button class="btn red smallbtn ${g === -penaltyFor(team.id, sub) && g !== 0 ? 'is-chosen' : ''}" onclick="gradeSubmission('${team.id}',${-penaltyFor(team.id, sub)})" aria-label="Falsch, ${signed(-penaltyFor(team.id, sub))} Punkte" title="Falsch">${signed(-penaltyFor(team.id, sub))}</button>`}
      </div>` : '';
    const state = shown ? '' : `<span class="sub-state ${submitted ? 'ok' : ''}">${submitted ? '✓' : 'wartet'}</span>`;
    return `<div class="submission ${shown ? '' : 'is-mini'} ${s && visible ? 'sug-' + s.kind : ''} ${g > 0 ? 'is-good' : g < 0 ? 'is-bad' : ''}"><div class="submission-head">${teamBadge(team)}${state}</div>${ans}${grade}</div>`;
  }).join('');

  const tools = [];
  if (tStage === 'listen' && !winner) tools.push(`<button class="btn secondary" onclick="advanceTempo()">Aufgabe zeigen</button>`);
  if (tStage === 'explain' && !winner) tools.push(`<button class="btn primary" onclick="advanceTempo()">Timer starten</button>`);
  if (introPending(q)) tools.unshift(`<button class="btn primary" onclick="startIntro()">${isPhotoPin(q) ? 'Timer starten' : 'Aufgabe starten'}</button>`);
  if (q.question_type === 'team' && !roomState.rebound && teamsState.length > 1) {
    const sel = roomState.active_team_id, sub = hostSubmissions.find(x => x.team_id === sel), g = gradeOf(sel, sub);
    if (!(g > 0) && (sub?.submitted_at || rem === 0)) tools.push(`<button class="btn primary" onclick="openRebound()">Falsch ${signed(-penaltyFor(sel))}, Nachbuzzern öffnen</button>`);
  }
  if (qType(q) === 'buzzer' && !winner) tools.push(buzzOpenNow() ? `<button class="btn secondary" onclick="closeBuzzer()">Buzzer sperren</button>` : `<button class="btn ${roomState.buzzer_opened_at ? 'secondary' : 'primary'}" onclick="reopenBuzzer()">Buzzer neu freigeben (10 Sek.)</button>`);
  if (qType(q) === 'buzzer' && winner) tools.push(`<button class="btn secondary" onclick="wrongAndReopen('${winner.id}',${penaltyFor(winner.id)})">Falsch ${signed(-penaltyFor(winner.id))} und neu buzzern</button>`);
  if (q.question_type === 'all' && !roomState.question_revealed && rem !== 0 && submittedCount) tools.push(`<button class="btn secondary" onclick="revealAnswers()">Antworten jetzt aufdecken</button>`);
  const toApply = Object.entries(sugg).filter(([tid, s]) => ['match', 'nearest', 'close'].includes(s.kind) && gradeOf(tid, hostSubmissions.find(x => x.team_id === tid)) === undefined);
  const mcAuto = (mc || ct || tp || ((parseEstimate(q.prompt) || parseList(q.prompt)) && qType(q) === 'all')) && Object.keys(sugg).length && Object.entries(sugg).some(([tid]) => gradeOf(tid, hostSubmissions.find(x => x.team_id === tid)) === undefined);
  if (mcAuto) tools.push(`<button class="btn green" onclick="applySuggestions(true)">Automatisch bewerten</button>`);
  else if (toApply.length) tools.push(`<button class="btn green" onclick="applySuggestions(false)">Vorschläge übernehmen (${toApply.length}× richtig)</button>`);
  const timerActive = (qType(q) !== 'buzzer' || winner) && rem != null && rem > 0 && !roomState.question_revealed && tStage !== 'listen' && tStage !== 'explain';
  if (timerActive && !introPending(q)) { tools.push(`<button class="btn ghost" onclick="togglePause()">${roomState.question_paused ? 'Timer fortsetzen' : 'Timer pausieren'}</button>`); tools.push(`<button class="btn ghost" onclick="addTime(10)">+10 Sek.</button>`); }
  const solShown = ui.solution?.qid === q.id;
  if (hasSolution(q, correct)) tools.push(`<button class="btn ${solShown ? 'is-on' : 'secondary'}" onclick="toggleSolution()">${solShown ? (lq ? 'Ergebnisse verbergen' : 'Lösung verbergen') : (lq ? 'Ergebnisse allen zeigen' : 'Lösung allen zeigen')}</button>`);
  /* Solange bewertet werden muss, ist «Zurück zum Board» nur ein Nebenknopf */
  const openGrades = rows.filter(({ team, sub }) => sub?.submitted_at && visible && gradeOf(team.id, sub) === undefined).length;
  /* «Alle antworten»: Stehen die Gewinner fest, bekommen die übrigen mit einem Klick 0 Punkte */
  if (noMinus(q) && openGrades && rows.some(({ team, sub }) => gradeOf(team.id, sub) > 0)) tools.push(`<button class="btn secondary" onclick="zeroRest()">Übrige mit 0 bewerten</button>`);
  tools.push(isFinalActive() ? `<button class="btn primary" onclick="finishToPodium()">Zur Siegerehrung</button><button class="btn ghost" onclick="backToBoard()">Zurück zum Board</button>` : `<button class="btn ${openGrades ? 'secondary' : 'primary'}" onclick="backToBoard()">Zurück zum Board</button>`);

  const revealedHost = visible && rows.some(r => r.sub?.submitted_at);
  /* Kompass zu einem Ort: Die Richtung hängt vom Spielort ab */
  const needVenue = isCompass(q) && compassNeedsVenue(correct);
  if (needVenue && !ui.venue && !venueTried) { venueTried = true; locateVenue(true); }
  const venueNote = needVenue ? `<div class="venue-note ${ui.venue ? '' : 'is-missing'}">${ui.venue
    ? `<span>Spielort: ${safe(ui.venue.label || 'Standort dieses Geräts')}</span><button class="linkbtn" onclick="pickVenue()">Ändern</button>`
    : `<span>Für diese Frage braucht MOQUIZ den Spielort, um die Richtung zu berechnen.</span><button class="btn smallbtn" onclick="locateVenue()">Standort verwenden</button><button class="btn ghost smallbtn" onclick="pickVenue()">Auf der Karte wählen</button>`}</div>` : '';
  setHtml('hostQuestion', `<div class="question-stage ${isFinalActive() ? 'is-final' : ''} ${revealedHost ? 'is-revealed' : ''}" style="--n:${rows.length}">
    <div class="question-meta"><div class="chips">${questionBadges(q, { forHost: true })}</div>${timerBlock('inline')}</div>
    <div class="question-prompt">${safe(promptText(q))}</div>
    ${q.audio_url ? hostAudioBar() : ''}
    ${ct ? `<div class="question-image-wrap color-wrap">${tintHtml(ct, null, 'q-tint')}</div>` : q.image_url ? `<div class="question-image-wrap"><div class="img-frame"><img class="question-image" src="${safe(q.image_url)}" alt="Bild zur Frage">${outlineRevealHtml(q)}${captionHtml(q)}</div></div>` : ''}
    ${mc ? mcGrid(mc, { correctLetter: mcLetter(correct) }) : ''}
    ${winner ? `<div class="winner">Zuerst gebuzzert: ${teamBadge(winner)} Antwortet jetzt.</div>` : status ? `<div class="status-line">${status}</div>` : ''}
    ${venueNote}
    <div class="solution is-top"><strong>Lösung${solShown ? ' (wird gezeigt)' : ''}</strong>${ct ? `<div class="color-sol">${q.image_url ? `<img src="${safe(q.image_url)}" alt="Original">` : ''}${hexChip(correct)}</div>` : `<span>${isChain(q) ? safe(listSourceLabel(correct) || `Eigene Liste mit ${listEntries(correct).length} ${listEntries(correct).length === 1 ? 'Begriff' : 'Begriffen'}`) : lq ? safe(listSourceLabel(correct) || `Eigene Liste mit ${plural(listEntries(correct).length, 'Antwort', 'Antworten')}: ${listEntries(correct).slice(0, 12).map(l => l.split('/')[0].trim()).join(', ')}${listEntries(correct).length > 12 ? ' …' : ''}`) : correct.trim() ? safe(answerWithUnit(q, correct)) : '<em class="muted">Keine Lösung hinterlegt, du bewertest selbst.</em>'}</span>`}</div>
    ${subsHtml ? `<div class="submission-list">${subsHtml}</div>` : ''}
    <div class="question-controls">
      <div class="toolbar">${tools.join('')}</div>
    </div>
  </div>`);
}
/* Spielort für Kompassfragen: zuerst der Standort des Host-Geräts, sonst auf der Karte gewählt */
let venueTried = false;
function locateVenue(silent = false) {
  if (!navigator.geolocation) { if (!silent) toast('Dieser Browser kennt keinen Standort. Wähle den Spielort auf der Karte.'); return; }
  navigator.geolocation.getCurrentPosition(
    p => setUi({ venue: { lat: +p.coords.latitude.toFixed(5), lon: +p.coords.longitude.toFixed(5), label: 'Standort dieses Geräts' } }),
    () => { if (!silent) toast('Kein Standort erhalten. Wähle den Spielort auf der Karte.'); else render(); },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 30 * 60 * 1000 });
}
function pickVenue() {
  let el = $('venueModal');
  if (!el) { el = document.createElement('div'); el.id = 'venueModal'; el.className = 'modal'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'venueTitle'); document.body.appendChild(el); }
  let pick = ui.venue ? { lat: ui.venue.lat, lon: ui.venue.lon } : null;
  el.classList.remove('hidden');
  el.innerHTML = `<div class="modal-card venue-card"><div class="section-title"><h3 id="venueTitle">Spielort wählen</h3></div>
    <p class="field-help" style="margin-top:0">Tippe auf der Karte an, wo ihr spielt. Von hier aus rechnet MOQUIZ die Richtungen.</p>
    <div class="pin-map is-zoomable" id="venueWrap">${mapSvg('', { attrs: 'id="venueSvg"', map: 'schweiz' })}${mapZoomButtons(false)}${mapCredit('schweiz')}</div>
    <div class="dlg-actions"><button class="btn ghost" id="venueCancel" type="button">Abbrechen</button><button class="btn primary" id="venueOk" type="button" ${pick ? '' : 'disabled'}>Übernehmen</button></div></div>`;
  const svg = $('venueSvg'), M = MAPS.schweiz;
  const redraw = v => { svg.querySelector('.map-pin')?.remove(); if (pick) svg.insertAdjacentHTML('beforeend', pinMarker(pick.lat, pick.lon, { cls: 'is-solution', size: 1.2 * viewScale(v, 'schweiz'), map: 'schweiz' })); };
  const place = p => { const g = mapToGeo(Math.max(0, Math.min(M.w, p.x)), Math.max(0, Math.min(M.h, p.y)), M); pick = { lat: +g.lat.toFixed(5), lon: +g.lon.toFixed(5) }; redraw(ctl.view); $('venueOk').disabled = false; };
  const ctl = attachMapZoom(svg, { onTap: place, onPinDrag: place, pinSel: '.map-pin', getPin: () => pick ? geoToMap(pick.lat, pick.lon, M) : null, onView: v => { redraw(v); syncZoomButtons($('venueWrap'), v, M); } });
  bindZoomButtons($('venueWrap'), ctl); redraw(ctl.view);
  const close = () => el.classList.add('hidden');
  $('venueCancel').onclick = close;
  $('venueOk').onclick = () => { if (!pick) return; setUi({ venue: { ...pick, label: 'auf der Karte gewählt' } }); close(); };
  setTimeout(() => $('venueOk').focus(), 30);
}
function hostAudioBar() {
  const here = audioHere(), playing = here ? audioPlaying() : remoteAudioPlaying;
  return `<div class="audio-bar"><span>Hörfrage</span>
    <button class="btn smallbtn ${playing ? 'is-on' : ''}" onclick="hostAudio('toggle')">${playing ? 'Pause' : 'Abspielen'}</button>
    <button class="btn smallbtn" onclick="hostAudio('restart')">Von vorne</button></div>`;
}
function renderHostFinal() {
  const f = ui.final; const teams = sortedTeams(); const ready = new Set(f.ready || []);
  setHtml('hostFinal', `<div class="question-stage is-final">
    <div class="question-meta"><div class="chips"><span class="chip ink">Finalrunde</span><span class="chip">${safe(f.category || '')}</span></div></div>
    <div class="question-prompt" style="margin-top:var(--space-5)">Kategorie: ${safe(f.category || '')}</div>
    <p class="center">Die Teams setzen jetzt auf dem Handy ihren Einsatz. Danach startest du die Frage. ${ready.size} von ${teams.length} sind bereit.</p>
    <div class="wager-list">${teams.map(t => `<div class="wager-row">${teamBadge(t)}<span class="small"><b>${t.score}</b> Punkte · ${ready.has(t.id) ? `Einsatz <b>${hostWagers[t.id] ?? 0}</b>` : 'setzt noch …'}</span></div>`).join('')}</div>
    <div class="question-controls"><div class="toolbar"><button class="btn primary" onclick="startFinalQuestion()">Frage starten</button><button class="btn ghost" onclick="cancelFinal()">Abbrechen</button></div></div>
  </div>`);
}
function renderHostPodium() {
  if (ui.recap) {
    setHtml('hostPodium', `<div class="card"><h2 class="center">Rückblick</h2>${recapHtml({ forScreen: false })}
      <div class="toolbar" style="justify-content:center;margin-top:var(--space-5)"><button class="btn" onclick="hideRecap()">Zurück zur Siegerehrung</button><button class="btn red" onclick="leaveHostConfirm()">Raum schliessen</button></div></div>`);
    return;
  }
  const placeLeft = podiumSlots() - (ui.podiumStep ?? 99), nextLabel = placeLeft === 1 ? 'Sieg auflösen' : `Platz ${placeLeft} zeigen`;
  setHtml('hostPodium', `<div class="card"><h2 class="center">Siegerehrung</h2>${podiumHtml()}
    <div class="toolbar" style="justify-content:center;margin-top:var(--space-5)">${podiumDone() ? '<button class="btn primary" onclick="showRecap()">Rückblick zeigen</button>' : `<button class="btn yellow" id="podiumNext" onclick="nextPodium()">${nextLabel}</button>`}<button class="btn" onclick="hidePodium()">Zurück zum Spiel</button><button class="btn red" onclick="leaveHostConfirm()">Raum schliessen</button></div></div>`);
}

/* Rückblick: Punkteverlauf und Auszeichnungen (vom Host berechnet und an alle verteilt) */
const LINE_COLORS = ['#d63fa5', '#2f9a4a', '#5b63e0', '#e2552a', '#1f9e96', '#b08800', '#8a4fd1', '#555', '#c2185b', '#2e7dd7', '#7a8f00', '#a0522d'];
const lineDash = i => i >= LINE_COLORS.length ? ' stroke-dasharray="10 7"' : '';
function buildRecap(stats) {
  const teams = sortedTeams(), qs = [...(stats.questions || [])].sort((a, b) => String(a.used_at).localeCompare(String(b.used_at))), res = stats.results || [];
  const get = (tid, qid) => res.find(r => r.team_id === tid && r.question_id === qid);
  /* Manuell vergebene Punkte (±100) zwischen den Fragen einordnen */
  const starts = qs.map(q => Date.parse(q.used_at) || 0), manual = storageJson(awardsKey(), []) || [];
  const slot = t => { let k = 0; while (k < starts.length && starts[k] <= t) k++; return k; };
  const series = teams.map(t => {
    const extra = Array(qs.length + 1).fill(0);
    manual.filter(a => a.teamId === t.id).forEach(a => { extra[slot(a.t)] += Number(a.delta) || 0; });
    let s = extra[0]; const pts = [s];
    qs.forEach((q, k) => { s += (get(t.id, q.id)?.points_awarded || 0) + extra[k + 1]; pts.push(s); });
    if (s !== t.score) pts.push(t.score);
    return { id: t.id, pts };
  });
  const len = Math.max(1, ...series.map(x => x.pts.length));
  series.forEach(x => { while (x.pts.length < len) x.pts.push(x.pts[x.pts.length - 1]); });
  const correct = {}; teams.forEach(t => { correct[t.id] = res.filter(r => r.team_id === t.id && r.points_awarded > 0).length; });
  const awards = [];
  const maxC = Math.max(0, ...Object.values(correct));
  if (maxC > 0) awards.push({ icon: '🎯', title: 'Meiste richtige Antworten', teams: teams.filter(t => correct[t.id] === maxC).map(t => t.id), detail: plural(maxC, 'richtige Antwort', 'richtige Antworten') });
  const bz = (stats.buzzes || []).filter(b => b.ms > 0).sort((a, b) => a.ms - b.ms)[0];
  if (bz) awards.push({ icon: '⚡', title: 'Schnellster Buzzer', teams: [bz.team_id], detail: (bz.ms / 1000).toFixed(1).replace('.', ',') + ' Sekunden nach dem Start' });
  const big = res.filter(r => r.points_awarded > 0).sort((a, b) => b.points_awarded - a.points_awarded)[0];
  if (big) { const q = qs.find(x => x.id === big.question_id); awards.push({ icon: '🚀', title: 'Grösster Sprung', teams: [big.team_id], detail: '+' + big.points_awarded + ' Punkte' + (q ? ' in ' + q.category : '') }); }
  return { series, correct, awards, n: qs.length };
}
function recapChart(r, big) {
  const W = 800, H = big ? 380 : 300, px = 44, py = 26;
  const all = r.series.flatMap(s => s.pts), min = Math.min(0, ...all), max = Math.max(1, ...all);
  const len = r.series[0]?.pts.length || 1;
  const x = i => px + (W - px - 16) * (len <= 1 ? 0 : i / (len - 1));
  const y = v => H - py - (H - 2 * py) * (v - min) / ((max - min) || 1);
  const grid = [min, 0, max].filter((v, i, a) => a.indexOf(v) === i).map(v => `<line x1="${px}" x2="${W - 16}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#111" stroke-opacity="${v === 0 ? .35 : .12}" ${v === 0 ? '' : 'stroke-dasharray="4 5"'}/><text x="${px - 8}" y="${(y(v) + 5).toFixed(1)}" text-anchor="end" font-size="14" fill="#6b645a">${v}</text>`).join('');
  const lines = r.series.map((s, i) => `<polyline fill="none" stroke="${LINE_COLORS[i % LINE_COLORS.length]}"${lineDash(i)} stroke-width="${big ? 5 : 4}" stroke-linejoin="round" stroke-linecap="round" points="${s.pts.map((v, k) => x(k).toFixed(1) + ',' + y(v).toFixed(1)).join(' ')}"/>`).join('');
  return `<svg class="recap-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Punkteverlauf aller Teams">${grid}${lines}</svg>`;
}
function awardHtml(a) {
  return `<div class="award"><div class="award-icon" aria-hidden="true">${a.icon}</div><div><div class="award-title">${safe(a.title)}</div><div class="award-teams">${a.teams.map(id => teamBadge(getTeam(id))).join(' ')}</div><div class="small muted">${safe(a.detail)}</div></div></div>`;
}
function recapHtml({ forScreen }) {
  const r = ui.recap;
  const legend = r.series.map((s, i) => `<span class="legend-item"><i style="background:${LINE_COLORS[i % LINE_COLORS.length]}"></i>${teamBadge(getTeam(s.id))}<b>${getTeam(s.id)?.score ?? ''}</b></span>`).join('');
  return `<div class="recap ${forScreen ? 'is-screen' : ''} ${r.series.length > 8 ? 'is-dense' : ''}">
    <div class="recap-chart-wrap"><h3>Punkteverlauf über ${plural(r.n, 'Frage', 'Fragen')}</h3>${recapChart(r, forScreen)}<div class="legend">${legend}</div></div>
    <div class="awards">${r.awards.map(awardHtml).join('') || '<p class="muted">Für Auszeichnungen wurden noch zu wenige Fragen gespielt.</p>'}</div>
  </div>`;
}

/* =========================================================
   Rendering: Beamer
   ========================================================= */
/* Lautsprecher unten rechts: durchgestrichen, wenn kein Ton läuft */
const SOUND_WAVES = '<path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.2a8 8 0 0 1 0 11.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
function soundButton(id, on, label) {
  const b = $(id); if (!b) return;
  if (b.dataset.on !== String(on)) {
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 9.2h3.8L12 5.3v13.4l-4.7-3.9H3.5z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>${SOUND_WAVES}${on ? '' : '<path d="M3 3.5l17.5 17.5" stroke="#fff" stroke-width="5.5" stroke-linecap="round"/><path d="M3 3.5l17.5 17.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'}</svg>`;
    b.dataset.on = String(on);
  }
  b.setAttribute('aria-label', label); b.title = label;
}
function screenMessage(text) { return `<div class="scr-msg">${safe(text)}</div>`; }
function joinMiniHtml() { return `<div class="scr-joinmini">${qrSvg(joinUrl())}<div>Mitspielen auf<br><b>${safe(joinHost())}/${safe(current.code)}</b></div></div>`; }
function renderScreen() {
  show('screen');
  soundButton('scrSound', Sfx.enabled && Sfx.running, !Sfx.enabled ? 'Ton einschalten' : Sfx.running ? 'Ton ausschalten' : 'Ton aktivieren');
  $('scrTools').classList.toggle('attn', Sfx.enabled && !Sfx.running);
  let html;
  if (!roomState) html = screenMessage('Verbinde …');
  else if (ui.podium) html = ui.recap ? `<div class="scr-big-center" style="justify-content:flex-start"><h1 style="margin-top:calc(var(--space-2) * var(--beamer-scale))">Rückblick</h1>${recapHtml({ forScreen: true })}</div>` : screenPodium();
  else if (!roomState.quiz_set_id || ui.showJoin) html = screenLobby();
  else if (roomState.active_question_id && activeQuestion) html = screenQuestion();
  else if (ui.final?.stage === 'wager') html = screenFinalWager();
  else html = screenBoard();
  setHtml('screenBody', html, { morph: true });
  updateTimers(); updateChainClocks();   // Uhren und Zeitbalken sofort wieder setzen, nicht erst beim nächsten Tick
  zoomMapsToFit($('screenBody'));
  if (drawShow && roomState && !((!roomState.quiz_set_id || ui.showJoin) && drawnState.length && !ui.podium)) stopDrawShow();
}
/* Beamer beim Eröffnen: zuerst nur «Herzlich willkommen». Der QR-Code erscheint erst, wenn der Host
   ihn zeigt oder nach der Auslosung (dann mit den ausgelosten Teams), damit niemand zu früh beitritt. */
function screenWelcome() {
  return `<div class="scr-welcome">
    <img class="scr-welcome-logo" src="/brand/moquiz-logo.svg" alt="MOQUIZ" width="489" height="181">
    <h1>Herzlich willkommen</h1>
    <p class="sub">${ui.quizTitle ? safe(ui.quizTitle) : 'Gleich geht es los.'}</p>
  </div>
  ${document.fullscreenElement ? '' : '<p class="scr-hint">Zieh dieses Fenster auf den Projektor und drück F für Vollbild.</p>'}`;
}
function screenLobby() {
  const teams = teamsState;
  if (drawnState.length) return screenDrawLobby();
  if (!ui.lobbyQr && !ui.showJoin) return screenWelcome();
  const size = teams.length > 14 ? 'is-lots' : teams.length > 6 ? 'is-many' : '';
  return `<div class="scr-head"><div class="scr-brand"><img src="/brand/moquiz-logo.svg" alt="MOQUIZ" width="489" height="181"></div><div class="scr-title">${safe(ui.quizTitle || '')}</div></div>
  <div class="scr-lobby ${size}">
    <div>
      <h1>Mitspielen</h1>
      <div class="scr-url"><span class="scr-host">${safe(joinHost())}/</span><wbr>${safe(current.code)}</div>
    </div>
    <div class="scr-qr">${qrSvg(joinUrl())}</div>
  </div>
  <div class="scr-teams"><div class="scr-count">${teams.length ? plural(teams.length, 'Team ist', 'Teams sind') + ' dabei' : 'Noch keine Teams. Code eingeben oder QR-Code scannen.'}</div>
  <div class="chips">${teams.map(t => `<span class="tchip">${teamBadge(t)}</span>`).join('')}</div></div>
  ${document.fullscreenElement ? '' : '<p class="scr-hint">Zieh dieses Fenster auf den Projektor und drück F für Vollbild.</p>'}`;
}
function screenBoard() {
  const rank = ui.ranking ? screenRanking() : '';
  return `<div class="scr-head"><div><div class="scr-brand"><img src="/brand/moquiz-logo.svg" alt="MOQUIZ" width="489" height="181"></div><div class="scr-title">${safe(ui.quizTitle || '')}</div></div>${joinMiniHtml()}</div>${boardGridHtml({ interactive: false })}${rank}`;
}
function screenRanking() {
  const teams = sortedTeams(); const max = Math.max(1, ...teams.map(t => t.score));
  const two = teams.length > 8, rows = two ? Math.ceil(teams.length / 2) : Math.max(1, teams.length);
  return `<div class="scr-rank ${two ? 'is-two' : ''} ${rows > 8 ? 'is-dense' : ''}" style="--rows:${rows}"><h2>Rangliste</h2><div class="scr-rank-list">${teams.map(t => `<div class="scr-rank-row"><span class="bar" style="width:${Math.max(0, t.score) / max * 100}%"></span><b>${rankOf(t.id)}.</b>${teamBadge(t)}<span class="score">${t.score}</span></div>`).join('') || '<p>Noch keine Teams.</p>'}</div></div>`;
}
let screenEnterQ = null;
function screenQuestion() {
  const enter = activeQuestion?.id !== screenEnterQ; screenEnterQ = activeQuestion?.id;
  const q = activeQuestion, mc = parseMC(q.prompt), lq = parseList(q.prompt), rem = remainingSeconds(), winner = getTeam(roomState.buzzer_winner_team_id);
  const rows = rowsForQuestion(q), visible = answersVisible(q, rem);
  const solShown = ui.solution?.qid === q.id;
  const correctL = solShown && mc ? mcLetter(ui.solution.text) : null;
  let status = '';
  if (isRebound()) status = winner ? '' : roomState.buzz_first_at ? 'Buzz' : buzzOpenNow() ? `Nachbuzzern für halbe Punkte` : roomState.buzzer_opened_at ? 'Niemand hat gebuzzert' : 'Buzzer gesperrt';
  else if (q.question_type === 'all') { const n = rows.filter(r => r.sub?.submitted_at).length; status = `${n} / ${teamsState.length} Antworten`; }
  else if (q.question_type === 'buzzer' && !winner) status = roomState.buzz_first_at ? 'Buzz' : buzzOpenNow() ? 'Wer buzzert zuerst?' : roomState.buzzer_opened_at ? 'Niemand hat gebuzzert' : 'Buzzer gesperrt';
  else if (q.question_type === 'team' && !rows.some(r => r.sub?.submitted_at)) status = `Frage an ${safe(teamLabel(getTeam(roomState.active_team_id)))}`;
  const showAnswers = q.question_type === 'all' ? visible : true;
  const ct = colorTaskOf(q);
  if (isChain(q) && !introPending(q)) return screenChain(q);
  if (introPending(q) && !isPhotoPin(q)) return `<div class="scr-q scr-q-intro"><div class="chips">${questionBadges(q)}</div><div class="scr-intro"><div class="scr-prompt">${safe(promptText(q))}</div>${ct ? `<div class="scr-intro-logo">${tintHtml(ct, null)}</div>` : ''}${introText(q) ? `<p class="scr-intro-howto">${safe(introText(q))}</p>` : ''}<div class="scr-status">Gleich geht es los</div></div></div>`;
  if (ct) return screenColorQuestion(q, ct, rows, showAnswers, solShown, status, winner);
  if (isTempo(q)) return screenTempoQuestion(q, rows, showAnswers, solShown, status, winner);
  if (isCompass(q)) return screenCompassQuestion(q, rows, showAnswers, solShown, status, winner);
  if (isAngle(q)) return screenAngleQuestion(q, rows, showAnswers, solShown, status, winner);
  if (isPin(q)) return screenPinQuestion(q, rows, showAnswers, solShown, status, winner);
  const est = parseEstimate(q.prompt), target = est && solShown ? parseNumber(hostQuestionDetails?.correct_answer ?? ui.solution.text) : null;
  let shown = rows.filter(r => r.sub?.submitted_at);
  const dist = r => { const n = parseNumber(answerOnly(r.sub.answer_text)); return n == null ? Infinity : Math.abs(n - target); };
  if (target != null) shown = [...shown].sort((a, b) => dist(a) - dist(b));
  const L = lq && ui.list?.qid === q.id ? ui.list.res : null;
  if (L) shown = [...shown].sort((a, b) => (L[b.team.id]?.n ?? -1) - (L[a.team.id]?.n ?? -1));
  const answers = showAnswers && lq ? shown.map(({ team, sub }) => {
    const g = gradeOf(team.id, sub), r = L?.[team.id], cls = g > 0 ? 'good' : g < 0 ? 'bad' : '';
    return `<div class="scr-ans scr-list ${cls}">${g > 0 || g < 0 ? markHtml(g) : ''}${teamBadge(team)}<div class="a">${r ? r.n : '…'}<small> ${r && r.n === 1 ? 'Antwort' : 'Antworten'}</small></div>${r && solShown ? listChips(r) : ''}</div>`;
  }).join('') : showAnswers ? shown.map(({ team, sub }) => {
    const g = gradeOf(team.id, sub);
    const cls = g > 0 ? 'good' : g < 0 ? 'bad' : g === 0 ? 'zero' : '';
    const w = isFinalActive() ? parseWager(sub.answer_text).wager : null;
    return `<div class="scr-ans ${cls}">${g !== undefined ? markHtml(g) : ''}${g ? `<span class="pts">${signed(g)}</span>` : ''}${teamBadge(team)}<div class="a">${safe(answerWithUnit(q, answerOnly(sub.answer_text)) || '(leer)')}</div>${target != null && Number.isFinite(dist({ sub })) ? `<div class="d">${dist({ sub }) === 0 ? 'exakt' : fmtNum(dist({ sub })) + (est.unit ? ' ' + est.unit : '') + ' daneben'}</div>` : ''}${w != null ? `<div class="small"><b>Einsatz ${w}</b></div>` : ''}</div>`;
  }).join('') : '';
  /* Nach dem Aufdecken rückt die Lösung direkt unter die Frage, die Frage wird kleiner und
     das Antwortraster richtet Spalten und Schrift nach der Anzahl, damit alles ins Bild passt. */
  const n = showAnswers ? shown.length : 0, revealed = n > 0 || solShown;
  const cols = n <= 4 ? Math.max(1, n) : n <= 8 ? 4 : n <= 15 ? 5 : 6, rowsN = Math.max(1, Math.ceil(n / cols));
  const timerDone = q.question_type === 'all' && visible;
  const buzzWait = qType(q) === 'buzzer' && !winner;
  const solution = solShown && !lq && !mc ? `<div class="scr-solution"><small>Lösung</small>${safe(ui.solution.text || '')}</div>` : '';
  /* Buzzer auf dem Beamer: kleine Statuszeile mit Punkt statt grossem Knopf */
  const clock = buzzWait ? `<div class="scr-buzz ${buzzOpenNow() ? 'is-open' : ''} ${roomState.buzz_first_at ? 'is-hit' : ''}"><i aria-hidden="true"></i><span>${status || (buzzOpenNow() ? 'Buzzer offen' : 'Buzzer zu')}</span></div>${buzzOpenNow() && !roomState.buzz_first_at ? `<div class="scr-timer-row"><div class="tbar" data-tbar><i></i></div><div class="scr-timer" data-timer></div></div>` : ''}`
    : timerDone ? '' : `<div class="scr-timer-row"><div class="tbar" data-tbar><i></i></div><div class="scr-timer" data-timer></div></div>`;
  return `<div class="scr-q ${enter ? 'is-enter' : ''} ${isFinalActive() ? 'is-final' : ''} ${revealed ? 'is-revealed' : ''} ${rowsN >= 3 || cols >= 5 ? 'is-dense' : ''}" style="--n:${n};--cols:${cols};--rows:${rowsN}">
    <div class="chips">${questionBadges(q)}</div>
    <div class="scr-q-main">
    <div class="scr-prompt">${safe(promptText(q))}</div>
    ${est ? `<div class="scr-unit">${safe(estimateHint(est))}</div>` : ''}
    ${lq && !/wie möglich/i.test(promptText(q)) ? `<div class="scr-unit">So viele wie möglich</div>` : ''}
    ${q.audio_url ? `<div class="scr-audio">${audioBlocked ? `<button class="btn yellow big" id="screenAudioUnlock" onclick="screenAudioPlay()">Ton einschalten</button>` : audioPlaying() ? 'Audio läuft' : 'Hörfrage'}</div>` : ''}
    ${q.image_url ? `<div class="question-image-wrap"><div class="img-frame"><img class="question-image" src="${safe(q.image_url)}" alt="Bild zur Frage">${outlineRevealHtml(q)}${captionHtml(q)}</div></div>` : ''}
    ${mc ? mcGrid(mc, { correctLetter: correctL, dimOthers: !!correctL }) : ''}
    ${solution}
    ${clock}
    ${winner ? `<div class="scr-winner"><small>Zuerst gebuzzert</small>${teamBadge(winner)}</div>` : ''}
    ${status && !winner && !buzzWait ? `<div class="scr-status">${status}</div>` : ''}
    ${answers ? `<div class="scr-answers">${answers}</div>` : ''}
    </div>
  </div>`;
}
function screenColorQuestion(q, ct, rows, showAnswers, solShown, status, winner) {
  const sol = solShown ? ui.solution : null, target = sol && isHexColor(sol.text) ? sol.text : null;
  let tiles = showAnswers ? rows.filter(r => r.sub?.submitted_at && isHexColor(answerOnly(r.sub.answer_text).trim())).map(({ team, sub }) => {
    const hex = answerOnly(sub.answer_text).trim();
    return { team, sub, hex, p: target ? colorScore(hex, target) : null };
  }) : [];
  if (target) tiles.sort((a, b) => b.p - a.p);
  const best = target && tiles.length ? tiles[0].p : null;
  const tileHtml = tiles.map((t, i) => {
    const g = gradeOf(t.team.id, t.sub);
    return `<div class="ctile ${best != null && t.p === best ? 'is-best' : ''}">${g !== undefined ? markHtml(g) : ''}${g ? `<span class="pts">${signed(g)}</span>` : ''}
      <div class="ctile-img">${tintHtml(ct, t.hex)}</div>
      <div class="ctile-meta">${target ? `<b class="ctile-rank">${i + 1}.</b>` : ''}${teamBadge(t.team)}${target ? `<span class="ctile-pct">${fmtPct(t.p)}</span>` : ''}</div></div>`;
  }).join('');
  const main = sol?.image
    ? `<figure class="scr-color-main"><img class="scr-color-orig" src="${safe(sol.image)}" alt="Original"><figcaption>Original ${hexChip(target)}</figcaption></figure>`
    : `<figure class="scr-color-main">${tintHtml(ct, null, 'scr-tint')}</figure>`;
  return `<div class="scr-q scr-q-color ${isFinalActive() ? 'is-final' : ''}">
    <div class="chips">${questionBadges(q)}</div>
    <div class="scr-prompt">${safe(promptText(q))}</div>
    <div class="scr-color ${tileHtml ? 'has-tiles' : ''}">${main}${tileHtml ? `<div class="scr-color-tiles">${tileHtml}</div>` : ''}</div>
    <div class="scr-timer-row"><div class="tbar" data-tbar><i></i></div><div class="scr-timer" data-timer></div></div>
    ${winner ? `<div class="scr-winner"><small>Zuerst gebuzzert</small>${teamBadge(winner)}</div>` : ''}
    ${status && !winner && !tileHtml ? `<div class="scr-status">${status}</div>` : ''}
  </div>`;
}
/* Tempofrage auf dem Beamer: zuerst nur «Gut zuhören», danach die Aufgabe.
   Mit der Lösung zeigt jede Zeile, wie weit das Team daneben lag (halbes oder doppeltes Tempo umgerechnet). */
function screenTempoQuestion(q, rows, showAnswers, solShown, status, winner) {
  const audio = q.audio_url ? `<div class="scr-audio">${audioBlocked ? `<button class="btn yellow big" id="screenAudioUnlock" onclick="screenAudioPlay()">Ton einschalten</button>` : audioPlaying() ? 'Audio läuft' : 'Hörfrage'}</div>` : '';
  if (tempoExplain(q)) return `<div class="scr-q scr-q-tempo"><div class="chips">${questionBadges(q)}</div><div class="scr-tempo-listen"><div class="scr-prompt">${safe(promptText(q) || 'Tippt das Tempo nach!')}</div><p class="scr-tempo-howto">${TEMPO_HOWTO} Gemessen werden ${TEMPO_WINDOW / 1000} Sekunden ab dem ersten Tipp.</p><div class="scr-status">Gleich geht es los</div></div></div>`;
  if (!tempoOpen(q)) return `<div class="scr-q scr-q-tempo"><div class="chips">${questionBadges(q)}</div><div class="scr-tempo-listen"><div class="scr-prompt">Gut zuhören</div>${audio}</div></div>`;
  const target = solShown ? tempoTarget(ui.solution.text) : null, R = 15;
  /* Eine gemeinsame Skala für alle Teams und darunter dieselbe Rangliste wie bei Karte und Winkel */
  const items = showAnswers ? rows.filter(r => r.sub?.submitted_at).map(({ team, sub }, i) => {
    const bpm = parseNumber(answerOnly(sub.answer_text)), fo = target ? tempoFold(bpm, target) : null;
    return { team, sub, color: LINE_COLORS[i % LINE_COLORS.length], fo, e: fo ? Math.abs(fo.d) : null,
      main: fo ? fmtDev(fo.d) : bpm ? fmtBpm(bpm) : '(leer)', sub2: fo ? fmtBpm(bpm) + foldNote(fo.f).replace(/<[^>]+>/g, '') : '' };
  }) : [];
  if (target) items.sort((a, b) => (a.e ?? 1e9) - (b.e ?? 1e9));
  let scale = '';
  if (target && items.some(it => it.fo)) {
    const zone = (t, cls) => `<i class="tz ${cls}" style="left:${50 - Math.min(t, R) / R * 50}%;width:${Math.min(t, R) / R * 100}%"></i>`;
    const marks = items.filter(it => it.fo).map(it => ({ it, x: 50 + Math.max(-R, Math.min(R, it.fo.d)) / R * 50 })).sort((a, b) => a.x - b.x);
    const lv = []; marks.forEach((m, i) => { m.lv = 0; for (let j = i - 1; j >= 0 && m.x - marks[j].x < 5; j--) if (marks[j].lv >= m.lv) m.lv = marks[j].lv + 1; lv.push(m.lv); });
    const maxLv = Math.max(0, ...lv);
    scale = `<div class="tscale" style="--lv:${maxLv}"><div class="ts-track">${zone(10, 'z1')}${zone(TEMPO_PASS, 'z2')}<i class="tmid"></i>${marks.map(m => `<span class="tmark ${Math.abs(m.it.fo.d) > R ? 'out' : ''}" style="left:${m.x.toFixed(1)}%;--c:${m.it.color};--l:${m.lv}" title="${safe(teamLabel(m.it.team))}">${safe(teamEmoji(m.it.team) || teamLabel(m.it.team).slice(0, 1))}</span>`).join('')}</div><div class="ts-labels"><span>langsamer</span><span>genau</span><span>schneller</span></div></div>`;
  }
  const list = items.length ? geoListHtml(items, !!target) : '';
  return `<div class="scr-q scr-q-tempo ${isFinalActive() ? 'is-final' : ''}">
    <div class="chips">${questionBadges(q)}</div>
    <div class="scr-prompt">${safe(promptText(q) || 'Tippt das Tempo nach!')}</div>
    ${target ? `<div class="scr-tempo-sol"><small>Lösung</small>${safe(fmtBpm(target))}</div>` : `<div class="scr-tempo-sub">Halbes oder doppeltes Tempo zählt auch.</div>`}
    ${target ? '' : `<div class="scr-timer-row"><div class="tbar" data-tbar><i></i></div><div class="scr-timer" data-timer></div></div>`}
    ${winner ? `<div class="scr-winner"><small>Zuerst gebuzzert</small>${teamBadge(winner)}</div>` : ''}
    ${status && !winner && !list ? `<div class="scr-status">${status}</div>` : ''}
    ${list ? `<div class="tresult">${scale}${list}</div>` : ''}
  </div>`;
}
function screenFinalWager() {
  const ready = new Set(ui.final.ready || []);
  return `<div class="scr-big-center"><span class="chip ink">Finalrunde</span><h1>${safe(ui.final.category || 'Finale')}</h1>
    <div class="sub">Setzt jetzt euren Einsatz auf dem Handy.</div>
    <div class="scr-teams"><div class="chips" style="justify-content:center">${sortedTeams().map(t => `<span class="tchip" style="${ready.has(t.id) ? '' : 'opacity:.45'}">${teamBadge(t)}${ready.has(t.id) ? '&nbsp;✓' : ''}</span>`).join('')}</div></div></div>`;
}
function screenPodium() {
  return `<div class="scr-big-center" style="justify-content:flex-start"><h1 style="margin-top:calc(var(--space-4) * var(--beamer-scale))">Siegerehrung</h1>${podiumHtml()}</div>`;
}

/* =========================================================
   Rendering: Spieler
   ========================================================= */
function renderPlayer() {
  show('player');
  const me = getTeam(current.teamId);
  if (me) {
    setHtml('playerTeam', teamBadge(me));
    $('playerScore').textContent = String(me.score).replace('-', '−') + ' Punkte';
    /* Platzierung nur, solange der Host die Rangliste zeigt (oder bei der Siegerehrung) */
    const r = rankOf(me.id), rankShown = ui.ranking || ui.podium;
    $('playerRank').textContent = rankShown && teamsState.length > 1 && teamsState.some(t => t.score !== 0) ? `Platz ${r} von ${teamsState.length}` : '';
  }
  let html, cls = '';
  if (!roomState) html = `<div class="waiting">Verbinde …</div>`;
  else if (ui.podium) html = playerPodium();
  else if (roomState.active_question_id && activeQuestion) { html = playerQuestion(); cls = isFinalActive() ? 'is-final' : ''; }
  else if (ui.final?.stage === 'wager') { html = playerWager(); cls = 'is-final'; }
  else if (!roomState.quiz_set_id) html = playerLobby();
  else html = playerBoardWait();
  const inQuestion = !!(roomState?.active_question_id && activeQuestion);
  /* Zeitbalken mit Restzeit zentriert darunter (wer den Beamer nicht sieht, merkt so, wie viel Zeit bleibt) */
  if (inQuestion && !isChain(activeQuestion) && !introPending(activeQuestion) && !roomState.question_revealed) html = `<div class="ph-timer" aria-hidden="true"><div class="ph-time" data-tbar><i></i></div><div class="ph-clock" data-timer></div></div>` + html;
  $('player').classList.toggle('in-question', playerFootHidden());
  /* Weiteres Handy: nur vor Spielbeginn, im Spiel dort, wo es zählt (Aufzählen vor dem Start) */
  $('addPhone').classList.toggle('hidden', !!roomState?.quiz_set_id);
  announcePlayer();
  const body = $('playerBody'); body.className = 'player-card ' + cls;
  $('leavePlayer').textContent = current.extra ? 'Dieses Handy abmelden' : 'Raum verlassen';
  $('extraNote').classList.toggle('hidden', !current.extra);
  const focusId = document.activeElement?.id;
  if (setHtml('playerBody', html)) {
    bindPlayerBody();
    if (focusId === 'listInput') $('listInput')?.focus();
    const ci = $('chainInput'); if (ci) { ci.value = chainDraft; if (focusId === 'chainInput' || chainFocusNext) { ci.focus(); chainFocusNext = false; } }
  }
}
/* Kurze Ansage für Screenreader, nur wenn sich etwas Wesentliches ändert */
let lastAnnounce = '';
function announcePlayer() {
  const q = roomState?.active_question_id ? activeQuestion : null;
  let text = '';
  if (ui.podium) text = 'Siegerehrung';
  else if (q && qType(q) === 'buzzer' && !roomState.buzzer_winner_team_id && buzzOpenNow()) text = 'Buzzer offen, 10 Sekunden';
  else if (q && myGrade()) { const d = myDelta(); text = (myGrade() === 'is-good' ? 'Richtig' : 'Nicht richtig') + (d ? ', ' + signed(d) + ' Punkte' : ''); }
  else if (q && roomState.question_revealed) text = 'Antworten aufgedeckt';
  else if (q) text = 'Neue Frage: ' + promptText(q);
  if (text && text !== lastAnnounce) { lastAnnounce = text; const el = $('playerLive'); if (el) el.textContent = text; }
}
function miniBoard() {
  return `<div class="mini-board">${sortedTeams().map(t => `<div class="wager-row ${t.id === current.teamId ? 'me' : ''}"><span><b>${rankOf(t.id)}.</b> ${teamBadge(t)}</span><span class="score">${t.score}</span></div>`).join('')}</div>`;
}
function playerLobby() {
  const me = getTeam(current.teamId); const em = me ? splitTeam(me.name).emoji : null;
  return `<div class="waiting">${em ? `<div class="big-emoji">${em}</div>` : ''}<div class="status-big">Ihr seid dabei.</div><p class="waiting">Schaut auf den Bildschirm, gleich geht es los.</p>${me?.members?.length ? `<div class="lobby-members">${safe(me.members.join(', '))}</div>` : ''}<button type="button" class="linkbtn player-fb" id="playerFeedback" onclick="openFeedback()">Feedback geben</button></div>`;
}
function playerBoardWait() {
  return `<div class="waiting"><div class="status-big">Schaut auf den Bildschirm</div></div>${ui.ranking ? miniBoard() : ''}`;
}
function playerPodium() {
  const r = rankOf(current.teamId), me = getTeam(current.teamId);
  if (r <= podiumSlots() && podiumStep() < podiumSlots() - r + 1) return `<div class="waiting"><div class="status-big">Siegerehrung</div><div>Schaut auf den Bildschirm.</div></div>`;
  const anyPoints = teamsState.some(t => t.score !== 0), shared = teamsState.filter(t => t.score === me?.score).length > 1;
  /* Ohne Punkte gibt es kein Lob; bei Gleichstand steht der geteilte Platz */
  const title = !anyPoints ? 'Unentschieden' : r === 1 ? (shared ? 'Geteilter Sieg' : 'Ihr habt gewonnen!') : r <= 3 && me?.score > 0 ? `${shared ? 'Geteilter ' : ''}Platz ${r}` : `Platz ${r}`;
  const rc = ui.recap, mine = rc ? rc.awards.filter(a => a.teams.includes(current.teamId)) : [];
  const recap = rc ? `<div class="player-recap"><div><b>${plural(rc.correct?.[current.teamId] || 0, 'richtige Antwort', 'richtige Antworten')}</b> bei ${plural(rc.n, 'Frage', 'Fragen')}</div>${mine.length ? `<div class="chips" style="justify-content:center">${mine.map(a => `<span class="chip ink">${a.icon} ${safe(a.title)}</span>`).join('')}</div>` : ''}</div>` : '';
  return `<div class="waiting"><div class="big-emoji">${!anyPoints ? '👏' : r === 1 ? '🏆' : r === 2 ? '🥈' : r === 3 ? '🥉' : '👏'}</div><div class="status-big">${title}</div><div>Danke fürs Mitspielen.</div>${recap}${miniBoard()}<button type="button" class="linkbtn player-fb" onclick="openFeedback()">Feedback zum Spiel geben</button></div>`;
}
function playerWager() {
  const me = getTeam(current.teamId), maxW = Math.max(0, me?.score || 0);
  if (maxW <= 0 && myWager == null) { setTimeout(() => setWager(0), 0); }
  const w = Math.min(maxW, wagerDraft ?? myWager ?? Math.round(maxW / 2));
  const head = `<div class="player-badges"><span class="chip ink">Finalrunde</span></div><div class="player-prompt">Kategorie: ${safe(ui.final.category || '')}</div>`;
  if (maxW <= 0) return head + `<div class="waiting">Ihr spielt ohne Einsatz mit.</div>`;
  return head + `<p>Wie viele Punkte setzt ihr?</p>
    <div class="wager-value"><span id="wagerOut">${w}</span> Punkte</div>
    <input type="range" id="wagerRange" min="0" max="${maxW}" step="1" value="${w}" aria-label="Einsatz">
    <div class="wager-quick"><button class="btn ghost smallbtn" data-w="0">Nichts</button><button class="btn ghost smallbtn" data-w="${Math.round(maxW / 2)}">Hälfte</button><button class="btn ghost smallbtn" data-w="${maxW}">Alles</button></div>
    <button class="btn primary big full" id="wagerSubmit" style="margin-top:var(--space-3)">${myWager == null ? 'Einsatz setzen' : 'Einsatz ändern'}</button>
    ${myWager != null ? `<div class="submitted">Einsatz gesetzt: ${myWager} Punkte</div>` : ''}`;
}
function playerQuestion() {
  const q = activeQuestion, mc = parseMC(q.prompt), est = parseEstimate(q.prompt), lq = parseList(q.prompt), winner = getTeam(roomState.buzzer_winner_team_id), selected = getTeam(roomState.active_team_id);
  const solShown = ui.solution?.qid === q.id, ct = colorTaskOf(q), tp = isTempo(q), tOpen = tp && tempoOpen(q);
  const colorGame = ct && canAnswerNow() && !mySubmission && !roomState.question_revealed && !answerClosed();
  const mineText = mySubmission ? answerOnly(mySubmission.answer_text).trim() : '';
  const badges = questionBadges(q);
  if (isChain(q) && !introPending(q)) return playerChain(q);
  /* Schätzfrage mit Lösung: nur noch euer Tipp und die Lösung, ohne Frage und ohne Punkte */
  if (est && solShown) return estResultHtml(q, mySubmission ? answerOnly(mySubmission.answer_text) : '');
  if ((isAngle(q) || isPin(q) || isCompass(q)) && solShown) return `${badges ? `<div class="player-badges">${badges}</div>` : ''}<div class="player-prompt">${safe(promptText(q))}</div>` + geoResultHtml(q, mySubmission ? answerOnly(mySubmission.answer_text) : '');
  /* Tempofrage: Solange der Song läuft, verrät das Handy die Aufgabe nicht; danach folgt die Erklärung */
  let body = tp && !tOpen && !mySubmission
    ? `${badges ? `<div class="player-badges">${badges}</div>` : ''}${tempoExplain(q)
      ? `<div class="player-prompt">${safe(promptText(q) || 'Tippt das Tempo nach!')}</div><p class="tg-howto">${TEMPO_HOWTO}</p><div class="status-big muted">Gleich geht es los</div>`
      : `<div class="tempo-listen"><div class="big-emoji" aria-hidden="true">🎵</div><div class="status-big">Gut zuhören</div></div>`}`
    : `${badges ? `<div class="player-badges">${badges}</div>` : ''}<div class="player-prompt">${safe(promptText(q))}</div>${est ? `<div class="unit-hint">${safe(estimateHint(est))}</div>` : ''}${lq ? `<div class="unit-hint">So viele wie möglich</div>` : ''}${ct ? (colorGame ? '' : playerColorView(ct, mineText, solShown)) : q.image_url ? `<button type="button" class="zoom-thumb" onclick="openZoom()" aria-label="Bild vergrössern"><img class="player-question-image" src="${safe(q.image_url)}" alt="Bild zur Frage">${outlineRevealHtml(q)}${captionHtml(q)}</button>` : ''}`;
  const solution = solShown && !ct && !lq ? `<div class="solution"><strong>Lösung</strong>${safe(solutionDisplay(q, ui.solution.text || ''))}</div>` : '';
  const me = getTeam(current.teamId);
  if (isRebound() && roomState.active_team_id === current.teamId) {
    const mine = mySubmission ? `<div class="submitted"><div class="ans">${ct ? hexChip(mineText) : safe(answerOnly(mySubmission.answer_text) || '(leer)')}</div></div>` : '';
    return body + mine + `<div class="status-big muted">Jetzt dürfen die anderen Teams nachbuzzern.</div>` + (winner ? `<div class="waiting">${safe(teamLabel(winner))} antwortet.</div>` : '') + solution;
  }
  if (qType(q) === 'buzzer' && !winner) {
    if (q.has_buzzed && myBuzzKey !== activeRoundKey) body += `<div class="status-big muted">Ihr habt bereits gebuzzert.</div><div class="waiting">Bei dieser Frage könnt ihr nicht nochmals buzzern.</div>`;
    else if (myBuzzKey === activeRoundKey) body += `<div class="status-big ok">Gebuzzert${myBuzzMs != null ? `: ${(myBuzzMs / 1000).toLocaleString('de-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s` : ''}</div><div class="waiting">Wer am schnellsten war, steht gleich fest.</div><button class="buzzer is-pressed" disabled aria-label="Gebuzzert">${ICON_CHECK}</button>`;
    /* Der Buzzer erscheint nur, wenn er offen ist: schlichter Knopf ohne Beschriftung */
    else body += buzzOpenNow() ? `<button id="buzzButton" class="buzzer" aria-label="Buzzern"></button>` : buzzExpired() || (!roomState.buzzer_open && roomState.buzzer_opened_at) ? `<div class="waiting buzz-wait">Die Zeit zum Buzzern ist um.</div>` : `<div class="waiting buzz-wait">Der Buzzer öffnet gleich.</div>`;
    return body + solution;
  }
  if (qType(q) === 'buzzer' && winner?.id !== current.teamId) return body + `<div class="status-big">Zuerst gebuzzert: ${safe(teamLabel(winner))}</div><div class="waiting">Dieses Team antwortet jetzt.</div>${solution}`;
  if (qType(q) === 'team' && roomState.active_team_id !== current.teamId) return body + (solShown ? '' : `<div class="waiting">Am Zug: ${safe(teamLabel(getTeam(roomState.active_team_id)))}</div>`) + solution;
  if (introPending(q) && !mySubmission) return body + `${introText(q) ? `<p class="intro-howto">${safe(introText(q))}</p>` : ''}${parseList(q.prompt) && !isChain(q) ? `<button class="btn secondary intro-phone" id="introAddPhone" type="button" onclick="openTeamPhone()">Weiteres Handy verbinden</button>` : ''}<div class="status-big muted">Gleich geht es los</div>`;
  if (isFinalActive()) body += `<div class="chips" style="justify-content:center;margin-bottom:var(--space-2)"><span class="chip">Euer Einsatz: ${myWager ?? 0}</span></div>`;
  if (mySubmission && lq) {
    const r = ui.list?.qid === q.id ? ui.list.res[current.teamId] : null;
    return body + `<div class="submitted ${myGrade()}">${r && solShown ? `<strong>${r.n} ${r.n === 1 ? 'Antwort' : 'Antworten'} erkannt</strong>${listChips(r)}` : `<div class="lchips">${listEntries(answerOnly(mySubmission.answer_text)).map(t => `<span class="lchip">${safe(t)}</span>`).join('')}</div>`}</div>`;
  }
  if (mySubmission) {
    /* Nach der Abgabe: nur die eigene Antwort, ohne «abgegeben» und ohne Punkte */
    const mine = answerOnly(mySubmission.answer_text);
    /* Multiple Choice: Bis zum Aufdecken lässt sich die Wahl ändern (antippen) */
    const gm = myGrade();
    if (mc && mcChangeable()) return body + mcGrid(mc, { buttons: true, chosen: mcLetter(mine), mark: '' });
    if (mc) return body + mcGrid(mc, { correctLetter: solShown ? mcLetter(ui.solution.text) : null, chosen: mcLetter(mine), dimOthers: true, mark: solShown ? null : gm });
    if (ct) return body + `<div class="submitted ${gm}">${receivedMark(gm)}</div>` + solution;
    if (isAngle(q) || isPin(q) || isCompass(q)) return body + geoSubmittedHtml(q, mine, gm) + solution;
    if (!tp && textEdit === activeRoundKey && textChangeable()) return body + `<div class="answer-row"><input id="editAnswer" maxlength="200" autocomplete="off" aria-label="Antwort ändern" value="${safe(mine)}"><button class="btn yellow" id="editSave">Ändern</button></div><button class="btn ghost smallbtn" id="editCancel">Abbrechen</button>`;
    body += tp ? tempoSubmittedHtml(mine, solShown, gm) : `<div class="submitted ${gm}"><div class="ans">${safe((est ? mine.trim() : mine) || '(leer)')}</div>${receivedMark(gm)}</div>${textChangeable() ? '<button class="btn ghost smallbtn" id="editStart">Antwort ändern</button>' : ''}`;
  } else if (roomState.question_revealed) body += `<div class="waiting">Die Antworten wurden aufgedeckt.</div>`;
  else if (answerClosed()) body += `<div class="status-big muted">Die Zeit ist um.</div><div class="waiting">Von euch ist keine Antwort eingegangen.</div>`;
  else if (ct) body += colorGameHtml(ct);
  else if (tp) body += tOpen ? tempoGameHtml() : '';
  else if (isAngle(q)) body += angleGameHtml();
  else if (isCompass(q)) body += compassGameHtml();
  else if (isPin(q)) body += pinGameHtml();
  else if (mc) body += mcGrid(mc, { buttons: true });
  else if (lq) body += `<div class="answerbox list-box"><form class="list-add" id="listForm" autocomplete="off"><input id="listInput" type="text" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="enter" placeholder="Antwort eintippen" aria-label="Antwort eintippen"><button class="btn primary" type="submit" aria-label="Hinzufügen"><svg class="ico-plus" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v11M2.5 8h11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></form><div class="list-count" id="listCount"></div><div class="lchips" id="listChips"></div><button id="submitAnswer" class="btn primary full" style="margin-top:var(--space-3)">Fertig, abgeben</button></div>`;
  else if (est) body += `<div class="answerbox est-box"><div class="est-input"><input id="playerAnswer" type="text" inputmode="decimal" autocomplete="off" placeholder="Zahl" enterkeyhint="send" aria-label="Euer Tipp${est.unit ? ' in ' + safe(est.unit) : ''}"></div><button id="submitAnswer" class="btn primary big full" style="margin-top:var(--space-3)">Tipp abgeben</button></div>`;
  else body += `<div class="answerbox"><textarea id="playerAnswer" rows="3" placeholder="Antwort eingeben …" enterkeyhint="send" aria-label="Antwort"></textarea><button id="submitAnswer" class="btn primary big full" style="margin-top:var(--space-3)">Antwort abschicken</button></div>`;
  return body + solution;
}
/* =========================================================
   Winkel und Karte: Darstellung auf Beamer und Handy
   ========================================================= */
const ANGLE_ILLU = '<svg class="ag-illu" viewBox="0 0 220 120" aria-hidden="true"><line class="ag-illu-table" x1="8" y1="100" x2="212" y2="100"/><g transform="rotate(-28 44 100)"><rect class="ag-illu-phone" x="44" y="86" width="140" height="14" rx="5"/></g><path class="ag-illu-arc" d="M100 100 A56 56 0 0 0 93.4 73.7"/><text class="ag-illu-q" x="112" y="88">?</text></svg>';
const ANGLE_HOWTO = 'Handy flach hinlegen und an einer Kante anheben, bis die Neigung stimmt. Dann abgeben.';
/* Winkelmesser mit einem Strahl pro Team und der Lösung als dicke Linie */
function angleArcSvg(rays, target = null, { cls = '' } = {}) {
  const half = Math.max(0, target ?? 0, ...rays.map(r => r.deg)) > 90;
  const R = 440, ox = half ? 500 : 40, oy = 490, W = half ? 1000 : 560, H = 540;
  const pt = (deg, r = R) => [ox + r * Math.cos(deg * Math.PI / 180), oy - r * Math.sin(deg * Math.PI / 180)].map(v => v.toFixed(1));
  const max = half ? 180 : 90, parts = [];
  parts.push(`<path class="ag-face" d="M${ox} ${oy} L${pt(0).join(' ')} A${R} ${R} 0 0 0 ${pt(max).join(' ')} Z"/>`);
  for (let d = 0; d <= max; d += 5) {
    const long = d % 30 === 0, mid = d % 10 === 0, [x1, y1] = pt(d, R), [x2, y2] = pt(d, R - (long ? 30 : mid ? 18 : 9));
    parts.push(`<line class="ag-tick ${long ? 'long' : ''}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
    if (long) { const [tx, ty] = pt(d === 0 ? 5 : d === max ? max - 5 : d, R - 58); parts.push(`<text class="ag-lbl" x="${tx}" y="${ty}" text-anchor="middle" dominant-baseline="central">${d}°</text>`); }
  }
  for (const r of rays) {
    const [x, y] = pt(r.deg, R + 4), [ex, ey] = pt(r.deg, R + 34);
    parts.push(`<g class="ag-ray ${r.cls || ''}" style="--c:${r.color}"><line x1="${ox}" y1="${oy}" x2="${x}" y2="${y}"/>${r.label != null ? `<circle cx="${ex}" cy="${ey}" r="25"/><text x="${ex}" y="${ey}" text-anchor="middle" dominant-baseline="central">${safe(r.label)}</text>` : ''}</g>`);
  }
  if (target != null) { const [x, y] = pt(target, R + 12); parts.push(`<line class="ag-target" x1="${ox}" y1="${oy}" x2="${x}" y2="${y}"/>`); }
  parts.push(`<circle class="ag-origin" cx="${ox}" cy="${oy}" r="9"/>`);
  return `<svg class="ag-arc ${cls}" viewBox="-40 -30 ${W + 80} ${H + 40}" role="img" aria-label="Winkelmesser">${parts.join('')}</svg>`;
}
/* Rangliste neben Winkelmesser oder Karte: sortiert nach Abweichung, sobald die Lösung da ist */
function geoListHtml(items, solShown) {
  const best = solShown && items[0]?.e != null ? items[0].e : null;
  return `<div class="geo-list">${items.map((it, i) => {
    const g = gradeOf(it.team.id, it.sub), cls = g > 0 ? 'good' : g < 0 ? 'bad' : '';
    return `<div class="geo-row ${cls} ${best != null && it.e === best ? 'is-best' : ''}">${solShown ? `<b class="gr-rank">${i + 1}.</b>` : ''}<span class="gr-dot" style="--c:${it.color}"></span><span class="gr-team">${teamBadge(it.team)}</span><span class="gr-val"><b>${safe(it.main)}</b>${it.sub2 ? `<span>${safe(it.sub2)}</span>` : ''}</span>${g > 0 || g < 0 ? markHtml(g) : ''}</div>`;
  }).join('')}</div>`;
}
function geoItems(q, rows, showAnswers, target) {
  const ang = isAngle(q);
  const items = (showAnswers ? rows.filter(r => r.sub?.submitted_at) : []).map(({ team, sub }, i) => {
    const raw = answerOnly(sub.answer_text), color = LINE_COLORS[i % LINE_COLORS.length];
    if (ang) {
      const deg = parseNumber(raw), e = deg != null && target != null ? deg - target : null;
      return { team, sub, color, deg, e: e == null ? null : Math.abs(e), main: e != null ? fmtDegDiff(e) : deg != null ? fmtDeg(deg) : '(leer)', sub2: e != null ? fmtDeg(deg) : '' };
    }
    const g = parseGeo(raw), e = g && target ? geoKm(g, target) : null;
    return { team, sub, color, g, e, main: e != null ? fmtKm(e) : g ? 'Pin gesetzt' : '(leer)', sub2: e != null ? 'daneben' : '' };
  });
  if (target != null) items.sort((a, b) => (a.e ?? 1e9) - (b.e ?? 1e9));
  return items;
}
function screenAngleQuestion(q, rows, showAnswers, solShown, status, winner) {
  const target = solShown ? angleTarget(ui.solution.text) : null;
  const items = geoItems(q, rows, showAnswers, target);
  const rays = items.filter(it => it.deg != null).map(it => ({ deg: Math.max(0, Math.min(180, it.deg)), color: it.color, label: teamEmoji(it.team) || teamLabel(it.team).slice(0, 1) }));
  const clock = target != null || items.length ? '' : `<div class="scr-timer-row"><div class="tbar" data-tbar><i></i></div><div class="scr-timer" data-timer></div></div>`;
  return `<div class="scr-q scr-q-geo ${items.length ? 'has-answers is-revealed' : ''} ${isFinalActive() ? 'is-final' : ''}">
    <div class="chips">${questionBadges(q)}</div>
    <div class="scr-prompt">${safe(promptText(q))}</div>
    ${target != null ? `<div class="scr-solution"><small>Lösung</small>${safe(ui.solution.text || '')}</div>` : ''}
    ${items.length ? `<div class="geo-stage">${angleArcSvg(rays, target)}${geoListHtml(items, target != null)}</div>`
      : `<div class="ag-explain">${ANGLE_ILLU}<p>${ANGLE_HOWTO}</p></div>`}
    ${clock}
    ${winner ? `<div class="scr-winner"><small>Zuerst gebuzzert</small>${teamBadge(winner)}</div>` : ''}
    ${status && !winner && !items.length ? `<div class="scr-status">${status}</div>` : ''}
  </div>`;
}
function screenCompassQuestion(q, rows, showAnswers, solShown, status, winner) {
  const sol = solShown ? parseCompassSol(ui.solution.text) : null;
  const items = (showAnswers ? rows.filter(r => r.sub?.submitted_at) : []).map(({ team, sub }, i) => {
    const n = parseNumber(answerOnly(sub.answer_text)), color = LINE_COLORS[i % LINE_COLORS.length], e = n != null && sol ? angDiff(n, sol.deg) : null;
    return { team, sub, color, deg: n, e: e == null ? null : Math.abs(e), main: e != null ? fmtDegDiff(e) : n != null ? fmtHeading(n) : '(leer)', sub2: e != null ? fmtHeading(n) : '' };
  });
  if (sol) items.sort((a, b) => (a.e ?? 1e9) - (b.e ?? 1e9));
  const rays = items.filter(it => it.deg != null).map(it => ({ deg: it.deg, color: it.color, label: teamEmoji(it.team) || teamLabel(it.team).slice(0, 1) }));
  const clock = sol || items.length ? '' : `<div class="scr-timer-row"><div class="tbar" data-tbar><i></i></div><div class="scr-timer" data-timer></div></div>`;
  return `<div class="scr-q scr-q-geo ${items.length ? 'has-answers is-revealed' : ''} ${isFinalActive() ? 'is-final' : ''}">
    <div class="chips">${questionBadges(q)}</div>
    <div class="scr-prompt">${safe(promptText(q))}</div>
    ${sol ? `<div class="scr-solution"><small>Lösung</small>${safe(sol.label)}</div>` : ''}
    ${items.length ? `<div class="geo-stage">${compassRoseSvg(rays, sol?.deg ?? null)}${geoListHtml(items, !!sol)}</div>`
      : `<div class="ag-explain">${COMPASS_ILLU}<p>${COMPASS_HOWTO}</p></div>`}
    ${clock}
    ${winner ? `<div class="scr-winner"><small>Zuerst gebuzzert</small>${teamBadge(winner)}</div>` : ''}
    ${status && !winner && !items.length ? `<div class="scr-status">${status}</div>` : ''}
  </div>`;
}
function screenPinQuestion(q, rows, showAnswers, solShown, status, winner) {
  const target = solShown ? parseGeo(ui.solution.text) : null;
  const items = geoItems(q, rows, showAnswers, target);
  /* Bei der Auflösung nur so weit zoomen, dass alle Nadeln und die Lösung sichtbar sind */
  const pts = items.filter(it => it.g).map(it => geoToMap(it.g.lat, it.g.lon)).concat(target ? [geoToMap(target.lat, target.lon)] : []);
  const fit = pts.length ? fitView(pts, curMap().w / 6) : null, s = fit ? viewScale(fit) : 1;
  const pins = items.filter(it => it.g).map(it => (target ? `<line class="map-dist" x1="${geoToMap(it.g.lat, it.g.lon).x.toFixed(4)}" y1="${geoToMap(it.g.lat, it.g.lon).y.toFixed(4)}" x2="${geoToMap(target.lat, target.lon).x.toFixed(4)}" y2="${geoToMap(target.lat, target.lon).y.toFixed(4)}" style="--c:${it.color}"/>` : '')
    + pinMarker(it.g.lat, it.g.lon, { label: teamEmoji(it.team) || teamLabel(it.team).slice(0, 1), color: it.color, size: 1.15 * Math.max(s, .35) })).join('');
  const sol = target ? pinMarker(target.lat, target.lon, { cls: 'is-solution', size: 1.4 * Math.max(s, .35) }) : '';
  const clock = target || items.length || introPending(q) ? '' : `<div class="scr-timer-row"><div class="tbar" data-tbar><i></i></div><div class="scr-timer" data-timer></div></div>`;
  return `<div class="scr-q scr-q-geo ${items.length ? 'has-answers is-revealed' : ''} ${isFinalActive() ? 'is-final' : ''}">
    <div class="chips">${questionBadges(q)}</div>
    <div class="scr-prompt">${safe(promptText(q))}</div>
    ${target ? `<div class="scr-solution"><small>Lösung</small>${safe(pinSolutionLabel(ui.solution.text))}</div>` : ''}
    ${q.image_url && !items.length && !target
      ? `<div class="geo-stage is-photo"><div class="question-image-wrap geo-photo"><div class="img-frame"><img class="question-image" src="${safe(q.image_url)}" alt="Bild zur Frage">${captionHtml(q)}</div></div>${introPending(q) ? '' : '<p class="geo-photo-hint">Setzt euren Pin auf dem Handy.</p>'}</div>`
      : `<div class="geo-stage ${items.length ? '' : 'is-map-only'}"><div class="geo-map">${mapSvg(pins + sol, fit ? { attrs: `data-fit="${fit.x.toFixed(4)} ${fit.y.toFixed(4)} ${fit.w.toFixed(4)} ${fit.h.toFixed(4)}"` } : {})}${mapCredit()}${q.image_url ? `<img class="geo-thumb" src="${safe(q.image_url)}" alt="">` : ''}</div>${items.length ? geoListHtml(items, !!target) : ''}</div>`}
    ${clock}
    ${winner ? `<div class="scr-winner"><small>Zuerst gebuzzert</small>${teamBadge(winner)}</div>` : ''}
    ${status && !winner && !items.length ? `<div class="scr-status">${status}</div>` : ''}
  </div>`;
}

/* Handy: Winkel. Der Sensor läuft nach der Freigabe dauerhaft mit; gezählt wird der Wert kurz vor dem Tippen */
const tilt = { state: 'off', samples: [], live: false, heads: [], hasHeading: false, since: 0 };   // off | need | on | denied | none
let angleSnap = null;
function tiltOf(e) {
  if (e.beta == null || e.gamma == null) return null;
  const r = Math.PI / 180, c = Math.cos(e.beta * r) * Math.cos(e.gamma * r);
  return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;
}
const tiltNeedsPermission = () => typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
/* Kompass: iPhone liefert webkitCompassHeading (Grad ab Norden), Android ein absolutes alpha (gegen den Uhrzeigersinn) */
function headingOf(e) {
  if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) return normDeg(e.webkitCompassHeading);
  if ((e.absolute || e.type === 'deviceorientationabsolute') && e.alpha != null) return normDeg(360 - e.alpha + (screen.orientation?.angle || 0));
  return null;
}
function noteHeading(e) {
  const h = headingOf(e); if (h == null) return;
  tilt.heads.push({ t: performance.now(), h }); if (tilt.heads.length > 200) tilt.heads.splice(0, 80);
  if (!tilt.hasHeading) { tilt.hasHeading = true; render(); }
}
function tiltListen() {
  if (tilt.state === 'on') return; tilt.state = 'on'; tilt.since = performance.now();
  window.addEventListener('deviceorientationabsolute', noteHeading);
  window.addEventListener('deviceorientation', e => {
    noteHeading(e);
    const a = tiltOf(e); if (a == null) return;
    const t = performance.now(); tilt.samples.push({ t, a }); if (tilt.samples.length > 200) tilt.samples.splice(0, 80);
    if (!tilt.live) { tilt.live = true; if (tilt.state === 'none' && !draftAnswer.trim()) tilt.state = 'on'; render(); }
  });
  setTimeout(() => { if (!tilt.live && tilt.state === 'on') { tilt.state = 'none'; render(); } }, 2500);
}
async function tiltAllow() {
  try { const r = await DeviceOrientationEvent.requestPermission(); if (r === 'granted') tiltListen(); else tilt.state = 'denied'; }
  catch { tilt.state = 'denied'; }
  render();
}
/* Median der Messwerte im Fenster kurz vor dem Zeitpunkt (das Antippen selbst verwackelt nichts) */
function tiltAt(until = performance.now() - 80) {
  const s = tilt.samples.filter(x => x.t <= until && x.t >= until - 450).map(x => x.a).sort((a, b) => a - b);
  if (s.length) return s[s.length >> 1];
  const last = tilt.samples.filter(x => x.t <= until).at(-1) || tilt.samples.at(-1); return last ? last.a : null;
}
/* Mittlere Richtung kurz vor dem Antippen (über den Kreis gemittelt, 359° und 1° ergeben 0°) */
function headingAt(until = performance.now() - 80) {
  let s = tilt.heads.filter(x => x.t <= until && x.t >= until - 450);
  if (!s.length) s = tilt.heads.slice(-1); if (!s.length) return null;
  const x = s.reduce((a, v) => a + Math.cos(v.h * Math.PI / 180), 0), y = s.reduce((a, v) => a + Math.sin(v.h * Math.PI / 180), 0);
  return normDeg(Math.atan2(y, x) * 180 / Math.PI);
}
/* Handy: Kompass. Ohne Kompass (Laptop, Freigabe abgelehnt) tippen die Teams die Richtung auf einer Windrose an */
let compassSnap = null, compassDraft = null, compassWait = null;   // compassDraft: { qid, deg }
const COMPASS_ILLU = '<svg class="cp-illu" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54"/><rect x="40" y="22" width="40" height="76" rx="8"/><path d="M60 30 L70 52 H50 Z"/></svg>';
const COMPASS_HOWTO = 'Handy flach vor euch halten, Oberkante nach vorne. Dreht euch, bis die Oberkante in die Richtung zeigt. Dann abgeben.';
function compassRoseSvg(rays = [], target = null, { cls = '', pick = null, id = '' } = {}) {
  const R = 100, pt = (d, r) => [Math.sin(d * Math.PI / 180) * r, -Math.cos(d * Math.PI / 180) * r].map(v => v.toFixed(1));
  const parts = [`<circle class="cr-face" r="${R}"/>`];
  for (let d = 0; d < 360; d += 15) { const long = d % 45 === 0, [x1, y1] = pt(d, R), [x2, y2] = pt(d, R - (long ? 12 : 6)); parts.push(`<line class="cr-tick ${long ? 'long' : ''}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`); }
  CARDINALS.forEach(([k], i) => { const [x, y] = pt(i * 45, R - 26); parts.push(`<text class="cr-lbl ${i ? '' : 'is-n'}" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central">${k}</text>`); });
  for (const r of rays) { const [x, y] = pt(r.deg, R - 4), [ex, ey] = pt(r.deg, R + 16); parts.push(`<g class="cr-ray" style="--c:${r.color}"><line x1="0" y1="0" x2="${x}" y2="${y}"/>${r.label != null ? `<circle cx="${ex}" cy="${ey}" r="12"/><text x="${ex}" y="${ey}" text-anchor="middle" dominant-baseline="central">${safe(r.label)}</text>` : ''}</g>`); }
  if (target != null) { const [x, y] = pt(target, R + 6); parts.push(`<line class="cr-target" x1="0" y1="0" x2="${x}" y2="${y}"/>`); }
  if (pick != null) { const [x, y] = pt(pick, R - 8); parts.push(`<line class="cr-pick" x1="0" y1="0" x2="${x}" y2="${y}"/>`); }
  parts.push('<circle class="cr-origin" r="5"/>');
  return `<svg class="compass-rose ${cls}" ${id ? `id="${id}"` : ''} viewBox="-130 -130 260 260" role="img" aria-label="Windrose, Norden oben">${parts.join('')}</svg>`;
}
function compassGameHtml() {
  if (tilt.state === 'off') { if (tiltNeedsPermission()) tilt.state = 'need'; else tiltListen(); }
  if (tilt.state === 'need') return `<div class="angle-game">${COMPASS_ILLU}<p class="ag-help">Für diese Frage braucht MOQUIZ den Kompass eures Handys.</p><button id="angleAllow" class="btn primary big full" type="button">Kompass freigeben</button></div>`;
  const waiting = tilt.state === 'on' && !tilt.hasHeading && performance.now() - tilt.since < 2600;
  if (waiting) { clearTimeout(compassWait); compassWait = setTimeout(render, 2700); return `<div class="angle-game">${COMPASS_ILLU}<div class="ag-status" aria-live="polite">Kompass startet …</div></div>`; }
  if (!tilt.hasHeading) {
    const q = activeQuestion, d = compassDraft?.qid === q?.id ? compassDraft.deg : null;
    return `<div class="angle-game compass-manual"><p class="ag-help">${tilt.state === 'denied' ? 'Ohne Kompass geht es auch:' : 'Dieses Gerät hat keinen Kompass.'} Tippt auf der Windrose an, in welche Richtung es geht (Norden ist oben).</p>
      ${compassRoseSvg([], null, { pick: d, id: 'compassPick', cls: 'is-pick' })}
      <button id="compassSubmit" class="btn primary big full" type="button" ${d == null ? 'disabled' : ''}>Richtung abgeben</button></div>`;
  }
  return `<div class="angle-game">${COMPASS_ILLU}<p class="ag-help">${COMPASS_HOWTO}</p><div class="ag-status is-live" aria-live="polite">Kompass bereit</div><button id="compassSubmit" class="btn primary big full" type="button">Richtung abgeben</button></div>`;
}
function bindCompassGame() {
  const q = activeQuestion; if (!q || !isCompass(q)) return;
  const allow = $('angleAllow'); if (allow) allow.onclick = tiltAllow;
  const rose = $('compassPick');
  if (rose) rose.onclick = e => {
    const r = rose.getBoundingClientRect(), x = e.clientX - (r.left + r.width / 2), y = e.clientY - (r.top + r.height / 2);
    compassDraft = { qid: q.id, deg: Math.round(normDeg(Math.atan2(x, -y) * 180 / Math.PI)) }; render();
  };
  const btn = $('compassSubmit'); if (!btn) return;
  btn.onpointerdown = () => { compassSnap = tilt.hasHeading ? headingAt() : null; };
  btn.onclick = () => {
    const d = tilt.hasHeading ? (compassSnap ?? headingAt()) : (compassDraft?.qid === q.id ? compassDraft.deg : null); compassSnap = null;
    if (d == null) { toast(tilt.hasHeading ? 'Der Kompass liefert gerade keine Werte. Handy kurz bewegen und nochmals tippen.' : 'Tippt zuerst auf der Windrose an.'); return; }
    submitCurrentAnswer(false, (Math.round(d * 10) / 10).toFixed(1));
  };
}
function angleGameHtml() {
  if (tilt.state === 'off') { if (tiltNeedsPermission()) tilt.state = 'need'; else tiltListen(); }
  if (tilt.state === 'need') return `<div class="angle-game">${ANGLE_ILLU}<p class="ag-help">Für diese Frage braucht MOQUIZ den Bewegungssensor eures Handys.</p><button id="angleAllow" class="btn primary big full" type="button">Bewegungssensor freigeben</button></div>`;
  if (tilt.state === 'none' || tilt.state === 'denied') return `<div class="angle-game"><p class="ag-help">${tilt.state === 'denied' ? 'Ohne Bewegungssensor geht es auch: Schätzt den Winkel in Grad.' : 'Dieses Gerät liefert keine Neigung. Schätzt den Winkel in Grad.'}</p><div class="answerbox est-box"><div class="est-input"><input id="playerAnswer" type="text" inputmode="decimal" autocomplete="off" placeholder="Grad" enterkeyhint="send" aria-label="Winkel in Grad"></div><button id="submitAnswer" class="btn primary big">Abschicken</button></div></div>`;
  return `<div class="angle-game">${ANGLE_ILLU}<p class="ag-help">${ANGLE_HOWTO}</p><div class="ag-status ${tilt.live ? 'is-live' : ''}" aria-live="polite">${tilt.live ? 'Sensor bereit' : 'Sensor startet …'}</div><button id="angleSubmit" class="btn primary big full" type="button" ${tilt.live ? '' : 'disabled'}>Winkel abgeben</button></div>`;
}
function bindAngleGame() {
  const allow = $('angleAllow'); if (allow) allow.onclick = tiltAllow;
  const btn = $('angleSubmit'); if (!btn) return;
  btn.onpointerdown = () => { angleSnap = tiltAt(); };
  btn.onclick = () => {
    const a = angleSnap ?? tiltAt(); angleSnap = null;
    if (a == null) { toast('Der Bewegungssensor liefert gerade keine Werte. Handy kurz bewegen und nochmals tippen.'); return; }
    submitCurrentAnswer(false, (Math.round(a * 10) / 10).toFixed(1));
  };
}

/* Handy: Pin auf der Karte. Tippen setzt den Pin, Ziehen verschiebt ihn */
let pinDraft = null;           // { qid, lat, lon }
let pinView = null;            // { qid, v }: Ausschnitt bleibt beim Neuzeichnen erhalten
const PIN_HELP_EMPTY = 'Tippt auf die Karte, um euren Pin zu setzen. Mit zwei Fingern oder + zoomt ihr hinein.';
const PIN_HELP_SET = 'Zum Verschieben die Nadel ziehen. Ein Finger verschiebt die Karte, zwei Finger zoomen.';
const myPinMarker = (lat, lon, v) => pinMarker(lat, lon, { label: teamEmoji(getTeam(current.teamId)) || '', size: 1.6 * viewScale(v), cls: 'is-mine' });
/* Das Markup bleibt pro Frage immer gleich (Nadel und Ausschnitt setzt bindPinGame), damit ein Neuzeichnen
   der Handy-Ansicht eine laufende Zoom- oder Ziehbewegung nie unterbricht */
function pinGameHtml() {
  return `<div class="pin-game"><div class="pin-map is-zoomable" id="pinWrap">${mapSvg('', { attrs: 'id="pinSvg"' })}${mapZoomButtons(false)}${mapInsetHtml()}${mapCredit()}</div>
    <p class="pin-help" id="pinHelp">${PIN_HELP_EMPTY}</p>
    <button id="pinSubmit" class="btn primary big full" type="button" disabled>Pin abgeben</button></div>`;
}
function bindPinGame() {
  const svg = $('pinSvg'), q = activeQuestion; if (!svg || !q) return;
  const redraw = v => {
    svg.querySelector('.map-pin.is-mine')?.remove();
    if (pinDraft?.qid === q.id) svg.insertAdjacentHTML('beforeend', myPinMarker(pinDraft.lat, pinDraft.lon, v));
  };
  const place = p => {
    const M = curMap(), g = mapToGeo(Math.max(0, Math.min(M.w, p.x)), Math.max(0, Math.min(M.h, p.y)));
    pinDraft = { qid: q.id, lat: g.lat, lon: g.lon }; redraw(ctl.view);
    $('pinSubmit').disabled = false; $('pinHelp').textContent = PIN_HELP_SET;
  };
  const ctl = attachMapZoom(svg, {
    view: pinView?.qid === q.id ? pinView.v : null,
    onView: v => { pinView = { qid: q.id, v }; redraw(v); syncZoomButtons($('pinWrap'), v); },
    onTap: place, onPinDrag: place, pinSel: '.map-pin.is-mine',
    getPin: () => pinDraft?.qid === q.id ? geoToMap(pinDraft.lat, pinDraft.lon) : null,
  });
  bindZoomButtons($('pinWrap'), ctl);
  /* Gespeicherten Ausschnitt und Nadel wiederherstellen */
  const v0 = ctl.view; svg.setAttribute('viewBox', `${v0.x.toFixed(4)} ${v0.y.toFixed(4)} ${v0.w.toFixed(4)} ${v0.h.toFixed(4)}`); syncZoomButtons($('pinWrap'), v0);
  if (pinDraft?.qid === q.id) { redraw(v0); $('pinSubmit').disabled = false; $('pinHelp').textContent = PIN_HELP_SET; }
  $('pinSubmit').onclick = () => { if (pinDraft?.qid !== q.id) return; submitCurrentAnswer(false, geoText(pinDraft.lat, pinDraft.lon)); };
}
/* Handy nach der Abgabe und mit Lösung */
function geoSubmittedHtml(q, mine, gm) {
  if (isCompass(q)) { const n = parseNumber(mine); return `<div class="submitted ${gm}"><div class="ans">${n == null ? '(leer)' : fmtHeading(n)}</div>${receivedMark(gm)}</div>`; }
  if (isAngle(q)) { const n = parseNumber(mine); return `<div class="submitted ${gm}"><div class="ans">${n == null ? '(leer)' : fmtDeg(n)}</div>${receivedMark(gm)}</div>`; }
  const g = parseGeo(mine), v = g ? fitView([geoToMap(g.lat, g.lon)], curMap().w / 2) : fullView();
  return `<div class="pin-map is-small">${mapSvg(g ? myPinMarker(g.lat, g.lon, v) : '', { view: v })}</div><div class="submitted ${gm}">${receivedMark(gm)}</div>`;
}
function geoResultHtml(q, mine) {
  const me = getTeam(current.teamId);
  if (isCompass(q)) {
    const t = parseCompassSol(ui.solution.text), n = parseNumber(mine);
    return `<div class="geo-result">${compassRoseSvg(n != null ? [{ deg: n, color: '#d63fa5', label: teamEmoji(me) || '' }] : [], t?.deg ?? null, { cls: 'is-small' })}
      <div class="est-row"><span>Eure Richtung</span><b>${n == null ? 'keine' : fmtHeading(n)}</b></div>
      <div class="est-row sol"><span>Lösung</span><b>${safe(t?.label || '')}</b></div>${n != null && t ? `<p class="geo-off">${fmtDeg(Math.abs(angDiff(n, t.deg)))} daneben</p>` : ''}</div>`;
  }
  if (isAngle(q)) {
    const t = angleTarget(ui.solution.text), n = parseNumber(mine);
    return `<div class="geo-result">${angleArcSvg(n != null ? [{ deg: Math.max(0, Math.min(180, n)), color: '#d63fa5', label: teamEmoji(me) || '' }] : [], t, { cls: 'is-small' })}
      <div class="est-row"><span>Euer Winkel</span><b>${n == null ? 'keiner' : fmtDeg(n)}</b></div>
      <div class="est-row sol"><span>Lösung</span><b>${safe(ui.solution.text || '')}</b></div>${n != null && t != null ? `<p class="geo-off">${fmtDeg(Math.abs(n - t))} daneben</p>` : ''}</div>`;
  }
  const t = parseGeo(ui.solution.text), g = parseGeo(mine);
  /* Ausschnitt so, dass eigene Nadel und Lösung gut zu sehen sind */
  const v = fitView([g, t].filter(Boolean).map(p => geoToMap(p.lat, p.lon)), curMap().w / 3), s = viewScale(v);
  return `<div class="geo-result"><div class="pin-map is-small">${mapSvg((g && t ? `<line class="map-dist" x1="${geoToMap(g.lat, g.lon).x.toFixed(4)}" y1="${geoToMap(g.lat, g.lon).y.toFixed(4)}" x2="${geoToMap(t.lat, t.lon).x.toFixed(4)}" y2="${geoToMap(t.lat, t.lon).y.toFixed(4)}" style="--c:var(--ink)"/>` : '') + (g ? myPinMarker(g.lat, g.lon, v) : '') + (t ? pinMarker(t.lat, t.lon, { cls: 'is-solution', size: 1.6 * s }) : ''), { view: v })}</div>
    <div class="est-row sol"><span>Lösung</span><b>${safe(pinSolutionLabel(ui.solution.text))}</b></div>${g && t ? `<p class="geo-off">Euer Pin: ${fmtKm(geoKm(g, t))} daneben</p>` : '<p class="geo-off">Kein Pin abgegeben</p>'}</div>`;
}
function estResultHtml(q, mine) {
  const t = String(mine || '').trim();
  return `<div class="est-result">
    <div class="est-row"><span>Euer Tipp</span><b>${t ? safe(answerWithUnit(q, t)) : 'keiner'}</b></div>
    <div class="est-row sol"><span>Lösung</span><b>${safe(ui.solution.text || '')}</b></div>
  </div>`;
}
function playerColorView(ct, mine, solShown) {
  const sol = solShown ? ui.solution : null, hasMine = isHexColor(mine);
  if (sol?.image) {
    const p = hasMine && isHexColor(sol.text) ? colorScore(mine, sol.text) : null;
    return `<div class="pcv-compare"><figure><img src="${safe(sol.image)}" alt="Original"><figcaption>Original<br>${hexChip(sol.text)}</figcaption></figure>${hasMine ? `<figure>${tintHtml(ct, mine)}<figcaption>Eure Farbe<br>${hexChip(mine)}</figcaption></figure>` : ''}</div>${p != null ? `<div class="pcv-score">${fmtPct(p)}</div>` : ''}`;
  }
  return `<div class="pcv">${tintHtml(ct, hasMine ? mine : null)}</div>`;
}
/* Farbregler wie bei dialed.gg: Farbton, Sättigung, Helligkeit als senkrechte Regler */
let colorDraft = null;
const CG_THUMB = 30;
const draftHex = () => colorDraft ? rgbToHex(hsvToRgb(colorDraft.h, colorDraft.s, colorDraft.v)) : null;
function colorGameHtml(ct) {
  const track = (k, label, max) => `<div class="cg-track cg-${k}" data-cg="${k}" role="slider" tabindex="0" aria-label="${label}" aria-valuemin="0" aria-valuemax="${max}"><span class="cg-thumb"></span></div>`;
  return `<div class="cg" id="colorGame">
      <div class="cg-stage">${tintHtml(ct, null, 'cg-logo')}</div>
      <div class="cg-tracks">${track('h', 'Farbton', 360)}${track('s', 'Sättigung', 100)}${track('v', 'Helligkeit', 100)}</div>
    </div>
    <button class="btn primary big full" id="colorSubmit" type="button">Farbe abgeben</button>`;
}
function bindColorGame() {
  const game = $('colorGame'), q = activeQuestion; if (!game || !q) return;
  if (!colorDraft || colorDraft.qid !== q.id) {
    colorDraft = { qid: q.id, h: Math.floor(Math.random() * 360), s: 0.55, v: 0.75, touched: false };
    requestAnimationFrame(() => game.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));    // Regler ganz ins Bild holen
  }
  const st = colorDraft, layer = game.querySelector('.tint-layer');
  const tracks = { h: game.querySelector('[data-cg="h"]'), s: game.querySelector('[data-cg="s"]'), v: game.querySelector('[data-cg="v"]') };
  const pos = { h: () => st.h / 360, s: () => st.s, v: () => st.v };
  const paint = () => {
    if (layer) layer.style.background = draftHex();
    tracks.s.style.background = `linear-gradient(to right, ${rgbToHex(hsvToRgb(st.h, 0, st.v))}, ${rgbToHex(hsvToRgb(st.h, 1, st.v))})`;
    tracks.v.style.background = `linear-gradient(to right, #000, ${rgbToHex(hsvToRgb(st.h, st.s, 1))})`;
    for (const k of ['h', 's', 'v']) { tracks[k].style.setProperty('--t', pos[k]()); tracks[k].setAttribute('aria-valuenow', k === 'h' ? Math.round(st.h) : Math.round(st[k] * 100)); }
  };
  const setT = (k, t) => { t = clamp01(t); if (k === 'h') st.h = Math.min(359.9, t * 360); else st[k] = t; st.touched = true; paint(); };
  for (const [k, tr] of Object.entries(tracks)) {
    const fromX = x => { const r = tr.getBoundingClientRect(); return (x - r.left - CG_THUMB / 2) / Math.max(1, r.width - CG_THUMB); };
    tr.onpointerdown = e => { e.preventDefault(); tr.focus({ preventScroll: true }); try { tr.setPointerCapture(e.pointerId); } catch { } setT(k, fromX(e.clientX)); tr.onpointermove = ev => setT(k, fromX(ev.clientX)); };
    tr.onpointerup = tr.onpointercancel = tr.onlostpointercapture = () => { tr.onpointermove = null; };
    tr.onkeydown = e => {
      const step = e.shiftKey ? 0.1 : 0.01, t = pos[k]();
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') setT(k, t + step); else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') setT(k, t - step); else return;
      e.preventDefault();
    };
  }
  $('colorSubmit').onclick = () => { $('colorSubmit').disabled = true; colorDraft.touched = true; submitCurrentAnswer(false, draftHex()); };
  paint();
}
/* Tempofrage auf dem Handy: grosse Tippfläche, gemessen wird 8 Sekunden ab dem ersten Tipp */
let tempoDraft = null;          // { qid, taps, state: 'idle' | 'run' | 'done', bpm }
function tempoGameHtml() {
  return `<div class="tg" id="tempoGame">
    <p class="tg-hint">Halbes oder doppeltes Tempo zählt auch.</p>
    <button class="tg-pad" id="tempoPad" type="button" aria-label="Im Takt tippen">Tippen</button>
    <div class="tg-bar" aria-hidden="true"><i id="tempoBar"></i></div>
    <div class="tg-status" id="tempoStatus" aria-live="polite"></div>
    <div class="tg-actions"><button class="btn ghost" id="tempoRedo" type="button">Nochmals tippen</button><button class="btn primary big" id="tempoSubmit" type="button">Tempo abgeben</button></div>
  </div>`;
}
function tempoSubmittedHtml(mine, solShown, gm = '') {
  const bpm = parseNumber(mine), target = solShown ? tempoTarget(ui.solution.text) : null, fo = target ? tempoFold(bpm, target) : null;
  return `<div class="submitted ${gm}"><div class="ans">${bpm ? safe(fmtBpm(bpm)) : '(leer)'}</div>${receivedMark(gm)}${fo ? `<div class="tg-dev">${fmtDev(fo.d)}${foldNote(fo.f)} neben der Lösung</div>` : ''}</div>`;
}
function bindTempoGame() {
  const pad = $('tempoPad'), q = activeQuestion; if (!pad || !q) return;
  if (!tempoDraft || tempoDraft.qid !== q.id) {
    tempoDraft = { qid: q.id, taps: [], state: 'idle', bpm: null };
    vibrate([40, 40, 40]);
    requestAnimationFrame(() => $('tempoGame')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }
  const st = tempoDraft;
  pad.onpointerdown = e => { e.preventDefault(); tempoTap(); };
  pad.onkeydown = e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); tempoTap(); } };
  $('tempoRedo').onclick = () => { Object.assign(st, { taps: [], state: 'idle', bpm: null }); paintTempo(); };
  $('tempoSubmit').onclick = () => { if (!st.bpm) return; $('tempoSubmit').disabled = true; submitCurrentAnswer(false, tempoAnswer(st.bpm)); };
  paintTempo();
  if (st.state === 'run') tempoLoop();
}
function tempoTap() {
  const st = tempoDraft; if (!st || st.state === 'done') return;
  const now = performance.now();
  if (st.taps.length && now - st.taps[st.taps.length - 1] < 90) return;     // Doppelberührung
  st.taps.push(now);
  const pad = $('tempoPad'); if (pad) { pad.classList.remove('hit'); void pad.offsetWidth; pad.classList.add('hit'); }
  if (st.state === 'idle') { st.state = 'run'; paintTempo(); tempoLoop(); }
}
function tempoLoop() {
  cancelAnimationFrame(tempoLoop.raf);
  const step = () => {
    const st = tempoDraft; if (!st || st.state !== 'run') return;
    const el = performance.now() - st.taps[0];
    if (el >= TEMPO_WINDOW) { st.state = 'done'; st.bpm = tapsToBpm(st.taps); vibrate(30); paintTempo(); return; }
    const bar = $('tempoBar'); if (bar) bar.style.width = (el / TEMPO_WINDOW * 100).toFixed(1) + '%';
    const s = $('tempoStatus'); if (s) s.textContent = 'Noch ' + Math.ceil((TEMPO_WINDOW - el) / 1000) + ' s';
    tempoLoop.raf = requestAnimationFrame(step);
  };
  tempoLoop.raf = requestAnimationFrame(step);
}
function paintTempo() {
  const st = tempoDraft, pad = $('tempoPad'); if (!st || !pad) return;
  pad.classList.toggle('is-done', st.state === 'done');
  pad.setAttribute('aria-disabled', String(st.state === 'done'));
  if (st.state !== 'run') $('tempoBar').style.width = st.state === 'done' ? '100%' : '0%';
  $('tempoStatus').textContent = st.state === 'idle' ? 'Tippt im Takt auf die Fläche.' : st.state === 'run' ? 'Noch ' + Math.ceil(TEMPO_WINDOW / 1000) + ' s'
    : st.bpm ? 'Erfasst: ' + plural(st.taps.length, 'Tipp', 'Tipps') : 'Zu wenige gleichmässige Tipps. Versucht es nochmals.';
  $('tempoRedo').classList.toggle('hidden', st.state !== 'done');
  $('tempoSubmit').classList.toggle('hidden', !(st.state === 'done' && st.bpm));
}
/* Läuft die Zeit ab, gibt das Handy das gemessene Tempo selbst ab */
function tempoDraftAnswer() {
  const st = tempoDraft; if (!st || st.qid !== activeQuestion?.id) return '';
  const bpm = st.bpm || tapsToBpm(st.taps);
  return bpm ? tempoAnswer(bpm) : '';
}
function bindPlayerBody() {
  if ($('editStart')) $('editStart').onclick = () => { textEdit = activeRoundKey; render(); const i = $('editAnswer'); if (i) { i.focus(); i.select(); } };
  if ($('editSave')) { $('editSave').onclick = saveTextEdit; $('editAnswer').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); saveTextEdit(); } }; }
  if ($('editCancel')) $('editCancel').onclick = () => { textEdit = null; render(); };
  const cf = $('chainForm');
  if (cf) {
    const ci = $('chainInput');
    ci.oninput = () => { chainDraft = ci.value; };
    cf.onsubmit = e => { e.preventDefault(); const v = ci.value.trim().replace(/\s+/g, ' '); if (!v) return; chainDraft = ''; ci.value = ''; chainFocusNext = true; sendChainAttempt(v); };
  }
  bindColorGame();
  bindTempoGame();
  bindAngleGame();
  bindCompassGame();
  bindPinGame();
  const buzz = $('buzzButton'); if (buzz) { buzz.onpointerdown = e => { e.preventDefault(); buzzNow(); }; buzz.onclick = buzzNow; if (!buzz.disabled) noteBuzzShown(); }
  const ans = $('playerAnswer');
  if (ans) {
    ans.value = draftAnswer; ans.oninput = e => { draftAnswer = e.target.value; };
    ans.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitCurrentAnswer(false); } };
  }
  const submit = $('submitAnswer'); if (submit) submit.onclick = () => submitCurrentAnswer(false);
  if ($('listInput')) bindListInput();
  if (ans && parseEstimate(activeQuestion?.prompt)) {   /* Schätzfrage: nur Zahlen abgeben */
    const send = () => { if (parseNumber(draftAnswer) == null) { toast('Bitte eine Zahl eingeben'); ans.focus(); return; } submitCurrentAnswer(false); };
    submit.onclick = send; ans.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); send(); } };
  }
  document.querySelectorAll('#playerBody [data-mc]').forEach(b => b.onclick = () => {
    const mc = parseMC(activeQuestion?.prompt); const o = mc?.options.find(x => x.letter === b.dataset.mc); if (!o) return;
    if (mySubmission) { if (!b.classList.contains('is-chosen')) changeMcAnswer(b, `${o.letter}) ${o.text}`); return; }
    document.querySelectorAll('#playerBody [data-mc]').forEach(x => { x.disabled = true; x.classList.toggle('is-chosen', x === b); });
    submitCurrentAnswer(false, `${o.letter}) ${o.text}`);
  });
  const range = $('wagerRange');
  if (range) {
    range.oninput = e => { wagerDraft = +e.target.value; $('wagerOut').textContent = wagerDraft; };
    document.querySelectorAll('#playerBody [data-w]').forEach(b => b.onclick = () => { wagerDraft = +b.dataset.w; range.value = wagerDraft; $('wagerOut').textContent = wagerDraft; });
    $('wagerSubmit').onclick = () => setWager(+range.value);
  }
}

/* =========================================================
   Aktionen: Host
   ========================================================= */
function showError(e) { toast(errText(e), 5000); }
async function hostCall(name, extra = {}) {
  try { await rpc(name, hostArgs(extra)); return true; }
  catch (e) { showError(e); return false; }
}
async function createRoom() {
  if (!requireAccount(createRoom)) return;
  setMsg('hostHomeError');
  $('createRoom').disabled = true;
  try {
    const data = await rpc('create_room');
    const r = data[0];
    resetRoomState();
    current = { mode: 'host', roomId: r.room_id, code: r.code, hostSecret: r.host_secret, teamId: null, teamToken: null }; saveSession();
    loadHostUi(); show('host'); render(); await startLive();
  } catch (e) { setMsg('hostHomeError', errText(e)); }
  finally { $('createRoom').disabled = false; }
}
async function selectQuiz(id) {
  const open = drawnState.filter(t => !t.claimed).length;
  if (open && !(await askConfirm(`${plural(open, 'ausgelostes Team ist', 'ausgeloste Teams sind')} noch nicht beigetreten und ${open === 1 ? 'fällt' : 'fallen'} beim Start weg. Trotzdem starten?`, { ok: 'Starten' }))) return;
  if (!(await hostCall('host_select_quiz', { p_quiz_set_id: id }))) return;
  boardQuizId = null;
  const t = quizSets.find(q => q.id === id)?.title || '';
  setUi({ quizTitle: t, showJoin: false, podium: false, recap: null, final: null, solution: null });
  await refreshState();
}
async function changeQuiz() {
  if (!(await askConfirm('Anderes Quiz wählen? Die Punkte bleiben bestehen.', { ok: 'Quiz wechseln' }))) return;
  if (!(await hostCall('host_select_quiz', { p_quiz_set_id: null }))) return;
  setUi({ quizTitle: '', final: null, solution: null });
  await refreshState();
}
async function chooseQuestion(id) {
  const q = boardQuestions.find(x => x.id === id); if (!q) return; setMsg('hostError');
  if (usedQuestionIds.has(id) && !(await askConfirm('Diese Frage wurde schon gespielt. Nochmals öffnen? Die bisherigen Antworten werden gelöscht, vergebene Punkte bleiben.', { ok: 'Nochmals öffnen' }))) return;
  if (!hasContent(q)) { setMsg('hostError', 'Diese Frage ist noch leer. Ergänze sie im Editor.'); return; }
  if (q.question_type === 'team') { pendingTeamQuestion = id; openTeamPicker(); } else await startQuestion(id, null);
}
/* Wie oft ein Team schon eine Frage «Ein Team» bekommen hat (pro Raum im Browser des Hosts) */
const turnsKey = () => 'moquizTurns:' + current.roomId;
function teamTurns() { try { return JSON.parse(localStorage.getItem(turnsKey()) || '{}'); } catch { return {}; } }
function countTurn(teamId) { const t = teamTurns(); t[teamId] = (t[teamId] || 0) + 1; try { localStorage.setItem(turnsKey(), JSON.stringify(t)); } catch { /* egal */ } }
function openTeamPicker() {
  const teams = sortedTeams(), turns = teamTurns();
  $('teamPicker').innerHTML = teams.length ? teams.map(t => `<button class="btn secondary" onclick="pickTeamForQuestion('${t.id}')">${teamBadge(t)}${turns[t.id] ? `<span class="tp-turns">${turns[t.id]}× dran</span>` : ''}</button>`).join('') : '<p class="muted">Noch keine Teams im Raum.</p>';
  $('teamModal').classList.remove('hidden');
}
function closeTeamPicker() { $('teamModal').classList.add('hidden'); pendingTeamQuestion = null; }
async function pickTeamForQuestion(teamId) { const qid = pendingTeamQuestion; closeTeamPicker(); if (qid) { countTurn(teamId); await startQuestion(qid, teamId); } }
async function startQuestion(qid, teamId) {
  setUi({ solution: null, ranking: false, showJoin: false, audioGo: null });
  if (!(await hostCall('host_start_question', { p_question_id: qid, p_team_id: teamId }))) return;
  await holdTimer(qid);
  await refreshState();
}
/* Hör- und Tempofragen: Der Timer wartet, bis der Host das Audio startet bzw. das Tippen freigibt
   (bei Buzzer-Fragen startet er ohnehin erst beim Buzzern) */
async function holdTimer(qid) {
  const q = boardQuestions.find(x => x.id === qid);
  if (heldForAudio(q) || needsIntro(q)) await hostCall('host_toggle_pause');
}
/* Tempofrage in drei Schritten: Song hören, Aufgabe lesen, tippen (Host startet den Timer) */
let tempoBusy = false;
async function advanceTempo() {
  const q = activeQuestion;
  if (current.mode !== 'host' || tempoBusy || !q || !isTempo(q) || q.id !== roomState?.active_question_id || tempoOpen(q)) return;
  tempoBusy = true;
  try {
    if (!tempoExplain(q) && qType(q) !== 'buzzer') {
      if (audioHere() ? audioPlaying() : remoteAudioPlaying) hostAudio('pause');
      setUi({ tempo: { qid: q.id, stage: 'explain' } });
      return;
    }
    setUi({ tempo: { qid: q.id, stage: 'open' } });
    playFx('start');
    if (roomState.question_paused && qType(q) !== 'buzzer') { await hostCall('host_toggle_pause'); await refreshState(); }
  } finally { tempoBusy = false; }
}
/* «Zurück zum Board» beendet die Frage. Sind noch Antworten unbewertet oder läuft die Zeit,
   fragt MOQUIZ zuerst nach (Knopf und Taste B). */
function ungradedCount(q = activeQuestion) {
  if (!q || isChain(q) || !roomState) return 0;
  const visible = answersVisible(q, remainingSeconds());
  return visible ? rowsForQuestion(q).filter(({ team, sub }) => sub?.submitted_at && gradeOf(team.id, sub) === undefined).length : 0;
}
async function backToBoard() {
  const q = activeQuestion; if (!q || !roomState?.active_question_id) return;
  const open = ungradedCount(q), rem = remainingSeconds();
  const running = !isChain(q) && rem != null && rem > 0 && !roomState.question_revealed && !roomState.question_paused && !introPending(q) && (qType(q) !== 'buzzer' || roomState.buzzer_winner_team_id);
  if (open || running) {
    const text = open ? `${plural(open, 'Antwort ist', 'Antworten sind')} noch nicht bewertet. Trotzdem zurück zum Board?` : 'Die Zeit läuft noch. Frage trotzdem beenden?';
    if (!(await askConfirm(text, { ok: 'Zurück zum Board', cancel: open ? 'Weiter bewerten' : 'Weiterspielen' }))) return;
  }
  await finishQuestion();
}
async function finishQuestion() {
  const qid = roomState?.active_question_id;
  if (!(await hostCall('host_finish_question'))) return;
  setUi({ solution: null, final: ui.final?.qid === qid ? null : ui.final });
  await refreshState();
}
async function finishToPodium() {
  if (!(await hostCall('host_finish_question'))) return;
  setUi({ solution: null, final: null, podium: true, podiumStep: 0 });
  await refreshState();
}
/* Farb-, Tempo- und Schätzfrage: Haben alle abgegeben (oder ist die Zeit samt Nachfrist um),
   erhält das beste Team sofort die Punkte, und Beamer und Handys zeigen die Lösung.
   Schätzfragen nur bei «Alle antworten», sonst entscheidet der Host. */
let autoColorKey = null, zeroSince = 0;
async function maybeAutoColor() {
  if (current.mode !== 'host' || !roomState?.active_question_id || autoColorKey === activeRoundKey) return;
  const q = activeQuestion;
  if (!q || q.id !== roomState.active_question_id) return;
  const correct = hostQuestionDetails?.correct_answer || '';
  const color = colorTaskOf(q) && qType(q) !== 'buzzer' && isHexColor(correct);
  const estimate = parseEstimate(q.prompt) && qType(q) === 'all' && isNumericSolution(correct);
  const tempo = isTempo(q) && qType(q) !== 'buzzer' && !!tempoTarget(correct) && tempoOpen(q);
  const list = parseList(q.prompt) && qType(q) === 'all' && ui.list?.qid === q.id;
  if (!color && !estimate && !tempo && !list) return;
  const rows = rowsForQuestion(q); if (!rows.length) return;
  const all = rows.every(r => r.sub?.submitted_at);
  const late = zeroSince && Date.now() - zeroSince > 6000;
  if (!all && !roomState.question_revealed && !late) return;
  autoColorKey = activeRoundKey;
  if (list && rows.some(r => r.sub?.submitted_at && !ui.list.res[r.team.id])) { autoColorKey = null; return; }   // Auswertung noch nicht fertig
  if (q.question_type === 'all' && !roomState.question_revealed) await hostCall('host_reveal_answers');
  if (rows.some(r => r.sub?.submitted_at)) await applySuggestions(true); else await refreshState();
  if (activeQuestion?.id === q.id && ui.solution?.qid !== q.id) toggleSolution();
}
async function openRebound() {
  /* Das gewählte Team hat falsch geantwortet: es verliert die halben Punkte, die übrigen buzzern um die halben */
  const sel = roomState?.active_team_id;
  if (sel && !(await gradeOne(sel, -penaltyFor(sel)))) return;
  playFx('wrong');
  if (!(await hostCall('host_open_rebound'))) return;
  playFx('start'); await refreshState();
}
const closeBuzzer = async () => { await hostCall('host_close_buzzer'); await refreshState(); };
const reopenBuzzer = async () => { await hostCall('host_reopen_buzzer'); await refreshState(); };
const revealAnswers = async () => { await hostCall('host_reveal_answers'); await refreshState(); };
const addTime = async sec => { await hostCall('host_add_time', { p_seconds: sec }); await refreshState(); };
const togglePause = async () => { if (introPending(activeQuestion)) return startIntro(); await hostCall('host_toggle_pause'); await refreshState(); };
async function gradeOne(teamId, delta) {
  if (!(await hostCall('host_grade_submission', { p_team_id: teamId, p_delta: delta }))) return false;
  (localGrades[activeRoundKey] ||= {})[teamId] = delta;
  sendBroadcast('grade', { teamId, delta, rk: activeRoundKey });
  return true;
}
/* «Alle antworten»: Jedes Team mit richtiger Antwort kann Punkte erhalten; falsch kostet nichts
   (die Finalrunde mit Einsätzen bleibt wie bisher) */
const noMinus = q => !!q && q.question_type === 'all' && !isFinalActive();
/* Alle noch offenen Antworten mit 0 bewerten (wenn die Gewinner feststehen) */
async function zeroRest() {
  for (const { team, sub } of rowsForQuestion(activeQuestion)) {
    if (!sub?.submitted_at || gradeOf(team.id, sub) != null) continue;
    await gradeOne(team.id, 0);
  }
  await refreshState();
}
async function gradeSubmission(teamId, delta) {
  if (await gradeOne(teamId, delta)) playFx(delta > 0 ? 'correct' : delta < 0 ? 'wrong' : '');
  await refreshState();
}
async function applySuggestions(includeWrong) {
  const q = activeQuestion; if (!q) return;
  const rows = rowsForQuestion(q), sugg = suggestionsFor(q, hostQuestionDetails?.correct_answer || '', rows);
  let good = 0;
  for (const { team, sub } of rows) {
    const s = sugg[team.id]; if (!s || gradeOf(team.id, sub) !== undefined) continue;
    if (['match', 'nearest', 'close'].includes(s.kind)) { if (await gradeOne(team.id, pointsFor(team.id, sub))) good++; }
    else if (includeWrong && s.kind === 'wrong') await gradeOne(team.id, isFinalActive() ? -pointsFor(team.id, sub) : 0);
  }
  if (good) playFx('correct');
  toast(good ? plural(good, 'Team', 'Teams') + ' richtig bewertet' : 'Bewertet');
  await refreshState();
}
async function wrongAndReopen(teamId, points) {
  if (!(await gradeOne(teamId, -points))) return;
  playFx('wrong');
  await hostCall('host_reopen_buzzer'); await refreshState();
}
const awardsKey = () => 'moquizAwards:' + current.roomId;
/* Teams verwalten (F3): umbenennen und entfernen, mit Rückfrage */
const ICON_EDIT = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 14.5V16h1.5l8.6-8.6-1.5-1.5L4 14.5zM14.9 4.6l.5.5c.4.4.4 1 0 1.4l-.8.8-1.5-1.5.8-.8c.4-.4 1-.4 1.4 0z" fill="currentColor"/></svg>';
async function renameTeam(teamId) {
  const t = getTeam(teamId); if (!t) return;
  const name = await askConfirm('Neuer Name für dieses Team:', { ok: 'Umbenennen', value: t.name, edit: true, label: 'Teamname' });
  if (typeof name !== 'string' || !name.trim() || name.trim() === t.name) return;
  if (await hostCall('host_rename_team', { p_team_id: teamId, p_name: name.trim() })) { await refreshState(); toast('Team umbenannt'); }
}
async function removeTeam(teamId) {
  const t = getTeam(teamId); if (!t) return;
  if (!(await askConfirm(`${t.name} entfernen? Punkte und Antworten dieses Teams verschwinden, seine Handys landen wieder auf der Startseite.`, { ok: 'Entfernen', danger: true }))) return;
  if (await hostCall('host_remove_team', { p_team_id: teamId })) { await refreshState(); toast('Team entfernt'); }
}
async function manualAward(teamId, delta) {
  if (!(await hostCall('host_award_points', { p_team_id: teamId, p_delta: delta }))) return;
  const log = storageJson(awardsKey(), []) || []; log.push({ t: Date.now(), teamId, delta }); storageSet(awardsKey(), JSON.stringify(log.slice(-300)));
  sendBroadcast('award', { teamId, delta });
  await refreshState();
}
/* Eine Lösung zum Zeigen gibt es nicht bei Reihum (die Liste bleibt geheim) und nicht,
   wenn der Host bei einer Freitextfrage keine Lösung hinterlegt hat (er bewertet selbst). */
function hasSolution(q, correct = hostQuestionDetails?.correct_answer || '') {
  if (!q || isChain(q)) return false;
  return !!(parseList(q.prompt) || colorTaskOf(q) || parseMC(q.prompt) || String(correct).trim());
}
function toggleSolution() {
  const q = activeQuestion; if (!q) return;
  if (ui.solution?.qid === q.id) setUi({ solution: null });
  else if (!hasSolution(q)) return;
  else if (parseList(q.prompt)) setUi({ solution: { qid: q.id, text: '', list: true } });
  else if (isCompass(q)) {
    const t = compassTarget(hostQuestionDetails?.correct_answer);
    if (!t) { toast('Zuerst den Spielort festlegen.'); return; }
    setUi({ solution: { qid: q.id, text: compassSolText(t) } });
  }
  else setUi({ solution: { qid: q.id, text: (isPin(q) ? hostQuestionDetails?.correct_answer : answerWithUnit(q, hostQuestionDetails?.correct_answer || '')) || 'Keine Lösung hinterlegt.', image: colorTaskOf(q) ? q.image_url || null : isOwnOutline(q) ? hostQuestionDetails?.original_url || null : null } });
}
const toggleRanking = () => setUi({ ranking: !ui.ranking });
async function showPodium() { const open = boardQuestions.filter(x => !usedQuestionIds.has(x.id)).length; if (await askConfirm(`Spiel beenden und zur Siegerehrung?${open ? ` Noch ${plural(open, 'Frage', 'Fragen')} offen.` : ''} Mit «Zurück zum Spiel» geht es danach weiter.`, { ok: 'Spiel beenden' })) setUi({ podium: true, podiumStep: 0, ranking: false, showJoin: false }); }
const hidePodium = () => setUi({ podium: false, recap: null });
async function showRecap() {
  try { const stats = await rpc('host_get_game_stats', hostArgs()); setUi({ recap: buildRecap(stats || {}) }); }
  catch (e) { showError(e); }
}
const hideRecap = () => setUi({ recap: null });

/* Finalrunde */
function openFinalPicker() {
  const qs = boardQuestions.filter(q => !usedQuestionIds.has(q.id) && q.question_type === 'all' && hasContent(q));
  const catName = id => boardCategories.find(c => c.id === id)?.title || '';
  $('finalPicker').innerHTML = qs.length ? qs.sort((a, b) => b.points - a.points).map(q => `<button class="btn ghost" onclick="startFinal('${q.id}')"><span style="text-align:left"><b>${safe(catName(q.category_id))}</b> · ${q.points}<br><span class="small muted">${safe(promptText(q).slice(0, 60))}</span></span></button>`).join('')
    : '<p class="small">Keine offene Frage vom Typ «Alle antworten» mehr.</p>';
  $('finalModal').classList.remove('hidden');
}
function startFinal(qid) {
  $('finalModal').classList.add('hidden');
  const q = boardQuestions.find(x => x.id === qid);
  hostWagers = {}; storageSet('moquizWagers:' + current.roomId, '{}');
  setUi({ final: { qid, stage: 'wager', category: boardCategories.find(c => c.id === q.category_id)?.title || 'Finale', ready: [] }, ranking: false, showJoin: false });
  playFx('double');
}
async function startFinalQuestion() {
  const f = ui.final; if (!f) return;
  if (!(await hostCall('host_start_question', { p_question_id: f.qid, p_team_id: null, p_no_joker: true }))) return;
  setUi({ final: { ...f, stage: 'question' }, solution: null });
  await holdTimer(f.qid);
  await refreshState();
}
const cancelFinal = () => setUi({ final: null });

/* Raum, Beamer, Handy-Steuerung */
function copyText(text, okMsg) {
  const manual = () => askConfirm('Link kopieren', { value: text, ok: 'Fertig', cancel: null });
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => toast(okMsg)).catch(manual);
  else manual();
}
const copyJoinLink = () => copyText(joinUrl(), 'Beitrittslink kopiert');
function openScreen() {
  const w = window.open('/?beamer#' + hostToken(), 'moquiz-beamer');
  if (!w) { copyText(location.origin + '/?beamer#' + hostToken(), 'Popup blockiert. Link zur Beamer-Ansicht kopiert.'); return; }
  toast('Beamer-Ansicht geöffnet');
}
const controlLink = () => location.origin + '/?steuerung#' + controlToken();
function openPhoneControl() { $('phoneQr').innerHTML = qrSvg(controlLink(), 'QR-Code für die Steuerung'); $('phoneModal').classList.remove('hidden'); }
function switchToScreen() { $('phoneModal').classList.add('hidden'); location.href = '/?beamer#' + hostToken(); }
async function leaveHostConfirm() {
  if (!(await askConfirm('Raum schliessen? Alle Teams und der Beamer verlassen den Raum.', { ok: 'Raum schliessen', danger: true }))) return;
  closingRoom = true;
  try {
    try { await rpc('host_close_room', hostArgs()); }
    catch (e) { if (!/Could not find the function/i.test(e.message)) { showError(e); return; } }
    // Allen Geräten im Raum Bescheid geben, bevor die Verbindung getrennt wird
    try { await uiChannel?.send({ type: 'broadcast', event: 'room-closed', payload: {} }); } catch { /* offline */ }
    leaveRoom(); show('home');
  } finally { closingRoom = false; }
}

/* =========================================================
   Aktionen: Spieler
   ========================================================= */
let selfieData = null;
function renderEmojiPicker() {
  const list = TEAM_EMOJIS.includes(selectedEmoji) || !selectedEmoji ? TEAM_EMOJIS : [selectedEmoji, ...TEAM_EMOJIS.slice(0, -1)];
  $('emojiPicker').innerHTML = list.map(e => `<button type="button" data-emoji="${e}" aria-pressed="${!selfieData && e === selectedEmoji}" aria-label="Emoji ${e}">${e}</button>`).join('')
    + `<button type="button" class="pick-more" id="moreEmoji" aria-label="Alle Emojis"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>`
    + `<button type="button" class="pick-selfie" id="takeSelfie" aria-pressed="${!!selfieData}" aria-label="${selfieData ? 'Teamfoto ändern' : 'Teamfoto aufnehmen oder auswählen'}">${selfieData ? `<img src="${selfieData}" alt="">` : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>'}</button>`;
  $('emojiPicker').querySelectorAll('[data-emoji]').forEach(b => b.onclick = () => { selectedEmoji = b.dataset.emoji; selfieData = null; renderEmojiPicker(); });
  $('moreEmoji').onclick = openEmojiSheet;
  $('takeSelfie').onclick = () => $('selfieInput').click();
}
/* Teamfoto: quadratisch zuschneiden und auf 192 Pixel verkleinern (rund 15 KB).
   Jedes Format, das der Browser lesen kann, geht; sehr grosse Fotos werden schon beim Lesen verkleinert.
   HEIC (iPhone-Fotos) können Chrome und Android nicht lesen: dafür gibt es einen klaren Hinweis. */
const isHeic = f => /hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name || '');
async function decodeImage(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* weiter mit <img> */ }
  const url = URL.createObjectURL(file);
  try { return await new Promise((ok, fail) => { const im = new Image(); im.onload = () => ok(im); im.onerror = fail; im.src = url; }); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
async function selfieFromFile(file) {
  if (file.type && !file.type.startsWith('image/') && !isHeic(file)) throw new Error('Das ist kein Bild. Wähle ein Foto aus.');
  let src;
  try { src = await decodeImage(file); }
  catch { throw new Error(isHeic(file) ? 'Dieses Handy kann das HEIC-Foto nicht öffnen. Mach direkt ein neues Foto oder wähle ein JPG.' : 'Dieses Foto lässt sich nicht öffnen. Mach direkt ein neues Foto oder wähle ein anderes.'); }
  const w = src.width || src.naturalWidth, h = src.height || src.naturalHeight, s = Math.min(w, h);
  if (!s) throw new Error('Dieses Foto lässt sich nicht öffnen. Wähle ein anderes.');
  const c = document.createElement('canvas'); c.width = c.height = 192;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 192, 192);
  g.drawImage(src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, 192, 192);
  src.close?.();
  /* Immer unter der Grenze des Servers (80 000 Zeichen) bleiben, auch wenn der Browser kein JPEG kann */
  for (const [type, qual] of [['image/jpeg', .8], ['image/jpeg', .6], ['image/webp', .7], ['image/jpeg', .4]]) {
    const d = c.toDataURL(type, qual);
    if (d.startsWith('data:' + type) && d.length < 78000) return d;
  }
  throw new Error('Das Foto ist zu gross. Wähle ein anderes.');
}
async function onSelfie(e) {
  const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
  setMsg('joinError', '');
  try { selfieData = await selfieFromFile(file); renderEmojiPicker(); }
  catch (err) { setMsg('joinError', err.message || 'Das Foto konnte nicht verwendet werden. Versuche es nochmals.'); }
}
/* Alle Emojis: Liste wird erst beim Öffnen geladen */
let emojiData = null;
function loadScriptOnce(src) {
  return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => fail(new Error('Emojis konnten nicht geladen werden.')); document.head.appendChild(s); });
}
async function openEmojiSheet() {
  $('emojiModal').classList.remove('hidden'); $('emojiSearch').value = '';
  if (!emojiData) {
    $('emojiGrid').innerHTML = '<p class="muted">Lade …</p>';
    try { await loadScriptOnce('/vendor/emoji-de.js'); emojiData = window.MOQUIZ_EMOJI.map(([g, s]) => [g, s.split('\n').map(l => l.split('\t'))]); }
    catch (err) { $('emojiGrid').innerHTML = `<p class="error">${safe(errText(err))}</p>`; return; }
  }
  renderEmojiSheet('');
}
const emojiNorm = s => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[̀-ͯ]/g, '');
function renderEmojiSheet(query) {
  const q = emojiNorm(query.trim());
  const btn = ([e, l]) => `<button type="button" data-pick="${e}" title="${safe(l.split(' ').slice(0, 4).join(' '))}">${e}</button>`;
  if (q) {
    const hits = emojiData.flatMap(([, items]) => items).filter(([, l]) => emojiNorm(l).includes(q)).slice(0, 240);
    $('emojiTabs').classList.add('hidden');
    $('emojiGrid').innerHTML = hits.length ? `<div class="emoji-set">${hits.map(btn).join('')}</div>` : '<p class="muted">Nichts gefunden</p>';
  } else {
    $('emojiTabs').classList.remove('hidden');
    $('emojiTabs').innerHTML = emojiData.map(([g, items], i) => `<button type="button" data-tab="${i}" aria-label="${safe(g)}" title="${safe(g)}">${items[0][0]}</button>`).join('');
    $('emojiGrid').innerHTML = emojiData.map(([g, items], i) => `<h4 id="emojiGroup${i}">${safe(g)}</h4><div class="emoji-set">${items.map(btn).join('')}</div>`).join('');
    $('emojiTabs').querySelectorAll('[data-tab]').forEach(b => b.onclick = () => $('emojiGroup' + b.dataset.tab).scrollIntoView({ block: 'start' }));
  }
}
function pickEmoji(e) { selectedEmoji = e; selfieData = null; $('emojiModal').classList.add('hidden'); renderEmojiPicker(); }
/* =========================================================
   Teams auslosen
   Host: Namen eintippen, Anzahl Teams oder Personen pro Team wählen, auslosen. Die Teams
   entstehen in der Datenbank als unbesetzte Teams. Beamer: Ziehung als Animation.
   Handy: das eigene Team antippen, danach Teambild und (freiwillig) Namen wählen.
   ========================================================= */
let drawUi = null;
const drawKey = () => 'moquizDraw:' + current.roomId;
function drawPrefs() {
  if (drawUi?.room === current.roomId) return drawUi;
  let saved = {}; try { saved = JSON.parse(sessionStorage.getItem(drawKey()) || '{}') || {}; } catch { /* privater Modus */ }
  drawUi = { room: current.roomId, mode: saved.mode === 'draw' ? 'draw' : 'fixed', names: String(saved.names || ''), split: saved.split === 'size' ? 'size' : 'teams', count: +saved.count || 3, editing: false };
  return drawUi;
}
function saveDrawPrefs() { const d = drawPrefs(); try { sessionStorage.setItem(drawKey(), JSON.stringify({ mode: d.mode, names: d.names, split: d.split, count: d.count })); } catch { /* privater Modus */ } }
const parseNames = s => String(s || '').split(/[\n,;]+/).map(x => x.trim().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean).slice(0, 200);
function randomInt(n) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }
function shuffled(list) { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function drawTeamCount(n, d) {
  const c = Math.max(1, Math.min(30, Math.round(+d.count || 1)));
  return d.split === 'teams' ? Math.min(c, n) : Math.max(1, Math.min(30, Math.round(n / c)));
}
function drawSummary() {
  const d = drawPrefs(), n = parseNames(d.names).length;
  if (!n) return '';
  const k = drawTeamCount(n, d), lo = Math.floor(n / k), hi = Math.ceil(n / k);
  return `${plural(n, 'Name', 'Namen')}: ${plural(k, 'Team', 'Teams')} mit ${lo === hi ? lo : lo + ' bis ' + hi} Personen`;
}
function drawTeamCard(t) {
  return `<div class="draw-team ${t.claimed ? 'is-in' : ''}"><div class="dt-top">${t.claimed ? `<span class="dt-name">${teamBadge(t)}</span><button type="button" class="btn smallbtn" onclick="releaseDrawnTeam('${t.id}')">Freigeben</button>` : `<span class="dt-name">${safe(t.name)}</span><span class="dt-wait">wartet</span>`}</div><div class="dt-members">${safe(t.members.join(', '))}</div></div>`;
}
function renderTeamsCard() {
  if (!$('teamsCard')) return;
  const d = drawPrefs(), drawn = drawnState, mode = drawn.length ? 'draw' : d.mode;
  const seg = `<div class="segmented" role="group" aria-label="Teams"><button type="button" onclick="setDrawMode('fixed')" aria-pressed="${mode === 'fixed'}">Stehen fest</button><button type="button" onclick="setDrawMode('draw')" aria-pressed="${mode === 'draw'}">Auslosen</button></div>`;
  let body = '';
  if (mode === 'draw' && (!drawn.length || d.editing)) {
    body = `<div class="draw-form">
      <textarea id="drawNames" rows="4" placeholder="Ein Name pro Zeile" aria-label="Namen der Mitspielenden"></textarea>
      <div class="draw-opts">
        <label for="drawCount">Aufteilen in</label><input type="number" id="drawCount" min="1" max="30" inputmode="numeric">
        <div class="segmented" role="group" aria-label="Aufteilen in"><button type="button" onclick="setDrawSplit('teams')" aria-pressed="${d.split === 'teams'}">Teams</button><button type="button" onclick="setDrawSplit('size')" aria-pressed="${d.split === 'size'}">Personen pro Team</button></div>
        <button type="button" class="btn yellow" id="drawGo" onclick="runDraw()">Auslosen</button>${drawn.length ? '<button type="button" class="btn" onclick="cancelDrawEdit()">Abbrechen</button>' : ''}
      </div>
      <div class="draw-n" id="drawN"></div></div>`;
  } else if (mode === 'draw') {
    const inCount = drawn.filter(t => t.claimed).length;
    body = `<div class="draw-grid">${drawn.map(drawTeamCard).join('')}</div>
      <div class="toolbar draw-tools"><button type="button" class="btn" onclick="runDraw(true)">Neu auslosen</button><button type="button" class="btn" onclick="editDrawNames()">Namen ändern</button><span class="draw-sum">${inCount} von ${drawn.length} Teams dabei</span></div>`;
  }
  const html = `<div class="teams-head"><div class="eyebrow"><span class="step-no">2</span>Teams einteilen <span class="step-state">freiwillig</span></div>${seg}</div>${body}<div class="error" id="drawError" role="alert"></div>`;
  if (!setHtml('teamsCard', html)) return;
  const ta = $('drawNames'), cnt = $('drawCount');
  if (ta) {
    ta.value = d.names; cnt.value = d.count; $('drawN').textContent = drawSummary();
    ta.oninput = () => { d.names = ta.value; saveDrawPrefs(); $('drawN').textContent = drawSummary(); };
    cnt.oninput = () => { d.count = Math.max(1, Math.min(30, Math.round(+cnt.value || 1))); saveDrawPrefs(); $('drawN').textContent = drawSummary(); };
  }
}
async function setDrawMode(m) {
  const d = drawPrefs();
  if (m === 'fixed' && drawnState.length) {
    if (!(await askConfirm('Auslosung aufheben? Die ausgelosten Teams verschwinden, auch die schon beigetretenen.', { ok: 'Aufheben', danger: true }))) return;
    try { await rpc('host_set_drawn_teams', hostArgs({ p_teams: [] })); } catch (e) { setMsg('drawError', errText(e)); return; }
  }
  d.mode = m; d.editing = false; saveDrawPrefs(); await refreshState(); render();
  if (m === 'draw') $('drawNames')?.focus();
}
function setDrawSplit(s) { const d = drawPrefs(); d.split = s === 'size' ? 'size' : 'teams'; if (d.split === 'size' && d.count > 8) d.count = 3; saveDrawPrefs(); render(); }
function editDrawNames() { const d = drawPrefs(); if (!parseNames(d.names).length) d.names = drawnState.flatMap(t => t.members).join('\n'); d.editing = true; saveDrawPrefs(); render(); $('drawNames')?.focus(); }
function cancelDrawEdit() { drawPrefs().editing = false; render(); }
async function runDraw(again = false) {
  const d = drawPrefs(), names = parseNames(d.names);
  setMsg('drawError');
  if (names.length < 2) { setMsg('drawError', 'Bitte mindestens zwei Namen eintippen, einen pro Zeile.'); $('drawNames')?.focus(); return; }
  const k = drawTeamCount(names.length, d);
  if (k < 2) { setMsg('drawError', 'So gäbe es nur ein Team. Wähle mehr Teams oder weniger Personen pro Team.'); return; }
  const inCount = drawnState.filter(t => t.claimed).length;
  if (inCount && !(await askConfirm(`${plural(inCount, 'Team ist', 'Teams sind')} schon beigetreten und ${inCount === 1 ? 'muss sein' : 'müssen ihr'} Team danach neu antippen. Neu auslosen?`, { ok: 'Neu auslosen' }))) return;
  const groups = Array.from({ length: k }, () => []);
  shuffled(names).forEach((n, i) => groups[i % k].push(n));
  const taken = new Set(teamsState.filter(t => !Array.isArray(t.members)).map(t => t.name.toLowerCase()));
  let no = 0;
  const p_teams = shuffled(groups).map(members => { let name; do { name = 'Team ' + (++no); } while (taken.has(name.toLowerCase())); return { name, members }; });
  try {
    await rpc('host_set_drawn_teams', hostArgs({ p_teams }));
    d.mode = 'draw'; d.editing = false; saveDrawPrefs();
    await refreshState();
    setUi({ drawSeq: (ui.drawSeq || 0) + 1 });
  } catch (e) { setMsg('drawError', errText(e)); }
}
async function releaseDrawnTeam(id) {
  const t = drawnState.find(x => x.id === id); if (!t) return;
  if (!(await askConfirm(`${t.name} wieder freigeben? Das Handy dieses Teams muss danach neu beitreten.`, { ok: 'Freigeben' }))) return;
  try { await rpc('host_release_team', hostArgs({ p_team_id: id })); await refreshState(); } catch (e) { setMsg('drawError', errText(e)); }
}
/* =========================================================
   Beamer: Auslosung als Show
   Zuerst stehen alle Namen im Lostopf und werden gemischt. Dann steigt ein Name nach dem anderen
   in die Bühnenmitte, das Zielteam leuchtet auf, und der Name fliegt in seine Karte. Anfangs
   langsam, dann immer schneller, der letzte Name mit Trommelwirbel. Die Show ist eine eigene
   Ebene über der Lobby; darunter steht schon das Ergebnis, das beim Ausblenden erscheint.
   ========================================================= */
let drawShow = null, drawShowSeq = 0;
const sleepMs = ms => new Promise(r => setTimeout(r, ms));
function stopDrawShow() { if (drawShow) drawShow.dead = true; drawShow = null; document.getElementById('drawShow')?.remove(); }
async function startDrawAnimation() {
  stopDrawShow();
  const seq = ++drawShowSeq;
  await refreshState();                                     // Teams frisch holen (die Ziehung kam eben erst an)
  if (seq !== drawShowSeq) return;
  const show = { dead: false }; drawShow = show;
  const teams = drawnState.map(t => ({ name: t.name, members: [...t.members] }));
  if (!teams.length || reducedMotion() || current.mode !== 'screen') { stopDrawShow(); render(); return; }
  try { await runDrawShow(show, teams); } catch { /* abgebrochen */ }
  if (drawShow === show) stopDrawShow();
}
/* FLIP: Elemente von ihrer alten an die neue Stelle gleiten lassen */
function flipFrom(els, before, ms, easing = 'cubic-bezier(.3,.7,.2,1)') {
  els.forEach((el, i) => {
    const a = before[i], b = el.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
    if (dx || dy) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: ms, easing });
  });
}
async function runDrawShow(show, teams) {
  const k = teams.length, names = [], order = [];
  teams.forEach((t, ti) => t.members.forEach((m, mi) => names.push({ name: m, ti, mi })));
  const maxM = Math.max(...teams.map(t => t.members.length));
  for (let r = 0; r < maxM; r++) for (let ti = 0; ti < k; ti++) { const x = names.find(n => n.ti === ti && n.mi === r); if (x) order.push(x); }
  const n = names.length, pool = shuffled(names.map((x, i) => i));
  const cols = k <= 4 ? k : k <= 8 ? Math.ceil(k / 2) : Math.ceil(k / 3), rowsK = Math.ceil(k / cols);
  const lv = n => `calc(var(--text-${n}) * var(--beamer-scale))`;
  const chipLv0 = n <= 8 ? 2 : n <= 30 ? 3 : 4, slotLv0 = maxM * rowsK <= 6 ? 2 : maxM * rowsK <= 12 ? 3 : 4;
  const el = document.createElement('div');
  el.id = 'drawShow'; el.className = 'ds'; el.setAttribute('aria-hidden', 'true');
  el.style.cssText = `--chip:${lv(chipLv0)};--slot:${lv(slotLv0)};--slot-title:${lv(Math.max(1, slotLv0 - 1))};--cols:${cols}`;
  el.innerHTML = `<div class="ds-head"><img class="ds-logo" src="/brand/moquiz-logo.svg" alt="" width="489" height="181">
      <h1 class="ds-title">Die Teams werden ausgelost</h1><p class="ds-sub">${plural(n, 'Name', 'Namen')}, ${plural(k, 'Team', 'Teams')}</p></div>
    <div class="ds-pool">${pool.map(i => `<span class="ds-chip" data-i="${i}">${safe(names[i].name)}</span>`).join('')}</div>
    <div class="ds-spot"></div>
    <div class="ds-teams">${teams.map((t, ti) => `<div class="ds-team" style="--c:${CAT_COLORS[ti % CAT_COLORS.length]}"><div class="ds-tname"><i></i>${safe(t.name)}</div>
      <div class="ds-slots">${t.members.map((m, mi) => `<span class="ds-slot" data-t="${ti}" data-m="${mi}"></span>`).join('')}</div></div>`).join('')}</div>`;
  document.body.appendChild(el);
  const $$ = s => [...el.querySelectorAll(s)];
  const live = () => !show.dead && drawShow === show && el.isConnected;
  /* Passt alles? Sonst Schrift verkleinern, bis Lostopf und Teams ins Bild passen */
  const poolEl = el.querySelector('.ds-pool'), teamsEl = el.querySelector('.ds-teams');
  /* Passt es nicht, eine Stufe kleiner (höchstens bis Stufe 4) */
  const fit = (box, prop, n) => { while (n < 4 && box.scrollHeight > box.clientHeight + 1) { n++; el.style.setProperty(prop, lv(n)); if (prop === '--slot') el.style.setProperty('--slot-title', lv(Math.max(1, n - 1))); } return n; };
  const chipEnd = fit(poolEl, '--chip', chipLv0); fit(teamsEl, '--slot', slotLv0);
  /* Zu Beginn füllt der Lostopf die ganze Bühne, mit grösseren Namen (eine Stufe grösser) */
  el.classList.add('is-pool'); el.style.setProperty('--chip', lv(Math.max(1, chipEnd - 1)));
  fit(poolEl, '--chip', Math.max(1, chipEnd - 1));

  /* 1. Auftritt: Titel, dann purzeln die Namen in den Lostopf */
  el.classList.add('is-in');
  const chips = $$('.ds-chip'), gap = Math.min(70, 1100 / n);
  chips.forEach((ch, i) => ch.animate([{ opacity: 0, transform: 'translateY(-40px) scale(.4) rotate(-8deg)' }, { opacity: 1, transform: 'none' }],
    { duration: 520, delay: 250 + i * gap, easing: 'cubic-bezier(.2,.9,.3,1.3)', fill: 'backwards' }));
  for (let i = 0; i < Math.min(n, 14); i++) setTimeout(() => live() && playFx('pop'), 250 + i * gap * n / Math.min(n, 14));
  await sleepMs(250 + n * gap + 600); if (!live()) return;

  /* 2. Mischen: Die Namen tauschen dreimal die Plätze */
  for (let s = 0; s < 3; s++) {
    const cur = $$('.ds-chip'), before = cur.map(x => x.getBoundingClientRect());
    shuffled(cur).forEach(x => poolEl.appendChild(x));
    flipFrom(cur, before, 520, 'cubic-bezier(.6,0,.3,1)');
    playFx('shuffle');
    await sleepMs(600); if (!live()) return;
  }
  /* Bühne frei: Der Lostopf rückt nach oben und wird kleiner, die Teamkarten steigen auf */
  { const cur = $$('.ds-chip'), before = cur.map(x => x.getBoundingClientRect());
    el.classList.remove('is-pool'); el.style.setProperty('--chip', lv(chipEnd));
    cur.forEach((x, i) => { const a = before[i], b = x.getBoundingClientRect();
      x.animate([{ transformOrigin: '0 0', transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${a.width / b.width})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.5,0,.2,1)' }); });
    playFx('whoosh'); }
  $$('.ds-team').forEach((t, i) => t.animate([{ opacity: 0, transform: 'translateY(60px) scale(.94)' }, { opacity: 1, transform: 'none' }],
    { duration: 600, delay: i * 90, easing: 'cubic-bezier(.2,.9,.3,1.15)', fill: 'backwards' }));
  el.classList.add('is-teams');
  await sleepMs(750 + k * 90); if (!live()) return;

  /* 3. Ziehung: anfangs langsam, dann immer schneller (die ganze Ziehung dauert höchstens etwa 10 Sekunden) */
  let minF = .45;
  const speed = (i, f) => Math.max(f, Math.pow(.88, i));
  const total = f => order.slice(0, -1).reduce((s, x, i) => s + 1000 * speed(i, f), 0) + 2600;
  while (total(minF) > 10000 && minF > .16) minF -= .02;
  const spot = el.querySelector('.ds-spot'), flights = [];
  for (let i = 0; i < order.length; i++) {
    if (!live()) return;
    const x = order[i], last = i === order.length - 1, sp = last ? 1 : speed(i, minF);
    const chip = el.querySelector(`.ds-chip[data-i="${names.indexOf(x)}"]`);
    const slot = el.querySelector(`.ds-slot[data-t="${x.ti}"][data-m="${x.mi}"]`), card = slot.closest('.ds-team');
    const a = chip.getBoundingClientRect(), fs = parseFloat(getComputedStyle(chip).fontSize);
    const fly = document.createElement('span'); fly.className = 'ds-chip ds-fly'; fly.textContent = x.name;
    fly.style.cssText = `left:${a.left}px;top:${a.top}px;font-size:${fs}px`;
    el.appendChild(fly);
    /* Lücke im Lostopf schliesst sich */
    const rest = $$('.ds-pool .ds-chip').filter(c => c !== chip), before = rest.map(c => c.getBoundingClientRect());
    chip.remove(); flipFrom(rest, before, 380);
    /* In die Bühnenmitte, gross */
    const sr = spot.getBoundingClientRect(), big = Math.min(2.4, (sr.height * .62) / a.height);
    const toSpot = `translate(${sr.left + sr.width / 2 - a.left - a.width * big / 2}px,${sr.top + sr.height / 2 - a.top - a.height * big / 2}px) scale(${big})`;
    playFx(last ? 'drumroll' : 'whoosh');
    await fly.animate([{ transform: 'none' }, { transform: toSpot }], { duration: Math.round((last ? 620 : 480) * sp), easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' }).finished;
    if (!live()) return;
    card.classList.add('is-target');
    await sleepMs(Math.round(last ? 1350 : 520 * sp)); if (!live()) return;
    /* … und in die Teamkarte */
    const flight = (async () => {
      const b = slot.getBoundingClientRect(), sfs = parseFloat(getComputedStyle(slot).fontSize), s = sfs / fs;
      const toSlot = `translate(${b.left - a.left}px,${b.top - a.top}px) scale(${s})`;
      await fly.animate([{ transform: toSpot }, { transform: toSlot }], { duration: Math.round(Math.max(360, 640 * sp) * (last ? 1.15 : 1)), easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' }).finished;
      if (!live()) return;
      fly.remove(); slot.textContent = x.name; slot.classList.add('is-filled');
      slot.animate([{ transform: 'scale(1.35)' }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.9,.3,1.4)' });
      card.animate([{ boxShadow: '0 0 0 .5vh var(--c)' }, { boxShadow: '0 0 0 0 var(--c)' }], { duration: 600, easing: 'ease-out' });
      card.classList.remove('is-target');
      playFx(last ? 'fanfare' : 'land');
    })();
    flights.push(flight);
    if (last) await flight; else await sleepMs(Math.round(120 * sp));
  }
  await Promise.all(flights); if (!live()) return;

  /* 4. Finale: Karten hüpfen nacheinander, dann blendet die Show in die Lobby */
  el.querySelector('.ds-title').textContent = 'Das sind eure Teams';
  el.querySelector('.ds-sub').textContent = 'Tippt auf dem Handy euer Team an.';
  { const cards = $$('.ds-team'), before = cards.map(x => x.getBoundingClientRect());
    el.classList.add('is-done');                                                  // Teams rücken in die Bildmitte
    flipFrom(cards, before, 800, 'cubic-bezier(.4,0,.2,1)');
    await sleepMs(820); if (!live()) return;
    cards.forEach((t, i) => t.animate([{ transform: 'none' }, { transform: 'translateY(-2.2vh) scale(1.04)' }, { transform: 'none' }],
      { duration: 620, delay: i * 110, easing: 'cubic-bezier(.3,.7,.3,1)' })); }
  await sleepMs(1900 + k * 110); if (!live()) return;
  render();
  await el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 650, easing: 'ease', fill: 'forwards' }).finished;
}
function screenDrawLobby() {
  const drawn = drawnState, k = drawn.length;
  const cols = k <= 4 ? k : k <= 8 ? Math.ceil(k / 2) : Math.ceil(k / 3);
  const extra = teamsState.filter(t => !Array.isArray(t.members));
  return `<div class="scr-head"><div class="scr-brand"><img src="/brand/moquiz-logo.svg" alt="MOQUIZ" width="489" height="181"></div><div class="scr-title">${safe(ui.quizTitle || '')}</div></div>
  <div class="scr-lobby has-draw">
    <div><h1>Mitspielen</h1><div class="scr-url"><span class="scr-host">${safe(joinHost())}/</span><wbr>${safe(current.code)}</div></div>
    <div class="scr-qr">${qrSvg(joinUrl())}</div>
  </div>
  <div class="scr-draw" style="--cols:${cols}">${drawn.map(t => `<div class="sd-team ${t.claimed ? 'is-in' : ''}"><div class="sd-name">${t.claimed ? teamBadge(t) : safe(t.name)}</div><div class="sd-members">${t.members.map(m => `<span>${safe(m)}</span>`).join('')}</div></div>`).join('')}</div>
  ${extra.length ? `<div class="scr-teams"><div class="chips">${extra.map(t => `<span class="tchip">${teamBadge(t)}</span>`).join('')}</div></div>` : ''}`;
}
/* Handy: ausgeloste Teams beim Beitreten */
let joinDraw = { code: '', teams: [], pick: null, own: false, busy: false, timer: 0 };
async function loadJoinDraw() {
  const code = normaliseCode($('joinCode').value);
  if (code.length !== 4 || current.mode) {
    if (joinDraw.code || joinDraw.teams.length) { joinDraw = { ...joinDraw, code: '', teams: [], pick: null }; renderJoinDraw(); }
    return;
  }
  if (joinDraw.busy) return;
  joinDraw.busy = true;
  try {
    const teams = await rpc('get_drawn_teams', { p_code: code });
    if (normaliseCode($('joinCode').value) !== code || current.mode) return;
    if (joinDraw.code !== code) joinDraw.pick = null;
    joinDraw.code = code; joinDraw.teams = Array.isArray(teams) ? teams : [];
    if (joinDraw.pick) {
      const t = joinDraw.teams.find(x => x.id === joinDraw.pick);
      if (!t || t.claimed) { joinDraw.pick = null; setMsg('joinError', t ? 'Dieses Team hat gerade ein anderes Handy übernommen.' : 'Die Teams wurden neu ausgelost. Tippt euer Team nochmals an.'); }
    }
  } catch { joinDraw.teams = []; }
  finally { joinDraw.busy = false; }
  renderJoinDraw();
}
function scheduleJoinDraw() {
  clearInterval(joinDraw.timer);
  joinDraw.timer = setInterval(() => { if (document.body.dataset.mode === 'home' && !document.hidden && !current.mode) loadJoinDraw(); }, 3000);
}
function renderJoinDraw() {
  /* Nach einer Auslosung tritt man nur einem ausgelosten Team bei (kein eigenes Team mehr) */
  const has = joinDraw.teams.length > 0, own = !has;
  const pick = has && !own ? joinDraw.teams.find(t => t.id === joinDraw.pick) : null;
  const choosing = has && !own && !pick;
  $('drawPick').classList.toggle('hidden', !has || own);
  $('ownFields').classList.toggle('hidden', choosing);
  $('joinRoom').classList.toggle('hidden', choosing);
  $('teamName').placeholder = pick ? pick.name : 'z.B. Die Quizzards';
  $('joinForm').classList.toggle('is-draw', has && !own);
  if (!has || own) { setHtml('drawPick', ''); return; }
  setHtml('drawPick', pick
    ? `<div class="dp-chosen"><div><strong>${safe(pick.name)}</strong><span>${safe(pick.members.join(', '))}</span></div><button type="button" class="btn smallbtn" data-dp-back>Ändern</button></div>`
    : `<div class="dp-label">Euer Team</div>${joinDraw.teams.every(t => t.claimed) ? '<p class="field-help">Alle ausgelosten Teams sind schon besetzt. Fehlt dein Name, sag es dem Host.</p>' : ''}<div class="dp-list">${joinDraw.teams.map(t => `<button type="button" class="dp-team" data-dp="${t.id}" ${t.claimed ? 'disabled' : ''}><strong>${safe(t.name)}</strong><span>${safe(t.members.join(', '))}</span>${t.claimed ? '<em>besetzt</em>' : ''}</button>`).join('')}</div>`);
  $('drawPick').querySelectorAll('[data-dp]').forEach(b => b.onclick = () => { joinDraw.pick = b.dataset.dp; setMsg('joinError'); renderJoinDraw(); });
  const back = $('drawPick').querySelector('[data-dp-back]'); if (back) back.onclick = () => { joinDraw.pick = null; renderJoinDraw(); };
}
function teamGone(redrawn = true) {
  const code = current.code;
  leaveRoom(); show('home');
  $('joinCode').value = code; joinDraw = { ...joinDraw, code: '', teams: [], pick: null, own: false };
  loadJoinDraw();
  setMsg('joinError', redrawn ? 'Die Teams wurden neu eingeteilt. Tippt euer Team nochmals an.' : 'Der Host hat euer Team entfernt. Ihr könnt mit einem neuen Namen wieder beitreten.');
}
async function joinRoom(e) {
  e?.preventDefault?.();
  const code = normaliseCode($('joinCode').value), name = $('teamName').value.trim().replace(/\s+/g, ' ');
  setMsg('joinError');
  if (code.length !== 4) { setMsg('joinError', 'Bitte den vierstelligen Raumcode eingeben.'); $('joinCode').focus(); return; }
  const drawMode = joinDraw.code === code && joinDraw.teams.length;
  const pick = drawMode ? joinDraw.teams.find(t => t.id === joinDraw.pick) : null;
  if (drawMode && !pick) { setMsg('joinError', 'Bitte euer Team antippen.'); return; }
  if (!pick && !name) { setMsg('joinError', 'Bitte einen Teamnamen eingeben.'); $('teamName').focus(); return; }
  const base = name || pick.name;
  const fullName = selectedEmoji && !selfieData ? selectedEmoji + ' ' + base : base;
  $('joinRoom').disabled = true;
  try {
    const data = pick ? await rpc('claim_team', { p_code: code, p_team_id: pick.id, p_name: fullName }) : await rpc('join_room', { p_code: code, p_name: fullName });
    joinDraw = { ...joinDraw, code: '', teams: [], pick: null, own: false }; renderJoinDraw();
    const r = data[0];
    resetRoomState();
    current = { mode: 'player', roomId: r.room_id, code, hostSecret: null, teamId: r.team_id, teamToken: r.team_token }; saveSession();
    if (selfieData) { try { await rpc('player_set_avatar', teamArgs({ p_data: selfieData })); avatarCache.set(r.team_id, selfieData); } catch { toast('Das Teamfoto konnte nicht gespeichert werden. Ihr spielt mit dem Emoji.', 4500); } }
    if (location.pathname !== '/') history.replaceState(null, '', '/');
    vibrate(30); show('player'); render(); await startLive();
  } catch (err) { setMsg('joinError', errText(err)); }
  finally { $('joinRoom').disabled = false; }
}
/* Fairer Buzzer: Das Handy misst die Reaktionszeit ab dem Moment, in dem der Buzzer hier aufleuchtet.
   So zählt nicht, wie schnell das Handy die Frage bekommt oder wie schnell das WLAN ist. */
const BUZZ_WINDOW_MS = 600;     // wie private.buzz_window() in der Datenbank
let buzzSeen = null, myBuzzKey = null, myBuzzMs = null, settleTimer = 0;
function noteBuzzShown() {
  const key = activeRoundKey; if (!key || buzzSeen?.key === key) return;
  buzzSeen = { key, t: performance.now() };
  requestAnimationFrame(() => { if (buzzSeen?.key === key) buzzSeen.t = performance.now(); });   // sobald er wirklich sichtbar ist
}
async function buzzNow() {
  const b = $('buzzButton'); if (!b || b.disabled) return;
  const t = performance.now(), key = activeRoundKey;
  const reaction = buzzSeen?.key === key ? Math.max(0, Math.round(t - buzzSeen.t)) : 5000;
  b.disabled = true; b.classList.add('is-pressed'); vibrate(60);
  myBuzzKey = key; myBuzzMs = buzzSeen?.key === key ? reaction : null; render();
  try {
    const res = await rpc('buzz', teamArgs({ p_reaction_ms: reaction }));
    if (res && res.settle_in_ms != null) scheduleSettle(res.settle_in_ms);
  } catch (e) { myBuzzKey = null; showError(e); }
  await refreshState();
}
/* Handy: Aufzählfrage, jede Eingabe mit Enter zur Liste hinzufügen */
let listDraft = [], listPeers = {}, listAskedRk = null;
/* Zwischenspeicher fürs Neuladen: nur in diesem Tab, nur für diesen Raum, dieses Team und diese
   Runde. Beim Rundenwechsel wird alles andere gelöscht, damit nie Einträge aus einem früheren
   Spiel mit derselben Frage auftauchen. */
const listStoreKey = () => 'moquizList:' + current.roomId + ':' + current.teamId + ':' + activeRoundKey;
function listStoreGet() { try { return window.sessionStorage.getItem(listStoreKey()); } catch { return null; } }
function listStoreSet(v) { try { window.sessionStorage.setItem(listStoreKey(), v); } catch { /* privater Modus */ } }
function clearListStore(keep = null) {
  for (const name of ['localStorage', 'sessionStorage']) {
    try { const st = window[name]; for (let i = st.length - 1; i >= 0; i--) { const k = st.key(i); if (k && k.startsWith('moquizList:') && k !== keep) st.removeItem(k); } } catch { /* kein Speicher */ }
  }
}
/* Mehrere Handys im selben Team: Jedes Handy schickt seine Einträge verschlüsselt über den
   Raumkanal; nur Handys mit demselben Team-Schlüssel können sie lesen. Abgegeben wird die
   gemeinsame Liste. */
const deviceId = (() => { let d = null; try { d = sessionStorage.getItem('moquizDevice'); if (!d) { d = Math.random().toString(36).slice(2, 10); sessionStorage.setItem('moquizDevice', d); } } catch { d = Math.random().toString(36).slice(2, 10); } return d; })();
const teamKeys = new Map();
async function teamKey() {
  const tok = current.teamToken; if (!tok || !crypto?.subtle) return null;
  if (!teamKeys.has(tok)) teamKeys.set(tok, crypto.subtle.digest('SHA-256', new TextEncoder().encode(tok + ':liste')).then(h => crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['encrypt', 'decrypt'])));
  return teamKeys.get(tok);
}
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function sendTeamList(extra = {}) {
  const key = await teamKey(); if (!key || current.mode !== 'player') return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify({ dev: deviceId, rk: activeRoundKey, items: listDraft, ...extra })));
  sendBroadcast('tlist', { t: current.teamId, iv: b64(iv), c: b64(c) });
}
async function onTeamList(p) {
  if (current.mode !== 'player' || p?.t !== current.teamId) return;
  try {
    const key = await teamKey(); if (!key) return;
    const m = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(p.iv) }, key, unb64(p.c))));
    if (m.dev === deviceId || m.rk !== activeRoundKey) return;
    if (m.ask) sendTeamList();
    listPeers[m.dev] = Array.isArray(m.items) ? m.items.map(String).slice(0, 200) : [];
    renderListChips(); syncListDraft();
  } catch { /* fremdes Team oder beschädigte Nachricht */ }
}
function mergedList() {
  const seen = new Set(), out = [];
  for (const [t, own] of [...listDraft.map(t => [t, true]), ...Object.values(listPeers).flat().map(t => [t, false])]) {
    const k = listKey(t); if (!k || seen.has(k)) continue; seen.add(k); out.push({ t, own });
  }
  return out;
}
function syncListDraft() {
  const pending = $('listInput')?.value.trim() || '', all = mergedList().map(x => x.t);
  const extra = pending && !all.some(t => listKey(t) === listKey(pending)) ? [pending] : [];
  draftAnswer = [...all, ...extra].join('\n').slice(0, 1000);
  if (activeRoundKey) listStoreSet(JSON.stringify(listDraft));
}
function renderListChips() {
  const box = $('listChips'); if (!box) return;
  const all = mergedList(), peers = Object.keys(listPeers).length;
  box.innerHTML = all.map(({ t, own }) => own ? `<span class="lchip">${safe(t)}<button type="button" data-ldel="${safe(t)}" aria-label="${safe(t)} entfernen"><svg class="ico-x" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></span>` : `<span class="lchip peer" title="vom anderen Handy">${safe(t)}</span>`).reverse().join('');
  $('listCount').textContent = all.length ? plural(all.length, 'Eintrag', 'Einträge') + (peers ? ` mit ${peers === 1 ? 'einem weiteren Handy' : peers + ' weiteren Handys'}` : '') : '';
  box.querySelectorAll('[data-ldel]').forEach(b => b.onclick = () => { const n = listDraft.indexOf(b.dataset.ldel); if (n >= 0) listDraft.splice(n, 1); syncListDraft(); renderListChips(); sendTeamList(); $('listInput')?.focus(); });
}
/* Zeitende: offenen Eintrag übernehmen, Team-Handys kurz abgleichen, dann gibt ein Handy ab */
function listAutoSubmit() {
  const inp = $('listInput'), t = inp?.value.trim();
  if (t && !mergedList().some(x => listKey(x.t) === listKey(t))) { listDraft.push(t); inp.value = ''; sendTeamList(); }
  syncListDraft();
  const first = [deviceId, ...Object.keys(listPeers)].sort()[0] === deviceId;
  setTimeout(() => { if (!mySubmission && submittedRound !== activeRoundKey) { syncListDraft(); submitCurrentAnswer(true); } }, first ? 900 : 2600);
}
function bindListInput() {
  if (!listDraft.length) { try { const v = JSON.parse(listStoreGet() || '[]'); listDraft = Array.isArray(v) ? v.map(String).slice(0, 200) : []; } catch { listDraft = []; } }
  if (listAskedRk !== activeRoundKey) { listAskedRk = activeRoundKey; sendTeamList({ ask: true }); }
  const inp = $('listInput');
  $('listForm').onsubmit = e => {
    e.preventDefault(); const t = inp.value.trim(); if (!t) return;
    if (mergedList().some(x => listKey(x.t) === listKey(t))) { inp.classList.remove('shake'); void inp.offsetWidth; inp.classList.add('shake'); toast('Schon eingetragen'); inp.select(); return; }
    if ([...mergedList().map(x => x.t), t].join('\n').length > 1000) { toast('Die Liste ist voll'); return; }
    listDraft.push(t); inp.value = ''; syncListDraft(); renderListChips(); sendTeamList(); inp.focus();
  };
  inp.oninput = syncListDraft;
  renderListChips(); syncListDraft();
}
/* Nach dem Zeitfenster entscheidet der Server; wer zuerst fragt (Handy, Host oder Beamer), löst es aus */
function scheduleSettle(ms = 0, tries = 0) {
  const key = activeRoundKey;
  clearTimeout(settleTimer);
  settleTimer = setTimeout(async () => {
    if (!current.code || activeRoundKey !== key) return;
    try {
      const r = await rpc('settle_buzzer', { p_code: current.code });
      if (r && r.wait_ms > 0 && tries < 8) { scheduleSettle(r.wait_ms, tries + 1); return; }
    } catch { if (tries < 8) { scheduleSettle(400, tries + 1); return; } }
    refreshState();
  }, Math.max(0, ms) + 40);
}
const SUBMIT_BUTTONS = ['submitAnswer', 'angleSubmit', 'pinSubmit', 'colorSubmit', 'tempoSubmit'];
async function submitCurrentAnswer(auto = false, text = null) {
  if (autoSubmitBusy || mySubmission || submittedRound === activeRoundKey) return;
  autoSubmitBusy = true;
  let answer = text ?? (colorTaskOf(activeQuestion) ? (colorDraft?.qid === activeQuestion.id && colorDraft.touched ? draftHex() : '') : isTempo(activeQuestion) ? tempoDraftAnswer()
    : isPin(activeQuestion) ? (pinDraft?.qid === activeQuestion.id ? geoText(pinDraft.lat, pinDraft.lon) : '') : draftAnswer);
  if (isFinalActive()) answer = `Einsatz ${myWager ?? 0} | ${answer}`;
  const btns = SUBMIT_BUTTONS.map($).filter(Boolean); btns.forEach(b => { b.disabled = true; });
  try {
    await rpc('submit_answer', teamArgs({ p_answer: answer }));
    submittedRound = activeRoundKey; submittedAt = performance.now(); vibrate(30);
  } catch (e) {
    if (auto && /schon geantwortet|Zeit ist abgelaufen/i.test(errText(e))) { /* ein anderes Handy war schneller oder die Nachfrist ist vorbei */ }
    else showError(e);
    btns.forEach(b => { if (b.isConnected) b.disabled = false; });
    if ($('pinSubmit') && pinDraft?.qid !== activeQuestion?.id) $('pinSubmit').disabled = true;   // ohne Pin bleibt er gesperrt
  } finally { autoSubmitBusy = false; }
  await refreshState();
}
/* Multiple Choice ändern: nur solange nicht aufgedeckt, die Zeit läuft und noch nicht bewertet ist */
function mcChangeable() {
  const q = activeQuestion, rem = remainingSeconds();
  return !!(q && mySubmission && parseMC(q.prompt) && !isFinalActive() && !roomState?.question_revealed && ui.solution?.qid !== q.id
    && rem != null && rem > 0 && lastGrade?.rk !== activeRoundKey);
}
/* Textantworten ändern (F22): wie Multiple Choice nur bei «Alle antworten», solange die Zeit läuft und nichts bewertet ist */
let textEdit = null;
function textChangeable() {
  const q = activeQuestion, rem = remainingSeconds();
  return !!(q && mySubmission && qType(q) === 'all' && !parseMC(q.prompt) && !parseList(q.prompt) && !colorTaskOf(q) && !isTempo(q) && !isAngle(q) && !isPin(q) && !isCompass(q) && !isChain(q)
    && !isFinalActive() && !roomState?.question_revealed && ui.solution?.qid !== q.id && rem != null && rem > 0 && lastGrade?.rk !== activeRoundKey);
}
async function saveTextEdit() {
  const v = $('editAnswer')?.value ?? '';
  if (mcChangeBusy) return; mcChangeBusy = true;
  try { await rpc('change_answer', teamArgs({ p_answer: v.trim() })); vibrate(20); textEdit = null; }
  catch (e) { toast(errText(e)); textEdit = null; }
  finally { mcChangeBusy = false; }
  await refreshState(); render();
}
let mcChangeBusy = false;
async function changeMcAnswer(btn, answer) {
  if (mcChangeBusy) return; mcChangeBusy = true;
  document.querySelectorAll('#playerBody [data-mc]').forEach(x => x.classList.toggle('is-chosen', x === btn));
  try { await rpc('change_answer', teamArgs({ p_answer: answer })); vibrate(20); }
  catch (e) { toast(errText(e)); }
  finally { mcChangeBusy = false; }
  await refreshState();
}
function setWager(amount) {
  if (!ui.final) return;
  const me = getTeam(current.teamId); const maxW = Math.max(0, me?.score || 0);
  myWager = Math.max(0, Math.min(maxW, Math.round(amount) || 0)); wagerDraft = null;
  storageSet('moquizWager:' + current.roomId + ':' + ui.final.qid, String(myWager));
  sendBroadcast('wager', { teamId: current.teamId, amount: myWager, qid: ui.final.qid });
  vibrate(30); render();
}
const teamLink = () => location.protocol + '//' + joinHost() + '/?team#' + encodeToken({ r: current.roomId, c: current.code, t: current.teamId, k: current.teamToken });
function openTeamPhone() { $('teamPhoneQr').innerHTML = qrSvg(teamLink(), 'QR-Code für ein weiteres Handy'); $('teamPhoneModal').classList.remove('hidden'); }
async function leavePlayerConfirm() {
  if (current.extra) { if (!(await askConfirm('Dieses Handy abmelden? Euer Team spielt auf den anderen Handys weiter.', { ok: 'Abmelden' }))) return; }
  else {
    const drawn = roomState?.phase === 'lobby' && Array.isArray(getTeam(current.teamId)?.members);
    if (!(await askConfirm(drawn ? 'Raum verlassen? Euer Team wird wieder frei und kann neu angetippt werden.' : 'Raum verlassen? Ihr könnt nur als neues Team zurück.', { ok: 'Verlassen', danger: true }))) return;
    if (drawn) { try { await rpc('player_release_team', teamArgs()); } catch { /* Team ist ohnehin weg */ } }
  }
  const code = current.code;
  leaveRoom(); show('home');
  if (code) { $('joinCode').value = code; loadJoinDraw(); }
}

/* =========================================================
   Editor
   ========================================================= */
function newQuestion(points = 100) { return { prompt: '', correct_answer: '', image_url: null, _imageFile: null, _imagePreview: null, audio_url: null, _audioFile: null, _audioPreview: null, points, question_type: 'all', duration_seconds: 45, format: 'text', options: ['', '', '', ''], correctLetter: 'A', unit: '', listSource: 'ch', listText: '', color_task: null, colorPick: null, colorTol: 18 }; }
function newCategory(title = 'Kategorie') { return { title, question_type: 'all', questions: [newQuestion(100)] }; }
function templateBoard5x5() { return Array.from({ length: 5 }, (_, ci) => ({ title: 'Kategorie ' + (ci + 1), question_type: 'all', questions: Array.from({ length: 5 }, (_, qi) => newQuestion((qi + 1) * 100)) })); }
function fromStoredQuestion(q) {
  const imageText = imageCaption(q); if (imageText) q = { ...q, prompt: q.prompt.replace(CAPTION_RE, '') };
  const base = { ...newQuestion(q.points), imageText, prompt: q.prompt || '', correct_answer: q.correct_answer || '', image_url: q.image_url || null, audio_url: q.audio_url || null, points: q.points, question_type: q.question_type || 'all', duration_seconds: 45 };
  const ct = colorTaskOf(q);
  if (ct) { Object.assign(base, { format: 'color', color_task: ct, colorPick: Array.isArray(ct.pick) ? ct.pick : null, colorTol: Number(ct.tol) || 18 }); return base; }
  const tp = parseTempo(q.prompt);
  if (tp) { const bpm = tempoTarget(q.correct_answer); Object.assign(base, { format: 'tempo', prompt: tp.text, correct_answer: bpm ? String(Math.round(bpm * 10) / 10) : '' }); return base; }
  const an = parseAngle(q.prompt);
  if (an) { Object.assign(base, { format: 'angle', prompt: an.text }); return base; }
  const pn = parsePin(q.prompt);
  const cp = parseCompass(q.prompt);
  if (cp) {
    const g = parseGeo(q.correct_answer), d = cardinalDeg(q.correct_answer);
    Object.assign(base, { format: 'compass', prompt: cp.text, compassMode: g ? 'place' : 'dir', compassDir: d != null ? cardinalShort(d) : 'N', pinMap: cp.map, pinLat: g?.lat ?? null, pinLon: g?.lon ?? null, pinLabel: g?.label || '' });
    return base;
  }
  if (pn) { const g = parseGeo(q.correct_answer); Object.assign(base, { format: 'pin', prompt: pn.text, pinMap: pn.map, pinLat: g?.lat ?? null, pinLon: g?.lon ?? null, pinLabel: g?.label || '' }); return base; }
  const mc = parseMC(q.prompt);
  if (mc) {
    const opts = mc.options.map(o => o.text); while (opts.length < 4) opts.push('');
    let cl = mcLetter(q.correct_answer); if (!cl) cl = mc.options.find(o => normAnswer(o.text) === normAnswer(q.correct_answer))?.letter || 'A';
    Object.assign(base, { format: 'mc', prompt: mc.text, options: opts, correctLetter: cl });
  } else if (parseList(q.prompt) || parseChain(q.prompt)) {
    const custom = !LIST_BUILTIN[String(q.correct_answer || '').trim()];
    Object.assign(base, { format: parseChain(q.prompt) ? 'chain' : 'list', prompt: (parseList(q.prompt) || parseChain(q.prompt)).text, listSource: custom ? 'custom' : 'ch', listText: custom ? q.correct_answer : '', correct_answer: '' });
  } else if (parseEstimate(q.prompt)) {
    const est = parseEstimate(q.prompt); Object.assign(base, { format: 'estimate', prompt: est.text, unit: est.unit });
  } else if (q.audio_url) base.format = 'audio';
  else if (outlineCodeOf(q.image_url)) Object.assign(base, { format: 'outline', outlineCode: outlineCodeOf(q.image_url) });
  else if (isOwnOutline(q)) { const o = splitOriginal(q.correct_answer); Object.assign(base, { format: 'outline', outlineMode: 'bild', outlineOrig: o.url, correct_answer: o.text }); }
  else if (q.image_url) base.format = 'image';
  return base;
}
function markDirty(v = true) { builderDirty = v; $('dirtyNote').classList.toggle('hidden', !v); $('saveQuiz')?.classList.toggle('is-dirty', !!v); if (v) { saveDraftSoon(); recordEdit(); } else dropDraft(); }
/* Rückgängig und Wiederholen im Editor: bis 50 Schritte pro Editor-Sitzung. Schnell aufeinanderfolgende
   Änderungen (Tippen) zählen als ein Schritt. Dateien (File) werden nicht kopiert, nur weitergereicht. */
const HIST_MAX = 50, HIST_GAP = 800;
let histUndo = [], histRedo = [], histCur = null, histAt = 0, histMuted = false;
function cloneBoard(v) {
  if (Array.isArray(v)) return v.map(cloneBoard);
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) { const o = {}; for (const k in v) o[k] = cloneBoard(v[k]); return o; }
  return v;
}
function resetHistory() { histUndo = []; histRedo = []; histCur = builderState ? cloneBoard(builderState) : null; histAt = 0; syncHistoryButtons(); }
function recordEdit() {
  if (histMuted || !builderState || !histCur) return;
  const now = Date.now();
  if (now - histAt > HIST_GAP) { histUndo.push(histCur); if (histUndo.length > HIST_MAX) histUndo.shift(); }
  histAt = now; histRedo = []; histCur = cloneBoard(builderState); syncHistoryButtons();
}
function syncHistoryButtons() {
  if (!$('undoEdit')) return;
  $('undoEdit').disabled = !histUndo.length; $('redoEdit').disabled = !histRedo.length;
}
function stepHistory(dir) {
  const from = dir < 0 ? histUndo : histRedo, to = dir < 0 ? histRedo : histUndo;
  if (!from.length || !builderState) return;
  to.push(cloneBoard(builderState));
  const s = from.pop(), keep = { id: builderState.id, _serverAt: builderState._serverAt };
  builderState = Object.assign(cloneBoard(s), keep); histCur = cloneBoard(builderState); histAt = 0;
  $('quizTitle').value = builderState.title || '';
  histMuted = true; try { renderCategoryEditors(); markDirty(true); } finally { histMuted = false; }
  syncHistoryButtons(); toast(dir < 0 ? 'Rückgängig gemacht' : 'Wiederholt');
}
function resetDirty() { builderDirty = false; $('dirtyNote').classList.add('hidden'); $('saveQuiz').classList.remove('is-dirty'); }
/* Entwurf: Änderungen im Editor landen laufend im Browser, damit ein Absturz oder ein versehentliches
   Schliessen nichts kostet. Neue, noch nicht hochgeladene Bild- und Audiodateien gehören nicht dazu. */
const draftKey = () => `moquizDraft:${authUser?.id || 'gast'}:${builderState?.id || 'neu'}`;
function saveDraftSoon() {
  clearTimeout(saveDraftSoon.t);
  saveDraftSoon.t = setTimeout(() => {
    if (!builderState || !builderDirty) return;
    try { localStorage.setItem(draftKey(), JSON.stringify({ t: Date.now(), state: builderState }, (k, v) => k.startsWith('_') ? undefined : v)); } catch { /* voll oder gesperrt */ }
  }, 500);
}
function dropDraft(key = builderState ? draftKey() : null) { clearTimeout(saveDraftSoon.t); try { if (key) localStorage.removeItem(key); } catch { /* egal */ } }
async function offerDraft() {
  let d = null; try { d = JSON.parse(localStorage.getItem(draftKey()) || 'null'); } catch { /* egal */ }
  if (!d?.state?.categories?.length || Date.now() - d.t > 14 * 864e5) return;
  const fmt = t => new Date(t).toLocaleString('de-CH', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const serverAt = builderState._serverAt ? Date.parse(builderState._serverAt) : null;
  /* Ist die Version auf dem Server neuer als der Entwurf (z.B. auf einem anderen Gerät gespeichert), warnt der Dialog
     deutlich, und die vorausgewählte Schaltfläche behält die Version auf dem Server */
  const newer = serverAt != null && serverAt > d.t;
  const detail = `Entwurf zuletzt geändert: ${fmt(d.t)}\nVersion auf dem Server: ${serverAt != null ? fmt(serverAt) : 'noch nie gespeichert'}`;
  const keep = await askConfirm('Es gibt einen nicht gespeicherten Entwurf für dieses Quiz. Wiederherstellen?', newer
    ? { detail, warn: 'Achtung: Die Version auf dem Server ist neuer als dieser Entwurf. Wer den Entwurf wiederherstellt und speichert, überschreibt die neuere Version.', ok: 'Entwurf trotzdem wiederherstellen', cancel: 'Version auf dem Server behalten', focusCancel: true }
    : { detail, ok: 'Wiederherstellen', cancel: 'Verwerfen' });
  if (keep) {
    builderState = { ...d.state, id: builderState.id, _serverAt: builderState._serverAt }; builderOpen = new Set(); builderCatOpen = new Set([0]);
    openBuilderEditor(); histMuted = true; markDirty(true); histMuted = false;
  } else dropDraft();
}
/* Versionen auf dem Server: vor jedem Speichern legt die Datenbank den bisherigen Stand ab (30 pro Quiz) */
const fmtStamp = t => new Date(t).toLocaleString('de-CH', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
let versionsFocus = null;
async function openVersions() {
  versionsFocus = document.activeElement;
  $('versionsModal').classList.remove('hidden'); setMsg('versionsError');
  const list = $('versionsList');
  if (!builderState?.id) { list.innerHTML = '<p class="muted">Dieses Quiz ist noch nicht gespeichert. Versionen entstehen ab dem zweiten Speichern.</p>'; $('closeVersions').focus(); return; }
  list.innerHTML = '<p class="muted">Lade …</p>'; $('closeVersions').focus();
  try {
    const vs = await rpc('list_quiz_versions', { p_quiz_set_id: builderState.id });
    list.innerHTML = vs.length ? `<ul class="version-rows">${vs.map(v => `<li class="version-row">
        <div class="version-meta"><b>${safe(fmtStamp(v.created_at))}</b><span>${safe(v.title)}</span><span class="muted">${plural(v.categories, 'Kategorie', 'Kategorien')}, ${plural(v.questions, 'Frage', 'Fragen')}</span></div>
        <button class="btn secondary" type="button" data-restore="${safe(v.id)}" data-when="${safe(fmtStamp(v.created_at))}">Wiederherstellen</button>
      </li>`).join('')}</ul>`
      : '<p class="muted">Noch keine Versionen. Beim nächsten Speichern wird der jetzige Stand auf dem Server als erste Version abgelegt.</p>';
    list.querySelectorAll('[data-restore]').forEach(b => b.onclick = () => restoreVersion(b.dataset.restore, b.dataset.when));
  } catch (e) { list.innerHTML = ''; setMsg('versionsError', errText(e)); }
}
function closeVersions() { $('versionsModal').classList.add('hidden'); versionsFocus?.focus?.(); }
async function restoreVersion(vid, when) {
  const ok = await askConfirm(`Version vom ${when} wiederherstellen?`, {
    detail: 'Der aktuelle Stand auf dem Server wird vorher selbst als Version abgelegt. So lässt sich auch das Wiederherstellen rückgängig machen.',
    warn: builderDirty ? 'Nicht gespeicherte Änderungen im Editor gehen dabei verloren.' : '', ok: 'Wiederherstellen', cancel: 'Abbrechen', focusCancel: true });
  if (!ok) return;
  try {
    await rpc('restore_quiz_version', { p_quiz_set_id: builderState.id, p_version_id: vid });
    dropDraft(); boardQuizId = null; closeVersions();
    const id = builderState.id; await editQuiz(id, { noDraft: true }); toast('Version wiederhergestellt');
  } catch (e) { setMsg('versionsError', errText(e)); }
}
/* Meldung mit «Rückgängig» (z.B. nach dem Löschen einer Frage) */
function undoToast(text, onUndo, ms = 6000) {
  const el = $('toast'); el.innerHTML = `<span>${safe(text)}</span><button type="button" class="toast-undo">Rückgängig</button>`;
  el.classList.remove('hidden'); clearTimeout(toast.t);
  el.querySelector('button').onclick = () => { el.classList.add('hidden'); onUndo(); };
  toast.t = setTimeout(() => el.classList.add('hidden'), ms);
}
window.addEventListener('beforeunload', e => { if (builderDirty && !$('builder').classList.contains('hidden')) { e.preventDefault(); e.returnValue = ''; } });
function openBuilder(returnTo = current.mode === 'host' ? 'host' : 'home') {
  if (!requireAccount(() => openBuilder(returnTo))) return;
  builderReturn = returnTo; show('builder');
  $('builderLibrary').classList.remove('hidden'); $('builderEditor').classList.add('hidden');
  renderQuizLibrary();
}
function closeBuilder() {
  document.querySelectorAll("#builder audio").forEach(a => a.pause());
  show(builderReturn === 'host' && current.mode === 'host' ? 'host' : 'home');
  if (builderReturn === 'host' && current.mode === 'host') { renderHostLobby.loaded = false; loadQuizSets().catch(() => {}).finally(() => refreshState()); }
}
async function renderQuizLibrary() {
  setMsg('libraryError');
  try { await loadQuizSets(); } catch (e) { setMsg('libraryError', errText(e)); return; }
  $('quizLibrary').innerHTML = quizSets.length
    ? quizSets.map(q => `<article class="library-item">
        <h3 class="lib-title" title="${safe(q.title)}">${safe(q.title)}</h3>
        <div class="library-actions">
          <button class="btn yellow" type="button" onclick="playQuiz('${q.id}')">Spielen</button>
          <button class="btn secondary" type="button" onclick="editQuiz('${q.id}')">Bearbeiten</button>
          <div class="lib-more-wrap">
            <button class="btn ghost lib-more" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Weitere Aktionen für ${safe(q.title)}">⋯</button>
            <div class="lib-menu profile-menu hidden" role="menu">
              <button class="pm-item" role="menuitem" type="button" onclick="shareQuiz('${q.id}')">Teilen</button>
              <button class="pm-item" role="menuitem" type="button" onclick="duplicateQuiz('${q.id}')">Kopieren</button>
              <button class="pm-item lib-delete" role="menuitem" type="button" onclick="deleteQuiz('${q.id}')">Löschen</button>
            </div>
          </div>
        </div>
      </article>`).join('')
    : '<div class="empty-state"><p><strong>Noch kein Quiz gespeichert.</strong></p></div>';
}
/* Teamzeile in der Host-Steuerung: Klick auf den Namen öffnet «Umbenennen» und «Entfernen».
   Das Menü hängt am body, damit es nicht in der scrollenden Teamliste abgeschnitten wird. */
function closeTeamMenu(focusBack = false) {
  const m = document.getElementById('teamMenu'); if (!m) return;
  const btn = document.querySelector(`[data-team-menu="${m.dataset.team}"]`);
  m.remove(); if (btn) { btn.setAttribute('aria-expanded', 'false'); if (focusBack) btn.focus(); }
}
function openTeamMenu(btn, viaKey) {
  const id = btn.dataset.teamMenu, again = document.getElementById('teamMenu')?.dataset.team === id;
  closeTeamMenu(); if (again) return;
  const m = document.createElement('div');
  m.id = 'teamMenu'; m.className = 'profile-menu team-menu'; m.setAttribute('role', 'menu'); m.dataset.team = id;
  m.innerHTML = `<button type="button" class="pm-item" role="menuitem" data-act="rename">Umbenennen</button><button type="button" class="pm-item pm-danger" role="menuitem" data-act="remove">Entfernen</button>`;
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect(), mh = m.offsetHeight, mw = m.offsetWidth;
  const top = r.bottom + 4 + mh > innerHeight - 8 ? r.top - 4 - mh : r.bottom + 4;
  m.style.top = Math.max(8, top) + 'px'; m.style.left = Math.max(8, Math.min(r.left, innerWidth - mw - 8)) + 'px';
  btn.setAttribute('aria-expanded', 'true');
  m.onclick = ev => { const a = ev.target.closest('[data-act]'); if (!a) return; closeTeamMenu(); a.dataset.act === 'rename' ? renameTeam(id) : removeTeam(id); };
  if (viaKey) m.querySelector('.pm-item').focus();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-team-menu]');
  if (b) { openTeamMenu(b, e.detail === 0); return; }
  if (!e.target.closest('#teamMenu')) closeTeamMenu();
});
document.addEventListener('keydown', e => {
  if (!document.getElementById('teamMenu')) return;
  if (e.key === 'Escape') { e.stopPropagation(); closeTeamMenu(true); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const its = [...document.querySelectorAll('#teamMenu .pm-item')], k = its.indexOf(document.activeElement); its[(k + (e.key === 'ArrowDown' ? 1 : its.length - 1)) % its.length].focus(); e.preventDefault(); }
}, true);
addEventListener('scroll', () => closeTeamMenu(), true);
/* «⋯»-Menü in «Meine Quizzes»: öffnet per Klick, schliesst bei Klick ausserhalb, Esc und nach der Auswahl */
function closeLibMenus(except = null) {
  document.querySelectorAll('.lib-menu:not(.hidden)').forEach(m => { if (m !== except) { m.classList.add('hidden'); m.previousElementSibling?.setAttribute('aria-expanded', 'false'); } });
}
document.addEventListener('click', e => {
  const more = e.target.closest('.lib-more');
  if (more) { const menu = more.nextElementSibling, open = menu.classList.contains('hidden'); closeLibMenus(menu); menu.classList.toggle('hidden', !open); more.setAttribute('aria-expanded', String(open)); if (open && e.detail === 0) menu.querySelector('.pm-item')?.focus(); return; }
  if (e.target.closest('.lib-menu .pm-item') || !e.target.closest('.lib-menu')) closeLibMenus();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.lib-menu:not(.hidden)')) { const m = document.querySelector('.lib-menu:not(.hidden)'); closeLibMenus(); m.previousElementSibling?.focus(); } });
function startNewQuiz() {
  if (!requireAccount(startNewQuiz)) return;
  builderState = { id: null, title: '', categories: templateBoard5x5() }; builderOpen = new Set(['0:0']); builderCatOpen = new Set([0]); openBuilderEditor(); resetDirty(); offerDraft();
}
async function editQuiz(id, { noDraft = false } = {}) {
  if (!requireAccount(() => editQuiz(id))) return;
  try {
    const raw = await rpc('get_quiz_set_for_edit', { p_quiz_set_id: id, p_owner_secret: '' });
    builderState = { id: raw.id, title: raw.title, _serverAt: raw.updated_at || null, categories: (raw.categories || []).map(c => ({ title: c.title, color: c.color || null, image_url: c.image_url || null, question_type: categoryType(c.questions || []), questions: (c.questions || []).map(fromStoredQuestion) })) };
    builderOpen = new Set(); builderCatOpen = new Set([0]); openBuilderEditor(); resetDirty(); if (!noDraft) offerDraft();
  } catch (e) { setMsg('libraryError', errText(e)); }
}
/* Quiz teilen: Der Link schenkt eine eigene Kopie. Wer ihn öffnet, sieht eine Vorschau ohne Fragen und Lösungen
   und übernimmt angemeldet eine unabhängige Kopie in seine Quizze. Der Besitzer kann den Link zurückziehen. */
const shareUrl = token => location.origin + '/teilen/' + token;
function shareModal() {
  let el = $('shareModal');
  if (!el) { el = document.createElement('div'); el.id = 'shareModal'; el.className = 'modal hidden'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'shareTitle'); document.body.appendChild(el); el.addEventListener('click', e => { if (e.target === el) el.classList.add('hidden'); }); }
  return el;
}
async function shareQuiz(id) {
  if (!requireAccount(() => shareQuiz(id))) return;
  const title = quizSets.find(q => q.id === id)?.title || 'Quiz';
  let token;
  try { token = await rpc('quiz_share_token', { p_quiz_set_id: id, p_create: true }); }
  catch (e) { setMsg('libraryError', errText(e)); return; }
  const el = shareModal(), url = shareUrl(token);
  el.innerHTML = `<div class="modal-card share-card"><div class="section-title"><h3 id="shareTitle">«${safe(title)}» teilen</h3></div>
    <p class="field-help" style="margin-top:0">Wer diesen Link öffnet, kann eine eigene Kopie in sein Konto übernehmen und sie frei ändern. Dein Quiz bleibt unverändert. Die Kopie enthält alle Fragen und Lösungen.</p>
    <label for="shareLink">Link</label><input id="shareLink" readonly value="${safe(url)}">
    <div class="dlg-actions share-actions">
      <button class="btn ghost lib-delete" id="shareRevoke" type="button">Link zurückziehen</button>
      <span class="share-spacer"></span>
      ${navigator.share ? '<button class="btn secondary" id="shareNative" type="button">Teilen …</button>' : ''}
      <button class="btn primary" id="shareCopy" type="button">Link kopieren</button>
    </div>
    <button class="btn ghost share-close" id="shareClose" type="button">Schliessen</button></div>`;
  el.classList.remove('hidden');
  const close = () => el.classList.add('hidden');
  $('shareClose').onclick = close;
  $('shareLink').onfocus = e => e.target.select();
  $('shareCopy').onclick = () => copyText(url, 'Teilen-Link kopiert');
  if ($('shareNative')) $('shareNative').onclick = () => navigator.share({ title: 'MOQUIZ: ' + title, text: 'Hier ist mein Quiz «' + title + '» für MOQUIZ:', url }).catch(() => {});
  $('shareRevoke').onclick = async () => {
    close();
    if (!(await askConfirm('Link zurückziehen? Der Link funktioniert danach nicht mehr. Wer das Quiz schon übernommen hat, behält seine Kopie.', { ok: 'Zurückziehen', danger: true }))) { el.classList.remove('hidden'); return; }
    try { await rpc('revoke_quiz_share', { p_quiz_set_id: id }); toast('Link zurückgezogen'); }
    catch (e) { setMsg('libraryError', errText(e)); }
  };
}
async function openSharedQuiz(token) {
  const el = shareModal();
  el.innerHTML = `<div class="modal-card share-card"><p class="field-help">Quiz wird geladen …</p></div>`; el.classList.remove('hidden');
  let pv;
  try { pv = await rpc('shared_quiz_preview', { p_token: token }); }
  catch (e) {
    el.innerHTML = `<div class="modal-card share-card"><div class="section-title"><h3 id="shareTitle">Quiz übernehmen</h3></div><p class="error" role="alert">${safe(errText(e))}</p>
      <p class="field-help">Bitte die Person, die dir den Link geschickt hat, um einen neuen.</p><div class="dlg-actions"><button class="btn primary" id="shareClose" type="button">Schliessen</button></div></div>`;
    $('shareClose').onclick = () => el.classList.add('hidden'); return;
  }
  const cats = pv.categories || [], n = Number(pv.questions) || 0;
  el.innerHTML = `<div class="modal-card share-card"><div class="section-title"><h3 id="shareTitle">Quiz übernehmen</h3></div>
    <p class="share-quiz-title">«${safe(pv.title)}»</p>
    <p class="field-help" style="margin-top:0">${cats.length} ${cats.length === 1 ? 'Kategorie' : 'Kategorien'} · ${n} ${n === 1 ? 'Frage' : 'Fragen'}</p>
    ${cats.length ? `<ul class="share-cats">${cats.map(c => `<li>${safe(c)}</li>`).join('')}</ul>` : ''}
    <p class="field-help">${pv.own ? 'Das ist dein eigenes Quiz. Du kannst trotzdem eine Kopie anlegen.' : 'Du erhältst eine eigene Kopie in deinen Quizzen und kannst sie frei ändern. Das Original bleibt bei der Person, die dir den Link geschickt hat.'}${authUser ? '' : ' Zum Übernehmen meldest du dich an oder erstellst ein Konto.'}</p>
    <div class="error" id="shareError" role="alert"></div>
    <div class="dlg-actions"><button class="btn ghost" id="shareClose" type="button">Abbrechen</button><button class="btn primary" id="shareImport" type="button">${pv.own ? 'Kopie anlegen' : 'In meine Quizze übernehmen'}</button></div></div>`;
  $('shareClose').onclick = () => el.classList.add('hidden');
  $('shareImport').onclick = () => importSharedQuiz(token, pv.title);
}
async function importSharedQuiz(token, title) {
  if (!requireAccount(() => { $('shareModal')?.classList.remove('hidden'); importSharedQuiz(token, title); })) { $('shareModal')?.classList.add('hidden'); return; }
  const btn = $('shareImport'); if (btn) btn.disabled = true;
  try {
    await rpc('import_shared_quiz', { p_token: token });
    $('shareModal')?.classList.add('hidden');
    try { await loadQuizSets(); } catch { /* Liste lädt der Editor selbst */ }
    openBuilder('home'); toast('«' + title + '» liegt jetzt in deinen Quizzen.', 4000);
  } catch (e) { if (btn) btn.disabled = false; if ($('shareError')) setMsg('shareError', errText(e)); else toast(errText(e), 5000); }
}
async function duplicateQuiz(id) {
  try {
    const raw = await rpc('get_quiz_set_for_edit', { p_quiz_set_id: id, p_owner_secret: '' });
    const created = await rpc('create_quiz_set', { p_title: raw.title + ' (Kopie)' });
    const board = (raw.categories || []).map(c => ({ title: c.title, questions: (c.questions || []).map(q => ({ prompt: q.prompt || '', correct_answer: q.correct_answer || '', image_url: q.image_url || null, audio_url: q.audio_url || null, color_task: q.color_task || null, points: q.points, question_type: q.question_type, duration_seconds: 45 })) }));
    await rpc('save_quiz_set', { p_quiz_set_id: created[0].quiz_set_id, p_owner_secret: '', p_title: raw.title + ' (Kopie)', p_board: board });
    toast('Kopie erstellt'); renderQuizLibrary();
  } catch (e) { setMsg('libraryError', errText(e)); }
}
function openBuilderEditor() {
  $('builderLibrary').classList.add('hidden'); $('builderEditor').classList.remove('hidden');
  $('builderHeading').textContent = builderState.id ? 'Quiz bearbeiten' : 'Neues Quiz';
  $('quizTitle').value = builderState.title; setMsg('builderError'); catLookOpen = new Set(); renderCategoryEditors(); resetHistory();
}
/* Editor: Kategorien zum Ausklappen, Fragen als Zeilen, Format bestimmt die Felder */
let builderCatOpen = new Set([0]);
const FORMAT_GROUPS = [['Text', ['text', 'mc', 'estimate']], ['Listen', ['list', 'chain']], ['Bild und Ton', ['color', 'image', 'outline', 'audio', 'tempo']], ['Mit dem Handy', ['angle', 'pin', 'compass']]];
const FORMATS = [['text', 'Freitext'], ['mc', 'Multiple Choice'], ['estimate', 'Schätzfrage'], ['list', 'Aufzählen'], ['chain', 'Reihum'], ['color', 'Farbe'], ['image', 'Bild'], ['outline', 'Umrisse'], ['audio', 'Audio'], ['tempo', 'Tempo'], ['angle', 'Winkel'], ['pin', 'Karte'], ['compass', 'Kompass']];
const ICON_TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_CHEV = '<svg class="chev" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const trashBtn = (onclick, label) => `<button class="icon-btn danger" type="button" onclick="${onclick}" aria-label="${label}" title="${label}">${ICON_TRASH}</button>`;
const fileButton = (label, accept, attr) => `<label class="btn ghost smallbtn file-btn">${label}<input type="file" class="file-input" accept="${accept}" ${attr}></label>`;
const IMG_ACCEPT = 'image/*,.heic,.heif,.avif';
const AUDIO_ACCEPT = 'audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/ogg,audio/webm,.mp3,.m4a,.aac,.wav,.ogg';
const ICON_UP = '<svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 6.5l5-5 5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_GRIP = '<svg viewBox="0 0 10 16" aria-hidden="true"><g fill="currentColor"><circle cx="2.5" cy="3" r="1.4"/><circle cx="7.5" cy="3" r="1.4"/><circle cx="2.5" cy="8" r="1.4"/><circle cx="7.5" cy="8" r="1.4"/><circle cx="2.5" cy="13" r="1.4"/><circle cx="7.5" cy="13" r="1.4"/></g></svg>';
/* Fragen verschieben: Die Frage wandert, die Punkte bleiben an ihrem Platz.
   So wird eine schwierigere Frage einfach weiter nach unten (mehr Punkte) gezogen. */
let movedKey = null;
function moveQuestion(ci, from, to) {
  const qs = builderState.categories[ci].questions;
  if (to < 0 || to >= qs.length || from === to) return;
  const slots = qs.map(q => q.points), open = qs.map((_, i) => builderOpen.has(ci + ':' + i));
  const [q] = qs.splice(from, 1); qs.splice(to, 0, q);
  const [o] = open.splice(from, 1); open.splice(to, 0, o);
  qs.forEach((x, i) => { x.points = slots[i]; builderOpen.delete(ci + ':' + i); if (open[i]) builderOpen.add(ci + ':' + i); });
  movedKey = ci + ':' + to; markDirty(); renderCategoryEditors();
}
/* Kategorien verschieben: Reihenfolge im Editor = Reihenfolge der Spalten auf dem Board (links nach rechts).
   Offene Kategorien und Fragen bleiben offen, auch wenn sich ihre Nummer ändert. */
let movedCat = null;
function moveCategory(from, to) {
  const cats = builderState.categories;
  if (to < 0 || to >= cats.length || from === to) return;
  const order = cats.map((_, i) => i); order.splice(to, 0, order.splice(from, 1)[0]);
  const newOf = new Map(order.map((old, now) => [old, now]));
  cats.splice(to, 0, cats.splice(from, 1)[0]);
  builderCatOpen = new Set([...builderCatOpen].map(i => newOf.get(i)));
  builderOpen = new Set([...builderOpen].map(k => { const [ci, qi] = k.split(':'); return newOf.get(+ci) + ':' + qi; }));
  movedCat = to; markDirty(); renderCategoryEditors();
}
function questionSummary(q) {
  const fmt = { mc: 'Multiple Choice', estimate: 'Schätzfrage', list: 'Aufzählen', color: 'Farbe', image: 'Bild', audio: 'Audio', tempo: 'Tempo', angle: 'Winkel', pin: 'Karte', compass: 'Kompass' }[q.format] || '';
  const tags = fmt;
  const preview = q.prompt ? q.prompt.slice(0, 70) + (q.prompt.length > 70 ? '…' : '') : 'Noch leer';
  return `<span class="q-pts">${Number(q.points) || 0}</span><span class="q-prev ${q.prompt ? '' : 'muted'}">${safe(preview)}</span>${tags ? `<span class="q-tags">${safe(tags)}</span>` : ''}${ICON_CHEV}`;
}
function imageBlock(q, key, ci, qi) {
  const img = q._imagePreview || q.image_url || '';
  return `<div class="media-row"><span class="media-label">Bild</span>${fileButton(img ? 'Anderes Bild' : 'Bild wählen', IMG_ACCEPT, `data-img="${key}"`)}${img ? trashBtn(`removeQuestionImage(${ci},${qi})`, 'Bild entfernen') : ''}${q._imageBusy ? '<span class="media-note">Bild wird vorbereitet …</span>' : ''}</div>${q._imageError ? `<p class="error media-error" role="alert">${safe(q._imageError)}</p>` : ''}
    ${img && q.format !== 'color' ? `<div class="image-preview img-frame"><img src="${safe(img)}" alt="Vorschau"><span class="img-caption ${q.imageText ? '' : 'hidden'}" data-caption-preview="${key}">${safe(q.imageText || '')}</span></div>
      <label for="it-${key}">Text auf dem Bild <span class="label-opt">freiwillig, z.B. «1987» oder «Wer wohnt hier?»</span></label><input id="it-${key}" data-q="${key}:imageText" maxlength="80" value="${safe(q.imageText || '')}" placeholder="Erscheint als Schriftzug unten auf dem Bild">` : ''}`;
}
function audioBlock(q, key, ci, qi) {
  const aud = q._audioPreview || q.audio_url || '';
  return `<div class="media-row"><span class="media-label">Audio</span>${fileButton(aud ? 'Anderes Audio' : 'Audio wählen', AUDIO_ACCEPT, `data-audio="${key}"`)}${aud ? trashBtn(`removeQuestionAudio(${ci},${qi})`, 'Audio entfernen') : ''}</div>
    ${aud ? `<audio class="audio-preview" controls preload="none" src="${safe(aud)}"></audio>` : ''}`;
}
/* Karte mit Nadel im Editor (Kartenfrage und Kompass zu einem Ort) */
function pinEditorHtml(q, key, title) {
  return `<label>Karte</label><div class="segmented" role="group" aria-label="Karte">${Object.values(MAPS).map(M => `<button type="button" data-pin-mapkey="${key}:${M.key}" aria-pressed="${(q.pinMap || 'schweiz') === M.key}">${M.name}</button>`).join('')}</div>
      <label>${title}</label><div class="pin-edit pin-map is-zoomable">${mapSvg(q.pinLat != null ? pinMarker(q.pinLat, q.pinLon, { cls: 'is-solution', size: 1.2, map: q.pinMap }) : '', { attrs: `data-pinmap="${key}"`, map: q.pinMap })}${mapZoomButtons(false)}${mapInsetHtml(q.pinMap)}${mapCredit(q.pinMap)}</div>
      <p class="est-note" data-pin-note="${key}">${q.pinLat != null ? 'Tippe erneut auf die Karte, um den Punkt zu verschieben.' : 'Tippe auf die Karte, um ' + (title === 'Lösung auf der Karte' ? 'die Lösung' : 'den Ort') + ' zu setzen.'}</p>
      <div class="est-fields"><div><label for="pl-${key}">Name des Orts <span class="label-opt">erscheint mit der Lösung</span></label><input id="pl-${key}" data-q="${key}:pinLabel" value="${safe(q.pinLabel || '')}" placeholder="z.B. Grindelwald"></div><div><label for="pc-${key}">Koordinaten <span class="label-opt">genauer</span></label><input id="pc-${key}" data-pincoords="${key}" value="${q.pinLat != null ? geoText(q.pinLat, q.pinLon) : ''}" placeholder="z.B. 46.6242, 8.0414"></div></div>`;
}
function questionEditorHtml(q, ci, qi) {
  const key = ci + ':' + qi, hasImg = !!(q._imagePreview || q.image_url), hasAud = !!(q._audioPreview || q.audio_url);
  /* Bild und Audio gibt es im passenden Format; bereits vorhandene Medien bleiben sichtbar, damit man sie entfernen kann */
  const showImg = q.format === 'image' || q.format === 'pin' || q.format === 'estimate' || (hasImg && q.format !== 'color' && q.format !== 'outline'), showAud = q.format === 'audio' || q.format === 'tempo' || hasAud;
  const answer = q.format === 'color' ? colorEditorHtml(q, key, ci, qi)
    : q.format === 'outline' ? outlineEditorHtml(q, key)
    : q.format === 'tempo' ? `<label for="bpm-${key}">Tempo (BPM)</label><div class="tempo-edit"><input id="bpm-${key}" data-q="${key}:correct_answer" inputmode="decimal" value="${safe(q.correct_answer)}" placeholder="z.B. 128"><button class="btn ghost smallbtn" type="button" data-bpmtap="${key}">Mittippen</button></div>`
    : q.format === 'angle' ? `<label for="ang-${key}">Lösung</label><input id="ang-${key}" data-q="${key}:correct_answer" inputmode="decimal" value="${safe(q.correct_answer)}" placeholder="z.B. 37 (Grad) oder 12 % (Steigung)"><p class="est-note" data-ang-note="${key}">${angleTarget(q.correct_answer) != null ? `Die Teams treffen ${safe(angleSolutionLabel(q.correct_answer))}. ` : ''}0° ist flach, 90° senkrecht. Die Teams legen das Handy hin und heben es an einer Kante an. Eine Steigung in % wird in Grad umgerechnet.</p>`
    : q.format === 'compass' ? `<label>Ziel</label><div class="segmented" role="group" aria-label="Ziel">${[['dir', 'Himmelsrichtung'], ['place', 'Ort']].map(([v, l]) => `<button type="button" data-compass-mode="${key}:${v}" aria-pressed="${(q.compassMode || 'dir') === v}">${l}</button>`).join('')}</div>
      ${(q.compassMode || 'dir') === 'dir'
        ? `<label>Richtung</label><div class="segmented compass-dirs" role="group" aria-label="Richtung">${CARDINALS.map(([k, n]) => `<button type="button" data-compass-dir="${key}:${k}" aria-pressed="${(q.compassDir || 'N') === k}" title="${n}" aria-label="${n}">${k}</button>`).join('')}</div>
          <p class="est-note">Die Teams richten die Oberkante des Handys nach ${cardinalName(cardinalDeg(q.compassDir || 'N'))} aus.</p>`
        : `${pinEditorHtml(q, key, 'Ort auf der Karte')}<p class="est-note">Die Richtung rechnet MOQUIZ während des Spiels vom Spielort aus. Der Browser des Hosts fragt dafür einmal nach dem Standort; sonst wählt der Host den Spielort auf der Karte.</p>`}`
    : q.format === 'pin' ? `${pinEditorHtml(q, key, 'Lösung auf der Karte')}
      <p class="est-note">Optional: Mit einem Bild wird daraus «Wo ist das?». Der Beamer zeigt zuerst das Bild, die Teams setzen den Pin auf dem Handy.</p>`
    : q.format === 'mc' ? `<label>Antworten</label>${q.options.map((o, oi) => `<div class="opt-row"><input type="radio" name="c${ci}q${qi}" data-correct="${key}:${oi}" ${q.correctLetter === MC_LETTERS[oi] ? 'checked' : ''} aria-label="Option ${MC_LETTERS[oi]} ist richtig"><span class="mc-letter mc-${oi}">${MC_LETTERS[oi]}</span><input data-opt="${key}:${oi}" value="${safe(o)}" placeholder="Option ${MC_LETTERS[oi]}"></div>`).join('')}`
    : q.format === 'list' || q.format === 'chain' ? `<label>Gültige Antworten</label>
      <div class="segmented" role="group" aria-label="Gültige Antworten">${[['ch', 'Ortschaften der Schweiz'], ['custom', 'Eigene Liste']].map(([v, l]) => `<button type="button" data-list-src="${key}:${v}" aria-pressed="${q.listSource === v}">${l}</button>`).join('')}</div>
      ${q.listSource === 'custom' ? `<textarea data-q="${key}:listText" rows="6" placeholder="Eine Antwort pro Zeile, Varianten mit / trennen, z.B.&#10;Genf / Genève&#10;Basel / Bâle">${safe(q.listText || '')}</textarea><p class="est-note" data-list-note="${key}">${plural(listEntries(q.listText).length, 'Antwort', 'Antworten')}</p>` : `<p class="est-note">Rund 3900 Ortschaften der Post, auch Dörfer wie Wengen. Deutsche und französische Namen wie Genf oder Bâle zählen auch.</p>`}
      <p class="est-note">${q.format === 'chain' ? 'Alle Teams spielen. Reihum nennt jedes Team einen Begriff, 10 Sekunden pro Zug. Wer nichts Gültiges nennt, scheidet aus, schon genannte Begriffe zählen nicht. Das letzte Team gewinnt die Punkte.' : 'Die Teams tippen in 45 Sekunden so viele Antworten wie möglich. Tippfehler werden toleriert, Doppelte zählen einmal. Bei «Alle antworten» gewinnt, wer am meisten nennt.'}</p>`
    : q.format === 'estimate' ? `<div class="est-fields"><div><label for="ea-${key}">Lösung (Zahl)</label><input id="ea-${key}" data-q="${key}:correct_answer" value="${safe(q.correct_answer)}" inputmode="decimal" placeholder="z.B. 6000"></div><div><label for="eu-${key}">Angabe in</label><input id="eu-${key}" data-q="${key}:unit" value="${safe(q.unit || '')}" placeholder="z.B. kg, mm, Liter"></div></div><p class="est-note" data-est-note="${key}">Die Teams sehen: «${safe(estimateHint({ unit: (q.unit || '').trim() }))}»</p>`
    : `<label>Lösung <span class="label-opt">freiwillig</span></label><input data-q="${key}:correct_answer" value="${safe(q.correct_answer)}" placeholder="z.B. Biel / Bienne, leer lassen, wenn du selbst bewertest">`;
  const n = builderState.categories[ci].questions.length;
  const moves = n > 1 ? `<span class="q-move"><span class="q-grip" draggable="true" data-drag="${key}" title="Ziehen zum Verschieben" aria-hidden="true">${ICON_GRIP}</span><button type="button" class="icon-btn" data-move="${key}:-1" ${qi === 0 ? 'disabled' : ''} aria-label="Nach oben (weniger Punkte)" title="Nach oben">${ICON_UP}</button><button type="button" class="icon-btn flip" data-move="${key}:1" ${qi === n - 1 ? 'disabled' : ''} aria-label="Nach unten (mehr Punkte)" title="Nach unten">${ICON_UP}</button></span>` : '';
  return `<details class="question-editor ${movedKey === key ? 'is-moved' : ''}" data-open="${key}" data-drop="${key}" ${builderOpen.has(key) ? 'open' : ''}><summary>${moves}${questionSummary(q)}</summary><div class="question-editor-body">
    <div class="fmt-groups" role="group" aria-label="Format">${FORMAT_GROUPS.map(([g, fs]) => `<div class="fmt-group"><span class="fmt-label">${g}</span><div class="segmented fmt">${fs.map(f => `<button type="button" data-format="${key}:${f}" aria-pressed="${q.format === f}">${FORMATS.find(x => x[0] === f)[1]}</button>`).join('')}</div></div>`).join('')}</div>
    ${GUIDE_FORMATS[q.format] ? `<p class="field-help guide-hint">${GUIDE_FORMATS[q.format]}</p>` : ''}
    <label>Frage</label><textarea data-q="${key}:prompt" rows="2" placeholder="${q.format === 'color' ? 'Welche Farbe fehlt im Logo?' : q.format === 'tempo' ? 'Tippt das Tempo nach!' : q.format === 'angle' ? 'Wie steil ist die Lauberhornabfahrt am Hundschopf?' : q.format === 'pin' ? 'Wo liegt Grindelwald?' : q.format === 'compass' ? 'In welcher Richtung liegt Rom?' : q.format === 'outline' ? (q.outlineMode === 'bild' ? 'Wer ist das?' : 'Welches Land ist das?') : 'Frage eingeben …'}">${safe(q.prompt)}</textarea>
    ${showImg ? imageBlock(q, key, ci, qi) : ''}
    ${showAud ? audioBlock(q, key, ci, qi) : ''}
    ${answer}
    <div class="q-foot">
      <div><label>Punkte</label><input type="number" min="0" step="50" data-q="${key}:points" value="${q.points}"></div>
      ${trashBtn(`removeQuestion(${ci},${qi})`, 'Frage löschen')}
    </div>
  </div></details>`;
}
/* Editor: kleine Board-Vorschau wie im Spiel (Spalten = Kategorien); ein Klick öffnet die Frage */
function renderBoardPreview() {
  const el = $('boardPreview'); if (!el || !builderState) return;
  el.style.setProperty('--cols', builderState.categories.length);
  el.innerHTML = builderState.categories.map((c, ci) => `<div class="bp-col"><div class="bp-title ${catStyle(c, ci).cls}" style="${catStyle(c, ci).style}">${safe(c.title || 'Kategorie ' + (ci + 1))}</div>${c.questions.map((q, qi) => {
    const filled = String(q.prompt || '').trim() || q.image_url || q._imageFile || q.audio_url || q._audioFile;
    return `<button type="button" class="bp-cell ${filled ? '' : 'is-empty'}" data-bp="${ci}:${qi}" aria-label="${safe(c.title || 'Kategorie ' + (ci + 1))}, ${q.points} Punkte${filled ? '' : ', noch leer'}">${q.points}</button>`;
  }).join('')}</div>`).join('');
  el.querySelectorAll('[data-bp]').forEach(b => b.onclick = () => {
    const [ci, qi] = b.dataset.bp.split(':').map(Number);
    builderCatOpen.add(ci); builderOpen.add(ci + ':' + qi); renderCategoryEditors();
    const q = document.querySelector(`.question-editor[data-open="${ci}:${qi}"]`);
    q?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); q?.querySelector('summary')?.focus({ preventScroll: true });
  });
}
function renderCategoryEditors() {
  renderBoardPreview();
  $('categoryEditors').innerHTML = builderState.categories.map((c, ci) => {
    const open = builderCatOpen.has(ci), nc = builderState.categories.length;
    const moves = nc > 1 ? `<span class="q-move cat-move"><span class="q-grip" draggable="true" data-cat-drag="${ci}" title="Ziehen zum Verschieben" aria-hidden="true">${ICON_GRIP}</span><button type="button" class="icon-btn" data-cat-move="${ci}:-1" ${ci === 0 ? 'disabled' : ''} aria-label="Kategorie nach oben (weiter links auf dem Board)" title="Nach oben">${ICON_UP}</button><button type="button" class="icon-btn flip" data-cat-move="${ci}:1" ${ci === nc - 1 ? 'disabled' : ''} aria-label="Kategorie nach unten (weiter rechts auf dem Board)" title="Nach unten">${ICON_UP}</button></span>` : '';
    return `<section class="cat ${open ? 'is-open' : ''} ${movedCat === ci ? 'is-moved' : ''}" data-cat-drop="${ci}">
      <div class="cat-head">${moves}
        <button class="cat-toggle" type="button" data-cat-toggle="${ci}" aria-expanded="${open}"><span class="cat-dot" aria-hidden="true" style="background:${c.color || defaultCatColor(ci)}"></span><span class="cat-name">${safe(c.title.trim() || 'Ohne Namen')}</span><span class="cat-count">${plural(c.questions.length, 'Frage', 'Fragen')}${(c.question_type || 'all') !== 'all' ? ', ' + typeLabel(c.question_type) : ''}</span>${ICON_CHEV}</button>
        ${trashBtn(`removeCategory(${ci})`, 'Kategorie löschen')}
      </div>
      ${open ? `<div class="cat-body">
        <label for="cat-${ci}">Name</label><input id="cat-${ci}" data-cat-title="${ci}" value="${safe(c.title)}">
        ${catLookHtml(c, ci)}
        <label>Wer antwortet</label>
        <div class="segmented cat-type" role="group" aria-label="Wer antwortet">${TYPES.map(([t, l]) => `<button type="button" data-cat-type="${ci}:${t}" aria-pressed="${(c.question_type || 'all') === t}">${l}</button>`).join('')}</div>
        <p class="field-help guide-hint">${GUIDE_TYPES[c.question_type || 'all']} <button type="button" class="linkbtn guide-link" onclick="openGuide()">Spielanleitung</button></p>
        <div class="q-list">${c.questions.map((q, qi) => questionEditorHtml(q, ci, qi)).join('')}</div>
        <button class="btn ghost smallbtn add-q" type="button" onclick="addQuestion(${ci})">+ Frage</button>
      </div>` : ''}
    </section>`;
  }).join('');
  const root = $('categoryEditors');
  root.querySelectorAll('[data-cat-toggle]').forEach(b => b.onclick = () => {
    const ci = +b.dataset.catToggle; builderCatOpen.has(ci) ? builderCatOpen.delete(ci) : builderCatOpen.add(ci); renderCategoryEditors();
  });
  root.querySelectorAll('[data-open]').forEach(d => d.ontoggle = () => {
    d.open ? builderOpen.add(d.dataset.open) : builderOpen.delete(d.dataset.open);
    if (!d.open) d.querySelectorAll('audio').forEach(a => a.pause());   // zugeklappt: Vorschau verstummt
  });
  /* Immer nur eine Audio-Vorschau gleichzeitig */
  root.querySelectorAll('audio').forEach(a => a.onplay = () => document.querySelectorAll('#builder audio').forEach(o => { if (o !== a) o.pause(); }));
  bindCatLook(root);
  bindOutlinePickers(root);
  bindOwnOutlines(root);
  root.querySelectorAll('[data-q$=":imageText"]').forEach(el => el.addEventListener('input', () => {
    const pv = root.querySelector(`[data-caption-preview="${el.dataset.q.replace(/:imageText$/, '')}"]`);
    if (pv) { pv.textContent = el.value; pv.classList.toggle('hidden', !el.value.trim()); }
  }));
  root.querySelectorAll('[data-cat-title]').forEach(el => el.oninput = e => {
    const ci = +e.target.dataset.catTitle; builderState.categories[ci].title = e.target.value; markDirty();
    const name = root.querySelector(`[data-cat-toggle="${ci}"] .cat-name`); if (name) name.textContent = e.target.value.trim() || 'Ohne Namen';
  });
  root.querySelectorAll('[data-q]').forEach(el => {
    const handler = e => {
      const [ci, qi, f] = e.target.dataset.q.split(':'); let v = e.target.value;
      if (f === 'points') v = Number(v) || 0;
      const q = builderState.categories[+ci].questions[+qi]; q[f] = v; markDirty();
      if (f === 'listText') { const n = root.querySelector(`[data-list-note="${ci}:${qi}"]`); if (n) n.textContent = plural(listEntries(v).length, 'Antwort', 'Antworten'); }
      if (f === 'correct_answer' && q.format === 'angle') { const n = root.querySelector(`[data-ang-note="${ci}:${qi}"]`); if (n) n.textContent = (angleTarget(v) != null ? `Die Teams treffen ${angleSolutionLabel(v)}. ` : '') + '0° ist flach, 90° senkrecht. Die Teams legen das Handy hin und heben es an einer Kante an. Eine Steigung in % wird in Grad umgerechnet.'; }
      if (f === 'unit') { const n = root.querySelector(`[data-est-note="${ci}:${qi}"]`); if (n) n.textContent = `Die Teams sehen: «${estimateHint({ unit: String(v).trim() })}»`; }
      const sum = e.target.closest('details')?.querySelector('summary'); if (sum) { const mv = sum.querySelector('.q-move'); sum.innerHTML = questionSummary(q); if (mv) sum.prepend(mv); }
    };
    el.oninput = handler; if (el.tagName === 'SELECT') el.onchange = handler;
  });
  root.querySelectorAll('[data-pinmap]').forEach(svg => {
    const [ci, qi] = svg.dataset.pinmap.split(':').map(Number), wrap = svg.closest('.pin-edit');
    const q = () => builderState.categories[ci].questions[qi];
    const redraw = v => { svg.querySelector('.map-pin')?.remove(); if (q().pinLat != null) svg.insertAdjacentHTML('beforeend', pinMarker(q().pinLat, q().pinLon, { cls: 'is-solution', size: 1.2 * viewScale(v, svg.dataset.map), map: svg.dataset.map })); };
    const setPin = (lat, lon) => {
      q().pinLat = lat; q().pinLon = lon; markDirty(); redraw(ctl.view);
      const n = root.querySelector(`[data-pin-note="${ci}:${qi}"]`); if (n) n.textContent = 'Tippe erneut auf die Karte oder ziehe die Nadel, um den Punkt zu verschieben. Mausrad oder + zoomt.';
      const f = root.querySelector(`[data-pincoords="${ci}:${qi}"]`); if (f && document.activeElement !== f) f.value = geoText(lat, lon);
    };
    const M = mapOf(svg.dataset.map);
    const fromMap = p => { const g = mapToGeo(Math.max(0, Math.min(M.w, p.x)), Math.max(0, Math.min(M.h, p.y)), M); setPin(g.lat, g.lon); };
    const ctl = attachMapZoom(svg, { onTap: fromMap, onPinDrag: fromMap, pinSel: '.map-pin', getPin: () => q().pinLat != null ? geoToMap(q().pinLat, q().pinLon, M) : null, onView: v => { redraw(v); syncZoomButtons(wrap, v, M); } });
    bindZoomButtons(wrap, ctl);
    svg._setPin = setPin;
  });
  root.querySelectorAll('[data-compass-mode]').forEach(b => b.onclick = () => {
    const [ci, qi, v] = b.dataset.compassMode.split(':'); const q = builderState.categories[+ci].questions[+qi];
    if ((q.compassMode || 'dir') === v) return; q.compassMode = v; if (v === 'place' && !q.pinMap) q.pinMap = 'europa'; markDirty(); renderCategoryEditors();
  });
  root.querySelectorAll('[data-compass-dir]').forEach(b => b.onclick = () => {
    const [ci, qi, v] = b.dataset.compassDir.split(':'); builderState.categories[+ci].questions[+qi].compassDir = v; markDirty(); renderCategoryEditors();
  });
  root.querySelectorAll('[data-pin-mapkey]').forEach(b => b.onclick = () => {
    const [ci, qi, key] = b.dataset.pinMapkey.split(':'); const q = builderState.categories[+ci].questions[+qi];
    if ((q.pinMap || 'schweiz') === key) return;
    /* Liegt die Lösung ausserhalb der neuen Karte, wird sie gelöscht */
    const M = MAPS[key];
    if (q.pinLat != null) { const p = geoToMap(q.pinLat, q.pinLon, M); if (p.x < 0 || p.y < 0 || p.x > M.w || p.y > M.h) Object.assign(q, { pinLat: null, pinLon: null }); }
    q.pinMap = key; markDirty(); renderCategoryEditors();
  });
  root.querySelectorAll('[data-pincoords]').forEach(el => el.oninput = () => {
    const g = parseGeo(el.value); if (!g) return;
    const svg = root.querySelector(`[data-pinmap="${el.dataset.pincoords}"]`); svg?._setPin?.(g.lat, g.lon);
  });
  root.querySelectorAll('[data-opt]').forEach(el => el.oninput = e => { const [ci, qi, oi] = e.target.dataset.opt.split(':').map(Number); builderState.categories[ci].questions[qi].options[oi] = e.target.value; markDirty(); });
  root.querySelectorAll('[data-correct]').forEach(el => el.onchange = e => { const [ci, qi, oi] = e.target.dataset.correct.split(':').map(Number); builderState.categories[ci].questions[qi].correctLetter = MC_LETTERS[oi]; markDirty(); });
  root.querySelectorAll('[data-list-src]').forEach(b => b.onclick = () => {
    const [ci, qi, v] = b.dataset.listSrc.split(':'); const q = builderState.categories[+ci].questions[+qi];
    if (q.listSource === v) return; q.listSource = v; markDirty(); renderCategoryEditors();
  });
  root.querySelectorAll('[data-move]').forEach(b => b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    const [ci, qi, d] = b.dataset.move.split(':').map(Number); moveQuestion(ci, qi, qi + d);
    root.querySelector(`[data-move="${ci}:${qi + d}:${d}"]:not(:disabled)`)?.focus();
  });
  root.querySelectorAll('[data-cat-move]').forEach(b => b.onclick = e => {
    e.preventDefault(); e.stopPropagation();
    const [ci, d] = b.dataset.catMove.split(':').map(Number); moveCategory(ci, ci + d);
    root.querySelector(`[data-cat-move="${ci + d}:${d}"]:not(:disabled)`)?.focus();
  });
  let catDrag = null;
  root.querySelectorAll('[data-cat-drag]').forEach(g => {
    g.ondragstart = e => { e.stopPropagation(); catDrag = +g.dataset.catDrag; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'kategorie:' + catDrag); g.closest('.cat').classList.add('is-dragging'); };
    g.ondragend = () => { catDrag = null; root.querySelectorAll('.cat.is-dragging, .cat.drop-before, .cat.drop-after').forEach(x => x.classList.remove('is-dragging', 'drop-before', 'drop-after')); };
  });
  root.querySelectorAll('[data-cat-drop]').forEach(s => {
    const ok = () => catDrag !== null && catDrag !== +s.dataset.catDrop;
    s.ondragover = e => { if (!ok()) return; e.preventDefault(); const down = catDrag < +s.dataset.catDrop; s.classList.toggle('drop-after', down); s.classList.toggle('drop-before', !down); };
    s.ondragleave = e => { if (!s.contains(e.relatedTarget)) s.classList.remove('drop-before', 'drop-after'); };
    s.ondrop = e => { if (!ok()) return; e.preventDefault(); moveCategory(catDrag, +s.dataset.catDrop); };
  });
  if (movedCat !== null) { const k = movedCat; setTimeout(() => { if (movedCat === k) movedCat = null; root.querySelector(`[data-cat-drop="${k}"]`)?.classList.remove('is-moved'); }, 900); }
  let drag = null;
  root.querySelectorAll('[data-drag]').forEach(g => {
    g.onclick = e => { e.preventDefault(); e.stopPropagation(); };
    g.ondragstart = e => { drag = g.dataset.drag; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', drag); g.closest('.question-editor').classList.add('is-dragging'); };
    g.ondragend = () => { drag = null; root.querySelectorAll('.is-dragging, .drop-before, .drop-after').forEach(x => x.classList.remove('is-dragging', 'drop-before', 'drop-after')); };
  });
  root.querySelectorAll('[data-drop]').forEach(d => {
    const same = () => drag && drag.split(':')[0] === d.dataset.drop.split(':')[0] && drag !== d.dataset.drop;
    d.ondragover = e => { if (!same()) return; e.preventDefault(); const down = +drag.split(':')[1] < +d.dataset.drop.split(':')[1]; d.classList.toggle('drop-after', down); d.classList.toggle('drop-before', !down); };
    d.ondragleave = () => d.classList.remove('drop-before', 'drop-after');
    d.ondrop = e => { if (!same()) return; e.preventDefault(); const [ci, from] = drag.split(':').map(Number); moveQuestion(ci, from, +d.dataset.drop.split(':')[1]); };
  });
  if (movedKey) { const k = movedKey; setTimeout(() => { if (movedKey === k) movedKey = null; root.querySelector(`[data-open="${k}"]`)?.classList.remove('is-moved'); }, 900); }
  root.querySelectorAll('[data-cat-type]').forEach(el => el.onclick = e => {
    const [ci, t] = e.currentTarget.dataset.catType.split(':'); const c = builderState.categories[+ci];
    if ((c.question_type || 'all') === t) return; c.question_type = t; markDirty(); renderCategoryEditors();
  });
  root.querySelectorAll('[data-format]').forEach(el => el.onclick = e => {
    const [ci, qi, f] = e.currentTarget.dataset.format.split(':'); const q = builderState.categories[+ci].questions[+qi];
    if (q.format === f) return; q.format = f; builderOpen.add(ci + ':' + qi); markDirty(); renderCategoryEditors();
  });
  root.querySelectorAll('[data-img]').forEach(el => el.onchange = async e => {
    const picked = e.target.files?.[0]; e.target.value = ''; if (!picked) return;
    const [ci, qi] = e.target.dataset.img.split(':').map(Number); const q = builderState.categories[ci].questions[qi];
    q._imageError = ''; q._imageBusy = true; builderOpen.add(ci + ':' + qi); renderCategoryEditors();
    let file;
    try { file = await prepareQuestionImage(picked); }
    catch (err) { q._imageBusy = false; q._imageError = err.message; renderCategoryEditors(); toast(err.message, 5000); return; }
    q._imageBusy = false;
    if (q._imagePreview) URL.revokeObjectURL(q._imagePreview);
    q._imageFile = file; q._imagePreview = URL.createObjectURL(file); builderOpen.add(ci + ':' + qi);
    if (q.format === 'color') Object.assign(q, { colorPick: null, color_task: null, correct_answer: '' });
    setMsg('builderError'); markDirty(); renderCategoryEditors();
  });
  bindColorEditors(root);
  /* Tempo im Editor bestimmen: zur Vorschau mittippen */
  root.querySelectorAll('[data-bpmtap]').forEach(b => b.onclick = () => {
    const key = b.dataset.bpmtap, [ci, qi] = key.split(':').map(Number), q = builderState.categories[ci].questions[qi], now = performance.now();
    const t = (b._taps && now - b._taps[b._taps.length - 1] < 2000) ? b._taps : (b._taps = []);
    t.push(now);
    const bpm = tapsToBpm(t);
    b.textContent = bpm ? 'Mittippen (' + t.length + ')' : 'Mittippen ' + t.length + '/5';
    if (bpm) { q.correct_answer = String(Math.round(bpm * 10) / 10); const inp = $('bpm-' + key); if (inp) inp.value = q.correct_answer; markDirty(); }
  });
  root.querySelectorAll('[data-audio]').forEach(el => el.onchange = e => {
    const file = e.target.files?.[0]; if (!file) return;
    if (!audioMime(file)) { setMsg('builderError', 'Bitte eine Audiodatei wählen (MP3, M4A, WAV oder OGG).'); e.target.value = ''; return; }
    if (file.size > 15 * 1024 * 1024) { setMsg('builderError', 'Die Audiodatei darf maximal 15 MB gross sein.'); e.target.value = ''; return; }
    const [ci, qi] = e.target.dataset.audio.split(':').map(Number); const q = builderState.categories[ci].questions[qi];
    if (q._audioPreview) URL.revokeObjectURL(q._audioPreview);
    q._audioFile = file; q._audioPreview = URL.createObjectURL(file); builderOpen.add(ci + ':' + qi); setMsg('builderError'); markDirty(); renderCategoryEditors();
  });
}
const AUDIO_TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', webm: 'audio/webm' };
function audioMime(file) {
  if (/^audio\//.test(file.type || '')) return file.type;
  return AUDIO_TYPES[(file.name.split('.').pop() || '').toLowerCase()] || null;
}
function removeQuestionAudio(ci, qi) { const q = builderState.categories[ci].questions[qi]; if (q._audioPreview) URL.revokeObjectURL(q._audioPreview); Object.assign(q, { _audioFile: null, _audioPreview: null, audio_url: null }); markDirty(); renderCategoryEditors(); }
/* Aussehen einer Kategorie: Farbe aus der MOQUIZ-Palette oder frei, dazu optional ein Foto als Hintergrund */
/* Zugeklappt beim Laden des Editors; jede Kategorie einzeln, der Zustand wird nicht gespeichert */
let catLookOpen = new Set();
function toggleCatLook(ci) { catLookOpen.has(ci) ? catLookOpen.delete(ci) : catLookOpen.add(ci); renderCategoryEditors(); document.querySelector(`[data-cat-look="${ci}"]`)?.focus(); }
function catLookHtml(c, ci) {
  const cur = c.color || '', cs = catStyle(c, ci), open = catLookOpen.has(ci), img = c._imagePreview || c.image_url;
  const head = `<div class="cat-look-head"><button type="button" class="btn ghost smallbtn cat-look-toggle" data-cat-look="${ci}" aria-expanded="${open}" onclick="toggleCatLook(${ci})">Kategoriebild ${open ? '▾' : '▸'}</button>${img && !open ? `<img class="cat-look-thumb" src="${safe(img)}" alt="">` : ''}</div>`;
  if (!open) return head;
  return `${head}
    <div class="cat-look">
      <div class="cat-swatches" role="group" aria-label="Farbe">
        <button type="button" class="cat-sw is-auto" data-cat-color="${ci}:" aria-pressed="${!cur}" title="Automatisch" aria-label="Automatisch" style="--sw:${defaultCatColor(ci)}"></button>
        ${CAT_PALETTE.map(([h, n]) => `<button type="button" class="cat-sw" data-cat-color="${ci}:${h}" aria-pressed="${cur === h}" title="${n}" aria-label="${n}" style="--sw:${h}"></button>`).join('')}
        <label class="cat-sw is-custom" title="Eigene Farbe" aria-pressed="${!!cur && !CAT_PALETTE.some(([h]) => h === cur)}"><input type="color" data-cat-custom="${ci}" value="${cur || '#ff86c8'}" aria-label="Eigene Farbe"></label>
      </div>
      <div class="cat-img-row">
        <label class="btn ghost smallbtn file-btn">${c.image_url || c._imagePreview ? 'Foto ersetzen' : 'Foto als Hintergrund'}<input type="file" accept="${IMG_ACCEPT}" data-cat-img="${ci}" hidden></label>
        ${c.image_url || c._imagePreview ? `<button type="button" class="linkbtn" data-cat-img-remove="${ci}">Foto entfernen</button>` : ''}
        ${c._imageBusy ? '<span class="media-note">Bild wird vorbereitet …</span>' : ''}
      </div>
      <div class="cat-sample category-title ${cs.cls}" style="${cs.style}" aria-hidden="true">${safe(c.title.trim() || 'Kategorie')}</div>
      ${c._imageError ? `<p class="error media-error" role="alert">${safe(c._imageError)}</p>` : ''}
    </div>`;
}
function bindCatLook(root) {
  root.querySelectorAll('[data-cat-color]').forEach(b => b.onclick = () => {
    const [ci, hex] = b.dataset.catColor.split(':'); builderState.categories[+ci].color = hex || null; markDirty(); renderCategoryEditors();
  });
  root.querySelectorAll('[data-cat-custom]').forEach(el => el.onchange = () => {
    builderState.categories[+el.dataset.catCustom].color = el.value.toLowerCase(); markDirty(); renderCategoryEditors();
  });
  root.querySelectorAll('[data-cat-img-remove]').forEach(b => b.onclick = () => {
    const cat = builderState.categories[+b.dataset.catImgRemove];
    if (cat._imagePreview) URL.revokeObjectURL(cat._imagePreview);
    Object.assign(cat, { image_url: null, _imageFile: null, _imagePreview: null, _imageError: '' }); markDirty(); renderCategoryEditors();
  });
  root.querySelectorAll('[data-cat-img]').forEach(el => el.onchange = async e => {
    const picked = e.target.files?.[0]; e.target.value = ''; if (!picked) return;
    const cat = builderState.categories[+el.dataset.catImg];
    cat._imageError = ''; cat._imageBusy = true; renderCategoryEditors();
    try {
      const file = await prepareQuestionImage(picked);
      if (cat._imagePreview) URL.revokeObjectURL(cat._imagePreview);
      Object.assign(cat, { _imageFile: file, _imagePreview: URL.createObjectURL(file) }); markDirty();
    } catch (err) { cat._imageError = err.message; toast(err.message, 5000); }
    cat._imageBusy = false; renderCategoryEditors();
  });
}
/* Umrisse: Länderumrisse liegen als Bilder im Ordner umrisse/ (gebaut aus Natural Earth, siehe brand/quelle/build_outlines.py).
   Die Frage ist eine Bildfrage, deren Bild auf diesen Ordner zeigt; die Lösung ist der deutsche Landesname. */
const outlineCodeOf = url => /\/umrisse\/([a-z]{3})\.svg$/.exec(url || '')?.[1] || null;
const outlineUrl = code => `${location.origin}/umrisse/${code}.svg`;
let outlineList = null;
const loadOutlines = () => outlineList || (outlineList = fetch('/umrisse/laender.json').then(r => r.json()).catch(() => { outlineList = null; return []; }));
function outlineEditorHtml(q, key) {
  const code = q.outlineCode, mode = q.outlineMode || 'land';
  const sw = `<label>Umriss von</label><div class="segmented" role="group" aria-label="Umriss von"><button type="button" data-outline-mode="${key}:land" aria-pressed="${mode === 'land'}">Land</button><button type="button" data-outline-mode="${key}:bild" aria-pressed="${mode === 'bild'}">Eigenes Bild</button></div>`;
  if (mode === 'bild') return sw + ownOutlineEditorHtml(q, key);
  return sw + `<label for="ol-${key}">Land <span class="label-opt">suchen und antippen</span></label>
    <div class="outline-pick"><input id="ol-${key}" data-outline-search="${key}" type="search" autocomplete="off" placeholder="z.B. Schweiz, Japan, Chile"><div class="outline-results" data-outline-results="${key}" role="listbox" aria-label="Länder"></div></div>
    ${code ? `<div class="outline-chosen"><img src="/umrisse/${code}.svg" alt="Umriss"><div><strong>${safe(q.correct_answer || code.toUpperCase())}</strong><span class="muted">Teams sehen nur den Umriss.</span></div></div>` : '<p class="est-note">Die Teams sehen den Umriss des Landes und tippen den Namen.</p>'}
    <label for="it-${key}">Text auf dem Bild <span class="label-opt">freiwillig</span></label><input id="it-${key}" data-q="${key}:imageText" maxlength="80" value="${safe(q.imageText || '')}" placeholder="z.B. «Tipp: liegt in Südamerika»">
    <label for="oa-${key}">Lösung <span class="label-opt">anpassbar, z.B. mit Varianten</span></label><input id="oa-${key}" data-q="${key}:correct_answer" value="${safe(q.correct_answer)}" placeholder="Wird mit dem Land ausgefüllt">`;
}
function bindOutlinePickers(root) {
  root.querySelectorAll('[data-outline-search]').forEach(inp => {
    const key = inp.dataset.outlineSearch, box = root.querySelector(`[data-outline-results="${key}"]`);
    const norm = s => normAnswer(s).replace(/\s+/g, '');
    const show = async () => {
      const list = await loadOutlines(), t = norm(inp.value);
      if (!t) { box.innerHTML = ''; return; }
      const hits = list.map(e => {
        const names = [e.n, ...(e.a || [])].map(norm), best = names.some(n => n.startsWith(t)) ? 0 : names.some(n => n.includes(t)) ? 1 : 2;
        return { e, best };
      }).filter(h => h.best < 2).sort((a, b) => a.best - b.best || a.e.n.localeCompare(b.e.n, 'de')).slice(0, 8);
      box.innerHTML = hits.length ? hits.map(({ e }) => `<button type="button" role="option" class="outline-hit" data-outline-pick="${key}:${e.c}" data-name="${safe(e.n)}"><img src="/umrisse/${e.c}.svg" alt="" loading="lazy"><span>${safe(e.n)}</span></button>`).join('') : '<p class="muted outline-none">Kein Land gefunden.</p>';
      box.querySelectorAll('[data-outline-pick]').forEach(b => b.onclick = () => {
        const [ci, qi, code] = b.dataset.outlinePick.split(':'); const q = builderState.categories[+ci].questions[+qi];
        if (q._imagePreview) URL.revokeObjectURL(q._imagePreview);
        Object.assign(q, { outlineCode: code, image_url: outlineUrl(code), _imageFile: null, _imagePreview: null, correct_answer: b.dataset.name });
        if (!String(q.prompt || '').trim()) q.prompt = 'Welches Land ist das?';
        markDirty(); renderCategoryEditors();
      });
    };
    inp.oninput = show;
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); box.querySelector('[data-outline-pick]')?.click(); } };
  });
}
/* Umrisse aus eigenem Bild: Der Browser macht beim Hochladen eine schwarze Silhouette. Durchsichtige Bilder
   (freigestelltes PNG) werden direkt zur Fläche; sonst gilt die Farbe am Bildrand als Hintergrund und fällt vom
   Rand her weg, soweit sie innerhalb der Toleranz liegt (innere Flächen derselben Farbe bleiben). Gespeichert werden
   die Silhouette als Fragebild (Dateiname «umriss-…») und das gleich zugeschnittene Original. Dessen Adresse steht nur
   in der Lösung (letzte Zeile «[Original: …]»), die Teams nie erhalten; der Beamer blendet es mit der Lösung ein. */
const OWN_OUTLINE_RE = /\/umriss-[a-z0-9]+-[a-z0-9]+\.png$/i, ORIG_RE = /\n?\[Original:\s*(https?:\/\/[^\s\]]+)\]\s*$/;
const isOwnOutline = q => OWN_OUTLINE_RE.test(q?.image_url || '');
function splitOriginal(c) { const s = String(c || ''), m = ORIG_RE.exec(s); return m ? { text: s.slice(0, m.index).trim(), url: m[1] } : { text: s, url: null }; }
const OL_TOL = 48, OL_MAX = 1400, OL_INK = [17, 17, 17];
function outlineRevealHtml(q) { const s = ui.solution; return isOwnOutline(q) && s?.qid === q.id && s.image ? `<img class="outline-reveal" src="${safe(s.image)}" alt="Original">` : ''; }
function outlineSource(url) {
  const k = 'ol:' + url;
  if (!ceCache.has(k)) {
    const job = (async () => {
      const res = await fetch(url, { mode: 'cors' }); if (!res.ok) throw new Error('Bild nicht erreichbar');
      const bmp = await createImageBitmap(await res.blob());
      const m = Math.max(bmp.width, bmp.height), sc = m > OL_MAX ? OL_MAX / m : 1, c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * sc)); c.height = Math.max(1, Math.round(bmp.height * sc));
      c.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
      return c;
    })();
    ceCache.set(k, job); job.catch(() => ceCache.delete(k));
  }
  return ceCache.get(k);
}
/* Liefert { sil, orig, mode: 'alpha'|'color', messy, empty } für eine Quell-Leinwand */
function outlineFromCanvas(src, tol = OL_TOL) {
  const w = src.width, h = src.height, n = w * h;
  const d = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  let clear = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 128) clear++;
  const mode = clear >= n * 0.01 ? 'alpha' : 'color';
  const fg = new Uint8Array(n); let bg = [255, 255, 255], messy = false;
  if (mode === 'alpha') { for (let i = 0; i < n; i++) fg[i] = d[i * 4 + 3] >= 128 ? 1 : 0; }
  else {
    const border = []; for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x); for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
    const med = ch => { const v = border.map(i => d[i * 4 + ch]).sort((a, b) => a - b); return v[v.length >> 1]; };
    bg = [med(0), med(1), med(2)];
    const t2 = tol * tol, near = i => { const r = d[i * 4] - bg[0], g = d[i * 4 + 1] - bg[1], b = d[i * 4 + 2] - bg[2]; return r * r + g * g + b * b <= t2; };
    const isBg = new Uint8Array(n), queue = new Int32Array(n); let qh = 0, qt = 0, hits = 0;
    for (const i of border) if (near(i)) { hits++; if (!isBg[i]) { isBg[i] = 1; queue[qt++] = i; } }
    messy = hits < border.length * 0.6;
    while (qh < qt) {
      const i = queue[qh++], x = i % w;
      if (x > 0 && !isBg[i - 1] && near(i - 1)) { isBg[i - 1] = 1; queue[qt++] = i - 1; }
      if (x < w - 1 && !isBg[i + 1] && near(i + 1)) { isBg[i + 1] = 1; queue[qt++] = i + 1; }
      if (i >= w && !isBg[i - w] && near(i - w)) { isBg[i - w] = 1; queue[qt++] = i - w; }
      if (i < n - w && !isBg[i + w] && near(i + w)) { isBg[i + w] = 1; queue[qt++] = i + w; }
    }
    for (let i = 0; i < n; i++) fg[i] = isBg[i] ? 0 : 1;
  }
  /* Kleine Flecken (Text, Rauschen) fallen weg: nur Teile ab 1,5 % des grössten bleiben */
  const lab = new Int32Array(n), sizes = [0], stack = new Int32Array(n);
  for (let s0 = 0; s0 < n; s0++) {
    if (!fg[s0] || lab[s0]) continue;
    const id = sizes.length; let sp = 0, cnt = 0; stack[sp++] = s0; lab[s0] = id;
    while (sp) {
      const i = stack[--sp], x = i % w; cnt++;
      if (x > 0 && fg[i - 1] && !lab[i - 1]) { lab[i - 1] = id; stack[sp++] = i - 1; }
      if (x < w - 1 && fg[i + 1] && !lab[i + 1]) { lab[i + 1] = id; stack[sp++] = i + 1; }
      if (i >= w && fg[i - w] && !lab[i - w]) { lab[i - w] = id; stack[sp++] = i - w; }
      if (i < n - w && fg[i + w] && !lab[i + w]) { lab[i + w] = id; stack[sp++] = i + w; }
    }
    sizes.push(cnt);
  }
  const big = Math.max(0, ...sizes), keep = sizes.map(c => c >= Math.max(20, big * 0.015));
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0; i < n; i++) { if (!keep[lab[i]] || !lab[i]) { fg[i] = 0; continue; } const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return { mode, messy, empty: true, bg };
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, pad = Math.round(Math.max(bw, bh) * 0.06), cw = bw + 2 * pad, chh = bh + 2 * pad, ox = x0 - pad, oy = y0 - pad;
  const sil = document.createElement('canvas'); sil.width = cw; sil.height = chh;
  const sctx = sil.getContext('2d'), out = sctx.createImageData(cw, chh), o = out.data;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const si = (y + y0) * w + (x + x0); if (!fg[si]) continue;
    const oi = ((y + pad) * cw + (x + pad)) * 4;
    o[oi] = OL_INK[0]; o[oi + 1] = OL_INK[1]; o[oi + 2] = OL_INK[2]; o[oi + 3] = mode === 'alpha' ? d[si * 4 + 3] : 255;
  }
  sctx.putImageData(out, 0, 0);
  if (mode === 'color') {
    /* Kanten leicht glätten, damit die Silhouette nicht treppig wirkt */
    const soft = document.createElement('canvas'); soft.width = cw; soft.height = chh;
    const g = soft.getContext('2d'); g.filter = 'blur(0.6px)'; g.drawImage(sil, 0, 0); sctx.clearRect(0, 0, cw, chh); sctx.drawImage(soft, 0, 0);
  }
  const orig = document.createElement('canvas'); orig.width = cw; orig.height = chh;
  const octx = orig.getContext('2d');
  if (mode === 'color') { octx.fillStyle = `rgb(${bg[0]},${bg[1]},${bg[2]})`; octx.fillRect(0, 0, cw, chh); }
  octx.drawImage(src, -ox, -oy);
  return { sil, orig, mode, messy, empty: false, bg };
}
const canvasBlob = (c, type, q) => new Promise((ok, fail) => c.toBlob(b => b ? ok(b) : fail(new Error('Bild konnte nicht erzeugt werden')), type, q));
async function prepareOwnOutline(q, quizId) {
  const r = outlineFromCanvas(await outlineSource(q._outlinePreview || q.outlineOrig), q.outlineTol ?? OL_TOL);
  if (r.empty) throw new Error('Umrisse: Im Bild wurde keine Figur gefunden. Bitte ein Bild mit durchsichtigem oder einfarbigem Hintergrund wählen.');
  const sb = await canvasPng(r.sil);
  let ob = await canvasBlob(r.orig, 'image/webp', 0.9); if (ob.type !== 'image/webp') ob = await canvasPng(r.orig);
  const [silUrl, origUrl] = await Promise.all([
    uploadQuestionImage(new File([sb], 'umriss.png', { type: 'image/png' }), quizId, 'image/png', 'umriss'),
    uploadQuestionImage(new File([ob], ob.type === 'image/webp' ? 'original.webp' : 'original.png', { type: ob.type }), quizId, ob.type),
  ]);
  if (q._outlinePreview) URL.revokeObjectURL(q._outlinePreview);
  Object.assign(q, { image_url: silUrl, outlineOrig: origUrl, outlineCode: null, _outlineFile: null, _outlinePreview: null, _outlineDirty: false });
}
function ownOutlineEditorHtml(q, key) {
  const src = q._outlinePreview || q.outlineOrig || '';
  return `<div class="media-row"><span class="media-label">Bild</span>${fileButton(src ? 'Anderes Bild' : 'Bild wählen', IMG_ACCEPT, `data-outline-file="${key}"`)}${q._outlineBusy ? '<span class="media-note">Bild wird vorbereitet …</span>' : ''}</div>
    ${src ? `<div class="outline-own" data-outline-own="${key}"><figure><img src="${safe(src)}" alt="Original"><figcaption>Original</figcaption></figure><figure><img data-ol-sil alt="Silhouette"><figcaption>Das sehen die Teams</figcaption></figure></div>
    <div class="outline-tol hidden" data-ol-tolrow><label for="olt-${key}">Hintergrund entfernen <span class="label-opt">weiter nach rechts entfernt mehr</span></label><input id="olt-${key}" type="range" min="6" max="160" step="2" value="${Number(q.outlineTol ?? OL_TOL)}" data-outline-tol="${key}"></div>
    <p class="est-note" data-ol-note>Silhouette wird berechnet …</p>` : '<p class="est-note">Am besten eignet sich ein Bild mit durchsichtigem oder einfarbigem Hintergrund, zum Beispiel eine Comicfigur auf Weiss. Die Teams sehen nur die schwarze Silhouette, mit der Lösung erscheint das Original.</p>'}
    <label for="it-${key}">Text auf dem Bild <span class="label-opt">freiwillig</span></label><input id="it-${key}" data-q="${key}:imageText" maxlength="80" value="${safe(q.imageText || '')}" placeholder="z.B. «Tipp: aus einem Comic»">
    <label for="oa-${key}">Lösung</label><input id="oa-${key}" data-q="${key}:correct_answer" value="${safe(q.correct_answer)}" placeholder="z.B. Asterix">`;
}
async function drawOutlinePreview(box) {
  const [ci, qi] = box.dataset.outlineOwn.split(':').map(Number), q = builderState?.categories[ci]?.questions[qi]; if (!q) return;
  const src = q._outlinePreview || q.outlineOrig, note = box.parentElement.querySelector('[data-ol-note]'), row = box.parentElement.querySelector('[data-ol-tolrow]');
  if (!src) return;
  const seq = (box._seq = (box._seq || 0) + 1);
  try {
    const r = outlineFromCanvas(await outlineSource(src), q.outlineTol ?? OL_TOL); if (seq !== box._seq) return;
    const img = box.querySelector('[data-ol-sil]'); if (r.empty) img.removeAttribute('src'); else img.src = r.sil.toDataURL('image/png');
    row?.classList.toggle('hidden', r.mode !== 'color');
    if (note) {
      note.classList.toggle('is-warn', r.empty || r.messy);
      note.textContent = r.empty ? 'Im Bild wurde keine Figur gefunden. Schieb den Regler nach links oder wähl ein Bild mit ruhigerem Hintergrund.'
        : r.mode === 'alpha' ? 'Durchsichtiger Hintergrund erkannt: Alles Sichtbare wird zur Silhouette.'
        : r.messy ? 'Der Hintergrund ist unruhig, die Silhouette wird ungenau. Stell die Figur vorher frei: auf dem Mac im Finder mit Rechtsklick > Schnellaktionen > «Hintergrund entfernen», auf dem iPhone in Fotos die Figur gedrückt halten und teilen.'
        : 'Einfarbiger Hintergrund erkannt. Mit dem Regler stellst du ein, wie viel davon wegfällt.';
    }
  } catch { if (note) { note.classList.add('is-warn'); note.textContent = 'Das Bild konnte nicht gelesen werden.'; } }
}
function bindOwnOutlines(root) {
  root.querySelectorAll('[data-outline-mode]').forEach(b => b.onclick = () => {
    const [ci, qi, m] = b.dataset.outlineMode.split(':'), q = builderState.categories[+ci].questions[+qi];
    if ((q.outlineMode || 'land') === m) return;
    q.outlineMode = m;
    if (m === 'bild') { if (outlineCodeOf(q.image_url)) Object.assign(q, { image_url: null, outlineCode: null, correct_answer: '' }); if (/^Welches Land ist das\?$/.test(String(q.prompt).trim())) q.prompt = ''; }
    else if (isOwnOutline(q)) Object.assign(q, { image_url: null, outlineOrig: null, correct_answer: '' });
    markDirty(); renderCategoryEditors();
  });
  root.querySelectorAll('[data-outline-file]').forEach(el => el.onchange = async e => {
    const picked = e.target.files?.[0]; e.target.value = ''; if (!picked) return;
    const [ci, qi] = e.target.dataset.outlineFile.split(':').map(Number), q = builderState.categories[ci].questions[qi];
    q._outlineBusy = true; builderOpen.add(ci + ':' + qi); renderCategoryEditors();
    let file;
    try { file = await prepareQuestionImage(picked); }
    catch (err) { q._outlineBusy = false; renderCategoryEditors(); toast(err.message, 5000); return; }
    if (q._outlinePreview) URL.revokeObjectURL(q._outlinePreview);
    Object.assign(q, { _outlineBusy: false, _outlineFile: file, _outlinePreview: URL.createObjectURL(file), _outlineDirty: true, outlineTol: OL_TOL });
    if (!String(q.prompt || '').trim()) q.prompt = 'Wer ist das?';
    setMsg('builderError'); markDirty(); renderCategoryEditors();
  });
  root.querySelectorAll('[data-outline-tol]').forEach(inp => inp.oninput = () => {
    const [ci, qi] = inp.dataset.outlineTol.split(':').map(Number), q = builderState.categories[ci].questions[qi];
    q.outlineTol = Number(inp.value); q._outlineDirty = true; markDirty();
    const box = root.querySelector(`[data-outline-own="${ci}:${qi}"]`);
    cancelAnimationFrame(inp._raf); inp._raf = requestAnimationFrame(() => box && drawOutlinePreview(box));
  });
  root.querySelectorAll('[data-outline-own]').forEach(drawOutlinePreview);
}
function addCategory() { builderState.categories.push(newCategory('Kategorie ' + (builderState.categories.length + 1))); builderCatOpen.add(builderState.categories.length - 1); markDirty(); renderCategoryEditors(); }
async function removeCategory(ci) {
  if (builderState.categories.length === 1) { toast('Mindestens eine Kategorie behalten'); return; }
  if (!(await askConfirm('Kategorie «' + builderState.categories[ci].title + '» mit allen Fragen löschen?', { ok: 'Löschen', danger: true }))) return;
  builderState.categories.splice(ci, 1); builderOpen = new Set();
  builderCatOpen = new Set([...builderCatOpen].filter(i => i !== ci).map(i => i > ci ? i - 1 : i));
  markDirty(); renderCategoryEditors();
}
function addQuestion(ci) { const qs = builderState.categories[ci].questions; const last = qs.at(-1)?.points || 0; qs.push(newQuestion(last ? last + 100 : 100)); builderOpen.add(ci + ':' + (qs.length - 1)); markDirty(); renderCategoryEditors(); }
function removeQuestion(ci, qi) {
  const cat = builderState.categories[ci], [removed] = cat.questions.splice(qi, 1), filler = !cat.questions.length;
  if (filler) cat.questions.push(newQuestion(100));
  builderOpen = new Set(); markDirty(); renderCategoryEditors();
  undoToast('Frage gelöscht', () => {
    if (!builderState?.categories.includes(cat)) return;
    if (filler) cat.questions.splice(0, 1);
    cat.questions.splice(qi, 0, removed); builderOpen = new Set([ci + ':' + qi]); markDirty(); renderCategoryEditors();
  });
}
function removeQuestionImage(ci, qi) { const q = builderState.categories[ci].questions[qi]; if (q._imagePreview) URL.revokeObjectURL(q._imagePreview); Object.assign(q, { _imageFile: null, _imagePreview: null, image_url: null, _imageError: '', imageText: '' }); if (q.format === 'color') Object.assign(q, { colorPick: null, color_task: null }); markDirty(); renderCategoryEditors(); }

/* Farbfrage im Editor: auf die gesuchte Farbe tippen, der Bereich wird grau */
const CE_MAX = 1000, CE_MIN = 480, CE_GREY = [168, 168, 168], ceCache = new Map();
function colorEditorHtml(q, key, ci, qi) {
  const img = q._imagePreview || q.image_url || '', hex = isHexColor(q.correct_answer) ? q.correct_answer.toUpperCase() : '';
  return `<div class="color-editor">
    <div class="media-row"><span class="media-label">Logo</span>${fileButton(img ? 'Anderes Logo' : 'Logo wählen', IMG_ACCEPT, `data-img="${key}"`)}${img ? trashBtn(`removeQuestionImage(${ci},${qi})`, 'Logo entfernen') : ''}${q._imageBusy ? '<span class="media-note">Bild wird vorbereitet …</span>' : ''}</div>${q._imageError ? `<p class="error media-error" role="alert">${safe(q._imageError)}</p>` : ''}
    ${img ? `<div class="ce-pair">
        <figure><canvas class="ce-src" data-cpick="${key}" aria-label="Originalbild: auf die gesuchte Farbe tippen"></canvas><figcaption>Auf die gesuchte Farbe tippen</figcaption></figure>
        <figure><canvas class="ce-out ${q.colorPick ? '' : 'is-empty'}" data-cprev="${key}"></canvas><figcaption>${q.colorPick ? 'So sehen es die Teams' : 'Noch keine Farbe gewählt'}</figcaption></figure>
      </div>
      <label for="ctol-${key}">Bereich</label><input id="ctol-${key}" type="range" min="4" max="60" step="1" value="${q.colorTol}" data-ctol="${key}">
      <label for="chex-${key}">Lösung</label><div class="ce-hex"><span class="swatch" data-cswatch="${key}" style="background:${hex || 'transparent'}"></span><input id="chex-${key}" data-chex="${key}" value="${safe(hex)}" placeholder="#E30613" maxlength="7" spellcheck="false" autocomplete="off"></div>
`
    : ''}
  </div>`;
}
function baseCanvasFor(url) {
  if (!ceCache.has(url)) {
    const job = (async () => {
      const res = await fetch(url, { mode: 'cors' }); if (!res.ok) throw new Error('Bild nicht erreichbar');
      const bmp = await createImageBitmap(await res.blob());
      const m = Math.max(bmp.width, bmp.height), s = m > CE_MAX ? CE_MAX / m : m < CE_MIN ? CE_MIN / m : 1, c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
      c.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
      return c;
    })();
    ceCache.set(url, job); job.catch(() => ceCache.delete(url));
  }
  return ceCache.get(url);
}
function sampleColor(base, [x, y]) {
  const w = base.width, h = base.height, px = Math.round(x * (w - 1)), py = Math.round(y * (h - 1));
  const x0 = Math.max(0, px - 2), y0 = Math.max(0, py - 2), d = base.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, Math.min(w, px + 3) - x0, Math.min(h, py + 3) - y0).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  return n ? [r / n, g / n, b / n].map(Math.round) : null;
}
function colorizeCanvas(base, target, tol) {
  const w = base.width, h = base.height, src = base.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const grey = new ImageData(w, h), mask = new ImageData(w, h), gd = grey.data, md = mask.data, tLab = rgbToLab(target), memo = new Map();
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3]; gd[i] = src[i]; gd[i + 1] = src[i + 1]; gd[i + 2] = src[i + 2]; gd[i + 3] = a;
    if (!a) continue;
    const key = (src[i] << 16) | (src[i + 1] << 8) | src[i + 2];
    let wgt = memo.get(key);
    if (wgt === undefined) {
      const L = rgbToLab([src[i], src[i + 1], src[i + 2]]), d = Math.hypot(L[0] - tLab[0], L[1] - tLab[1], L[2] - tLab[2]);
      wgt = d <= tol ? 1 : d >= tol * 2 ? 0 : 1 - (d - tol) / tol; memo.set(key, wgt);
    }
    if (!wgt) continue;
    for (let k = 0; k < 3; k++) gd[i + k] = Math.round(src[i + k] * (1 - wgt) + CE_GREY[k] * wgt);
    md[i] = md[i + 1] = md[i + 2] = 255; md[i + 3] = Math.round(a * wgt);
  }
  const mk = data => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(data, 0, 0); return c; };
  return { grey: mk(grey), mask: mk(mask) };
}
async function drawColorEditor(q, key, takeHex = false) {
  const root = $('categoryEditors'), src = root.querySelector(`[data-cpick="${key}"]`), out = root.querySelector(`[data-cprev="${key}"]`);
  const url = q._imagePreview || q.image_url; if (!src || !url) return;
  let base; try { base = await baseCanvasFor(url); } catch { setMsg('builderError', 'Das Bild konnte nicht geladen werden. Lade es bitte neu hoch.'); return; }
  src.width = out.width = base.width; src.height = out.height = base.height;
  const sx = src.getContext('2d'); sx.drawImage(base, 0, 0);
  const ox = out.getContext('2d'); ox.clearRect(0, 0, out.width, out.height);
  if (!q.colorPick) return;
  const target = sampleColor(base, q.colorPick);
  if (!target) { setMsg('builderError', 'Diese Stelle ist durchsichtig. Tippe bitte direkt auf eine Farbe.'); return; }
  if (takeHex) {
    q.correct_answer = rgbToHex(target);
    const inp = root.querySelector(`[data-chex="${key}"]`), sw = root.querySelector(`[data-cswatch="${key}"]`);
    if (inp) inp.value = q.correct_answer; if (sw) sw.style.background = q.correct_answer;
  }
  ox.drawImage(colorizeCanvas(base, target, q.colorTol).grey, 0, 0);
  out.classList.remove('is-empty'); const cap = out.parentElement.querySelector('figcaption'); if (cap) cap.textContent = 'So sehen es die Teams';
  const r = Math.max(6, base.width / 60), cx = q.colorPick[0] * base.width, cy = q.colorPick[1] * base.height;
  sx.lineWidth = Math.max(2, r / 3); sx.strokeStyle = '#fff'; sx.beginPath(); sx.arc(cx, cy, r, 0, 7); sx.stroke();
  sx.lineWidth = Math.max(1, r / 6); sx.strokeStyle = '#111'; sx.beginPath(); sx.arc(cx, cy, r + sx.lineWidth * 1.5, 0, 7); sx.stroke();
}
function bindColorEditors(root) {
  const qOf = key => { const [ci, qi] = key.split(':').map(Number); return builderState.categories[ci].questions[qi]; };
  root.querySelectorAll('[data-cpick]').forEach(cv => {
    const key = cv.dataset.cpick, q = qOf(key);
    drawColorEditor(q, key);
    cv.onclick = e => {
      const r = cv.getBoundingClientRect();
      q.colorPick = [clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height)];
      q._colorDirty = true; setMsg('builderError'); markDirty(); drawColorEditor(q, key, true);
    };
  });
  root.querySelectorAll('[data-ctol]').forEach(el => {
    let timer = null;
    el.oninput = e => { const key = e.target.dataset.ctol, q = qOf(key); q.colorTol = +e.target.value; q._colorDirty = true; markDirty(); clearTimeout(timer); timer = setTimeout(() => drawColorEditor(q, key), 80); };
  });
  root.querySelectorAll('[data-chex]').forEach(el => el.oninput = e => {
    const key = e.target.dataset.chex, q = qOf(key); let v = e.target.value.trim(); if (/^[0-9a-f]{6}$/i.test(v)) v = '#' + v;
    q.correct_answer = v.toUpperCase(); markDirty();
    const sw = root.querySelector(`[data-cswatch="${key}"]`); if (sw) sw.style.background = isHexColor(v) ? v : 'transparent';
  });
}
const canvasPng = c => new Promise((ok, fail) => c.toBlob(b => b ? ok(b) : fail(new Error('Bild konnte nicht erzeugt werden')), 'image/png'));
async function prepareColorTask(q, quizId) {
  const base = await baseCanvasFor(q._imagePreview || q.image_url);
  const target = sampleColor(base, q.colorPick); if (!target) throw new Error('Farbfrage: Die angetippte Stelle ist durchsichtig. Bitte direkt auf eine Farbe tippen.');
  const { grey, mask } = colorizeCanvas(base, target, q.colorTol);
  const [gb, mb] = await Promise.all([canvasPng(grey), canvasPng(mask)]);
  const [grey_url, mask_url] = await Promise.all([
    uploadQuestionImage(new File([gb], 'grau.png', { type: 'image/png' }), quizId, 'image/png'),
    uploadQuestionImage(new File([mb], 'maske.png', { type: 'image/png' }), quizId, 'image/png'),
  ]);
  q.color_task = { grey_url, mask_url, pick: q.colorPick.map(v => Math.round(v * 10000) / 10000), tol: q.colorTol };
  q._colorDirty = false;
}
/* Fragebilder: Formate, die der Speicher direkt annimmt, gehen unverändert hoch, solange sie klein genug sind.
   Alles andere (HEIC, AVIF, TIFF, BMP, grosse Fotos) liest der Browser ein und speichert es neu:
   höchstens 2400 Pixel lang, als JPEG oder bei möglicher Transparenz als WebP. */
const IMG_DIRECT = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
/* true, wenn mindestens ein Pixel nicht voll deckend ist (Stichprobe, bei grossen Bildern jeder n-te Pixel) */
function hasTransparency(c) {
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
  const step = Math.max(1, Math.floor(d.length / 4 / 400000)) * 4;
  for (let i = 3; i < d.length; i += step) if (d[i] < 255) return true;
  return false;
}
const IMG_MAX_BYTES = 6 * 1024 * 1024, IMG_MAX_SIDE = 2400;
async function prepareQuestionImage(file) {
  const type = (file.type || '').toLowerCase(), heic = /hei[cf]/.test(type) || /\.hei[cf]$/i.test(file.name || '');
  if (type && !type.startsWith('image/') && !heic) throw new Error('Das ist keine Bilddatei. Bitte ein Bild wählen (JPG, PNG, WebP oder GIF).');
  if (type === 'image/gif' && file.size <= IMG_MAX_BYTES) return file;
  let src;
  try { src = await decodeImage(file); }
  catch {
    if (IMG_DIRECT.includes(type) && file.size <= IMG_MAX_BYTES) return file;
    throw new Error(heic ? 'Dieser Browser kann HEIC-Bilder (iPhone-Fotos) nicht lesen. Exportiere das Bild als JPG oder öffne MOQUIZ in Safari.' : 'Dieses Bild lässt sich nicht öffnen. Speichere es als JPG oder PNG und versuche es nochmals.');
  }
  /* SVG ohne feste Grösse: auf 1200 Pixel Breite zeichnen */
  let w = src.width || src.naturalWidth, h = src.height || src.naturalHeight;
  if (!w || !h) { w = 1200; h = 900; }
  if (/svg/.test(type) || /\.svg$/i.test(file.name || '')) { const f = 1600 / Math.max(w, h); w *= f; h *= f; }   // Vektorlogos scharf rendern
  if (IMG_DIRECT.includes(type) && file.size <= IMG_MAX_BYTES && Math.max(w, h) <= IMG_MAX_SIDE) { src.close?.(); return file; }
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  const draw = k => { c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); g.clearRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height); };
  let k = Math.min(1, IMG_MAX_SIDE / Math.max(w, h)); draw(k);
  /* Transparenz an den Pixeln erkennen, nicht am Dateityp (SVG-Logos, Dateien ohne Typ).
     Transparente Bilder nie als JPEG speichern: JPEG kennt keine Transparenz, der Hintergrund würde schwarz. */
  const alpha = hasTransparency(c);
  const toBlob = (t, q) => new Promise(ok => c.toBlob(ok, t, q));
  let out = null;
  if (alpha) {
    for (let tries = 0; tries < 6; tries++) {
      out = await toBlob('image/webp', .9);
      if (!out || out.type !== 'image/webp') out = await toBlob('image/png');
      if (out && out.size <= IMG_MAX_BYTES) break;
      k *= .75; draw(k);   // zu gross: kleiner zeichnen statt JPEG
    }
  } else {
    g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'source-over';
    out = await toBlob('image/jpeg', .86);
    if (!out || out.size > IMG_MAX_BYTES) out = await toBlob('image/jpeg', .7);
  }
  src.close?.();
  if (!out || out.size > IMG_MAX_BYTES) throw new Error('Das Bild ist zu gross. Bitte ein kleineres Bild wählen.');
  const ext = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' }[out.type] || 'jpg';
  return new File([out], (file.name || 'bild').replace(/\.[^.]*$/, '') + '.' + ext, { type: out.type });
}
async function uploadQuestionImage(file, quizId, contentType = file.type, tag = '') {
  await ensureDb();
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  if (!authUser) throw new Error('Bitte zuerst anmelden');
  const path = authUser.id + '/' + quizId + '/' + (tag ? tag + '-' : '') + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12) + '.' + ext;
  const { error } = await db.storage.from('quiz-question-images').upload(path, file, { cacheControl: '3600', upsert: false, contentType: contentType || undefined });
  if (error) {
    const m = String(error.message || '');
    if (/mime|type/i.test(m)) throw new Error(`«${file.name}» hat ein Format, das nicht gespeichert werden kann. Bitte JPG, PNG, WebP oder GIF wählen.`);
    if (/size|large|exceed/i.test(m)) throw new Error(`«${file.name}» ist zu gross. Bitte eine kleinere Datei wählen.`);
    throw new Error(`«${file.name}» konnte nicht hochgeladen werden: ${m || 'unbekannter Fehler'}`);
  }
  return db.storage.from('quiz-question-images').getPublicUrl(path).data.publicUrl;
}
async function uploadPendingQuestionImages() {
  const jobs = [];
  builderState.categories.forEach(c => { if (c._imageFile) jobs.push((async () => {
    c.image_url = await uploadQuestionImage(c._imageFile, builderState.id); c._imageFile = null;
    if (c._imagePreview) { URL.revokeObjectURL(c._imagePreview); c._imagePreview = null; }
  })()); });
  builderState.categories.forEach(c => c.questions.forEach(q => {
    if (q.format === 'outline' && q.outlineMode === 'bild' && (q._outlinePreview || q.outlineOrig) && (q._outlineFile || q._outlineDirty || !isOwnOutline(q))) jobs.push(prepareOwnOutline(q, builderState.id));
    const colorJob = q.format === 'color' && q.colorPick && (q._colorDirty || q._imageFile || !q.color_task);
    if (q._imageFile || colorJob) jobs.push((async () => {
      if (colorJob) await prepareColorTask(q, builderState.id);
      if (q._imageFile) { q.image_url = await uploadQuestionImage(q._imageFile, builderState.id); q._imageFile = null; if (q._imagePreview) { URL.revokeObjectURL(q._imagePreview); q._imagePreview = null; } }
    })());
    if (q._audioFile) jobs.push((async () => { q.audio_url = await uploadQuestionImage(q._audioFile, builderState.id, audioMime(q._audioFile)); q._audioFile = null; if (q._audioPreview) { URL.revokeObjectURL(q._audioPreview); q._audioPreview = null; } })());
  }));
  await Promise.all(jobs);
}
function cleanBoard() {
  const errors = [], at = [];
  const board = builderState.categories.map((c, ci) => ({
    title: c.title.trim(), color: c.color || null, image_url: c.image_url || null,
    questions: c.questions.map((q, qi) => {
      let prompt = q.prompt || '', correct = q.correct_answer || '';
      const where = `Kategorie ${ci + 1}, Frage ${qi + 1}`;
      const fail = (msg, field = null) => { errors.push(where + ': ' + msg); at.push({ ci, qi, field }); };
      if (q.format === 'image' && !(q.image_url || q._imageFile)) fail('Bitte ein Bild wählen.');
      if (q.format === 'outline' && q.outlineMode === 'bild') {
        if (!(q._outlineFile || q.outlineOrig)) fail('Bitte ein Bild für den Umriss wählen.');
        if (!correct.trim()) fail('Bitte die Lösung eintragen, zum Beispiel den Namen der Figur.', 'correct_answer');
        if (!prompt.trim()) prompt = 'Wer ist das?';
        if (q.outlineOrig) correct = correct.trim() + '\n[Original: ' + q.outlineOrig + ']';
      } else if (q.format === 'outline') { if (!q.outlineCode) fail('Bitte ein Land wählen.'); if (!prompt.trim()) prompt = 'Welches Land ist das?'; }
      if (q.format === 'audio' && !(q.audio_url || q._audioFile)) fail('Bitte eine Audiodatei wählen.');
      if (q.format === 'tempo') {
        const bpm = parseNumber(correct);
        if (!(q.audio_url || q._audioFile)) fail('Eine Tempofrage braucht eine Audiodatei.');
        else if (!(bpm >= 20 && bpm <= 400)) fail('Das Tempo muss zwischen 20 und 400 BPM liegen.', 'correct_answer');
        prompt = composeTempo(prompt.trim() || 'Tippt das Tempo nach!');
        correct = bpm ? (Math.round(bpm * 10) / 10) + ' BPM' : '';
      }
      if (q.format === 'color') {
        if (!(q.image_url || q._imageFile)) fail('Eine Farbfrage braucht ein Bild.');
        else if (!q.colorPick) fail('Tippe im Bild auf die Farbe, die erraten werden soll.');
        else if (!isHexColor(correct)) fail('Die Lösung muss ein Farbcode wie #E30613 sein.');
        if (!prompt.trim()) prompt = 'Welche Farbe fehlt im Logo?';
        correct = correct.trim().toUpperCase();
      }
      if (q.format === 'list' || q.format === 'chain') {
        if (!prompt.trim()) fail('Bitte die Frage eingeben.', 'prompt');
        prompt = q.format === 'chain' ? composeChain(prompt) : composeList(prompt);
        if (q.listSource === 'custom') {
          const lines = listEntries(q.listText);
          if (lines.length < 2) fail('Die eigene Liste braucht mindestens zwei Antworten.', 'listText');
          correct = lines.join('\n');
          if (correct.length > 20000) fail('Die Liste ist zu lang (höchstens 20 000 Zeichen).', 'listText');
        } else correct = '@ortschaften-ch';
      }
      if (q.format === 'estimate') {
        if (!isNumericSolution(correct)) fail('Die Lösung einer Schätzfrage muss eine Zahl sein.', 'correct_answer');
        if (!prompt.trim()) fail('Bitte die Frage eingeben.', 'prompt');
        prompt = composeEstimate(prompt, q.unit); correct = correct.trim();
      }
      if (q.format === 'angle') {
        if (!prompt.trim()) fail('Bitte die Frage eingeben.', 'prompt');
        if (angleTarget(correct) == null) fail('Die Lösung muss ein Winkel zwischen 0 und 180 Grad sein oder eine Steigung in %.', 'correct_answer');
        prompt = composeMarked(prompt, ANGLE_MARK); correct = correct.trim();
      }
      if (q.format === 'compass') {
        if (!prompt.trim()) fail('Bitte die Frage eingeben.', 'prompt');
        if ((q.compassMode || 'dir') === 'place') {
          if (q.pinLat == null) fail('Tippe auf die Karte, um den Ort zu setzen.');
          prompt = composeMarked(prompt, compassMark(q.pinMap));
          correct = q.pinLat != null ? geoText(q.pinLat, q.pinLon, String(q.pinLabel || '').trim().replace(/\|/g, '/')) : '';
        } else { prompt = composeMarked(prompt, compassMark()); correct = q.compassDir || 'N'; }
      }
      if (q.format === 'pin') {
        if (!prompt.trim()) fail('Bitte die Frage eingeben.', 'prompt');
        if (q.pinLat == null) fail('Tippe auf die Karte, um die Lösung zu setzen.');
        prompt = composeMarked(prompt, pinMark(q.pinMap));
        correct = q.pinLat != null ? geoText(q.pinLat, q.pinLon, String(q.pinLabel || '').trim().replace(/\|/g, '/')) : '';
      }
      if (q.format === 'mc') {
        const filled = q.options.map((o, oi) => ({ o: o.trim(), oi })).filter(x => x.o);
        if (filled.length < 2) fail('Multiple Choice braucht mindestens zwei Optionen.');
        const ci2 = filled.findIndex(x => MC_LETTERS[x.oi] === q.correctLetter);
        if (filled.length >= 2 && ci2 < 0) fail('Die als richtig markierte Option ist leer.');
        if (filled.length >= 2) { prompt = composeMC(prompt, filled.map(x => x.o)); correct = ci2 >= 0 ? MC_LETTERS[ci2] + ') ' + filled[ci2].o : ''; }
      }
      const capt = String(q.imageText || '').replace(/[\]\n\r]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (capt && (q.image_url || q._imageFile) && ['image', 'pin', 'outline', 'text', 'mc', 'estimate'].includes(q.format)) prompt = `[Bildtext: ${capt}]\n` + prompt;
      return { prompt, correct_answer: correct, image_url: q.image_url || null, audio_url: q.audio_url || null, color_task: q.format === 'color' ? q.color_task || null : null, points: Math.max(0, Number(q.points) || 0), question_type: q.format === 'chain' ? 'all' : c.question_type || 'all', duration_seconds: 45 };
    }),
  }));
  return { board, errors, at };
}
/* Fehler im Editor: Frage aufklappen, hinscrollen, Feld markieren und die Meldung direkt dort zeigen */
function showBuilderError(msg, at) {
  setMsg('builderError', msg);
  if (!at) return;
  builderCatOpen.add(at.ci); builderOpen.add(at.ci + ':' + at.qi); renderCategoryEditors();
  const el = document.querySelector(`.question-editor[data-open="${at.ci}:${at.qi}"]`); if (!el) return;
  el.classList.add('has-error');
  el.querySelector('.question-editor-body')?.insertAdjacentHTML('afterbegin', `<p class="q-error" role="alert">${safe(msg.replace(/^Kategorie \d+, Frage \d+: /, ''))}</p>`);
  el.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  const f = at.field && el.querySelector(`[data-q="${at.ci}:${at.qi}:${at.field}"]`);
  if (f) { f.classList.add('is-invalid'); f.setAttribute('aria-invalid', 'true'); f.focus({ preventScroll: true }); }
}
async function saveQuiz() {
  if (!requireAccount(saveQuiz)) return;
  builderState.title = $('quizTitle').value.trim(); setMsg('builderError');
  if (!builderState.title) { setMsg('builderError', 'Bitte einen Titel eingeben.'); $('quizTitle').focus(); return; }
  if (builderState.categories.some(c => !c.title.trim())) { setMsg('builderError', 'Bitte jeder Kategorie einen Namen geben.'); return; }
  const { errors, at } = cleanBoard(); if (errors.length) { showBuilderError(errors[0], at[0]); return; }
  $('saveQuiz').disabled = true;
  const draftBefore = draftKey();
  try {
    if (!builderState.id) { const data = await rpc('create_quiz_set', { p_title: builderState.title }); builderState.id = data[0].quiz_set_id; }
    await uploadPendingQuestionImages();
    const { board } = cleanBoard();
    await rpc('save_quiz_set', { p_quiz_set_id: builderState.id, p_owner_secret: '', p_title: builderState.title, p_board: board });
    boardQuizId = null; markDirty(false); dropDraft(draftBefore); toast('Quiz gespeichert');
    await renderQuizLibrary(); $('builderEditor').classList.add('hidden'); $('builderLibrary').classList.remove('hidden');
  } catch (e) { setMsg('builderError', errText(e)); }
  finally { $('saveQuiz').disabled = false; }
}
async function deleteQuiz(id) {
  if (!requireAccount(() => deleteQuiz(id))) return;
  const t = quizSets.find(q => q.id === id)?.title || 'dieses Quiz';
  if (!(await askConfirm('«' + t + '» löschen?', { ok: 'Löschen', danger: true }))) return;
  try { await rpc('delete_quiz_set', { p_quiz_set_id: id, p_owner_secret: '' }); boardQuizId = null; await renderQuizLibrary(); toast('Quiz gelöscht'); }
  catch (e) { setMsg('libraryError', errText(e)); }
}
async function leaveEditor() {
  if (builderDirty && !(await askConfirm('Ungespeicherte Änderungen verwerfen?', { ok: 'Verwerfen', danger: true }))) return;
  markDirty(false); $('builderEditor').classList.add('hidden'); $('builderLibrary').classList.remove('hidden'); renderQuizLibrary();
}

/* =========================================================
   Takt (Timer, Töne, automatische Abgabe)
   ========================================================= */
function tick() {
  if (!current.roomId || !roomState) return;
  const rem = remainingSeconds();
  if (roomState.active_question_id && rem != null && !roomState.question_paused) roundTotal = Math.max(roundTotal, rem);
  updateTimers();
  /* Buzzer-Fenster abgelaufen: alle Ansichten neu zeichnen, der Host schliesst den Buzzer */
  const bx = buzzExpired();
  if (bx !== lastBuzzExpired) {
    lastBuzzExpired = bx;
    if (bx) { render(); if (current.mode === 'host' && autoClosedKey !== activeRoundKey) { autoClosedKey = activeRoundKey; closeBuzzer(); } }
  }
  if (roomState.active_question_id && rem != null && lastRem != null && rem !== lastRem && !roomState.question_paused) {
    if (rem > 0 && rem <= 5) playFx('tick');
    if (rem === 0 && lastRem > 0) { playFx('end'); if (current.mode === 'player' && canAnswerNow() && !mySubmission) vibrate(200); }
  }
  const changedToZero = rem === 0 && lastRem !== 0;
  if (changedToZero) zeroSince = Date.now(); else if (rem !== 0) zeroSince = 0;
  lastRem = rem;
  if (zeroSince && current.mode === 'host') maybeAutoColor();
  if (hostLike() && activeQuestion?.question_type === 'all' && changedToZero) render();
  if (current.mode === 'player') {
    /* Nachfrist vorbei oder Raum verwaist: Handy zeigt «Zeit um» und den Knopf zum Verlassen */
    const closed = answerClosed(), hide = playerFootHidden();
    if (closed !== tick.closed) { const first = tick.closed === undefined; tick.closed = closed; if (!first && !mySubmission) render(); }
    $('player').classList.toggle('in-question', hide);
  }
  if (current.mode === 'player' && roomState.active_question_id && activeQuestion) {
    if (canAnswerNow() && !mySubmission && !roomState.question_revealed && !roomState.question_paused && rem === 0 && (msSinceEnd() ?? 0) <= AUTO_SUBMIT_MS) { if (parseList(activeQuestion.prompt)) { if (submittedRound !== activeRoundKey + ':auto') { submittedRound = activeRoundKey + ':auto'; listAutoSubmit(); } } else submitCurrentAnswer(true); }
  }
}
setInterval(tick, 250);
setInterval(() => { if (current.mode === 'host' && lastScreenAlive && Date.now() - lastScreenAlive > 10000) { $('host').classList.remove('screen-on'); $('openScreen').textContent = 'Beamer-Ansicht öffnen'; lastScreenAlive = 0; } }, 3000);

/* =========================================================
   Ereignisse und Start
   ========================================================= */
function exposeGlobals() {
  Object.assign(window, {
    backToOwnRoom, shareQuiz, setDrawMode, setDrawSplit, runDraw, editDrawNames, cancelDrawEdit, releaseDrawnTeam, chainAllow, chainTogglePause,
    chooseQuestion, pickTeamForQuestion, finishQuestion, finishToPodium, removeQuestionImage, closeBuzzer, reopenBuzzer, revealAnswers, addTime, togglePause,
    gradeSubmission, applySuggestions, wrongAndReopen, manualAward, toggleSolution, toggleRanking, showPodium, hidePodium,
    openRebound, toggleListItem, startIntro, openZoom, openFinalPicker, startFinal, startFinalQuestion, cancelFinal, selectQuiz, changeQuiz, openBuilder, openScreen, copyJoinLink, leaveHostConfirm,
    editQuiz, duplicateQuiz, deleteQuiz, removeCategory, addQuestion, removeQuestion, removeQuestionAudio,
    showRecap, hideRecap, hostAudio, screenAudioPlay, advanceTempo,
  });
}
function bindStatic() {
  bindProfileMenu();
  $('accountButton').onclick = () => { if (authUser) signOutAccount(); else openAuthModal(); };
  $('menuLogin').onclick = () => openAuthModal(null, 'login');
  $('menuSignup').onclick = () => openAuthModal(null, 'signup');
  $('openPassword').onclick = openPasswordDialog;
  $('closePw').onclick = $('pwCancel').onclick = closePasswordDialog;
  $('pwForm').onsubmit = e => { e.preventDefault(); savePassword(); };
  $('dlgOk').onclick = () => closeDlg($('dlgInput').classList.contains('hidden') ? true : $('dlgInput').value);
  $('selfieInput').onchange = onSelfie;
  bindZoom();
  $('closeEmoji').onclick = () => $('emojiModal').classList.add('hidden');
  $('emojiSearch').oninput = e => emojiData && renderEmojiSheet(e.target.value);
  $('emojiGrid').onclick = e => { const b = e.target.closest('[data-pick]'); if (b) pickEmoji(b.dataset.pick); };
  $('dlgCancel').onclick = () => closeDlg(false);
  $('dlgModal').onclick = e => { if (e.target === $('dlgModal')) closeDlg(false); };
  $('closeAuth').onclick = closeAuthModal;
  $('authForm').onsubmit = e => { e.preventDefault(); authMode === 'signup' ? signupAccount() : loginAccount(); };
  $('authSignup').onclick = signupAccount;
  $('authShowPw').onclick = () => { const show = $('authPassword').type === 'password'; ['authPassword', 'authPassword2'].forEach(id => { $(id).type = show ? 'text' : 'password'; }); $('authShowPw').textContent = show ? 'Verbergen' : 'Anzeigen'; $('authShowPw').setAttribute('aria-pressed', String(show)); };
  $('brandHome').onclick = () => { if (!current.mode) show('home'); };
  $('joinForm').onsubmit = joinRoom;
  $('joinCode').oninput = e => {
    const v = normaliseCode(e.target.value); e.target.value = v;
    loadJoinDraw().then(() => { if (v.length === 4 && !joinDraw.teams.length && document.activeElement === e.target) $('teamName').focus(); });
  };
  $('createRoom').onclick = createRoom;
  $('openBuilder').onclick = () => openBuilder();
  $('openStats').onclick = () => openStats();
  $('openInbox').onclick = () => openInbox();
  $('openFeedback').onclick = () => openFeedback();
  $('openGuideMenu').onclick = $('openGuideEditor').onclick = () => openGuide();
  $('closeGuide').onclick = closeGuide;
  $('closeFb').onclick = $('fbCancel').onclick = closeFeedback;
  $('fbForm').onsubmit = e => { e.preventDefault(); sendFeedback(); };
  $('fbMessage').oninput = () => { if ($('fbMessage').value.trim()) { setMsg('fbMessageErr'); $('fbMessage').removeAttribute('aria-invalid'); } };
  $('builderBack').onclick = closeBuilder;
  $('newQuiz').onclick = startNewQuiz;
  $('editorCancel').onclick = leaveEditor;
  $('addCategory').onclick = addCategory;
  $('saveQuiz').onclick = saveQuiz;
  $('undoEdit').onclick = () => stepHistory(-1); $('redoEdit').onclick = () => stepHistory(1);
  $('openVersions').onclick = openVersions; $('closeVersions').onclick = closeVersions;
  $('versionsModal').addEventListener('click', e => { if (e.target === $('versionsModal')) closeVersions(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('versionsModal').classList.contains('hidden') && $('dlgModal').classList.contains('hidden')) closeVersions(); });
  document.addEventListener('keydown', e => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'z') return;
    if ($('builderEditor').classList.contains('hidden') || $('builder').classList.contains('hidden') || document.querySelector('.modal:not(.hidden)')) return;
    e.preventDefault(); stepHistory(e.shiftKey ? 1 : -1);
  });
  $('quizTitle').oninput = e => { if (builderState) { builderState.title = e.target.value; markDirty(); } };
  $('openScreen').onclick = openScreen;
  $('phoneControl').onclick = openPhoneControl;
  $('closePhone').onclick = () => $('phoneModal').classList.add('hidden');
  $('switchToScreen').onclick = switchToScreen;
  $('copyControlLink').onclick = () => copyText(controlLink(), 'Steuerungslink kopiert');
  $('soundToggle').onclick = () => setSound(!Sfx.enabled);
  $('leaveHost').onclick = leaveHostConfirm;
  $('leavePlayer').onclick = leavePlayerConfirm;
  $('addPhone').onclick = openTeamPhone;
  $('closeTeamPhone').onclick = () => $('teamPhoneModal').classList.add('hidden');
  $('copyTeamLink').onclick = () => copyText(teamLink(), 'Link fürs Team kopiert');
  $('closeKeys').onclick = () => $('keysModal').classList.add('hidden');
  $('openHistory').onclick = openHistory;
  $('closeHistory').onclick = () => $('historyModal').classList.add('hidden');
  $('scrTheme').onclick = () => setBeamerDark(!document.body.classList.contains('beamer-dark'));
  setBeamerDark(storageGet('moquizBeamerDark') === '1', false);
  document.addEventListener('fullscreenchange', () => { if (current.mode === 'screen') render(); });
  $('cancelTeamPicker').onclick = closeTeamPicker;
  $('cancelFinal').onclick = () => $('finalModal').classList.add('hidden');
  $('scrSound').onclick = () => { if (Sfx.enabled && !Sfx.running) { Sfx.unlock(); setTimeout(render, 80); } else setSound(!Sfx.enabled); };
  window.addEventListener('storage', e => { if (e.key === 'moquizSound' && e.newValue) { Sfx.sync(e.newValue !== 'off'); render(); } });
  $('scrFull').onclick = toggleFullscreen;
  watchModals();
  /* Beamer-Werkzeuge (Ton, Vollbild) nur zeigen, solange jemand die Maus bewegt */
  const wake = () => { if (current.mode !== 'screen') return; $('scrTools').classList.add('is-awake'); clearTimeout(wake.t); wake.t = setTimeout(() => $('scrTools').classList.remove('is-awake'), 2500); };
  ['mousemove', 'pointerdown', 'focusin'].forEach(ev => document.addEventListener(ev, wake, { passive: true }));
  document.addEventListener('keydown', e => {
    if (current.mode === 'screen' && (e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey) toggleFullscreen();
    if (e.key === 'Escape') {
      if (profileMenuOpen()) { toggleProfileMenu(false); $('profileButton').focus(); return; }
      if (document.querySelector('.lib-menu:not(.hidden)')) return;
      if (!$('dlgModal').classList.contains('hidden')) { closeDlg(false); return; }
      document.querySelectorAll('.modal:not(.hidden)').forEach(m => { if (m.id !== 'authModal') m.classList.add('hidden'); else closeAuthModal(); }); return;
    }
    onHostKey(e);
  });
  document.addEventListener('pointerdown', () => { if (hostLike()) { const was = Sfx.running; Sfx.unlock(); if (!was && current.mode === 'screen') setTimeout(render, 80); } }, { passive: true });
}
const SHORTCUTS = [
  ['Leertaste', 'Timer pausieren oder fortsetzen'], ['L', 'Lösung allen zeigen oder verbergen'], ['A', 'Antworten jetzt aufdecken'],
  ['V', 'Vorschläge übernehmen oder automatisch bewerten'], ['J', 'Richtig (Zeile mit Fokus, sonst die nächste)'], ['N', 'Keine Punkte'], ['M', 'Falsch mit Abzug'], ['+', '10 Sekunden mehr'], ['P', 'Audio abspielen oder pausieren'],
  ['T', 'Tempofrage: Aufgabe zeigen, dann Timer starten'], ['B', 'Zurück zum Board'], ['R', 'Rangliste zeigen oder ausblenden'], ['H', 'Punkteverlauf'], ['?', 'Diese Übersicht'],
];
/* Beamer im dunklen Saal: dunkles Thema, im Browser gemerkt */
function setBeamerDark(on, save = true) {
  document.body.classList.toggle('beamer-dark', on);
  $('scrTheme').setAttribute('aria-pressed', String(on)); $('scrTheme').textContent = on ? 'Hell' : 'Dunkel';
  if (save) storageSet('moquizBeamerDark', on ? '1' : '0');
}
/* Punkteverlauf: jede Änderung eines Teamstands (Bewertung, Korrektur, manuelle Punkte), gruppiert nach Frage */
let historyLog = null, historyBusy = false, historyAgain = false;
async function openHistory() {
  $('historyModal').classList.remove('hidden');
  if (!historyLog) setHtml('historyList', '<p class="muted">Wird geladen …</p>');
  await loadHistory();
  $('closeHistory').focus({ preventScroll: true });
}
async function loadHistory() {
  if (historyBusy) { historyAgain = true; return; }
  historyBusy = true;
  try { historyLog = await rpc('host_get_score_log', hostArgs()) || []; renderHistory(); }
  catch (e) { setHtml('historyList', `<p class="error">${safe(e.message || 'Der Verlauf liess sich nicht laden.')}</p>`); }
  historyBusy = false;
  if (historyAgain) { historyAgain = false; loadHistory(); }
}
function historyOpen() { return !$('historyModal').classList.contains('hidden'); }
function renderHistory() {
  const log = historyLog || [];
  if (!log.length) { setHtml('historyList', '<p class="muted history-empty">Noch keine Punkte vergeben.</p>'); return; }
  /* Korrektur: dasselbe Team hatte bei derselben Frage schon früher eine Änderung */
  const seen = new Set(), fix = new Set();
  [...log].reverse().forEach(e => { if (e.manual || !e.question_id) return; const k = e.team_id + ':' + e.question_id; if (seen.has(k)) fix.add(e.id); seen.add(k); });
  const groups = [];
  log.forEach(e => {
    const key = e.manual ? 'm' : 'q:' + (e.question_id || '');
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(e); else groups.push({ key, e, items: [e] });
  });
  const time = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }); };
  const head = g => g.e.manual ? 'Manuell vergeben' : g.e.category ? `${g.e.category}, ${g.e.points} Punkte` : 'Ohne Frage';
  setHtml('historyList', groups.map(g => `<section class="hist-group"><h4>${safe(head(g))}<span>${time(g.items[g.items.length - 1].at)}</span></h4>${g.items.map(e => {
    const t = getTeam(e.team_id), cls = e.delta > 0 ? 'up' : 'down';
    return `<div class="hist-row" data-hist="${e.id}"><span class="hist-team">${t ? teamBadge(t) : '<span class="muted">Entferntes Team</span>'}</span>${fix.has(e.id) ? '<span class="hist-tag">Korrektur</span>' : ''}<b class="hist-delta ${cls}">${signed(e.delta)}</b><span class="hist-score">Stand ${safe(String(e.score))}</span></div>`;
  }).join('')}</section>`).join(''));
}
function openKeys() {
  $('keysList').innerHTML = SHORTCUTS.map(([k, d]) => `<div class="key-row"><kbd>${safe(k)}</kbd><span>${safe(d)}</span></div>`).join('');
  $('keysModal').classList.remove('hidden');
}
/* Bewerten per Tastatur (F31): J = richtig, N = keine Punkte, M = Abzug; Zeile mit dem Fokus, sonst die erste unbewertete */
function gradeByKey(k) {
  const rows = [...document.querySelectorAll('#hostQuestion .submission')];
  const row = rows.find(r => r.contains(document.activeElement)) || rows.find(r => !r.querySelector('.is-chosen') && r.querySelector('.grade'));
  const btn = row?.querySelector(k === 'j' ? '.grade [aria-label^="Richtig"]' : k === 'n' ? '.grade [aria-label="Keine Punkte"]' : '.grade [aria-label^="Falsch"]');
  if (!btn) return;
  btn.click();
  setTimeout(() => { const next = [...document.querySelectorAll('#hostQuestion .submission')].find(r => !r.querySelector('.is-chosen') && r.querySelector('.grade')); next?.querySelector('.grade button')?.focus(); }, 400);
}
function onHostKey(e) {
  if (current.mode !== 'host' || !roomState || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target, tag = t?.tagName || '';
  if (t?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
  if ($('host').classList.contains('hidden') || document.querySelector('.modal:not(.hidden)')) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, q = roomState.active_question_id ? activeQuestion : null;
  const rem = remainingSeconds(), winner = roomState.buzzer_winner_team_id;
  let act = null;
  if (k === ' ' && tag !== 'BUTTON' && q && (qType(q) !== 'buzzer' || winner) && rem > 0 && !roomState.question_revealed) act = togglePause;
  else if (k === 'l' && q) act = toggleSolution;
  else if (k === 'a' && q?.question_type === 'all' && !roomState.question_revealed && rem !== 0) act = revealAnswers;
  else if (k === 'v' && q) act = () => applySuggestions(!!parseMC(q.prompt) || !!colorTaskOf(q) || isTempo(q));
  else if (k === 't' && q && isTempo(q) && !tempoOpen(q)) act = advanceTempo;
  if (k === ' ' && q && introPending(q) && tag !== 'BUTTON') act = startIntro;
  else if (k === '+' && q && rem != null) act = () => addTime(10);
  else if (k === 'p' && q?.audio_url) act = () => hostAudio('toggle');
  else if (k === 'b' && q) act = backToBoard;
  else if (k === 'r' && !q && !ui.podium && roomState.quiz_set_id) act = toggleRanking;
  else if ((k === 'j' || k === 'n' || k === 'm') && q) act = () => gradeByKey(k);
  else if ((k === 'ArrowRight' || (k === ' ' && tag !== 'BUTTON')) && ui.podium && !ui.recap && !podiumDone()) act = nextPodium;
  else if (k === '?') act = openKeys;
  else if (k === 'h' && sortedTeams().length) act = () => (historyOpen() ? $('historyModal').classList.add('hidden') : openHistory());
  if (act) { e.preventDefault(); act(); }
}
/* Dialoge: Beim Öffnen springt der Fokus hinein, Tab bleibt im Dialog, beim Schliessen geht er zurück */
function watchModals() {
  let back = null;
  new MutationObserver(muts => {
    for (const m of muts) {
      const el = m.target; if (!el.classList?.contains('modal')) continue;
      const open = !el.classList.contains('hidden');
      if (open && !el.dataset.shown) {
        el.dataset.shown = '1'; if (!document.querySelector('.modal[data-shown]:not(#' + el.id + ')')) back = document.activeElement;
        setTimeout(() => { if (!el.contains(document.activeElement)) (el.querySelector('[autofocus]') || el.querySelector('input:not([type=hidden]), textarea, .team-picker button, button:not(.modal-close)') || el.querySelector('button'))?.focus(); }, 60);
      } else if (!open && el.dataset.shown) {
        delete el.dataset.shown;
        if (!document.querySelector('.modal[data-shown]') && back && document.contains(back)) { back.focus({ preventScroll: true }); back = null; }
      }
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const m = [...document.querySelectorAll('.modal:not(.hidden)')].pop(); if (!m) return;
    const f = [...m.querySelectorAll('button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.getClientRects().length);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (!m.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.(); else document.documentElement.requestFullscreen?.().catch(() => {});
  Sfx.unlock();
}
async function resumeHost() { loadHostUi(); show('host'); render(); await startLive(); }

(async function init() {
  exposeGlobals(); bindStatic(); renderEmojiPicker();
  const url = new URL(location.href);
  const path = location.pathname.replace(/^\/+|\/+$/g, '');
  const pathCode = /^[A-Za-z0-9]{4}$/.test(path) ? normaliseCode(path) : '';
  const joinCode = pathCode || normaliseCode(url.searchParams.get('join') || '');
  const token = location.hash.length > 1 ? decodeToken(location.hash.slice(1)) : null;
  const wantsScreen = url.searchParams.has('beamer');
  const wantsControl = url.searchParams.has('steuerung');
  const wantsTeam = url.searchParams.has('team');
  const shareToken = (/^teilen\/([0-9a-f]{24})$/.exec(path) || [])[1] || '';
  if (shareToken || /^teilen\b/.test(path)) history.replaceState(null, '', '/');
  if (joinCode) { $('joinCode').value = joinCode; $('home').classList.add('has-code'); }
  show(wantsScreen ? 'screen' : 'home'); updateAuthUI();

  try {
    await ensureDb();
    const { data: { session } } = await db.auth.getSession();
    authUser = session?.user || null; updateAuthUI();
    db.auth.onAuthStateChange((_event, newSession) => {
      authUser = newSession?.user || null; updateAuthUI();
      if (authUser) setTimeout(() => { claimLegacyQuizSets().then(() => loadQuizSets()).catch(() => {}); }, 0);
    });
    if (authUser) { await claimLegacyQuizSets(); try { await loadQuizSets(); } catch { /* später */ } }
    if (joinCode && !wantsScreen) loadJoinDraw();
    if (url.searchParams.has('statistik')) openStats();
    scheduleJoinDraw();
  } catch (e) {
    console.error(e); setMsg(wantsScreen ? 'hostError' : 'hostHomeError', connectionErrorText());
  }

  /* Beamer-Ansicht */
  if (wantsScreen) {
    const saved = readSavedSession();
    let stored = null; try { stored = JSON.parse(sessionStorage.getItem('moquizBeamer') || 'null'); } catch { /* egal */ }
    const src = token?.r ? { roomId: token.r, code: token.c, hostSecret: token.s } : stored?.roomId ? stored : saved?.mode === 'host' ? saved : null;
    /* Der Schlüssel verschwindet aus der Adresszeile, damit er nicht auf der Leinwand steht; ein Neuladen findet ihn im Fenster wieder */
    if (src && token?.r) { try { sessionStorage.setItem('moquizBeamer', JSON.stringify(src)); } catch { /* egal */ } history.replaceState(null, '', '/?beamer'); }
    if (!src) { setHtml('screenBody', screenMessage('Öffne die Beamer-Ansicht über die Host-Steuerung («Beamer-Ansicht öffnen»).')); return; }
    current = { mode: 'screen', roomId: src.roomId, code: src.code, hostSecret: src.hostSecret, teamId: null, teamToken: null };
    document.title = 'MOQUIZ Beamer · ' + src.code;
    render(); await startLive(); return;
  }

  /* Steuerung von einem anderen Gerät übernehmen */
  if (wantsControl && token?.r) {
    current = { mode: 'host', roomId: token.r, code: token.c, hostSecret: token.s, teamId: null, teamToken: null }; saveSession();
    history.replaceState(null, '', '/');
  }

  /* Weiteres Handy für ein bestehendes Team */
  if (wantsTeam && token?.r && token.t && token.k) {
    const before = readSavedSession();
    if (before?.mode === 'host' && before.roomId === token.r) { /* Host-Gerät bleibt Host */ }
    else { current = { mode: 'player', roomId: token.r, code: token.c, hostSecret: null, teamId: token.t, teamToken: token.k, extra: true }; saveSession(); setTimeout(() => toast('Dieses Handy spielt jetzt im Team mit. Unten kannst du es wieder abmelden.', 4500), 900); }
    history.replaceState(null, '', '/');
  } else if (wantsTeam) history.replaceState(null, '', '/');

  /* Teilen-Link: Vorschau zeigen, statt einen gemerkten Raum fortzusetzen */
  if (shareToken) { show('home'); openSharedQuiz(shareToken); return; }
  if (/^teilen\b/.test(path)) { show('home'); toast('Dieser Teilen-Link ist unvollständig.', 4500); return; }

  const saved = readSavedSession();
  if (saved?.mode === 'host' && !savedHostSession()) storageSet(HOST_KEY, JSON.stringify(saved));
  if (saved) {
    /* Ein fremder Raumcode in der Adresse heisst mitspielen, auch wenn dieses Gerät gerade einen eigenen Raum leitet */
    const scannedOtherRoom = joinCode && joinCode !== saved.code;
    if (!scannedOtherRoom) {
      current = saved;
      if (current.mode === 'host') {
        if (!authUser) { show('home'); openAuthModal(resumeHost); return; }
        await resumeHost(); return;
      }
      show('player'); render(); await startLive(); return;
    }
  }
  show('home');
  if (joinCode) setTimeout(() => $('teamName').focus(), 50);
})();
