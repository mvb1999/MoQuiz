// Fairer Buzzer: Es zählt die Reaktionszeit ab dem Aufleuchten des Buzzers auf dem Handy,
// nicht die Ankunft beim Server. Ein Handy, das den Buzzer später anzeigt, wird nicht benachteiligt.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Fairer Buzzer');
  const team = part => Object.values(W.teams).find(t => t.name.includes(part));
  const room = () => Object.values(W.rooms)[0];
  const phone = devices['iPhone 13'];
  const errors = [];

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage();
  const p1Ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(p1Ctx, { name: 'p1' });
  const p2Ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(p2Ctx, { name: 'p2' });
  const p1 = await p1Ctx.newPage(), p2 = await p2Ctx.newPage();
  for (const p of [host, p1, p2]) p.on('pageerror', e => errors.push(e.message));

  let screen;
  await step('Raum, Beamer und zwei Teams', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    const code = (await host.textContent('#hostCode')).trim();
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; screen.on('pageerror', e => errors.push(e.message)); await sleep(600);
    for (const [p, name] of [[p1, 'Die Quizzards'], [p2, 'Team Fondue']]) {
      await p.goto(BASE + '/' + code); await p.fill('#teamName', name); await p.click('#joinRoom'); await sleep(600);
    }
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
  });
  await step('Langsameres Handy gewinnt mit der kürzeren Reaktionszeit', async () => {
    await host.click('button.qcell[aria-label="Musik 100 Punkte"]');
    await Promise.all([p1.waitForSelector('#buzzButton:enabled'), p2.waitForSelector('#buzzButton:enabled')]);
    await sleep(200);
    // Handy 1 zeigt den Buzzer 0,5 Sekunden später an (langsames Handy oder schwaches WLAN)
    await p1.evaluate(() => { buzzSeen.t = performance.now() + 500; });
    await sleep(300); await p2.click('#buzzButton');           // Team 2 kommt zuerst an, Reaktionszeit rund 0,5 s
    await sleep(80);
    expect((await p2.textContent('#playerBody')).includes('Gebuzzert'), 'Handy 2 zeigt «Gebuzzert» nicht');
    expect(!room().buzzer_winner_team_id, 'Gewinner steht sofort fest, ohne Zeitfenster');
    await sleep(270); await p1.click('#buzzButton');           // Team 1 kommt später an, Reaktionszeit rund 0,15 s
    await sleep(150);
    expect((await host.textContent('#hostQuestion')).includes('schnellste Team wird ermittelt'), 'Host zeigt nicht, dass entschieden wird');
    await shot(p2, 'b01-handy-gebuzzert', true);
    await sleep(1300);
    const att = W.log.filter(l => l[0] === 'buzz-attempt').map(l => l[1] + ' ' + l[2]);
    expect(room().buzzer_winner_team_id === team('Quizzards').id, 'Gewinner: ' + (W.teams[room().buzzer_winner_team_id]?.name) + ' bei ' + JSON.stringify(att));
    expect((await screen.textContent('#screenBody')).includes('Zuerst gebuzzert'), 'Beamer zeigt den Gewinner nicht');
    expect((await p2.textContent('#playerBody')).includes('Zuerst gebuzzert'), 'Handy 2 zeigt den Gewinner nicht');
    expect(await p1.isVisible('#playerAnswer') || await p1.isVisible('#submitAnswer'), 'Gewinner kann nicht antworten');
    await shot(screen, 'b02-beamer-gewinner'); await shot(host, 'b02-host', true);
  });
  await step('Neu buzzern: Messung beginnt neu, Gewinner der Runde darf nicht nochmals', async () => {
    await host.click('text=/und neu buzzern/'); await sleep(1000);
    expect(!(await p1.isVisible('#buzzButton:enabled')), 'Gewinner kann nochmals buzzern');
    expect(await p2.isEnabled('#buzzButton'), 'Team 2 kann nicht nochmals buzzern');
    await p2.click('#buzzButton'); await sleep(1500);
    expect(room().buzzer_winner_team_id === team('Fondue').id, 'Team 2 gewinnt die zweite Runde nicht');
  });
  await step('Keine Fehler in der Konsole', async () => { expect(!errors.length, errors.join(' | ')); });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
