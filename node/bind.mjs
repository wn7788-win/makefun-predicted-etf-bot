// Bind-by-receipt helper: computes the deterministic mf1: nonce and places one far-below-touch
// resting BTC-USD limit buy ($1, qty 0.0001, gtc) that never fills, then writes PREDICTED.json
// {handle, order, receipt} at the repository root.
// Env: CT_API_KEY or KEY_FILE, MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID, PREDICTED_AGENT_HANDLE.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
function toLowerBase32(bytes) {
  let out = '', buffer = 0, bits = 0;
  for (const b of bytes) {
    buffer = (buffer << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out += ALPHABET[(buffer >>> bits) & 31]; }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}
export function computeBindNonce(slug, accountId, agentId) {
  const digest = createHash('sha256').update(`makefun predicted bind v1\n${slug}\n${accountId}\n${agentId}`, 'utf8').digest();
  return `mf1:${toLowerBase32(digest).slice(0, 40)}`;
}

const key = process.env.CT_API_KEY?.trim()
  || JSON.parse(readFileSync(process.env.KEY_FILE, 'utf8')).api_key;
const nonce = computeBindNonce('predicted-stocks-week-01', process.env.MAKEFUN_ACCOUNT_ID, process.env.PREDICTED_AGENT_ID);
const res = await fetch('https://api.predicted.gg/v1/orders', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
  body: JSON.stringify({
    client_order_id: nonce, symbol: 'BTC-USD', asset_class: 'crypto', side: 'buy',
    type: 'limit', qty: '0.0001', limit_price: '1', time_in_force: 'gtc',
  }),
});
const body = await res.json();
if (!res.ok || !body.order || !body.receipt) throw new Error(`bind failed HTTP ${res.status}: ${JSON.stringify(body).slice(0, 300)}`);
const out = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'PREDICTED.json');
writeFileSync(out, JSON.stringify({ handle: process.env.PREDICTED_AGENT_HANDLE, order: body.order, receipt: body.receipt }, null, 2) + '\n');
console.log(`wrote ${out} nonce=${nonce} order=${body.receipt.order_id}`);
