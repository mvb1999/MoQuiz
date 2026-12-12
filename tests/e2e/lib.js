// Gemeinsame Hilfsfunktionen für die Oberflächentests.
const fs = require('fs');
const path = require('path');
const { PORT } = require('./backend');

const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.MOQUIZ_SHOTS ? path.resolve(process.env.MOQUIZ_SHOTS) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

function runner(name) {
  let fails = 0, passed = 0;
  return {
    async step(label, fn) {
      try { await fn(); passed++; console.log('OK  ', label); }
      catch (e) { fails++; console.log('FAIL', label, '->', (process.env.MOQUIZ_DEBUG ? String(e.message || e).split('\n').slice(0, 12).join(' | ') : String(e.message || e).split('\n')[0])); }
    },
    async shot(page, file, full = false) { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, file + '.png'), fullPage: full }).catch(() => {}); },
    done() { console.log(`${name}: ${passed} bestanden, ${fails} fehlgeschlagen`); return fails; },
  };
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
// Haben alle geantwortet, deckt MOQUIZ selbst auf; sonst den Knopf drücken
async function reveal(host) { const b = host.locator('text=Antworten jetzt aufdecken'); if (await b.isVisible()) { await b.click(); await sleep(600); } }

module.exports = { BASE, sleep, runner, expect, reveal };
