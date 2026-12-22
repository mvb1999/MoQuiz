// Beamer: Gibt ein Team eine Antwort ab, darf der Bildschirm nicht neu aufgebaut werden
// (Bilder, Teambilder und Animationen bleiben stehen, nur der Zähler ändert sich).
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Beamer ohne Flackern');
  const phone = devices['iPhone 13'];
  const errors = [];
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const players = [];
  for (const name of ['p1', 'p2']) { const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name }); players.push(await ctx.newPage()); }
  const [p1, p2] = players;
  for (const p of [host, ...players]) p.on('pageerror', e => errors.push(e.message));
  let screen;
  await step('Raum, Beamer, zwei Teams, Frage «Alle antworten»', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    const code = (await host.textContent('#hostCode')).trim();
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; screen.on('pageerror', e => errors.push(e.message));
    await screen.setViewportSize({ width: 1600, height: 900 }); await sleep(600);
    for (const [p, name] of [[p1, 'Die Quizzards'], [p2, 'Team Fondue']]) { await p.goto(BASE + '/' + code); await p.fill('#teamName', name); await p.click('#joinRoom'); await sleep(500); }
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
    await host.click('button.qcell[aria-label="Geografie 100 Punkte"]'); await sleep(1200);
  });
  await step('Abgabe: Knoten auf dem Beamer bleiben dieselben', async () => {
    await screen.evaluate(() => {
      window.__marks = [...document.querySelectorAll('#screenBody *')];
      window.__marks.forEach(n => n.__keep = 1);
      window.__removed = 0;
      new MutationObserver(ms => ms.forEach(m => m.removedNodes.forEach(n => { if (n.nodeType === 1) window.__removed++; }))).observe(document.getElementById('screenBody'), { childList: true, subtree: true });
    });
    const before = await screen.textContent('#screenBody');
    await p1.fill('#playerAnswer', 'Biel'); await p1.click('#submitAnswer'); await sleep(1500);
    const r = await screen.evaluate(() => ({ kept: window.__marks.filter(n => n.isConnected).length, total: window.__marks.length, removed: window.__removed,
      text: document.getElementById('screenBody').textContent }));
    expect(r.text !== before, 'Beamer zeigt die Abgabe nicht');
    expect(r.kept >= r.total - 2, `Beamer neu aufgebaut: ${r.kept} von ${r.total} Elementen behalten, ${r.removed} entfernt`);
  });
  await step('Keine Fehler in der Konsole', async () => { expect(!errors.length, errors.join(' | ')); });
  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
