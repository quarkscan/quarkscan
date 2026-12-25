// The owner panel on a made-up chain: sign-in, the contract address, the buy back, the dev burn and what the public can see.
// Nothing here touches the network or the real data folder. The owner address is random and is never printed.
import http from 'node:http'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { ethers } from 'ethers';

import { A, W, E18, PM, ROUTER, HOOK, USDG, DEAD, TOKEN, CURVE, OTHER, coder, SQRT_2500, ETH_SLOT, chain, reset, moved, burnTx, H, startChain } from './fake-chain.mjs';
const owner = ethers.Wallet.createRandom(), stranger = ethers.Wallet.createRandom(), locked = ethers.Wallet.createRandom();

reset(owner.address); const RPC = await startChain();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'qs-panel-')), dirs = [tmp(), tmp(), tmp()];
Object.assign(process.env, { RPC_URL: RPC, RPC_GAP_MS: '1', PANEL_WAIT_MS: '1', DATA_DIR: dirs[0] }); delete process.env.OWNER_WALLET; delete process.env.OWNER_PATH;
const X = await import('../engine/panel.mjs');

// ---------------------------------------------------------------- a real server, started for the test and stopped after it
const SECRET = '/owner-' + crypto.randomBytes(16).toString('hex'), ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
async function server(dir, extra) {
  const port = 20000 + Math.floor(Math.random() * 20000), env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', NO_WATCH: '1', DATA_DIR: dir, ...extra }; if (!extra.OWNER_PATH) delete env.OWNER_PATH;
  const kid = spawn(process.execPath, ['--max-old-space-size=160', 'engine/server.mjs'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] }); let said = ''; kid.stdout.on('data', (d) => (said += d)); kid.stderr.on('data', (d) => (said += d));
  const B = `http://127.0.0.1:${port}`; for (let i = 0; ; i++) { if (await fetch(B + '/healthz').then((r) => r.ok, () => false)) break; if (i > 80) throw new Error('the server did not start'); await new Promise((r) => setTimeout(r, 150)); }
  const ask = async (p, o = {}) => { const r = await fetch(B + p, { method: o.method || (o.body !== undefined ? 'POST' : 'GET'), headers: { ...(o.body !== undefined && { 'content-type': 'application/json' }), ...(o.at !== undefined && { 'x-panel-path': o.at }), ...(o.key && { 'x-panel-key': o.key }) }, body: o.body === undefined ? undefined : typeof o.body === 'string' ? o.body : JSON.stringify(o.body) }), t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* a page */ } return { code: r.status, t, j, h: r.headers }; };
  return { ask, said: () => said, stop: () => new Promise((ok) => { kid.on('exit', ok); kid.kill(); }) };
}
let n = 0, all = 0; async function test(name, fn) { all++; try { await fn(); n++; console.log('PASS', name); } catch (e) { process.exitCode = 1; console.log('FAIL', name, String(e.message).replaceAll(SECRET, '<owner path>').slice(0, 300)); } }
const refused = async (fn, re) => { await assert.rejects(async () => fn(), (e) => { assert.ok(e.say, 'the error is not written for a person: ' + e.message); assert.match(e.message, re); return true; }); };

