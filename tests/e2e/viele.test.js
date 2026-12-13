// Viele Teams: Mit 12 Teams, langen Teamnamen und einer langen Frage passen Lobby, Board, Frage,
// Lösung, Rangliste, Siegerehrung und Rückblick auf Host und Beamer weiterhin ohne Scrollen in den
// Bildschirm, und alles Wichtige (Lösung, jedes Team, die Aktionsknöpfe) bleibt sichtbar.
// Mit MOQUIZ_LOOK=<Ordner> entstehen Bildschirmfotos jeder Messung.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

const SIZES = {
  laptop: [[1280, 650, 'Laptop 13"'], [1366, 625, 'Laptop 1366'], [1440, 790, 'Laptop 14"']],
  beamer: [[1024, 768, 'Beamer 4:3'], [1280, 720, 'Beamer 720p'], [1920, 1080, 'Beamer 1080p']],
  phone: [[360, 600, 'Android klein'], [390, 664, 'iPhone 13']],
};
const LONG = 'Wie viele Kilometer misst die Landesgrenze zwischen der Schweiz und Italien ungefähr, wenn man alle Abschnitte vom Genfersee-Gebiet bis zum Val Müstair zusammenzählt?';
const NAMES = ['🐙 Team Fondue', '🦁 Ueli & die Fondue-Gang', '🐼 Wissen ist Macht AG', '🍕 Pizza Margherita Fans', '🔥 Team 7', '🐸 Les Romands', '🐝 Bienen', '🦖 Dinos aus Nidau', '🦄 Einhorn-Express Biel', '🐻 Bärner Bären', '🦊 Füchse vom Jura'];
const ANSWERS = ['744', '800', 'keine Ahnung', '650', '1000', '720', '900', '500', 'ungefähr 750 Kilometer', '1200', '740'];

