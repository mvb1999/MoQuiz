// Farbfrage: Logo mit grauem Bereich, Teams stellen die Farbe mit drei Reglern ein.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect, reveal } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Farbfrage');
  const team = part => Object.values(W.teams).find(t => t.name.includes(part));
  const phone = devices['iPhone 13'];

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const p1Ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(p1Ctx, { name: 'p1' });
  const p2Ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(p2Ctx, { name: 'p2' });
  const p1 = await p1Ctx.newPage(), p2 = await p2Ctx.newPage();

  // Tippt im waagrechten Regler auf die Stelle t (0 links, 1 rechts)
  async function setTrack(page, k, t) {
    await page.locator('#colorGame').evaluate(el => el.scrollIntoView({ block: 'center' })); await sleep(100);
    const b = await page.locator(`[data-cg="${k}"]`).boundingBox();
    await page.touchscreen.tap(b.x + 15 + t * (b.width - 30), b.y + b.height / 2);
    await sleep(80);
  }
  const layerColor = page => page.$eval('#colorGame .tint-layer', el => getComputedStyle(el).backgroundColor);

  let screen;
  await step('Raum, Beamer und zwei Teams', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    const code = (await host.textContent('#hostCode')).trim();
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(600);
    for (const [p, name] of [[p1, 'Die Quizzards'], [p2, 'Team Fondue']]) {
      await p.goto(BASE + '/' + code); await p.fill('#teamName', name); await p.click('#joinRoom'); await sleep(600);
    }
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
    expect((await host.textContent('button.qcell[aria-label="Film & Serien 300 Punkte"]')).includes('Farbe'), 'Board zeigt «Farbe» nicht');
  });
  await step('Zuerst der Hinweis, der Host startet die Aufgabe', async () => {
    await host.click('button.qcell[aria-label="Film & Serien 300 Punkte"]'); await sleep(1100);
    expect(!(await p1.isVisible('#colorGame')) && (await p1.textContent('#playerBody')).includes('Gleich geht es los'), 'Handy wartet nicht auf den Start');
    expect(await p1.locator('.intro-howto').count() === 0 && await screen.locator('.scr-intro-howto').count() === 0, 'Farbfrage zeigt noch einen Regeltext');
    expect(Object.values(W.rooms)[0].question_paused, 'Timer läuft schon während des Hinweises');
    await shot(p1, 'f00-hinweis', true); await shot(screen, 'f00-hinweis-beamer');
    await host.click('text=Aufgabe starten'); await sleep(900);
    expect(!Object.values(W.rooms)[0].question_paused, 'Timer läuft nach dem Start nicht');
  });
  await step('Farbfrage startet: Handys sehen nur das graue Logo', async () => {
    expect(await p1.isVisible('#colorGame'), 'kein Farbregler');
    const logo = await p1.locator('#colorGame .tint').boundingBox(), card = await p1.locator('#playerBody').boundingBox();
    expect(logo.width > card.width * 0.8, `Logo zu schmal: ${Math.round(logo.width)} von ${Math.round(card.width)} px`);
    const sub = await p1.locator('#colorSubmit').boundingBox();
    expect(sub.y + sub.height <= 664 + 120, 'Abgabeknopf weit ausserhalb des Bildschirms');
    const srcs = await p1.$$eval('#playerBody img', els => els.map(e => e.getAttribute('src')));
    expect(srcs.length === 1 && srcs[0].endsWith('grau.png'), 'Handy lädt andere Bilder: ' + srcs);
    expect(await screen.isVisible('.scr-tint img[src$="grau.png"]'), 'Beamer zeigt graues Logo nicht');
    expect(await host.isVisible('.q-tint'), 'Host zeigt graues Logo nicht');
    await shot(p1, 'f01-handy-regler', true); await shot(screen, 'f01-beamer-frage');
  });
  await step('Regler färben das Logo live ein', async () => {
    // Ziel #D7263D entspricht etwa Farbton 352°, Sättigung 82 %, Helligkeit 84 %
    await setTrack(p1, 'h', 352.2 / 360); await setTrack(p1, 's', 0.823); await setTrack(p1, 'v', 0.843);
    const c = await layerColor(p1);
    const [r, g, b] = c.match(/\d+/g).map(Number);
    expect(Math.abs(r - 215) < 8 && Math.abs(g - 38) < 8 && Math.abs(b - 61) < 8, 'Farbe ' + c);
    expect(await p1.getAttribute('[data-cg="h"]', 'aria-valuenow') === '352', 'Farbton ' + await p1.getAttribute('[data-cg="h"]', 'aria-valuenow'));
    await setTrack(p2, 'h', 0.62); await setTrack(p2, 's', 0.75); await setTrack(p2, 'v', 0.7);
    await shot(p1, 'f02-handy-eingefaerbt', true);
  });
  await step('Tastatur bedient die Regler', async () => {
    const before = await p2.getAttribute('[data-cg="v"]', 'aria-valuenow');
    await p2.focus('[data-cg="v"]'); await p2.keyboard.press('ArrowRight');
    expect(+(await p2.getAttribute('[data-cg="v"]', 'aria-valuenow')) === +before + 1, 'Pfeiltaste wirkt nicht');
  });
  await step('Teams geben ihre Farbe ab', async () => {
    await p1.tap('#colorSubmit'); await sleep(700);
    const s1 = Object.entries(W.subs).find(([, x]) => x.team_id === team('Quizzards').id)?.[1];
    expect(s1 && /^#[0-9A-F]{6}$/.test(s1.answer_text), 'Abgabe ' + s1?.answer_text);
    expect(!(await p1.textContent('#playerBody')).includes('abgegeben'), 'Handy zeigt noch «abgegeben»');
    expect(await p1.isVisible('.pcv .tint'), 'eigenes Logo nach Abgabe fehlt');
    expect(team('Quizzards').score === 0 && !(await host.isVisible('text=Lösung verbergen')), 'schon gewertet, obwohl ein Team fehlt');
    await p2.tap('#colorSubmit'); await sleep(300);
  });
  await step('Nach der letzten Abgabe: Punkte und Lösung sofort, ohne Klick', async () => {
    await sleep(1200);
    expect(team('Quizzards').score === 300, 'Team 1: ' + team('Quizzards').score);
    expect(team('Fondue').score === 0, 'Team 2: ' + team('Fondue').score);
    expect(await screen.locator('.ctile').count() === 2, 'Kacheln: ' + await screen.locator('.ctile').count());
    for (let i = 0; i < 20 && await host.isVisible('text=Automatisch bewerten'); i++) await sleep(150);   // Host-Ansicht braucht einen Moment
    expect(!(await host.isVisible('text=Automatisch bewerten')), 'Knopf «Automatisch bewerten» noch da');
    expect(await host.isVisible('text=Lösung verbergen'), 'Lösung nicht automatisch gezeigt');
  });
  await step('Lösung: Original, Prozent und Rangfolge', async () => {
    expect(await screen.isVisible('.scr-color-orig[src$="logo.png"]'), 'Original fehlt auf dem Beamer');
    const first = await screen.textContent('.ctile >> nth=0');
    expect(first.includes('Quizzards') && /(9\d|100)[.,]\d %/.test(first), 'erste Kachel: ' + JSON.stringify(first.replace(/\s+/g, ' ')));
    expect(await screen.locator('.ctile.is-best').count() === 1, 'beste Kachel nicht markiert');
    const pct = await p1.textContent('.pcv-score');
    expect(/^(9\d|100)[.,]\d %$/.test(pct.trim()), 'Prozent auf dem Handy: ' + pct);
    expect(await p1.isVisible('.pcv-compare img[src$="logo.png"]'), 'Handy zeigt Original nicht');
    await shot(screen, 'f04-beamer-loesung'); await shot(host, 'f04-host', true); await sleep(1800); await shot(p1, 'f04-handy-loesung', true);
    await host.click('text=Zurück zum Board'); await sleep(700);
  });

  await step('Breites Logo nutzt die ganze Breite ohne leeren Raum', async () => {
    await host.click('button.qcell[aria-label="Film & Serien 400 Punkte"]'); await sleep(1100);
    await host.click('text=Aufgabe starten'); await sleep(800);
    const logo = await p1.locator('#colorGame .tint').boundingBox(), stage = await p1.locator('#colorGame .cg-stage').boundingBox();
    expect(logo.width > stage.width * 0.9, `Logo ${Math.round(logo.width)} von ${Math.round(stage.width)} px breit`);
    expect(Math.abs(logo.width / logo.height - 5) < 0.2, 'Seitenverhältnis ' + (logo.width / logo.height).toFixed(2));
    expect(stage.height < logo.height + 40, `Fläche ${Math.round(stage.height)} px hoch für ${Math.round(logo.height)} px Logo`);
    await setTrack(p1, 'h', 0.72); await shot(p1, 'f06-handy-breit', true);
    await host.click('text=Zurück zum Board'); await sleep(700);
  });

  // ---------- Editor ----------
  await step('Editor: Logo hochladen und Farbe antippen', async () => {
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(600);
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Logos');
    await host.click('[data-format="0:0:color"]'); await sleep(200);
    const logo = await (await host.request.get(BASE + '/__test/logo.png')).body();
    await host.setInputFiles('[data-img="0:0"]', { name: 'logo.png', mimeType: 'image/png', buffer: logo }); await sleep(500);
    const b = await host.locator('[data-cpick="0:0"]').boundingBox();
    await host.locator('[data-cpick="0:0"]').click({ position: { x: b.width * 70 / 240, y: b.height * 80 / 160 } }); await sleep(400);
    expect(await host.inputValue('[data-chex="0:0"]') === '#D7263D', 'Lösung ' + await host.inputValue('[data-chex="0:0"]'));
    const px = await host.$eval('[data-cprev="0:0"]', c => { const d = c.getContext('2d'), k = c.width / 240; return [...d.getImageData(70 * k, 80 * k, 1, 1).data, ...d.getImageData(180 * k, 80 * k, 1, 1).data]; });
    expect(px[0] === 168 && px[1] === 168 && px[2] === 168, 'Kreis nicht grau: ' + px.slice(0, 4));
    expect(px[4] === 34 && px[5] === 34, 'Balken verändert: ' + px.slice(4));
    await shot(host, 'f05-editor', true);
  });
  await step('Editor: Bereich und Lösung anpassen, speichern', async () => {
    await host.$eval('[data-ctol="0:0"]', el => { el.value = 30; el.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(200);
    await host.fill('[data-chex="0:0"]', 'e30613');
    expect(await host.$eval('[data-cswatch="0:0"]', el => getComputedStyle(el).backgroundColor) === 'rgb(227, 6, 19)', 'Farbfeld passt nicht');
    await host.click('#saveQuiz'); await sleep(1200);
    const q = JSON.parse(W.log.filter(l => l[0] === 'save').pop()[1])[0].questions[0];
    expect(q.correct_answer === '#E30613', 'Lösung ' + q.correct_answer);
    expect(q.prompt === 'Welche Farbe fehlt im Logo?', 'Standardfrage fehlt: ' + q.prompt);
    expect(q.color_task && q.color_task.tol === 30 && Math.abs(q.color_task.pick[0] - 70 / 240) < 0.02, 'Farbaufgabe ' + JSON.stringify(q.color_task));
    expect(q.color_task.grey_url.includes('/__test/upload/') && q.color_task.mask_url !== q.color_task.grey_url, 'Bilder nicht hochgeladen');
    const ups = await host.evaluate(() => window.__uploads);
    expect(ups.filter(u => u.type === 'image/png').length === 3, 'Uploads: ' + JSON.stringify(ups));
    const mask = await (await host.request.get(q.color_task.mask_url)).body();
    expect(mask.length > 100 && mask.slice(1, 4).toString() === 'PNG', 'Maske ist kein PNG');
  });
  await step('Editor: gespeicherte Farbfrage öffnet wieder mit Vorschau', async () => {
    await host.click('.library-item:has-text("Logos") >> text=Bearbeiten'); await sleep(600);
    await host.click('.question-editor summary'); await sleep(600);
    expect(await host.getAttribute('[data-format="0:0:color"]', 'aria-pressed') === 'true', 'Format nicht Farbe');
    expect(await host.inputValue('[data-chex="0:0"]') === '#E30613', 'Lösung nicht geladen');
    const grey = await host.$eval('[data-cprev="0:0"]', c => { const k = c.width / 240; return [...c.getContext('2d').getImageData(70 * k, 80 * k, 1, 1).data]; });
    expect(grey[0] === 168, 'Vorschau nicht neu berechnet: ' + grey);
    await host.click('#editorCancel'); await sleep(300);
  });
  await step('Editor: ohne angetippte Farbe kein Speichern', async () => {
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Unfertig');
    await host.click('[data-format="0:0:color"]'); await sleep(200);
    const logo = await (await host.request.get(BASE + '/__test/logo.png')).body();
    await host.setInputFiles('[data-img="0:0"]', { name: 'logo.png', mimeType: 'image/png', buffer: logo }); await sleep(400);
    await host.click('#saveQuiz'); await sleep(300);
    expect((await host.textContent('#builderError')).includes('Tippe im Bild'), 'keine Fehlermeldung: ' + await host.textContent('#builderError'));
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
