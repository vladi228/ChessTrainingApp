// Smoke test: opens the app in headless Chrome, waits for Stockfish to analyse,
// plays a move by loading a PGN, and saves screenshots to test-results/.
// Usage: node scripts/smoke.mjs [url]   (needs a running dev/preview server and google-chrome)
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.argv[2] ?? 'http://localhost:5199/';
const chromeBin = process.env.CHROME_BIN ?? 'google-chrome';
const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-results');
mkdirSync(outDir, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'chess-smoke-'));
const port = 9300 + Math.floor(Math.random() * 500);

const chrome = spawn(
  chromeBin,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--window-size=1400,900',
    '--no-first-run',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
let nextId = 1;
const pending = new Map();
const logs = [];

async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = targets.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('Chrome did not start');
}

function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate(expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? 'eval failed');
  return res.result.value;
}

async function screenshot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const file = join(outDir, name);
  writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}

async function waitFor(expression, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(expression)) return;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

const engineStatus = `document.querySelector('aside section header .text-xs')?.textContent ?? ''`;
const firstLine = `document.querySelector('aside section ul li')?.textContent ?? ''`;

try {
  ws = new WebSocket(await connect());
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push(`[console.${msg.params.type}] ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      logs.push(`[exception] ${msg.params.exceptionDetails.exception?.description}`);
    }
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url });

  await waitFor(`document.querySelector('.cg-wrap piece') !== null`, 15000, 'board to render');
  const isolated = await evaluate('crossOriginIsolated');
  const cores = await evaluate('navigator.hardwareConcurrency');
  console.log(`crossOriginIsolated=${isolated}, cores=${cores}`);

  const t0 = Date.now();
  await waitFor(`/Depth (1[5-9]|[2-9]\\d)/.test(${engineStatus})`, 120000, 'engine to reach depth 15');
  console.log(`engine reached depth 15 in ${((Date.now() - t0) / 1000).toFixed(1)}s (includes ~100 MB download)`);
  console.log('engine:', await evaluate(`document.querySelector('aside section header .font-semibold')?.textContent`));
  console.log('status:', await evaluate(engineStatus));
  console.log('line 1:', await evaluate(firstLine));
  console.log('start screenshot:', await screenshot('start.png'));

  // Load a PGN through the UI (React needs the native value setter + input event).
  await evaluate(`(() => {
    document.querySelectorAll('details').forEach((d) => (d.open = true));
    const ta = document.querySelector('textarea');
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    [...document.querySelectorAll('button')].find((b) => /^(Load|Загрузить)$/.test(b.textContent.trim())).click();
  })()`);
  await waitFor(`document.querySelectorAll('aside ol button').length === 10`, 5000, 'moves to load');
  await waitFor(`/Depth (1[5-9]|[2-9]\\d)/.test(${engineStatus})`, 60000, 'engine to analyse the new position');
  console.log('after PGN — status:', await evaluate(engineStatus));
  console.log('after PGN — line 1:', await evaluate(firstLine));

  // Switch to Russian and check the translation applied.
  await evaluate(`[...document.querySelectorAll('header button')].find((b) => b.textContent === 'RU').click()`);
  await sleep(300);
  const box = await evaluate(`(() => {
    const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return Math.round(b.width) + 'x' + Math.round(b.height); };
    return { wrap: r('.cg-wrap'), board: r('cg-board'), square: Math.round(document.querySelector('cg-board piece').getBoundingClientRect().width) };
  })()`);
  console.log('board size:', JSON.stringify(box));
  console.log('RU title:', await evaluate(`document.querySelector('header span').textContent`));
  console.log('ru screenshot:', await screenshot('ruy-lopez-ru.png'));

  const errors = logs.filter((l) => /error|exception/i.test(l));
  console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors');
  process.exitCode = errors.length ? 1 : 0;
} catch (err) {
  console.error('SMOKE TEST FAILED:', err.message);
  console.error(logs.slice(-20).join('\n'));
  try {
    console.error('failure screenshot:', await screenshot('failure.png'));
  } catch {}
  process.exitCode = 1;
} finally {
  ws?.close();
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
