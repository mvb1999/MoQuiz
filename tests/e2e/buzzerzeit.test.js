// Buzzer mit Zeitlimit (10 Sekunden buzzern, 10 Sekunden antworten), getippte Buzzer-Antworten,
// «Frage an …» auf dem Beamer ohne Teambild und bei «Alle antworten» mehrere Gewinner ohne Minus.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect, reveal } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Buzzer-Zeit und ein Gewinner');
  const team = part => Object.values(W.teams).find(t => t.name.includes(part));
  const room = () => Object.values(W.rooms)[0];
  const phone = devices['iPhone 13'];
  const errors = [];

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const players = [];
  for (const name of ['p1', 'p2', 'p3']) {
    const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name });
    players.push(await ctx.newPage());
  }
  const [p1, p2, p3] = players;
  for (const p of [host, ...players]) p.on('pageerror', e => errors.push(e.message));
  const body = p => p.textContent('#playerBody');
  const back = async () => { await host.click('text=Zurück zum Board'); await sleep(300); if (await host.isVisible('#dlgOk')) await host.click('#dlgOk'); await sleep(700); };

  let screen;
  await step('Raum, Beamer und drei Teams', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    const code = (await host.textContent('#hostCode')).trim();
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; screen.on('pageerror', e => errors.push(e.message));
    await screen.setViewportSize({ width: 1600, height: 900 }); await sleep(600);
    for (const [p, name] of [[p1, 'Die Quizzards'], [p2, 'Team Fondue'], [p3, 'Füchse']]) {
      await p.goto(BASE + '/' + code); await p.fill('#teamName', name); await p.click('#joinRoom'); await sleep(500);
    }
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
  });

  await step('Buzzer: 10 Sekunden Countdown, danach schliesst er von selbst', async () => {
    await host.click('button.qcell[aria-label="Musik 100 Punkte"]'); await sleep(1500);
    expect(await p1.isVisible('#buzzButton'), 'Buzzer fehlt');
    const t = (await screen.textContent('[data-timer]')).trim();
    expect(/^0?:?0?[5-9]$|^0:0[5-9]$|^[5-9]$/.test(t) || /0[5-9]/.test(t), 'Beamer zeigt keinen Countdown: ' + t);
    expect(await host.isVisible('#hostQuestion [data-timer]'), 'Host ohne Countdown');
    await shot(screen, 'bz01-beamer-countdown'); await shot(p1, 'bz01-handy-countdown', true);
    await sleep(10500);
    expect(!room().buzzer_open, 'Buzzer nach 10 Sekunden noch offen');
    expect(!(await p1.isVisible('#buzzButton')) && (await body(p1)).includes('Zeit zum Buzzern ist um'), 'Handy zeigt den Ablauf nicht');
    expect((await host.textContent('#hostQuestion')).includes('Niemand hat gebuzzert'), 'Host zeigt den Ablauf nicht');
    expect((await screen.textContent('#screenBody')).includes('Niemand hat gebuzzert'), 'Beamer zeigt den Ablauf nicht');
    const r = await p1.evaluate(() => rpc('buzz', teamArgs({ p_reaction_ms: 100 })).then(() => 'ok', e => e.message));
    expect(r !== 'ok', 'Server nimmt den Buzz nach Ablauf an');
  });

  await step('Neu freigeben: Buzz, dann 10 Sekunden für die getippte Antwort', async () => {
    await host.click('text=/Buzzer neu freigeben/'); await sleep(900);
    await p2.click('#buzzButton'); await sleep(1500);
    const left = new Date(room().question_ends_at).getTime() - Date.now();
    expect(left > 6000 && left <= 10000, 'Antwortzeit nach dem Buzz: ' + left);
    expect(await p2.isVisible('#playerAnswer'), 'Gewinner kann nicht tippen');
    expect(!(await host.isVisible('#hostQuestion .submission:has-text("Fondue") [aria-label^="Richtig"]')), 'Wertung vor der Antwort möglich');
    await shot(host, 'bz02-host-antwortzeit', true);
  });

  await step('Ohne Antwort in der Zeit: Host kann «falsch» geben', async () => {
    await sleep(16500);
    const tile = '#hostQuestion .submission:has-text("Fondue")';
    const tt = await host.textContent(tile); expect(tt.includes('Keine Antwort') || tt.includes('(leer)'), 'keine Wertung ohne Antwort: ' + tt);
    await host.click(tile + ' [aria-label^="Falsch"]'); await sleep(700);
    expect(team('Fondue').score === -50, 'falsch kostet die Hälfte, Punkte: ' + team('Fondue').score);
    await back();
  });

  await step('Beamer: «Frage an …» ohne Teambild', async () => {
    await host.click('button.qcell[aria-label="Film & Serien 100 Punkte"]'); await sleep(400);
    await host.click('#teamPicker button:first-child'); await sleep(1000);
    const st = screen.locator('.scr-status');
    expect((await st.textContent()).includes('Frage an Die Quizzards') || (await st.textContent()).includes('Frage an'), 'Text fehlt: ' + await st.textContent());
    expect(await st.locator('.tb-emoji, img').count() === 0, 'Teambild in «Frage an …»');
    await shot(screen, 'bz03-beamer-frage-an');
  });

  await step('Nachbuzzern ziehen dem gewählten Team die Punkte ab', async () => {
    await p1.fill('#playerAnswer', 'Phoenix'); await p1.click('#submitAnswer'); await sleep(900);
    const before = team('Quizzards').score;
    await host.click('text=/Nachbuzzern öffnen/'); await sleep(1000);
    expect(team('Quizzards').score === before - 50, 'halbe Minuspunkte fehlen: ' + before + ' → ' + team('Quizzards').score);
    expect(await p3.isVisible('#buzzButton'), 'übrige Teams können nicht buzzern');
    await back();
  });

  await step('«Alle antworten»: mehrere Gewinner, kein Minus, übrige mit einem Klick auf 0', async () => {
    await host.click('button.qcell[aria-label="Geografie 100 Punkte"]'); await sleep(900);
    await p1.fill('#playerAnswer', 'Biel'); await p1.click('#submitAnswer'); await sleep(300);
    await p2.fill('#playerAnswer', 'Biel / Bienne'); await p2.click('#submitAnswer'); await sleep(300);
    await p3.fill('#playerAnswer', 'Bern'); await p3.click('#submitAnswer'); await sleep(900);
    await reveal(host); await sleep(600);
    expect(!(await host.isVisible('#hostQuestion [aria-label^="Falsch"]')), 'Minus-Knopf bei «Alle antworten»');
    const s = { q: team('Quizzards').score, f: team('Fondue').score, x: team('Füchse').score };
    await host.click('.submission:has-text("Quizzards") >> [aria-label^="Richtig"]'); await sleep(900);
    await host.click('.submission:has-text("Fondue") >> [aria-label^="Richtig"]'); await sleep(900);
    expect(team('Quizzards').score === s.q + 100 && team('Fondue').score === s.f + 100, 'nicht beide Gewinner haben Punkte');
    expect(team('Füchse').score === s.x, 'Punkte der Füchse verändert');
    expect(!(await host.isVisible('button.btn.primary:has-text("Zurück zum Board")')), 'Füchse noch offen, trotzdem fertig');
    await shot(host, 'bz04-host-mehrere-gewinner', true);
    await host.click('text=Übrige mit 0 bewerten'); await sleep(900);
    expect(await host.isVisible('.submission:has-text("Füchse") .is-chosen[aria-label="Keine Punkte"]'), 'Füchse nicht auf 0');
    expect(team('Quizzards').score === s.q + 100 && team('Fondue').score === s.f + 100, 'Gewinner verloren Punkte');
    expect(await host.isVisible('button.btn.primary:has-text("Zurück zum Board")'), 'es bleibt noch etwas zu bewerten');
    await back();
  });

  await step('Keine Fehler in der Konsole', async () => { expect(!errors.length, errors.join(' | ')); });
  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
