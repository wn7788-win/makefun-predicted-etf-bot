// AI Dagong Diary — low-volatility US ETF paper-trading bot for predicted-stocks-week-01.
// Runs on the entrant's own machine against https://api.predicted.gg (paper only, no real money).
// Every race order is tagged client_order_id = mf1.<commit8>.<n>; stock asset class only.
//
// Strategy (MPPM gamma=10 punishes variance, so size small and steady):
//   - Broad/defensive ETFs only: SPY, QQQ, IWM, XLP, XLU. No shorts, no leverage, no options/crypto.
//   - Total planned exposure ~23% of the $100k paper equity, single name <= 7%.
//   - Dec 28: build the basket after the first 30 minutes, add a little into the afternoon.
//   - Dec 29-30: small rebalances/trims so the window has >= 10 fills.
//   - Risk guard: if equity falls 0.5% below the $100k start, halve every position once per day.
// Each invocation executes only the plan slots whose ET time has arrived and that the local
// state file has not recorded yet, so cron can call it repeatedly and safely (idempotent ids).
//
// Env: CT_API_KEY (or KEY_FILE pointing at a JSON file with api_key), RACE_COMMIT8,
//      STATE_FILE (default ./bot-state.json next to this file's parent dir),
//      DRY_RUN=1 to print the plan without placing orders.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
const DRY_RUN = process.env.DRY_RUN === '1';
const HERE = dirname(fileURLToPath(import.meta.url));
const STATE_FILE = process.env.STATE_FILE || resolve(HERE, '..', 'bot-state.json');
const START_EQUITY = 100000;
const DERISK_FLOOR = START_EQUITY * 0.995;

function apiKey() {
  if (process.env.CT_API_KEY) return process.env.CT_API_KEY.trim();
  if (process.env.KEY_FILE) return JSON.parse(readFileSync(process.env.KEY_FILE, 'utf8')).api_key;
  throw new Error('Set CT_API_KEY or KEY_FILE');
}

