// Umrisse aus eigenem Bild: Silhouette im Browser (einfarbiger und durchsichtiger Hintergrund), Original nur in der Lösung,
// Beamer und Handy blenden mit der Lösung zum Original über.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

/* Testbilder im Browser zeichnen: rote Figur mit weissen Augen und blauem Fleck auf Weiss (JPEG),
   blaues Quadrat mit Loch auf durchsichtigem Grund (PNG) */
async function makeImages(page) {
  const r = await page.evaluate(() => {
    const a = document.createElement('canvas'); a.width = 400; a.height = 300; const g = a.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 300);
    g.fillStyle = '#dc2828'; g.beginPath(); g.arc(200, 150, 80, 0, 7); g.fill();
    g.fillStyle = '#fff'; for (const x of [175, 225]) { g.beginPath(); g.arc(x, 130, 12, 0, 7); g.fill(); }
    g.fillStyle = '#1e3cc8'; g.fillRect(20, 20, 3, 3);
    const b = document.createElement('canvas'); b.width = 300; b.height = 300; const h = b.getContext('2d');
    h.fillStyle = '#2878dc'; h.fillRect(60, 40, 181, 221); h.clearRect(120, 100, 61, 61);
    return [a.toDataURL('image/jpeg', 0.9), b.toDataURL('image/png')];
  });
  return r.map(u => Buffer.from(u.split(',')[1], 'base64'));
}
/* Deckkraft der Silhouette an Punkten (x, y in Pixeln) */
async function alphaAt(page, url, pts) {
  return page.evaluate(async ([url, pts]) => {
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    return { w: c.width, h: c.height, a: pts.map(([x, y]) => g.getImageData(x, y, 1, 1).data[3]) };
  }, [url, pts]);
}

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Umrisse aus eigenem Bild');
  const errors = [];
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('pageerror', e => errors.push(e.message));
  let saved;

  await step('Editor: eigenes Bild mit weissem Hintergrund wird zur Silhouette', async () => {
    await host.goto(BASE + '/'); await sleep(500);
    const [jpg, png] = await makeImages(host);
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500); await host.click('#newQuiz'); await sleep(500);
    await host.fill('#quizTitle', 'Figuren');
    await host.click('[data-format="0:0:outline"]'); await sleep(300);
    await host.click('[data-outline-mode="0:0:bild"]'); await sleep(300);
    await host.setInputFiles('[data-outline-file="0:0"]', { name: 'figur.jpg', mimeType: 'image/jpeg', buffer: jpg }); await sleep(1200);
    const note = await host.textContent('.question-editor[data-open="0:0"] [data-ol-note]');
    expect(note.includes('Einfarbiger Hintergrund'), 'Hinweis: ' + note);
    expect(await host.isVisible('[data-outline-tol="0:0"]'), 'Regler fehlt');
    expect(/^data:image\/png/.test(await host.getAttribute('[data-outline-own="0:0"] [data-ol-sil]', 'src') || ''), 'Vorschau der Silhouette fehlt');
    expect(await host.inputValue('[data-q="0:0:prompt"]') === 'Wer ist das?', 'Frage nicht vorbelegt');
    await host.fill('[data-q="0:0:correct_answer"]', 'Tomate');
    await shot(host, 'ub01-editor');
    /* Zweite Frage: durchsichtiges PNG */
    await host.click('.question-editor[data-open="0:1"] summary'); await sleep(300);
    await host.click('[data-format="0:1:outline"]'); await sleep(200);
    await host.click('[data-outline-mode="0:1:bild"]'); await sleep(200);
    await host.setInputFiles('[data-outline-file="0:1"]', { name: 'figur.png', mimeType: 'image/png', buffer: png }); await sleep(1200);
    const note2 = await host.textContent('.question-editor[data-open="0:1"] [data-ol-note]');
    expect(note2.includes('Durchsichtiger Hintergrund') && !(await host.isVisible('[data-outline-tol="0:1"]')), 'PNG: ' + note2);
    /* Ohne Lösung lässt sich nicht speichern */
    await host.click('#saveQuiz'); await sleep(600);
    expect((await host.textContent('#builderError')).includes('Lösung'), 'fehlende Lösung nicht gemeldet');
    await host.fill('[data-q="0:1:correct_answer"]', 'Fenster');
    await host.click('#saveQuiz'); await sleep(1500);
    saved = Object.values(W.quizSets).find(s => s.title === 'Figuren').categories[0].questions;
    const [a, b] = saved;
    expect(/\/umriss-[a-z0-9]+-[a-z0-9]+\.png$/.test(a.image_url) && a.prompt === 'Wer ist das?', 'Frage 1: ' + JSON.stringify(a));
    expect(/^Tomate\n\[Original: http:\/\/\S+\/original\.webp|^Tomate\n\[Original: http:\/\/\S+\.(webp|png)\]$/.test(a.correct_answer), 'Lösung 1: ' + a.correct_answer);
    expect(/\/umriss-/.test(b.image_url) && b.correct_answer.startsWith('Fenster\n[Original: '), 'Frage 2: ' + JSON.stringify(b));
  });
  await step('Silhouette: Augen gefüllt, Fleck weg, Loch im PNG bleibt', async () => {
    const s1 = await alphaAt(host, saved[0].image_url, [[65, 70], [90, 90], [2, 2]]);
    expect(s1.w > 170 && s1.w < 195 && s1.h > 170 && s1.h < 195, 'Grösse 1: ' + JSON.stringify(s1));
    expect(s1.a[0] === 255 && s1.a[1] === 255 && s1.a[2] === 0, 'Deckkraft 1: ' + JSON.stringify(s1.a));
    const s2 = await alphaAt(host, saved[1].image_url, [[33, 23], [103, 103]]);
    expect(s2.a[0] === 255 && s2.a[1] === 0, 'Deckkraft 2: ' + JSON.stringify(s2));
  });
  await step('Neu geöffnet bleibt es ein eigener Umriss', async () => {
    await host.click('#builderBack'); await sleep(300); await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500);
    await host.click('#builderLibrary .library-item:has-text("Figuren") >> text=Bearbeiten'); await sleep(900);
    if (!(await host.isVisible('[data-format="0:0:outline"]'))) { await host.click('.question-editor[data-open="0:0"] summary').catch(() => {}); await sleep(300); }
    expect(await host.getAttribute('[data-outline-mode="0:0:bild"]', 'aria-pressed') === 'true' && await host.inputValue('[data-q="0:0:correct_answer"]') === 'Tomate', 'nicht als eigener Umriss geladen');
    await sleep(800);
    expect((await host.textContent('.question-editor[data-open="0:0"] [data-ol-note]')).includes('Hintergrund'), 'Vorschau aus dem Original fehlt');
    /* Regler verschieben und speichern rechnet neu */
    await host.$eval('[data-outline-tol="0:0"]', el => { el.value = '30'; el.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(400);
    await host.click('#saveQuiz'); await sleep(1500);
    const a = Object.values(W.quizSets).find(s => s.title === 'Figuren').categories[0].questions[0];
    expect(a.image_url !== saved[0].image_url && a.correct_answer.startsWith('Tomate\n[Original: '), 'Regler: nicht neu berechnet ' + JSON.stringify(a));
    saved[0] = a;
  });
  await step('Spiel: Teams sehen nur die Silhouette, mit der Lösung das Original', async () => {
    await host.goto(BASE + '/'); await sleep(500);
    await host.click('#createRoom'); await sleep(700);
    const code = (await host.textContent('#hostCode')).trim();
    const [screen] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]); await screen.setViewportSize({ width: 1600, height: 900 });
    screen.on('pageerror', e => errors.push(e.message));
    const pc = await browser.newContext({ ...devices['iPhone 13'] }); await W.attachContext(pc, { name: 'p1' }); const p1 = await pc.newPage();
    const seen = []; p1.on('request', r => seen.push(r.url())); p1.on('pageerror', e => errors.push(e.message));
    await p1.goto(BASE + '/' + code); await sleep(400); await p1.fill('#teamName', 'Quizzards'); await p1.click('#joinRoom'); await sleep(700);
    await host.click('.quiz-row:has-text("Figuren") >> button'); await sleep(1000);
    await host.click('button.qcell >> nth=0'); await sleep(1200);
    expect(await screen.isVisible(`.question-image[src="${saved[0].image_url}"]`) && !(await screen.isVisible('.outline-reveal')), 'Beamer: Silhouette fehlt');
    expect(await p1.isVisible(`.player-question-image[src="${saved[0].image_url}"]`), 'Handy: Silhouette fehlt');
    const orig = saved[0].correct_answer.match(/\[Original: (\S+)\]/)[1];
    expect(!(await p1.content()).includes(orig) && !seen.includes(orig) && !(await p1.content()).includes('[Original'), 'Handy kennt das Original vor der Lösung');
    await shot(screen, 'ub02-beamer-frage'); await shot(p1, 'ub02-handy-frage');
    await p1.fill('#answerInput', 'tomate').catch(() => {}); await p1.click('#submitAnswer').catch(() => {}); await sleep(600);
    const ht = await host.textContent('#hostQuestion');
    expect(!ht.includes('[Original'), 'Host zeigt den Marker: ' + ht.slice(0, 300));
    await host.click('text=Lösung allen zeigen'); await sleep(1400);
    expect(await screen.isVisible(`.outline-reveal[src="${orig}"]`), 'Beamer: Original fehlt nach der Lösung');
    const st = await screen.textContent('#screenBody');
    expect(st.includes('Tomate') && !st.includes('[Original'), 'Beamer-Lösung: ' + st.slice(0, 200));
    expect(await p1.isVisible(`.outline-reveal[src="${orig}"]`), 'Handy: Original fehlt nach der Lösung');
    await shot(screen, 'ub03-beamer-loesung'); await shot(p1, 'ub03-handy-loesung');
  });
  await step('Keine Fehler in der Konsole', async () => { expect(!errors.length, errors.join(' | ')); });
  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
