// Reihum: Die Teams nennen nacheinander je einen Begriff, 10 Sekunden pro Zug, das letzte Team gewinnt.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const cat = Object.values(W.quizSets)[0].categories.find(c => c.title === 'Schweiz');
  Object.assign(cat.questions[3], { prompt: 'Nenne drei Schweizer Streamer.', correct_answer: '', question_type: 'all' });
  Object.assign(cat.questions[2], { prompt: 'Nennt Schweizer Städte.\n\nReihum: 10 Sekunden pro Team', correct_answer: 'Bern\nBiel / Bienne\nThun\nChur\nSion / Sitten\nAarau', question_type: 'all' });
  const browser = await chromium.launch();
  const { step, done, shot } = runner('Reihum');

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage();
  const phone = devices['iPhone 13'];
  const mk = async name => { const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name }); return ctx.newPage(); };
  const phones = [await mk('p1'), await mk('p2'), await mk('p3')];
  const overflow = page => page.evaluate(() => { const d = document.documentElement; return Math.max(d.scrollHeight, document.body.scrollHeight) - innerHeight; });
  const chain = () => host.evaluate(() => ui.chain);
  let screen, byTeam = {}, order = [];
  const pageOf = id => byTeam[id];
  const say = async (page, text) => { await page.fill('#chainInput', text); await page.click('#chainForm button[type=submit]'); await sleep(900); };

  await step('Einführung: Aufgabe erklärt, Host startet, Reihenfolge steht', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(800);
    const code = (await host.textContent('#hostCode')).trim();
    [screen] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(500);
    for (const [i, p] of phones.entries()) { await p.goto(BASE + '/' + code); await p.fill('#teamName', ['Füchse', 'Pandas', 'Löwen'][i]); await p.click('#joinRoom'); await sleep(600); }
    for (const p of phones) byTeam[await p.evaluate(() => current.teamId)] = p;
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
    await host.click('button.qcell[aria-label="Schweiz 300 Punkte"]'); await sleep(1000);
    expect((await phones[0].textContent('.intro-howto')).includes('10 Sekunden') && (await screen.textContent('.scr-intro-howto')).includes('Reihum'), 'Einführung fehlt');
    expect(await host.isVisible('text=Aufgabe starten'), 'Startknopf fehlt');
    const hq = await host.textContent('#hostQuestion');
    expect(hq.includes('Eigene Liste mit 6 Begriffen') && !hq.includes('Sitten') && !(await host.isVisible('#hostQuestion button:has-text("Lösung allen zeigen")')), 'Host zeigt die ganze Liste oder den Lösungsknopf: ' + hq.slice(0, 200));
    await host.click('text=Aufgabe starten'); await sleep(800);
    const c = await chain(); order = c.order;
    expect(order.length === 3 && c.turn === order[0] && !c.over, 'Reihum läuft nicht: ' + JSON.stringify(c));
    expect(await pageOf(order[0]).isVisible('#chainInput') && !(await pageOf(order[1]).isVisible('#chainInput')), 'nur das Team am Zug darf tippen');
    expect((await pageOf(order[1]).textContent('#playerBody')).includes('ist dran'), 'andere Teams sehen nicht, wer dran ist');
    await shot(screen, 'rh01-beamer-start');
  });
  await step('Falscher Begriff zählt nicht, richtiger gibt den Zug weiter', async () => {
    const a = pageOf(order[0]);
    await say(a, 'Zürich');
    expect((await a.textContent('.chain-msg')).includes('zählt nicht') && (await chain()).turn === order[0], 'falscher Begriff wurde nicht abgelehnt');
    expect(await host.isVisible('.chain-try:has-text("Zürich") >> text=Gelten lassen'), 'Host kann nicht eingreifen');
    await say(a, 'bern');
    const c = await chain();
    expect(c.used.length === 1 && c.used[0].m === 'Bern' && c.turn === order[1], 'Bern nicht angenommen: ' + JSON.stringify(c.used));
  });
  await step('Schon genannte Begriffe zählen nicht, Varianten aus der Liste schon', async () => {
    const b = pageOf(order[1]);
    await shot(b, 'rh02-handy-dran');
    await say(b, 'Bern');
    expect((await b.textContent('.chain-msg')).includes('schon genannt'), 'doppelter Begriff nicht erkannt');
    await say(b, 'Bienne');
    const c = await chain();
    expect(c.used[1]?.m === 'Biel' && c.turn === order[2], 'Variante nicht erkannt: ' + JSON.stringify(c.used));
  });
  await step('Host lässt einen fehlenden Begriff gelten, Tippfehler werden toleriert', async () => {
    await say(pageOf(order[2]), 'Luzern');
    await host.click('.chain-try:has-text("Luzern") >> text=Gelten lassen'); await sleep(700);
    let c = await chain();
    expect(c.used[2]?.text === 'Luzern' && c.turn === order[0], 'Gelten lassen wirkt nicht');
    await say(pageOf(order[0]), 'Aarrau');
    c = await chain();
    expect(c.used[3]?.m === 'Aarau' && c.turn === order[1], 'Tippfehler nicht toleriert: ' + JSON.stringify(c.used.map(u => u.text)));
    expect((await screen.textContent('.sc-terms')).includes('Aarau') && (await screen.textContent('.sc-terms')).includes('Luzern'), 'Beamer zeigt die Begriffe nicht');
  });
  await step('Pause hält die Zeit an', async () => {
    await host.click('.chain-stage button:has-text("Pause")'); await sleep(600);
    expect((await chain()).paused && await pageOf(order[1]).isDisabled('#chainForm button[type=submit]'), 'Pause wirkt nicht');
    expect((await screen.textContent('[data-chain-left]')).includes('Pause'), 'Beamer zeigt keine Pause');
    await host.click('.chain-stage button:has-text("Weiter")'); await sleep(400);
    expect(!(await chain()).paused, 'Weiter wirkt nicht');
  });
  await step('Ohne gültigen Begriff in 10 Sekunden scheidet ein Team aus, das letzte gewinnt', async () => {
    for (const [w, h] of [[375, 548], [390, 664]]) { const p = pageOf(order[1]); await p.setViewportSize({ width: w, height: h }); await sleep(150); const o = await overflow(p); expect(o <= 1, `Handy am Zug ${w}x${h} ${o} px zu hoch`); }
    await pageOf(order[1]).setViewportSize({ width: 390, height: 664 });
    for (const [w, h] of [[1024, 768], [1280, 720]]) { await screen.setViewportSize({ width: w, height: h }); await sleep(150); const o = await overflow(screen); expect(o <= 1, `Beamer ${w}x${h} ${o} px zu hoch`); }
    await screen.setViewportSize({ width: 1920, height: 1080 });
    await host.setViewportSize({ width: 1280, height: 650 }); await sleep(150); { const o = await overflow(host); expect(o <= 1, `Host 1280x650 ${o} px zu hoch`); } await host.setViewportSize({ width: 1440, height: 900 });
    await sleep(11500);
    let c = await chain();
    expect(c.out.includes(order[1]) && c.turn === order[2], 'Team 2 ist nach 10 Sekunden nicht ausgeschieden: ' + JSON.stringify({ out: c.out, turn: c.turn }));
    expect((await pageOf(order[1]).textContent('#playerBody')).includes('ausgeschieden'), 'ausgeschiedenes Team erfährt es nicht');
    await sleep(11500);
    c = await chain();
    expect(c.over && c.winner === order[0], 'erstes Team gewinnt nicht: ' + JSON.stringify({ over: c.over, winner: c.winner, out: c.out }));
    const winner = Object.values(W.teams).find(t => t.id === order[0]);
    expect(winner.score === 300, 'Punkte nicht vergeben: ' + winner.score);
    expect((await pageOf(order[0]).textContent('#playerBody')).includes('letzte Team') && (await pageOf(order[2]).textContent('#playerBody')).includes('gewinnt'), 'Handys zeigen das Ende nicht');
    expect(await screen.isVisible('.sc-win'), 'Beamer zeigt den Sieger nicht');
    await shot(screen, 'rh03-beamer-ende'); await shot(host, 'rh04-host-ende');
    await host.click('text=Zurück zum Board'); await sleep(700);
    expect(await host.isVisible('#hostBoard'), 'zurück zum Board klappt nicht');
  });
  await step('Freitext ohne Lösung: Host bewertet selbst, nichts auf dem Beamer', async () => {
    await host.click('button.qcell[aria-label="Schweiz 400 Punkte"]'); await sleep(1000);
    expect((await host.textContent('#hostQuestion')).includes('Keine Lösung hinterlegt') && !(await host.isVisible('#hostQuestion button:has-text("Lösung allen zeigen")')), 'Lösungsknopf trotz fehlender Lösung');
    await host.keyboard.press('l'); await sleep(500);
    expect(!(await screen.isVisible('.scr-solution')) && !(await host.evaluate(() => ui.solution)), 'leere Lösung landet auf dem Beamer');
    await host.click('text=Zurück zum Board'); await sleep(600);
  });
  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