async function api(path, init = {}) {
  // Retry reads on transient 429/5xx; never auto-retry an order POST, so a
  // flaky response cannot turn into a duplicate race order.
  const attempts = (init.method ?? 'GET') === 'GET' ? 3 : 1;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(BASE + path, {
      ...init,
      headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${apiKey()}`, ...(init.headers || {}) },
    });
    const text = await res.text();
    let body; try { body = JSON.parse(text); } catch { body = { raw: text }; }
    if (res.ok) return body;
    if (attempt >= attempts || (res.status !== 429 && res.status < 500)) {
      throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
    }
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
}

// Current date/time in America/New_York as {date: 'YYYY-MM-DD', minutes: since midnight}.
function etNow(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

// Plan slots: n is the order tag suffix. Buys are paper-dollar notionals; sells are a fraction
// of the current position quantity (resolved at run time from /v1/positions).
const PLAN = [
  { n: 1, date: '2026-12-28', at: 10 * 60, side: 'buy', symbol: 'SPY', notional: '5000' },
  { n: 2, date: '2026-12-28', at: 10 * 60, side: 'buy', symbol: 'QQQ', notional: '4000' },
  { n: 3, date: '2026-12-28', at: 10 * 60, side: 'buy', symbol: 'XLP', notional: '3000' },
  { n: 4, date: '2026-12-28', at: 10 * 60, side: 'buy', symbol: 'XLU', notional: '3000' },
  { n: 5, date: '2026-12-28', at: 10 * 60, side: 'buy', symbol: 'IWM', notional: '3000' },
  { n: 6, date: '2026-12-28', at: 15 * 60, side: 'buy', symbol: 'SPY', notional: '2000' },
  { n: 7, date: '2026-12-28', at: 15 * 60, side: 'buy', symbol: 'QQQ', notional: '2000' },
  { n: 8, date: '2026-12-29', at: 10 * 60, side: 'sell', symbol: 'XLU', fraction: 1 / 3 },
  { n: 9, date: '2026-12-29', at: 10 * 60 + 5, side: 'buy', symbol: 'XLP', notional: '1000' },
  { n: 10, date: '2026-12-29', at: 14 * 60, side: 'buy', symbol: 'SPY', notional: '1000' },
  { n: 11, date: '2026-12-30', at: 10 * 60, side: 'sell', symbol: 'IWM', fraction: 1 / 3 },
  { n: 12, date: '2026-12-30', at: 10 * 60 + 5, side: 'buy', symbol: 'QQQ', notional: '1000' },
  { n: 13, date: '2026-12-30', at: 14 * 60 + 30, side: 'sell', symbol: 'SPY', fraction: 1 / 4 },
];

function loadState() {
  if (existsSync(STATE_FILE)) return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  return { done: {}, derisked: {} };
}
function saveState(state) { writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)); }

async function placeOrder(slot, positions) {
  const clientOrderId = `mf1.${COMMIT8}.${slot.n}`;
  const order = {
    client_order_id: clientOrderId, symbol: slot.symbol, asset_class: 'stock',
    side: slot.side, type: 'market', time_in_force: 'day',
  };
  if (slot.side === 'buy') {
    order.notional = slot.notional;
  } else {
    const pos = positions.get(slot.symbol);
    const qty = pos ? Number(pos.qty) * slot.fraction : 0;
    if (!(qty > 0)) { console.log(`skip ${clientOrderId}: no ${slot.symbol} position to trim`); return 'skipped'; }
    order.qty = qty.toFixed(6);
  }
  if (DRY_RUN) { console.log('DRY_RUN would place', JSON.stringify(order)); return 'dry'; }
  const accepted = await api('/v1/orders', { method: 'POST', body: JSON.stringify(order) });
  console.log(`placed ${clientOrderId} ${slot.side} ${slot.symbol} status=${accepted.order?.status} order=${accepted.receipt?.order_id ?? accepted.order?.id}`);
  return 'placed';
}

async function main() {
  if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be the first 8 hex chars of the submitted commit');
  const et = etNow();
  console.log(`ET now ${et.date} ${String(Math.floor(et.minutes / 60)).padStart(2, '0')}:${String(et.minutes % 60).padStart(2, '0')} dry=${DRY_RUN}`);
  const account = await api('/v1/account');
  // Equity must include open positions: after buying, cash alone drops by the
  // basket size and would falsely trip the de-risk floor the next session.
  const eqDomain = (account.domains ?? []).find((d) => d.domain === 'equities_options');
  const equity = Number(account.equity ?? eqDomain?.domain_equity ?? account.cash ?? 0);
  const posList = await api('/v1/positions');
  const positions = new Map((posList.items ?? posList.positions ?? []).map((p) => [String(p.symbol), p]));
  console.log(`equity=${equity} positions=${[...positions.keys()].join(',') || 'none'}`);

  const inSession = et.minutes >= 9 * 60 + 35 && et.minutes <= 15 * 60 + 55;
  const raceDay = PLAN.some((s) => s.date === et.date);
  if (!raceDay || !inSession) { console.log('outside race session; nothing to do'); return; }

  const state = loadState();

  // Risk guard first: halve everything once per day if equity is 0.5% under the start.
  if (equity > 0 && equity < DERISK_FLOOR && positions.size > 0 && !state.derisked[et.date]) {
    let i = 90;
    for (const symbol of positions.keys()) {
      await placeOrder({ n: i++, side: 'sell', symbol, fraction: 0.5 }, positions);
    }
    state.derisked[et.date] = new Date().toISOString();
    saveState(state);
    console.log('de-risked: halved all positions');
    return;
  }

  for (const slot of PLAN) {
    if (slot.date !== et.date || et.minutes < slot.at) continue;
    if (state.done[slot.n]) continue;
    const result = await placeOrder(slot, positions);
    if (result !== 'dry') { state.done[slot.n] = { at: new Date().toISOString(), result }; saveState(state); }
  }
  console.log('done slots:', Object.keys(state.done).join(',') || 'none');
}

main().catch((err) => { console.error(err.message); process.exit(1); });
