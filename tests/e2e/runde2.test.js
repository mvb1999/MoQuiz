// Feinschliff Runde 2: Startseite mit gelbem «Mitspielen», «Spielen» in der Quizübersicht,
// Lobby in Schritten, Bewerten per Tastatur (J/N), Textantwort ändern, Lösung über den Antworten.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Feinschliff Runde 2');
  const phone = devices['iPhone 13'];
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage();
  const mk = async name => { const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name }); return ctx.newPage(); };
  const p1 = await mk('p1'), p2 = await mk('p2');
  const team = n => Object.values(W.teams).find(t => t.name.includes(n));
  const sub = n => Object.values(W.subs).filter(s => s.team_id === team(n)?.id).at(-1);
  let code;

  await step('Startseite: «Mitspielen» ist die gelbe Hauptaktion, «Quiz hosten» leise', async () => {
    await p1.goto(BASE + '/'); await sleep(400);
    const join = await p1.$eval('#joinRoom', b => getComputedStyle(b).backgroundColor);
    const hostBtn = await p1.$eval('#createRoom', b => getComputedStyle(b).backgroundColor);
    expect(join === 'rgb(255, 212, 38)', '«Mitspielen» nicht gelb: ' + join);
    expect(hostBtn === 'rgba(0, 0, 0, 0)', '«Quiz hosten» nicht leise: ' + hostBtn);
    /* Teambilder dürfen «Mitspielen» nicht überdecken, auf kleinen und grossen Handys */
    await p1.goto(BASE + '/ABCD'); await sleep(600);
    for (const [w, h] of [[320, 568], [375, 667], [390, 844], [430, 932]]) {
      await p1.setViewportSize({ width: w, height: h }); await sleep(250);
      const gap = await p1.evaluate(() => { const b = [...document.querySelectorAll('#emojiPicker button')].map(x => x.getBoundingClientRect().bottom); return document.getElementById('joinRoom').getBoundingClientRect().top - Math.max(...b); });
      expect(gap >= 4, `Teambilder überdecken «Mitspielen» bei ${w}x${h} (${gap.toFixed(1)} px)`);
    }
    await p1.setViewportSize({ width: 390, height: 844 });
    await shot(p1, 'r2-01-start');
  });
  await step('Quizübersicht: «Spielen» eröffnet einen Raum, das Quiz steht in der Lobby zuoberst', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(700);
    expect(await host.locator('#quizLibrary button:has-text("Spielen")').count() > 0, 'kein «Spielen»');
    await host.click('#quizLibrary button:has-text("Spielen") >> nth=0'); await sleep(1200);
    expect(await host.isVisible('#host') && await host.isVisible('.quiz-row.is-preferred'), 'Lobby ohne gewähltes Quiz');
    const steps = await host.$$eval('#hostLobby .step-no', e => e.map(x => x.textContent));
    expect([...steps].sort().join('') === '123', 'Schritte: ' + steps.join(','));
    code = (await host.textContent('#hostCode')).trim();
    for (const [p, n] of [[p1, 'Quizzards'], [p2, 'Fondue']]) { await p.goto(BASE + '/' + code); await sleep(500); await p.fill('#teamName', n); await p.click('#joinRoom'); await sleep(700); }
    await host.click('.quiz-row.is-preferred button'); await sleep(900);
    expect(await host.isVisible('#hostBoard'), 'kein Board');
  });
  await step('Textantwort ändern, solange die Zeit läuft', async () => {
    await host.click('button.qcell[aria-label="Geografie 100 Punkte"]'); await sleep(1000);
    await p1.fill('#playerAnswer', 'Bern'); await p1.click('#submitAnswer'); await sleep(800);
    expect(await p1.isVisible('#editStart'), 'kein «Antwort ändern»');
    await p1.click('#editStart'); await sleep(200);
    await p1.fill('#editAnswer', 'Biel'); await p1.click('#editSave'); await sleep(900);
    expect(sub('Quizzards')?.answer_text === 'Biel', 'Antwort nicht geändert: ' + sub('Quizzards')?.answer_text);
    expect((await p1.textContent('#playerBody')).includes('Biel'), 'Handy zeigt die neue Antwort nicht');
  });
  await step('Lösung über den Antworten, Bewerten mit J und N', async () => {
    await p2.fill('#playerAnswer', 'Genf'); await p2.click('#submitAnswer'); await sleep(1400);
    const order = await host.$$eval('#hostQuestion .question-stage > *', els => els.map(e => e.className));
    const iSol = order.findIndex(c => c.includes('solution')), iList = order.findIndex(c => c.includes('submission-list'));
    expect(iSol >= 0 && iSol < iList, 'Lösung steht nicht über den Antworten: ' + order.join(' | '));
    await host.keyboard.press('j'); await sleep(800);
    await host.keyboard.press('n'); await sleep(800);
    expect(team('Quizzards').score === 100 && team('Fondue').score === 0, `Tastatur-Bewertung: ${team('Quizzards').score} / ${team('Fondue').score}`);
    await shot(host, 'r2-02-host-frage', true);
  });
  await step('Statistik: nur nach Freischaltung, nur Summen', async () => {
    await host.goto(BASE + '/?statistik'); await sleep(900);
    expect(await host.isVisible('#adminCode'), 'kein Freischaltfeld');
    await host.fill('#adminCode', 'falsch'); await host.click('#adminClaim'); await sleep(400);
    expect((await host.textContent('#adminError')).includes('ungültig'), 'falscher Code nicht abgelehnt');
    await host.fill('#adminCode', 'testcode'); await host.click('#adminClaim'); await sleep(900);
    const txt = await host.textContent('#statsPage');
    expect(txt.includes('Gespielte Abende') && txt.includes('250') && await host.$eval('#openStats', el => !el.classList.contains('hidden')), 'Statistik fehlt: ' + txt.slice(0, 120));
    expect(await host.locator('.stats-bars rect[height]:not([height="0"])').count() === 1, 'Balken für heute fehlt');
    await shot(host, 'r2-03-statistik');
    await host.click('#statsClose'); await sleep(200);
    /* Admin auf dem Handy: Profilbild oben rechts, überlappt das Logo nicht; Menü mit «Statistik» passt ins Bild */
    const admCtx = await browser.newContext({ ...devices['iPhone 13'], hasTouch: true });
    await W.attachContext(admCtx, { user: true, name: 'admin' });
    const adm = await admCtx.newPage();
    await adm.goto(BASE + '/'); await sleep(900);
    for (const [w, h] of [[320, 568], [375, 667], [390, 844], [430, 932]]) {
      await adm.setViewportSize({ width: w, height: h }); await sleep(250);
      const m = await adm.evaluate(() => {
        const r = id => document.getElementById(id).getBoundingClientRect();
        const btns = ['profileButton'].map(r), logo = document.querySelector('.home-logo img').getBoundingClientRect();
        return { tops: btns.map(b => Math.round(b.top)), bottom: Math.max(...btns.map(b => b.bottom)), logo: logo.top, right: Math.max(...btns.map(b => b.right)), left: Math.min(...btns.map(b => b.left)), vw: innerWidth, scroll: document.documentElement.scrollWidth };
      });
      const lg = await adm.$eval('.home-logo img', el => el.getBoundingClientRect().right);
      expect((m.bottom <= m.logo || m.left >= lg) && m.right <= m.vw && m.scroll <= m.vw, `Profilbild überlappt bei ${w}x${h}: ` + JSON.stringify(m));
      await adm.click('#profileButton'); await sleep(150);
      const mm = await adm.$eval('#profileMenu', el => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, items: [...el.querySelectorAll('.pm-item:not(.hidden)')].map(b => b.textContent.trim()) }; });
      expect(mm.l >= 0 && mm.r <= w && mm.items.join(',') === 'Meine Quizzes,Statistik,Postfach,Spielanleitung,Feedback geben,Passwort ändern,Abmelden', 'Menü: ' + JSON.stringify(mm));
      await adm.keyboard.press('Escape'); await sleep(100);
      if (w === 390) await shot(adm, 'r2-04-admin-handy');
    }
    await admCtx.close();
    expect(!(await host.isVisible('#statsPage')), 'schliesst nicht');
  });
  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
