// Kompassfrage: Teams richten das Handy nach einer Himmelsrichtung oder zu einem Ort aus.
// Handy 1 hat einen (simulierten) Kompass, Handy 2 keinen und tippt die Richtung auf der Windrose an.
// Der Host spielt in Biel; die Richtung nach Rom rechnet MOQUIZ von dort aus.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect, reveal } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Kompass');
  const phone = devices['iPhone 13'];
  const errors = [];
  const team = part => Object.values(W.teams).find(t => t.name.includes(part));

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['geolocation'], geolocation: { latitude: 47.1368, longitude: 7.2468 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const players = [];
  for (const name of ['p1', 'p2']) { const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name }); players.push(await ctx.newPage()); }
  const [p1, p2] = players;
  /* Handy 1 gibt den Sensor frei (wie ein iPhone nach «Erlauben»), Handy 2 lehnt ab */
  await p1.addInitScript(() => { DeviceOrientationEvent.requestPermission = async () => 'granted'; });
  await p2.addInitScript(() => { DeviceOrientationEvent.requestPermission = async () => 'denied'; });
  for (const p of [host, p1, p2]) p.on('pageerror', e => errors.push(e.message));
  /* Kompass simulieren: Android-artige absolute Ausrichtung, alpha zählt gegen den Uhrzeigersinn */
  const point = (p, heading) => p.evaluate(h => { for (let i = 0; i < 8; i++) window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: (360 - h) % 360, beta: 2, gamma: 1, absolute: true })); }, heading);
  const tapRose = async (p, deg) => {
    const b = await p.locator('#compassPick').boundingBox(), r = b.width * 0.38, a = deg * Math.PI / 180;
    await p.mouse.click(b.x + b.width / 2 + Math.sin(a) * r, b.y + b.height / 2 - Math.cos(a) * r);
  };

  await step('Editor: Himmelsrichtung und Ort, speichern', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(600);
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Kompass');
    await host.click('[data-format="0:0:compass"]'); await sleep(200);
    expect((await host.textContent('.question-editor[data-open="0:0"]')).includes('Himmelsrichtung'), 'keine Zielwahl');
    await host.fill('[data-q="0:0:prompt"]', 'Wo liegt Osten?');
    await host.click('[data-compass-dir="0:0:O"]'); await sleep(200);
    await host.click('.question-editor[data-open="0:1"] summary'); await sleep(300);
    await host.click('[data-format="0:1:compass"]'); await sleep(200);
    await host.click('[data-compass-mode="0:1:place"]'); await sleep(300);
    await host.fill('[data-q="0:1:prompt"]', 'In welcher Richtung liegt Rom?');
    await host.fill('[data-pincoords="0:1"]', '41.9028, 12.4964'); await sleep(200);
    await host.fill('[data-q="0:1:pinLabel"]', 'Rom');
    await shot(host, 'kp01-editor', true);
    await host.click('#saveQuiz'); await sleep(1200);
    expect(!(await host.textContent('#builderError')).trim(), 'Fehler: ' + await host.textContent('#builderError'));
    const qs = JSON.parse(W.log.filter(l => l[0] === 'save').pop()[1])[0].questions;
    expect(qs[0].prompt.endsWith('[Kompass]') && qs[0].correct_answer === 'O', 'Frage 1: ' + JSON.stringify(qs[0]));
    expect(qs[1].prompt.endsWith('[Kompass: Europa]') && qs[1].correct_answer.startsWith('41.9028, 12.4964') && qs[1].correct_answer.includes('Rom'), 'Frage 2: ' + JSON.stringify(qs[1]));
  });
  await step('Wieder öffnen: Kompass mit Ort bleibt erhalten', async () => {
    await host.click('.library-item:has-text("Kompass") >> text=Bearbeiten'); await sleep(600);
    await host.click('.question-editor[data-open="0:1"] summary'); await sleep(300);
    expect(await host.getAttribute('[data-format="0:1:compass"]', 'aria-pressed') === 'true' && await host.getAttribute('[data-compass-mode="0:1:place"]', 'aria-pressed') === 'true', 'Format oder Ziel nicht geladen');
    await host.click('#editorCancel'); await sleep(300);
  });

  let screen;
  await step('Spiel: Handy mit Kompass, Handy ohne Kompass mit Windrose', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    const code = (await host.textContent('#hostCode')).trim();
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; screen.on('pageerror', e => errors.push(e.message));
    await screen.setViewportSize({ width: 1600, height: 900 }); await sleep(600);
    for (const [p, name] of [[p1, 'Die Quizzards'], [p2, 'Team Fondue']]) { await p.goto(BASE + '/' + code); await p.fill('#teamName', name); await p.click('#joinRoom'); await sleep(500); }
    await host.click('.quiz-row:has-text("Kompass") >> button'); await sleep(1000);
    await host.click('button.qcell >> nth=0'); await sleep(800);
    for (const p of [p1, p2]) if (await p.isVisible('#angleAllow')) await p.click('#angleAllow');
    await sleep(300);
    await point(p1, 80); await sleep(300); await point(p1, 84); await sleep(300);
    expect(await p1.isVisible('#compassSubmit') && (await p1.textContent('#playerBody')).includes('Kompass bereit'), 'Handy 1 ohne Kompass-Ansicht: ' + (await p1.textContent('#playerBody')).slice(0, 200) + ' | ' + await p1.evaluate(() => JSON.stringify({ ...tilt, samples: tilt.samples.length, heads: tilt.heads.length })));
    await sleep(2600);
    expect(await p2.isVisible('#compassPick'), 'Handy 2 zeigt keine Windrose');
    await shot(p1, 'kp02-handy-kompass', true); await shot(p2, 'kp02-handy-windrose', true); await shot(screen, 'kp02-beamer');
    await p1.click('#compassSubmit'); await sleep(500);
    await tapRose(p2, 120); await sleep(200); await p2.click('#compassSubmit'); await sleep(900);
    const a1 = W.submissions ? null : null;
    expect((await p1.textContent('#playerBody')).includes('84°'), 'Handy 1: Richtung nicht abgegeben: ' + (await p1.textContent('#playerBody')).slice(0, 120));
  });
  await step('Auswertung: kleinste Abweichung gewinnt, Windrose auf dem Beamer', async () => {
    await reveal(host); await sleep(700);
    const t = await host.textContent('#hostQuestion');
    expect(t.includes('Am nächsten, 6° daneben'), 'Vorschlag für Handy 1 fehlt: ' + t.slice(0, 400));
    expect(/30(,\d)?° daneben/.test(t), 'Abweichung Handy 2 fehlt');
    await host.click('text=Lösung allen zeigen'); await sleep(800);
    expect(await screen.isVisible('.compass-rose') && (await screen.textContent('#screenBody')).includes('Osten'), 'Beamer zeigt Windrose oder Lösung nicht');
    expect(await screen.locator('.cr-ray').count() === 2 && await screen.locator('.cr-target').count() === 1, 'Pfeile fehlen');
    expect((await p1.textContent('#playerBody')).includes('6° daneben'), 'Handy zeigt die Abweichung nicht');
    await shot(screen, 'kp03-beamer-aufloesung');
    await host.click('text=/Vorschläge übernehmen/'); await sleep(800);
    expect(team('Quizzards').score === 100 && team('Fondue').score === 0, 'Punkte: ' + team('Quizzards').score + ' / ' + team('Fondue').score);
    await host.click('text=Zurück zum Board'); await sleep(300); if (await host.isVisible('#dlgOk')) await host.click('#dlgOk'); await sleep(700);
  });
  await step('Ort: Richtung nach Rom vom Standort des Hosts (Biel) aus', async () => {
    await host.click('button.qcell >> nth=1'); await sleep(1500);
    expect((await host.textContent('#hostQuestion')).includes('Spielort: Standort dieses Geräts'), 'Spielort nicht ermittelt: ' + (await host.textContent('#hostQuestion')).slice(0, 300));
    await point(p1, 140); await sleep(400); await p1.click('#compassSubmit'); await sleep(400);
    await tapRose(p2, 270); await sleep(200); await p2.click('#compassSubmit'); await sleep(900);
    await reveal(host); await sleep(700);
    await host.click('text=Lösung allen zeigen'); await sleep(800);
    const sol = await screen.textContent('.scr-solution');
    const m = sol.match(/(\d+(?:[.,]\d)?)°/); const deg = m ? parseFloat(m[1].replace(',', '.')) : null;
    expect(sol.includes('Rom') && deg > 140 && deg < 155, 'Richtung nach Rom: ' + sol);
    expect((await host.textContent('#hostQuestion')).includes('Am nächsten'), 'kein Vorschlag');
    await shot(screen, 'kp04-beamer-rom'); await shot(host, 'kp04-host-rom', true);
  });
  await step('Ohne Standort: Spielort auf der Karte wählen', async () => {
    await host.evaluate(() => setUi({ venue: null })); await sleep(500);
    expect(await host.isVisible('text=Auf der Karte wählen'), 'kein Knopf für die Karte');
    await host.click('text=Auf der Karte wählen'); await sleep(600);
    const b = await host.locator('#venueSvg').boundingBox();
    await host.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.4); await sleep(300);
    await host.click('#venueOk'); await sleep(600);
    expect((await host.textContent('#hostQuestion')).includes('auf der Karte gewählt'), 'Spielort nicht übernommen');
  });
  await step('Keine Fehler in der Konsole', async () => { expect(!errors.length, errors.join(' | ')); });
  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
