// Wer auf diesem Gerät einen eigenen Raum leitet und einen fremden Raumcode öffnet, spielt mit statt in der Steuerung
// zu landen. Der eigene Raum bleibt gemerkt und lässt sich über «Zur Steuerung» wieder öffnen.
const { chromium } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Host spielt anderswo mit');
  const errors = [];
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await W.attachContext(ctxA, { user: true, name: 'hostA' });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await W.attachContext(ctxB, { user: true, name: 'hostB' });
  const a = await ctxA.newPage(), b = await ctxB.newPage();
  for (const p of [a, b]) p.on('pageerror', e => errors.push(e.message));
  let codeA, codeB;

  await step('Zwei angemeldete Hosts eröffnen je einen Raum', async () => {
    for (const p of [a, b]) { await p.goto(BASE + '/'); await sleep(400); await p.click('#createRoom'); await sleep(800); }
    codeA = (await a.textContent('#hostCode')).trim(); codeB = (await b.textContent('#hostCode')).trim();
    expect(codeA.length === 4 && codeB.length === 4 && codeA !== codeB, 'Codes: ' + codeA + ' ' + codeB);
  });
  await step('Ohne Code und mit dem eigenen Code bleibt das Gerät in der Steuerung', async () => {
    await a.goto(BASE + '/'); await sleep(1000);
    expect(await a.isVisible('#host') && (await a.textContent('#hostCode')).trim() === codeA, 'ohne Code nicht zurück in der Steuerung');
    await a.goto(BASE + '/' + codeA); await sleep(1000);
    expect(await a.isVisible('#host'), 'eigener Code führt nicht in die Steuerung');
  });
  await step('Fremder Code: Mitspielen statt Steuerung, Hinweis auf den eigenen Raum', async () => {
    await a.goto(BASE + '/' + codeB); await sleep(1000);
    expect(await a.isVisible('#home') && !(await a.isVisible('#host')), 'fremder Code öffnet die Steuerung');
    expect(await a.inputValue('#joinCode') === codeB, 'Code nicht eingetragen');
    expect(await a.isVisible('#resumeHost') && (await a.textContent('#resumeHost')).includes(codeA), 'Hinweis auf eigenen Raum fehlt');
    await shot(a, 'hm01-startseite');
    await a.fill('#teamName', 'Gastteam'); await a.click('#joinRoom'); await sleep(1000);
    expect(await a.isVisible('#player'), 'Beitritt hat nicht geklappt: ' + (await a.textContent('#joinError')) + ' | ' + JSON.stringify(Object.values(W.teams).map(t => t.name)));
    await b.waitForTimeout(800);
    expect((await b.textContent('#host')).includes('Gastteam'), 'Host B sieht das Team nicht');
  });
  await step('Neu laden bleibt beim Mitspielen, Verlassen bietet die eigene Steuerung an', async () => {
    await a.goto(BASE + '/'); await sleep(1000);
    expect(await a.isVisible('#player'), 'Neu laden verlässt das Mitspielen');
    await a.click('#leavePlayer'); await sleep(900);
    if (await a.isVisible('#confirmOk')) { await a.click('#confirmOk'); await sleep(800); }
    expect(await a.isVisible('#home') && await a.isVisible('#resumeHost'), 'nach dem Verlassen kein Weg zurück');
    await a.click('#resumeHost button'); await sleep(1200);
    expect(await a.isVisible('#host') && (await a.textContent('#hostCode')).trim() === codeA, 'Zur Steuerung öffnet den eigenen Raum nicht');
  });
  await step('Ist der eigene Raum geschlossen, verschwindet der Hinweis', async () => {
    await a.evaluate(() => leaveRoom()); await a.evaluate(() => show('home')); await sleep(300);
    expect(!(await a.isVisible('#resumeHost')), 'Hinweis bleibt nach dem Verlassen der Steuerung');
  });
  await step('Keine Fehler in der Konsole', async () => { expect(!errors.length, errors.join(' | ')); });
  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
