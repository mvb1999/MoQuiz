// Feinschliff: Lobby mit einer Hauptaktion, Teamwahl zeigt «schon dran», Editor mit Formatgruppen und
// Board-Vorschau, Anmeldung mit Begründung, Beamer mit Projektor-Hinweis und dunklem Thema.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Feinschliff');

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage();
  const pCtx = await browser.newContext({ ...devices['iPhone 13'], hasTouch: true }); await W.attachContext(pCtx, { name: 'p1' });
  const p1 = await pCtx.newPage();
  let code, screen;

  await step('Anmeldung erklärt, wozu ein Konto da ist', async () => {
    const aCtx = await browser.newContext(); await W.attachContext(aCtx, { name: 'gast' });
    const a = await aCtx.newPage(); await a.goto(BASE + '/'); await sleep(400); await a.click('#profileButton'); await a.click('#menuLogin'); await sleep(300);
    expect(await a.isVisible('.auth-why') && await a.isVisible('.auth-note'), 'Begründung oder Passwort-Hinweis fehlt');
    await aCtx.close();
  });
  await step('Lobby: eine schwarze Hauptaktion, keine Ränge vor dem Spiel, Projektor-Hinweis', async () => {
    await host.goto(BASE + '/'); await sleep(400); await host.click('#createRoom'); await sleep(800);
    code = (await host.textContent('#hostCode')).trim();
    [screen] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]); await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(600);
    await p1.goto(BASE + '/' + code); await sleep(300); await p1.fill('#teamName', 'Die Quizzards'); await p1.click('#joinRoom'); await sleep(900);
    const black = await host.$$eval('#host button', els => els.filter(b => b.getClientRects().length && getComputedStyle(b).backgroundColor === 'rgb(17, 17, 17)').map(b => b.textContent.trim()));
    /* Ist der Beamer offen, tritt der Knopf zurück: keine schwarze Hauptaktion mehr, Text «Beamer ist offen» */
    expect(black.length === 0 && (await host.textContent('#openScreen')).trim() === 'Beamer ist offen', 'schwarze Knöpfe: ' + black.join(' | '));
    expect(!(await host.isVisible('#hostTeams .teamrow .rank')), 'Rang schon in der Lobby');
    expect((await host.textContent('#teamsCard .eyebrow')).includes('Teams einteilen'), 'Überschrift der Teamkarte');
    expect(await screen.isVisible('.scr-hint'), 'Projektor-Hinweis fehlt');
    await shot(host, 'f01-lobby');
  });
  await step('Teamwahl zeigt, wer schon dran war', async () => {
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
    await host.click('button.qcell[aria-label="Film & Serien 100 Punkte"]'); await sleep(300);
    await host.click('#teamPicker button:first-child'); await sleep(900);
    await host.click('text=Zurück zum Board'); await sleep(800);
    await host.click('button.qcell[aria-label^="Film & Serien 100 Punkte"]'); await sleep(500);   // gespielt: nach Rückfrage nochmals öffnen
    expect((await host.textContent('#teamPicker')).includes('1× dran'), 'keine Anzeige «1× dran»: ' + await host.textContent('#teamPicker'));
    await host.click('#cancelTeamPicker'); await sleep(300);
  });
  await step('Beamer: dunkles Thema lässt sich ein- und ausschalten', async () => {
    await screen.mouse.move(400, 400); await sleep(100);
    await screen.click('#scrTheme'); await sleep(300);
    const bg = await screen.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg === 'rgb(16, 18, 23)', 'Hintergrund: ' + bg);
    await shot(screen, 'f02-beamer-dunkel-board');
    await host.click('button.qcell[aria-label="Geografie 100 Punkte"]'); await sleep(1200);
    await p1.fill('#playerAnswer', 'Biel'); await p1.click('#submitAnswer'); await sleep(1400);
    await host.click('text=Lösung allen zeigen'); await sleep(800);
    await shot(screen, 'f03-beamer-dunkel-loesung');
    await host.click('text=Zurück zum Board'); await sleep(300); if (await host.isVisible('#dlgOk')) await host.click('#dlgOk'); await sleep(700);
    await host.click('text=Rangliste zeigen'); await sleep(700); await shot(screen, 'f04-beamer-dunkel-rangliste'); await host.click('text=Rangliste ausblenden'); await sleep(400);
    await screen.mouse.move(420, 420); await screen.click('#scrTheme'); await sleep(300);
    expect(await screen.evaluate(() => !document.body.classList.contains('beamer-dark')), 'dunkles Thema bleibt an');
  });
  await step('Editor: Formate in Gruppen, Board-Vorschau öffnet die Frage', async () => {
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500); await host.click('#newQuiz'); await sleep(500);
    const labels = await host.$$eval('.question-editor[data-open="0:0"] .fmt-label', els => els.map(e => e.textContent));
    expect(labels.join('|') === 'Text|Listen|Bild und Ton|Mit dem Handy', 'Gruppen: ' + labels.join('|'));
    expect(await host.locator('#boardPreview .bp-col').count() === 5 && await host.locator('#boardPreview .bp-cell').count() === 25, 'Vorschau unvollständig');
    await host.click('#boardPreview [data-bp="3:2"]'); await sleep(500);
    expect(await host.isVisible('.question-editor[data-open="3:2"] [data-q="3:2:prompt"]'), 'Frage nicht geöffnet');
    await shot(host, 'f05-editor');
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
