// Punkteverlauf: Der Host sieht rückwirkend jede Punkteänderung (Bewertung, Korrektur, manuelle Punkte).
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Punkteverlauf');
  const phone = devices['iPhone 13'];
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage();
  const mk = async name => { const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name }); return ctx.newPage(); };
  const p1 = await mk('p1'), p2 = await mk('p2');
  const team = n => Object.values(W.teams).find(t => t.name.includes(n));
  const rows = () => host.$$eval('#historyList .hist-row', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));

  await step('Raum mit zwei Teams, Spiel läuft', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    const code = (await host.textContent('#hostCode')).trim();
    for (const [p, n] of [[p1, 'Quizzards'], [p2, 'Fondue']]) {
      await p.goto(BASE + '/' + code); await sleep(500);
      await p.fill('#teamName', n); await p.click('#joinRoom'); await sleep(700);
    }
    await host.click('text=Dieses Quiz spielen'); await sleep(1000);
    expect(await host.isVisible('#openHistory'), 'Knopf «Punkteverlauf» fehlt');
  });
  await step('Leerer Verlauf vor der ersten Bewertung', async () => {
    await host.click('#openHistory'); await sleep(500);
    expect((await host.textContent('#historyList')).includes('Noch keine Punkte'), 'Leerzustand fehlt');
    await host.keyboard.press('Escape'); await sleep(200);
    expect(!(await host.isVisible('#historyModal')), 'Escape schliesst nicht');
  });
  await step('Bewertung, Korrektur und manuelle Punkte erscheinen im Verlauf', async () => {
    await host.click('button.qcell[aria-label="Geografie 100 Punkte"]'); await sleep(900);
    await p1.fill('#playerAnswer', 'biel'); await p1.click('#submitAnswer');
    await p2.fill('#playerAnswer', 'Bern'); await p2.click('#submitAnswer'); await sleep(1000);
    if (await host.isVisible('text=Antworten jetzt aufdecken')) { await host.click('text=Antworten jetzt aufdecken'); await sleep(700); }
    await host.click('#hostQuestion .submission:has-text("Fondue") .grade [aria-label^="Richtig"]'); await sleep(600);
    expect(team('Fondue').score === 100, 'Fondue: ' + team('Fondue').score);
    /* Verlauf offen lassen: Änderungen erscheinen ohne neu öffnen */
    await host.keyboard.press('h'); await sleep(600);
    expect((await rows()).length === 1, 'eine Zeile erwartet: ' + JSON.stringify(await rows()));
    await host.keyboard.press('Escape'); await sleep(200);
    await host.click('#hostQuestion .submission:has-text("Fondue") .grade [aria-label="Keine Punkte"]'); await sleep(600);
    await host.click('#hostTeams [aria-label*="Quizzards"][aria-label$="100 Punkte geben"]'); await sleep(700);
    await host.click('#openHistory'); await sleep(700);
    const r = await rows();
    expect(r.length === 3, 'drei Zeilen erwartet: ' + JSON.stringify(r));
    expect(r[0].includes('Quizzards') && r[0].includes('+100'), 'manuelle Punkte zuoberst: ' + r[0]);
    expect(r[1].includes('Fondue') && r[1].includes('Korrektur') && r[1].includes('−100') && r[1].includes('Stand 0'), 'Korrektur: ' + r[1]);
    expect(r[2].includes('Fondue') && r[2].includes('+100') && !r[2].includes('Korrektur'), 'erste Bewertung: ' + r[2]);
    const heads = await host.$$eval('#historyList .hist-group h4', els => els.map(e => e.textContent));
    expect(heads[0].startsWith('Manuell') && heads[1].startsWith('Geografie, 100 Punkte'), 'Gruppen: ' + JSON.stringify(heads));
    await shot(host, 'pv01-verlauf');
  });
  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
