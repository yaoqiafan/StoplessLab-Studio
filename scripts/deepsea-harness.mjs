// Deep-sea determinism + perf harness (headless Edge / Chrome over CDP, no dependencies).
//
//   npx vite --port 5199 --strictPort --host 127.0.0.1      (in another terminal)
//   node scripts/deepsea-harness.mjs hash out/hash.json     pixel hashes of fixed-seed runs
//   node scripts/deepsea-harness.mjs perf out/perf.json     step / render timings (median, p95)
//
// Math.random is seeded and requestAnimationFrame stubbed, so the harness steps the world and
// renders frame by frame itself. Compare two hash files from before / after a change: equal
// hashes mean pixel-identical frames. Set BROWSER to use another Chromium-based browser.
// Headless (software) timings are only good for before / after comparisons.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [mode = 'hash', outFile = 'out.json', base = 'http://127.0.0.1:5199/'] = process.argv.slice(2);
const EDGE = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9333;
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
const profile = path.join(os.tmpdir(), 'deepsea-harness-profile');

const edge = spawn(EDGE, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--window-size=1920,1080', '--force-device-scale-factor=1', '--hide-scrollbars',
  '--no-first-run', '--no-default-browser-check', '--mute-audio', 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('no CDP target');
}

function cdp(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
    }
  };
  const ready = new Promise((r) => (ws.onopen = r));
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  return { ready, send, close: () => ws.close() };
}

// Seeded RNG and no self-driven animation: the harness steps the world itself.
const PRELUDE = `
  (() => {
    let s = 1;
    const rng = () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    window.__reseed = (v) => { s = v; };
    Math.random = rng;
    window.requestAnimationFrame = () => 0;
  })();
`;

const SCENARIO = async (cfg) => {
  await document.fonts.ready;
  const w = window.__deepseaWorld;
  const r = window.__deepseaRenderer;
  window.__deepseaOverlay(false);
  r.setCellSize(cfg.cell);
  w.updateCellSize(r.cellWidth, r.cellHeight);
  r.setSpotlight(cfg.spot ? 'cyan' : 'off');
  r.setCurrents(!!cfg.currents);
  w.setTimeMode(cfg.time);
  // Start every run from the same state: no leftover ripples, rings, fields or events.
  const settle = async () => {
    window.__reseed(12345);
    w.time = 0;
    w.surface.resize(w.width);
    w.events.length = 0;
    r.rings.length = 0;
    for (const f of [r.energy, r.ink, r.heat]) f.fill(0);
    w.seed();
  };
  if (cfg.warmRun) {
    // One throwaway pass so every font and glyph the run needs is loaded before counting.
    await settle();
    for (let f = 0; f < 300; f++) { w.step(1 / 60); r.render(w, 1 / 60); }
    await new Promise((res) => setTimeout(res, 1500));
    await document.fonts.ready;
  }
  await settle();
  const canvas = document.querySelector('canvas[data-deepsea-canvas]');
  const g = canvas.getContext('2d');
  const hash = () => {
    const d = new Uint32Array(g.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
    let h = 0x811c9dc5;
    for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 0x01000193);
    return (h >>> 0).toString(16);
  };
  const out = { size: [canvas.width, canvas.height], cw: r.cellWidth, hashes: {}, step: [], render: [] };
  const W = w.width, H = w.height;
  for (let f = 1; f <= cfg.frames; f++) {
    if (f === 90) w.splash(W * 0.4, H * 0.3);
    if (f === 95) w.splash(W * 0.6, 2);
    if (cfg.pointer && f >= 120 && f < 260) {
      w.pointer.x = W * (0.2 + 0.6 * ((f - 120) / 140));
      w.pointer.y = H * 0.5;
      w.pointer.active = true;
    } else w.pointer.active = false;
    const t0 = performance.now();
    w.step(1 / 60);
    const t1 = performance.now();
    r.render(w, 1 / 60);
    const t2 = performance.now();
    if (f > cfg.warm) {
      out.step.push(t1 - t0);
      out.render.push(t2 - t1);
    }
    if (cfg.hashAt.includes(f)) out.hashes[f] = hash();
  }
  out.png = cfg.png ? canvas.toDataURL('image/png') : null;
  return out;
};

const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

const HASH_CASES = [
  { name: '9px-day', cell: 9, time: 'day' },
  { name: '5px-dusk', cell: 5, time: 'dusk' },
  { name: '4px-day', cell: 4, time: 'day' },
  { name: '2px-day', cell: 2, time: 'day' },
  { name: '9px-night-spot', cell: 9, time: 'night', spot: true, currents: true },
  { name: '3px-night-spot', cell: 3, time: 'night', spot: true, currents: true },
].map((c) => ({ ...c, frames: 300, warm: 0, pointer: true, hashAt: [1, 60, 150, 220, 300], png: true, warmRun: true }));

const PERF_CASES = [9, 4, 2].map((cell) => ({ name: `${cell}px`, cell, time: 'day', frames: 720, warm: 120, pointer: false, hashAt: [], png: false, warmRun: true }));

(async () => {
  const results = {};
  try {
    const t = cdp(await target());
    await t.ready;
    await t.send('Page.enable');
    await t.send('Runtime.enable');
    await t.send('Page.addScriptToEvaluateOnNewDocument', { source: PRELUDE });
    const cases = mode === 'perf' ? PERF_CASES : HASH_CASES;
    for (const c of cases) {
      await t.send('Page.navigate', { url: `${base}?debug=motion#tool/deepsea` });
      let ok = false;
      for (let i = 0; i < 150 && !ok; i++) {
        await sleep(200);
        const r = await t.send('Runtime.evaluate', { expression: '!!(window.__deepseaWorld && window.__deepseaWorld.width > 0)', returnByValue: true });
        ok = r.result.value;
      }
      if (!ok) throw new Error('deep-sea engine did not start');
      await sleep(500);
      const r = await t.send('Runtime.evaluate', {
        expression: `(${SCENARIO.toString()})(${JSON.stringify(c)})`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
      const v = r.result.value;
      if (v.png) {
        fs.writeFileSync(path.join(path.dirname(outFile), `${path.basename(outFile, '.json')}-${c.name}.png`), Buffer.from(v.png.split(',')[1], 'base64'));
      }
      results[c.name] = mode === 'perf'
        ? { size: v.size, cw: v.cw, stepMed: q(v.step, 0.5), stepP95: q(v.step, 0.95), renderMed: q(v.render, 0.5), renderP95: q(v.render, 0.95) }
        : { size: v.size, cw: v.cw, hashes: v.hashes };
      console.log(c.name, JSON.stringify(results[c.name]));
    }
    t.close();
  } finally {
    edge.kill();
  }
  fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
})().catch((e) => { console.error(e); edge.kill(); process.exit(1); });
