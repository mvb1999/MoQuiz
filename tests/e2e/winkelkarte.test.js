// Winkel und Karte: Teams neigen das Handy (Bewegungssensor, simuliert) oder setzen einen Pin auf der
// Schweizer Karte. Host bekommt «Am nächsten», der Beamer zeigt Winkelmesser bzw. Karte mit allen Teams,
// die Handys zeigen das Ergebnis. Dazu der Ersatz ohne Sensor und das Anlegen im Editor.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const geo = Object.values(W.quizSets)[0].categories.find(c => c.title === 'Geografie');
  Object.assign(geo.questions[2], { prompt: 'Wie steil ist die Lauberhornabfahrt am Hundschopf?\n\n[Winkel]', correct_answer: '37', question_type: 'all' });
  Object.assign(geo.questions[3], { prompt: 'Wo liegt Grindelwald?\n\n[Karte]', correct_answer: '46.6242, 8.0414 | Grindelwald', question_type: 'all' });
  Object.assign(geo.questions[4], { prompt: 'Wo wurde dieses Foto aufgenommen?\n\n[Karte: Welt]', correct_answer: '-33.8568, 151.2153 | Sydney', question_type: 'all', image_url: '/__test/logo.png' });
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Winkel und Karte');
  const team = part => Object.values(W.teams).find(t => t.name.includes(part));
  const sub = part => Object.values(W.subs).filter(s => s.team_id === team(part)?.id).at(-1);   // jüngste Abgabe

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage();
  const mk = async name => { const ctx = await browser.newContext({ ...devices['iPhone 13'], hasTouch: true }); await ctx.grantPermissions(['accelerometer', 'gyroscope', 'magnetometer']).catch(() => {}); await W.attachContext(ctx, { name }); return ctx.newPage(); };
  const p1 = await mk('p1'), p2 = await mk('p2'), p3 = await mk('p3');
  /* Bewegungssensor simulieren: Neigung als beta/gamma, alle 50 ms */
  const tiltPhone = (p, beta, gamma = 0) => p.evaluate(([b, g]) => { clearInterval(window.__tilt); window.__tilt = setInterval(() => window.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: 0, beta: b, gamma: g })), 50); }, [beta, gamma]);
  /* Auf der Handy-Karte an die Stelle einer Koordinate tippen */
  const tapGeo = async (p, lat, lon) => {
    const pt = await p.evaluate(([la, lo]) => { const svg = document.getElementById('pinSvg'), m = svg.getScreenCTM(), v = geoToMap(la, lo); const q = svg.createSVGPoint(); q.x = v.x; q.y = v.y; const s = q.matrixTransform(m); return { x: s.x, y: s.y }; }, [lat, lon]);
    await p.mouse.click(pt.x, pt.y);
  };
  /* Beamer passt ohne Scrollen ins Bild (1080p und 720p) */
  const beamerFits = async label => { for (const [w, h] of [[1920, 1080], [1280, 720]]) { await screen.setViewportSize({ width: w, height: h }); await sleep(250); const o = await screen.evaluate(() => document.documentElement.scrollHeight - innerHeight); expect(o <= 1, `${label}: Beamer ${w}x${h} ${o} px zu hoch`); } await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(200); };
  let code, screen;

  await step('Raum mit drei Teams', async () => {
    await host.goto(BASE + '/'); await sleep(400); await host.click('#createRoom'); await sleep(800);
    code = (await host.textContent('#hostCode')).trim();
    [screen] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]); await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(600);
    for (const [p, n] of [[p1, 'Die Quizzards'], [p2, 'Team Fondue'], [p3, 'Bärner Bären']]) { await p.goto(BASE + '/' + code); await sleep(300); await p.fill('#teamName', n); await p.click('#joinRoom'); await sleep(600); }
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
  });
  await step('Winkel: Handy neigen und abgeben, ohne Sensor als Zahl', async () => {
    await host.click('button.qcell[aria-label="Geografie 300 Punkte"]'); await sleep(900);
    expect(await screen.isVisible('.ag-explain .ag-illu'), 'Beamer erklärt die Aufgabe nicht');
    /* Wie auf dem iPhone: zuerst den Bewegungssensor freigeben */
    expect(await p1.isVisible('#angleAllow'), 'kein Knopf zum Freigeben');
    for (const p of [p1, p2, p3]) await p.click('#angleAllow');
    await tiltPhone(p1, 35); await tiltPhone(p2, 20, 15); await sleep(700);
    expect(await p1.isVisible('#angleSubmit:not([disabled])') && (await p1.textContent('.ag-status')).includes('bereit'), 'Sensor nicht bereit');
    expect(!/\d+\s*°/.test(await p1.textContent('#playerBody')), 'Handy verrät den Winkel');
    await shot(p1, 'w01-handy-winkel');
    await p1.click('#angleSubmit'); await p2.click('#angleSubmit'); await sleep(400);
    await sleep(2600);   // p3 ohne Sensor: nach 2,5 Sekunden erscheint die Eingabe
    expect(await p3.isVisible('#playerAnswer[placeholder="Grad"]'), 'kein Ersatz ohne Sensor');
    await p3.fill('#playerAnswer', '30'); await p3.click('#submitAnswer'); await sleep(1300);
    expect(Math.abs(parseFloat(sub('Quizzards').answer_text) - 35) < 0.6 && Math.abs(parseFloat(sub('Fondue').answer_text) - 24.8) < 0.6, 'Winkel: ' + sub('Quizzards').answer_text + ' / ' + sub('Fondue').answer_text);
    expect((await host.textContent('#hostQuestion .submission:has-text("Quizzards")')).includes('Am nächsten'), 'Host: kein «Am nächsten»');
    expect(await screen.locator('.ag-arc .ag-ray').count() === 3, 'Beamer: Strahlen fehlen');
    await host.click('text=Lösung allen zeigen'); await sleep(800);
    expect(await screen.isVisible('.ag-target') && (await screen.textContent('.geo-row.is-best')).includes('Quizzards'), 'Beamer: Lösung oder Reihenfolge fehlt');
    expect((await p1.textContent('.geo-result')).includes('2° daneben'), 'Handy-Ergebnis: ' + await p1.textContent('#playerBody'));
    await beamerFits('Winkel'); await shot(screen, 'w02-beamer-winkel'); await shot(p1, 'w03-handy-winkel-ergebnis');
    await host.click('text=/Vorschläge übernehmen|Gewinner übernehmen/'); await sleep(600);
    await host.click('text=Zurück zum Board'); await sleep(800);
  });
  await step('Winkel: gleiche Frage nochmals öffnen und wieder abgeben', async () => {
    /* Nochmals öffnen löscht die Antworten; die Handys müssen wieder abgeben können, auch zweimal hintereinander */
    for (const [i, deg] of [[1, 12], [2, 48]]) {
      await host.click('button.qcell[aria-label="Geografie 300 Punkte, gespielt"]'); await sleep(300);
      if (await host.isVisible('#dlgOk')) await host.click('#dlgOk');
      await sleep(1200);
      await tiltPhone(p1, deg); await sleep(500);
      expect(await p1.isVisible('#angleSubmit:not([disabled])'), `Runde ${i + 1}: Knopf «Winkel abgeben» fehlt oder ist gesperrt`);
      if (i === 2) {   /* Abgabe scheitert einmal (z. B. Funkloch): Knopf muss wieder frei werden */
        W.failNext = { submit_answer: 1 }; await p1.click('#angleSubmit'); await sleep(800);
        expect(await p1.isVisible('#angleSubmit:not([disabled])'), 'Nach einem Fehler bleibt «Winkel abgeben» gesperrt');
      }
      await p1.click('#angleSubmit'); await sleep(1200);
      const a = parseFloat(sub('Quizzards')?.answer_text);
      expect(Math.abs(a - deg) < 0.6, `Runde ${i + 1}: Abgabe nicht angekommen (${sub('Quizzards')?.answer_text})`);
      expect(await p1.isVisible('.geo-submitted, .submitted'), `Runde ${i + 1}: Handy zeigt die Abgabe nicht`);
      await host.click('text=Zurück zum Board'); await sleep(800);
    }
  });
  await step('Abgelaufene Frage: Handy später öffnen, nicht gefangen', async () => {
    /* Host lässt die Frage offen und geht; Stunden später öffnet ein Handy die Seite wieder */
    await host.click('button.qcell[aria-label="Geografie 300 Punkte, gespielt"]'); await sleep(300);
    if (await host.isVisible('#dlgOk')) await host.click('#dlgOk');
    await sleep(1200);
    const r = Object.values(W.rooms).find(x => x.active_question_id);
    r.question_ends_at = new Date(Date.now() - 3600e3).toISOString();
    W.submitCalls = 0;
    await p1.reload(); await sleep(3500);
    const txt = await p1.textContent('#playerBody');
    expect(/Die Zeit ist um/.test(txt), 'Handy zeigt nicht «Die Zeit ist um»: ' + txt.slice(0, 120));
    expect(!(await p1.isVisible('#angleSubmit, #angleAllow')), 'Winkel-Eingabe trotz abgelaufener Zeit');
    expect(await p1.isVisible('#leavePlayer'), '«Raum verlassen» ist ausgeblendet, das Handy sitzt fest');
    expect((W.submitCalls || 0) === 0, `Handy versucht nach Ablauf immer wieder abzugeben (${W.submitCalls}x)`);
    expect(!(await p1.isVisible('#toast:not(.hidden)')) || !/abgelaufen/i.test(await p1.textContent('#toast')), 'Fehlermeldung «abgelaufen» beim Öffnen');
    await shot(p1, 'w03b-handy-zeit-um');
    /* Läuft die Frage noch, bleibt «Raum verlassen» ausgeblendet */
    r.question_ends_at = new Date(Date.now() + 40e3).toISOString();
    await p1.reload(); await sleep(2500);
    expect(!(await p1.isVisible('#leavePlayer')), '«Raum verlassen» während der laufenden Frage sichtbar');
    await host.click('text=Zurück zum Board'); await sleep(800);
  });
  await step('Karte: Pin setzen, verschieben und abgeben', async () => {
    await host.click('button.qcell[aria-label="Geografie 400 Punkte"]'); await sleep(1100);
    expect(await screen.isVisible('.geo-map svg.ch-map .ch-land'), 'Beamer zeigt keine Karte');
    expect(await p1.isVisible('#pinSvg .ch-land') && await p1.isDisabled('#pinSubmit'), 'Handy: Karte fehlt oder Knopf aktiv');
    const vbW = p => p.$eval('#pinSvg', s => +s.getAttribute('viewBox').split(' ')[2]);
    const vbX = p => p.$eval('#pinSvg', s => +s.getAttribute('viewBox').split(' ')[0]);
    /* Zoom mit + und Pin genau setzen; die Nadel lässt sich ziehen */
    await tapGeo(p1, 46.9, 7.4); await sleep(150);
    await p1.click('#pinWrap [data-zoom="in"]'); await sleep(100); await p1.click('#pinWrap [data-zoom="in"]'); await sleep(150);
    expect(await vbW(p1) < 450 && await p1.isVisible('#pinWrap [data-zoom="reset"]'), 'Zoom mit + klappt nicht: ' + await vbW(p1));
    const head = await p1.$eval('#pinSvg .map-pin.is-mine path', el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height * .35 }; }).catch(() => null);
    if (head) { await p1.mouse.move(head.x, head.y); await p1.mouse.down(); await p1.mouse.move(head.x + 25, head.y + 10, { steps: 4 }); await p1.mouse.up(); await sleep(150); }
    await tapGeo(p1, 46.6242, 8.0414); await sleep(200);
    expect(await p1.locator('#pinSvg .map-pin').count() === 1, 'mehr als ein Pin');
    await shot(p1, 'w04-handy-karte-zoom');
    await p1.click('#pinSubmit'); await sleep(300);
    /* Zwei Finger zoomen (ohne Pin zu setzen), ein Finger verschiebt die Karte */
    const pinch = await p2.$eval('#pinSvg', svg => {
      const r = svg.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      const ev = (type, id, x) => svg.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: cy, pointerType: 'touch', isPrimary: id === 1, bubbles: true, cancelable: true }));
      ev('pointerdown', 1, cx - 20); ev('pointerdown', 2, cx + 20);
      for (let i = 1; i <= 6; i++) { ev('pointermove', 1, cx - 20 - i * 15); ev('pointermove', 2, cx + 20 + i * 15); }
      ev('pointerup', 1, cx - 110); ev('pointerup', 2, cx + 110);
      return +svg.getAttribute('viewBox').split(' ')[2];
    });
    expect(pinch < 600 && await p2.locator('#pinSvg .map-pin').count() === 0, 'Zwei-Finger-Zoom: ' + pinch);
    const x0 = await vbX(p2);
    await p2.$eval('#pinSvg', svg => {
      const r = svg.getBoundingClientRect(), y = r.y + r.height / 2;
      const ev = (type, x) => svg.dispatchEvent(new PointerEvent(type, { pointerId: 5, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true }));
      ev('pointerdown', r.x + 200); for (let i = 1; i <= 5; i++) ev('pointermove', r.x + 200 - i * 20); ev('pointerup', r.x + 100);
    });
    expect(await vbX(p2) > x0 + 5 && await p2.locator('#pinSvg .map-pin').count() === 0, 'Verschieben mit einem Finger klappt nicht');
    /* Schweiz: auch stark hineingezoomt keine Strassen- oder Ortsnamen (keine Kacheln), Quelle bleibt BFS */
    await p2.evaluate(() => { const s = document.getElementById('pinSvg'), m = s.getScreenCTM(), v = geoToMap(46.95, 7.45), q = s.createSVGPoint(); q.x = v.x; q.y = v.y; const p = q.matrixTransform(m); for (let i = 0; i < 22; i++) s.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true })); });
    await sleep(400);
    const ch = await p2.evaluate(() => ({ img: document.querySelectorAll('#pinSvg image').length, credit: document.querySelector('.pin-map .map-credit')?.textContent, w: +document.getElementById('pinSvg').getAttribute('viewBox').split(' ')[2] }));
    expect(ch.img === 0 && /BFS/.test(ch.credit) && ch.w < 100, 'Karte zeigt beim Zoomen Kacheln oder falsche Quelle: ' + JSON.stringify(ch));
    await p2.click('#pinWrap [data-zoom="reset"]'); await sleep(150);
    expect(await vbW(p2) === 1024, '«Ganze Karte» setzt nicht zurück');
    await tapGeo(p2, 47.37, 8.54); await p2.click('#pinSubmit'); await sleep(300);
    await tapGeo(p3, 46.2, 6.15); await p3.click('#pinSubmit'); await sleep(1400);
    const s1 = sub('Quizzards').answer_text, [la, lo] = s1.split(',').map(Number);
    expect(Math.abs(la - 46.6242) < 0.004 && Math.abs(lo - 8.0414) < 0.006, 'Pin nach dem Zoomen nicht genau: ' + s1);
    expect((await host.textContent('#hostQuestion .submission:has-text("Quizzards")')).includes('Am nächsten'), 'Host: kein «Am nächsten»');
    expect(await screen.locator('.geo-map .map-pin').count() === 3, 'Beamer: Pins fehlen');
    await host.click('text=Lösung allen zeigen'); await sleep(800);
    expect(await screen.isVisible('.geo-map .map-pin.is-solution') && (await screen.textContent('.scr-solution')).includes('Grindelwald'), 'Beamer: Lösung fehlt');
    await sleep(1200);
    const fit = await screen.$eval('.geo-map svg.ch-map', svg => {
      const r = svg.getBoundingClientRect(), w = +svg.getAttribute('viewBox').split(' ')[2];
      const out = [...svg.querySelectorAll('.map-pin path')].filter(p => { const b = p.getBoundingClientRect(); return b.left < r.left - 1 || b.right > r.right + 1 || b.top < r.top - 1 || b.bottom > r.bottom + 1; }).length;
      return { w, full: MAPS.schweiz.w, out };
    });
    expect(fit.w < fit.full * .95 && fit.out === 0, 'Beamer: Karte zoomt nicht auf die Nadeln ' + JSON.stringify(fit));
    expect(/km daneben|m daneben/.test(await p1.textContent('.geo-result')), 'Handy-Ergebnis: ' + await p1.textContent('#playerBody'));
    await beamerFits('Karte'); await shot(screen, 'w05-beamer-karte'); await shot(p2, 'w06-handy-karte-ergebnis');
    await host.click('text=/Vorschläge übernehmen|Gewinner übernehmen/'); await sleep(500);
    await host.click('text=Zurück zum Board'); await sleep(700);
  });
  await step('«Wo ist das?» auf der Weltkarte: Beamer zeigt zuerst das Bild, Pins weltweit', async () => {
    await host.click('button.qcell[aria-label="Geografie 500 Punkte"]'); await sleep(1100);
    expect(await screen.isVisible('.geo-photo img') && !(await screen.isVisible('.geo-map')), 'Beamer zeigt nicht zuerst das Bild');
    expect(await p1.isVisible('.player-question-image') && !(await p1.isVisible('#pinSvg')), 'Handy zeigt vor dem Start schon die Karte');
    expect(!(await screen.isVisible('.geo-photo-hint')) && !(await screen.isVisible('.scr-timer-row')), 'Beamer zeigt vor dem Start Pin-Hinweis oder Timer');
    await host.click('#hostQuestion button:has-text("Timer starten")'); await sleep(900);
    expect(await p1.isVisible('.player-question-image') && await p1.getAttribute('#pinSvg', 'data-map') === 'welt', 'Handy: Bild oder Weltkarte nach dem Start fehlt');
    await sleep(600);
    expect(await p1.locator('#pinSvg .ch-land').count() === 1, 'Weltkarte nicht geladen');
    await shot(screen, 'w08-beamer-foto'); await shot(p1, 'w09-handy-welt');
    /* Weit hineinzoomen: schlichte Umrisskarte ohne Orts- oder Strassennamen */
    await p1.evaluate(() => { const s = document.getElementById('pinSvg'), m = s.getScreenCTM(), v = geoToMap(-33.87, 151.21), q = s.createSVGPoint(); q.x = v.x; q.y = v.y; const p = q.matrixTransform(m); for (let i = 0; i < 46; i++) s.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true })); });
    await sleep(500);
    const tiles = await p1.evaluate(() => ({ n: document.querySelectorAll('#pinSvg image, #pinSvg text').length, credit: document.querySelector('#pinWrap .map-credit')?.textContent }));
    expect(tiles.n === 0 && /Natural Earth/.test(tiles.credit), 'Karte zeigt beim Zoomen Bilder oder Beschriftungen: ' + JSON.stringify(tiles));
    await p1.click('#pinWrap [data-zoom="reset"]'); await sleep(300);
    expect(await p1.$eval('#pinSvg', s => +s.getAttribute('viewBox').split(' ')[2]) > 1000, '«Ganze Karte» setzt nicht zurück');
    await tapGeo(p1, -33.87, 151.21); await p1.click('#pinSubmit');
    await tapGeo(p2, 35.68, 139.69); await p2.click('#pinSubmit');
    await tapGeo(p3, 48.86, 2.35); await p3.click('#pinSubmit'); await sleep(1500);
    const [la, lo] = sub('Quizzards').answer_text.split(',').map(Number);
    expect(Math.abs(la + 33.87) < 1.5 && Math.abs(lo - 151.21) < 1.5, 'Pin in Australien nicht angekommen: ' + sub('Quizzards').answer_text);
    expect((await host.textContent('#hostQuestion .submission:has-text("Quizzards")')).includes('Am nächsten'), 'Host: kein «Am nächsten» bei der Weltkarte');
    expect(await screen.isVisible('.geo-map svg.map-welt') && await screen.isVisible('.geo-thumb') && await screen.locator('.geo-map .map-pin').count() === 3, 'Beamer: Weltkarte mit Pins und Bild fehlt');
    await host.click('text=Lösung allen zeigen'); await sleep(2000);
    expect((await screen.textContent('.geo-row.is-best')).includes('Quizzards') && /\d+ km/.test(await screen.textContent('.geo-list')), 'Beamer: Rangliste mit km fehlt');
    await beamerFits('Weltkarte'); await shot(screen, 'w10-beamer-welt');
    await host.click('text=Zurück zum Board'); await sleep(700);
  });
  await step('Editor: Winkel als Steigung und Karte anlegen', async () => {
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500); await host.click('#newQuiz'); await sleep(500);
    await host.fill('#quizTitle', 'Handy-Quiz');
    await host.click('[data-format="0:0:angle"]'); await sleep(200);
    await host.fill('[data-q="0:0:prompt"]', 'Wie steil ist die Strasse am Klausenpass?'); await host.fill('[data-q="0:0:correct_answer"]', '12 %'); await sleep(100);
    expect((await host.textContent('[data-ang-note="0:0"]')).includes('6.8°'), 'Umrechnung fehlt: ' + await host.textContent('[data-ang-note="0:0"]'));
    await host.click('.question-editor[data-open="0:1"] summary'); await sleep(200);
    await host.click('[data-format="0:1:pin"]'); await sleep(300);
    await host.fill('[data-q="0:1:prompt"]', 'Wo liegt Bern?'); await host.fill('[data-q="0:1:pinLabel"]', 'Bern');
    await host.fill('[data-pincoords="0:1"]', '46.9480, 7.4474'); await sleep(200);
    expect(await host.locator('[data-pinmap="0:1"] .map-pin').count() === 1, 'Pin im Editor fehlt');
    await shot(host, 'w07-editor');
    /* Europakarte wählen: die Lösung in Bern bleibt; Kartenfragen bieten ein Bild an («Wo ist das?») */
    await host.click('[data-pin-mapkey="0:1:europa"]'); await sleep(500);
    expect(await host.getAttribute('[data-pinmap="0:1"]', 'data-map') === 'europa' && await host.locator('[data-pinmap="0:1"] .map-pin').count() === 1, 'Europakarte im Editor');
    expect(await host.isVisible('label.file-btn:has([data-img="0:1"])'), 'Kartenfrage bietet kein Bild an');
    await sleep(400); await shot(host, 'w11-editor-europa');
    await host.click('#saveQuiz'); await sleep(900);
    const saved = Object.values(W.quizSets).find(s => s.title === 'Handy-Quiz');
    const qs = saved?.categories[0]?.questions || [];
    expect(qs[0]?.prompt.endsWith('[Winkel]') && qs[0].correct_answer === '12 %', 'Winkel gespeichert: ' + JSON.stringify(qs[0]));
    expect(qs[1]?.prompt.endsWith('[Karte: Europa]') && qs[1].correct_answer === '46.9480, 7.4474 | Bern', 'Karte gespeichert: ' + JSON.stringify(qs[1]));

  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
