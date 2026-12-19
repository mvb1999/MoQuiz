// Teams verwalten: Host benennt ein Team um und entfernt eines; das Handy des entfernten Teams landet auf der Startseite.
// Dazu: ±100 und Verwaltung per Tastatur erreichbar, Fokus bleibt beim Neuzeichnen erhalten.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Teams verwalten');
  const phone = devices['iPhone 13'];
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host', autoConfirm: false });
  const host = await hostCtx.newPage();
  const mk = async name => { const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name }); return ctx.newPage(); };
  const p1 = await mk('p1'), p2 = await mk('p2');
  const team = n => Object.values(W.teams).find(t => t.name.includes(n));
  let code;

  await step('Raum mit zwei Teams, Spiel läuft', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    code = (await host.textContent('#hostCode')).trim();
    for (const [p, n] of [[p1, 'Quizards'], [p2, 'Doppelt']]) {
      await p.goto(BASE + '/' + code); await sleep(500);
      await p.fill('#teamName', n); await p.click('#joinRoom'); await sleep(700);
    }
    await host.click('text=Dieses Quiz spielen'); await sleep(400);
    if (await host.isVisible('#dlgOk')) await host.click('#dlgOk');
    await sleep(700);
    expect(await host.locator('#hostTeams .teamrow').count() === 2, 'zwei Teams erwartet');
  });
  await step('Umbenennen: Tippfehler korrigieren', async () => {
    expect(await host.locator('#hostTeams .icon-btn').count() === 0, 'Stift oder Papierkorb noch in der Teamzeile');
    await host.click(`#hostTeams [data-team-menu][aria-label*="Quizards"]`, { position: { x: 12, y: 10 } }); await sleep(150);
    await host.click('#teamMenu >> text=Umbenennen'); await sleep(200);
    await host.fill('#dlgInput', 'Die Quizzards'); await host.click('#dlgOk'); await sleep(800);
    expect(team('Quizzards')?.name === 'Die Quizzards', 'Name nicht geändert');
    expect((await host.textContent('#hostTeams')).includes('Die Quizzards'), 'Host zeigt den neuen Namen nicht');
    expect((await p1.textContent('#playerTeam')).includes('Die Quizzards'), 'Handy zeigt den neuen Namen nicht');
  });
  await step('±100 per Tastatur erreichbar, Fokus bleibt nach dem Neuzeichnen', async () => {
    const plus = host.locator('#hostTeams [aria-label*="Die Quizzards"][aria-label$="100 Punkte geben"]');
    await plus.focus(); await host.keyboard.press('Enter'); await sleep(800);
    expect(team('Quizzards').score === 100, 'Punkte per Tastatur: ' + team('Quizzards').score);
    const f = await host.evaluate(() => document.activeElement?.getAttribute('aria-label'));
    expect(f?.endsWith("Die Quizzards: 100 Punkte geben"), 'Fokus verloren: ' + f);
  });
  await step('Entfernen: Rückfrage, Team weg, Handy zurück auf der Startseite', async () => {
    await host.click(`#hostTeams [data-team-menu][aria-label*="Doppelt"]`, { position: { x: 12, y: 10 } }); await sleep(150);
    await host.click('#teamMenu >> text=Entfernen'); await sleep(200);
    expect((await host.textContent('#dlgText')).includes('entfernen'), 'keine Rückfrage');
    await host.click('#dlgOk'); await sleep(1200);
    expect(!team('Doppelt'), 'Team nicht entfernt');
    expect(await host.locator('#hostTeams .teamrow').count() === 1, 'Host zeigt das Team noch');
    expect(await p2.isVisible('#home') && (await p2.textContent('#joinError')).includes('entfernt'), 'Handy bekommt keinen Hinweis');
    await shot(host, 'tv01-host');
  });
  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
