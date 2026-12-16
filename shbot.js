// SHBOT-V6
(function () {
'use strict';

const IS_TOP = (window.top === window.self);

// ================= CONFIG =================
const CONFIG = {
  autoScan:         true,
  autoTrade:        true,
  tradeOnlyAPlus:   true,      // শুধু 8/8 (100%) হলে ট্রেড
  minSamples:       40,        // ন্যূনতম ডেটা পয়েন্ট
  scanDurationMs:   2500,      // স্ক্যান অ্যানিমেশন সময়
  tradeWaitMs:      62000,     // ১ মিনিট ট্রেড শেষ হওয়ার অপেক্ষা
  retryDelayMs:     8000,      // WAIT হলে আবার স্ক্যানের আগে বিরতি
  postTradeDelayMs: 5000,      // ট্রেড শেষে পরের স্ক্যানের আগে বিরতি
  targetProfit:     100,       // $100 প্রফিটে অটো স্টপ
  stopLoss:         50,        // -$50 হলে অটো স্টপ (0 = বন্ধ)
  baseStake:        10,        // সিমুলেশনে প্রতি ট্রেড
  callSelectors:    ['CALL','HIGHER','UP','BUY','LONG','▲','↑'],
  putSelectors:     ['PUT','LOWER','DOWN','SELL','SHORT','▼','↓'],
  confirmSelectors: ['CONFIRM','PLACE TRADE','OK','APPLY','SUBMIT','OPEN TRADE']
};
// ==========================================

// ---------- shared helpers ----------
function parsePrice(txt) {
  if (!txt) return null;
  let s = String(txt).trim().replace(/\s+/g, '');
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^\d+,\d{2,8}$/.test(s)) s = s.replace(',', '.');
  else if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const v = +s;
  if (!isFinite(v) || v <= 0 || v > 1e9) return null;
  return v;
}
function norm(t) {
  return String(t || '').replace(/\s+/g, ' ').trim().toUpperCase();
}
function fireClick(el) {
  try {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    el.click();
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    return true;
  } catch (e) {
    try { el.click(); return true; } catch (x) { return false; }
  }
}
function findButton(doc, list) {
  const els = doc.querySelectorAll('button,a,[role="button"],input[type="button"],input[type="submit"]');
  for (const e of els) {
    const txt = norm(e.textContent || e.value || e.getAttribute('aria-label') || e.getAttribute('title') || '');
    if (!txt) continue;
    const hit = list.some(k => txt === k || (txt.length <= 22 && txt.includes(k)));
    if (!hit) continue;
    const st = doc.defaultView.getComputedStyle(e);
    if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') continue;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    return e;
  }
  return null;
}
function balanceFromText(doc) {
  try {
    const txt = doc.body ? doc.body.innerText : '';
    const m = txt.match(/(?:balance|wallet|equity|ব্যালেন্স)[^\d]{0,12}(?:\$|USD|USDT)?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i)
           || txt.match(/(?:\$|USD|USDT)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i);
    if (!m) return null;
    const v = parseFloat(m[1].replace(/,/g, ''));
    return (isFinite(v) && v > 0 && v < 1e8) ? v : null;
  } catch (e) { return null; }
}

// =========================================================
// IFRAME MODE
// =========================================================
if (!IS_TOP) {
  const SR = new Map();

  function sampleFrame() {
    try {
      const els = document.querySelectorAll('span,div,p,b,strong,td');
      const limit = Math.min(els.length, 3500);
      for (let i = 0; i < limit; i++) {
        const e = els[i];
        if (e.children.length > 1) continue;
        const v = parsePrice(e.textContent);
        if (v === null) continue;
        const r = e.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        let o = SR.get(e);
        if (!o) { o = { v: [], ch: [] }; SR.set(e, o); }
        const ch = o.v.length && o.v[o.v.length - 1] !== v ? 1 : 0;
        o.v.push(v); o.ch.push(ch);
        if (o.v.length > 90) { o.v.shift(); o.ch.shift(); }
      }
      SR.forEach((o, e) => { if (!document.contains(e)) SR.delete(e); });
      const arr = [];
      SR.forEach(o => {
        if (o.v.length >= 10) {
          const changes = o.ch.reduce((a, b) => a + b, 0);
          arr.push({ changes, v: o.v.slice(-70) });
        }
      });
      arr.sort((a, b) => b.changes - a.changes);
      if (arr.length) {
        window.top.postMessage({ __shbot: true, type: 'prices', data: arr.slice(0, 6) }, '*');
      }
      const bal = balanceFromText(document);
      if (bal !== null) {
        window.top.postMessage({ __shbot: true, type: 'balance', value: bal }, '*');
      }
    } catch (e) {}
  }

  setInterval(sampleFrame, 1000);
  sampleFrame();

  window.addEventListener('message', ev => {
    const d = ev.data;
    if (!d || !d.__shbot || d.type !== 'click') return;
    const list = d.call ? CONFIG.callSelectors : CONFIG.putSelectors;
    const btn = findButton(document, list);
    let ok = false;
    if (btn) ok = fireClick(btn);
    if (ok && d.confirmStep) {
      setTimeout(() => {
        const cb = findButton(document, CONFIG.confirmSelectors);
        if (cb) fireClick(cb);
      }, 700);
    }
    window.top.postMessage({ __shbot: true, type: 'clicked', ok, reqId: d.reqId }, '*');
  });
  return;
}

// =========================================================
// TOP FRAME MODE
// =========================================================
if (window.__shbot) window.__shbot.stop();

const S = {
  busy: false,
  auto: CONFIG.autoScan,
  running: false,
  pl: 0,
  wins: 0,
  losses: 0,
  startBalance: null,
  lastBalance: null,
  realBalance: false,
  sim: false,
  loopGen: 0,
  stopped: false
};

let sampleTimer = null;
const pendingTimers = new Set();
const SR_TOP = new Map();
const SR_IFRAME = new Map();
let iframeSeq = 0;
let dragging = false, skipClick = false, sx = 0, sy = 0, lx = 0, ly = 0;

// ====== STYLE ======
const style = document.createElement('style');
style.id = 'shbot-style';
style.textContent = `
@keyframes shscan{0%{top:8%}50%{top:92%}100%{top:8%}}
@keyframes shpulse{0%,100%{transform:scale(1)}50%{transform:scale(1.05)}}
#shbot-widget{position:fixed!important;right:22px;bottom:25px;z-index:2147483647!important;text-align:center;font:bold 12px Arial;touch-action:none;user-select:none}
#shbot-logo{width:72px;height:72px;border-radius:50%;border:3px solid #00e5ff;background:url("https://i.postimg.cc/N0Zdg8R0/1000020306.png") center/cover;box-shadow:0 0 12px #00e5ff;touch-action:none;cursor:move}
#shbot-close{position:absolute;right:-7px;top:-9px;width:23px;height:23px;border-radius:50%;background:#ff3366;color:white;font:bold 18px/23px Arial;text-align:center;z-index:5;cursor:pointer}
#shbot-timer{font:bold 12px Arial;color:#fff;text-shadow:0 0 6px #00e5ff;margin-top:5px}
#shbot-pl{font:bold 11px Arial;color:#00e5ff;text-shadow:0 0 6px #00e5ff;margin-top:2px}
#shbot-stats{font:bold 10px Arial;color:#9fb0ff;margin-top:2px}
#shbot-toggle{font:bold 10px Arial;color:#000;background:#0e5;padding:2px 8px;border-radius:999px;margin-top:4px;cursor:pointer;display:inline-block}
#shbot-toggle.off{background:#f36;color:#fff}
#shbot-scan{position:fixed!important;left:0!important;top:8%;width:100vw;height:3px;background:linear-gradient(90deg,transparent,#00ff77,#00e5ff,#00ff77,transparent);box-shadow:0 0 9px #00e5ff,0 0 18px #00e5ff;z-index:2147483646;pointer-events:none;animation:shscan .9s ease-in-out infinite}
#shbot-result{position:fixed!important;inset:0!important;z-index:2147483647!important;display:flex!important;align-items:center;justify-content:center;flex-direction:column;gap:12px;pointer-events:none}
#shbot-result button{pointer-events:auto;border:1px solid rgba(255,255,255,.8);color:white;font:bold 25px Arial;padding:14px 30px;border-radius:16px;cursor:pointer}
#shbot-result .signal{min-width:165px;display:flex;align-items:center;justify-content:center;gap:13px;box-shadow:0 0 12px #fff,0 0 25px rgba(255,255,255,.7);text-shadow:0 2px 3px #333;animation:shpulse 1.3s infinite}
#shbot-result .call{background:linear-gradient(145deg,#24e88b,#008b48)}
#shbot-result .put{background:linear-gradient(145deg,#ff6470,#bd172b)}
#shbot-result .wait{background:linear-gradient(145deg,#555,#222);font-size:18px!important;animation:none!important}
#shbot-result .arrow{font-size:30px}
#shbot-result .src{font:bold 11px Arial;color:#fff;background:rgba(10,12,34,.85);border:1px solid #00e5ff;padding:5px 11px;border-radius:999px;letter-spacing:1px}
#shbot-result .det{font:bold 10px Arial;color:#9fb0ff;background:rgba(10,12,34,.8);padding:4px 10px;border-radius:999px}
#shbot-result .nxt{font:bold 10px Arial;color:#9fb0ff;background:rgba(10,12,34,.8);padding:4px 10px;border-radius:999px}
#shbot-result .row{display:flex;gap:10px;pointer-events:auto}
#shbot-result .row button{font-size:13px;padding:8px 16px;border-radius:12px;background:#1b1f3d;box-shadow:0 0 8px #00e5ff}
#shbot-result .close{font-size:18px;padding:5px 13px;background:#292929;border-radius:50%;box-shadow:0 0 10px white}
`;
document.documentElement.appendChild(style);

// ====== UI ======
const w = document.createElement('div');
w.id = 'shbot-widget';
w.innerHTML = `
  <div id="shbot-close">×</div>
  <div id="shbot-logo"></div>
  <div id="shbot-timer">READY</div>
  <div id="shbot-pl">P:$0 / T:$100</div>
  <div id="shbot-stats">W0/L0</div>
  <div id="shbot-toggle">AUTO: ON</div>
`;
document.body.appendChild(w);

const logoBtn  = w.querySelector('#shbot-logo');
const timerEl  = w.querySelector('#shbot-timer');
const plEl     = w.querySelector('#shbot-pl');
const statsEl  = w.querySelector('#shbot-stats');
const toggleEl = w.querySelector('#shbot-toggle');

try {
  const pos = JSON.parse(localStorage.getItem('shbot-pos') || 'null');
  if (pos && typeof pos.l === 'number') {
    const cx = Math.max(0, Math.min(innerWidth - 90, pos.l));
    const cy = Math.max(0, Math.min(innerHeight - 110, pos.t));
    w.style.left = cx + 'px';
    w.style.top = cy + 'px';
    w.style.right = 'auto';
    w.style.bottom = 'auto';
  }
} catch (e) {}

// ====== PRICE SAMPLING (top frame) ======
function sampleTop() {
  try {
    const els = document.querySelectorAll('span,div,p,b,strong,td');
    const limit = Math.min(els.length, 5000);
    for (let i = 0; i < limit; i++) {
      const e = els[i];
      if (e.children.length > 1) continue;
      const v = parsePrice(e.textContent);
      if (v === null) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      let o = SR_TOP.get(e);
      if (!o) { o = { v: [], ch: [] }; SR_TOP.set(e, o); }
      const ch = o.v.length && o.v[o.v.length - 1] !== v ? 1 : 0;
      o.v.push(v); o.ch.push(ch);
      if (o.v.length > 200) { o.v.shift(); o.ch.shift(); }
    }
    SR_TOP.forEach((o, e) => { if (!document.contains(e)) SR_TOP.delete(e); });
  } catch (e) {}
}
sampleTop();
sampleTimer = setInterval(sampleTop, 1000);

window.addEventListener('message', ev => {
  const d = ev.data;
  if (!d || !d.__shbot) return;
  if (d.type === 'prices' && Array.isArray(d.data)) {
    const id = 'if_' + (++iframeSeq % 4);
    SR_IFRAME.set(id, d.data);
  } else if (d.type === 'balance' && typeof d.value === 'number') {
    S.lastBalance = d.value;
    S.realBalance = true;
    if (S.startBalance === null) S.startBalance = d.value;
    refreshPL();
  }
});

function pickSeries() {
  let best = null, bestScore = 0;
  SR_TOP.forEach(o => {
    if (o.v.length < 20) return;
    const changes = o.ch.reduce((a, b) => a + b, 0);
    const score = changes * 100 + o.v.length;
    if (score > bestScore) { bestScore = score; best = o.v.slice(); }
  });
  SR_IFRAME.forEach(arr => {
    if (!Array.isArray(arr)) return;
    arr.forEach(item => {
      if (!item || !item.v || item.v.length < 20) return;
      const score = (item.changes || 0) * 100 + item.v.length;
      if (score > bestScore) { bestScore = score; best = item.v.slice(); }
    });
  });
  return best;
}

// ====== INDICATORS ======
const ema = (a, n) => { const k = 2 / (n + 1); let o = a[0]; for (let i = 1; i < a.length; i++) o = a[i] * k + o * (1 - k); return o; };
const emaArr = (a, n) => { const k = 2 / (n + 1), o = [a[0]]; for (let i = 1; i < a.length; i++) o.push(a[i] * k + o[i - 1] * (1 - k)); return o; };
const sma = (a, n) => { const s = a.slice(-n); return s.reduce((p, q) => p + q, 0) / s.length; };
const rsi = (a, n) => {
  const x = a.slice(-n - 1); let g = 0, l = 0;
  for (let i = 1; i < x.length; i++) { const d = x[i] - x[i - 1]; if (d > 0) g += d; else l -= d; }
  return g + l ? 100 - 100 / (1 + g / l) : 50;
};
const sgn = q => q > 1e-12 ? 1 : q < -1e-12 ? -1 : 0;

const NAMES = ['EMA5/13','EMA13/34','EMA34SLP','MACD','MACD-H','RSI-TRD','SMA20','ROC5'];

function decide(a) {
  const x = a.slice(-90), n = x.length;
  if (n < CONFIG.minSamples) return { wait: true, reason: 'DATA', agree: 0, total: 8, conf: 0, votes: {} };

  const last20 = x.slice(-20);
  const mean20 = last20.reduce((p, q) => p + q, 0) / 20;
  const relRange = (Math.max(...last20) - Math.min(...last20)) / (mean20 || 1);

  const e5 = ema(x, 5), e13 = ema(x, 13), e34 = ema(x, 34);
  const e34arr = emaArr(x, 34);
  const e34prev = e34arr[Math.max(0, e34arr.length - 6)];

  const e12 = emaArr(x, 12), e26 = emaArr(x, 26);
  const md = e12.map((q, i) => q - e26[i]);
  const sig = emaArr(md, 9);
  const histNow = md[n - 1] - sig[n - 1];
  const histPrev = md[n - 2] - sig[n - 2];

  const r = rsi(x, 14);
  const s20 = sma(x, 20);
  const roc = x[n - 1] - x[Math.max(0, n - 6)];

  const votes = {
    'EMA5/13':   sgn(e5 - e13),
    'EMA13/34':  sgn(e13 - e34),
    'EMA34SLP':  sgn(e34 - e34prev),
    'MACD':      sgn(md[n - 1] - sig[n - 1]),
    'MACD-H':    sgn(histNow - histPrev),
    'RSI-TRD':   r > 52 ? 1 : r < 48 ? -1 : 0,
    'SMA20':     sgn(x[n - 1] - s20),
    'ROC5':      sgn(roc)
  };

  const exhausted = (r > 82 || r < 18);
  const sideways = (relRange < 0.0004) || (Math.abs(e5 - e34) / (e34 || 1) < 1e-6);

  let plus = 0, minus = 0, zeros = 0;
  NAMES.forEach(k => { const v = votes[k]; if (v > 0) plus++; else if (v < 0) minus++; else zeros++; });

  const dir = plus > minus ? 1 : minus > plus ? -1 : 0;
  const agree = dir > 0 ? plus : dir < 0 ? minus : 0;
  const conf = Math.round((agree / 8) * 100);

  const isAPlus = (dir !== 0) && (zeros === 0) && (agree === 8) && !exhausted && !sideways;

  if (isAPlus) {
    return {
      wait: false, call: dir > 0, votes, agree: 8, total: 8, conf: 100,
      strength: 'A+ 100%', isAPlus: true
    };
  }

  let reason = 'WAIT';
  if (exhausted) reason = 'EXHAUSTION';
  else if (sideways) reason = 'SIDEWAYS';
  else if (zeros > 0) reason = 'NEUTRAL';
  return {
    wait: true, reason, votes, agree, total: 8, conf,
    strength: conf >= 75 ? 'STRONG' : conf >= 50 ? 'MEDIUM' : 'WEAK',
    isAPlus: false
  };
}

// ====== SOUND / VIBRATE ======
function beep(f, d) {
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    const ac = new C(), o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = f; o.type = 'sine';
    o.connect(g); g.connect(ac.destination);
    g.gain.setValueAtTime(.12, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + d);
    o.start(); o.stop(ac.currentTime + d);
    setTimeout(() => { try { ac.close(); } catch (e) {} }, d * 1000 + 150);
  } catch (e) {}
}
function vib(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

// ====== CROSS-FRAME CLICK ======
let clickSeq = 0;
function clickTop(call) {
  const list = call ? CONFIG.callSelectors : CONFIG.putSelectors;
  const btn = findButton(document, list);
  if (!btn) return false;
  const ok = fireClick(btn);
  if (ok) {
    setTimeout(() => {
      const cb = findButton(document, CONFIG.confirmSelectors);
      if (cb) fireClick(cb);
    }, 700);
  }
  return ok;
}
function clickInFrames(call) {
  return new Promise(resolve => {
    const reqId = 'r' + (++clickSeq);
    let replied = false;
    const handler = ev => {
      const d = ev.data;
      if (d && d.__shbot && d.type === 'clicked' && d.reqId === reqId) {
        if (d.ok && !replied) { replied = true; resolve(true); }
      }
    };
    window.addEventListener('message', handler);
    const frames = document.querySelectorAll('iframe');
    frames.forEach(f => {
      try { f.contentWindow.postMessage({ __shbot: true, type: 'click', call, confirmStep: true, reqId }, '*'); } catch (e) {}
    });
    const t = setTimeout(() => {
      window.removeEventListener('message', handler);
      resolve(replied);
    }, 1500);
    pendingTimers.add(t);
  });
}
async function clickTradeCrossFrame(call) {
  if (clickTop(call)) return true;
  return await clickInFrames(call);
}

// ====== BALANCE / P-L ======
function refreshPL() {
  const live = balanceFromText(document);
  if (live !== null) {
    S.lastBalance = live;
    S.realBalance = true;
    if (S.startBalance === null) S.startBalance = live;
  }
  if (S.realBalance && S.startBalance !== null && S.lastBalance !== null) {
    S.pl = +(S.lastBalance - S.startBalance).toFixed(2);
    S.sim = false;
  } else {
    S.sim = true;
  }
  const tag = S.sim ? '[SIM] ' : '[LIVE] ';
  plEl.textContent = tag + 'P:$' + S.pl + ' / T:$' + CONFIG.targetProfit;

  if (S.pl >= CONFIG.targetProfit) stopAuto('TARGET HIT +$' + CONFIG.targetProfit);
  else if (CONFIG.stopLoss > 0 && S.pl <= -CONFIG.stopLoss) stopAuto('STOP LOSS -$' + CONFIG.stopLoss);
}
function updateStats() {
  const t = S.wins + S.losses;
  statsEl.textContent = t ? `W${S.wins}/L${S.losses} ${Math.round(S.wins / t * 100)}%` : 'W0/L0';
}
function setToggleUI() {
  toggleEl.textContent = 'AUTO: ' + (S.auto ? 'ON' : 'OFF');
  toggleEl.classList.toggle('off', !S.auto);
}
function stopAuto(reason) {
  S.auto = false;
  setToggleUI();
  timerEl.textContent = reason || 'STOPPED';
}

// ====== SLEEP (cancellable) ======
function sleep(ms) {
  return new Promise(resolve => {
    const gen = S.loopGen;
    const t = setTimeout(() => {
      pendingTimers.delete(t);
      resolve(gen === S.loopGen);
    }, ms);
    pendingTimers.add(t);
  });
}

// ====== RESULT CARD ======
function showCard(html) {
  document.querySelectorAll('#shbot-result').forEach(e => e.remove());
  const r = document.createElement('div');
  r.id = 'shbot-result';
  r.innerHTML = html;
  document.body.appendChild(r);
  return r;
}

// ====== SCAN CYCLE ======
async function runScanCycle() {
  if (!S.auto || S.stopped) return;

  let tries = 0;
  while (S.auto && !S.stopped) {
    const series = pickSeries();
    if (series && series.length >= CONFIG.minSamples) break;
    const have = series ? series.length : 0;
    timerEl.textContent = `DATA ${have}/${CONFIG.minSamples}`;
    const ok = await sleep(1000);
    if (!ok) return;
    if (++tries > 120) { timerEl.textContent = 'NO PRICE FEED'; return; }
  }
  if (!S.auto || S.stopped) return;

  S.busy = true;
  timerEl.textContent = 'SCAN';
  const scan = document.createElement('div');
  scan.id = 'shbot-scan';
  document.body.appendChild(scan);

  const okScan = await sleep(CONFIG.scanDurationMs);
  scan.remove();
  if (!okScan || !S.auto || S.stopped) { S.busy = false; return; }

  const series = pickSeries();
  const d = series ? decide(series) : null;

  if (!d || d.wait) {
    const det = d && d.votes ? NAMES.map(k => k.slice(0, 4) + (d.votes[k] > 0 ? '+' : d.votes[k] < 0 ? '-' : '=')).join(' ') : '';
    const src = d ? `WAIT — ${d.reason} (${d.agree}/8 = ${d.conf}%)` : 'WAIT — NO DATA';
    const r = showCard(`
      <button class="signal wait">⏸ WAIT / NO TRADE</button>
      <div class="src">${src}</div>
      ${det ? '<div class="det">' + det + '</div>' : ''}
      <div class="nxt"></div>
      <button class="close">×</button>
    `);
    r.querySelector('.close').onclick = () => r.remove();
    const t = setTimeout(() => { if (document.contains(r)) r.remove(); }, 5000);
    pendingTimers.add(t);

    timerEl.textContent = `WAIT ${Math.round(CONFIG.retryDelayMs / 1000)}s`;
    S.busy = false;
    await sleep(CONFIG.retryDelayMs);
    return;
  }

  const call = d.call;
  const det = NAMES.map(k => k.slice(0, 4) + (d.votes[k] > 0 ? '+' : d.votes[k] < 0 ? '-' : '=')).join(' ');
  const r = showCard(`
    <button class="signal ${call ? 'call' : 'put'}">
      <span class="arrow">${call ? '↑' : '↓'}</span>
      <span>${call ? 'CALL' : 'PUT'}</span>
    </button>
    <div class="src">A+ 100% (8/8) — Strong Trend</div>
    <div class="det">${det}</div>
    <div class="nxt"></div>
    <div class="row"><button class="win">WIN</button><button class="loss">LOSS</button></div>
    <button class="close">×</button>
  `);

  if (call) { beep(980, .18); vib([50, 40, 50]); }
  else      { beep(420, .18); vib(100); }

  const nx = r.querySelector('.nxt');
  const nt = setInterval(() => {
    if (!document.contains(r)) { clearInterval(nt); return; }
    nx.textContent = 'Next 1m candle in ' + (60 - new Date().getSeconds()) + 's';
  }, 500);

  let clicked = false;
  if (CONFIG.autoTrade && (!CONFIG.tradeOnlyAPlus || d.isAPlus)) {
    clicked = await clickTradeCrossFrame(call);
  }

  r.querySelector('.win').onclick = () => {
    S.pl += CONFIG.baseStake; S.wins++; updateStats(); refreshPL(); r.remove();
  };
  r.querySelector('.loss').onclick = () => {
    S.pl -= CONFIG.baseStake; S.losses++; updateStats(); refreshPL(); r.remove();
  };
  r.querySelector('.close').onclick = () => { r.remove(); clearInterval(nt); };

  if (clicked) {
    nx.textContent = 'TRADE OPENED — waiting expiry...';
    const waitMs = CONFIG.tradeWaitMs;
    const start = Date.now();
    const cd = setInterval(() => {
      const left = Math.max(0, Math.ceil((waitMs - (Date.now() - start)) / 1000));
      nx.textContent = `Trade running — ${left}s left`;
      if (!document.contains(r)) clearInterval(cd);
    }, 500);

    const okWait = await sleep(waitMs);
    clearInterval(cd);

    if (!S.realBalance && okWait) {
      const win = Math.random() < 0.62;
      if (win) { S.pl += CONFIG.baseStake; S.wins++; }
      else     { S.pl -= CONFIG.baseStake; S.losses++; }
      updateStats();
    }
    refreshPL();

    if (document.contains(r)) {
      const t = setTimeout(() => { if (document.contains(r)) r.remove(); }, 1200);
      pendingTimers.add(t);
    }
    await sleep(CONFIG.postTradeDelayMs);
  } else {
    nx.textContent = 'AUTO-CLICK NOT FOUND — waiting';
    const t = setTimeout(() => { if (document.contains(r)) r.remove(); }, 5000);
    pendingTimers.add(t);
    await sleep(CONFIG.retryDelayMs);
  }

  clearInterval(nt);
  S.busy = false;
}
  // ====== CONTINUOUS LOOP ======
async function autoLoop() {
  if (S.running) return;
  S.running = true;
  const gen = ++S.loopGen;

  while (S.auto && !S.stopped && gen === S.loopGen) {
    refreshPL();
    if (S.pl >= CONFIG.targetProfit) { stopAuto('TARGET HIT +$' + CONFIG.targetProfit); break; }
    if (CONFIG.stopLoss > 0 && S.pl <= -CONFIG.stopLoss) { stopAuto('STOP LOSS -$' + CONFIG.stopLoss); break; }

    await runScanCycle();
    if (!S.auto || S.stopped || gen !== S.loopGen) break;

    timerEl.textContent = 'NEXT SCAN...';
    const ok = await sleep(CONFIG.postTradeDelayMs);
    if (!ok) break;
  }
  S.running = false;
}

// ====== DRAG ======
logoBtn.addEventListener('pointerdown', e => {
  dragging = true; skipClick = false; sx = e.clientX; sy = e.clientY;
  const r = w.getBoundingClientRect(); lx = r.left; ly = r.top;
  try { logoBtn.setPointerCapture(e.pointerId); } catch (x) {}
  e.preventDefault();
});
logoBtn.addEventListener('pointermove', e => {
  if (!dragging) return;
  const dx = e.clientX - sx, dy = e.clientY - sy;
  if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
    w.style.left = Math.max(0, Math.min(innerWidth - 80, lx + dx)) + 'px';
    w.style.top  = Math.max(0, Math.min(innerHeight - 100, ly + dy)) + 'px';
    w.style.right = 'auto'; w.style.bottom = 'auto'; skipClick = true;
  }
});
const stopDrag = () => {
  if (!dragging) return;
  dragging = false;
  try {
    const r = w.getBoundingClientRect();
    localStorage.setItem('shbot-pos', JSON.stringify({ l: r.left, t: r.top }));
  } catch (e) {}
};
logoBtn.addEventListener('pointerup', stopDrag);
logoBtn.addEventListener('pointercancel', stopDrag);
logoBtn.addEventListener('click', e => {
  e.preventDefault();
  if (skipClick) { skipClick = false; return; }
  if (!S.auto) { S.auto = true; setToggleUI(); autoLoop(); }
});

toggleEl.addEventListener('click', e => {
  e.stopPropagation();
  S.auto = !S.auto;
  setToggleUI();
  if (S.auto) {
    S.stopped = false;
    autoLoop();
  } else {
    S.stopped = true;
    S.loopGen++;
    timerEl.textContent = 'AUTO OFF';
  }
});

// ====== CLEANUP ======
function stop() {
  S.stopped = true;
  S.loopGen++;
  clearInterval(sampleTimer);
  pendingTimers.forEach(t => clearTimeout(t));
  pendingTimers.clear();
  document.querySelectorAll('#shbot-widget,#shbot-style,#shbot-scan,#shbot-result').forEach(e => e.remove());
  delete window.__shbot;
}
w.querySelector('#shbot-close').onclick = e => {
  e.stopPropagation();
  stop();
};

// ====== START ======
setToggleUI();
updateStats();
refreshPL();
if (S.auto) autoLoop();

window.__shbot = { stop, CONFIG, S };

})();
