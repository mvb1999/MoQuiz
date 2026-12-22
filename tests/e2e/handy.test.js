// Handy und Zugänglichkeit: Häkchen nach der Abgabe, Färbung nach der Bewertung, Zeitbalken, keine
// Nebenlinks während der Frage, Ansage für Screenreader, Fokus in Dialogen, Startseite über QR-Code und
// die Steuerung aufs Handy mit allen fünf Board-Spalten.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Handy und Zugänglichkeit');
  const team = part => Object.values(W.teams).find(t => t.name.includes(part));

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage();
  const phone = devices['iPhone 13'];
  const mk = async name => { const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name }); return ctx.newPage(); };
  const p1 = await mk('p1'), p2 = await mk('p2');
  let code;

  await step('Startseite über den QR-Code: «Quiz hosten» tritt zurück', async () => {
    await host.goto(BASE + '/'); await sleep(400); await host.click('#createRoom'); await sleep(800);
    code = (await host.textContent('#hostCode')).trim();
    await p1.goto(BASE + '/' + code); await sleep(500);
    const bg = await p1.$eval('#createRoom', b => getComputedStyle(b).backgroundColor);
    expect(bg === 'rgba(0, 0, 0, 0)', '«Quiz hosten» noch gelb: ' + bg);
    await shot(p1, 'h01-start-mit-code');
    for (const [p, n] of [[p1, 'Die Quizzards'], [p2, 'Team Fondue']]) { if (p === p2) await p.goto(BASE + '/' + code); await sleep(300); await p.fill('#teamName', n); await p.click('#joinRoom'); await sleep(600); }
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
  });
  await step('Frage: Zeitbalken oben, keine Nebenlinks, Ansage für Screenreader', async () => {
    expect(await p1.isVisible('#leavePlayer') && !(await p1.isVisible('#addPhone')), 'Board: «Raum verlassen» fehlt oder «Weiteres Handy» noch sichtbar');
    await host.click('button.qcell[aria-label="Geografie 100 Punkte"]'); await sleep(1300);
    expect(await p1.isVisible('.ph-time') && !(await p1.isVisible('#addPhone')) && !(await p1.isVisible('#leavePlayer')), 'Zeitbalken fehlt oder Nebenlinks sichtbar');
    expect(await p1.isVisible('#playerBody .ph-timer [data-timer]'), 'Handy zeigt die Restzeit nicht');
    expect((await p1.textContent('#playerLive')).startsWith('Neue Frage'), 'keine Ansage: ' + await p1.textContent('#playerLive'));
  });
  await step('Nach der Abgabe ein Häkchen, nach der Bewertung grün oder orange', async () => {
    await p1.fill('#playerAnswer', 'Biel'); await p1.click('#submitAnswer'); await sleep(700);
    expect(await p1.isVisible('.submitted .rcv[aria-label^="Antwort angekommen"]'), 'kein Häkchen nach der Abgabe');
    await shot(p1, 'h02-abgegeben');
    await p2.fill('#playerAnswer', 'Genf'); await p2.click('#submitAnswer'); await sleep(1200);
    await host.click('#hostQuestion .submission:has-text("Quizzards") [aria-label^="Richtig"]'); await sleep(600);
    await host.click('#hostQuestion .submission:has-text("Fondue") [aria-label="Keine Punkte"]'); await sleep(900);
    expect(await p1.isVisible('.submitted.is-good .rcv.is-good'), 'richtig nicht grün');
    expect(await p2.isVisible('.submitted.is-bad .rcv.is-bad'), 'falsch nicht orange');
    expect(!/Punkte|\+100|−100/.test(await p1.textContent('#playerBody')), 'Handy zeigt Punkte');
    await shot(p1, 'h03-richtig'); await shot(p2, 'h04-falsch');
    await host.click('text=Zurück zum Board'); await sleep(800);
  });
  await step('Teamwahl-Dialog: Fokus springt hinein und bleibt beim Tabben drin', async () => {
    await host.click('button.qcell[aria-label="Film & Serien 100 Punkte"]'); await sleep(400);
    expect(await host.evaluate(() => document.getElementById('teamModal').contains(document.activeElement)), 'Fokus nicht im Dialog');
    for (let i = 0; i < 5; i++) await host.keyboard.press('Tab');
    expect(await host.evaluate(() => document.getElementById('teamModal').contains(document.activeElement)), 'Fokus verlässt den Dialog');
    await host.keyboard.press('Escape'); await sleep(300);
  });
  await step('Steuerung aufs Handy: alle fünf Spalten, Aktionsleiste unten sichtbar', async () => {
    const link = await host.evaluate(() => controlLink());
    const cCtx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(cCtx, { user: true, name: 'ctl' });
    const c = await cCtx.newPage(); await c.goto(link); await sleep(1300);
    const cols = await c.$$eval('#hostBoard .category-title', els => els.map(e => { const r = e.getBoundingClientRect(); return r.right <= innerWidth + 1 && r.left >= -1; }));
    expect(cols.length === 5 && cols.every(Boolean), 'Spalten nicht alle sichtbar: ' + JSON.stringify(cols));
    await shot(c, 'h05-steuerung-board');
    await c.click('button.qcell[aria-label="Geografie 200 Punkte"]'); await sleep(1000);
    const bar = await c.$eval('#hostQuestion .question-controls', e => { const r = e.getBoundingClientRect(); return r.bottom <= innerHeight + 1; });
    expect(bar, 'Aktionsleiste nicht im Bild');
    await shot(c, 'h06-steuerung-frage');
    await cCtx.close();
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
