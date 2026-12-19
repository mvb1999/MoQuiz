// Editor, Handy-Steuerung, Wiederaufnahme nach Neuladen und Sonderfälle.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Editor und Sonderfälle');
  const phone = devices['iPhone 13'];
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage();
  host.on('dialog', d => d.accept());
  await host.goto(BASE + '/'); await sleep(500);

  await step('Quiz erstellen und speichern', async () => {
    expect(!(await host.$('#homeBuilder')), 'Startseite zeigt noch «Quiz erstellen»');
    await host.click('#profileButton'); await host.click('#openBuilder'); await sleep(500);
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Test Städte');
    await host.fill('[data-cat-title="0"]', 'Städte');
    await host.fill('[data-q="0:0:prompt"]', 'Hauptstadt der Schweiz?');
    await host.fill('[data-q="0:0:correct_answer"]', 'Bern');
    expect(await host.isVisible('#dirtyNote'), 'Hinweis «Nicht gespeichert» fehlt');
    await host.click('#saveQuiz'); await sleep(700);
    const q = JSON.parse(W.log.filter(l => l[0] === 'save').pop()[1])[0].questions[0];
    expect(q.prompt === 'Hauptstadt der Schweiz?', 'Frage ' + JSON.stringify(q.prompt));
    expect(q.correct_answer === 'Bern', 'Lösung ' + q.correct_answer);
  });
  await step('Gespeichertes Quiz wird wieder geladen', async () => {
    await host.click('.library-item:has-text("Test Städte") >> text=Bearbeiten'); await sleep(500);
    await host.click('.question-editor summary'); await sleep(200);
    expect(await host.inputValue('[data-q="0:0:correct_answer"]') === 'Bern', 'Lösung nicht geladen');
    await host.fill('[data-q="0:0:prompt"]', 'Hauptstadt der Schweiz (Bundesstadt)?');
    const before = (await host.evaluate(() => window.__dialogs || [])).length;
    await host.click('#editorCancel'); await sleep(300);
    const dl = await host.evaluate(() => window.__dialogs || []);
    expect(dl.length === before + 1 && dl.at(-1).includes('verwerfen'), 'keine Warnung bei ungespeicherten Änderungen');
  });
  await step('Wer antwortet gilt für die ganze Kategorie', async () => {
    await host.click('#newQuiz'); await sleep(300);
    expect(await host.locator('[data-q$=":question_type"]').count() === 0, 'Auswahl pro Frage noch da');
    await host.fill('#quizTitle', 'Buzzerrunde');
    expect(await host.getAttribute('[data-cat-type="0:all"]', 'aria-pressed') === 'true', 'Standard ist nicht «Alle antworten»');
    await host.click('[data-cat-type="0:buzzer"]'); await sleep(200);
    expect((await host.textContent('[data-cat-toggle="0"] .cat-count')).includes('Buzzer'), 'Kopf zeigt die Art nicht');
    await host.fill('[data-q="0:0:prompt"]', 'Wer war zuerst?'); await host.fill('[data-q="0:0:correct_answer"]', 'Ich');
    await host.click('#saveQuiz'); await sleep(700);
    const cats = JSON.parse(W.log.filter(l => l[0] === 'save').pop()[1]);
    expect(cats[0].questions.every(q => q.question_type === 'buzzer'), 'Kategorie 1: ' + cats[0].questions.map(q => q.question_type));
    expect(cats.slice(1).every(c => c.questions.every(q => q.question_type === 'all')), 'andere Kategorien verändert');
    await host.click('.library-item:has-text("Buzzerrunde") >> text=Bearbeiten'); await sleep(500);
    expect(await host.getAttribute('[data-cat-type="0:buzzer"]', 'aria-pressed') === 'true', 'Art nach dem Laden falsch');
    await shot(host, 'ed-kategorie-art', true);
    await host.click('#editorCancel'); await sleep(300);
  });
  await step('Multiple Choice erstellen, speichern und wieder laden', async () => {
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Test MC');
    await host.fill('[data-q="0:0:prompt"]', 'Hauptstadt der Schweiz?');
    await host.click('[data-format="0:0:mc"]'); await sleep(200);
    await host.fill('[data-opt="0:0:0"]', 'Zürich'); await host.fill('[data-opt="0:0:2"]', 'Bern'); await host.fill('[data-opt="0:0:3"]', 'Genf');
    await host.check('[data-correct="0:0:2"]');
    await host.click('#saveQuiz'); await sleep(700);
    const q = JSON.parse(W.log.filter(l => l[0] === 'save').pop()[1])[0].questions[0];
    expect(q.prompt === 'Hauptstadt der Schweiz?\n\nA) Zürich\nB) Bern\nC) Genf', 'Frage ' + JSON.stringify(q.prompt));
    expect(q.correct_answer === 'B) Bern', 'Lösung ' + q.correct_answer);
    await host.click('.library-item:has-text("Test MC") >> text=Bearbeiten'); await sleep(500);
    await host.click('.question-editor summary'); await sleep(200);
    expect(await host.inputValue('[data-opt="0:0:1"]') === 'Bern' && await host.isChecked('[data-correct="0:0:1"]'), 'Optionen nicht wieder erkannt');
    await shot(host, 'ed-mc', true);
    await host.click('[data-opt="0:0:0"]'); await host.fill('[data-opt="0:0:0"]', ''); await host.fill('[data-opt="0:0:1"]', '');
    await host.click('#saveQuiz'); await sleep(300);
    expect((await host.textContent('#builderError')).includes('mindestens zwei'), 'keine Meldung bei zu wenig Optionen');
    await host.click('#editorCancel'); await sleep(300);
  });
  await step('Schätzfrage mit Einheit erstellen und wieder laden', async () => {
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Schätzen');
    await host.fill('[data-q="0:0:prompt"]', 'Wie schwer ist ein afrikanischer Elefant?');
    await host.click('[data-format="0:0:estimate"]'); await sleep(200);
    await host.fill('[data-q="0:0:correct_answer"]', 'ziemlich schwer'); await host.fill('[data-q="0:0:unit"]', 'kg');
    expect((await host.textContent('[data-est-note="0:0"]')).includes('Angabe in kg'), 'Vorschau der Einheit fehlt');
    await host.click('#saveQuiz'); await sleep(300);
    expect((await host.textContent('#builderError')).includes('muss eine Zahl sein'), 'keine Meldung bei Text als Lösung');
    await host.fill('[data-q="0:0:correct_answer"]', "6'000");
    await host.click('#saveQuiz'); await sleep(700);
    const q = JSON.parse(W.log.filter(l => l[0] === 'save').pop()[1])[0].questions[0];
    expect(q.prompt === 'Wie schwer ist ein afrikanischer Elefant?\n\nAngabe in kg' && q.correct_answer === "6'000", 'gespeichert: ' + JSON.stringify(q));
    await host.click('.library-item:has-text("Schätzen") >> text=Bearbeiten'); await sleep(500);
    await host.click('.question-editor summary'); await sleep(200);
    expect(await host.getAttribute('[data-format="0:0:estimate"]', 'aria-pressed') === 'true' && await host.inputValue('[data-q="0:0:unit"]') === 'kg'
      && await host.inputValue('[data-q="0:0:prompt"]') === 'Wie schwer ist ein afrikanischer Elefant?', 'Schätzfrage nicht wieder erkannt');
    await shot(host, 'ed-schaetzen', true);
    await host.click('#editorCancel'); await sleep(300);
  });
  await step('Aufzählfrage: Ortschaften und eigene Liste', async () => {
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Aufzählen');
    await host.fill('[data-q="0:0:prompt"]', 'Nenne Ortschaften der Schweiz.');
    await host.click('[data-format="0:0:list"]'); await sleep(200);
    expect(await host.getAttribute('[data-list-src="0:0:ch"]', 'aria-pressed') === 'true', 'Ortschaften nicht vorgewählt');
    await host.click('.question-editor[data-open="0:1"] summary .q-prev'); await sleep(200);
    await host.fill('[data-q="0:1:prompt"]', 'Nenne Kantone.');
    await host.click('[data-format="0:1:list"]'); await sleep(200);
    await host.click('[data-list-src="0:1:custom"]'); await sleep(200);
    await host.fill('[data-q="0:1:listText"]', 'Zürich\n\nGenf / Genève\nTessin / Ticino\n');
    expect((await host.textContent('[data-list-note="0:1"]')).includes('3 Antworten'), 'Zähler der Liste');
    await host.click('#saveQuiz'); await sleep(700);
    const qs = JSON.parse(W.log.filter(l => l[0] === 'save').pop()[1])[0].questions;
    expect(qs[0].prompt === 'Nenne Ortschaften der Schweiz.\n\nAufzählen: so viele wie möglich' && qs[0].correct_answer === '@ortschaften-ch', 'Ortschaften: ' + JSON.stringify(qs[0]));
    expect(qs[1].correct_answer === 'Zürich\nGenf / Genève\nTessin / Ticino', 'eigene Liste: ' + JSON.stringify(qs[1].correct_answer));
    await host.click('.library-item:has-text("Aufzählen") >> text=Bearbeiten'); await sleep(500);
    await host.click('.question-editor[data-open="0:1"] summary .q-prev'); await sleep(200);
    expect(await host.getAttribute('[data-list-src="0:1:custom"]', 'aria-pressed') === 'true' && (await host.inputValue('[data-q="0:1:listText"]')).includes('Tessin / Ticino'), 'eigene Liste nicht wieder geladen');
    await shot(host, 'ed-aufzaehlen', true);
    await host.click('#editorCancel'); await sleep(300);
  });
  await step('Reihum: eigene Liste, immer alle Teams, wird wieder geladen', async () => {
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Reihum');
    await host.click('[data-cat-type="0:buzzer"]'); await sleep(200);
    await host.fill('[data-q="0:0:prompt"]', 'Nennt deutsche Rapper.');
    await host.click('[data-format="0:0:chain"]'); await sleep(200);
    expect((await host.textContent('.question-editor[data-open="0:0"]')).includes('10 Sekunden pro Zug'), 'Erklärung zu Reihum fehlt');
    await host.click('[data-list-src="0:0:custom"]'); await sleep(200);
    await host.fill('[data-q="0:0:listText"]', 'Haftbefehl\nApache 207\nShirin David');
    await host.click('#saveQuiz'); await sleep(700);
    const q0 = JSON.parse(W.log.filter(l => l[0] === 'save').pop()[1])[0].questions[0];
    expect(q0.prompt === 'Nennt deutsche Rapper.\n\nReihum: 10 Sekunden pro Team' && q0.correct_answer === 'Haftbefehl\nApache 207\nShirin David' && q0.question_type === 'all', 'gespeichert: ' + JSON.stringify(q0));
    await host.click('.library-item:has-text("Reihum") >> text=Bearbeiten'); await sleep(500);
    expect(await host.getAttribute('[data-format="0:0:chain"]', 'aria-pressed') === 'true' && (await host.inputValue('[data-q="0:0:listText"]')).includes('Apache 207'), 'Reihum nicht wieder geladen');
    await host.click('#editorCancel'); await sleep(300);
  });
  await step('Fragen verschieben: die Punkte bleiben am Platz', async () => {
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Verschieben');
    await host.fill('[data-q="0:0:prompt"]', 'Eigentlich schwer'); await host.fill('[data-q="0:0:correct_answer"]', 'x');
    await host.click('[data-move="0:0:1"]'); await sleep(200);
    const rows = async () => host.$$eval('.cat-body .question-editor summary', els => els.map(e => e.querySelector('.q-pts').textContent + ' ' + e.querySelector('.q-prev').textContent));
    let r = await rows();
    expect(r[0] === '100 Noch leer' && r[1] === '200 Eigentlich schwer', 'nach «Nach unten»: ' + JSON.stringify(r));
    expect(await host.isDisabled('[data-move="0:0:-1"]') && await host.isDisabled('[data-move="0:4:1"]'), 'Pfeile am Rand nicht gesperrt');
    await host.click('.question-editor[open] summary .q-prev'); await sleep(200);   // zuklappen, damit alle Zeilen sichtbar sind
    await host.locator('[data-drag="0:1"]').dragTo(host.locator('[data-drop="0:4"]')); await sleep(300);
    r = await rows();
    expect(r[4] === '500 Eigentlich schwer' && r[1] === '200 Noch leer', 'nach dem Ziehen: ' + JSON.stringify(r));
    await host.click('[data-move="0:4:-1"]'); await sleep(200);
    r = await rows(); expect(r[3] === '400 Eigentlich schwer', 'nach «Nach oben»: ' + JSON.stringify(r));
    await host.click('#saveQuiz'); await sleep(700);
    const qs = JSON.parse(W.log.filter(l => l[0] === 'save').pop()[1])[0].questions;
    expect(qs.map(q => q.points).join() === '100,200,300,400,500' && qs[3].prompt === 'Eigentlich schwer', 'gespeichert: ' + qs.map(q => q.points + ':' + q.prompt).join(' | '));
    await shot(host, 'ed-verschieben', true);
  });
  await step('Kategorien verschieben: Reihenfolge auf dem Board', async () => {
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Spalten');
    await host.fill('#cat-0', 'Erste'); await sleep(100);
    const cats = async () => host.$$eval('#categoryEditors .cat-name', els => els.map(e => e.textContent));
    await host.click('[data-cat-move="0:1"]'); await sleep(200);
    let r = await cats();
    expect(r[1] === 'Erste' && r[0] !== 'Erste', 'nach «Nach unten»: ' + r.join(' | '));
    expect(await host.inputValue('#cat-1') === 'Erste', 'offene Kategorie bleibt nach dem Verschieben nicht offen');
    expect(await host.isDisabled('[data-cat-move="0:-1"]') && await host.isDisabled(`[data-cat-move="${r.length - 1}:1"]`), 'Pfeile am Rand nicht gesperrt');
    await host.click('[data-cat-toggle="1"]'); await sleep(200);
    await host.locator('[data-cat-drag="1"]').dragTo(host.locator(`[data-cat-drop="${r.length - 1}"] .cat-head`)); await sleep(300);
    r = await cats(); expect(r[r.length - 1] === 'Erste', 'nach dem Ziehen: ' + r.join(' | '));
    await host.click(`[data-cat-move="${r.length - 1}:-1"]`); await sleep(200);
    r = await cats(); expect(r[r.length - 2] === 'Erste', 'nach «Nach oben»: ' + r.join(' | '));
    await host.click('#saveQuiz'); await sleep(700);
    const board = JSON.parse(W.log.filter(l => l[0] === 'save').pop()[1]);
    expect(board.map(c => c.title).join('|') === r.join('|'), 'gespeichert: ' + board.map(c => c.title).join(' | '));
    await shot(host, 'ed-kategorien', true);
  });
  await step('Prüfung: Bildfrage braucht ein Bild', async () => {
    await host.click('#newQuiz'); await sleep(300);
    await host.fill('#quizTitle', 'Kaputt'); await host.fill('[data-q="0:0:prompt"]', 'Frage');
    await host.click('[data-format="0:0:image"]'); await sleep(100);
    await host.fill('[data-q="0:0:correct_answer"]', 'Antwort');
    await host.click('#saveQuiz'); await sleep(300);
    expect((await host.textContent('#builderError')).includes('Bitte ein Bild'), 'keine Fehlermeldung');
    await host.click('#editorCancel'); await sleep(200);
    await host.click('#builderBack'); await sleep(300);
  });

  let code;
  await step('Steuerung aufs Handy übernehmen', async () => {
    await host.click('#createRoom'); await sleep(700);
    code = (await host.textContent('#hostCode')).trim();
    await host.click('text=Dieses Quiz spielen >> nth=0'); await sleep(800);
    await host.click('#phoneControl'); await sleep(300);
    const link = await host.evaluate(() => controlLink());
    const phoneCtx = await browser.newContext({ ...phone, hasTouch: true });
    await W.attachContext(phoneCtx, { user: true, name: 'phoneHost' });
    const ph = await phoneCtx.newPage(); ph.on('dialog', d => d.accept());
    await ph.goto(link); await sleep(1000);
    expect(await ph.isVisible('#host'), 'Handy nicht in der Steuerung');
    expect(!ph.url().includes('#'), 'Schlüssel bleibt in der Adresse');
    await host.click('#closePhone');
  });
  await step('Spieler kommt nach Neuladen zurück ins Spiel', async () => {
    const pCtx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(pCtx, { name: 'p' });
    const p = await pCtx.newPage();
    await p.goto(BASE + '/' + code); await p.fill('#teamName', 'Reloader'); await p.click('#joinRoom'); await sleep(700);
    await p.reload(); await sleep(900);
    expect(await p.isVisible('#player'), 'nicht wieder im Spiel');
    await p.goto(BASE + '/ZZZZ'); await sleep(600);
    expect(await p.isVisible('#home') && await p.inputValue('#joinCode') === 'ZZZZ', 'anderer Code zeigt kein Beitrittsformular');
    await p.fill('#teamName', 'X'); await p.click('#joinRoom'); await sleep(500);
    expect((await p.textContent('#joinError')).includes('nicht gefunden'), 'keine Fehlermeldung');
  });
  await step('Beamer ohne Schlüssel zeigt Hinweis', async () => {
    const c = await browser.newContext(); await W.attachContext(c, { name: 'lonely' });
    const s = await c.newPage(); await s.goto(BASE + '/?beamer'); await sleep(500);
    expect((await s.textContent('#screenBody')).includes('Host-Steuerung'), 'kein Hinweis');
  });
  await step('Host schliesst den Raum', async () => {
    await host.click('#leaveHost'); await sleep(400);
    expect(await host.isVisible('#home'), 'nicht auf der Startseite');
    await host.reload(); await sleep(600); expect(await host.isVisible('#home'), 'Raum nach Neuladen wieder offen');
  });

  await browser.close(); server.close();
  process.exit(done() ? 1 : 0);
})();
