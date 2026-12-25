// Quiz teilen per Link: Besitzer erstellt den Link, Empfängerin sieht eine Vorschau ohne Lösungen,
// meldet sich an und übernimmt eine eigene Kopie; zurückgezogene Links funktionieren nicht mehr.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Quiz teilen');
  const errors = [];
  const ownCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await W.attachContext(ownCtx, { user: true, name: 'besitzer' });
  await ownCtx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const own = await ownCtx.newPage(); own.on('pageerror', e => errors.push(e.message));
  const recCtx = await browser.newContext({ ...devices['iPhone 13'] });
  await W.attachContext(recCtx, { name: 'empfaengerin' });
  const rec = await recCtx.newPage(); rec.on('pageerror', e => errors.push(e.message));
  const original = W.quizSets.quiz1;
  let link;

  await step('Besitzer: «Teilen» im Menü erstellt einen Link', async () => {
    await own.goto(BASE + '/'); await sleep(500);
    await own.click('#profileButton'); await own.click('#openBuilder'); await sleep(600);
    const item = own.locator('.library-item', { hasText: original.title });
    await item.locator('.lib-more').click(); await sleep(150);
    await item.locator('text=Teilen').click(); await sleep(600);
    link = await own.inputValue('#shareLink');
    expect(/\/teilen\/[0-9a-f]{24}$/.test(link) && link.startsWith(BASE), 'Link: ' + link);
    expect((await own.textContent('#shareModal')).includes('alle Fragen und Lösungen'), 'Hinweis auf Lösungen fehlt');
    await own.click('#shareCopy'); await sleep(300);
    expect(await own.evaluate(() => navigator.clipboard.readText()) === link, 'Link nicht kopiert');
    await shot(own, 'te01-besitzer');
    await own.click('#shareClose'); await sleep(200);
    /* Zweites Öffnen liefert denselben Link */
    await item.locator('.lib-more').click(); await item.locator('text=Teilen').click(); await sleep(500);
    expect(await own.inputValue('#shareLink') === link, 'zweites Teilen erzeugt einen neuen Link');
    await own.click('#shareClose');
  });
  await step('Empfängerin: Vorschau ohne Fragen und Lösungen', async () => {
    await rec.goto(link); await sleep(1000);
    expect(new URL(rec.url()).pathname === '/', 'Schlüssel bleibt in der Adresszeile');
    const t = await rec.textContent('#shareModal');
    const nQ = original.categories.reduce((n, c) => n + c.questions.length, 0);
    expect(t.includes('«' + original.title + '»') && t.includes(original.categories.length + ' Kategorien') && t.includes(nQ + ' Fragen'), 'Vorschau: ' + t.slice(0, 300));
    expect(original.categories.every(c => t.includes(c.title)), 'Kategorien fehlen');
    const someAnswer = original.categories.flatMap(c => c.questions).map(q => q.correct_answer).find(a => a && a.length > 4);
    expect(!(await rec.content()).includes(someAnswer), 'Lösung in der Vorschau: ' + someAnswer);
    expect(t.includes('meldest du dich an'), 'Hinweis auf Anmeldung fehlt');
    await shot(rec, 'te02-vorschau');
  });
  await step('Übernehmen verlangt die Anmeldung und legt danach eine eigene Kopie an', async () => {
    await rec.click('#shareImport'); await sleep(400);
    expect(await rec.isVisible('#authModal') || await rec.isVisible('#authUsername'), 'Anmeldung erscheint nicht');
    await rec.fill('#authUsername', 'gast'); await rec.fill('#authPassword', 'geheim123'); await rec.click('#authLogin'); await sleep(1500);
    const copies = Object.values(W.quizSets).filter(s => s.owner === 'u9');
    expect(copies.length === 1 && copies[0].title === original.title && copies[0].id !== original.id, 'Kopie: ' + JSON.stringify(copies.map(c => [c.id, c.title])));
    const strip = s => JSON.stringify(s.categories.map(c => [c.title, c.color, c.questions.map(q => [q.prompt, q.correct_answer, q.image_url, q.question_type, q.points])]));
    expect(strip(copies[0]) === strip(original), 'Kopie weicht vom Original ab');
    expect(await rec.isVisible('#builder') && (await rec.textContent('#builderLibrary')).includes(original.title), 'Empfängerin sieht die Kopie nicht in ihren Quizzen');
    expect((await rec.textContent('body')).includes('liegt jetzt in deinen Quizzen'), 'Bestätigung fehlt');
    await shot(rec, 'te03-uebernommen');
  });
  await step('Besitzer erkennt das eigene Quiz in der Vorschau', async () => {
    await own.goto(link); await sleep(900);
    expect((await own.textContent('#shareModal')).includes('dein eigenes Quiz') && (await own.textContent('#shareImport')) === 'Kopie anlegen', 'eigenes Quiz nicht erkannt');
    await own.click('#shareClose');
  });
  await step('Zurückgezogener Link: Fehlermeldung, Kopie bleibt', async () => {
    await own.click('#profileButton'); await own.click('#openBuilder'); await sleep(600);
    const item = own.locator('.library-item', { hasText: original.title });
    await item.locator('.lib-more').click(); await item.locator('text=Teilen').click(); await sleep(500);
    await own.click('#shareRevoke'); await sleep(900);
    expect(!original.share_token, 'Link nicht zurückgezogen');
    const p2 = await recCtx.newPage(); await p2.goto(link); await sleep(900);
    expect((await p2.textContent('#shareModal')).includes('ungültig oder wurde zurückgezogen') && !(await p2.isVisible('#shareImport')), 'Zurückgezogener Link nicht erkannt');
    expect(Object.values(W.quizSets).filter(s => s.owner === 'u9').length === 1, 'Kopie verschwunden');
    await shot(p2, 'te04-zurueckgezogen');
    await p2.goto(BASE + '/teilen/zu-kurz'); await sleep(600);
    expect(await p2.isVisible('#home'), 'unvollständiger Link bricht die Startseite');
  });
  await step('Keine Fehler in der Konsole', async () => { expect(!errors.length, errors.join(' | ')); });
  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
