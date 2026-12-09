// Schätzfrage: Zahl mit Einheit, nach der letzten Abgabe gewinnt automatisch die nächste Zahl.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  // Schweiz 400 wird zur Schätzfrage mit Einheit
  const cat = Object.values(W.quizSets)[0].categories.find(c => c.title === 'Schweiz');
  Object.assign(cat.questions[3], { prompt: 'Wie hoch ist der Säntis?\n\nAngabe in m', correct_answer: '2502', question_type: 'all' });
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Schätzfrage');
  const team = part => Object.values(W.teams).find(t => t.name.includes(part));
  const phone = devices['iPhone 13'];

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const players = [];
  for (const name of ['p1', 'p2', 'p3']) {
    const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name });
    players.push(await ctx.newPage());
  }
  const [p1, p2, p3] = players;

  let screen;
  await step('Raum, Beamer und drei Teams', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    const code = (await host.textContent('#hostCode')).trim();
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; await screen.setViewportSize({ width: 1600, height: 900 }); await sleep(600);
    for (const [p, name] of [[p1, 'Die Quizzards'], [p2, 'Team Fondue'], [p3, 'Füchse']]) {
      await p.goto(BASE + '/' + code); await p.fill('#teamName', name); await p.click('#joinRoom'); await sleep(500);
    }
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
    expect((await host.textContent('button.qcell[aria-label="Schweiz 400 Punkte"]')).includes('Schätzfrage'), 'Board zeigt «Schätzfrage» nicht');
  });
  await step('Frage zeigt die Einheit, das Handy ein Zahlenfeld', async () => {
    await host.click('button.qcell[aria-label="Schweiz 400 Punkte"]'); await sleep(1000);
    expect((await p1.textContent('.player-prompt')).trim() === 'Wie hoch ist der Säntis?', 'Frage: ' + await p1.textContent('.player-prompt'));
    expect((await p1.textContent('.unit-hint')).trim() === 'Angabe in m', 'Hinweis auf dem Handy fehlt');
    expect(await p1.getAttribute('#playerAnswer', 'inputmode') === 'decimal', 'kein Zahlenfeld');
    expect(!(await p1.isVisible('.est-unit')), 'Einheit steht auch neben dem Eingabefeld');
    expect((await screen.textContent('.scr-unit')).trim() === 'Angabe in m', 'Hinweis auf dem Beamer fehlt');
    await shot(p1, 's01-handy', true); await shot(screen, 's01-beamer');
  });
  await step('Nur Zahlen werden abgegeben', async () => {
    await p1.fill('#playerAnswer', 'ziemlich hoch'); await p1.click('#submitAnswer'); await sleep(500);
    expect(!Object.values(W.subs).some(s => s.team_id === team('Quizzards').id && s.submitted_at), 'Text ohne Zahl wurde abgegeben');
    await p1.fill('#playerAnswer', "2'450"); await p1.click('#submitAnswer'); await sleep(600);
    const b1 = await p1.textContent('#playerBody');
    expect(!b1.includes('abgegeben') && b1.includes("2'450") && !b1.includes("2'450 m"), 'Anzeige nach der Abgabe: ' + b1.replace(/\s+/g, ' '));
    expect(team('Quizzards').score === 0, 'schon gewertet, obwohl Teams fehlen');
  });
  await step('Nach der letzten Abgabe: nächste Zahl gewinnt, Lösung sofort', async () => {
    await p2.fill('#playerAnswer', '2700'); await p2.click('#submitAnswer'); await sleep(300);
    await p3.fill('#playerAnswer', '3000 m'); await p3.click('#submitAnswer'); await sleep(1800);
    expect(team('Quizzards').score === 400 && team('Fondue').score === 0 && team('Füchse').score === 0, 'Punkte: ' + [team('Quizzards').score, team('Fondue').score, team('Füchse').score]);
    expect(await host.isVisible('text=Lösung verbergen'), 'Lösung nicht automatisch gezeigt');
    const cards = await screen.$$eval('.scr-ans', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    expect(cards.length === 3 && cards[0].includes('Quizzards') && cards[0].includes('52 m daneben') && cards[2].includes('Füchse'), 'Reihenfolge auf dem Beamer: ' + JSON.stringify(cards));
    expect((await screen.textContent('.scr-solution')).includes('2502 m'), 'Lösung ohne Einheit');
    const res = (await p2.innerText('#playerBody')).replace(/\s+/g, ' ');
    expect(res.includes('Euer Tipp 2700 m') && res.includes('Lösung 2502 m'), 'Handy zeigt Tipp und Lösung nicht: ' + res);
    expect(!(await p2.isVisible('.player-prompt')) && !res.includes('Punkte') && !res.includes('Angabe in'), 'Handy zeigt noch Frage, Hinweis oder Punkte: ' + res);
    expect(await p1.locator('#feedback').isHidden(), 'Handy blendet die Punkte ein');
    await shot(screen, 's02-beamer-loesung'); await shot(p2, 's02-handy', true); await shot(host, 's02-host', true);
    const [h, vh] = await host.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
    expect(h <= vh + 1, `Host muss scrollen: ${h} px bei ${vh} px Fensterhöhe`);
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
