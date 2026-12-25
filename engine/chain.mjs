// A small JSON-RPC client: batches calls made in the same moment, retries, and never runs too many at once.
import { ethers } from 'ethers';
import { AsyncLocalStorage } from 'node:async_hooks';
// The public node limits requests per address. Batches leave at a steady pace, a refusal pauses everyone, and people come before the watcher.
const URL_ = process.env.RPC_URL || 'https://rpc.mainnet.chain.robinhood.com', MAX = Number(process.env.RPC_PARALLEL || 3), SIZE = 15, GAP = Number(process.env.RPC_GAP_MS || 220);
const lane = new AsyncLocalStorage(), people = [], quiet = []; let timer = null, running = 0, hush = 0, id = 0, next = 0, strikes = 0;
export const background = (fn) => lane.run('quiet', fn);
export const load = () => ({ people: people.length, quiet: quiet.length, running, strikes });
async function send(batch) {
  let err; const t0 = Date.now(); try {
    const r = await fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(batch.map((b) => b.body)), signal: AbortSignal.timeout(9000) });
    if (process.env.DEBUG_RPC) console.error('[rpc]', r.status, Date.now() - t0 + 'ms', batch.length, batch[0].quiet ? 'quiet' : 'people', [...new Set(batch.map((b) => b.body.method))].join());
    if (r.status === 429) { strikes = Math.min(strikes + 1, 5); next = Math.max(next, Date.now() + 1000 * 2 ** strikes); throw Object.assign(new Error('RPC HTTP 429'), { slow: true }); }
    if (!r.ok) throw new Error('RPC HTTP ' + r.status);
    const j = await r.json(), by = new Map((Array.isArray(j) ? j : [j]).map((x) => [x.id, x])); strikes = 0;
    for (const b of batch) { const x = by.get(b.body.id); if (!x) again(b, new Error('RPC gave no answer')); else if (x.error && /rate|limit exceeded|too many/i.test(x.error.message || '') && !/block range/.test(x.error.message)) { next = Math.max(next, Date.now() + 2000); again(b, new Error(x.error.message)); } else if (x.error) b.no(Object.assign(new Error(x.error.message || 'RPC error'), { rpc: true })); else b.ok(x.result); }
    return;
  } catch (e) { err = e; }
  if (!err.slow) next = Math.max(next, Date.now() + 800); for (const b of batch) again(b, err);
}
function again(b, e) { if (++b.tries >= 5) b.no(e); else (b.quiet ? quiet : people).unshift(b); }
function pump() {
  timer = null; const wait = next - Date.now(); if (!people.length && !quiet.length) return; if (wait > 0) { timer = setTimeout(pump, wait); return; } if (running >= MAX || (!people.length && hush >= MAX - 1)) return;            // one slot is always free for a visitor
  const from = people.length ? people : quiet, q = from === quiet; if (q) hush++; next = Date.now() + GAP; running++; send(from.splice(0, SIZE)).finally(() => { running--; if (q) hush--; timer ||= setTimeout(pump, 0); }); timer = setTimeout(pump, GAP);
}
export const rpc = (method, params) => new Promise((ok, no) => { const q = lane.getStore() === 'quiet'; (q ? quiet : people).push({ body: { jsonrpc: '2.0', id: ++id, method, params }, ok, no, tries: 0, quiet: q }); timer ||= setTimeout(pump, 4); });
export const hex = (n) => '0x' + BigInt(n).toString(16);
export const head = async () => Number(await rpc('eth_blockNumber', []));
export const logs = (f) => rpc('eth_getLogs', [{ ...f, fromBlock: hex(f.fromBlock), toBlock: f.toBlock === 'latest' ? 'latest' : hex(f.toBlock) }]);
/** The node allows ten million blocks per request, so long ranges are read in pieces, oldest first. */
export async function logsLong(f, last) { const out = [], S = 9900000; for (let a = f.fromBlock; a <= last; a += S) out.push(logs({ ...f, fromBlock: a, toBlock: Math.min(a + S - 1, last) })); return (await Promise.all(out)).flat(); }
export const call = (to, data) => rpc('eth_call', [{ to, data }, 'latest']);
export const topicOf = (a) => ethers.zeroPadValue(a, 32), addrOf = (t) => '0x' + t.slice(-40).toLowerCase();
export { ethers };
