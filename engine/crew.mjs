/*
 * Wallets that come back. One launch can look harmless; the same wallet inside eight of them does not.
 *
 * Built only from launches QuarkScan has already checked. Three roles tie an address to a launch:
 *   launched  it deployed the coin
 *   bought    it is one of the linked wallets of that launch
 *   signed    it signed the transaction that bought for several wallets
 *
 * Contracts are left out: a router or a bot contract appears in many launches without meaning anything.
 * "launcher" groups are held together by addresses the launch itself points at (the deployer, a wallet the launch
 * paid, a wallet the launcher freed from the tax). "buyer" groups only share someone who bought, so the coins
 * themselves may have nothing to do with each other.
 */
const flagged = (x) => x.share >= 5;

/** address -> [{ x: launch, as: Set of roles, near: the launch itself points at this address }] */
export function index(items) {
  const m = new Map();
  const add = (a, x, role, near) => {
    if (!a) return; const l = m.get(a) || m.set(a, []).get(a); let e = l.find((y) => y.x === x);
    if (!e) l.push((e = { x, as: new Set(), near: false })); e.as.add(role); e.near ||= near;
  };
  for (const x of items) {
    add(x.dev, x, 'launched', true);
    for (const [a, , why] of x.who || []) add(a, x, 'bought', /[le]/.test(why));
    for (const a of x.signers || []) add(a, x, 'signed', a === x.dev);
  }
  return m;
}
/** Addresses seen in two launches or more whose type is not known yet. */
export const unknown = (m, kind) => [...m].filter(([a, l]) => l.length > 1 && !kind.has(a) && l.some((e) => flagged(e.x))).map(([a]) => a);

const small = (x) => ({ token: x.token, symbol: x.symbol, name: x.name, time: x.time, share: x.share, held: x.held, level: x.level, wallets: x.wallets, launch: x.launch });
const byTime = (a, b) => b.time - a.time;

export function crews(items, kind, m = index(items)) {
  const back = [...m].filter(([a, l]) => l.length > 1 && kind.get(a) === 'wallet' && l.some((e) => flagged(e.x)));
  const root = new Map(), find = (x) => { while (root.has(x) && root.get(x) !== x) x = root.get(x); return x; };
  const near = back.map(([a, l]) => [a, l.filter((e) => e.near)]).filter(([, l]) => l.length > 1);
  for (const [, l] of near) for (const e of l.slice(1)) { const a = find(l[0].x), b = find(e.x); if (a !== b) root.set(b, a); }
  const groups = new Map(); for (const [a, l] of near) { const r = find(l[0].x), g = groups.get(r) || groups.set(r, { side: 'launcher', set: new Set(), who: [] }).get(r); for (const e of l) g.set.add(e.x); g.who.push([a, l]); }
  const out = [...groups.values()];
  for (const [a, l] of back) if (!out.some((g) => g.side === 'launcher' && l.every((e) => g.set.has(e.x)))) out.push({ side: 'buyer', set: new Set(l.map((e) => e.x)), who: [[a, l]] });
  // wallets that always buy together are one group, not one group each
  const seen = new Map(); for (const g of out) { const k = g.side + [...g.set].map((x) => x.token).sort().join(); const o = seen.get(k); if (o) o.who.push(...g.who); else seen.set(k, g); }
  return [...seen.values()].map((g) => {
    const l = [...g.set].sort(byTime), hit = l.filter(flagged), sum = (k) => l.reduce((a, x) => a + (x[k] || 0), 0);
    const who = g.who.sort((a, b) => b[1].length - a[1].length);
    return { id: who[0][0], side: g.side, launches: l.length, flagged: hit.length, emptied: hit.filter((x) => x.held < x.share * .05).length, average: hit.length ? hit.reduce((a, x) => a + x.share, 0) / hit.length : 0, paid: sum('paid'), received: sum('received'), first: l.at(-1).time, last: l[0].time, wallets: who.slice(0, 12).map(([a, e]) => ({ address: a, launches: e.length, as: [...new Set(e.flatMap((y) => [...y.as]))] })), coins: l.slice(0, 60).map(small) };
  }).filter((g) => g.flagged).sort((a, b) => (b.side === 'launcher') - (a.side === 'launcher') || b.flagged - a.flagged || b.launches - a.launches);
}

/** For one report: which of its own addresses were seen in other launches. */
export function seenBefore(x, m, kind) {
  const own = [x.dev, ...(x.who || []).map((w) => w[0]), ...(x.signers || [])], out = [];
  for (const a of new Set(own)) {
    if (kind.get(a) !== 'wallet') continue; const l = m.get(a) || [], here = l.find((e) => e.x.token === x.token), rest = l.filter((e) => e.x.token !== x.token);
    if (!rest.length || !(flagged(x) || rest.some((e) => flagged(e.x)))) continue;
    out.push({ address: a, here: here ? [...here.as] : ['bought'], total: rest.length, flagged: rest.filter((e) => flagged(e.x)).length, coins: rest.map((e) => ({ ...small(e.x), as: [...e.as] })).sort(byTime).slice(0, 12) });
  }
  return out.sort((a, b) => b.flagged - a.flagged || b.total - a.total).slice(0, 8);
}
