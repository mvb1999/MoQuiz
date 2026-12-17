// Aufzählfrage: so viele Ortschaften wie möglich, Tippfehler toleriert, das Team mit den meisten gewinnt.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const cat = Object.values(W.quizSets)[0].categories.find(c => c.title === 'Schweiz');
  Object.assign(cat.questions[1], { prompt: 'Nenne so viele Ortschaften der Schweiz wie möglich.\n\nAufzählen: so viele wie möglich', correct_answer: '@ortschaften-ch', question_type: 'all' });
  Object.assign(cat.questions[2], { prompt: 'Nenne Kantone der Schweiz.\n\nAufzählen: so viele wie möglich', correct_answer: 'Zürich\nBern\nLuzern\nUri\nSchwyz\nGenf / Genève\nTessin / Ticino', question_type: 'all' });
  Object.assign(cat.questions[3], { prompt: 'Nenne Ortschaften im Team.\n\nAufzählen: so viele wie möglich', correct_answer: '@ortschaften-ch', question_type: 'all' });
  Object.assign(cat.questions[4], { prompt: 'Welcher Ort ist das?', correct_answer: 'Biel', image_url: BASE + '/__test/logo.png', question_type: 'all' });
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Aufzählfrage');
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
  const centerOff = async (pg, btn, ico) => { const a = await pg.locator(btn).boundingBox(), b = await pg.locator(ico).boundingBox(); return Math.max(Math.abs(a.x + a.width / 2 - (b.x + b.width / 2)), Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))); };
  const add = async (p, ...items) => { for (const t of items) { await p.fill('#listInput', t); await p.press('#listInput', 'Enter'); await sleep(120); } };
  const chips = p => p.$$eval('#listChips .lchip', els => els.map(e => e.firstChild.textContent));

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
    expect((await host.textContent('button.qcell[aria-label="Schweiz 200 Punkte"]')).includes('Aufzählen'), 'Board zeigt «Aufzählen» nicht');
  });
  await step('Handy: keine Einträge aus früheren Spielen, Eingabe mit Enter, doppelte abgefangen, Liste übersteht Neuladen', async () => {
    const qid = cat.questions[1].id;
    await p2.evaluate(qid => {
      localStorage.setItem('moquizList:' + qid + ':0', JSON.stringify(['Altdorf', 'Aarau', 'Olten']));
      sessionStorage.setItem('moquizList:ALT:alt:' + qid + ':0', JSON.stringify(['Altdorf']));
    }, qid);
    await host.click('button.qcell[aria-label="Schweiz 200 Punkte"]'); await sleep(1000);
    expect(!(await p1.isVisible('#listInput')) && (await p1.textContent('.intro-howto')).includes('so viele Antworten wie möglich'), 'kein Hinweis vor dem Start');
    expect((await screen.textContent('.scr-intro-howto')).includes('meisten gültigen Antworten'), 'Beamer zeigt den Hinweis nicht');
    expect(await p1.isVisible('#introAddPhone') && !(await p1.isVisible('#addPhone')), 'Weiteres Handy fehlt vor dem Start der Aufgabe');
    await p1.click('#introAddPhone'); await sleep(200);
    expect(await p1.isVisible('#teamPhoneQr svg'), 'kein QR-Code für das weitere Handy');
    await p1.click('#closeTeamPhone'); await sleep(150);
    await host.keyboard.press(' '); await sleep(900);
    expect(await p1.isVisible('#listInput'), 'Leertaste startet die Aufgabe nicht');
    const plusOff = await centerOff(p1, '#listForm button[type=submit]', '#listForm .ico-plus');
    expect(plusOff <= 1, `Pluszeichen nicht zentriert (${plusOff.toFixed(1)} px daneben)`);
    expect((await chips(p2)).length === 0, 'Einträge aus einem früheren Spiel sichtbar: ' + (await chips(p2)).join('|'));
    const left = await p2.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(k => k.startsWith('moquizList:')));
    expect(left.length === 1 && !left[0].includes('ALT') && left[0].split(':').length === 5, 'alte Speicher nicht gelöscht: ' + left.join(', '));
    expect((await p1.textContent('.player-prompt')).trim() === 'Nenne so viele Ortschaften der Schweiz wie möglich.', 'Frage falsch');
    expect(!(await screen.isVisible('.scr-unit')), 'doppelte Aufforderung auf dem Beamer');
    await add(p1, 'Zürich', 'Zürch', 'Bern', 'Hund', 'zürich', 'Genf');
    expect((await chips(p1)).join('|') === 'Genf|Hund|Bern|Zürch|Zürich', 'Liste: ' + (await chips(p1)).join('|'));
    await p1.click('#listChips [aria-label="Hund entfernen"]'); await sleep(150);
    expect((await p1.textContent('#listCount')).includes('4 Einträge'), 'Zähler: ' + await p1.textContent('#listCount'));
    await p1.reload(); await sleep(1500);
    expect((await chips(p1)).length === 4, 'Liste nach dem Neuladen: ' + (await chips(p1)).join('|'));
    await shot(p1, 'a01-handy', true);
  });
  await step('Abgeben, auch mit noch nicht hinzugefügtem Eintrag', async () => {
    await p1.click('#submitAnswer'); await sleep(500);
    await add(p2, 'Basel', 'Lausane', 'Winti', 'Interlakn', 'Sion'); await p2.click('#submitAnswer'); await sleep(500);
    expect(team('Quizzards').score === 0, 'schon gewertet, obwohl ein Team fehlt');
    await add(p3, 'Chur', 'Thun'); await p3.fill('#listInput', 'Luzern'); await p3.click('#submitAnswer'); await sleep(2000);
    const s3 = Object.values(W.subs).find(s => s.team_id === team('Füchse').id);
    expect(s3?.answer_text === 'Chur\nThun\nLuzern', 'Abgabe Team 3: ' + JSON.stringify(s3?.answer_text));
  });
  await step('Auswertung: Fondue nennt am meisten und erhält die Punkte', async () => {
    expect(team('Fondue').score === 200 && team('Quizzards').score === 0 && team('Füchse').score === 0, 'Punkte: ' + [team('Quizzards').score, team('Fondue').score, team('Füchse').score]);
    const cards = await screen.$$eval('.scr-list', els => els.map(e => e.querySelector('.a').textContent.trim() + ' ' + e.querySelector('.tb-name').textContent));
    expect(cards.length === 3 && cards[0].startsWith('5') && cards[0].includes('Fondue') && cards[1].startsWith('3') && cards[2].startsWith('3'), 'Beamer: ' + JSON.stringify(cards));
    expect(await screen.locator('.scr-list .lchip.fix').count() === 2 && await screen.locator('.scr-list .lchip.dup').count() === 1, 'Tippfehler oder Doppelte nicht markiert');
    expect((await p1.textContent('#playerBody')).includes('3 Antworten erkannt'), 'Handy zeigt das Ergebnis nicht');
    await shot(screen, 'a02-beamer'); await shot(host, 'a02-host', true); await shot(p1, 'a02-handy', true);
  });
  await step('Host korrigiert einen Eintrag', async () => {
    await host.click('.submission:has-text("Fondue") button.lchip:has-text("Winti")'); await sleep(900);
    const first = await screen.$eval('.scr-list .a', e => e.textContent.trim());
    expect(first.startsWith('4'), 'Beamer zählt nach der Korrektur: ' + first);
    await host.click('text=Zurück zum Board'); await sleep(700);
  });
  await step('Eigene Liste: Kantone mit Varianten', async () => {
    await host.click('button.qcell[aria-label="Schweiz 300 Punkte"]'); await sleep(1000);
    await host.click('text=Aufgabe starten'); await sleep(800);
    await add(p1, 'Tessin', 'Geneve', 'Uri'); await p1.click('#submitAnswer');
    await add(p2, 'Ticino', 'Zug'); await p2.click('#submitAnswer');
    await p3.click('#submitAnswer'); await sleep(2000);
    expect(team('Quizzards').score === 300, 'Team 1: ' + team('Quizzards').score);
    const t2 = await screen.$$eval('.scr-list', els => els.map(e => e.querySelector('.a').textContent.trim()));
    expect(t2.join('|').startsWith('3 Antworten|1 Antwort|0 Antworten'), 'Beamer: ' + t2.join('|'));
    await host.click('text=Zurück zum Board'); await sleep(500);
  });

  await step('Zwei Handys im selben Team: Einträge zählen zusammen', async () => {
    const link = await p1.evaluate(() => teamLink());
    const xCtx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(xCtx, { name: 'p1b' });
    const p1b = await xCtx.newPage();
    await p1b.goto(link); await sleep(1500);
    expect(await p1b.isVisible('#extraNote') && (await p1b.textContent('#leavePlayer')).includes('Dieses Handy abmelden'), 'zusätzliches Handy erfährt nicht, wie es sich abmeldet');
    expect(!(await p1.isVisible('#extraNote')), 'erstes Handy gilt als zusätzliches');
    await host.click('button.qcell[aria-label="Schweiz 400 Punkte"]'); await sleep(900);
    await host.click('text=Aufgabe starten'); await sleep(900);
    await add(p1, 'Basel'); await sleep(500);
    await add(p1b, 'Bern'); await sleep(500);
    await p1b.fill('#listInput', 'basel'); await p1b.press('#listInput', 'Enter'); await sleep(300);
    expect((await chips(p1b)).sort().join('|') === 'Basel|Bern', 'zweites Handy: ' + (await chips(p1b)).join('|'));
    expect((await chips(p1)).sort().join('|') === 'Basel|Bern' && (await p1.textContent('#listCount')).includes('mit einem weiteren Handy'), 'erstes Handy: ' + (await chips(p1)).join('|') + ' / ' + await p1.textContent('#listCount'));
    expect(await p1.locator('#listChips .lchip.peer').count() === 1, 'Eintrag vom anderen Handy nicht markiert');
    await shot(p1, 'a03-zwei-handys', true);
    await add(p2, 'Thun'); await p2.click('#submitAnswer'); await p3.click('#submitAnswer');
    await p1b.click('#submitAnswer'); await sleep(1500);
    const s1 = Object.entries(W.subs).find(([k, x]) => k.includes(cat.questions[3].id) && x.team_id === team('Quizzards').id)?.[1];
    expect(s1 && s1.answer_text.split('\n').sort().join('|') === 'Basel|Bern', 'gemeinsame Abgabe: ' + JSON.stringify(s1?.answer_text));
    expect(!(await p1.isVisible('#listInput')), 'erstes Handy sieht die Abgabe nicht');
    await host.click('text=Zurück zum Board'); await sleep(600);
    await p1b.click('#leavePlayer'); await sleep(800);
    expect(await p1b.isVisible('#home') && await p1.isVisible('#player') && team('Quizzards'), 'Abmelden trennt nicht nur das zusätzliche Handy');
    await xCtx.close();
  });
  await step('Bild antippen vergrössert es, das Kreuz schliesst', async () => {
    await host.click('button.qcell[aria-label="Schweiz 500 Punkte"]'); await sleep(1000);
    await p1.click('.zoom-thumb'); await sleep(400);
    expect(await p1.isVisible('#zoomModal') && await p1.isVisible('#zoomClose'), 'Vollansicht öffnet nicht');
    const xOff = await centerOff(p1, '#zoomClose', '#zoomClose .ico-x');
    expect(xOff <= 1, `Kreuz nicht in der Mitte der Kugel (${xOff.toFixed(1)} px daneben)`);
    const w0 = (await p1.locator('#zoomImg').boundingBox()).width;
    const st = await p1.locator('#zoomStage').boundingBox();
    await p1.mouse.dblclick(st.x + st.width / 2, st.y + st.height / 2); await sleep(300);
    const w1 = (await p1.locator('#zoomImg').boundingBox()).width;
    expect(w1 > w0 * 2, `Doppeltippen zoomt nicht (${Math.round(w0)} → ${Math.round(w1)} px)`);
    await shot(p1, 'a04-zoom');
    await p1.click('#zoomClose'); await sleep(300);
    expect(!(await p1.isVisible('#zoomModal')), 'Kreuz schliesst nicht');
    await host.click('text=Zurück zum Board'); await sleep(500);
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