// ---------------------------------------------------------------- the numbers
await test('the ETH price comes out of the pool value', () => { assert.ok(Math.abs(X.priceOf('0x' + W(SQRT_2500)) - 2500) < 1e-6); assert.equal(X.priceOf('0x' + W(0)), 0); assert.equal(X.priceOf('0x' + W(79228162514264337593543950336n)), 0); });
await test('dollars become ETH at the price given', () => { assert.equal(X.usdToWei(10, 2500), ethers.parseEther('0.004')); assert.equal(X.usdToWei(1, 3000), 333333333333333n); assert.equal(X.usdToWei(500, 1234.56), ethers.parseEther((500 / 1234.56).toFixed(18))); assert.throws(() => X.usdToWei(10, 0)); assert.throws(() => X.usdToWei(-1, 2500)); });
await test('a dollar amount must be a plain number within the limit', () => { assert.equal(X.usdIn('$10'), 10); assert.equal(X.usdIn(' 12,5 '), 12.5); assert.equal(X.usdIn(500), 500); for (const bad of ['', 'abc', '0', '-5', '1e3', '0x10', '500.01', '9999999', null, {}]) assert.throws(() => X.usdIn(bad), (e) => e.say === true, String(bad)); });
await test('a curve buy names the dead address as receiver', () => { const t = X.buyTx({ place: 'curve', curve: CURVE }, 4n * E18, 77n), a = new ethers.Interface(['function buy(uint256,uint256,address) payable']).decodeFunctionData('buy', t.data); assert.equal(t.to, ethers.getAddress(CURVE)); assert.deepEqual([a[0], a[1], a[2]], [4n * E18, 77n, DEAD]); });
await test('a pool buy pays ETH and takes every coin to the dead address', () => {
  const key = [ethers.ZeroAddress, ethers.getAddress(TOKEN), 0x800000, 200, HOOK], t = X.buyTx({ place: 'pool', key }, 3n * E18, 55n), [cmd, inputs, deadline] = new ethers.Interface(['function execute(bytes,bytes[],uint256) payable']).decodeFunctionData('execute', t.data);
  assert.equal(t.to, ROUTER); assert.equal(cmd, '0x10'); assert.ok(Number(deadline) > Date.now() / 1000 && Number(deadline) < Date.now() / 1000 + 700);
  const [actions, params] = coder.decode(['bytes', 'bytes[]'], inputs[0]), [swap] = coder.decode(['tuple(tuple(address,address,uint24,int24,address),bool,uint128,uint128,bytes)'], params[0]), settle = coder.decode(['address', 'uint256'], params[1]), take = coder.decode(['address', 'address', 'uint256'], params[2]);
  assert.equal(actions, '0x060c0e'); assert.deepEqual([...swap[0]].map(String), key.map(String)); assert.deepEqual([swap[1], swap[2], swap[3]], [true, 3n * E18, 55n]); assert.deepEqual([settle[0], settle[1]], [ethers.ZeroAddress, 3n * E18]); assert.deepEqual([take[0], take[1], take[2]], [ethers.getAddress(TOKEN), DEAD, 0n]);
});

// ---------------------------------------------------------------- the panel is off unless it is given an address
let off = await server(dirs[1], {}), lost;
await test('without OWNER_PATH there is no panel', async () => {
  for (const o of [{}, { at: SECRET }, { at: '' }]) { assert.equal((await off.ask('/api/panel/open', o)).code, 404); assert.equal((await off.ask('/api/panel/nonce', { ...o, body: { wallet: owner.address } })).code, 404); assert.equal((await off.ask('/api/panel/status', { ...o, key: 's.x' })).code, 404); }
  const page = await off.ask(SECRET); assert.equal(page.code, 404); assert.ok(/Nothing at this address/.test(page.t), 'the owner address gives the ordinary not-found page'); assert.equal((await off.ask(SECRET + '/owner.js')).code, 404);
  lost = (await off.ask('/api/panel/open')).t; assert.ok(!fs.existsSync(path.join(dirs[1], 'panel')), 'no panel files are written');
});
await test('the site says there is no coin before one is posted', async () => { const r = await off.ask('/api/token'); assert.equal(r.code, 200); assert.deepEqual(r.j, { live: false }); assert.equal((await off.ask('/api/token', { method: 'POST' })).code, 405); });
await test('a malformed OWNER_PATH keeps the panel off and is not printed', async () => { await off.stop(); off = await server(dirs[1], { OWNER_PATH: '/admin-not-hex-12345678' }); assert.equal((await off.ask('/admin-not-hex-12345678')).code, 404); assert.equal((await off.ask('/api/panel/open', { at: '/admin-not-hex-12345678' })).code, 404); assert.ok(/owner panel is off/.test(off.said()) && !off.said().includes('admin-not-hex')); });
await off.stop();

