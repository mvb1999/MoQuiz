// Schutz vor Fehlklicks: Rückfragen beim Host, gespielte Fragen nochmals öffnen, Multiple Choice ändern,
// getippte Buzzer-Antwort bewerten, Beamer ohne Schlüssel in der Adresszeile, Editor mit Fehlern beim Feld,
// «Rückgängig» nach dem Löschen und Entwurf nach einem Neuladen.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, done } = runner('Schutz vor Fehlklicks');
  const team = part => Object.values(W.teams).find(t => t.name.includes(part));
  const dlg = async page => (await page.isVisible('#dlgModal')) ? (await page.textContent('#dlgText')) : null;

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host', autoConfirm: false });
  const host = await hostCtx.newPage();
  const phone = devices['iPhone 13'];
  const mk = async name => { const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name }); return ctx.newPage(); };
  const p1 = await mk('p1'), p2 = await mk('p2');
  let code, screen;

  await step('Beamer: kein Schlüssel in der Adresszeile, Neuladen klappt trotzdem', async () => {
    await host.goto(BASE + '/'); await sleep(400); await host.click('#createRoom'); await sleep(800);
    code = (await host.textContent('#hostCode')).trim();
    [screen] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]); await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(700);
    expect(!screen.url().includes('#') && screen.url().endsWith('/?beamer'), 'Adresse: ' + screen.url());
    await host.click('text=QR-Code zeigen'); await sleep(600);
    await screen.reload(); await sleep(900);
    expect((await screen.textContent('#screenBody')).includes(code), 'Beamer nach dem Neuladen ohne Raum');
  });
  await step('Teams treten bei, Quiz startet', async () => {
    for (const [p, n] of [[p1, 'Die Quizzards'], [p2, 'Team Fondue']]) { await p.goto(BASE + '/' + code); await sleep(300); await p.fill('#teamName', n); await p.click('#joinRoom'); await sleep(600); }
    await host.click('text=Dieses Quiz spielen'); await sleep(900);
    expect(await host.isVisible('.board'), 'kein Board');
  });
  await step('Multiple Choice: die Wahl lässt sich bis zum Aufdecken ändern', async () => {
    await host.click('button.qcell[aria-label="Geografie 200 Punkte"]'); await sleep(1000);
    await p1.click('#playerBody [data-mc="A"]'); await sleep(700);
    expect(await p1.isEnabled('#playerBody [data-mc="B"]'), 'Optionen nach der Wahl gesperrt');
    await p1.click('#playerBody [data-mc="B"]'); await sleep(900);
    const sub = Object.values(W.subs).find(s => s.team_id === team('Quizzards').id);
    expect(sub?.answer_text?.startsWith('B)'), 'Antwort nicht geändert: ' + sub?.answer_text);
    expect(await p1.isVisible('#playerBody .mc-opt.is-chosen[data-mc="B"]'), 'neue Wahl nicht markiert');
  });
  await step('«Zurück zum Board» fragt bei laufender Zeit nach, «Weiterspielen» bleibt bei der Frage', async () => {
    await host.click('text=Zurück zum Board'); await sleep(300);
    expect(/Zeit läuft noch/.test(await dlg(host) || ''), 'keine Rückfrage: ' + await dlg(host));
    expect(await host.evaluate(() => document.activeElement?.id) === 'dlgOk', 'Fokus nicht auf dem Hauptknopf');
    await host.click('#dlgCancel'); await sleep(300);
    expect(await host.isVisible('#hostQuestion .question-prompt'), 'Frage geschlossen');
  });
  await step('Offene Wertungen: Rückfrage und «Zurück zum Board» als Nebenknopf', async () => {
    await p2.click('#playerBody [data-mc="C"]'); await sleep(1200);
    expect(await host.isVisible('#hostQuestion .btn.secondary:has-text("Zurück zum Board")'), '«Zurück zum Board» ist noch Hauptknopf');
    await host.keyboard.press('b'); await sleep(300);
    expect(/2 Antworten sind noch nicht bewertet/.test(await dlg(host) || ''), 'Rückfrage fehlt: ' + await dlg(host));
    await host.click('#dlgOk'); await sleep(800);
    expect(await host.isVisible('.board'), 'nicht zurück auf dem Board');
  });
  await step('Gespielte Frage lässt sich nach Rückfrage nochmals öffnen', async () => {
    await host.click('button.qcell[aria-label^="Geografie 200 Punkte"]'); await sleep(300);
    expect(/schon gespielt/.test(await dlg(host) || ''), 'keine Rückfrage beim gespielten Feld');
    await host.click('#dlgOk'); await sleep(1000);
    expect(await host.isVisible('#hostQuestion .question-prompt'), 'Frage nicht geöffnet');
    await host.click('text=Zurück zum Board'); await sleep(300); if (await host.isVisible('#dlgOk')) await host.click('#dlgOk'); await sleep(700);
  });
  await step('Buzzer: Antwort wird immer getippt, dann bewertet', async () => {
    await host.click('button.qcell[aria-label="Musik 100 Punkte"]'); await sleep(1000);
    await p2.click('#buzzButton'); await sleep(1800);
    const tile = '#hostQuestion .submission:has-text("Fondue")';
    expect(!(await host.isVisible(tile + ' [aria-label^="Richtig"]')), 'Wertung schon vor der getippten Antwort');
    await p2.fill('#playerAnswer', 'Leonard Cohen'); await p2.click('#submitAnswer'); await sleep(900);
    await host.click(tile + ' [aria-label^="Richtig"]'); await sleep(800);
    expect(team('Fondue').score === 100, 'Punkte: ' + team('Fondue').score);
    await host.click('text=Zurück zum Board'); await sleep(300); if (await host.isVisible('#dlgOk')) await host.click('#dlgOk'); await sleep(700);
  });
  await step('Abmelden während des Spiels fragt nach, Gefahr-Fokus liegt auf «Abbrechen»', async () => {
    await host.click('#profileButton'); await host.click('#accountButton'); await sleep(300);
    expect(/Steuerung dieses Raums/.test(await dlg(host) || ''), 'keine Rückfrage beim Abmelden');
    expect(await host.evaluate(() => document.activeElement?.id) === 'dlgCancel', 'Fokus liegt nicht auf «Abbrechen»');
    await host.keyboard.press('Enter'); await sleep(400);
    expect(await host.isVisible('#host') && await host.$eval('#profileAvatar', el => el.classList.contains('is-signed')), 'trotzdem abgemeldet');
  });
  await step('Editor: Fehler erscheint bei der Frage, das Feld ist markiert', async () => {
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500); await host.click('#newQuiz'); await sleep(400);
    await host.fill('#quizTitle', 'Schutztest');
    await host.click('[data-format="0:0:estimate"]'); await sleep(200);
    await host.fill('[data-q="0:0:prompt"]', 'Wie hoch ist der Chasseral?'); await host.fill('[data-q="0:0:correct_answer"]', 'ziemlich hoch');
    await host.click('#saveQuiz'); await sleep(500);
    expect(await host.isVisible('.question-editor.has-error .q-error'), 'Fehler nicht bei der Frage');
    expect(await host.evaluate(() => document.activeElement?.dataset?.q) === '0:0:correct_answer', 'falsches Feld im Fokus');
  });
  await step('Frage löschen lässt sich rückgängig machen', async () => {
    const n = await host.locator('.cat-body .question-editor').count();
    await host.click('.question-editor[data-open="0:1"] summary'); await sleep(200);
    await host.click('.question-editor[data-open="0:1"] [aria-label="Frage löschen"]'); await sleep(300);
    expect(await host.locator('.cat-body .question-editor').count() === n - 1, 'nicht gelöscht');
    await host.click('#toast .toast-undo'); await sleep(300);
    expect(await host.locator('.cat-body .question-editor').count() === n, 'nicht wiederhergestellt');
  });
  await step('Entwurf übersteht ein Neuladen', async () => {
    await sleep(900); await host.reload(); await sleep(1200);
    if (await host.isVisible('#builder')) { if (!(await host.isVisible('#newQuiz'))) await host.click('#profileButton'); await host.click('#openBuilder'); } else await host.click('#profileButton'); await host.click('#openBuilder');
    await sleep(500); await host.click('#newQuiz'); await sleep(500);
    expect(/nicht gespeicherten Entwurf/.test(await dlg(host) || ''), 'kein Entwurf angeboten: ' + await dlg(host));
    await host.click('#dlgOk'); await sleep(500);
    expect(await host.inputValue('#quizTitle') === 'Schutztest' && await host.inputValue('[data-q="0:0:prompt"]').catch(() => '') !== null, 'Entwurf nicht wiederhergestellt: ' + await host.inputValue('#quizTitle'));
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
