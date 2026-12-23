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
    /* Kopfzeile: nur das Profilbild; nicht angemeldet zeigt das Menü «Anmelden» und «Konto erstellen» */
    expect(!(await p.isVisible('#profileMenu')) && !(await p.$eval('#profileAvatar', el => el.classList.contains('is-signed'))), 'Profilbild nicht neutral');
    await p.click('#profileButton'); await sleep(150);
    const items = await p.$$eval('#profileMenu .pm-item:not(.hidden)', els => els.map(e => e.textContent.trim()));
    expect(items.join(',') === 'Feedback geben,Anmelden,Konto erstellen', 'Menü ohne Anmeldung: ' + items);
    await p.mouse.click(10, 300); await sleep(150);
    expect(!(await p.isVisible('#profileMenu')), 'Menü schliesst bei Klick ausserhalb nicht');
    await shot(p, 'e01-start-handy', true);
    await ctx.close();
  });

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host', autoConfirm: false });
  const host = await hostCtx.newPage(); host.on('dialog', d => { nativeDialogs++; d.dismiss(); });

  await step('Angemeldet: «Meine Quizzes» und «Abmelden»', async () => {
    await host.goto(BASE + '/'); await sleep(500);
    expect((await host.textContent('#profileAvatar')).trim() === 'M', 'Profilbild ohne Initiale: ' + await host.textContent('#profileAvatar'));
    const box = await host.$eval('#profileButton', el => { const r = el.getBoundingClientRect(), a = el.firstElementChild.getBoundingClientRect(); return [r.width, r.height, a.width]; });
    expect(box[0] >= 44 && box[1] >= 44 && box[2] === 36, 'Profilbild-Grösse: ' + box);
    await host.click('#profileButton'); await sleep(150);
    const items = await host.$$eval('#profileMenu > :not(.hidden)', els => els.map(e => e.tagName === 'HR' ? '|' : e.textContent.trim()));
    expect(items.join(',') === 'moritz,Meine Quizzes,|,Spielanleitung,Feedback geben,Passwort ändern,Abmelden', 'Menü angemeldet: ' + items);
    await host.keyboard.press('Escape'); await sleep(150);
    expect(!(await host.isVisible('#profileMenu')), 'Esc schliesst das Menü nicht');
    await shot(host, 'e02-start-desktop');
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500);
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
    /* Restzeit zentriert 8 px unter dem Zeitbalken, mit fester Breite */
    const tm = await p.evaluate(() => { const b = document.querySelector('.ph-time').getBoundingClientRect(), t = document.querySelector('.ph-clock').getBoundingClientRect(); return { gap: Math.round(t.top - b.bottom), mid: Math.round((t.left + t.right) / 2 - (b.left + b.right) / 2), txt: document.querySelector('.ph-clock').textContent }; });
    expect(tm.gap === 8 && Math.abs(tm.mid) <= 1 && /^00:4\d$/.test(tm.txt), 'Timer unter dem Balken: ' + JSON.stringify(tm));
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
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500);
    await host.click('#newQuiz'); await sleep(300);
    expect(await host.locator('.cat').count() === 5 && await host.locator('.cat-body').count() === 1, 'nur die erste Kategorie soll offen sein');
    expect(!(await host.isVisible('#template5x5')) && !(await host.isVisible('text=Aus Tabelle')), 'Vorlage oder Tabellen-Import noch da');
    expect(!(await host.isVisible('[data-q="0:0:duration_seconds"]')) && !(await host.isVisible('text=Zeit (Sek.)')), 'Zeitfeld noch da');
    const fmts = await host.$$eval('[data-format^="0:0:"]', els => els.map(e => e.textContent));
    expect(fmts.join(',') === 'Freitext,Multiple Choice,Schätzfrage,Aufzählen,Reihum,Farbe,Bild,Umrisse,Audio,Tempo,Winkel,Karte,Kompass', 'Formate: ' + fmts);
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
    /* Fragebild: HEIC, das der Browser nicht lesen kann, gibt eine Meldung direkt beim Feld */
    await host.setInputFiles('[data-img="0:0"]', { name: 'IMG_0042.HEIC', mimeType: 'image/heic', buffer: Buffer.from('ftypheic-kaputt') }); await sleep(600);
    expect((await host.textContent('.media-error')).includes('HEIC'), 'keine HEIC-Meldung beim Feld');
    /* Grosses BMP (3000 x 2000, 18 MB): wird gelesen, verkleinert und als JPEG gespeichert */
    const W2 = 3000, H2 = 2000, row = W2 * 3, bmp = Buffer.alloc(54 + row * H2);
    bmp.write('BM'); bmp.writeUInt32LE(bmp.length, 2); bmp.writeUInt32LE(54, 10); bmp.writeUInt32LE(40, 14); bmp.writeInt32LE(W2, 18); bmp.writeInt32LE(H2, 22);
    bmp.writeUInt16LE(1, 26); bmp.writeUInt16LE(24, 28); bmp.writeUInt32LE(row * H2, 34);
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x += 7) { const o = 54 + y * row + x * 3; bmp[o] = x % 256; bmp[o + 1] = y % 256; bmp[o + 2] = (x + y) % 256; }
    await host.setInputFiles('[data-img="0:0"]', { name: 'scan.bmp', mimeType: 'image/bmp', buffer: bmp }); await sleep(2500);
    const f = await host.evaluate(() => { const q = builderState.categories[0].questions[0]; return q._imageFile && { type: q._imageFile.type, size: q._imageFile.size, err: q._imageError }; });
    expect(f && f.type === 'image/jpeg' && f.size < 6 * 1024 * 1024 && !f.err && !(await host.isVisible('.media-error')) && await host.isVisible('.image-preview img'), 'BMP nicht umgewandelt: ' + JSON.stringify(f));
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
    await host.click('#profileButton'); await host.click('#accountButton'); await sleep(400);
    expect(!(await host.isVisible('#profileMenu')), 'Menü bleibt nach der Auswahl offen');
    await host.click('#profileButton'); await sleep(150);
    expect(await host.isVisible('#menuLogin') && !(await host.isVisible('#openBuilder')), 'nicht abgemeldet');
    await host.keyboard.press('Escape');
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
