// Maakt een strook beelden na elkaar van een kip uit de kooien, om te zien of ze goed beweegt.
//   npm run kippen -- race:heen                      twaalf beelden, elke 0,12 seconde, naar foto/kippen/
//   npm run kippen -- race:start tag:start           meer stukken achter elkaar in dezelfde browser: dat scheelt opstarten
//   npm run kippen -- race:heen --begin 1 --stap 0.05 --aantal 16 --kolommen 4
//   npm run kippen -- race:start --uit /tmp/kip --breed 600 --maat 960x640 --beeld laag --vraag "van=0,1,3&naar=0,0,0&hoek=40"
// De stukken staan in src/preview/hens.ts: kooi, deur, heen, start, startwijd, boven, langs, terug, thuis, schrik, klaar, tellen, wissel, rij,
// weg (de laatste tellen voor een spel), ronde (het begin van een ronde; met --vraag "spel=tag" in de tuin van een ander spel) en
// tournament:toernooi, :toernooilos, :toernooitel en :toernooiuit (met --vraag "spellen=tag,race" andere spellen).
//   npm run kippen -- race:heen --vraag "spelers=slot;0.5,1.2"   met spelers die stilstaan: bij haar slotje, en op x 0,5 en z 1,2
//   npm run kippen -- tag:heen:ffa                  tag gaat naar buiten terwijl ffa naar huis loopt
//   npm run kippen -- impostor:meten --beeld laag    wat de kippen kosten: rekentijd, tekenopdrachten, driehoeken en laadtijd
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createServer } from 'vite';

const CHROME = process.env.CHROME ?? {
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  win32: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
}[process.platform] ?? 'google-chrome';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? fallback : args.splice(at, 2)[1];
};
const out = resolve(option('uit', 'foto/kippen'));
const number = (name, fallback) => Number(option(name, fallback));
const order = { begin: number('begin', 0), stap: number('stap', 0.12), aantal: number('aantal', 12), kolommen: number('kolommen', 4) };
const [width, height] = option('maat', '960x640').split('x').map(Number);
const wide = number('breed', 420);
const query = option('vraag', '');
const beeld = option('beeld', 'middel');

const server = await createServer({ logLevel: 'error', server: { port: 5400 + Math.floor(Math.random() * 500), hmr: false } });
await server.listen();
const base = server.resolvedUrls.local[0];

const profile = mkdtempSync(join(tmpdir(), 'garden-games-kippen-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars',
  '--ignore-gpu-blocklist', '--enable-gpu', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), 'about:blank',
], { stdio: 'ignore' });
let failed = false;

try {
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await wait(100);
    try { port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* Chrome start nog op. */ }
  }
  if (!port) throw new Error(`Chrome start niet: ${CHROME}. Zet de juiste plek in de variabele CHROME.`);
  const [page] = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(({ type }) => type === 'page');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener('open', done, { once: true }));
  let last = 0;
  const waiting = new Map();
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (id) waiting.get(id)?.(error ? Promise.reject(new Error(error.message)) : result);
    else if (method === 'Runtime.exceptionThrown') console.error('fout in de pagina:', params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    else if (method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(params.type)) console.error(`${params.type}:`, params.args.map(({ value, description }) => value ?? description).join(' ').slice(0, 3000));
  });
  const send = (method, params = {}) => new Promise((done) => {
    waiting.set(++last, done);
    socket.send(JSON.stringify({ id: last, method, params }));
  });
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base}kippen.html?beeld=${beeld}&${query}` });
  for (let i = 0; i < 300 && !(await run('Boolean(window.kippen)')); i++) await wait(100);
  mkdirSync(out, { recursive: true });
  for (const what of args) {
    const [kip, stuk = 'start', ander] = what.split(':');
    try {
      if (stuk === 'meten') {
        console.log(`${kip}, beeld ${beeld}\n  ${(await run(`kippen.meten(${JSON.stringify({ kip })})`)).join('\n  ')}`);
        continue;
      }
      const { sounds, track } = await run(`kippen.strip(${JSON.stringify({ kip, stuk, ander, ...order, breed: wide, hoog: Math.round((wide * height) / width) })})`);
      const data = await run(`document.querySelector('#strook').toDataURL('image/jpeg', 0.88)`);
      const file = join(out, `${[kip, stuk, ander].filter(Boolean).join('-')}.jpg`);
      writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
      console.log(`${file}\n  ${track.join('\n  ')}\n  geluiden: ${sounds.map(({ time, sound, strength }) => `${time} ${sound} (${strength})`).join(', ') || 'geen'}`);
    } catch (error) {
      failed = true;
      console.error(what, error.message);
    }
  }
  socket.close();
} finally {
  const closed = new Promise((done) => chrome.once('exit', done));
  chrome.kill();
  await closed;
  await server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(failed ? 1 : 0);
