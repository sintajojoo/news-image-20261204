// Render frontpage.html to entry.png with the headless-shell Chromium that
// ships in this sandbox, then measure the layout for overflow.
// Build-time tooling only: NOT part of the submitted entry program.
import { spawn } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const DIR = dirname(fileURLToPath(import.meta.url));
const HTML = resolve(DIR, 'frontpage.html');
const OUT = resolve(DIR, 'entry.png');
const CHROME = '/home/hatch/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const PORT = 9333;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevTools() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return true;
    } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error('devtools did not come up');
}

async function main() {
  if (!existsSync(CHROME)) throw new Error('chrome-headless-shell not found at ' + CHROME);
  const chrome = spawn(CHROME, [
    '--headless', '--no-sandbox', '--disable-gpu',
    `--remote-debugging-port=${PORT}`,
    '--window-size=1024,1024', '--hide-scrollbars',
    '--force-device-scale-factor=1', 'about:blank',
  ], { stdio: 'ignore' });
  try {
    await waitForDevTools();
    const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const page = targets.find((t) => t.type === 'page');
    if (!page) throw new Error('no page target');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0;
    const pending = new Map();
    const events = [];
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
      else if (msg.method) events.push(msg);
    };
    const send = (method, params = {}) => new Promise((res) => {
      const mid = ++id; pending.set(mid, res);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
    await send('Page.enable');
    await send('Page.navigate', { url: 'file://' + HTML });
    // wait for load event
    for (let i = 0; i < 40; i++) {
      if (events.some((e) => e.method === 'Page.loadEventFired')) break;
      await sleep(100);
    }
    await sleep(400); // let fonts/layout settle
    const evalRes = await send('Runtime.evaluate', {
      expression: `(() => {
        const page = document.querySelector('.page');
        const over = [];
        document.querySelectorAll('.lead,.feat,.alsoon,.datecheck,.utc,.numbers,.mapbox').forEach((el, i) => {
          if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
            over.push(i + ':' + el.className + ' sh=' + el.scrollHeight + ' ch=' + el.clientHeight + ' :: ' + (el.querySelector('h2,h3') || {textContent:''}).textContent.slice(0, 30));
        });
        return JSON.stringify({ pageH: page.scrollHeight, pageW: page.scrollWidth,
          bodyH: document.body.scrollHeight, overflow: over });
      })()`,
      returnByValue: true,
    });
    const measure = JSON.parse(evalRes.result.result.value);
    console.log('MEASURE', JSON.stringify(measure));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(shot.result.data, 'base64');
    writeFileSync(OUT, buf);
    console.log('WROTE', OUT, buf.length, 'bytes');
    ws.close();
  } finally {
    chrome.kill('SIGKILL');
  }
}

main().catch((e) => { console.error('RENDER FAILED:', e.message); process.exit(1); });
