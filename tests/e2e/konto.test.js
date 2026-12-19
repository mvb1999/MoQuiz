// Profilmenü und «Passwort ändern»: Prüfung des aktuellen Passworts, Fehler unter dem Feld, Bestätigung.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Konto und Passwort');
  const ctx = await browser.newContext({ ...devices['iPhone 13'], hasTouch: true });
  await W.attachContext(ctx, { user: true, name: 'konto' });
  /* Edge Function change-password nachbilden: aktuelles Passwort ist «geheim123» */
  const calls = [];
  await ctx.route('**/functions/v1/change-password', r => {
    const b = r.request().postDataJSON(); calls.push({ auth: r.request().headers().authorization, ...b });
    if (b.current !== 'geheim123') return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Das aktuelle Passwort stimmt nicht.', field: 'current' }) });
    r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  });
  const p = await ctx.newPage();
  const err = id => p.textContent('#' + id + 'Err');

  await step('Menü: Tippen öffnet, Auswahl schliesst', async () => {
    await p.goto(BASE + '/'); await sleep(600);
    await p.tap('#profileButton'); await sleep(150);
    expect(await p.isVisible('#profileMenu') && await p.getAttribute('#profileButton', 'aria-expanded') === 'true', 'Menü öffnet nicht');
    const m = await p.$eval('#profileMenu', el => { const r = el.getBoundingClientRect(), b = document.getElementById('profileButton').getBoundingClientRect(); return { right: Math.round(innerWidth - r.right), below: Math.round(r.top - b.bottom), rb: Math.round(innerWidth - b.right) }; });
    expect(m.below >= 0 && m.below <= 8 && Math.abs(m.right - m.rb) <= 1, 'Menü nicht rechtsbündig unter dem Profilbild: ' + JSON.stringify(m));
    await shot(p, 'k01-menu');
    await p.tap('#openPassword'); await sleep(250);
    expect(!(await p.isVisible('#profileMenu')) && await p.isVisible('#pwModal'), 'Dialog öffnet nicht oder Menü bleibt offen');
  });
  await step('Fehler direkt unter dem betroffenen Feld', async () => {
    await p.fill('#pwCurrent', 'geheim123'); await p.fill('#pwNew', 'kurz'); await p.fill('#pwNew2', 'kurz'); await p.click('#pwSave'); await sleep(200);
    expect((await err('pwNew')).includes('6 bis 72') && !(await err('pwCurrent')) && calls.length === 0, 'Regel nicht geprüft: ' + await err('pwNew'));
    await p.fill('#pwNew', 'neuesPasswort'); await p.fill('#pwNew2', 'neuesPasswor'); await p.click('#pwSave'); await sleep(200);
    expect((await err('pwNew2')).includes('stimmen nicht') && !(await err('pwNew')) && calls.length === 0, 'Wiederholung nicht geprüft');
    await p.fill('#pwCurrent', 'falsch'); await p.fill('#pwNew2', 'neuesPasswort'); await p.click('#pwSave'); await sleep(400);
    expect((await err('pwCurrent')).includes('stimmt nicht') && await p.isVisible('#pwModal'), 'falsches aktuelles Passwort nicht gemeldet');
    expect(calls.length === 1 && calls[0].auth === 'Bearer test-token' && calls[0].password === 'neuesPasswort', 'Anfrage an den Server: ' + JSON.stringify(calls));
    await shot(p, 'k02-fehler');
  });
  await step('Erfolg: Dialog schliesst, «Passwort geändert», bleibt angemeldet', async () => {
    await p.fill('#pwCurrent', 'geheim123'); await p.click('#pwSave'); await sleep(500);
    expect(!(await p.isVisible('#pwModal')) && (await p.textContent('#toast')).includes('Passwort geändert'), 'kein Erfolg');
    expect(await p.$eval('#profileAvatar', el => el.classList.contains('is-signed')), 'nicht mehr angemeldet');
  });
  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
