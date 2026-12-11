// Host-Ansicht: schlichtes Board, Ton auf allen Seiten gleich, Raum schliessen wirft alle hinaus.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Raum und Ton');
  const phone = devices['iPhone 13'];

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const pCtx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(pCtx, { name: 'p1' });
  const p = await pCtx.newPage();
  const label = (page, id) => page.getAttribute(id, 'aria-label');

  let code, screen;
  await step('Board ohne Zusatzangaben, Seitenleiste mit zwei Einträgen', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    code = (await host.textContent('#hostCode')).trim();
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
    const head = await host.textContent('#host');
    expect(!/Fragen? offen|Quiz wechseln/.test(head), 'Zusatzangaben noch da');
    expect(!(await host.$('#hostState')), 'Zustand unter dem Quiznamen noch da');
    const tools = await host.$$eval('.side-tools button', els => els.map(e => e.textContent.trim()));
    expect(tools.join('|') === 'Beamer-Ansicht öffnen|Steuerung aufs Handy', 'Seitenleiste: ' + tools.join('|'));
    expect(await host.isVisible('.sticky-side > #leaveHost'), '«Raum schliessen» ist kein eigener Knopf');
    await shot(host, 'r01-host-board');
  });
  await step('Ton: Beamer übernimmt den Zustand des Hosts', async () => {
    expect(await label(host, '#soundToggle') === 'Ton ausschalten', 'Host: ' + await label(host, '#soundToggle'));
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; await screen.setViewportSize({ width: 1600, height: 900 }); await sleep(900);
    expect(await label(screen, '#scrSound') === 'Ton ausschalten', 'Beamer nach dem Öffnen: ' + await label(screen, '#scrSound'));
    expect(!(await screen.isVisible('#scrSound svg path[stroke="#fff"]')), 'Lautsprecher auf dem Beamer durchgestrichen');
  });
  await step('Ton aus und ein: synchron auf Host und Beamer', async () => {
    await host.click('#soundToggle'); await sleep(500);
    expect(await label(screen, '#scrSound') === 'Ton einschalten', 'Beamer folgt dem Host nicht: ' + await label(screen, '#scrSound'));
    await screen.click('#scrSound'); await sleep(500);
    expect(await label(host, '#soundToggle') === 'Ton ausschalten', 'Host folgt dem Beamer nicht: ' + await label(host, '#soundToggle'));
    expect(await label(screen, '#scrSound') === 'Ton ausschalten', 'Beamer: ' + await label(screen, '#scrSound'));
  });
  await step('Teambild: Plus genau in der Mitte des Kreises', async () => {
    await p.goto(BASE + '/' + code); await sleep(500);
    const b = await p.locator('#moreEmoji').boundingBox(), s = await p.locator('#moreEmoji svg').boundingBox();
    const dx = Math.abs((b.x + b.width / 2) - (s.x + s.width / 2)), dy = Math.abs((b.y + b.height / 2) - (s.y + s.height / 2));
    expect(dx < 0.6 && dy < 0.6, `Plus verschoben um ${dx.toFixed(1)} / ${dy.toFixed(1)} px`);
    await p.fill('#teamName', 'Die Quizzards'); await p.click('#joinRoom'); await sleep(800);
    expect(await p.isVisible('#player'), 'Team nicht im Raum');
  });
  await step('Raum schliessen: Teams und Beamer verlassen den Raum', async () => {
    await host.click('#leaveHost'); await sleep(1200);
    expect(!Object.values(W.rooms).some(r => r.code === code), 'Raum nicht gelöscht');
    expect(await host.isVisible('#home'), 'Host nicht auf der Startseite');
    expect(await p.isVisible('#home') && await p.isVisible('#farewell') && (await p.textContent('#farewell')).includes('Danke fürs Mitspielen') && !(await p.textContent('#joinError')).trim(), 'kein Abschied: ' + await p.textContent('#farewell') + ' / ' + await p.textContent('#joinError'));
    await p.click('#farewell button'); await sleep(200);
    expect(await p.isVisible('#joinForm') && !(await p.isVisible('#farewell')), 'zurück zum Beitreten klappt nicht');
    expect((await screen.textContent('#screenBody')).includes('geschlossen'), 'Beamer zeigt den Raum weiter');
    await shot(p, 'r02-handy-geschlossen'); await shot(screen, 'r02-beamer-geschlossen');
    await p.reload(); await sleep(800);
    expect(await p.isVisible('#home'), 'Team kommt nach dem Neuladen zurück in den Raum');
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
