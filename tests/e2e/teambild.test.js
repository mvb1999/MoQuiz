// Teambild: alle Emojis zur Auswahl oder ein Selfie statt Emoji.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Teambild');
  const team = part => Object.values(W.teams).find(t => t.name.includes(part));
  const phone = devices['iPhone 13'];

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const p1Ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(p1Ctx, { name: 'p1' });
  const p2Ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(p2Ctx, { name: 'p2' });
  const p1 = await p1Ctx.newPage(), p2 = await p2Ctx.newPage();

  let code, screen;
  await step('Raum und Beamer', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    code = (await host.textContent('#hostCode')).trim();
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(600);
    await host.click('text=QR-Code zeigen'); await sleep(500);
  });
  await step('Alle Emojis: Liste lädt erst beim Öffnen', async () => {
    await p1.goto(BASE + '/' + code); await sleep(500);
    expect(await p1.evaluate(() => !window.MOQUIZ_EMOJI), 'Emoji-Liste wurde schon beim Start geladen');
    expect(await p1.isVisible('#moreEmoji') && await p1.isVisible('#takeSelfie'), 'Knöpfe «+» und Selfie fehlen');
    await p1.click('#moreEmoji'); await sleep(700);
    expect(await p1.isVisible('#emojiModal'), 'Emoji-Auswahl öffnet nicht');
    const n = await p1.locator('#emojiGrid [data-pick]').count();
    expect(n > 1500, 'nur ' + n + ' Emojis');
    expect(await p1.locator('#emojiTabs [data-tab]').count() === 9, 'Kategorien fehlen');
    await shot(p1, 't01-alle-emojis', true);
  });
  await step('Suche findet Emojis, auch mit ss statt ß', async () => {
    await p1.fill('#emojiSearch', 'Fussball'); await sleep(200);
    const hits = await p1.$$eval('#emojiGrid [data-pick]', els => els.map(e => e.dataset.pick));
    expect(hits.some(e => e.startsWith('⚽')), 'Fussball nicht gefunden: ' + hits.join(' '));
    await p1.fill('#emojiSearch', 'schweiz'); await sleep(200);
    expect((await p1.$$eval('#emojiGrid [data-pick]', els => els.map(e => e.dataset.pick))).includes('🇨🇭'), 'Schweizer Flagge fehlt');
    await p1.fill('#emojiSearch', 'xyzxyz'); await sleep(150);
    expect((await p1.textContent('#emojiGrid')).includes('Nichts gefunden'), 'keine Meldung bei leerer Suche');
    await p1.fill('#emojiSearch', 'fondue'); await sleep(200);
    await shot(p1, 't02-suche', true);
    await p1.click('#emojiGrid [data-pick="🫕"]'); await sleep(250);
    expect(!(await p1.isVisible('#emojiModal')), 'Auswahl schliesst nicht');
    expect(await p1.getAttribute('#emojiPicker [data-emoji="🫕"]', 'aria-pressed') === 'true', 'gewähltes Emoji nicht markiert');
  });
  await step('Team mit gewähltem Emoji beitreten', async () => {
    await p1.fill('#teamName', 'Team Fondue'); await p1.click('#joinRoom'); await sleep(800);
    expect(team('Fondue')?.name === '🫕 Team Fondue', 'Name: ' + team('Fondue')?.name);
    expect((await host.textContent('#hostTeams')).includes('🫕'), 'Host sieht das Emoji nicht');
  });
  await step('Selfie aufnehmen ersetzt das Emoji', async () => {
    await p2.goto(BASE + '/' + code); await sleep(500);
    expect(await p2.getAttribute('#selfieInput', 'capture') === null, 'Kamera erzwungen: Mediathek nicht wählbar');
    /* Kein Bild und HEIC, das der Browser nicht lesen kann: klare Meldung statt stillem Fehler */
    await p2.setInputFiles('#selfieInput', { name: 'notiz.txt', mimeType: 'text/plain', buffer: Buffer.from('hallo') }); await sleep(300);
    expect((await p2.textContent('#joinError')).includes('kein Bild'), 'keine Meldung bei Textdatei: ' + await p2.textContent('#joinError'));
    await p2.setInputFiles('#selfieInput', { name: 'IMG_1234.HEIC', mimeType: 'image/heic', buffer: Buffer.from('ftypheic-kaputt') }); await sleep(400);
    expect((await p2.textContent('#joinError')).includes('HEIC'), 'keine HEIC-Meldung: ' + await p2.textContent('#joinError'));
    /* Grosses Handyfoto (4000 x 3000) wird klein genug für den Server */
    const big = await p2.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 4000; c.height = 3000; const g = c.getContext('2d');
      for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${i * 37 % 360},70%,${30 + i % 50}%)`; g.fillRect(Math.random() * 4000, Math.random() * 3000, 300, 300); }
      const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .95)); return Array.from(new Uint8Array(await b.arrayBuffer()));
    });
    await p2.setInputFiles('#selfieInput', { name: 'gross.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(big) }); await sleep(1500);
    const len = await p2.evaluate(() => selfieData?.length || 0);
    expect(len > 1000 && len < 78000 && (await p2.textContent('#joinError')) === '', 'grosses Foto: ' + len + ' ' + await p2.textContent('#joinError'));
    const buffer = await (await p2.request.get(BASE + '/__test/logo.png')).body();
    await p2.setInputFiles('#selfieInput', { name: 'selfie.png', mimeType: 'image/png', buffer }); await sleep(600);
    expect(await p2.isVisible('#takeSelfie img'), 'Selfie wird nicht angezeigt');
    expect(await p2.getAttribute('#takeSelfie', 'aria-pressed') === 'true', 'Selfie nicht ausgewählt');
    expect(await p2.locator('#emojiPicker [data-emoji][aria-pressed="true"]').count() === 0, 'Emoji bleibt ausgewählt');
    const size = await p2.$eval('#takeSelfie img', im => [im.naturalWidth, im.naturalHeight]);
    expect(size[0] === 192 && size[1] === 192, 'Selfie nicht quadratisch verkleinert: ' + size);
    await shot(p2, 't03-selfie', true);
  });
  await step('Team mit Selfie beitreten: Bild überall sichtbar', async () => {
    await p2.fill('#teamName', 'Die Quizzards'); await p2.click('#joinRoom'); await sleep(1200);
    const t = team('Quizzards');
    expect(t?.name === 'Die Quizzards', 'Name mit Emoji gespeichert: ' + t?.name);
    expect(t.avatar_version === 1, 'Bildversion: ' + t.avatar_version);
    const sent = W.log.filter(l => l[0] === 'avatar').pop();
    expect(sent && sent[2] > 1000 && sent[2] < 80000, 'Bildgrösse: ' + sent?.[2]);
    expect(await host.locator('#hostTeams img.tb-avatar').count() === 1, 'Host zeigt das Selfie nicht');
    expect(await screen.locator('img.tb-avatar').count() >= 1, 'Beamer zeigt das Selfie nicht');
    expect(await p2.locator('img.tb-avatar').count() >= 1, 'Team sieht sein Selfie nicht');
    await shot(screen, 't04-beamer'); await shot(host, 't04-host');
  });
  await step('Emoji wählen hebt das Selfie wieder auf', async () => {
    const p3Ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(p3Ctx, { name: 'p3' });
    const p3 = await p3Ctx.newPage();
    await p3.goto(BASE + '/' + code); await sleep(400);
    const buffer = await (await p3.request.get(BASE + '/__test/logo.png')).body();
    await p3.setInputFiles('#selfieInput', { name: 's.png', mimeType: 'image/png', buffer }); await sleep(500);
    await p3.click('#emojiPicker [data-emoji="🦊"]'); await sleep(150);
    expect(!(await p3.isVisible('#takeSelfie img')), 'Selfie bleibt nach Emoji-Wahl');
    await p3.fill('#teamName', 'Füchse'); await p3.click('#joinRoom'); await sleep(800);
    expect(team('Füchse')?.name === '🦊 Füchse' && !team('Füchse').avatar_version, 'Team 3: ' + JSON.stringify(team('Füchse')));
    await p3Ctx.close();
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
