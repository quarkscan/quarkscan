/*
 * The owner panel: post the coin's contract address on the site, buy back and burn, and burn the dev wallet's coins.
 *
 * The server never holds a key. It prepares each transaction, the owner's own wallet signs and sends it in the browser,
 * and afterwards the server reads the receipt from the chain, so only coins that really reached 0x…dEaD are recorded.
 *
 * Sign-in: the wallet signs a one-time message, which is free and sends nothing. OWNER_WALLET (one address, or several
 * with commas) locks the panel to those wallets. Without it, the first wallet that signs in becomes the only owner
 * and is saved in owner.json.
 */
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { rpc, call, hex, ethers } from './chain.mjs';
import { record as launch, NotFound, POOL_MANAGER } from './scan.mjs';

// Pons v2 on Robinhood Chain: the hook every graduated v2 pool sits behind, and the router that trades in those pools.
// The factory and the pool manager are the ones the checker itself reads (scan.mjs).
export const HOOK = '0xE5e702641Ea86F4ae6cC3cDaeD2B886f976Be044', ROUTER = '0x8876789976dEcBfCbBbe364623C63652db8C0904';
export const DEAD = '0x000000000000000000000000000000000000dEaD', USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
export const EXPLORER = 'https://robinhoodchain.blockscout.com', CHAIN_ID = 4663;
const ZERO = ethers.ZeroAddress, BPS = 10000n, SLIPPAGE = 500n, MAX_USD = Number(process.env.BURN_MAX_USD) > 0 ? Number(process.env.BURN_MAX_USD) : 500;
const CURVE = new ethers.Interface(['function buy(uint256 quoteIn, uint256 minTokensOut, address recipient) payable returns (uint256)', 'function feeBps() view returns (uint256)', 'function creatorTaxBps() view returns (uint256)', 'function currentSnipeTaxBps(address recipient) view returns (uint256)']);
const ERC20 = new ethers.Interface(['function balanceOf(address) view returns (uint256)', 'function transfer(address to, uint256 amount) returns (bool)', 'function symbol() view returns (string)', 'function name() view returns (string)', 'function decimals() view returns (uint8)', 'function totalSupply() view returns (uint256)']);
const ROUTE = new ethers.Interface(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable']), STATE = new ethers.Interface(['function extsload(bytes32 slot) view returns (bytes32)']);
const TRANSFER = ethers.id('Transfer(address,address,uint256)'), coder = ethers.AbiCoder.defaultAbiCoder();
const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a ?? '')), lc = (a) => String(a ?? '').toLowerCase(), sum = (a) => ethers.getAddress(lc(a)), short = (a) => a.slice(0, 6) + '…' + a.slice(-4);
const isDead = (topic) => lc(topic) === '0x' + DEAD.slice(2).toLowerCase().padStart(64, '0');
/** An error whose text is meant for the person using the panel. Anything else is answered with a plain "try again". */
export const fail = (message, status = 400) => Object.assign(new Error(message), { status, say: true });

