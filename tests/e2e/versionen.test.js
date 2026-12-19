// Paket 2: Kategoriebild zugeklappt, Rückgängig/Wiederholen, Versionen, Entwurf-Warnung, ein «Quiz speichern»,
// Fusszeile des Team-Handys fixiert, Teamzeile mit Menü statt Stift und Papierkorb.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, shot, done } = runner('Versionen und Editor');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await W.attachContext(ctx, { user: true, name: 'host', autoConfirm: false });
  const p = await ctx.newPage();
  const qid = Object.keys(W.quizSets)[0];
  const openEditor = async () => { await p.click('#builderLibrary .library-item >> nth=0 >> text=Bearbeiten'); await sleep(700); };
  const answer = async (ok, timeout = 30000) => { await p.waitForSelector('#dlgModal:not(.hidden)', { timeout }); await p.click(ok ? '#dlgOk' : '#dlgCancel'); await sleep(300); };

  await step('Editor: ein «Quiz speichern», Leiste bleibt oben, Kategoriebild zugeklappt', async () => {
    await p.goto(BASE + '/'); await sleep(500);
    await p.click('#profileButton'); await p.click('#openBuilder'); await sleep(600); await openEditor();
    expect(await p.locator('#saveQuizBottom').count() === 0 && await p.isVisible('#addCategory'), 'unteres «Quiz speichern» noch da oder «+ Kategorie» fehlt');
    expect(await p.locator('.cat-look').count() === 0, 'Kategoriebild beim Laden offen');
    await p.click('[data-cat-look="0"]'); await sleep(150);
    expect(await p.isVisible('.cat-look') && (await p.textContent('[data-cat-look="0"]')).includes('▾'), 'Kategoriebild öffnet nicht');
    await p.click('[data-cat-look="0"]'); await sleep(150);
    expect(await p.locator('.cat-look').count() === 0 && (await p.textContent('[data-cat-look="0"]')).includes('▸'), 'Kategoriebild schliesst nicht');
    await p.mouse.wheel(0, 4000); await sleep(300);
    const top = await p.$eval('#saveQuiz', b => b.getBoundingClientRect().top);
    expect(top >= 0 && top < 80, 'Quiz speichern scrollt weg: ' + top);
    await shot(p, 've01-editor-unten');
  });

  await step('Rückgängig und Wiederholen (Schaltflächen und Tastatur)', async () => {
    const t0 = await p.inputValue('#quizTitle');
    expect(await p.isDisabled('#undoEdit'), 'Rückgängig ohne Änderung aktiv');
    await p.fill('#quizTitle', t0 + ' neu'); await sleep(900);
    await p.click('#categoryEditors .cat-head >> nth=1'); await sleep(100);
    await p.click('.cat-move-down >> nth=0').catch(() => {});
    await p.evaluate(() => { builderState.categories[0].title = 'Erdkunde'; markDirty(); renderCategoryEditors(); }); await sleep(100);
    await p.click('#undoEdit'); await sleep(150);
    expect(await p.evaluate(() => builderState.categories[0].title) === 'Geografie', 'Rückgängig stellt die Kategorie nicht wieder her');
    await p.click('body'); await p.keyboard.press('Control+z'); await sleep(150);
    expect(await p.inputValue('#quizTitle') === t0, 'Cmd/Ctrl+Z stellt den Titel nicht wieder her');
    await p.keyboard.press('Control+Shift+Z'); await sleep(150);
    expect(await p.inputValue('#quizTitle') === t0 + ' neu', 'Wiederholen klappt nicht');
    await p.click('#redoEdit'); await sleep(150);
    expect(await p.evaluate(() => builderState.categories[0].title) === 'Erdkunde', 'Wiederholen per Schaltfläche klappt nicht');
  });

  await step('Speichern legt Versionen an, Wiederherstellen mit Rückfrage', async () => {
    await p.click('#saveQuiz'); await sleep(800);
    expect((W.versions[qid] || []).length === 1, 'keine Version nach dem Speichern');
    await openEditor(); await answer(false, 800).catch(() => {});
    await p.click('#openVersions'); await sleep(500);
    expect(await p.locator('.version-row').count() === 1 && (await p.textContent('.version-row')).includes('25 Fragen'), 'Versionsliste falsch');
    await shot(p, 've02-versionen');
    await p.click('.version-row [data-restore]'); await p.waitForSelector('#dlgModal:not(.hidden)'); await sleep(120);
    expect(await p.evaluate(() => document.activeElement.id) === 'dlgCancel', 'Rückfrage: Abbrechen nicht vorausgewählt');
    await answer(true); await sleep(600);
    expect(W.quizSets[qid].categories[0].title === 'Geografie', 'Version nicht wiederhergestellt');
    expect((W.versions[qid] || []).length === 2 && W.versions[qid][0].board[0].title === 'Erdkunde', 'Stand vor dem Wiederherstellen fehlt in den Versionen');
    expect(await p.inputValue('#quizTitle') === W.quizSets[qid].title && await p.isHidden('#versionsModal'), 'Editor zeigt die wiederhergestellte Version nicht');
  });

  await step('Entwurf älter als die Version auf dem Server: deutliche Warnung, Server-Version vorausgewählt', async () => {
    const old = await p.evaluate(() => JSON.stringify({ t: Date.now() - 36e5, state: { ...builderState, title: 'Alter Entwurf' } }));
    await p.click('#editorCancel'); await sleep(300); await answer(true, 800).catch(() => {});
    await p.click('#profileButton'); await p.click('#openBuilder'); await sleep(500);
    await p.evaluate(([id, s]) => localStorage.setItem(`moquizDraft:${authUser.id}:${id}`, s), [qid, old]);
    await openEditor(); await p.waitForSelector('#dlgModal:not(.hidden)'); await sleep(120);
    const d = await p.evaluate(() => ({ warn: !document.getElementById('dlgWarn').classList.contains('hidden') && document.getElementById('dlgWarn').textContent, detail: document.getElementById('dlgDetail').textContent, focus: document.activeElement.id, cancel: document.getElementById('dlgCancel').textContent }));
    expect(d.warn && /neuer/.test(d.warn) && /Entwurf zuletzt geändert/.test(d.detail) && /Server/.test(d.detail), 'Warnung oder Zeitpunkte fehlen: ' + JSON.stringify(d));
    expect(d.focus === 'dlgCancel' && /Server/.test(d.cancel), 'Server-Version nicht vorausgewählt: ' + JSON.stringify(d));
    await shot(p, 've03-entwurf-warnung');
    await p.keyboard.press('Enter'); await sleep(300);
    expect(await p.inputValue('#quizTitle') !== 'Alter Entwurf', 'Enter übernimmt den alten Entwurf');
  });

  await step('Teamzeile: kein Stift und Papierkorb, Name öffnet Menü, keine seitliche Scrollleiste', async () => {
    await p.click('#editorCancel'); await sleep(200); await answer(true, 800).catch(() => {});
    await p.goto(BASE + '/'); await sleep(400); await p.click('#createRoom'); await sleep(800);
    const code = (await p.textContent('#hostCode')).trim();
    const pc = await browser.newContext({ ...devices['iPhone 13'], hasTouch: true }); await W.attachContext(pc, { name: 'team' });
    const ph = await pc.newPage(); await ph.goto(BASE + '/' + code); await sleep(500);
    await ph.fill('#teamName', 'Ein sehr langer Teamname mit Überlänge'); await ph.click('#joinRoom'); await sleep(800);
    const foot = await ph.evaluate(() => { const f = document.querySelector('.player-foot'), r = f.getBoundingClientRect(); return { pos: getComputedStyle(f).position, gap: Math.round(innerHeight - r.bottom) }; });
    expect(foot.pos === 'fixed' && foot.gap === 0, 'Fusszeile nicht unten fixiert: ' + JSON.stringify(foot));
    await shot(ph, 've04-handy-fuss');
    await p.click('text=Dieses Quiz spielen'); await sleep(900);
    expect(await p.locator('#hostTeams .icon-btn').count() === 0, 'Stift oder Papierkorb noch da');
    await p.click('#hostBoard button.qcell >> nth=0'); await sleep(900);
    const sx = await p.$eval('#hostTeams', e => e.scrollWidth - e.clientWidth);
    expect(sx <= 0, 'Teamliste hat seitlichen Überlauf: ' + sx);
    await p.click('#hostTeams [data-team-menu]', { position: { x: 12, y: 10 } }); await sleep(150);
    expect(await p.isVisible('#teamMenu') && (await p.textContent('#teamMenu')).includes('Umbenennen') && (await p.textContent('#teamMenu')).includes('Entfernen'), 'Menü am Teamnamen fehlt');
    await shot(p, 've05-teammenue');
    await p.keyboard.press('Escape'); await sleep(100);
    expect(!(await p.isVisible('#teamMenu')), 'Esc schliesst das Teammenü nicht');
    await p.click('#hostTeams [data-team-menu]', { position: { x: 12, y: 10 } }); await p.click('#teamMenu >> text=Entfernen'); await p.waitForSelector('#dlgModal:not(.hidden)');
    expect((await p.textContent('#dlgText')).includes('entfernen?'), 'Entfernen fragt nicht nach');
    await answer(false);
    await pc.close();
  });

  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
