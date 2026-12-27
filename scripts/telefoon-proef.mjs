// PROEF, geen deel van het spel. Maakt losse schermafbeeldingen van telefoon.html zoals een iPhone 15 ze toont.
//   npx vite --port 5192   en daarna   node scripts/telefoon-proef.mjs <map> [naam ...]
// Zo'n afbeelding is het spel in Chrome met de maat, het aanraken en de veilige randen van een iPhone. Safari zelf is het niet.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const CHROME = process.env.CHROME ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.PROEF ?? 'http://localhost:5192/telefoon.html';
const [out = 'foto', ...only] = process.argv.slice(2);
const SIZES = {
  liggend: { width: 852, height: 340, safe: { top: 0, left: 59, right: 59, bottom: 21 } },
  staand: { width: 393, height: 660, safe: { top: 0, left: 0, right: 0, bottom: 0 } },
  // Geopend vanaf het beginscherm.
  liggendVol: { width: 852, height: 393, safe: { top: 0, left: 59, right: 59, bottom: 21 } },
  staandVol: { width: 393, height: 852, safe: { top: 59, left: 0, right: 0, bottom: 34 } },
};

const lobby = `
  proef.guest('Pim', 'frog'); proef.guest('Noor', 'chicken-white'); proef.guest('Daan', 'hedgehog');
  const all = proef.game.room.visitors;
  const place = (id, x, z, yaw) => Object.assign(all.get(id).state = { ...all.get(id).state }, { x, z, yaw, y: proef.game.room.map.terrain(x, z), vx: 0, vy: 0, vz: 0 });
  const bowl = proef.game.room.map.interactables.find(({ id }) => id === 'petryk');
  place(0, bowl.x + 0.1, bowl.z + 0.5, 0); place(1, bowl.x + 1.5, bowl.z - 1.2, 2.4); place(2, bowl.x + 2.6, bowl.z - 0.4, 1.2); place(3, bowl.x - 0.9, bowl.z - 1.6, 3);
  proef.game.controls.look.face(-0.25);`;
const start = (mode) => `${lobby}
  proef.game.room.setMode('${mode}');
  Object.assign(proef.game.room.rules, { phase: 'countdown', timeLeft: 0.02 });`;
const playing = `proef.game.room.round?.phase === 'playing' && !proef.game.loading.isOpen`;
const tired = `(() => { const body = proef.game.room.game.bodyOf(0); body.state = { ...body.state, stamina: { ...body.state.stamina, left: 9500 } }; })();`;
/** Iedereen op een vaste plek en AI-dieren stil, zodat 'nu' en 'voorstel' hetzelfde laten zien. */
const still = (yaw, spots) => `(() => {
  const { game } = proef.game.room;
  game.roam = () => {};
  const actors = [...game.actors].sort((a, b) => (a.player ?? 9) - (b.player ?? 9) || a.body.kind.localeCompare(b.body.kind));
  ${JSON.stringify(spots)}.forEach(([x, z, turn], i) => { const { body } = actors[i] ?? {}; if (body) body.state = { ...body.state, x, z, y: game.map.terrain(x, z), yaw: turn, vx: 0, vz: 0 }; });
  if (game.fighters) actors.forEach((actor, i) => { const fighter = game.fighters.get(actor); fighter.hearts = [2, 3, 1, 2, 3, 2, 3, 1][i]; fighter.safeLeft = 60; });
  proef.game.controls.look.face(${yaw});
})();`;
const YARD = still(0.4, [[-0.2, 1.4, 0.4], [-1.4, -0.6, 0.6], [1.3, -0.8, 1.4], [-0.6, -1.9, 2.6], [-2.7, 0.1, -2], [0.3, -2.4, 1], [2.2, -1.8, 2], [-3, 1.2, 0]]);
const ORCHARD = still(3, [[-1, 3.2, 3], [-3, 4.7, -1], [0.1, 4.7, 1.8], [1.7, 5.2, 1], [-3.4, 5.6, 2], [1.8, 4.2, 0.5], [-0.4, 6.6, 2.2]]);
const petryk = `
  const { game } = proef.game.room; const tally = [...game.tally.values()];
  [24, 9, 31, 0].forEach((held, i) => { tally[i].held = held; }); game.timeLeft = 78;`;
