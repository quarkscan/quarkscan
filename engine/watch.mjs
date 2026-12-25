// Follows every Pons v2 launch, checks it once its first five seconds are over, and looks again at the ones with linked wallets.
import fs from 'node:fs'; import path from 'node:path';
import { logs, head, rpc, hex, addrOf, background } from './chain.mjs';
import { scan, FACTORY, T, WINDOW } from './scan.mjs'; import { index, crews, seenBefore, unknown } from './crew.mjs';
const DIR = process.env.DATA_DIR || new URL('../data', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1'), FILE = path.join(DIR, 'launches.json'), KEEP = 4000, BACK = Number(process.env.BACKFILL_BLOCKS || 900000), LANES = Number(process.env.SCAN_LANES || 2);
export const state = { cursor: 0, since: 0, items: new Map(), pending: new Map(), head: 0, okAt: 0, error: null, kind: new Map() };
try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); state.cursor = j.cursor; state.since = j.since; for (const x of j.items) state.items.set(x.token, x); for (const [a, k] of j.kind || []) state.kind.set(a, k); for (const [t, b] of j.pending || []) state.pending.set(t, { block: b, tries: 0 }); } catch { /* first run */ }
let dirty = false;
export function save() { if (!dirty) return; dirty = false; fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify({ cursor: state.cursor, since: state.since, pending: [...state.pending].map(([t, p]) => [t, p.block]), kind: [...state.kind], items: [...state.items.values()] })); fs.renameSync(FILE + '.tmp', FILE); }
const ROLE = { batch: 'b', signer: 's', launch: 'l', exempt: 'e' };
export function brief(r) { return { dev: r.deployer, who: r.list.slice(0, 12).map((w) => [w.address, w.bought, w.why.map((x) => ROLE[x]).join('')]), signers: r.signers || [], paid: r.linked.paid, received: r.linked.received, token: r.token, name: r.name, symbol: r.symbol, time: r.time, block: r.block, level: r.level, stage: r.stage, share: r.linked.share, held: r.linked.held, wallets: r.linked.wallets, exempt: r.exempt.bought, launch: r.list.some((w) => w.why.includes('launch')), buyers: r.buyersInWindow, firstOut: r.linked.firstOut, checkedAt: r.checkedAt }; }
export function remember(r) { if (!r.complete) return; state.items.set(r.token, brief(r)); ix = null; state.pending.delete(r.token); dirty = true; if (state.items.size > KEEP) { const old = [...state.items.values()].sort((a, b) => a.block - b.block).slice(0, state.items.size - KEEP); for (const x of old) state.items.delete(x.token); state.since = Math.max(state.since, old.at(-1).time); } }
const DEV = 3;                                   // topic of the launch event that names the deployer
async function find() {
  const tip = await head(); state.head = tip; if (!state.cursor) { state.cursor = tip - BACK; state.since = Number((await rpc('eth_getBlockByNumber', [hex(state.cursor), false])).timestamp); }
  while (state.cursor < tip - WINDOW) { const to = Math.min(state.cursor + 100000, tip - WINDOW); for (const l of await logs({ address: FACTORY, topics: [T.launched], fromBlock: state.cursor + 1, toBlock: to })) { const t = addrOf(l.topics[1]); if (!state.items.has(t)) state.pending.set(t, { block: Number(l.blockNumber), tries: 0 }); } state.cursor = to; dirty = true; }
}
async function work() {
  const todo = [...state.pending].sort((a, b) => b[1].block - a[1].block).slice(0, 60);
  await Promise.all(Array.from({ length: LANES }, async () => { for (let x; (x = todo.shift());) { const [t, p] = x; try { const r = await scan(t, { block: p.block }); remember(r); if (r.level === 'heavy') state.keep?.(r); } catch (e) { if (++p.tries >= 5) { state.pending.delete(t); dirty = true; console.error('[watch] gave up on', t, e.message); } } } }));
}
let ix = null, list = null; const idx = () => (ix ||= (list = null, index([...state.items.values()])));
export const repeats = () => { const m = idx(); return (list ||= crews([...state.items.values()], state.kind, m)); };
export const before = (r) => seenBefore(brief(r), idx(), state.kind);
/** Is an address that came back a person's wallet or a contract? Asked once, then remembered. */
async function kinds() {
  const l = unknown(idx(), state.kind).slice(0, 40); if (!l.length) return;
  await Promise.all(l.map((a) => rpc('eth_getCode', [a, 'latest']).then((c) => { state.kind.set(a, c === '0x' || c.startsWith('0xef0100') ? 'wallet' : 'contract'); }))); list = null; dirty = true;
}
/** Launches stored before roles were kept get their deployer from the launch event, and the interesting ones are read again. */
async function upgrade() {
  const old = [...state.items.values()].filter((x) => !x.dev); if (!old.length) return;
  const b = old.map((x) => x.block), lo = Math.min(...b), hi = Math.max(...b), l = []; for (let a = lo; a <= hi; a += 100000) l.push(...await logs({ address: FACTORY, topics: [T.launched], fromBlock: a, toBlock: Math.min(hi, a + 99999) }));
  for (const e of l) { const x = state.items.get(addrOf(e.topics[1])); if (x && !x.dev && e.topics[DEV]) { x.dev = addrOf(e.topics[DEV]); if (x.share) x.checkedAt = 0; } } ix = null; dirty = true;
}
async function again() { const now = Date.now() / 1000, l = [...state.items.values()].filter((x) => (x.share >= 1 && now - x.time < 3 * 86400 && now - x.checkedAt > 900) || (x.share && !x.checkedAt)).sort((a, b) => a.checkedAt - b.checkedAt).slice(0, 12); for (const x of l) await scan(x.token, { block: x.block }).then(remember).catch(() => { x.checkedAt = Math.floor(now) - 600; }); }
export const loop = () => background(run);
async function run() { for (;;) { try { await find(); await upgrade(); await work(); await kinds(); if (!state.pending.size) await again(); state.okAt = Date.now(); state.error = null; } catch (e) { state.error = e.message; console.error('[watch]', e.message); } save(); await new Promise((r) => setTimeout(r, state.pending.size ? 500 : 12000)); } }
export function stats() {
  const l = [...state.items.values()], flagged = l.filter((x) => x.share >= 5), pool = l.filter((x) => x.stage === 'pool');
  return { since: state.since, checked: l.length, waiting: state.pending.size, flagged: flagged.length, bundles: flagged.filter((x) => x.wallets > 1).length, heavy: l.filter((x) => x.share >= 20).length, emptied: flagged.filter((x) => x.held < x.share * 0.05).length, graduated: pool.length, graduatedFlagged: pool.filter((x) => x.share >= 5).length, head: state.head, updatedAt: state.okAt };
}
