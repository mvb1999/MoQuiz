// Schätzfrage mit Bild: «Wie teuer ist dieser Schuh?» Beamer, Host und Handy zeigen das Bild, die Teams schätzen.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Schätzfrage mit Bild');
  const phone = devices['iPhone 13'];
  const errors = [];
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const pCtx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(pCtx, { name: 'p1' });
  const p1 = await pCtx.newPage();
  for (const p of [host, p1]) p.on('pageerror', e => errors.push(e.message));

  await step('Editor: Schätzfrage bietet ein Bild an, speichern', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(600);
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Schuhe');
    await host.click('[data-format="0:0:estimate"]'); await sleep(200);
    expect(await host.isVisible('[data-img="0:0"]') || await host.locator('[data-img="0:0"]').count() === 1, 'kein Bild bei der Schätzfrage');
    const png = await (await host.request.get(BASE + '/__test/logo.png')).body();
    await host.setInputFiles('[data-img="0:0"]', { name: 'schuh.png', mimeType: 'image/png', buffer: png }); await sleep(600);
    await host.fill('[data-q="0:0:prompt"]', 'Wie teuer ist dieser Schuh?');
    await host.fill('[data-q="0:0:correct_answer"]', '180');
    await host.fill('[data-q="0:0:unit"]', 'CHF');
    await shot(host, 'sb01-editor', true);
    await host.click('#saveQuiz'); await sleep(1200);
    const q = JSON.parse(W.log.filter(l => l[0] === 'save').pop()[1])[0].questions[0];
    expect(q.image_url && q.image_url.includes('/__test/upload/'), 'Bild nicht gespeichert: ' + q.image_url);
    expect(q.correct_answer === '180' && /Schuh/.test(q.prompt), 'Frage falsch gespeichert: ' + JSON.stringify(q));
  });
  await step('Wieder öffnen: Format bleibt Schätzfrage mit Bild', async () => {
    await host.click('.library-item:has-text("Schuhe") >> text=Bearbeiten'); await sleep(600);
    await host.click('.question-editor summary'); await sleep(500);
    expect(await host.getAttribute('[data-format="0:0:estimate"]', 'aria-pressed') === 'true', 'Format nicht Schätzfrage');
    expect(await host.locator('.question-editor img').count() > 0, 'Bild fehlt im Editor');
    await host.click('#editorCancel'); await sleep(300);
  });
  let screen;
  await step('Spielen: Beamer, Host und Handy zeigen das Bild', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    const code = (await host.textContent('#hostCode')).trim();
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; screen.on('pageerror', e => errors.push(e.message));
    await screen.setViewportSize({ width: 1600, height: 900 }); await sleep(600);
    await p1.goto(BASE + '/' + code); await p1.fill('#teamName', 'Die Quizzards'); await p1.click('#joinRoom'); await sleep(600);
    await host.click('.quiz-row:has-text("Schuhe") >> button'); await sleep(1000);
    await host.click('button.qcell >> nth=0'); await sleep(1200);
    expect(await screen.isVisible('.question-image'), 'Beamer ohne Bild');
    expect(await host.isVisible('#hostQuestion .question-image'), 'Host ohne Bild');
    expect(await p1.isVisible('.player-question-image'), 'Handy ohne Bild');
    expect((await p1.textContent('#playerBody')).includes('CHF') && await p1.isVisible('#playerAnswer'), 'Schätzfeld fehlt');
    await shot(screen, 'sb02-beamer'); await shot(p1, 'sb02-handy', true);
  });
  await step('Keine Fehler in der Konsole', async () => { expect(!errors.length, errors.join(' | ')); });
  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
