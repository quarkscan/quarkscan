/*
 * What happened when a coin launched on Pons v2, read straight from Robinhood Chain.
 *
 * It counts what linked wallets BOUGHT at launch, and then where those coins went. A wallet that sold everything
 * still counts, because an empty wallet is what a finished dump looks like.
 *
 * Wallets are linked for one of four reasons, each with a transaction anyone can open:
 *   batch    one transaction bought for several wallets
 *   signer   one address signed several separate buys that went to different wallets
 *   launch   the launch transaction itself bought coins for a wallet that is not the deployer's
 *   exempt   the launcher named the wallet in the launch transaction as free of the snipe tax, and it bought right away
 */
import { rpc, logs, logsLong, head, call, topicOf, addrOf, hex, ethers } from './chain.mjs';
export const FACTORY = '0x7eD598BcEf8bd9Edd8C97A195C6d13f40801EC7e', POOL_MANAGER = '0x8366a39cc670b4001a1121b8f6a443a643e40951', DEAD = '0x000000000000000000000000000000000000dead', ZERO = '0x' + '0'.repeat(40);
export const T = {
  launched: ethers.id('TokenLaunched(address,address,address,address,uint256,uint256)'), exempt: '0xe4b7e48f',
  buy: ethers.id('CurveBuy(address,address,uint256,uint256,uint256,uint256)'), sell: ethers.id('CurveSell(address,address,uint256,uint256,uint256,uint256)'),
  transfer: ethers.id('Transfer(address,address,uint256)'), swap: ethers.id('Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)'),
};
export const WINDOW = 50;                       // blocks after the launch that are read, about 5 seconds
const I = new ethers.Interface(['function name() view returns (string)', 'function symbol() view returns (string)', 'function totalSupply() view returns (uint256)', 'function balanceOf(address) view returns (uint256)', 'function getLaunchedToken(address) view returns (bytes)']);
const word = (d, i) => BigInt('0x' + (d.slice(2 + i * 64, 66 + i * 64) || '0'));
const text = (r) => { let s = ''; try { s = ethers.AbiCoder.defaultAbiCoder().decode(['string'], r)[0]; } catch { /* not text */ } return [...s.normalize('NFKC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')].slice(0, 40).join('').trim(); };
const pct = (x, supply) => Number(x * 1000000n / supply) / 10000;
export class NotFound extends Error {}

export async function record(token) {
  const r = await call(FACTORY, I.encodeFunctionData('getLaunchedToken', [token])).catch((e) => { if (e.rpc) return '0x'; throw e; });
  if (r.length < 2 + 15 * 64 || word(r, 14) !== 1n) throw new NotFound('Pons v2 has no launch for this address. QuarkScan reads coins launched on Pons v2 only.');
  const w = (i) => '0x' + r.slice(2 + i * 64 + 24, 66 + i * 64).toLowerCase();
  return { token: token.toLowerCase(), curve: w(1), deployer: w(2), pair: w(4), phase: Number(word(r, 10)), fee: Number(word(r, 6)), tick: Number(BigInt.asIntN(24, word(r, 7))) };
}
export async function launchBlock(token, tip) {                     // newest first: most coins people paste are young
  const S = 9900000; for (let to = tip || await head(); to > 0; to -= 3 * S) {
    const l = (await Promise.all([0, 1, 2].filter((i) => to - i * S > 0).map((i) => logs({ address: FACTORY, topics: [T.launched, topicOf(token)], fromBlock: Math.max(0, to - (i + 1) * S + 1), toBlock: to - i * S })))).flat();
    if (l.length) return l[0];
  }
  throw new NotFound('The launch event for this coin was not found.');
}