// ---------------------------------------------------------------- the panel, switched on
const on = await server(dirs[2], { OWNER_PATH: SECRET }), own = (o = {}) => ({ at: SECRET, ...o }); let key = '';
const signIn = async (w, signer = w) => { const a = await on.ask('/api/panel/nonce', own({ body: { wallet: w.address } })); if (a.code !== 200) return a; const sig = await signer.signMessage(a.j.message); return { ...(await on.ask('/api/panel/verify', own({ body: { wallet: w.address, nonce: a.j.nonce, signature: sig } }))), nonce: a.j.nonce, sig, message: a.j.message }; };
await test('a stranger cannot tell that the panel exists', async () => {
  for (const o of [{}, { at: '' }, { at: '/owner-' + '0'.repeat(32) }, { at: SECRET + '/' }, { at: SECRET.toUpperCase() }]) { const r = await on.ask('/api/panel/open', o); assert.equal(r.code, 404); assert.equal(r.t, lost, 'same answer as a server without a panel'); assert.equal((await on.ask('/api/panel/nonce', { ...o, body: { wallet: owner.address } })).code, 404); assert.equal((await on.ask('/api/panel/verify', { ...o, body: {} })).code, 404); }
  assert.equal((await on.ask('/owner-' + '0'.repeat(32))).code, 404); assert.equal((await on.ask(SECRET + 'x')).code, 404); assert.equal((await on.ask(SECRET + '/index.html')).code, 404); assert.equal((await on.ask('/owner/index.html')).code, 404); assert.equal((await on.ask('/owner/owner.js')).code, 404);
});
await test('the owner page is served only at its address, unindexed and uncached', async () => {
  const r = await on.ask(SECRET); assert.equal(r.code, 200); assert.match(r.h.get('x-robots-tag'), /noindex/); assert.equal(r.h.get('cache-control'), 'no-store'); assert.equal(r.h.get('referrer-policy'), 'no-referrer'); assert.match(r.h.get('content-security-policy'), /script-src 'self';/); assert.equal(r.h.get('access-control-allow-origin'), null);
  assert.ok(/<meta name="robots" content="noindex/.test(r.t) && !/<script(?![^>]*\bsrc=)/.test(r.t) && !/__OWNER__/.test(r.t), 'no inline script, no placeholder left');
  for (const f of ['/owner.js', '/owner.css']) { const x = await on.ask(SECRET + f); assert.equal(x.code, 200); assert.match(x.h.get('x-robots-tag'), /noindex/); }
  assert.equal((await on.ask(SECRET, { method: 'POST' })).code, 404);
});
await test('no public page or answer mentions the owner address', async () => { for (const p of ['/', '/launches', '/repeat', '/method', '/api', '/nothing-here', '/style.css', '/home.js', '/coin.js', '/ui.js', '/api/token', '/api/stats', '/api/launches', '/healthz', '/robots.txt', '/sitemap.xml']) { const r = await on.ask(p); assert.ok(!r.t.includes(SECRET) && !/owner-[a-f0-9]{16}/.test(r.t) && !/\/api\/panel/.test(r.t), p + ' is clean'); } assert.ok(!on.said().includes(SECRET), 'the log does not have it either'); });
await test('the panel starts unclaimed', async () => { const r = await on.ask('/api/panel/open', own()); assert.equal(r.code, 200); assert.deepEqual(r.j, { claimOpen: true }); assert.equal(r.h.get('access-control-allow-origin'), null); assert.equal(r.h.get('cache-control'), 'no-store'); });
await test('nothing works without signing in', async () => { for (const [p, body] of [['status'], ['token', { ca: TOKEN }], ['quote', { usd: '10' }], ['devburn', {}], ['record', { hash: H(1) }], ['signout', {}]]) { assert.equal((await on.ask('/api/panel/' + p, own({ body }))).code, 401, p); assert.equal((await on.ask('/api/panel/' + p, own({ body, key: 's.' + 'f'.repeat(64) }))).code, 401, p + ' with a made-up key'); } });
await test('a signature from another wallet is refused and claims nothing', async () => { const r = await signIn(owner, stranger); assert.equal(r.code, 401); assert.match(r.j.error, /does not match/); assert.deepEqual((await on.ask('/api/panel/open', own())).j, { claimOpen: true }); assert.ok(!fs.existsSync(path.join(dirs[2], 'panel', 'owner.json'))); });
let first;
await test('the first wallet that signs becomes the owner', async () => {
  first = await signIn(owner); assert.equal(first.code, 200); assert.match(first.message, /QuarkScan owner panel[\s\S]*Claim this panel[\s\S]*sends nothing/); key = first.j.token; assert.match(key, /^s\.[0-9a-f]{64}$/); assert.equal(first.j.wallet, owner.address);
  assert.deepEqual((await on.ask('/api/panel/open', own())).j, { claimOpen: false }); assert.equal(JSON.parse(fs.readFileSync(path.join(dirs[2], 'panel', 'owner.json'), 'utf8')).wallet, owner.address.toLowerCase());
  assert.ok(!fs.readFileSync(path.join(dirs[2], 'panel', 'sessions.json'), 'utf8').includes(key.slice(2)), 'the session key itself is not stored, only its hash');
  const s = await on.ask('/api/panel/status', own({ key })); assert.equal(s.code, 200); assert.equal(s.j.owner, owner.address.toLowerCase()); assert.equal(s.j.config.ca, ''); assert.ok(Math.abs(s.j.ethUsd - 2500) < 1e-6);
});
await test('a used sign-in cannot be replayed', async () => { const r = await on.ask('/api/panel/verify', own({ body: { wallet: owner.address, nonce: first.nonce, signature: first.sig } })); assert.equal(r.code, 401); assert.match(r.j.error, /expired/); const a = await on.ask('/api/panel/nonce', own({ body: { wallet: owner.address } })), bad = await on.ask('/api/panel/verify', own({ body: { wallet: owner.address, nonce: a.j.nonce, signature: '0x' + '11'.repeat(65) } })); assert.equal(bad.code, 401); assert.equal((await on.ask('/api/panel/verify', own({ body: { wallet: owner.address, nonce: a.j.nonce, signature: await owner.signMessage(a.j.message) } }))).code, 401, 'a nonce gets one try'); });
await test('once claimed, no other wallet gets in', async () => { const r = await on.ask('/api/panel/nonce', own({ body: { wallet: stranger.address } })); assert.equal(r.code, 403); assert.match(r.j.error, /not the owner/); const v = await on.ask('/api/panel/verify', own({ body: { wallet: stranger.address, nonce: 'x', signature: await stranger.signMessage('x') } })); assert.equal(v.code, 401); });
await test('broken and oversized requests are refused', async () => { assert.equal((await on.ask('/api/panel/token', own({ key, body: '{"ca":' }))).code, 400); assert.equal((await on.ask('/api/panel/token', own({ key, body: '[1]' }))).code, 400); assert.equal((await on.ask('/api/panel/token', own({ key, body: JSON.stringify({ ca: 'x'.repeat(9000) }) }))).code, 413); assert.equal((await on.ask('/api/panel/status', own({ key, method: 'DELETE' }))).code, 405); assert.equal((await on.ask('/api/panel/nothing', own({ key, body: {} }))).code, 404); assert.equal((await on.ask('/healthz')).code, 200); });

// ---------------------------------------------------------------- 1. the contract address
await test('only a coin Pons v2 launched can be posted', async () => {
  for (const ca of ['abc', '0x123', TOKEN + '00', 12]) { const r = await on.ask('/api/panel/token', own({ key, body: { ca } })); assert.equal(r.code, 400, String(ca)); assert.match(r.j.error, /not a contract address/); }
  const r = await on.ask('/api/panel/token', own({ key, body: { ca: A(0x999) } })); assert.equal(r.code, 400); assert.match(r.j.error, /Pons v2 has no launch/);
  const w = await on.ask('/api/panel/token', own({ key, body: { ca: owner.address } })); assert.equal(w.code, 400); assert.deepEqual((await on.ask('/api/token')).j, { live: false });
});
await test('an address that could not be checked is not posted', async () => { chain.down = true; const r = await on.ask('/api/panel/token', own({ key, body: { ca: TOKEN } })); chain.down = false; assert.equal(r.code, 502); assert.match(r.j.error, /nothing was saved/); assert.deepEqual((await on.ask('/api/token')).j, { live: false }); });
await test('a posted address appears on the public endpoint', async () => {
  const r = await on.ask('/api/panel/token', own({ key, body: { ca: ' ' + TOKEN.toUpperCase().replace('0X', '0x') + ' ' } })); assert.equal(r.code, 200); assert.equal(r.j.config.ca, ethers.getAddress(TOKEN)); assert.equal(r.j.config.symbol, 'QUARK'); assert.equal(r.j.config.name, 'Quark Scan'); assert.equal(r.j.venue, 'Pons v2 curve'); assert.equal(r.j.warn, null);
  const p = await on.ask('/api/token'); assert.equal(p.code, 200); assert.equal(p.h.get('access-control-allow-origin'), '*'); assert.deepEqual(p.j, { live: true, ca: ethers.getAddress(TOKEN), symbol: 'QUARK', name: 'Quark Scan', explorer: 'https://robinhoodchain.blockscout.com', totals: { burned: '0.0', percent: 0, buybacks: 0, devBurns: 0, spentEth: '0.0' }, burns: [] });
});
await test('posting warns about a coin someone else launched or one not paired with ETH', async () => { chain.dev = stranger.address; chain.pair = USDG; const r = await on.ask('/api/panel/token', own({ key, body: { ca: TOKEN } })); chain.dev = owner.address; chain.pair = ethers.ZeroAddress; assert.equal(r.code, 200); assert.match(r.j.warn, /not paired with ETH/); assert.match(r.j.warn, /not by the wallet you are signed in with/); });

// ---------------------------------------------------------------- 2. buy back and burn
await test('a buy back turns dollars into ETH and buys on the curve for the dead address', async () => {
  chain.sims = []; const r = await on.ask('/api/panel/quote', own({ key, body: { usd: '10', wallet: stranger.address } })); assert.equal(r.code, 200); const q = r.j, value = X.usdToWei(10, q.ethUsd);
  assert.ok(Math.abs(q.ethUsd - 2500) < 1e-6); assert.ok(chain.slots.length > 0 && chain.slots.every((s) => s === ETH_SLOT), 'the price is read from the ETH/USDG pool'); assert.equal(q.eth, ethers.formatEther(value)); assert.ok(Math.abs(Number(q.eth) - 0.004) < 1e-12); assert.equal(q.venue, 'Pons v2 curve'); assert.equal(q.feePct, 2);
  assert.equal(q.tx.to, ethers.getAddress(CURVE)); assert.equal(BigInt(q.tx.value), value); const a = new ethers.Interface(['function buy(uint256,uint256,address) payable']).decodeFunctionData('buy', q.tx.data);
  assert.deepEqual([a[0], a[1], a[2]], [value, chain.simOut * 95n / 100n, DEAD]); assert.equal(q.tokens, '1000000.0'); assert.equal(q.minTokens, '950000.0'); assert.equal(q.from, undefined);
  const sim = chain.sims[0], c = sim.calls[0]; assert.equal(c.from, owner.address, 'the signed-in wallet is used, not one named in the request'); assert.equal(BigInt(c.value), value); assert.ok(BigInt(sim.stateOverrides[owner.address].balance) > value);
});
await test('after graduation the buy goes through the pool', async () => { chain.phase = 2; const r = await on.ask('/api/panel/quote', own({ key, body: { usd: 25 } })); chain.phase = 0; assert.equal(r.code, 200); assert.equal(r.j.tx.to, ROUTER); assert.equal(r.j.venue, 'Pons v2 pool'); assert.equal(BigInt(r.j.tx.value), X.usdToWei(25, r.j.ethUsd)); assert.ok(r.j.tx.data.includes(DEAD.slice(2).toLowerCase()) && r.j.tx.data.includes(HOOK.slice(2).toLowerCase())); });
await test('nothing is prepared when the buy would fail, is too large, or the coin is between curve and pool', async () => {
  chain.simFail = true; let r = await on.ask('/api/panel/quote', own({ key, body: { usd: '10' } })); chain.simFail = false; assert.equal(r.code, 400); assert.match(r.j.error, /would fail/); assert.equal(r.j.tx, undefined);
  chain.simOut = 0n; r = await on.ask('/api/panel/quote', own({ key, body: { usd: '10' } })); chain.simOut = 1000000n * E18; assert.equal(r.code, 400); assert.match(r.j.error, /no coins reached/);
  chain.phase = 1; r = await on.ask('/api/panel/quote', own({ key, body: { usd: '10' } })); chain.phase = 0; assert.equal(r.code, 400); assert.match(r.j.error, /moving this coin to its pool/);
  chain.pair = USDG; r = await on.ask('/api/panel/quote', own({ key, body: { usd: '10' } })); chain.pair = ethers.ZeroAddress; assert.equal(r.code, 400); assert.match(r.j.error, /paired with ETH/);
  for (const usd of ['501', 'abc', '', '-1']) assert.equal((await on.ask('/api/panel/quote', own({ key, body: { usd } }))).code, 400, usd);
});

// ---------------------------------------------------------------- 3. dev burn
await test('a dev burn sends the whole balance, or the amount asked, to the dead address', async () => {
  let r = await on.ask('/api/panel/devburn', own({ key, body: {} })); assert.equal(r.code, 400); assert.match(r.j.error, /holds 0 QUARK/);
  chain.bal[owner.address.toLowerCase()] = 1000n * E18; const I = new ethers.Interface(['function transfer(address,uint256)']);
  r = await on.ask('/api/panel/devburn', own({ key, body: { amount: '' } })); assert.equal(r.code, 200); assert.equal(r.j.tx.to, ethers.getAddress(TOKEN)); assert.equal(r.j.tx.value, '0x0'); assert.equal(r.j.all, true); assert.equal(r.j.amount, '1000.0'); assert.deepEqual([...I.decodeFunctionData('transfer', r.j.tx.data)], [DEAD, 1000n * E18]);
  r = await on.ask('/api/panel/devburn', own({ key, body: { amount: '250.5' } })); assert.equal(r.code, 200); assert.equal(r.j.all, false); assert.deepEqual([...I.decodeFunctionData('transfer', r.j.tx.data)], [DEAD, 2505n * E18 / 10n]);
  for (const amount of ['1000.000000000000000001', 'abc', '0', '-1', '1e3', '0.0000000000000000001']) assert.equal((await on.ask('/api/panel/devburn', own({ key, body: { amount } }))).code, 400, amount);
});

// ---------------------------------------------------------------- what gets recorded
const me = owner.address.toLowerCase();
await test('a buy back is recorded from its receipt', async () => {
  burnTx(H(1), me, 4n * E18 / 1000n, [moved(TOKEN, CURVE, DEAD, 990000n * E18), moved(TOKEN, CURVE, stranger.address, 7n * E18), moved(OTHER, CURVE, DEAD, 99n * E18)]);
  const r = await on.ask('/api/panel/record', own({ key, body: { hash: H(1).toUpperCase().replace('0X', '0x') } })); assert.equal(r.code, 200); assert.equal(r.j.kind, 'buyback'); assert.equal(r.j.burned, '990000.0'); assert.equal(r.j.spentEth, '0.004'); assert.equal(r.j.usd, 10); assert.equal(r.j.tx, H(1)); assert.equal(r.j.t, new Date(1766000000000).toISOString());
});
await test('a dev burn is recorded from its receipt', async () => { burnTx(H(2), me, 0n, [moved(TOKEN, me, DEAD, 1000n * E18)]); const r = await on.ask('/api/panel/record', own({ key, body: { hash: H(2) } })); assert.equal(r.code, 200); assert.equal(r.j.kind, 'devburn'); assert.equal(r.j.burned, '1000.0'); assert.equal(r.j.spentEth, undefined); });
await test('the same transaction is never counted twice', async () => { const r = await on.ask('/api/panel/record', own({ key, body: { hash: H(1) } })); assert.equal(r.code, 200); assert.equal(r.j.burned, '990000.0'); assert.equal((await on.ask('/api/token')).j.burns.length, 2); });
await test('what did not burn, or was not sent by the owner, is not recorded', async () => {
  burnTx(H(3), stranger.address.toLowerCase(), 0n, [moved(TOKEN, stranger.address, DEAD, 5n * E18)]); burnTx(H(4), me, 0n, [moved(TOKEN, me, stranger.address, 5n * E18)]); burnTx(H(5), me, 0n, [moved(OTHER, me, DEAD, 5n * E18)]); burnTx(H(6), me, 0n, [moved(TOKEN, me, DEAD, 5n * E18)], '0x0');
  for (const [h, code, re] of [[H(3), 403, /not sent by the owner/], [H(4), 400, /No QUARK went to/], [H(5), 400, /No QUARK went to/], [H(6), 400, /failed on the chain/], [H(7), 409, /not in a block yet/], ['0x12', 400, /not a transaction hash/]]) { const r = await on.ask('/api/panel/record', own({ key, body: { hash: h } })); assert.equal(r.code, code, h.slice(-2)); assert.match(r.j.error, re); }
  assert.equal((await on.ask('/api/token')).j.burns.length, 2);
});

// ---------------------------------------------------------------- what everyone can see
await test('the public endpoint lists the burns and nothing private', async () => {
  const r = await on.ask('/api/token'); assert.equal(r.code, 200); const j = r.j;
  assert.deepEqual(j.totals, { burned: '991000.0', percent: 0.0991, buybacks: 1, devBurns: 1, spentEth: '0.004' });
  assert.deepEqual(j.burns, [{ time: new Date(1766000000000).toISOString(), kind: 'devburn', burned: '1000.0', eth: null, tx: H(2) }, { time: new Date(1766000000000).toISOString(), kind: 'buyback', burned: '990000.0', eth: '0.004', tx: H(1) }]);
  assert.deepEqual(Object.keys(j).sort(), ['burns', 'ca', 'explorer', 'live', 'name', 'symbol', 'totals']);
  for (const secret of [me.slice(2), key, key.slice(2), SECRET, 'owner', 'wallet', 'session', 'deployer', 'log']) assert.ok(!r.t.toLowerCase().includes(secret.toLowerCase()), 'the answer holds nothing about the owner');
  const s = await on.ask('/api/panel/status', own({ key })); assert.equal(s.j.history.length, 2); assert.equal(s.j.balance, '1000.0'); assert.equal(s.j.venue, 'Pons v2 curve'); assert.ok(s.j.logs.length >= 4);
  assert.equal(fs.statSync(path.join(dirs[2], 'panel', 'history.json')).isFile(), true); assert.ok(!on.said().includes(SECRET) && !on.said().includes(key));
});
await test('removing the address takes the coin off the site, and posting it again brings its burns back', async () => { let r = await on.ask('/api/panel/token', own({ key, body: { ca: '' } })); assert.equal(r.code, 200); assert.deepEqual((await on.ask('/api/token')).j, { live: false }); assert.equal((await on.ask('/api/panel/quote', own({ key, body: { usd: '10' } }))).code, 400); r = await on.ask('/api/panel/token', own({ key, body: { ca: TOKEN } })); assert.equal((await on.ask('/api/token')).j.burns.length, 2); });
await test('signing out ends the session', async () => { assert.equal((await on.ask('/api/panel/signout', own({ key, body: {} }))).code, 200); assert.equal((await on.ask('/api/panel/status', own({ key }))).code, 401); const again = await signIn(owner); assert.equal(again.code, 200); assert.ok(!/Claim this panel/.test(again.message)); });
await test('repeated failed sign-ins are shut out for a while', async () => { for (let i = 0; i < 9; i++) await on.ask('/api/panel/verify', own({ body: { wallet: owner.address, nonce: 'n' + i, signature: '0x' } })); const r = await on.ask('/api/panel/nonce', own({ body: { wallet: owner.address } })); assert.equal(r.code, 429); assert.equal((await on.ask('/api/token')).code, 200); });
await on.stop();

// ---------------------------------------------------------------- the lock, and a damaged owner record (in this process, on its own folder)
await test('OWNER_WALLET locks the panel to that wallet', async () => {
  assert.equal(X.claimOpen(), true); process.env.OWNER_WALLET = locked.address; assert.equal(X.claimOpen(), false);
  await refused(() => X.authNonce(owner.address), /not the owner/); const a = X.authNonce(locked.address); assert.equal(a.claim, false); assert.ok(!/Claim this panel/.test(a.message));
  const v = X.authVerify(locked.address, a.nonce, await locked.signMessage(a.message)); assert.ok(X.sessionOk(v.token)); assert.equal(X.sessionWallet(v.token), locked.address.toLowerCase()); assert.ok(!fs.existsSync(path.join(dirs[0], 'panel', 'owner.json')), 'a locked panel is never claimed');
  process.env.OWNER_WALLET = stranger.address; assert.equal(X.sessionOk(v.token), false, 'changing the lock ends the old session'); delete process.env.OWNER_WALLET;
});
await test('a sign-in request is bound to its wallet and expires after one try', async () => { const a = X.authNonce(owner.address), sig = await owner.signMessage(a.message); await refused(() => X.authVerify(stranger.address, a.nonce, sig), /expired/); await refused(() => X.authVerify(owner.address, a.nonce, sig), /expired/); assert.equal(X.claimOpen(), true); });
await test('a damaged owner record keeps the panel closed', async () => { fs.mkdirSync(path.join(dirs[0], 'panel'), { recursive: true }); fs.writeFileSync(path.join(dirs[0], 'panel', 'owner.json'), '{broken'); await refused(() => X.claimOpen(), /cannot be read/); await refused(() => X.authNonce(owner.address), /cannot be read/); assert.equal(X.sessionOk('s.x'), false); });

for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
console.log(`${n} of ${all} passed`); process.exit(process.exitCode || 0);