// ---------------------------------------------------------------- files (DATA_DIR/panel, readable by this user only)
const DIR = path.join(process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data'), 'panel');
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); } catch { return d; } };
const write = (f, v) => { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); const p = path.join(DIR, f), tmp = `${p}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(v, null, 1), { mode: 0o600 }); fs.renameSync(tmp, p); };

// ---------------------------------------------------------------- sign in with the owner wallet
export function ownerWallets() {
  const env = String(process.env.OWNER_WALLET || '').split(',').map((x) => x.trim().toLowerCase()).filter(isAddr);
  if (env.length) return env;
  const o = read('owner.json', null); if (o && isAddr(o.wallet)) return [lc(o.wallet)];
  // claimed, but the record cannot be read: stay closed, or the next visitor could claim the panel again
  if (fs.existsSync(path.join(DIR, 'owner.json'))) throw fail('The owner record cannot be read. The panel stays closed until it is repaired on the server.', 503);
  return [];
}
export const claimOpen = () => ownerWallets().length === 0;
const nonces = new Map(), SESSION_MS = 12 * 3600000, NONCE_MS = 5 * 60000;
const tokHash = (t) => crypto.createHash('sha256').update(String(t ?? '')).digest('hex');
const sessions = new Map(Object.entries(read('sessions.json', {})).filter(([, v]) => v && v.exp > Date.now()));
const saveSessions = () => write('sessions.json', Object.fromEntries(sessions));
export function authNonce(wallet) {
  if (!isAddr(wallet)) throw fail('Connect a wallet first.');
  const open = claimOpen();
  if (!open && !ownerWallets().includes(lc(wallet))) throw fail(`This wallet (${sum(wallet)}) is not the owner of this panel. Switch to the owner wallet in your wallet app and connect again.`, 403);
  for (const [k, v] of nonces) if (v.exp < Date.now()) nonces.delete(k);
  if (nonces.size > 500) nonces.clear();
  const nonce = crypto.randomBytes(16).toString('hex');
  const message = `QuarkScan owner panel\n\n${open ? 'Claim this panel: this wallet becomes its only owner.\n' : ''}Sign in as ${sum(wallet)}.\nThis signature is free and sends nothing.\n\nNonce: ${nonce}\nIssued: ${new Date().toISOString()}`;
  nonces.set(nonce, { wallet: lc(wallet), message, exp: Date.now() + NONCE_MS });
  return { nonce, message, claim: open };
}
export function authVerify(wallet, nonce, signature) {
  const n = nonces.get(String(nonce ?? '')); nonces.delete(String(nonce ?? ''));          // one try per nonce, whatever the outcome
  if (!n || n.exp < Date.now() || n.wallet !== lc(wallet)) throw fail('The sign-in request expired. Try again.', 401);
  let who = ''; try { who = lc(ethers.verifyMessage(n.message, String(signature ?? ''))); } catch { /* not a signature */ }
  if (who !== n.wallet) throw fail('That signature does not match the wallet.', 401);
  if (claimOpen()) { write('owner.json', { wallet: who, claimedAt: new Date().toISOString() }); log('ok', `Panel claimed by ${sum(who)}`); }
  if (!ownerWallets().includes(who)) throw fail('This wallet is not the owner of this panel.', 403);
  for (const [k, v] of sessions) if (v.exp < Date.now()) sessions.delete(k);
  if (sessions.size > 20) sessions.delete(sessions.keys().next().value);
  const token = 's.' + crypto.randomBytes(32).toString('hex');
  sessions.set(tokHash(token), { wallet: who, exp: Date.now() + SESSION_MS }); saveSessions();
  log('info', `Owner signed in: ${sum(who)}`);
  return { token, wallet: sum(who), expires: new Date(Date.now() + SESSION_MS).toISOString() };
}
export const sessionOk = (token) => { const v = sessions.get(tokHash(token)); return !!v && v.exp > Date.now() && ownerWallets().includes(v.wallet); };
export const sessionWallet = (token) => sessions.get(tokHash(token))?.wallet || '';
export const signOut = (token) => { if (sessions.delete(tokHash(token))) saveSessions(); return { ok: true }; };

// ---------------------------------------------------------------- log and history
let logs = read('log.json', []);
function log(level, text) { logs = [{ t: new Date().toISOString(), level, text }, ...logs].slice(0, 120); write('log.json', logs); console.log(`[panel] ${level} ${text}`); }
const history = () => read('history.json', []);
const doneFor = (ca) => (ca ? history().filter((h) => lc(h.ca) === lc(ca) && BigInt(h.raw || 0) > 0n) : []);

// ---------------------------------------------------------------- dollars to ETH
// Dollars per ETH from the native ETH / USDG pool (0.01% fee) in Robinhood Chain's Uniswap v4 pool manager: the price on the chain itself.
const ETH_SLOT = ethers.keccak256(coder.encode(['bytes32', 'uint256'], [ethers.keccak256(coder.encode(['address', 'address', 'uint24', 'int24', 'address'], [ZERO, USDG, 100, 1, ZERO])), 6]));
/** The pool stores the square root of (USDG units per wei) times 2^96. USDG has 6 decimals and ETH 18, hence the 1e12. */
export function priceOf(slot0) { const q = Number(BigInt(slot0) & ((1n << 160n) - 1n)) / 2 ** 96, p = q * q * 1e12; return p > 50 && p < 100000 ? p : 0; }
let priced = { at: 0, v: 0 };
export async function ethUsd() {
  if (priced.v && Date.now() - priced.at < 30000) return priced.v;
  const p = priceOf(await call(POOL_MANAGER, STATE.encodeFunctionData('extsload', [ETH_SLOT])).catch(() => '0x0'));
  if (!p) throw fail('The ETH price could not be read on Robinhood Chain, so nothing was prepared. Try again in a minute.', 502);
  priced = { at: Date.now(), v: p }; return p;
}
/** "10", "$10", "10.50" or "10,50" as a number of dollars. */
export function usdIn(v) {
  const s = String(v ?? '').trim().replace(/^\$\s*/, '').replace(',', '.'), n = /^\d{1,7}(\.\d{1,6})?$/.test(s) ? Number(s) : NaN;
  if (!(n > 0)) throw fail('Enter an amount in dollars, for example 10.');
  if (n > MAX_USD) throw fail(`At most $${MAX_USD} per buy back.`);
  return n;
}
/** Dollars at a price in dollars per ETH, as wei. */
export const usdToWei = (usd, price) => { if (!(usd > 0) || !(price > 0)) throw fail('That amount cannot be turned into ETH.'); return ethers.parseEther((usd / price).toFixed(18)); };

// ---------------------------------------------------------------- the coin
const text = (r, max) => { let s = ''; try { s = coder.decode(['string'], r)[0]; } catch { /* not text */ } return [...s.normalize('NFKC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')].slice(0, max).join('').trim(); };
export const tokenConfig = () => { const t = read('token.json', {}); return isAddr(t.ca) ? t : { ca: '' }; };
const STAGE = { 0: 'curve', 2: 'pool' }, PLACE = { curve: 'Pons v2 curve', pool: 'Pons v2 pool', waiting: 'Pons v2, moving to its pool' };
/** Where the coin trades right now, from the Pons v2 factory's own record. Throws NotFound when Pons v2 did not launch it. */
export async function venueOf(token) {
  const r = await launch(lc(token)), place = STAGE[r.phase] || 'waiting';
  return { ...r, place, name: PLACE[place], native: r.pair === ZERO, key: [ZERO, sum(token), r.fee, r.tick, HOOK] };
}
/** Saves the contract address the site shows. Only a coin the Pons v2 factory launched is accepted; an empty address removes it. */
export async function saveToken(body, me) {
  const c = String(body?.ca ?? '').trim();
  if (c === '') { write('token.json', { ca: '' }); log('info', 'Contract address removed from the site'); return { config: tokenConfig(), warn: null }; }
  if (!isAddr(c)) throw fail('That is not a contract address. It starts with 0x and has 42 characters.');
  const ca = sum(c); let v;
  try { v = await venueOf(ca); } catch (e) {
    if (e instanceof NotFound) throw fail('Pons v2 has no launch for this address, so it was not posted. Check the contract address.');
    throw fail('Robinhood Chain did not answer, so the address could not be checked and nothing was saved. Try again.', 502);
  }
  const ask = (f) => call(ca, ERC20.encodeFunctionData(f)).catch(() => '0x'), [sy, nm, de, su] = await Promise.all(['symbol', 'name', 'decimals', 'totalSupply'].map(ask));
  const decimals = /^0x[0-9a-f]{64}$/i.test(de) && BigInt(de) <= 36n ? Number(BigInt(de)) : 18, supply = /^0x[0-9a-f]{64}$/i.test(su) ? BigInt(su).toString() : '0';
  const out = { ca, symbol: text(sy, 16).replace(/^\$+/, '') || 'COIN', name: text(nm, 40), decimals, supply, deployer: v.deployer, curve: v.curve, postedAt: new Date().toISOString() };
  const warn = [];
  if (!v.native) warn.push('This launch is not paired with ETH, so Buy back and burn will not work for it.');
  if (v.phase === 3) warn.push('Pons marks this launch as rescued, so it no longer trades on its curve.');
  if (isAddr(me) && lc(me) !== v.deployer) warn.push(`This coin was launched by ${short(sum(v.deployer))}, not by the wallet you are signed in with. Make sure it is your coin.`);
  write('token.json', out); log('info', `Contract address posted: ${ca} (${out.symbol}, ${v.name})`);
  return { config: out, venue: v.name, warn: warn.length ? warn.join(' ') : null };
}

// ---------------------------------------------------------------- buy back and burn
/** The buy for where the coin trades, with 0x…dEaD as the receiver of the coins: nothing bought ever reaches the owner's wallet. */
export function buyTx(v, value, min) {
  if (v.place === 'curve') return { to: sum(v.curve), data: CURVE.encodeFunctionData('buy', [value, min, DEAD]) };
  // Universal Router, V4_SWAP: swap exact in (ETH for the coin), settle all (pay the ETH), take (every coin bought goes to 0x…dEaD)
  const swap = coder.encode(['tuple(tuple(address,address,uint24,int24,address),bool,uint128,uint128,bytes)'], [[v.key, true, value, min, '0x']]);
  const input = coder.encode(['bytes', 'bytes[]'], ['0x060c0e', [swap, coder.encode(['address', 'uint256'], [ZERO, value]), coder.encode(['address', 'address', 'uint256'], [v.key[1], DEAD, 0n])]]);
  return { to: ROUTER, data: ROUTE.encodeFunctionData('execute', ['0x10', [input], Math.floor(Date.now() / 1000) + 600]) };
}
/** Runs a transaction on the latest block without sending it, with ETH lent to the wallet. Returns what would reach 0x…dEaD, or null when the node cannot do it. */
async function dryRun(from, tx, value, token) {
  try {
    const r = await rpc('eth_simulateV1', [{ blockStateCalls: [{ stateOverrides: { [from]: { balance: hex(value + 10n ** 18n) } }, calls: [{ from, to: tx.to, data: tx.data, value: hex(value) }] }] }, 'latest']), c = r?.[0]?.calls?.[0]; if (!c) return null;
    const toDead = (c.logs || []).filter((g) => lc(g.address) === lc(token) && g.topics?.[0] === TRANSFER && g.topics.length === 3 && isDead(g.topics[2])).reduce((a, g) => a + BigInt(g.data), 0n);
    return { ok: c.status === '0x1', toDead, gas: BigInt(c.gasUsed || 0), error: c.error?.message ? String(c.error.message).slice(0, 160) : '' };
  } catch { return null; }
}
async function curveFees(v) { const ask = (f, a = []) => call(v.curve, CURVE.encodeFunctionData(f, a)).then(BigInt); try { const [a, b, s] = await Promise.all([ask('feeBps'), ask('creatorTaxBps'), ask('currentSnipeTaxBps', [DEAD]).catch(() => 0n)]); return a + b + s <= BPS ? Number(a + b + s) / 100 : null; } catch { return null; } }
/** A buy sized in dollars and paid in ETH, whose coins all go to 0x…dEaD in the same transaction. For the owner's wallet to sign. */
export async function ownerBuyQuote(usdRaw, wallet) {
  const cfg = tokenConfig(); if (!cfg.ca) throw fail('Post the contract address first.');
  if (!isAddr(wallet)) throw fail('Connect the owner wallet first.');
  const usd = usdIn(usdRaw), from = sum(wallet); let v;
  try { v = await venueOf(cfg.ca); } catch (e) { throw e instanceof NotFound ? fail('Pons v2 has no launch for the posted address.') : fail('Robinhood Chain did not answer. Try again in a minute.', 502); }
  if (!v.native) throw fail('Only launches paired with ETH are supported.');
  if (v.place === 'waiting') throw fail(v.phase === 3 ? 'Pons marks this launch as rescued, so there is nowhere to buy it.' : 'The curve is full and Pons is moving this coin to its pool. Try again once the pool is open.');
  const price = await ethUsd(), value = usdToWei(usd, price), sim = await dryRun(from, buyTx(v, value, 0n), value, cfg.ca);
  if (!sim) throw fail('The dry run is not available right now, so nothing was prepared. Try again in a minute.', 502);
  if (!sim.ok) throw fail('The buy would fail right now' + (sim.error ? ': ' + sim.error : '.') + ' Try a smaller amount.');
  if (!sim.toDead) throw fail('In the dry run no coins reached 0x…dEaD, so nothing was prepared.');
  const min = sim.toDead * (BPS - SLIPPAGE) / BPS, gas = sim.gas * 13n / 10n + 30000n;
  return {
    usd, ethUsd: price, eth: ethers.formatEther(value), tokens: ethers.formatUnits(sim.toDead, cfg.decimals), minTokens: ethers.formatUnits(min, cfg.decimals), symbol: cfg.symbol, venue: v.name,
    slippagePct: Number(SLIPPAGE) / 100, feePct: v.place === 'curve' ? await curveFees(v) : null, goodForSeconds: 120,
    tx: { ...buyTx(v, value, min), value: hex(value), gas: hex(gas) },
  };
}

// ---------------------------------------------------------------- dev burn
/** A plain transfer of the wallet's coins to 0x…dEaD: all of them, or the amount given. For the owner's wallet to sign. */
export async function ownerDevBurnTx(wallet, amountRaw) {
  const cfg = tokenConfig(); if (!cfg.ca) throw fail('Post the contract address first.');
  if (!isAddr(wallet)) throw fail('Connect the owner wallet first.');
  const from = sum(wallet), bal = BigInt(await call(cfg.ca, ERC20.encodeFunctionData('balanceOf', [from])).catch(() => { throw fail('Robinhood Chain did not answer. Try again in a minute.', 502); }));
  if (!bal) throw fail(`This wallet holds 0 ${cfg.symbol}. On Pons the deployer only holds coins after a dev buy at launch. If the dev buy went to another wallet, the burn has to be sent from that one.`);
  const a = String(amountRaw ?? '').trim().replace(/,/g, ''); let n = bal;
  if (a !== '' && a.toLowerCase() !== 'all') {
    if (!/^\d{1,30}(\.\d{1,36})?$/.test(a)) throw fail('Enter how many coins to burn, for example 1000000, or leave it empty to burn all.');
    try { n = ethers.parseUnits(a, cfg.decimals); } catch { throw fail(`That amount has more decimals than ${cfg.symbol} has.`); }
    if (n <= 0n) throw fail('Enter an amount above zero.');
    if (n > bal) throw fail(`This wallet holds ${ethers.formatUnits(bal, cfg.decimals)} ${cfg.symbol}, which is less than that.`);
  }
  const tx = { to: cfg.ca, data: ERC20.encodeFunctionData('transfer', [DEAD, n]) }, sim = await dryRun(from, tx, 0n, cfg.ca);
  if (sim && (!sim.ok || sim.toDead !== n)) throw fail('In the dry run this transfer did not put the coins at 0x…dEaD' + (sim.error ? ': ' + sim.error : '') + ', so nothing was prepared.');
  return { symbol: cfg.symbol, amount: ethers.formatUnits(n, cfg.decimals), balance: ethers.formatUnits(bal, cfg.decimals), all: n === bal, checked: !!sim, tx: { ...tx, value: '0x0', ...(sim?.gas ? { gas: hex(sim.gas * 13n / 10n + 20000n) } : {}) } };
}

// ---------------------------------------------------------------- record what happened
/** After the wallet sent a burn: read the receipt and record only the coins that reached 0x…dEaD, from the owner's wallet. */
export async function ownerRecord(hashRaw) {
  const cfg = tokenConfig(); if (!cfg.ca) throw fail('The contract address is not posted yet.');
  const hash = lc(String(hashRaw ?? '').trim()); if (!/^0x[0-9a-f]{64}$/.test(hash)) throw fail('That is not a transaction hash.');
  const have = history().find((h) => h.tx === hash); if (have) return have;
  const busy = () => fail('Robinhood Chain did not answer. Press Record again in a moment.', 502);
  let rc = null; for (let i = 0; i < 4 && !rc; i++) { rc = await rpc('eth_getTransactionReceipt', [hash]).catch(() => { throw busy(); }); if (!rc && i < 3) await new Promise((r) => setTimeout(r, Number(process.env.PANEL_WAIT_MS || 2000))); }
  if (!rc) throw fail('The transaction is not in a block yet. Try again in a few seconds.', 409);
  if (rc.status !== '0x1') throw fail('That transaction failed on the chain. Nothing was burned.');
  let raw = 0n; for (const g of rc.logs || []) if (lc(g.address) === lc(cfg.ca) && g.topics?.[0] === TRANSFER && g.topics.length === 3 && isDead(g.topics[2])) raw += BigInt(g.data);
  if (!raw) throw fail(`No ${cfg.symbol} went to 0x…dEaD in that transaction.`);
  const [tx, blk] = await Promise.all([rpc('eth_getTransactionByHash', [hash]), rpc('eth_getBlockByNumber', [rc.blockNumber, false]).catch(() => null)]).catch(() => { throw busy(); });
  if (!tx || !ownerWallets().includes(lc(tx.from))) throw fail('That transaction was not sent by the owner wallet, so it is not counted.', 403);
  const paid = BigInt(tx.value || 0), kind = paid > 0n ? 'buyback' : 'devburn', price = paid > 0n ? await ethUsd().catch(() => 0) : 0, spent = ethers.formatEther(paid);
  const e = { id: crypto.randomBytes(5).toString('hex'), t: blk?.timestamp ? new Date(Number(blk.timestamp) * 1000).toISOString() : new Date().toISOString(), ca: cfg.ca, kind, wallet: lc(tx.from), burned: ethers.formatUnits(raw, cfg.decimals), raw: raw.toString(), tx: hash, ...(kind === 'buyback' ? { spentEth: spent, usd: price ? Number((Number(spent) * price).toFixed(2)) : null } : {}) };
  const h = history(); if (h.some((x) => x.tx === hash)) return h.find((x) => x.tx === hash); h.unshift(e); write('history.json', h.slice(0, 1000));
  log('ok', `${kind === 'buyback' ? 'Bought and burned' : 'Dev burn:'} ${e.burned} ${cfg.symbol} (${hash})`);
  return e;
}

// ---------------------------------------------------------------- views
function totalsFor(cfg) {
  const done = doneFor(cfg.ca), of = (k) => done.filter((h) => h.kind === k), add = (l) => l.reduce((a, h) => a + BigInt(h.raw), 0n), all = add(done), supply = BigInt(cfg.supply || 0);
  return { burned: ethers.formatUnits(all, cfg.decimals ?? 18), percent: supply > 0n ? Number(all * 1000000n / supply) / 10000 : null, buybacks: of('buyback').length, devBurns: of('devburn').length, spentEth: ethers.formatEther(of('buyback').reduce((a, h) => a + ethers.parseEther(h.spentEth || '0'), 0n)) };
}
/** For everyone: the posted address and the recorded burns. Nothing about the owner, the sessions or the panel itself. */
export function publicView() {
  const cfg = tokenConfig(); if (!cfg.ca) return { live: false };
  return { live: true, ca: cfg.ca, symbol: cfg.symbol, name: cfg.name, explorer: EXPLORER, totals: totalsFor(cfg), burns: doneFor(cfg.ca).slice(0, 30).map((h) => ({ time: h.t, kind: h.kind, burned: h.burned, eth: h.spentEth ?? null, tx: h.tx })) };
}
/** For the signed-in owner: settings, totals, history and the activity log. */
export async function status(me) {
  const cfg = tokenConfig(), on = !!cfg.ca;
  const [price, v, bal] = await Promise.all([ethUsd().catch(() => null), on ? venueOf(cfg.ca).catch(() => null) : null, on && isAddr(me) ? call(cfg.ca, ERC20.encodeFunctionData('balanceOf', [me])).then((b) => ethers.formatUnits(BigInt(b), cfg.decimals), () => null) : null]);
  return { config: cfg, venue: v ? v.name : null, native: v ? v.native : null, deployer: v ? sum(v.deployer) : null, balance: bal, explorer: EXPLORER, chainId: CHAIN_ID, maxUsd: MAX_USD, owner: ownerWallets()[0] || null, ethUsd: price, totals: on ? totalsFor(cfg) : null, history: doneFor(cfg.ca).slice(0, 50), logs: logs.slice(0, 40) };
}
