// Nachbuzzern: Antwortet bei «Ein Team» das ausgewählte Team falsch, buzzern die übrigen um die halben Punkte.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect, reveal } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Nachbuzzern');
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
  const body = p => p.textContent('#playerBody');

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
  });
  await step('Ausgewähltes Team antwortet falsch, danach erscheint «Für andere Teams freigeben»', async () => {
    await host.click('button.qcell[aria-label="Film & Serien 100 Punkte"]'); await sleep(400);
    await host.click('#teamPicker button:first-child'); await sleep(900);
    expect(!(await host.isVisible('text=/Für andere Teams freigeben/')), 'Knopf schon vor der Antwort sichtbar');
    await p1.fill('#playerAnswer', 'Phoenix'); await p1.click('#submitAnswer'); await sleep(900);
    await host.click('.submission:has-text("Quizzards") >> [aria-label^="Falsch"]'); await sleep(700);
    expect(team('Quizzards').score === -100, 'Team 1: ' + team('Quizzards').score);
    expect(await host.isVisible('text=Für andere Teams freigeben (±50)'), 'Knopf fürs Nachbuzzern fehlt');
  });
  await step('Freigeben: übrige Teams buzzern, das ausgewählte nicht', async () => {
    await host.click('text=/Für andere Teams freigeben/'); await sleep(1000);
    expect(W.rooms[Object.keys(W.rooms)[0]].rebound, 'Raum nicht im Nachbuzzern');
    expect(!(await p1.isVisible('#buzzButton')) && (await body(p1)).includes('anderen Teams nachbuzzern'), 'ausgewähltes Team kann buzzern');
    expect(await p2.isEnabled('#buzzButton') && await p3.isEnabled('#buzzButton'), 'übrige Teams können nicht buzzern');
    expect((await p2.textContent('.player-badges')).includes('Nachbuzzern: ±50 Punkte'), 'Handy zeigt die halben Punkte nicht');
    expect((await screen.textContent('#screenBody')).includes('Nachbuzzern'), 'Beamer zeigt das Nachbuzzern nicht');
    await shot(p2, 'nb01-handy-buzzer', true); await shot(screen, 'nb01-beamer');
  });
  await step('Falsch beim Nachbuzzern kostet die Hälfte, dann darf das nächste Team', async () => {
    await p2.click('#buzzButton'); await sleep(1500);
    expect(await p2.isVisible('#playerAnswer'), 'Gewinner kann nicht antworten');
    /* Nachbuzzern ohne Timer: keine Zeit in der Datenbank, keine Uhr auf Beamer, Host und Handy */
    expect(W.rooms[Object.keys(W.rooms)[0]].question_ends_at == null, 'Nachbuzzern startet einen Timer');
    expect(!(await screen.isVisible('.scr-timer-row')) && !(await screen.isVisible('[data-timer]')), 'Beamer zeigt beim Nachbuzzern eine Uhr');
    expect(!(await host.isVisible('[data-timer]')) && !(await host.isVisible('text=Timer pausieren')), 'Host zeigt beim Nachbuzzern eine Uhr');
    expect(!(await p2.isVisible('.ph-time')), 'Handy zeigt beim Nachbuzzern einen Zeitbalken');
    expect((await body(p3)).includes('war zuerst'), 'drittes Team sieht den Gewinner nicht');
    await p2.fill('#playerAnswer', 'Santa Fe'); await p2.click('#submitAnswer'); await sleep(900);
    await host.click('text=/Falsch −50 und neu buzzern/'); await sleep(900);
    expect(team('Fondue').score === -50, 'Team 2: ' + team('Fondue').score);
    expect(!(await p2.isVisible('#buzzButton:enabled')) && (await body(p2)).includes('bereits gebuzzert'), 'Team 2 kann nochmals buzzern');
    expect(await p3.isEnabled('#buzzButton'), 'Team 3 kann nicht buzzern');
  });
  await step('Richtig beim Nachbuzzern gibt die Hälfte', async () => {
    await p3.click('#buzzButton'); await sleep(1500);
    await p3.fill('#playerAnswer', 'Albuquerque'); await p3.click('#submitAnswer'); await sleep(900);
    await host.click('text=/Vorschläge übernehmen/'); await sleep(900);
    expect(team('Füchse').score === 50, 'Team 3: ' + team('Füchse').score);
    expect(team('Quizzards').score === -100 && team('Fondue').score === -50, 'andere Punkte verändert');
    const scr = await screen.textContent('#screenBody');
    expect(scr.includes('Phoenix') && scr.includes('Santa Fe') && scr.includes('Albuquerque'), 'Beamer zeigt nicht alle Antworten');
    await shot(host, 'nb02-host', true); await shot(screen, 'nb02-beamer');
  });
  await step('Zurück zum Board beendet das Nachbuzzern', async () => {
    await host.click('text=Zurück zum Board'); await sleep(700);
    expect(!Object.values(W.rooms)[0].rebound, 'Nachbuzzern läuft weiter');
  });
  await step('Nur bei «Ein Team»: kein Nachbuzzern bei «Alle antworten» und Buzzer', async () => {
    await host.click('button.qcell[aria-label="Film & Serien 200 Punkte"]'); await sleep(900);
    await p1.fill('#playerAnswer', 'falsch'); await p1.click('#submitAnswer'); await sleep(700);
    await reveal(host); await sleep(500);
    await host.click('.submission:has-text("Quizzards") >> [aria-label^="Falsch"]'); await sleep(600);
    expect(!(await host.isVisible('text=/Für andere Teams freigeben/')), 'Knopf bei «Alle antworten»');
    await host.click('text=Zurück zum Board'); await sleep(600);
    await host.click('button.qcell[aria-label="Musik 100 Punkte"]'); await sleep(900);
    await p1.click('#buzzButton'); await sleep(1500);
    await p1.fill('#playerAnswer', 'falsch'); await p1.click('#submitAnswer'); await sleep(800);
    expect(!(await host.isVisible('text=/Für andere Teams freigeben/')), 'Knopf bei Buzzer-Fragen');
    expect(!(await p2.textContent('#playerBody')).includes('Nachbuzzern'), 'Handy zeigt Nachbuzzern bei Buzzer-Frage');
    const r = await host.evaluate(() => rpc('host_open_rebound', hostArgs()).then(() => 'ok', e => e.message));
    expect(r.includes('nur bei Fragen an ein Team'), 'Server erlaubt Nachbuzzern bei Buzzer-Frage: ' + r);
    await host.click('text=Zurück zum Board'); await sleep(500);
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
