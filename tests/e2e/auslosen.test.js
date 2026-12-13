// Teams auslosen: Host lost in der Lobby aus, der Beamer zeigt die Ziehung, die Handys tippen ihr Team an.
const { chromium, devices } = require('playwright');
const { startServer, createWorld } = require('./backend');
const { BASE, sleep, runner, expect } = require('./lib');

const NAMES = ['Anna', 'Ben', 'Carla', 'Dario', 'Eva', 'Fabio', 'Gina', 'Hugo', 'Ines'];

(async () => {
  const server = await startServer();
  const W = createWorld();
  const browser = await chromium.launch();
  const { step, done, shot } = runner('Teams auslosen');

  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await W.attachContext(hostCtx, { user: true, name: 'host' });
  const host = await hostCtx.newPage();
  const phone = devices['iPhone 13'];
  const mk = async name => { const ctx = await browser.newContext({ ...phone, hasTouch: true }); await W.attachContext(ctx, { name }); return ctx.newPage(); };
  const p1 = await mk('p1'), p2 = await mk('p2'), p3 = await mk('p3');
  const overflow = (page) => page.evaluate(() => { const d = document.documentElement; return Math.max(d.scrollHeight, document.body.scrollHeight) - innerHeight; });
  const drawn = () => Object.values(W.teams).filter(t => t.members);
  let code, screen;

  await step('Host wählt «Auslosen», tippt Namen und lost drei Teams aus', async () => {
    await host.goto(BASE + '/'); await sleep(400);
    await host.click('#createRoom'); await sleep(800);
    code = (await host.textContent('#hostCode')).trim();
    [screen] = await Promise.all([hostCtx.waitForEvent('page'), host.click('#openScreen')]);
    await screen.setViewportSize({ width: 1920, height: 1080 }); await sleep(600);
    expect(await host.isVisible('#teamsCard') && !(await host.isVisible('#drawNames')), 'Teams-Karte fehlt oder Formular schon offen');
    await host.click('#teamsCard .teams-head button:has-text("Auslosen")'); await sleep(300);
    await host.fill('#drawNames', NAMES.join('\n'));
    await host.fill('#drawCount', '3'); await sleep(100);
    expect((await host.textContent('#drawN')).includes('9 Namen: 3 Teams mit 3 Personen'), 'Vorschau: ' + await host.textContent('#drawN'));
    await shot(host, 'au00-host-formular');
    await host.setViewportSize({ width: 1280, height: 650 }); await sleep(200); { const o = await overflow(host); expect(o <= 1, `Formular 1280x650 ${o} px zu hoch`); } await host.setViewportSize({ width: 1440, height: 900 });
    await host.click('#drawGo'); await sleep(900);
    const d = drawn();
    expect(d.length === 3 && d.every(t => t.members.length === 3 && t.claimed === false), 'Auslosung: ' + d.map(t => t.name + ':' + t.members.join('+')).join(' | '));
    expect(new Set(d.flatMap(t => t.members)).size === 9, 'nicht alle Namen verteilt');
    expect(await host.locator('.draw-team').count() === 3 && (await host.textContent('.draw-sum')).includes('0 von 3'), 'Host zeigt die Teams nicht');
  });
  await step('Beamer: erst alle Namen im Lostopf, dann die Ziehung in die Teams, danach Lobby mit QR-Code', async () => {
    await sleep(400);
    expect(await screen.isVisible('#drawShow'), 'Beamer zeigt keine Auslosung');
    expect(await screen.locator('#drawShow .ds-pool .ds-chip').count() === 9, 'Lostopf zeigt nicht alle Namen: ' + await screen.locator('#drawShow .ds-pool .ds-chip').count());
    expect(await screen.locator('#drawShow .ds-slot.is-filled').count() === 0, 'Teams sind schon gefüllt, bevor gezogen wird');
    await sleep(900); await shot(screen, 'au01a-beamer-lostopf');
    let filled = 0, pool = 9;
    for (let i = 0; i < 60 && !(await screen.isVisible('#drawShow.is-done')); i++) {
      await sleep(250);
      filled = await screen.locator('#drawShow .ds-slot.is-filled').count();
      pool = await screen.locator('#drawShow .ds-pool .ds-chip').count();
      if (filled === 4) await shot(screen, 'au01b-beamer-ziehung');
    }
    expect(await screen.isVisible('#drawShow.is-done'), 'Ziehung endet nicht');
    const slots = await screen.$$eval('#drawShow .ds-slot', els => els.map(e => e.dataset.t + ':' + e.textContent));
    const want = drawn().flatMap((t, ti) => t.members.map(m => ti + ':' + m));
    expect(JSON.stringify(slots.sort()) === JSON.stringify(want.sort()), 'Ziehung passt nicht zur Auslosung: ' + slots.join(', '));
    expect(await screen.locator('#drawShow .ds-pool .ds-chip').count() === 0, 'Lostopf ist am Ende nicht leer');
    const fit = await screen.evaluate(() => [...document.querySelectorAll('.ds-pool,.ds-teams')].every(e => e.scrollHeight <= e.clientHeight + 1));
    expect(fit, 'Auslosung passt nicht ins Bild');
    await shot(screen, 'au01c-beamer-teams');
    for (let i = 0; i < 24 && await screen.isVisible('#drawShow'); i++) await sleep(250);
    expect(!(await screen.isVisible('#drawShow')), 'Show blendet nicht aus');
    expect(await screen.locator('.sd-team').count() === 3 && (await screen.locator('.sd-members span').count()) === 9, 'Teams fehlen in der Lobby');
    expect(await screen.isVisible('.scr-qr'), 'QR-Code fehlt');
    for (const [w, h] of [[1024, 768], [1280, 720], [1920, 1080]]) { await screen.setViewportSize({ width: w, height: h }); await sleep(200); const o = await overflow(screen); expect(o <= 1, `Beamer ${w}x${h} ${o} px zu hoch`); }
    await screen.setViewportSize({ width: 1920, height: 1080 });
  });
  await step('Handy tippt sein Team an und gibt ihm einen eigenen Namen', async () => {
    await p1.goto(BASE + '/' + code); await sleep(900);
    expect(await p1.locator('.dp-team').count() === 3, 'Handy zeigt die ausgelosten Teams nicht');
    expect(!(await p1.isVisible('#teamName')) && !(await p1.isVisible('#joinRoom')), 'Namensfeld sollte erst nach dem Antippen erscheinen');
    for (const [w, h] of [[375, 548], [390, 664]]) { await p1.setViewportSize({ width: w, height: h }); await sleep(150); const o = await overflow(p1); expect(o <= 1, `Teamliste ${w}x${h} ${o} px zu hoch`); }
    await p1.setViewportSize({ width: 390, height: 664 });
    await shot(p1, 'au02-handy-liste');
    const first = drawn()[0];
    await p1.click(`.dp-team[data-dp="${first.id}"]`); await sleep(200);
    expect(await p1.isVisible('#teamName') && await p1.getAttribute('#teamName', 'placeholder') === first.name, 'Name lässt sich nicht anpassen');
    expect((await p1.textContent('.dp-chosen')).includes(first.members[0]), 'gewähltes Team nicht sichtbar');
    await p1.fill('#teamName', 'Die Füchse'); await p1.click('#joinRoom'); await sleep(900);
    expect(await p1.isVisible('#player') && (await p1.textContent('.lobby-members')).includes(first.members[0]), 'Handy nicht in der Lobby oder Mitglieder fehlen');
    expect(W.teams[first.id].claimed && W.teams[first.id].name.endsWith('Die Füchse'), 'Team nicht übernommen: ' + W.teams[first.id].name);
    await sleep(300);
    expect((await host.textContent('.draw-sum')).includes('1 von 3') && (await host.textContent('#hostTeams')).includes('Die Füchse'), 'Host sieht das beigetretene Team nicht');
    expect((await screen.textContent('.scr-draw')).includes('Die Füchse'), 'Beamer zeigt das beigetretene Team nicht');
  });
  await step('Besetzte Teams sind gesperrt, ohne Namen bleibt der Name aus der Auslosung', async () => {
    await p2.goto(BASE + '/' + code); await sleep(900);
    const [first, second] = drawn();
    expect(await p2.isDisabled(`.dp-team[data-dp="${first.id}"]`), 'besetztes Team ist nicht gesperrt');
    await p2.click(`.dp-team[data-dp="${second.id}"]`); await sleep(150); await p2.click('#joinRoom'); await sleep(900);
    expect(W.teams[second.id].claimed && W.teams[second.id].name.endsWith(second.draw_name), 'Name aus der Auslosung fehlt: ' + W.teams[second.id].name);
  });
  await step('Host gibt ein Team frei: das Handy kommt zurück zur Teamliste', async () => {
    const second = drawn()[1];
    await host.click(`.draw-team:has-text("${second.members[0]}") button:has-text("Freigeben")`); await sleep(1200);
    expect(W.teams[second.id].claimed === false && W.teams[second.id].name === second.draw_name, 'Team nicht freigegeben');
    expect(await p2.isVisible('#home') && (await p2.textContent('#joinError')).includes('neu eingeteilt'), 'Handy bekommt keinen Hinweis');
    await sleep(300);
    expect(!(await p2.isDisabled(`.dp-team[data-dp="${second.id}"]`)), 'freigegebenes Team ist noch gesperrt');
    await p2.click(`.dp-team[data-dp="${second.id}"]`); await p2.click('#joinRoom'); await sleep(900);
    expect(W.teams[second.id].claimed, 'Team lässt sich nicht erneut übernehmen');
  });
  await step('«Raum verlassen» in der Lobby macht das Team wieder frei', async () => {
    const second = drawn()[1];
    await p2.click('#leavePlayer'); await sleep(900);
    expect(W.teams[second.id].claimed === false && await p2.isVisible('#home'), 'Verlassen gibt das Team nicht frei');
    await p2.click(`.dp-team[data-dp="${second.id}"]`); await p2.click('#joinRoom'); await sleep(900);
  });
  await step('Spontanes Team tritt über «Eigenes Team» normal bei', async () => {
    await p3.goto(BASE + '/' + code); await sleep(900);
    await p3.click('#drawOwn'); await sleep(150);
    expect(await p3.isVisible('#teamName') && !(await p3.isVisible('#drawPick')), 'Eigenes Team zeigt das normale Formular nicht');
    await p3.fill('#teamName', 'Spontan'); await p3.click('#joinRoom'); await sleep(900);
    expect(Object.values(W.teams).some(t => t.name.endsWith('Spontan') && !t.members), 'spontanes Team fehlt');
    await shot(host, 'au03-host-lobby', true);
    for (const [w, h] of [[1280, 650], [1440, 790]]) { await host.setViewportSize({ width: w, height: h }); await sleep(200); const o = await overflow(host); expect(o <= 1, `Host-Lobby ${w}x${h} ${o} px zu hoch`); }
    await host.setViewportSize({ width: 1440, height: 900 });
  });
  await step('Spielstart: das unbesetzte Team fällt weg', async () => {
    W.dialogs = [];
    await host.click('text=Dieses Quiz spielen'); await sleep(1200);
    const texts = await host.evaluate(() => window.__dialogs || []);
    expect(texts.some(t => t.includes('noch nicht beigetreten')), 'keine Rückfrage zum unbesetzten Team: ' + JSON.stringify(texts));
    const left = Object.values(W.teams).filter(t => t.room_id === Object.values(W.rooms).find(r => r.code === code).id);
    expect(left.length === 3 && left.every(t => t.claimed !== false), 'Teams nach dem Start: ' + left.map(t => t.name).join(', '));
    expect(await host.locator('#hostTeams .teamrow').count() === 3, 'Host zeigt nicht drei Teams');
  });
  const failed = done();
  await browser.close(); server.close();
  process.exit(failed ? 1 : 0);
})();