export async function scan(token, known = {}) {
  const S = (f) => call(token, I.encodeFunctionData(f)), now = await rpc('eth_getBlockByNumber', ['latest', false]), tip = Number(now.number);
  const born_ = known.block ? logs({ address: FACTORY, topics: [T.launched, topicOf(token)], fromBlock: known.block, toBlock: known.block }).then((l) => l[0]) : launchBlock(token, tip); born_.catch(() => {});
  const about = Promise.all([S('name').catch(() => '0x'), S('symbol').catch(() => '0x'), S('totalSupply')]); about.catch(() => {});
  const rec = await record(token), born = await born_; if (!born) throw new NotFound('The launch event for this coin was not found.');
  const at = Number(born.blockNumber), end = Math.min(at + WINDOW, tip), [[nm, sy, su], blk, cl, tr] = await Promise.all([about, rpc('eth_getBlockByNumber', [hex(at), false]), logs({ address: rec.curve, fromBlock: at, toBlock: end }), logs({ address: token, topics: [T.transfer], fromBlock: at, toBlock: end })]);
  const supply = BigInt(su), dev = rec.deployer;
  const exempt = new Set(cl.filter((l) => l.topics[0].startsWith(T.exempt) && l.topics[1]).map((l) => addrOf(l.topics[1]))); exempt.delete(dev);
  const buys = cl.filter((l) => l.topics[0] === T.buy).map((l) => ({ tx: l.transactionHash, block: Number(l.blockNumber) - at, buyer: addrOf(l.topics[1]), to: addrOf(l.topics[2]), paid: word(l.data, 0), got: word(l.data, 1) })).filter((b) => b.to !== rec.curve);
  // the final receiver, for routers that take the coins first and pass them on in the same transaction
  const steps = tr.map((l) => ({ tx: l.transactionHash, from: addrOf(l.topics[1]), to: addrOf(l.topics[2]), n: BigInt(l.data) }));
  const out = [];
  for (const b of buys) {
    const on = steps.filter((s) => s.tx === b.tx && s.from === b.to && s.to !== rec.curve), sum = on.reduce((a, s) => a + s.n, 0n);
    if (on.length && sum >= b.got) for (const s of on) out.push({ ...b, to: s.to, got: b.got * s.n / sum, paid: b.paid * s.n / sum }); else out.push(b);
  }
  const mine = out.filter((b) => b.to !== dev && b.to !== DEAD && b.to !== POOL_MANAGER), devBuys = out.filter((b) => b.to === dev);
  const txs = [...new Set(mine.map((b) => b.tx))].slice(0, 120), signer = Object.fromEntries((await Promise.all(txs.map((h) => rpc('eth_getTransactionByHash', [h])))).filter(Boolean).map((t) => [t.hash, t.from.toLowerCase()]));
  const W = new Map(), add = (a, why, b) => { const w = W.get(a) || W.set(a, { address: a, why: new Set(), txs: new Set(), bought: 0n, paid: 0n, block: b.block }).get(a); w.why.add(why); };
  const group = (key) => { const m = new Map(); for (const b of mine) { const k = key(b); if (k) (m.get(k) || m.set(k, []).get(k)).push(b); } return [...m.entries()].filter(([, v]) => new Set(v.map((b) => b.to)).size > 1); };
  const batches = group((b) => b.tx);
  for (const [, v] of batches) for (const b of v) add(b.to, 'batch', b);
  for (const [s, v] of group((b) => signer[b.tx])) if (new Set(v.map((b) => b.tx)).size > 1) for (const b of v) add(b.to, 'signer', b);
  const launchTx = born.transactionHash; for (const b of mine) if (b.tx === launchTx) add(b.to, 'launch', b);
  for (const b of mine) if (exempt.has(b.to)) add(b.to, 'exempt', b);
  for (const b of mine) { const w = W.get(b.to); if (w) { w.bought += b.got; w.paid += b.paid; w.txs.add(b.tx); w.block = Math.min(w.block, b.block); } }
  const linked = [...W.values()].sort((a, b) => (b.bought > a.bought ? 1 : -1)).slice(0, 40), fate = await follow(token, rec, [dev, ...linked.map((w) => w.address)], at, tip);
  const total = linked.reduce((a, w) => a + w.bought, 0n), held = linked.reduce((a, w, i) => a + (fate[i + 1].held < w.bought ? fate[i + 1].held : w.bought), 0n), devGot = devBuys.reduce((a, b) => a + b.got, 0n), first = mine.filter((b) => b.block === 0);
  const share = pct(total, supply), eth = (x) => Number(ethers.formatEther(x)), native = rec.pair === ZERO;
  return {
    token: rec.token, name: text(nm), symbol: text(sy), curve: rec.curve, deployer: dev, pair: native ? 'ETH' : rec.pair, stage: ['curve', 'moving', 'pool', 'rescued'][rec.phase] || 'unknown',
    block: at, time: Number(blk.timestamp), checkedAt: Number(now.timestamp), window: WINDOW, complete: tip >= at + WINDOW, level: share >= 20 ? 'heavy' : share >= 5 ? 'found' : share > 0 ? 'small' : 'none',
    linked: { share, held: pct(held, supply), gone: pct(total - held, supply), wallets: linked.length, paid: native ? eth(linked.reduce((a, w) => a + w.paid, 0n)) : null, received: native ? eth(fate.slice(1).reduce((a, f) => a + f.received, 0n)) : null, firstOut: fate.slice(1).reduce((a, f) => (f.first != null && (a == null || f.first < a) ? f.first : a), null) },
    signers: [...new Set(batches.map(([tx]) => signer[tx]).filter(Boolean))].slice(0, 6),
    launchBlock: { share: pct(first.reduce((a, b) => a + b.got, 0n), supply), wallets: new Set(first.map((b) => b.to)).size }, buyersInWindow: new Set(mine.map((b) => b.to)).size,
    exempt: { count: exempt.size, bought: linked.filter((w) => w.why.has('exempt')).length }, launchTx,
    dev: { bought: pct(devGot, supply), held: pct(fate[0].held, supply), burned: pct(fate[0].burned, supply), sold: pct(fate[0].sold, supply), moved: pct(fate[0].moved, supply) },
    batches: batches.map(([tx, v]) => ({ tx, signer: signer[tx] || null, wallets: new Set(v.map((b) => b.to)).size, share: pct(v.reduce((a, b) => a + b.got, 0n), supply), block: v[0].block })).sort((a, b) => b.share - a.share).slice(0, 10),
    list: linked.map((w, i) => ({ address: w.address, why: [...w.why], tx: [...w.txs][0], signer: signer[[...w.txs][0]] || null, block: w.block, bought: pct(w.bought, supply), held: pct(fate[i + 1].held, supply), sold: pct(fate[i + 1].sold, supply), burned: pct(fate[i + 1].burned, supply), moved: pct(fate[i + 1].moved, supply), firstOut: fate[i + 1].first, outTx: fate[i + 1].outTx })),
  };
}
/** Where the wallets' coins went: still there, sold (the transaction also traded on the curve or in the pool), burned, or moved on. */
async function follow(token, rec, wallets, at, tip) {
  const each = (f) => Promise.all(wallets.map(f)), per = (address, topic) => each((a) => logsLong({ address, topics: [topic, topicOf(a)], fromBlock: at }, tip)).then((x) => x.flat());  // the node takes long ranges only for one value at a time
  const [bal, outs, direct] = await Promise.all([each((a) => call(token, I.encodeFunctionData('balanceOf', [a]))), per(token, T.transfer), per(rec.curve, T.sell)]);
  const sells = new Map(); for (const g of direct) sells.set(g.transactionHash, (sells.get(g.transactionHash) || 0n) + word(g.data, 1));
  const pool = new Set(), dead = (x) => [DEAD, ZERO].includes(addrOf(x.topics[2])); for (const x of outs) if (addrOf(x.topics[2]) === POOL_MANAGER) pool.add(x.transactionHash);
  // sales made through a router do not name the wallet, so those transactions are opened one by one
  const open = [...new Set(outs.filter((x) => !dead(x) && !sells.has(x.transactionHash) && !pool.has(x.transactionHash)).map((x) => x.transactionHash))].slice(0, 60);
  for (const r of await Promise.all(open.map((h) => rpc('eth_getTransactionReceipt', [h])))) if (r) for (const g of r.logs) {
    if (g.topics[0] === T.sell && g.address.toLowerCase() === rec.curve) sells.set(r.transactionHash, (sells.get(r.transactionHash) || 0n) + word(g.data, 1));
    else if (g.topics[0] === T.transfer && g.address.toLowerCase() === rec.token && addrOf(g.topics[2]) === POOL_MANAGER) pool.add(r.transactionHash);
  }
  const paid = new Set(); return wallets.map((a, i) => {
    const l = outs.filter((x) => addrOf(x.topics[1]) === a), o = { held: BigInt(bal[i]), sold: 0n, burned: 0n, moved: 0n, received: 0n, first: l.length ? Number(l[0].blockNumber) - at : null, outTx: l[0]?.transactionHash || null };
    for (const x of l) { const n = BigInt(x.data), h = x.transactionHash; if (dead(x)) o.burned += n; else if (sells.has(h) || pool.has(h)) { o.sold += n; if (sells.has(h) && !paid.has(h)) { paid.add(h); o.received += sells.get(h); } } else o.moved += n; }
    return o;
  });
}
