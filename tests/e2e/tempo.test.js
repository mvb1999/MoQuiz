// Tempofrage: Song hören, danach tippen die Teams das Tempo auf dem Handy nach.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const { step, shot, done } = runner('Tempofrage');
  const team = part => Object.values(W.teams).find(t => t.name.includes(part));
  const room = () => Object.values(W.rooms)[0];
  const phone = devices['iPhone 13'];
  const errors = [];

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage(); host.on('dialog', d => d.accept());
  const p1Ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(p1Ctx, { name: 'p1' });
  const p2Ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(p2Ctx, { name: 'p2' });
  const p1 = await p1Ctx.newPage(), p2 = await p2Ctx.newPage();
  for (const p of [host, p1, p2]) p.on('pageerror', e => errors.push(e.message));

  // Tippt im Abstand von ms Millisekunden, genau getaktet im Browser (wie ein Finger auf dem Touchscreen)
  const tapEvery = (page, ms, n) => page.evaluate(async ([ms, n]) => {
    for (let i = 0; i < n; i++) {
      document.getElementById('tempoPad')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' }));
      await new Promise(r => setTimeout(r, ms));
    }
  }, [ms, n]);
  const waitFor = async (fn, ms = 9000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(200); } return false; };

  let screen;
  await step('Raum, Beamer und zwei Teams', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(700);
    const code = (await host.textContent('#hostCode')).trim();
    const [popup] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    screen = popup; screen.on('pageerror', e => errors.push(e.message));
    await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(600);
    for (const [p, name] of [[p1, 'Die Quizzards'], [p2, 'Team Fondue']]) {
      await p.goto(BASE + '/' + code); await p.fill('#teamName', name); await p.click('#joinRoom'); await sleep(600);
    }
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
    expect((await host.textContent('button.qcell[aria-label="Musik 300 Punkte"]')).includes('Tempo'), 'Board zeigt «Tempo» nicht');
  });
  await step('Während der Song läuft: keine Aufgabe, Timer wartet', async () => {
    await host.click('button.qcell[aria-label="Musik 300 Punkte"]'); await sleep(1200);
    expect(!(await screen.evaluate(() => audioPlaying())), 'Song startet von selbst');
    await host.click('.audio-bar >> text=Abspielen'); await sleep(700);
    const body = await p1.textContent('#playerBody');
    expect(body.includes('Gut zuhören') && !body.includes('Tippt das Tempo') && !(await p1.isVisible('#tempoPad')), 'Handy verrät die Aufgabe: ' + body.replace(/\s+/g, ' ').slice(0, 120));
    const scr = await screen.textContent('#screenBody');
    expect(scr.includes('Gut zuhören') && !scr.includes('Tippt das Tempo') && !scr.includes('[Tempo]'), 'Beamer verrät die Aufgabe');
    expect(room().question_paused === true, 'Timer läuft schon');
    expect(await host.isVisible('text=Aufgabe zeigen'), 'Host hat keinen Knopf «Aufgabe zeigen»');
    expect(await screen.evaluate(() => audioPlaying()), 'Song läuft nicht auf dem Beamer');
    await shot(p1, 't01-handy-zuhoeren', true); await shot(screen, 't01-beamer-zuhoeren');
  });
  await step('Song fertig: Erklärung erscheint, Timer wartet noch', async () => {
    expect(await waitFor(async () => (await p1.textContent('#playerBody')).includes('Gleich geht es los'), 9000), 'Erklärung erscheint nicht nach dem Song');
    expect(!(await p1.isVisible('#tempoPad')), 'Tippfläche schon vor dem Start da');
    expect((await screen.textContent('#screenBody')).includes('im Takt des Songs'), 'Beamer erklärt die Aufgabe nicht');
    expect(room().question_paused === true, 'Timer läuft schon während der Erklärung');
    await shot(p1, 't015-handy-erklaerung', true); await shot(screen, 't015-beamer-erklaerung'); await shot(host, 't015-host-erklaerung');
  });
  await step('Host startet den Timer: Tippfläche erscheint, Timer läuft', async () => {
    await host.click('text=Timer starten'); await sleep(900);
    expect(await waitFor(() => p1.isVisible('#tempoPad'), 3000), 'Tippfläche erscheint nicht nach dem Start');
    expect((await p1.textContent('.player-prompt')).trim() === 'Tippt das Tempo nach!', 'Frage auf dem Handy: ' + await p1.textContent('.player-prompt'));
    expect(await p2.isVisible('#tempoPad'), 'Team 2 sieht die Tippfläche nicht');
    expect((await screen.textContent('#screenBody')).includes('Tippt das Tempo nach!'), 'Beamer zeigt die Aufgabe nicht');
    await sleep(400);
    expect(room().question_paused === false, 'Timer läuft nach dem Song nicht weiter');
    expect(!(await host.isVisible('text=Timer starten')), 'Knopf «Timer starten» noch da');
    await shot(p1, 't02-handy-tippen', true); await shot(screen, 't02-beamer-tippen');
  });
  await step('Zu wenige Tipps: keine Abgabe, nochmals tippen', async () => {
    await Promise.all([
      (async () => { await tapEvery(p1, 500, 12); })(),
      (async () => {
        for (let i = 0; i < 3; i++) { await p2.tap('#tempoPad'); await sleep(500); }
        expect(await waitFor(async () => (await p2.textContent('#tempoStatus')).includes('Zu wenige'), 9000), 'Meldung bei zu wenigen Tipps fehlt');
        expect(!(await p2.isVisible('#tempoSubmit')), 'Abgabe trotz zu wenigen Tipps möglich');
        await p2.tap('#tempoRedo'); await sleep(200);
        expect((await p2.textContent('#tempoStatus')).includes('Tippt im Takt'), 'Nochmals tippen setzt nicht zurück');
      })(),
    ]);
  });
  await step('Teams tippen und geben ab', async () => {
    expect(await waitFor(() => p1.isVisible('#tempoSubmit'), 6000), 'Team 1: kein Knopf «Tempo abgeben»');
    expect((await p1.textContent('#tempoStatus')).includes('Erfasst'), 'Team 1: Status ' + await p1.textContent('#tempoStatus'));
    await shot(p1, 't03-handy-erfasst', true);
    await p1.tap('#tempoSubmit'); await sleep(700);
    const s1 = Object.values(W.subs).find(x => x.team_id === team('Quizzards').id);
    const bpm1 = parseFloat(s1?.answer_text);
    expect(/^\d+\.\d BPM$/.test(s1?.answer_text || '') && Math.abs(bpm1 - 120) < 3, 'Team 1 hat abgegeben: ' + s1?.answer_text);
    expect(!(await p1.textContent('#playerBody')).includes('abgegeben'), 'Handy zeigt noch «abgegeben»');
    expect(team('Quizzards').score === 0, 'schon gewertet, obwohl ein Team fehlt');
    // Team 2 tippt mit echten Berührungen etwas zu langsam
    for (let i = 0; i < 12; i++) { await p2.tap('#tempoPad'); await sleep(600); }
    expect(await waitFor(() => p2.isVisible('#tempoSubmit'), 6000), 'Team 2: kein Knopf «Tempo abgeben»');
    await p2.tap('#tempoSubmit'); await sleep(300);
  });
  await step('Nach der letzten Abgabe: Punkte und Lösung sofort', async () => {
    await sleep(1500);
    expect(team('Quizzards').score === 300, 'Team 1: ' + team('Quizzards').score);
    expect(team('Fondue').score === 0, 'Team 2: ' + team('Fondue').score);
    expect(await host.isVisible('text=Lösung verbergen'), 'Lösung nicht automatisch gezeigt');
    expect((await screen.textContent('.scr-tempo-sol')).includes('120 BPM'), 'Lösung auf dem Beamer fehlt');
    expect(await screen.locator('.tresult .geo-row').count() === 2 && await screen.locator('.tscale .tmark').count() === 2, 'Zeilen auf dem Beamer: ' + await screen.locator('.tresult .geo-row').count());
    const first = await screen.textContent('.tresult .geo-row >> nth=0');
    expect(first.includes('Quizzards') && /[+−±]\d+[.,]\d %/.test(first), 'erste Zeile: ' + first.replace(/\s+/g, ' '));
    expect((await p1.textContent('#playerBody')).includes('neben der Lösung'), 'Handy zeigt die Abweichung nicht');
    await shot(screen, 't04-beamer-loesung'); await shot(host, 't04-host', true); await sleep(1800); await shot(p1, 't04-handy-loesung', true);
  });
  await step('Halbes und doppeltes Tempo zählen, Ein Team bis ±5 %', async () => {
    const r = await host.evaluate(() => {
      const q = { prompt: 'x\n\n[Tempo]', question_type: 'team' }, row = a => [{ team: { id: 't' }, sub: { submitted_at: 1, answer_text: a } }];
      return { half: tempoFold(60.3, 120), dbl: tempoFold(241, 120), ok: suggestionsFor(q, '120 BPM', row('115.0 BPM')).t.kind, no: suggestionsFor(q, '120 BPM', row('113.0 BPM')).t.kind, fin: suggestionsFor(q, '120 BPM', row('Einsatz 200 | 61.0 BPM')).t.kind };
    });
    expect(r.half.f === 2 && Math.abs(r.half.d - 0.5) < 0.01, 'halbes Tempo: ' + JSON.stringify(r.half));
    expect(r.dbl.f === 0.5 && Math.abs(r.dbl.d - 0.42) < 0.01, 'doppeltes Tempo: ' + JSON.stringify(r.dbl));
    expect(r.ok === 'match' && r.no === 'wrong' && r.fin === 'match', 'Ein Team: ' + JSON.stringify(r));
    await host.click('text=Zurück zum Board'); await sleep(700);
  });
  await step('Blockiert der Beamer den Ton, bleibt er trotzdem am Beamer', async () => {
    await screen.evaluate(() => { window.__realPlay = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { return Promise.reject(new DOMException('blockiert', 'NotAllowedError')); }; });
    await host.click('button.qcell[aria-label="Musik 200 Punkte"]'); await sleep(1000);
    await host.click('.audio-bar >> text=Abspielen'); await sleep(1500);
    expect(!(await host.evaluate(() => audioPlaying())), 'Host spielt das Audio ab, obwohl ein Beamer da ist');
    expect(await screen.isVisible('#screenAudioUnlock'), 'Beamer zeigt keinen Knopf «Ton einschalten»');
    expect(room().question_paused === true, 'Timer startet schon');
    await screen.evaluate(() => { HTMLMediaElement.prototype.play = window.__realPlay; });
    await screen.click('#screenAudioUnlock'); await sleep(800);
    expect(await screen.evaluate(() => audioPlaying()), 'Beamer spielt nach dem Klick nicht');
    for (let i = 0; i < 30 && room().question_paused; i++) await sleep(250);
    expect(room().question_paused === false, 'Timer startet nach dem Audio nicht');
    await host.click('text=Zurück zum Board'); await sleep(700);
  });
  await step('Editor: Format «Tempo» speichert Marker und BPM', async () => {
    const r = await host.evaluate(() => {
      const saved = builderState;
      builderState = { categories: [{ title: 'Musik', question_type: 'all', questions: [{ ...newQuestion(100), format: 'tempo', prompt: '', correct_answer: '127,5', audio_url: 'https://example.com/a.mp3' }, { ...newQuestion(200), format: 'tempo', correct_answer: '128' }] }] };
      const out = cleanBoard(); builderState = saved;
      const back = fromStoredQuestion(out.board[0].questions[0]);
      return { q: out.board[0].questions[0], errors: out.errors, back: { format: back.format, prompt: back.prompt, correct: back.correct_answer } };
    });
    expect(r.q.prompt === 'Tippt das Tempo nach!\n\n[Tempo]' && r.q.correct_answer === '127.5 BPM', 'gespeichert: ' + JSON.stringify(r.q));
    expect(r.errors.length === 1 && r.errors[0].includes('Audiodatei'), 'Fehlermeldung ohne Audio: ' + JSON.stringify(r.errors));
    expect(r.back.format === 'tempo' && r.back.prompt === 'Tippt das Tempo nach!' && r.back.correct === '127.5', 'wieder geladen: ' + JSON.stringify(r.back));
  });
  await step('Editor zeigt Tempofrage mit BPM-Feld', async () => {
    await host.evaluate(() => openBuilder('host')); await sleep(500);
    await host.click('.library-item:has-text("Freitagabend Quiz") >> text=Bearbeiten'); await sleep(600);
    await host.click('[data-cat-toggle="1"]'); await sleep(200);
    await host.click('[data-open="1:2"] > summary'); await sleep(200);
    expect(await host.getAttribute('[data-format="1:2:tempo"]', 'aria-pressed') === 'true', 'Format «Tempo» nicht gewählt');
    expect(await host.inputValue('[id="bpm-1:2"]') === '120', 'BPM-Feld: ' + await host.inputValue('[id="bpm-1:2"]'));
    expect((await host.inputValue('[data-q="1:2:prompt"]')) === 'Tippt das Tempo nach!', 'Marker im Fragefeld sichtbar');
    expect(await host.isVisible('label.file-btn:has([data-audio="1:2"])'), 'Audio-Feld fehlt');
    await shot(host, 't05-editor', true);
  });
  await step('Keine Fehler in der Konsole', async () => { expect(!errors.length, errors.join(' | ')); });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