const SCENES = {
  lobby: [{ run: lobby, wait: 1500 }],
  klaar: [{ run: lobby, wait: 200 }, { run: `proef.guests[0].say({ type: 'ready', ready: true }); proef.guests[1].say({ type: 'ready', ready: true })`, wait: 1500 }],
  lijst: [{ run: lobby, wait: 400 }, { run: `proef.guests[1].say({ type: 'ready', ready: true })`, wait: 3500 }, { run: `document.querySelector('.v-chip')?.click()`, wait: 300 }],
  ffa: [{ run: start('ffa'), until: playing }, { run: `(() => { const { game } = proef.game.room; game.timeLeft = 105; })(); ${YARD} ${tired}`, wait: 1500 }, { run: `(() => { const { game } = proef.game.room; const actor = game.actors.find(({ body }) => body.state.x < -2.9 && body.state.z > 1); game.fighters.get(actor).hearts = 0; game.knockOut(actor); game.version++; })(); ${tired}`, wait: 400 }],
  petryk: [{ run: start('petryk'), until: playing }, { run: `(() => { ${petryk} game.give(game.actorOf(2)); game.untilCall = 0; })(); ${ORCHARD} ${tired}`, wait: 1500 }, { run: tired, wait: 400 }],
  petrykMijn: [{ run: start('petryk'), until: playing }, { run: `(() => { ${petryk} game.give(game.actorOf(0)); game.untilCall = 0; })(); ${ORCHARD}`, wait: 1500 }, { run: tired, wait: 300 }],
  stand: [{ run: start('ffa'), until: playing }, { run: `(() => { const { game } = proef.game.room; game.timeLeft = 150; })(); ${YARD} ${tired}`, wait: 3500 }, { run: `document.querySelector('.v-chip')?.click()`, wait: 300 }],
  instellingen: [{ run: lobby, wait: 3000 }, { run: `proef.ui.open('settings')`, wait: 400 }],
  menu: [{ run: start('petryk'), until: playing }, { run: `proef.ui.open('menu')`, wait: 400 }],
  uitslag: [{ run: start('petryk'), until: playing }, { run: `(() => { ${petryk} game.timeLeft = 0.1; })()`, wait: 6500 }],
};

mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'telefoon-proef-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--mute-audio', '--ignore-gpu-blocklist', '--enable-gpu', 'about:blank'], { stdio: 'ignore' });
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await wait(100);
    try { port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* Chrome start nog op. */ }
  }
  const [page] = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(({ type }) => type === 'page');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener('open', done, { once: true }));
  let last = 0;
  const waiting = new Map();
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (id) waiting.get(id)?.(error ? Promise.reject(new Error(error.message)) : result);
    else if (method === 'Runtime.exceptionThrown') console.error('fout in de pagina:', params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
  });
  const send = (method, params = {}) => new Promise((done) => { waiting.set(++last, done); socket.send(JSON.stringify({ id: last, method, params })); });
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const until = async (expression) => {
    for (let i = 0; i < 900; i++) { if (await run(expression)) return; await wait(100); }
    throw new Error(`duurt te lang: ${expression}`);
  };
  const shoot = async (file) => writeFileSync(join(out, file), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  const beeld = only.find((name) => name.startsWith('pagina='));
  if (beeld) {
    // Een gewone pagina op ware grootte, om de afbeeldingen naast elkaar te zetten: pagina=<adres>=<naam>=<breed>x<hoog>
    const [, url, name, size] = beeld.split('=');
    const [width, height] = size.split('x').map(Number);
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1.5, mobile: false });
    await send('Page.navigate', { url });
    await wait(1500);
    await shoot(`${name}.png`);
  } else {
    for (const [scene, steps] of Object.entries(SCENES)) for (const [size, { safe, width, height }] of Object.entries(SIZES)) for (const look of ['nu', 'voorstel']) {
      const name = `${scene}-${size}-${look}`;
      if (only.length ? !only.some((part) => name.startsWith(part)) : size.endsWith('Vol')) continue;
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
      await send('Emulation.setSafeAreaInsetsOverride', { insets: safe });
      await send('Page.navigate', { url: 'about:blank' });
      await send('Page.navigate', { url: `${BASE}${look === 'voorstel' ? '?voorstel' : ''}` });
      try {
        await until(`Boolean(window.proef) && !proef.game.loading.isOpen && document.documentElement.classList.contains('touch') && document.querySelector('#loading').hidden`);
        for (const step of steps) {
          await run(`{ ${step.run} }`);
          if (step.until) await until(step.until);
          if (step.wait) await wait(step.wait);
        }
        await shoot(`${name}.png`);
        console.log(name);
      } catch (error) { console.error(name, error.message); }
    }
  }
  socket.close();
} finally {
  const closed = new Promise((done) => chrome.once('exit', done));
  chrome.kill();
  await closed;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
