// Kein Scrollen: Startseite, Handy, Host und Beamer passen in jeder Spielsituation ohne Scrollen
// in den Bildschirm, auf kleinen Handys (Safari mit Leisten), Laptops und Beamern.
// Mit MOQUIZ_AUDIT=1 wird jede Messung ausgegeben.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

const SIZES = {
  phone: [[375, 548, 'iPhone SE'], [360, 600, 'Android klein'], [390, 664, 'iPhone 13'], [412, 780, 'Android gross']],
  laptop: [[1280, 650, 'Laptop 13"'], [1366, 625, 'Laptop 1366'], [1440, 790, 'Laptop 14"'], [1920, 950, 'Bildschirm']],
  beamer: [[1024, 768, 'Beamer 4:3'], [1280, 720, 'Beamer 720p'], [1920, 1080, 'Beamer 1080p']],
};
const AUDIT = !!process.env.MOQUIZ_AUDIT;

(async () => {
  const server = await startServer();
  const W = createWorld();
  const cat = title => Object.values(W.quizSets)[0].categories.find(c => c.title === title);
  Object.assign(cat('Schweiz').questions[1], { prompt: 'Nenne so viele Ortschaften der Schweiz wie möglich.\n\nAufzählen: so viele wie möglich', correct_answer: '@ortschaften-ch', question_type: 'all' });
  Object.assign(cat('Schweiz').questions[4], { prompt: 'Welcher Ort ist auf diesem Bild zu sehen? Achtung, die Frage ist absichtlich etwas länger formuliert.', correct_answer: 'Biel', image_url: BASE + '/__test/logo.png', question_type: 'all' });
  const browser = await chromium.launch();
  const { step, done } = runner('Kein Scrollen');
  const problems = [];

  async function measure(page, role, label) {
    const orig = page.viewportSize();
    for (const [w, h, name] of SIZES[role]) {
      await page.setViewportSize({ width: w, height: h }); await sleep(180);
      const o = await page.evaluate(() => { const d = document.documentElement; return { y: Math.max(d.scrollHeight, document.body.scrollHeight) - innerHeight, x: d.scrollWidth - innerWidth }; });
      const bad = o.y > 1 || o.x > 1;
      if (AUDIT) console.log(`${bad ? 'ZU GROSS' : 'passt   '}  ${label.padEnd(34)} ${name.padEnd(14)} ${w}x${h}  ${o.y > 1 ? '+' + o.y + ' px hoch' : ''}${o.x > 1 ? ' +' + o.x + ' px breit' : ''}`);
      if (process.env.MOQUIZ_LOOK) await page.screenshot({ path: `${process.env.MOQUIZ_LOOK}/${label.replace(/[^A-Za-z0-9]+/g, '-')}-${w}x${h}.png` });
      if (bad && process.env.MOQUIZ_SHOTS) await page.screenshot({ path: `${process.env.MOQUIZ_SHOTS}/zu-gross-${label.replace(/[^A-Za-z0-9]+/g, '-')}-${w}x${h}.png`, fullPage: true });
      if (bad) problems.push(`${label} auf ${name} (${w}x${h}): ${o.y > 1 ? o.y + ' px zu hoch' : ''}${o.x > 1 ? ' ' + o.x + ' px zu breit' : ''}`);
    }
    await page.setViewportSize(orig); await sleep(120);
  }
  // Messungen sammeln und erst am Ende eines Schritts prüfen, damit der Ablauf weiterläuft
  const check = async (label, list) => { for (const [page, role, what] of list) await measure(page, role, `${label}: ${what}`); };
  const fits = async (name, fn) => step(name, async () => { const mark = problems.length; await fn(); expect(problems.length === mark, problems.slice(mark).join(' | ')); });

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 790 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const phone = devices['iPhone 13'];
  const mk = async name => { const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name }); return ctx.newPage(); };
  const p1 = await mk('p1'), p2 = await mk('p2');
  let code, screen;

  await fits('Startseite auf Laptop und Handy', async () => {
    await host.goto(BASE + '/'); await sleep(500);
    await p1.goto(BASE + '/'); await sleep(500);
    await check('Startseite', [[host, 'laptop', 'Laptop'], [p1, 'phone', 'Handy']]);
  });
  await fits('Beitreten über den Link und Warten in der Lobby', async () => {
    await host.click('#createRoom'); await sleep(800); code = (await host.textContent('#hostCode')).trim();
    [screen] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]); await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(600);
    await p1.goto(BASE + '/' + code); await sleep(600);
    await check('Beitreten', [[p1, 'phone', 'Handy mit Code']]);
    await p1.fill('#teamName', 'Die Quizzards'); await p1.click('#joinRoom'); await sleep(600);
    await p2.goto(BASE + '/' + code); await p2.fill('#teamName', 'Team Fondue mit sehr langem Namen'); await p2.click('#joinRoom'); await sleep(600);
    await check('Lobby', [[p1, 'phone', 'Handy'], [host, 'laptop', 'Host'], [screen, 'beamer', 'Beamer']]);
  });
  await fits('Board', async () => {
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
    await check('Board', [[host, 'laptop', 'Host'], [screen, 'beamer', 'Beamer'], [p1, 'phone', 'Handy']]);
  });
  await fits('Textfrage vor und nach den Antworten', async () => {
    await host.click('button.qcell[aria-label="Geografie 100 Punkte"]'); await sleep(1000);
    await check('Textfrage', [[p1, 'phone', 'Handy'], [host, 'laptop', 'Host'], [screen, 'beamer', 'Beamer']]);
    await p1.fill('#playerAnswer', 'Bern'); await p1.click('#submitAnswer'); await p2.fill('#playerAnswer', 'Biel'); await p2.click('#submitAnswer'); await sleep(1200);
    await host.click('text=Lösung allen zeigen').catch(() => {}); await sleep(800);
    await check('Textfrage beantwortet', [[p1, 'phone', 'Handy'], [host, 'laptop', 'Host'], [screen, 'beamer', 'Beamer']]);
    await host.click('text=Zurück zum Board'); await sleep(600);
  });
  await fits('Multiple Choice und Schätzfrage', async () => {
    await host.click('button.qcell[aria-label="Geografie 200 Punkte"]'); await sleep(1000);
    await check('Multiple Choice', [[p1, 'phone', 'Handy'], [host, 'laptop', 'Host'], [screen, 'beamer', 'Beamer']]);
    await host.click('text=Zurück zum Board'); await sleep(600);
    await host.click('button.qcell[aria-label="Geografie 300 Punkte"]'); await sleep(1000);
    await check('Schätzfrage', [[p1, 'phone', 'Handy'], [screen, 'beamer', 'Beamer']]);
    await host.click('text=Zurück zum Board'); await sleep(600);
  });
  await fits('Buzzer und Frage an ein Team', async () => {
    await host.click('button.qcell[aria-label="Musik 100 Punkte"]'); await sleep(1000);
    await check('Buzzer', [[p1, 'phone', 'Handy'], [host, 'laptop', 'Host']]);
    await host.click('text=Zurück zum Board'); await sleep(600);
    await host.click('button.qcell[aria-label="Film & Serien 100 Punkte"]'); await sleep(400);
    await host.click('#teamPicker button:first-child'); await sleep(900);
    await check('Ein Team', [[p1, 'phone', 'Handy (dran)'], [p2, 'phone', 'Handy (nicht dran)'], [host, 'laptop', 'Host']]);
    await host.click('text=Zurück zum Board'); await sleep(600);
  });
  await fits('Farbfrage, Aufzählfrage und Bildfrage', async () => {
    await host.click('button.qcell[aria-label="Film & Serien 300 Punkte"]'); await sleep(1000);
    await check('Farbfrage Hinweis', [[p1, 'phone', 'Handy']]);
    await host.click('text=Aufgabe starten'); await sleep(900);
    await check('Farbfrage', [[p1, 'phone', 'Handy'], [host, 'laptop', 'Host'], [screen, 'beamer', 'Beamer']]);
    await host.click('text=Zurück zum Board'); await sleep(600);
    await host.click('button.qcell[aria-label="Schweiz 200 Punkte"]'); await sleep(1000);
    await host.click('text=Aufgabe starten'); await sleep(900);
    for (const t of ['Biel', 'Bern', 'Genf', 'Zürich', 'Lausanne', 'Basel', 'Luzern', 'Thun', 'Chur', 'Sion', 'Olten', 'Aarau']) { await p1.fill('#listInput', t); await p1.press('#listInput', 'Enter'); await sleep(60); }
    await p1.evaluate(() => document.activeElement && document.activeElement.blur()); await sleep(200);
    await check('Aufzählfrage', [[p1, 'phone', 'Handy mit 12 Einträgen'], [host, 'laptop', 'Host']]);
    await host.click('text=Zurück zum Board'); await sleep(600);
    await host.click('button.qcell[aria-label="Schweiz 500 Punkte"]'); await sleep(1000);
    await check('Bildfrage', [[p1, 'phone', 'Handy'], [host, 'laptop', 'Host'], [screen, 'beamer', 'Beamer']]);
    await host.click('text=Zurück zum Board'); await sleep(600);
  });
  await fits('Rangliste, Siegerehrung und Rückblick', async () => {
    await host.click('text=Rangliste zeigen'); await sleep(700);
    await check('Rangliste', [[screen, 'beamer', 'Beamer'], [p1, 'phone', 'Handy']]);
    await host.click('text=Rangliste ausblenden'); await sleep(400);
    await host.click('button:has-text("Spiel beenden")'); await sleep(300); if (await host.isVisible('#dlgOk')) await host.click('#dlgOk'); await sleep(900);
    for (let i = 0; i < 4 && await host.isVisible('#podiumNext'); i++) { await host.click('#podiumNext'); await sleep(500); } await sleep(3200);
    await check('Siegerehrung', [[host, 'laptop', 'Host'], [screen, 'beamer', 'Beamer'], [p1, 'phone', 'Handy']]);
    await host.click('text=Rückblick zeigen'); await sleep(900);
    await check('Rückblick', [[host, 'laptop', 'Host'], [screen, 'beamer', 'Beamer'], [p1, 'phone', 'Handy']]);
  });
  const failed = done();
  await browser.close(); server.close();
  if (AUDIT) { console.log('\n' + problems.length + ' Stellen zu gross'); }
  process.exit(failed ? 1 : 0);
})();
