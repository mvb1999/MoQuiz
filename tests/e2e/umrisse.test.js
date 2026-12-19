// Umrisse: Land im Editor suchen, speichern, Beamer und Handy zeigen den Umriss als Bildfrage.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Umrisse');
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage();

  await step('Editor: Land suchen und wählen', async () => {
    await host.goto(BASE + '/'); await sleep(500);
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500); await host.click('#newQuiz'); await sleep(500);
    await host.fill('#quizTitle', 'Länder');
    await host.click('[data-format="0:0:outline"]'); await sleep(300);
    await host.fill('[data-outline-search="0:0"]', 'schwe'); await sleep(600);
    const hits = await host.$$eval('[data-outline-results="0:0"] .outline-hit', els => els.map(e => e.textContent.trim()));
    expect(hits.includes('Schweiz') && hits.includes('Schweden'), 'Suche: ' + JSON.stringify(hits));
    await host.fill('[data-outline-search="0:0"]', 'vereinigte staaten'); await sleep(500);
    expect((await host.textContent('[data-outline-results="0:0"]')).includes('USA'), 'Suche über Amtsnamen findet USA nicht');
    await host.fill('[data-outline-search="0:0"]', 'schweiz'); await sleep(500);
    await host.press('[data-outline-search="0:0"]', 'Enter'); await sleep(500);
    expect(await host.inputValue('[data-q="0:0:correct_answer"]') === 'Schweiz' && await host.isVisible('.outline-chosen img[src="/umrisse/che.svg"]'), 'Land nicht übernommen');
    await host.fill('[data-q="0:0:imageText"]', 'Tipp: Alpenland'); await sleep(200);
    await shot(host, 'u01-editor');
    await host.click('#saveQuiz'); await sleep(900);
    const q = Object.values(W.quizSets).find(s => s.title === 'Länder').categories[0].questions[0];
    expect(/\/umrisse\/che\.svg$/.test(q.image_url) && q.correct_answer === 'Schweiz' && q.prompt === '[Bildtext: Tipp: Alpenland]\nWelches Land ist das?', 'gespeichert: ' + JSON.stringify(q));
    const r = await host.request.get(BASE + '/umrisse/che.svg');
    expect(r.ok() && (await r.text()).includes('<path'), 'Umrissdatei fehlt');
  });
  await step('Neu geöffnet bleibt es eine Umrissfrage', async () => {
    await host.click('#builderBack'); await sleep(300); await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500);
    await host.click('#builderLibrary .library-item:has-text("Länder") >> text=Bearbeiten'); await sleep(800);
    if (!(await host.isVisible('[data-format="0:0:outline"]'))) { await host.click('.question-editor[data-open="0:0"] summary').catch(() => {}); await sleep(300); }
    expect(await host.getAttribute('[data-format="0:0:outline"]', 'aria-pressed') === 'true', 'Format nicht erkannt');
  });
  await step('Spiel: Beamer und Handy zeigen Umriss mit Bildtext, Frage ohne Marker', async () => {
    expect(await host.inputValue('[data-q="0:0:imageText"]') === 'Tipp: Alpenland' && await host.inputValue('[data-q="0:0:prompt"]') === 'Welches Land ist das?', 'Editor lädt Bildtext nicht');
    await host.goto(BASE + '/'); await sleep(600); await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500);
    await host.click('#builderLibrary .library-item:has-text("Länder") >> text=Spielen'); await sleep(1200);
    const code = (await host.textContent('#hostCode')).trim();
    const [screen] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]); await screen.setViewportSize({ width: 1920, height: 1080 });
    const pc = await browser.newContext({ ...devices['iPhone 13'] }); await W.attachContext(pc, { name: 'p1' }); const p1 = await pc.newPage();
    await p1.goto(BASE + '/' + code); await sleep(400); await p1.fill('#teamName', 'Quizzards'); await p1.click('#joinRoom'); await sleep(700);
    if (await host.isVisible('text=Dieses Quiz spielen')) { await host.click('text=Dieses Quiz spielen'); await sleep(1000); }
    await host.click('#hostBoard button.qcell >> nth=0'); await sleep(1200);
    expect(await screen.isVisible('.question-image[src$="/umrisse/che.svg"]') && (await screen.textContent('.img-caption')).includes('Alpenland'), 'Beamer: Umriss oder Bildtext fehlt');
    expect(!(await screen.textContent('.scr-q')).includes('[Bildtext'), 'Beamer zeigt den Marker');
    expect((await p1.textContent('.img-caption')).includes('Alpenland') && !(await p1.textContent('#playerBody')).includes('[Bildtext'), 'Handy: Bildtext fehlt oder Marker sichtbar');
    await shot(screen, 'u02-beamer'); await shot(p1, 'u03-handy');
  });
  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
