// The repeat-wallet rules, on made-up launches.
import assert from 'node:assert/strict'; import { index, crews, seenBefore, unknown } from '../engine/crew.mjs';
let n = 0, all = 0; const test = (name, fn) => { all++; try { fn(); n++; console.log('PASS', name); } catch (e) { process.exitCode = 1; console.log('FAIL', name, e.message); } };
let k = 0; const coin = (dev, who = [], o = {}) => ({ token: 't' + ++k, symbol: 'S' + k, time: 1000 + k, dev, who, signers: [], share: who.length ? 30 : 0, held: 0, wallets: who.length, ...o });
const W = (...a) => new Map(a.map((x) => [x, 'wallet']));
test('one wallet paid by three launches is one group', () => { const l = [1, 2, 3].map((i) => coin('d' + i, [['hub', 30, 'l']])), g = crews(l, W('hub')); assert.equal(g.length, 1); assert.equal(g[0].side, 'launcher'); assert.equal(g[0].launches, 3); assert.equal(g[0].emptied, 3); assert.equal(g[0].id, 'hub'); });
test('a contract never links launches', () => { const l = [coin('a', [['bot', 9, 'b']]), coin('b', [['bot', 9, 'b']])]; assert.equal(crews(l, new Map([['bot', 'contract']])).length, 0); });
test('an address of unknown type is not used, and is listed for checking', () => { const l = [coin('a', [['x', 9, 'l']]), coin('b', [['x', 9, 'l']])]; assert.equal(crews(l, new Map()).length, 0); assert.deepEqual(unknown(index(l), new Map()), ['x']); });
test('one deployer with only clean launches is not shown', () => { assert.equal(crews([coin('d'), coin('d')], W('d')).length, 0); });
test('clean launches of a flagged deployer are counted but not called flagged', () => { const g = crews([coin('d'), coin('d', [['x', 30, 'l']])], W('d')); assert.equal(g[0].launches, 2); assert.equal(g[0].flagged, 1); });
test('a buyer seen twice does not tie the launchers together', () => { const g = crews([coin('a', [['s', 9, 's']]), coin('b', [['s', 9, 's']])], W('s', 'a', 'b')); assert.equal(g.length, 1); assert.equal(g[0].side, 'buyer'); });
test('launches joined through two different wallets become one group', () => { const g = crews([coin('d', [['x', 30, 'l']]), coin('d', [['y', 30, 'l']]), coin('e', [['y', 30, 'l']])], W('d', 'x', 'y')); assert.equal(g.length, 1); assert.equal(g[0].launches, 3); });
test('wallets that always buy together are one group', () => { const p = [['p', 9, 'b'], ['q', 9, 'b']], g = crews([coin('a', p), coin('b', p)], W('p', 'q')); assert.equal(g.length, 1); assert.equal(g[0].wallets.length, 2); });
test('a report lists the other launches, not itself', () => { const l = [coin('d', [['x', 30, 'l']]), coin('e', [['x', 30, 'l']])], s = seenBefore(l[0], index(l), W('x', 'd')); assert.equal(s.length, 1); assert.equal(s[0].total, 1); assert.equal(s[0].coins[0].token, l[1].token); });
console.log(`${n} of ${all} passed`);
