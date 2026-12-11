// Schlichte Oberfläche: Startseite ohne Erklärtexte, Kopfzeile, eigene Bestätigungsfenster, Handy ohne Timer.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect, reveal } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Schlichte Oberfläche');
  /* «Zurück zum Board» fragt nach, solange Zeit läuft oder Antworten offen sind */
  const back = async () => { await host.click('text=Zurück zum Board'); await sleep(250); if (await host.isVisible('#dlgOk')) await host.click('#dlgOk'); await sleep(400); };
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
    await host.click('button.qcell[aria-label="Geografie 100 Punkte"]'); await sleep(1000);
    expect(!(await p.isVisible('#playerBody [data-timer]')), 'Timer auf dem Handy');
    expect(!(await p.isVisible('#playerBody .player-badges')), 'Kategorie und Punkte auf dem Handy');
    expect(await p.isVisible('#playerAnswer') && (await p.textContent('.player-prompt')).includes('Bielersee'), 'Frage oder Eingabefeld fehlt');
    await shot(p, 'e05-handy-frage', true);
    await back();
    await host.click('button.qcell[aria-label="Geografie 200 Punkte"]'); await sleep(1000);
    expect(!(await p.isVisible('text=Tippe auf eure Antwort')), 'MC-Hinweis noch da');
    await shot(p, 'e06-handy-mc', true);
    await back();
  });
  await step('Zeit endet sofort, sobald alle geantwortet haben', async () => {
    const p = W.pages.find(x => x.url().includes('localhost') && x !== host && !x.isClosed() && x.viewportSize()?.width < 500);
    await host.click('button.qcell[aria-label="Geografie 300 Punkte"]'); await sleep(900);
    expect((await host.textContent('#hostQuestion [data-timer]')).trim() > '00:40', 'Start nicht bei 45 Sekunden: ' + await host.textContent('#hostQuestion [data-timer]'));
    await p.fill('#playerAnswer', '4500'); await p.click('#submitAnswer'); await sleep(900);
    expect((await host.textContent('#hostQuestion [data-timer]')).trim() === '00:00', 'Timer läuft weiter: ' + await host.textContent('#hostQuestion [data-timer]'));
    expect(await host.isVisible('#hostQuestion .submission-answer'), 'Antworten nicht aufgedeckt');
    await back();
    await host.click('button.qcell[aria-label="Film & Serien 100 Punkte"]'); await sleep(300);
    await host.click('#teamPicker button:first-child'); await sleep(900);
    await p.fill('#playerAnswer', 'Albuquerque'); await p.click('#submitAnswer'); await sleep(900);
    expect((await host.textContent('#hostQuestion [data-timer]')).trim() === '00:00', 'Ein-Team-Frage: Timer läuft weiter');
    await back();
  });
  await step('Editor: Kategorien zum Ausklappen, Formate, Papierkorb', async () => {
    await host.click('#openBuilder'); await sleep(500);
    await host.click('#newQuiz'); await sleep(300);
    expect(await host.locator('.cat').count() === 5 && await host.locator('.cat-body').count() === 1, 'nur die erste Kategorie soll offen sein');
    expect(!(await host.isVisible('#template5x5')) && !(await host.isVisible('text=Aus Tabelle')), 'Vorlage oder Tabellen-Import noch da');
    expect(!(await host.isVisible('[data-q="0:0:duration_seconds"]')) && !(await host.isVisible('text=Zeit (Sek.)')), 'Zeitfeld noch da');
    const fmts = await host.$$eval('[data-format^="0:0:"]', els => els.map(e => e.textContent));
    expect(fmts.join(',') === 'Freitext,Multiple Choice,Schätzfrage,Aufzählen,Reihum,Farbe,Bild,Audio,Tempo,Winkel,Karte', 'Formate: ' + fmts);
    const media = async () => ({ img: await host.isVisible('[data-cpick="0:0"], label.file-btn:has([data-img="0:0"])'), aud: await host.isVisible('label.file-btn:has([data-audio="0:0"])') });
    let m = await media(); expect(!m.img && !m.aud, 'Freitext zeigt Bild oder Audio');
    await host.click('[data-format="0:0:image"]'); await sleep(150); m = await media(); expect(m.img && !m.aud, 'Bild-Format: ' + JSON.stringify(m));
    await host.click('[data-format="0:0:audio"]'); await sleep(150); m = await media(); expect(!m.img && m.aud, 'Audio-Format: ' + JSON.stringify(m));
    await host.click('[data-format="0:0:color"]'); await sleep(150); m = await media(); expect(m.img && !m.aud, 'Farbe-Format: ' + JSON.stringify(m));
    await host.click('[data-format="0:0:tempo"]'); await sleep(150); m = await media(); expect(!m.img && m.aud && await host.isVisible('[id="bpm-0:0"]'), 'Tempo-Format: ' + JSON.stringify(m));
    await host.click('[data-format="0:0:image"]'); await sleep(150);
    await host.fill('#quizTitle', 'Formate'); await host.fill('[data-q="0:0:prompt"]', 'Was ist das?');
    await host.click('#saveQuiz'); await sleep(300);
    expect((await host.textContent('#builderError')).includes('Bitte ein Bild wählen'), 'keine Meldung: ' + await host.textContent('#builderError'));
    await shot(host, 'e07-editor', true);
    await host.click('[data-cat-toggle="1"]'); await sleep(200);
    expect(await host.locator('.cat-body').count() === 2, 'zweite Kategorie öffnet nicht');
    await host.click('[data-cat-toggle="0"]'); await sleep(200);
    expect(await host.locator('.cat-body').count() === 1, 'erste Kategorie schliesst nicht');
    await host.click('.cat >> nth=4 >> [aria-label="Kategorie löschen"]'); await sleep(200);
    expect(await host.isVisible('#dlgModal'), 'keine Rückfrage beim Löschen'); await host.click('#dlgOk'); await sleep(300);
    expect(await host.locator('.cat').count() === 4, 'Kategorie nicht gelöscht');
    await host.click('#editorCancel'); await sleep(200); await host.click('#dlgOk'); await sleep(300);
    await host.click('#builderBack'); await sleep(400);
  });
  await step('Abmelden über die Kopfzeile', async () => {
    await host.click('#leaveHost'); await sleep(200); await host.click('#dlgOk'); await sleep(500);
    await host.click('#accountButton'); await sleep(400);
    expect((await host.textContent('#accountButton')).trim() === 'Anmelden' && !(await host.isVisible('#openBuilder')), 'nicht abgemeldet');
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