(async () => {
  const server = await startServer();
  const W = createWorld();
  const sport = Object.values(W.quizSets)[0].categories.find(c => c.title === 'Sport');
  Object.assign(sport.questions[0], { prompt: LONG, correct_answer: '744', question_type: 'all' });
  const browser = await chromium.launch();
  const { step, done } = runner('Viele Teams');
  const problems = [];

  /* Misst Seitenüberlauf und ob die genannten Elemente ganz im Bild liegen */
  async function measure(page, role, label, must = []) {
    const orig = page.viewportSize();
    for (const [w, h, name] of SIZES[role]) {
      await page.setViewportSize({ width: w, height: h }); await sleep(200);
      const o = await page.evaluate(sels => {
        const d = document.documentElement, out = [];
        for (const s of sels) {
          const els = [...document.querySelectorAll(s)].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
          if (!els.length) { out.push(s + ' fehlt'); continue; }
          for (const e of els) { const r = e.getBoundingClientRect(); if (r.bottom > innerHeight + 1 || r.top < -1 || r.right > innerWidth + 1 || r.left < -1) { out.push(`${s} «${e.textContent.trim().slice(0, 24)}» bei ${Math.round(r.top)}..${Math.round(r.bottom)}`); break; } }
        }
        return { y: Math.max(d.scrollHeight, document.body.scrollHeight) - innerHeight, x: d.scrollWidth - innerWidth, out };
      }, must);
      const bad = o.y > 1 || o.x > 1 || o.out.length;
      if (process.env.MOQUIZ_LOOK) await page.screenshot({ path: `${process.env.MOQUIZ_LOOK}/${label.replace(/[^A-Za-z0-9]+/g, '-')}-${w}x${h}.png` });
      if (bad) problems.push(`${label} auf ${name} (${w}x${h}): ${o.y > 1 ? o.y + ' px zu hoch ' : ''}${o.x > 1 ? o.x + ' px zu breit ' : ''}${o.out.join(', ')}`);
    }
    await page.setViewportSize(orig); await sleep(150);
  }
  const fits = async (name, fn) => step(name, async () => { const mark = problems.length; await fn(); expect(problems.length === mark, problems.slice(mark).join(' | ')); });

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 790 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const pCtx = await browser.newContext({ ...devices['Galaxy S8'], hasTouch: true }); await W.attachContext(pCtx, { name: 'p1' });
  const p1 = await pCtx.newPage();
  let code, screen; const tokens = [];

  await fits('Lobby mit 12 Teams', async () => {
    await host.goto(BASE + '/'); await sleep(400); await host.click('#createRoom'); await sleep(800);
    code = (await host.textContent('#hostCode')).trim();
    [screen] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]); await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(600);
    await p1.goto(BASE + '/' + code); await sleep(400);
    await p1.fill('#teamName', 'Die Bielersee-Piraten 99'); await p1.click('#emojiPicker button:nth-child(1)'); await p1.click('#joinRoom'); await sleep(700);
    for (const n of NAMES) tokens.push(W.rpc.join_room({ p_code: code, p_name: n }).data[0].team_token);
    await sleep(900);
    await measure(host, 'laptop', 'Host-Lobby');
    await measure(screen, 'beamer', 'Beamer-Lobby');
  });
  await fits('Board mit 12 Teams', async () => {
    await host.click('text=Dieses Quiz spielen'); await sleep(1000);
    await measure(host, 'laptop', 'Host-Board', ['.board .qcell', '#hostTeams .teamrow']);
    await measure(screen, 'beamer', 'Beamer-Board', ['.board .qcell']);
    await measure(p1, 'phone', 'Handy-Kopf', ['#playerTeam .tb-name', '#playerScore']);
    const overlap = await p1.evaluate(() => { const a = document.querySelector('#playerTeam .tb-name').getBoundingClientRect(), b = document.querySelector('.ph-right').getBoundingClientRect(); return a.right - b.left; });
    if (overlap > 1) problems.push(`Handy-Kopf: Teamname überlagert die Punkte um ${Math.round(overlap)} px`);
  });
  await fits('Lange Frage, 12 Antworten, Lösung auf dem Beamer', async () => {
    await host.click('button.qcell[aria-label="Sport 100 Punkte"]'); await sleep(1000);
    await measure(screen, 'beamer', 'Beamer-Frage offen', ['.scr-prompt', '.scr-timer']);
    await p1.fill('#playerAnswer', 'ca. 740 km'); await p1.click('#submitAnswer'); await sleep(300);
    tokens.forEach((t, i) => W.rpc.submit_answer({ p_code: code, p_team_token: t, p_answer: ANSWERS[i] }));
    await sleep(1500);
    await host.click('text=Lösung allen zeigen'); await sleep(900);
    await measure(screen, 'beamer', 'Beamer-Lösung', ['.scr-prompt', '.scr-solution', '.scr-ans']);
    await measure(host, 'laptop', 'Host-Frage aufgedeckt', ['#hostQuestion .question-controls .toolbar .btn', '.question-prompt']);
    await host.click('text=Zurück zum Board'); await sleep(800);
  });
  await fits('Rangliste mit 12 Teams', async () => {
    await host.click('text=Rangliste zeigen'); await sleep(800);
    await measure(screen, 'beamer', 'Beamer-Rangliste', ['.scr-rank-row']);
    await host.click('text=Rangliste ausblenden'); await sleep(500);
  });
  await fits('Siegerehrung und Rückblick mit 12 Teams', async () => {
    await host.click('text=Spiel beenden'); await sleep(1400);
    for (let i = 0; i < 4 && await host.isVisible('#podiumNext'); i++) { await host.click('#podiumNext'); await sleep(500); }
    await sleep(3200);
    await measure(screen, 'beamer', 'Beamer-Siegerehrung', ['.podium-col .tb', '.podium-rest .tb']);
    await measure(host, 'laptop', 'Host-Siegerehrung', ['.podium-col .tb', '#hostPodium .toolbar .btn']);
    await host.click('text=Rückblick zeigen'); await sleep(1400);
    await measure(screen, 'beamer', 'Beamer-Rückblick', ['.recap-chart']);
    await measure(host, 'laptop', 'Host-Rückblick', ['#hostPodium .toolbar .btn']);
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
