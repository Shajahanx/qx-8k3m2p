// SHBOT-V7 // SHBOT-V6
(function () {
'use strict';

const IS_TOP = (window.top === window.self);

// ================ TIMEFRAMES ================
const TF_PRESETS = {
  '5s':  { label:'5s',  sampleMs:250, windowMs:12000, minPts:24, scanMs:1200, waitMs:5600,  retryMs:2500 },
  '15s': { label:'15s', sampleMs:500, windowMs:25000, minPts:30, scanMs:1600, waitMs:15600, retryMs:3500 },
  '30s': { label:'30s', sampleMs:750, windowMs:45000, minPts:32, scanMs:2000, waitMs:30600, retryMs:4500 },
  '1m':  { label:'1m',  sampleMs:1000,windowMs:90000, minPts:36, scanMs:2500, waitMs:62000, retryMs:6000 }
};
let currentTF = localStorage.getItem('shbot-tf') || '15s';
if (!TF_PRESETS[currentTF]) currentTF = '15s';

const CONFIG = {
  autoScan:         true,
  autoTrade:        true,
  tradeOnlyAPlus:   true,
  targetProfit:     100,
  stopLoss:         50,
  baseStake:        10,
  callSelectors:    ['BUY','CALL','HIGHER','UP','LONG','▲','↑'],
  putSelectors:     ['SELL','PUT','LOWER','DOWN','SHORT','▼','↓'],
  confirmSelectors: ['CONFIRM','PLACE TRADE','OK','APPLY','SUBMIT','OPEN TRADE']
};

// ================ HELPERS ================
function parsePrice(txt) {
  if (!txt) return null;
  let s = String(txt).trim().replace(/\s+/g, '');
  if (s.includes('%') || s.includes(':') || s.includes('$')) return null;
  if (/^\d{1,3}(,\d{3})+(\.\d{2,6})?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^\d+,\d{2,8}$/.test(s)) s = s.replace(',', '.');
  else if (!/^\d+(\.\d{2,8})?$/.test(s)) return null;
  const v = +s;
  if (!isFinite(v) || v <= 0 || v > 1e9) return null;
  return v;
}
function norm(t) {
  return String(t || '').replace(/\s+/g, ' ').trim().toUpperCase();
}
function visible(el) {
  try {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const st = el.ownerDocument.defaultView.getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
  } catch (e) { return false; }
}
function fireClick(el) {
  try {
    const opt = { bubbles: true, cancelable: true, view: el.ownerDocument.defaultView };
    if (window.PointerEvent) el.dispatchEvent(new PointerEvent('pointerdown', opt));
    el.dispatchEvent(new MouseEvent('mousedown', opt));
    el.click();
    el.dispatchEvent(new MouseEvent('mouseup', opt));
    if (window.PointerEvent) el.dispatchEvent(new PointerEvent('pointerup', opt));
    return true;
  } catch (e) {
    try { el.click(); return true; } catch (x) { return false; }
  }
}
function findButton(doc, list) {
  const sels = 'button,a,[role="button"],input[type="button"],input[type="submit"],[class*="btn"],[class*="button"]';
  const els = doc.querySelectorAll(sels);
  for (const e of els) {
    if (e.closest && e.closest('#shbot-widget,#shbot-result')) continue;
    const txt = norm(e.textContent || e.value || e.getAttribute('aria-label') || e.getAttribute('title') || '');
    if (!txt || txt.length > 28) continue;
    const hit = list.some(k => txt === k || txt.startsWith(k + ' ') || txt.endsWith(' ' + k) || (txt.length <= 12 && txt.includes(k)));
    if (!hit) continue;
    if (e.disabled || e.getAttribute('aria-disabled') === 'true') continue;
    if (/disabled/i.test(String(e.className || ''))) continue;
    if (!visible(e)) continue;
    return e;
  }
  // Quotex class fallback
  const clsList = list.join('|').toLowerCase();
  const clsMap = [
    ['buy', '[class*="buy" i],[class*="call" i],[class*="up" i]'],
    ['sell','[class*="sell" i],[class*="put" i],[class*="down" i]']
  ];
  for (const [key, sel] of clsMap) {
    if (!list.some(x => x.toLowerCase().includes(key))) continue;
    const nodes = doc.querySelectorAll(sel);
    for (const e of nodes) {
      if (e.closest && e.closest('#shbot-widget,#shbot-result')) continue;
      if (e.disabled || !visible(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 40 || r.height < 18) continue;
      if (/container|wrapper|row|group/i.test(String(e.className || ''))) continue;
      return e;
    }
  }
  return null;
}
function balanceFromText(doc) {
  try {
    const re = /\$\s*([0-9][0-9,]*\.[0-9]{2})|([0-9][0-9,]*\.[0-9]{2})\s*(?:USD|USDT|\$)/i;
    const targeted = doc.querySelectorAll('[class*="balance" i],[class*="account" i],[class*="wallet" i],[class*="equity" i]');
    for (const el of targeted) {
      if (el.closest && el.closest('#shbot-widget,#shbot-result')) continue;
      const m = (el.textContent || '').match(re);
      if (m) {
        const v = parseFloat((m[1] || m[2]).replace(/,/g, ''));
        if (isFinite(v) && v > 0 && v < 1e9) return v;
      }
    }
    const body = doc.body ? doc.body.innerText : '';
    const m = body.match(re);
    if (!m) return null;
    const v = parseFloat((m[1] || m[2]).replace(/,/g, ''));
    return (isFinite(v) && v > 0 && v < 1e9) ? v : null;
  } catch (e) { return null; }
}
function extractCandidates(doc) {
  const out = [];
  const els = doc.querySelectorAll('span,div,p,b,strong,td,small');
  const limit = Math.min(els.length, 6000);
  for (let i = 0; i < limit; i++) {
    const e = els[i];
    if (e.closest && e.closest('#shbot-widget,#shbot-result')) continue;
    const t = (e.textContent || '').trim();
    if (!t || t.length > 22) continue;
    const v = parsePrice(t);
    if (v === null) continue;
    if (!visible(e)) continue;
    const cls = String(e.getAttribute('class') || '') + ' ' + (e.id || '') + ' ' + String(e.getAttribute('aria-label') || '');
    let score = 0;
    if (/price|current|quote|rate|chart|asset|instrument|tick|last/i.test(cls)) score += 90;
    if (/balance|wallet|equity|account|payout|profit|invest|amount|deposit/i.test(cls)) score -= 150;
    const dec = (t.split('.')[1] || '').length;
    if (dec >= 3) score += 25;
    if (v > 0.0001 && v < 1000) score += 15;
    out.push({ v, score });
  }
  return out;
}
function isPendingTradeOn(doc) {
  try {
    const els = doc.querySelectorAll('*');
    for (const e of els) {
      if (e.children.length > 2) continue;
      const t = norm(e.textContent);
      if (!t.includes('PENDING TRADE')) continue;
      let p = e;
      for (let i = 0; i < 4 && p; i++, p = p.parentElement) {
        const sw = p.querySelector('[class*="switch" i],[class*="toggle" i],[role="switch"],input[type="checkbox"]');
        if (sw) {
          if (sw.checked) return true;
          const c = String(sw.getAttribute('class') || '') + ' ' + (sw.className || '');
          if (/active|checked|enabled|true|on\b/i.test(c)) return true;
          if (/inactive|unchecked|off\b/i.test(c)) return false;
        }
      }
    }
  } catch (e) {}
  return false;
}

// =========================================================
// IFRAME MODE
// =========================================================
if (!IS_TOP) {
  let localLast = null;
  let lastBal = null;
  setInterval(() => {
    try {
      const cands = extractCandidates(document);
      let best = null, bs = -Infinity;
      for (const c of cands) {
        let s = c.score;
        if (localLast !== null) {
          const d = Math.abs(c.v - localLast) / (localLast || 1);
          if (d > 0.08) s -= 200; else s += 50 - d * 400;
        }
        if (s > bs) { bs = s; best = c; }
      }
      if (best) {
        localLast = best.v;
        window.top.postMessage({ __shbot: true, type: 'price', v: best.v, score: best.score, t: Date.now() }, '*');
      }
      const bal = balanceFromText(document);
      if (bal !== null && bal !== lastBal) {
        lastBal = bal;
        window.top.postMessage({ __shbot: true, type: 'balance', value: bal }, '*');
      }
    } catch (e) {}
  }, 250);

  window.addEventListener('message', ev => {
    const d = ev.data;
    if (!d || !d.__shbot || d.type !== 'click') return;
    const list = d.call ? CONFIG.callSelectors : CONFIG.putSelectors;
    const btn = findButton(document, list);
    let ok = false;
    if (btn) ok = fireClick(btn);
    if (ok) {
      setTimeout(() => {
        const cb = findButton(document, CONFIG.confirmSelectors);
        if (cb) fireClick(cb);
      }, 600);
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
  auto: CONFIG.autoScan,
  trade: CONFIG.autoTrade,
  busy: false,
  running: false,
  pl: 0,
  wins: 0,
  losses: 0,
  startBalance: null,
  lastBalance: null,
  realBalance: false,
  sim: false,
  loopGen: 0,
  stopped: false,
  lastPrice: null
};

const pendingTimers = new Set();
const rawHistory = [];
let iframePrice = null;
let iframePriceAt = 0;
let dragging = false, skipClick = false, sx = 0, sy = 0, lx = 0, ly = 0;
let clickSeq = 0;
let topSampler = null;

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
#shbot-row{margin-top:4px;display:flex;gap:4px;justify-content:center;align-items:center}
#shbot-tf{font:bold 10px Arial;background:#0b1020;color:#0e5;border:1px solid #0e5;border-radius:6px;padding:2px 3px;outline:none}
#shbot-toggle,#shbot-tr{font:bold 10px Arial;color:#000;background:#0e5;padding:2px 8px;border-radius:999px;cursor:pointer;display:inline-block}
#shbot-toggle.off,#shbot-tr.off{background:#f36;color:#fff}
#shbot-scan{position:fixed!important;left:0!important;top:8%;width:100vw;height:3px;background:linear-gradient(90deg,transparent,#00ff77,#00e5ff,#00ff77,transparent);box-shadow:0 0 9px #00e5ff,0 0 18px #00e5ff;z-index:2147483646;pointer-events:none;animation:shscan .9s ease-in-out infinite}
#shbot-result{position:fixed!important;inset:0!important;z-index:2147483647!important;display:flex!important;align-items:center;justify-content:center;flex-direction:column;gap:10px;pointer-events:none}
#shbot-result button{pointer-events:auto;border:1px solid rgba(255,255,255,.8);color:white;font:bold 24px Arial;padding:14px 28px;border-radius:16px;cursor:pointer}
#shbot-result .signal{min-width:165px;display:flex;align-items:center;justify-content:center;gap:13px;box-shadow:0 0 12px #fff,0 0 25px rgba(255,255,255,.7);text-shadow:0 2px 3px #333;animation:shpulse 1.3s infinite}
#shbot-result .call{background:linear-gradient(145deg,#24e88b,#008b48)}
#shbot-result .put{background:linear-gradient(145deg,#ff6470,#bd172b)}
#shbot-result .wait{background:linear-gradient(145deg,#555,#222);font-size:17px!important;animation:none!important}
#shbot-result .arrow{font-size:28px}
#shbot-result .src{font:bold 11px Arial;color:#fff;background:rgba(10,12,34,.9);border:1px solid #00e5ff;padding:5px 11px;border-radius:999px;letter-spacing:.5px}
#shbot-result .det{font:bold 10px Arial;color:#9fb0ff;background:rgba(10,12,34,.85);padding:4px 10px;border-radius:999px}
#shbot-result .nxt{font:bold 10px Arial;color:#9fb0ff;background:rgba(10,12,34,.85);padding:4px 10px;border-radius:999px}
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
  <div id="shbot-row">
    <select id="shbot-tf">${Object.keys(TF_PRESETS).map(k => `<option value="${k}">${k}</option>`).join('')}</select>
    <span id="shbot-tr">TRADE</span>
    <span id="shbot-toggle">AUTO</span>
  </div>
`;
document.body.appendChild(w);

const logoBtn  = w.querySelector('#shbot-logo');
const timerEl  = w.querySelector('#shbot-timer');
const plEl     = w.querySelector('#shbot-pl');
const statsEl  = w.querySelector('#shbot-stats');
const toggleEl = w.querySelector('#shbot-toggle');
const tradeEl  = w.querySelector('#shbot-tr');
const tfEl     = w.querySelector('#shbot-tf');
tfEl.value = currentTF;

try {
  const pos = JSON.parse(localStorage.getItem('shbot-pos') || 'null');
  if (pos && typeof pos.l === 'number') {
    w.style.left = Math.max(0, Math.min(innerWidth - 90, pos.l)) + 'px';
    w.style.top  = Math.max(0, Math.min(innerHeight - 120, pos.t)) + 'px';
    w.style.right = 'auto';
    w.style.bottom = 'auto';
  }
} catch (e) {}

// ====== PRICE SAMPLER (top) ======
function chooseBestPrice(cands, ifr) {
  const all = cands.slice();
  if (ifr && Date.now() - ifr.t < 2000) all.push({ v: ifr.v, score: (ifr.score || 0) + 10 });
  if (!all.length) return null;
  let best = null, bs = -Infinity;
  for (const c of all) {
    let s = c.score;
    if (S.lastPrice !== null) {
      const d = Math.abs(c.v - S.lastPrice) / (S.lastPrice || 1);
      if (d > 0.08) s -= 220;
      else s += 60 - d * 500;
    }
    if (s > bs) { bs = s; best = c; }
  }
  if (!best) return null;
  if (S.lastPrice !== null) {
    const d = Math.abs(best.v - S.lastPrice) / (S.lastPrice || 1);
    if (d > 0.08 && best.score < 60) return null;
  }
  return best.v;
}

function sampleTopOnce() {
  try {
    const cands = extractCandidates(document);
    const v = chooseBestPrice(cands, iframePrice);
    if (v !== null) {
      S.lastPrice = v;
      const now = Date.now();
      rawHistory.push({ t: now, v });
      while (rawHistory.length > 720) rawHistory.shift();
    }
  } catch (e) {}
}
topSampler = setInterval(sampleTopOnce, 250);
sampleTopOnce();

window.addEventListener('message', ev => {
  const d = ev.data;
  if (!d || !d.__shbot) return;
  if (d.type === 'price' && typeof d.v === 'number') {
    iframePrice = { v: d.v, score: d.score || 0, t: Date.now() };
  } else if (d.type === 'balance' && typeof d.value === 'number') {
    S.lastBalance = d.value;
    S.realBalance = true;
    if (S.startBalance === null) S.startBalance = d.value;
    refreshPL();
  }
});

function buildSeries(tf) {
  const now = Date.now();
  const arr = rawHistory.filter(p => now - p.t <= tf.windowMs);
  if (arr.length < tf.minPts) return null;
  const N = 70;
  const out = [];
  for (let i = 0; i < N; i++) {
    const idx = Math.min(arr.length - 1, Math.floor(i * (arr.length - 1) / (N - 1)));
    out.push(arr[idx].v);
  }
  return out;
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
const NAMES = ['EMA5/13','EMA13/34','EMA34-SLP','MACD','MACD-H','RSI','SMA20','ROC5'];

function decide(a, tf) {
  const x = a.slice(-90), n = x.length;
  if (n < 25) return { wait: true, reason: 'DATA', votes: {}, agree: 0, conf: 0 };

  const mx = Math.max(...x), mn = Math.min(...x);
  if (mx === mn || (mx - mn) / (mx || 1) < 1e-7) {
    return { wait: true, reason: 'NO LIVE PRICE', votes: {}, agree: 0, conf: 0 };
  }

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
    'EMA5/13':  sgn(e5 - e13),
    'EMA13/34': sgn(e13 - e34),
    'EMA34-SLP':sgn(e34 - e34prev),
    'MACD':     sgn(md[n - 1] - sig[n - 1]),
    'MACD-H':   sgn(histNow - histPrev),
    'RSI':      r > 50 ? 1 : r < 50 ? -1 : 0,
    'SMA20':    sgn(x[n - 1] - s20),
    'ROC5':     sgn(roc)
  };

  const exhausted = (r > 85 || r < 15);
  const sideways = (relRange < 1e-6) || (Math.abs(e5 - e34) / (e34 || 1) < 1e-7);

  let plus = 0, minus = 0, zeros = 0;
  NAMES.forEach(k => { const v = votes[k]; if (v > 0) plus++; else if (v < 0) minus++; else zeros++; });

  const dir = plus > minus ? 1 : minus > plus ? -1 : 0;
  const agree = dir > 0 ? plus : dir < 0 ? minus : 0;
  const conf = Math.round((agree / 8) * 100);

  if (dir !== 0 && zeros === 0 && agree === 8 && !exhausted && !sideways) {
    return { wait: false, call: dir > 0, votes, agree: 8, total: 8, conf: 100, strength: 'A+ 100%', isAPlus: true, price: x[n - 1] };
  }

  let reason = `CONFLUENCE ${agree}/8`;
  if (exhausted) reason = 'EXHAUSTION';
  else if (sideways) reason = 'SIDEWAYS';
  else if (zeros > 0) reason = `NEUTRAL (${agree}/8)`;

  return { wait: true, reason, votes, agree, total: 8, conf, strength: conf >= 75 ? 'STRONG' : conf >= 50 ? 'MEDIUM' : 'WEAK', isAPlus: false, price: x[n - 1] };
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
function clickTop(call) {
  const list = call ? CONFIG.callSelectors : CONFIG.putSelectors;
  const btn = findButton(document, list);
  if (!btn) return false;
  const ok = fireClick(btn);
  if (ok) {
    setTimeout(() => {
      const cb = findButton(document, CONFIG.confirmSelectors);
      if (cb) fireClick(cb);
    }, 600);
  }
  return ok;
}
function clickInFrames(call) {
  return new Promise(resolve => {
    const reqId = 'r' + (++clickSeq);
    let replied = false;
    const handler = ev => {
      const d = ev.data;
      if (d && d.__shbot && d.type === 'clicked' && d.reqId === reqId && d.ok && !replied) {
        replied = true;
        window.removeEventListener('message', handler);
        resolve(true);
      }
    };
    window.addEventListener('message', handler);
    document.querySelectorAll('iframe').forEach(f => {
      try { f.contentWindow.postMessage({ __shbot: true, type: 'click', call, reqId }, '*'); } catch (e) {}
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
  plEl.textContent = (S.sim ? '[SIM] ' : '[LIVE] ') + 'P:$' + S.pl + ' / T:$' + CONFIG.targetProfit;

  if (S.pl >= CONFIG.targetProfit) stopAuto('TARGET HIT +$' + CONFIG.targetProfit);
  else if (CONFIG.stopLoss > 0 && S.pl <= -CONFIG.stopLoss) stopAuto('STOP LOSS -$' + CONFIG.stopLoss);
}
function updateStats() {
  const t = S.wins + S.losses;
  statsEl.textContent = t ? `W${S.wins}/L${S.losses} ${Math.round(S.wins / t * 100)}%` : 'W0/L0';
}
function setUI() {
  toggleEl.textContent = 'AUTO ' + (S.auto ? 'ON' : 'OFF');
  toggleEl.classList.toggle('off', !S.auto);
  tradeEl.textContent = 'TRADE ' + (S.trade ? 'ON' : 'OFF');
  tradeEl.classList.toggle('off', !S.trade);
}
function stopAuto(reason) {
  S.auto = false;
  setUI();
  timerEl.textContent = reason || 'STOPPED';
}

function sleep(ms) {
  return new Promise(resolve => {
    const gen = S.loopGen;
    const t = setTimeout(() => { pendingTimers.delete(t); resolve(gen === S.loopGen); }, ms);
    pendingTimers.add(t);
  });
}
function showCard(html) {
  document.querySelectorAll('#shbot-result').forEach(e => e.remove());
  const r = document.createElement('div');
  r.id = 'shbot-result';
  r.innerHTML = html;
  document.body.appendChild(r);
  return r;
}
function getTF() { return TF_PRESETS[currentTF]; }
  // ====== SCAN CYCLE ======
async function runScanCycle() {
  if (!S.auto || S.stopped) return;
  const tf = getTF();

  let tries = 0;
  while (S.auto && !S.stopped) {
    const series = buildSeries(tf);
    if (series) break;
    const arr = rawHistory.filter(p => Date.now() - p.t <= tf.windowMs);
    timerEl.textContent = `DATA ${arr.length}/${tf.minPts}`;
    const ok = await sleep(500);
    if (!ok) return;
    if (++tries > 120) { timerEl.textContent = 'NO PRICE FEED'; await sleep(1500); tries = 0; }
  }
  if (!S.auto || S.stopped) return;

  S.busy = true;
  timerEl.textContent = 'SCAN';
  const scan = document.createElement('div');
  scan.id = 'shbot-scan';
  document.body.appendChild(scan);

  const okScan = await sleep(tf.scanMs);
  scan.remove();
  if (!okScan || !S.auto || S.stopped) { S.busy = false; return; }

  const series = buildSeries(getTF());
  const d = series ? decide(series, getTF()) : null;

  if (!d || d.wait) {
    const det = d && d.votes && Object.keys(d.votes).length
      ? NAMES.map(k => k.slice(0, 5) + (d.votes[k] > 0 ? '+' : d.votes[k] < 0 ? '-' : '=')).join(' ')
      : '';
    const src = d ? `WAIT — ${d.reason}` : 'WAIT — NO DATA';
    const r = showCard(`
      <button class="signal wait">⏸ WAIT / NO TRADE</button>
      <div class="src">${src}</div>
      ${det ? '<div class="det">' + det + '</div>' : ''}
      <div class="det">TF ${currentTF}${d && d.price ? ' | P ' + d.price : ''}</div>
      <button class="close">×</button>
    `);
    r.querySelector('.close').onclick = () => r.remove();
    const t = setTimeout(() => { if (document.contains(r)) r.remove(); }, 4000);
    pendingTimers.add(t);

    timerEl.textContent = `WAIT ${Math.round(getTF().retryMs / 1000)}s`;
    S.busy = false;
    await sleep(getTF().retryMs);
    return;
  }

  const call = d.call;
  const det = NAMES.map(k => k.slice(0, 5) + (d.votes[k] > 0 ? '+' : d.votes[k] < 0 ? '-' : '=')).join(' ');
  const r = showCard(`
    <button class="signal ${call ? 'call' : 'put'}">
      <span class="arrow">${call ? '↑' : '↓'}</span>
      <span>${call ? 'BUY / CALL' : 'SELL / PUT'}</span>
    </button>
    <div class="src">A+ 100% (8/8) | TF ${currentTF}</div>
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

  refreshPL();
  const balBefore = S.lastBalance;
  let clicked = false;
  if (S.trade && (!CONFIG.tradeOnlyAPlus || d.isAPlus)) {
    clicked = await clickTradeCrossFrame(call);
  }

  r.querySelector('.win').onclick = () => { S.pl += CONFIG.baseStake; S.wins++; updateStats(); refreshPL(); r.remove(); };
  r.querySelector('.loss').onclick = () => { S.pl -= CONFIG.baseStake; S.losses++; updateStats(); refreshPL(); r.remove(); };
  r.querySelector('.close').onclick = () => { r.remove(); clearInterval(nt); };

  if (clicked) {
    const pending = isPendingTradeOn(document);
    const waitMs = getTF().waitMs + (pending ? 65000 : 2500);
    nx.textContent = pending ? 'PENDING TRADE SET — waiting...' : 'TRADE OPENED — waiting expiry...';
    const start = Date.now();
    const cd = setInterval(() => {
      const left = Math.max(0, Math.ceil((waitMs - (Date.now() - start)) / 1000));
      nx.textContent = (pending ? 'Pending+' : 'Trade ') + left + 's left';
      if (!document.contains(r)) clearInterval(cd);
    }, 500);

    const okWait = await sleep(waitMs);
    clearInterval(cd);

    refreshPL();
    const balAfter = S.lastBalance;
    if (S.realBalance && balBefore !== null && balAfter !== null && Math.abs(balAfter - balBefore) > 0.01) {
      if (balAfter > balBefore + 0.01) S.wins++;
      else S.losses++;
      updateStats();
    } else if (!S.realBalance && okWait) {
      const win = Math.random() < 0.62;
      if (win) { S.pl += CONFIG.baseStake; S.wins++; } else { S.pl -= CONFIG.baseStake; S.losses++; }
      updateStats();
    }
    refreshPL();

    if (document.contains(r)) {
      const t = setTimeout(() => { if (document.contains(r)) r.remove(); }, 1200);
      pendingTimers.add(t);
    }
    await sleep(2500);
  } else {
    nx.textContent = 'BUY/SELL BUTTON NOT FOUND';
    const t = setTimeout(() => { if (document.contains(r)) r.remove(); }, 4000);
    pendingTimers.add(t);
    await sleep(getTF().retryMs);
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
    const ok = await sleep(1500);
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
    w.style.top  = Math.max(0, Math.min(innerHeight - 110, ly + dy)) + 'px';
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
  if (!S.auto) { S.auto = true; S.stopped = false; setUI(); autoLoop(); }
});

toggleEl.addEventListener('click', e => {
  e.stopPropagation();
  S.auto = !S.auto;
  setUI();
  if (S.auto) { S.stopped = false; autoLoop(); }
  else { S.stopped = true; S.loopGen++; timerEl.textContent = 'AUTO OFF'; }
});

tradeEl.addEventListener('click', e => {
  e.stopPropagation();
  S.trade = !S.trade;
  setUI();
});

tfEl.addEventListener('change', e => {
  e.stopPropagation();
  currentTF = tfEl.value;
  localStorage.setItem('shbot-tf', currentTF);
  timerEl.textContent = 'TF ' + currentTF;
});

// ====== CLEANUP ======
function stop() {
  S.stopped = true;
  S.loopGen++;
  clearInterval(topSampler);
  pendingTimers.forEach(t => clearTimeout(t));
  pendingTimers.clear();
  document.querySelectorAll('#shbot-widget,#shbot-style,#shbot-scan,#shbot-result').forEach(e => e.remove());
  delete window.__shbot;
}
w.querySelector('#shbot-close').onclick = e => { e.stopPropagation(); stop(); };

// ====== START ======
setUI();
updateStats();
refreshPL();
if (S.auto) autoLoop();

window.__shbot = { stop, CONFIG, S };

})();
