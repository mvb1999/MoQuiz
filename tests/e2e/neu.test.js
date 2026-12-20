// Neue Funktionen: Hörfragen, weiteres Handy, Rückblick,
// Tastenkürzel, Kurzlink.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect, reveal } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const { step, shot, done } = runner('Neue Funktionen');
  const team = part => Object.values(W.teams).find(t => t.name.includes(part));
  const phone = devices['iPhone 13'];

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const p1Ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(p1Ctx, { name: 'p1' });
  const p2Ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(p2Ctx, { name: 'p2' });
  const p1 = await p1Ctx.newPage(), p2 = await p2Ctx.newPage();
  p1.on('dialog', d => d.accept()); p2.on('dialog', d => d.accept());

  let code, screen;
  await step('Raum, Beamer und zwei Teams', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    code = (await host.textContent('#hostCode')).trim();
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(600);
    for (const [p, name] of [[p1, 'Die Quizzards'], [p2, 'Team Fondue']]) {
      await p.goto(BASE + '/' + code); await p.fill('#teamName', name); await p.click('#joinRoom'); await sleep(600);
    }
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
    expect(Object.values(W.teams).length === 2, 'Teams fehlen');
  });
  await step('Kurzlink ohne www und mit Code', async () => {
    expect(await host.evaluate(c => joinUrl(c), code) === BASE + '/' + code, 'falscher Link');
  });
  await step('Board ohne «Für alle», gleich grosse Kacheln, Handy ohne Rahmen', async () => {
    const heads = await host.$$eval('.category-title', els => els.map(e => e.textContent));
    expect(heads.length && heads.every(t => !/Für alle|Für ein Team/.test(t)), 'Kategorien: ' + JSON.stringify(heads));
    const sz = await host.$$eval('#hostBoard .qcell', els => [...new Set(els.map(e => { const r = e.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); }))]);
    expect(sz.length === 1, 'Kacheln verschieden gross: ' + sz.join(', '));
    expect(await p1.$eval('#playerBody', el => getComputedStyle(el).borderTopWidth) === '0px', 'Handy hat einen Rahmen');
  });
  await step('Kein Einsatz-Joker mehr', async () => {
    expect(!(await p2.textContent('#playerBody')).includes('Joker') && !(await p2.isVisible('#jokerOpen')), 'Joker noch auf dem Handy');
  });
  await step('Erste Frage bringt Team 1 auf 100 Punkte', async () => {
    await host.click('button.qcell[aria-label="Geografie 100 Punkte"]'); await sleep(900);
    await p1.fill('#playerAnswer', 'biel'); await p1.click('#submitAnswer');
    await p2.fill('#playerAnswer', 'Bern'); await p2.click('#submitAnswer'); await sleep(700);
    await reveal(host); await sleep(600);
    await host.click('text=/Vorschläge übernehmen|Gewinner übernehmen/'); await sleep(800);
    await host.click('text=Zurück zum Board'); await sleep(800);
    expect(team('Quizzards').score === 100, 'Punkte ' + team('Quizzards').score);
  });
  await step('Multiple Choice: Option antippen, die Antwort ist gespeichert', async () => {
    await host.click('button.qcell[aria-label="Geografie 200 Punkte"]'); await sleep(1000);
    expect((await p1.textContent('.player-prompt')).trim() === 'Welcher Fluss fliesst durch Basel?', 'Frage ohne Optionen erwartet');
    const bgs = await p1.$$eval('#playerBody .mc-opt', els => els.map(e => getComputedStyle(e).backgroundColor));
    expect(bgs.length === 4 && bgs.every(b => b === 'rgb(255, 255, 255)'), 'Optionen nicht weiss: ' + bgs);
    await p1.click('#playerBody [data-mc="B"]'); await p2.click('#playerBody [data-mc="C"]'); await sleep(800);
    const chosen = await p1.$eval('#playerBody .mc-opt.is-chosen', e => getComputedStyle(e).backgroundColor);
    expect(chosen === 'rgb(255, 212, 38)', 'gewählte Option nicht eingefärbt: ' + chosen);
    const s1 = Object.values(W.subs).find(x => x.team_id === team('Quizzards').id && x.answer_text?.startsWith('B'));
    expect(s1?.answer_text === 'B) Rhein', 'Antwort ' + s1?.answer_text);
    await reveal(host); await sleep(600);
    await host.click('text=Automatisch bewerten'); await sleep(900);
    expect(team('Quizzards').score === 300 && team('Fondue').score === 0, 'Punkte ' + team('Quizzards').score + ' / ' + team('Fondue').score);
    await host.keyboard.press('l'); await sleep(600);
    expect(await screen.locator('.mc-opt.is-correct').count() === 1, 'Beamer markiert die richtige Option nicht');
    expect(!(await screen.isVisible('.scr-solution')), 'Beamer schreibt die Lösung zusätzlich unter die Optionen');
    expect(await p1.locator('.mc-opt.is-correct').count() === 1, 'Handy markiert die richtige Option nicht');
    await shot(p1, 'n03-mc', true); await shot(screen, 'n03-mc-beamer');
    await host.click('text=Zurück zum Board'); await sleep(800);
  });
  await step('Hörfrage: zuerst die Frage, der Timer startet erst nach dem ersten ganzen Abspielen', async () => {
    expect((await host.textContent('button.qcell[aria-label="Musik 200 Punkte"]')).includes('Audio'), 'Board zeigt Audio nicht');
    await host.click('button.qcell[aria-label="Musik 200 Punkte"]'); await sleep(1500);
    const room = Object.values(W.rooms)[0];
    expect(!(await screen.evaluate(() => audioPlaying())), 'Audio startet von selbst');
    expect(room.question_paused === true, 'Timer läuft schon vor dem Abspielen');
    expect((await screen.textContent('.scr-prompt')).includes('Wie heisst dieser Ton?'), 'Beamer zeigt die Frage nicht');
    await host.click('.audio-bar >> text=Abspielen'); await sleep(900);
    expect(await screen.evaluate(() => audioPlaying()), 'Audio läuft nicht auf dem Beamer');
    expect(room.question_paused === true, 'Timer startet schon beim Abspielen statt nach dem Audio');
    expect((await host.textContent('#hostQuestion')).includes('wenn das Audio einmal ganz gelaufen ist'), 'Host erfährt nicht, wann der Timer startet');
    expect(!(await p1.isVisible('[data-timer]')), 'Handy zeigt einen Timer');
    expect((await host.textContent('.audio-bar')).includes('Pause'), 'Host sieht Wiedergabe nicht');
    await shot(host, 'n04-host-audio', true);
    await host.click('.audio-bar >> text=Pause'); await sleep(600);
    expect(!(await screen.evaluate(() => audioPlaying())), 'Pause wirkt nicht');
    expect(room.question_paused === true, 'Pausieren des Audios startet den Timer');
    await host.click('.audio-bar >> text=Von vorne'); await sleep(600);
    expect(await screen.evaluate(() => audioPlaying()), 'Von vorne wirkt nicht');
    /* Der Testton dauert 4 Sekunden; danach läuft der Timer */
    for (let i = 0; i < 30 && room.question_paused; i++) await sleep(250);
    expect(!(await screen.evaluate(() => audioPlaying())), 'Audio läuft nach dem Ende weiter');
    expect(room.question_paused === false, 'Timer startet nach dem ersten ganzen Abspielen nicht');
    await sleep(1200);
    const w = await screen.$eval('.scr-timer-row .tbar>i', e => e.style.transform);
    expect(/scaleX\(0\.9/.test(w), 'Zeitbalken läuft nicht stufenlos: ' + w);
    await host.keyboard.press('b'); await sleep(800);
    expect(await host.isVisible('#hostBoard'), 'Taste B führt nicht zum Board');
    expect(!(await screen.evaluate(() => audioPlaying())), 'Audio läuft nach der Frage weiter');
  });
  await step('Tastenkürzel in der Host-Steuerung', async () => {
    await host.click('button.qcell[aria-label="Geografie 500 Punkte"]'); await sleep(900);
    await host.keyboard.press('l'); await sleep(600);
    expect(await screen.isVisible('.scr-solution'), 'Taste L zeigt Lösung nicht');
    await host.keyboard.press(' '); await sleep(500);
    expect(W.rooms[Object.keys(W.rooms)[0]].question_paused, 'Leertaste pausiert nicht');
    await host.keyboard.press('?'); await sleep(200);
    expect(await host.isVisible('#keysModal'), 'Übersicht öffnet nicht');
    await host.keyboard.press('Escape'); await host.keyboard.press('b'); await sleep(700);
    expect(await host.isVisible('#hostBoard'), 'nicht zurück zum Board');
  });
  await step('Weiteres Handy spielt im gleichen Team', async () => {
    expect(!(await p1.isVisible('#addPhone')), '«Weiteres Handy» auf dem Board sichtbar');
    await p1.evaluate(() => openTeamPhone()); await sleep(200);
    expect(await p1.isVisible('#teamPhoneQr svg'), 'kein QR-Code');
    const link = await p1.evaluate(() => teamLink());
    const c = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(c, { name: 'p1b' });
    const p1b = await c.newPage(); await p1b.goto(link); await sleep(900);
    expect(await p1b.isVisible('#player'), 'zweites Handy nicht im Spiel');
    expect((await p1b.textContent('#playerTeam')).includes('Quizzards'), 'falsches Team');
    expect(!p1b.url().includes('#'), 'Schlüssel bleibt in der Adresse');
    expect(Object.values(W.teams).length === 2, 'neues Team angelegt');
    await p1.click('#closeTeamPhone');
  });
  await step('Rückblick nach der Siegerehrung', async () => {
    await host.click('text=Spiel beenden'); await sleep(900);
    for (let i = 0; i < 4 && await host.isVisible('#podiumNext'); i++) { await host.click('#podiumNext'); await sleep(500); }
    await host.click('text=Rückblick zeigen'); await sleep(900);
    expect(await screen.isVisible('.recap-chart'), 'kein Punkteverlauf auf dem Beamer');
    expect((await host.textContent('#hostPodium')).includes('Meiste richtige Antworten'), 'keine Auszeichnungen');
    expect(!(await host.textContent('#hostPodium')).includes('Joker'), 'Joker-Auszeichnung noch da');
    expect(await p1.isVisible('.player-recap'), 'Spieler sieht Rückblick nicht');
    await shot(screen, 'n05-screen-recap'); await shot(p1, 'n05-player-recap', true);
    await host.click('text=Zurück zur Siegerehrung'); await sleep(500);
    expect(await screen.isVisible('.podium'), 'nicht zurück zur Siegerehrung');
  });
  await step('Quizübersicht ohne Export und Import', async () => {
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(700);
    expect(!(await host.isVisible('text=Exportieren')) && !(await host.isVisible('text=Datei importieren')), 'Export oder Import noch sichtbar');
  });
  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
