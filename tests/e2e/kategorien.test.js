// Kategoriefarbe und Kategoriebild: im Editor wählen, speichern, auf Board (Host und Beamer) und am Handy sehen.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Kategorien gestalten');
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage();
  const bg = (p, sel) => p.$eval(sel, el => { const s = getComputedStyle(el); return { bg: s.backgroundColor, img: s.backgroundImage, color: s.color }; });
  const set = () => Object.values(W.quizSets)[0];

  await step('Editor: Farbe aus der Palette, eigene Farbe und Foto', async () => {
    await host.goto(BASE + '/'); await sleep(500);
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500);
    await host.click('#builderLibrary .library-item >> nth=0 >> text=Bearbeiten'); await sleep(900);
    if (!(await host.isVisible('[data-cat-look="0"]'))) { await host.click('[data-cat-toggle="0"]'); await sleep(300); }
    expect(!(await host.isVisible('[data-cat-color="0:#ff9a4d"]')), 'Kategoriebild beim Laden nicht zugeklappt');
    await host.click('[data-cat-look="0"]'); await sleep(200);
    await host.click('[data-cat-color="0:#ff9a4d"]'); await sleep(300);
    expect((await bg(host, '.bp-col:nth-child(1) .bp-title')).bg === 'rgb(255, 154, 77)', 'Vorschau: Orange fehlt');
    await host.click('[data-cat-color="0:#1f2a44"]'); await sleep(300);
    expect((await bg(host, '.cat-sample')).color === 'rgb(255, 255, 255)', 'dunkle Farbe ohne weisse Schrift');
    /* Foto als Hintergrund für Kategorie 2 */
    await host.click('[data-cat-toggle="1"]'); await sleep(300); await host.click('[data-cat-look="1"]'); await sleep(200);
    const png = await (await host.request.get(BASE + '/__test/logo.png')).body();
    await host.setInputFiles('[data-cat-img="1"]', { name: 'berge.png', mimeType: 'image/png', buffer: png }); await sleep(900);
    expect((await bg(host, '.bp-col:nth-child(2) .bp-title')).img.includes('url('), 'Vorschau: Foto fehlt');
    /* eigene Farbe für Kategorie 3 */
    await host.click('[data-cat-toggle="2"]'); await sleep(300); await host.click('[data-cat-look="2"]'); await sleep(200);
    await host.$eval('[data-cat-custom="2"]', el => { el.value = '#12ab34'; el.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(300);
    await shot(host, 'k01-editor');
    await host.click('#saveQuiz'); await sleep(1200);
    const cats = set().categories;
    expect(cats[0].color === '#1f2a44' && /upload/.test(cats[1].image_url || '') && cats[2].color === '#12ab34' && !cats[3].color, 'gespeichert: ' + JSON.stringify(cats.map(c => [c.color, c.image_url])));
  });
  let screen, p1;
  await step('Board auf Host und Beamer, Chip bei der Frage', async () => {
    await host.click('#builderBack').catch(() => {}); await sleep(300);
    await host.goto(BASE + '/'); await sleep(500);
    await host.click('#createRoom'); await sleep(800);
    const code = (await host.textContent('#hostCode')).trim();
    [screen] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]); await screen.setViewportSize({ width: 1920, height: 1080 });
    const pc = await browser.newContext({ ...devices['iPhone 13'] }); await W.attachContext(pc, { name: 'p1' }); p1 = await pc.newPage();
    await p1.goto(BASE + '/' + code); await sleep(400); await p1.fill('#teamName', 'Quizzards'); await p1.click('#joinRoom'); await sleep(700);
    await host.click('text=Dieses Quiz spielen'); await sleep(1200);
    const h1 = await bg(host, '#hostBoard .category-col:nth-child(1) .category-title'), h2 = await bg(host, '#hostBoard .category-col:nth-child(2) .category-title');
    expect(h1.bg === 'rgb(31, 42, 68)' && h1.color === 'rgb(255, 255, 255)', 'Host: Nachtblau mit weisser Schrift fehlt ' + JSON.stringify(h1));
    expect(h2.img.includes('url(') && h2.img.includes('gradient'), 'Host: Foto mit Verlauf fehlt');
    const s4 = await bg(screen, '.category-col:nth-child(4) .category-title');
    expect(s4.bg === 'rgb(143, 182, 255)' || s4.bg.startsWith('rgb('), 'Beamer: Standardfarbe fehlt');
    expect((await bg(screen, '.category-col:nth-child(3) .category-title')).bg === 'rgb(18, 171, 52)', 'Beamer: eigene Farbe fehlt');
    await shot(screen, 'k02-beamer-board');
    await host.click('#hostBoard .category-col:nth-child(1) button.qcell >> nth=0'); await sleep(1200);
    const chip = await bg(screen, '.catchip');
    expect(chip.bg === 'rgb(31, 42, 68)' && chip.color === 'rgb(255, 255, 255)', 'Beamer: Kategoriefarbe im Chip fehlt ' + JSON.stringify(chip));
    expect(await p1.evaluate(() => activeCategory?.color) === '#1f2a44', 'Handy kennt die Farbe nicht');
  });
  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
