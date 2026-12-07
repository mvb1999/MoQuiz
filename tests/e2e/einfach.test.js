// Schlichte Oberfläche: Startseite ohne Erklärtexte, Kopfzeile, eigene Bestätigungsfenster, Handy ohne Timer.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Schlichte Oberfläche');
  const phone = devices['iPhone 13'];
  let nativeDialogs = 0;

  await step('Startseite ohne Erklärtexte, Kopfzeile abgemeldet', async () => {
    const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name: 'gast' });
    const p = await ctx.newPage(); p.on('dialog', d => { nativeDialogs++; d.dismiss(); });
    await p.goto(BASE + '/'); await sleep(400);
    const txt = await p.textContent('#home');
    expect(!/QR-Code|Beamer|Konto|Den Code siehst du/.test(txt), 'Erklärtext noch da: ' + txt.replace(/\s+/g, ' ').slice(0, 160));
    expect((await p.textContent('#accountButton')).trim() === 'Anmelden', 'Kopfzeile: ' + await p.textContent('#accountButton'));
    expect(!(await p.isVisible('#openBuilder')), '«Meine Quizzes» sichtbar ohne Anmeldung');
    await shot(p, 'e01-start-handy', true);
    await ctx.close();
  });

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host', autoConfirm: false });
  const host = await hostCtx.newPage(); host.on('dialog', d => { nativeDialogs++; d.dismiss(); });

  await step('Angemeldet: «Meine Quizzes» und «Abmelden»', async () => {
    await host.goto(BASE + '/'); await sleep(500);
    expect((await host.textContent('#accountButton')).trim() === 'Abmelden', 'Kopfzeile: ' + await host.textContent('#accountButton'));
    expect((await host.textContent('#openBuilder')).trim() === 'Meine Quizzes', '«Meine Quizzes» fehlt');
    await shot(host, 'e02-start-desktop');
    await host.click('#openBuilder'); await sleep(500);
    const lib = await host.textContent('#builderLibrary');
    expect(!/In deinem Konto|jederzeit|Exportieren|importieren|Datei/.test(lib), 'Übersicht hat Zusatzinfos: ' + lib.replace(/\s+/g, ' ').slice(0, 200));
    await shot(host, 'e03-quizzes');
    await host.click('#builderBack'); await sleep(300);
  });
  let code;
  await step('Eigenes Bestätigungsfenster statt Browser-Pop-up', async () => {
    await host.click('#createRoom'); await sleep(700); code = (await host.textContent('#hostCode')).trim();
    await host.click('text=Dieses Quiz spielen'); await sleep(800);
    await host.click('button:has-text("Spiel beenden")'); await sleep(300);
    expect(await host.isVisible('#dlgModal'), 'kein eigenes Fenster');
    expect((await host.textContent('#dlgText')).includes('Spiel beenden'), 'Text ' + await host.textContent('#dlgText'));
    await shot(host, 'e04-dialog');
    await host.keyboard.press('Escape'); await sleep(200);
    expect(!(await host.isVisible('#dlgModal')) && !(await host.isVisible('.podium')), 'Escape bricht nicht ab');
    await host.click('button:has-text("Spiel beenden")'); await sleep(200);
    await host.click('#dlgOk'); await sleep(500);
    expect(await host.isVisible('#hostPodium h2:has-text("Siegerehrung")'), 'OK wirkt nicht');
    await host.click('text=Zurück zum Spiel'); await sleep(400);
    expect(nativeDialogs === 0, 'Browser-Pop-up erschienen: ' + nativeDialogs);
  });
  await step('Handy zeigt nur Frage und Eingabefeld', async () => {
    const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name: 'p1' });
    const p = await ctx.newPage();
    await p.goto(BASE + '/' + code); await p.fill('#teamName', 'Die Quizzards'); await p.click('#joinRoom'); await sleep(700);
    await host.selectOption('.board-legend select', '0'); await sleep(200);
    await host.click('button.qcell[aria-label="Geografie 100 Punkte"]'); await sleep(1000);
    expect(!(await p.isVisible('#playerBody [data-timer]')), 'Timer auf dem Handy');
    expect(!(await p.isVisible('#playerBody .player-badges')), 'Kategorie und Punkte auf dem Handy');
    expect(await p.isVisible('#playerAnswer') && (await p.textContent('.player-prompt')).includes('Bielersee'), 'Frage oder Eingabefeld fehlt');
    await shot(p, 'e05-handy-frage', true);
    await host.click('text=Zurück zum Board'); await sleep(500);
    await host.click('button.qcell[aria-label="Geografie 200 Punkte"]'); await sleep(1000);
    expect(!(await p.isVisible('text=Tippe auf eure Antwort')), 'MC-Hinweis noch da');
    await shot(p, 'e06-handy-mc', true);
    await host.click('text=Zurück zum Board'); await sleep(500);
  });
  await step('Abmelden über die Kopfzeile', async () => {
    await host.click('#leaveHost'); await sleep(200); await host.click('#dlgOk'); await sleep(500);
    await host.click('#accountButton'); await sleep(400);
    expect((await host.textContent('#accountButton')).trim() === 'Anmelden' && !(await host.isVisible('#openBuilder')), 'nicht abgemeldet');
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
