// Beamer beim Eröffnen: «Herzlich willkommen» statt QR-Code; QR-Code erst auf Knopfdruck oder nach der Auslosung.
// Feedback aus dem Menü und vom Handy, Postfach für Admins.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Willkommen und Feedback');
  const phone = devices['iPhone 13'];
  const errors = [];

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const pCtx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(pCtx, { name: 'p1' });
  const p1 = await pCtx.newPage();
  const vCtx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(vCtx, { name: 'visitor' });
  const visitor = await vCtx.newPage();
  for (const p of [host, p1, visitor]) p.on('pageerror', e => errors.push(e.message));

  let screen, code;
  await step('Neuer Raum: Beamer zeigt «Herzlich willkommen», keinen QR-Code', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    code = (await host.textContent('#hostCode')).trim();
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; screen.on('pageerror', e => errors.push(e.message));
    await screen.setViewportSize({ width: 1600, height: 900 }); await sleep(800);
    expect((await screen.textContent('#screenBody')).includes('Herzlich willkommen'), 'kein Willkommen');
    expect(!(await screen.isVisible('.scr-qr')), 'QR-Code schon sichtbar');
    expect((await host.textContent('.join-panel')).includes('Beamer zeigt «Herzlich willkommen»'), 'Host sieht nicht, was der Beamer zeigt');
    await shot(screen, 'wk01-beamer-willkommen'); await shot(host, 'wk01-host-lobby');
  });
  await step('Host zeigt den QR-Code und blendet ihn wieder aus', async () => {
    await host.click('text=QR-Code zeigen'); await sleep(700);
    expect(await screen.isVisible('.scr-qr') && (await screen.textContent('#screenBody')).includes('Mitspielen'), 'QR-Code erscheint nicht');
    await host.click('text=Willkommen zeigen'); await sleep(700);
    expect(!(await screen.isVisible('.scr-qr')) && (await screen.textContent('#screenBody')).includes('Herzlich willkommen'), 'Willkommen kommt nicht zurück');
  });
  await step('Auslosen: zuerst Willkommen, nach der Auslosung QR-Code mit Teams', async () => {
    await host.click('#teamsCard >> text=Auslosen'); await sleep(400);
    expect((await host.textContent('.join-panel')).includes('nach der Auslosung den QR-Code'), 'Hinweis zur Auslosung fehlt');
    await host.fill('#drawNames', 'Anna\nBen\nCarla\nDario'); await host.fill('#drawCount', '2');
    expect(!(await screen.isVisible('.scr-qr')), 'QR-Code vor der Auslosung');
    await host.click('#drawGo');
    await screen.waitForSelector('.scr-qr', { timeout: 40000 }); await sleep(600);
    expect(await screen.locator('.sd-team').count() === 2, 'ausgeloste Teams fehlen');
    expect(!(await host.isVisible('text=QR-Code zeigen')), 'Knopf trotz Auslosung');
    await shot(screen, 'wk02-beamer-nach-auslosung');
  });
  await step('Handy: Feedback unten, leere Nachricht wird abgewiesen, dann gesendet', async () => {
    await p1.goto(BASE + '/' + code); await sleep(900);
    await p1.click('#drawPick button:first-child'); await sleep(400);
    await p1.click('#joinRoom'); await sleep(1200);
    expect(await p1.isVisible('#playerFeedback'), 'kein Feedback auf dem Handy in der Lobby');
    await shot(p1, 'wk03-handy-fuss', true);
    await p1.click('#playerFeedback'); await sleep(300);
    await p1.click('#fbSend'); await sleep(300);
    expect((await p1.textContent('#fbMessageErr')).includes('Nachricht'), 'leere Nachricht nicht abgewiesen');
    await p1.fill('#fbMessage', 'Mega lustig, der Buzzer könnte lauter sein.'); await p1.fill('#fbContact', 'anna@example.ch');
    await shot(p1, 'wk04-handy-feedback', true);
    await p1.click('#fbSend'); await sleep(700);
    expect(!(await p1.isVisible('#fbModal')), 'Dialog bleibt offen');
    const f = (W.feedback || [])[0];
    expect(f && f.contact === 'anna@example.ch' && f.context === 'Handy, Raum ' + code, 'Feedback falsch gespeichert: ' + JSON.stringify(f));
  });
  await step('Startseite: Feedback im Menü, auch ohne Konto', async () => {
    await visitor.goto(BASE + '/'); await sleep(500);
    await visitor.click('#profileButton'); await sleep(200);
    expect(await visitor.isVisible('#openFeedback') && !(await visitor.isVisible('#openInbox')), 'Menü falsch');
    await visitor.click('#openFeedback'); await visitor.fill('#fbMessage', 'Gibt es auch Englisch?'); await visitor.click('#fbSend'); await sleep(600);
    expect(W.feedback.length === 2 && W.feedback[0].context === 'Startseite', 'zweites Feedback fehlt');
  });
  await step('Admin: Postfach mit Zähler, gelesen markieren, löschen', async () => {
    W.admin = true;
    await host.evaluate(() => updateAuthUI()); await sleep(600);
    await host.click('#profileButton'); await sleep(200);
    expect(await host.isVisible('#openInbox') && (await host.textContent('#inboxCount')).trim() === '2', 'Postfach oder Zähler fehlt');
    await host.click('#openInbox'); await sleep(600);
    const page = await host.textContent('#statsPage');
    expect(page.includes('Postfach') && page.includes('Mega lustig') && page.includes('anna@example.ch') && page.includes('Raum ' + code), 'Postfach unvollständig');
    await shot(host, 'wk05-postfach');
    await host.click('#statsPage .fb-item:first-child >> text=Als gelesen markieren'); await sleep(500);
    expect(W.feedback.filter(f => !f.read).length === 1, 'nicht als gelesen markiert');
    await host.click('#statsPage .fb-item:first-child >> text=Löschen'); await sleep(300);
    if (await host.isVisible('#dlgOk')) await host.click('#dlgOk'); await sleep(600);
    expect(W.feedback.length === 1, 'nicht gelöscht');
    await host.click('#statsClose');
  });
  await step('Spielanleitung nur für Hosts: Menü, Lobby und Editor', async () => {
    await visitor.click('#profileButton'); await sleep(200);
    expect(!(await visitor.isVisible('#openGuideMenu')), 'Spielanleitung ohne Konto sichtbar');
    await visitor.keyboard.press('Escape');
    await host.click('#profileButton'); await sleep(200);
    expect(await host.isVisible('#openGuideMenu'), 'Spielanleitung fehlt im Host-Menü');
    await host.click('#openGuideMenu'); await sleep(300);
    const g = await host.textContent('#guideBody');
    expect(['Alle antworten', 'Ein Team', 'Buzzer', 'Reihum', 'Farbe', 'Karte', '10 Sekunden zum Buzzern'].every(x => g.includes(x)), 'Anleitung unvollständig');
    await shot(host, 'wk06-spielanleitung');
    await host.click('#closeGuide'); await sleep(200);
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500); await host.click('#newQuiz'); await sleep(600);
    expect(await host.isVisible('#openGuideEditor'), 'Spielanleitung fehlt im Editor');
    const hint = host.locator('.cat-body .guide-hint').first();
    expect((await hint.textContent()).includes('Jedes Team mit richtiger Antwort'), 'Hinweis zu «Alle antworten» fehlt');
    await host.locator('.cat-body [data-cat-type$=":buzzer"]').first().click(); await sleep(300);
    expect((await host.locator('.cat-body .guide-hint').first().textContent()).includes('10 Sekunden zum Buzzern'), 'Hinweis wechselt nicht');
    await shot(host, 'wk07-editor-hinweise');
  });
  await step('Keine Fehler in der Konsole', async () => { expect(!errors.length, errors.join(' | ')); });
  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
