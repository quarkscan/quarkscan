// Drives the owner panel and the front page in a real browser, on the made-up chain, with a stand-in wallet that signs like a real one.
//   PLAYWRIGHT=<path to playwright> node test/panel-site.mjs
// It starts its own server on a spare port with a temporary data folder and stops it at the end. The owner address is random and never printed.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url'; import { ethers } from 'ethers';
import { E18, DEAD, TOKEN, CURVE, ROUTER, chain, reset, moved, burnTx, startChain } from './fake-chain.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright'), ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), SHOTS = path.join(ROOT, 'test', 'shots');
const owner = ethers.Wallet.createRandom(), SECRET = '/owner-' + crypto.randomBytes(16).toString('hex'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qs-panel-site-')), port = 20000 + Math.floor(Math.random() * 20000), B = `http://127.0.0.1:${port}`, CA = ethers.getAddress(TOKEN);
let bad = 0; const clean = (x) => String(x).replaceAll(SECRET, '<owner path>'), ok = (name, c, x = '') => { if (!c) bad++; console.log(c ? 'PASS' : 'FAIL', name, clean(x)); };
reset(owner.address); chain.time = Math.floor(Date.now() / 1000) - 240; const RPC = await startChain(); fs.mkdirSync(SHOTS, { recursive: true });
const kid = spawn(process.execPath, ['--max-old-space-size=160', 'engine/server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', NO_WATCH: '1', DATA_DIR: dir, RPC_URL: RPC, RPC_GAP_MS: '1', PANEL_WAIT_MS: '1', OWNER_PATH: SECRET, OWNER_WALLET: '' }, stdio: 'ignore' });
const stop = () => new Promise((r) => { if (kid.exitCode != null) return r(); kid.on('exit', r); kid.kill(); });
for (let i = 0; !(await fetch(B + '/healthz').then((r) => r.ok, () => false)); i++) { if (i > 80) { await stop(); throw new Error('the server did not start'); } await new Promise((r) => setTimeout(r, 150)); }

// The stand-in wallet: it holds a real key, signs the sign-in message for real, and "sends" a transaction by putting its outcome on the made-up chain.
let sent = 0; const seen = [];
async function wallet({ method, params }) {
  if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [owner.address]; if (method === 'eth_chainId') return '0x1237';
  if (method === 'personal_sign') return owner.signMessage(ethers.getBytes(params[0]));
  if (method === 'eth_sendTransaction') {
    const t = params[0], hash = '0x' + (++sent).toString(16).padStart(64, '0'), value = BigInt(t.value || 0), me = owner.address.toLowerCase(); seen.push(t);
    if (t.to.toLowerCase() === TOKEN) { const n = BigInt('0x' + t.data.slice(-64)); chain.bal[me] -= n; burnTx(hash, me, 0n, [moved(TOKEN, me, DEAD, n)]); } else burnTx(hash, me, value, [moved(TOKEN, CURVE, DEAD, chain.simOut)]);
    return hash;
  }
  throw new Error('the stand-in wallet does not know ' + method);
}
const fits = (p) => p.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('.tbl')].map((t) => t.scrollWidth - t.clientWidth)));
const browser = await chromium.launch({ channel: 'chrome' }), errs = [];
try {
  const page = async (w, h, withWallet) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && !/status of (400|404)/.test(m.text()) && errs.push(m.text())); if (withWallet) { await p.exposeBinding('__wallet', (_, a) => wallet(a)); await p.addInitScript(() => { window.ethereum = { request: (a) => window.__wallet(a), on() {} }; }); } return p; };

  // before a contract address is posted, the front page shows nothing about a coin
  let home = await page(1440, 900); await home.goto(B + '/'); await home.waitForTimeout(1500);
  ok('front page before a coin: no contract address, no burns', await home.evaluate(() => document.querySelector('#cabar').hidden && document.querySelector('#coin').hidden && !document.querySelector('#cabar').offsetParent && !document.querySelector('#coin').offsetParent));
  ok('front page before a coin: no link to the panel', await home.evaluate(() => ![...document.querySelectorAll('a[href]')].some((a) => /owner|panel/.test(a.getAttribute('href')))));
  await home.screenshot({ path: path.join(SHOTS, 'home-before-coin.png') }); await home.close();

  // the owner: sign in, post the address, buy back, dev burn
  const p = await page(1440, 900, true); await p.goto(B + SECRET); await p.waitForFunction(() => /no owner yet/.test(document.querySelector('#gateTxt').textContent), null, { timeout: 8000 });
  ok('the gate says the panel is unclaimed', true); await p.screenshot({ path: path.join(SHOTS, 'owner-gate.png') });
  await p.click('#connect'); await p.waitForSelector('#app:not([hidden])', { timeout: 8000 }); ok('the wallet signs in and the panel opens', (await p.textContent('#who')).startsWith(owner.address.slice(0, 6)));
  await p.waitForFunction(() => document.querySelector('#sEth').textContent === '$2500.00'); ok('the ETH price is shown', true); ok('before a coin the panel says nothing was burned', /Nothing has been burned yet/.test(await p.textContent('#noHist')) && (await p.isDisabled('#quoteBtn')) && (await p.isDisabled('#buyBtn')) && (await p.isDisabled('#devBtn')));
  await p.fill('#ca', '0x' + '9'.repeat(40)); await p.click('#caSave'); await p.waitForFunction(() => /Pons v2 has no launch/.test(document.querySelector('#caMsg').textContent)); ok('an address Pons v2 did not launch is refused on the page', true);
  await p.fill('#ca', TOKEN); await p.click('#caSave'); await p.waitForFunction(() => /^Posted\./.test(document.querySelector('#caMsg').textContent)); await p.waitForFunction(() => /QUARK/.test(document.querySelector('#caState').textContent)); ok('the contract address is posted', (await p.textContent('#sCa')).includes(CA.slice(0, 6)));
  await p.click('#chips button[data-usd="10"]'); await p.waitForSelector('#quote:not([hidden])'); const q = await p.textContent('#quote'); ok('the price check shows dollars as ETH and what will burn', /0\.004 ETH \(\$10\)/.test(q) && /\$2500\.00/.test(q) && /1,000,000 QUARK/.test(q) && /950,000 QUARK/.test(q) && /Pons v2 curve/.test(q), q);
  await p.click('#buyBtn'); await p.waitForFunction(() => /^Done\./.test(document.querySelector('#buyMsg').textContent), null, { timeout: 15000 }); const buy = seen.at(-1);
  ok('the wallet was asked to send the buy to the curve, from the owner, with the ETH', buy.from === owner.address && buy.to.toLowerCase() === CURVE && BigInt(buy.value) === ethers.parseEther('0.004') && buy.data.toLowerCase().endsWith(DEAD.slice(2).toLowerCase()), JSON.stringify(buy).slice(0, 120));
  chain.bal[owner.address.toLowerCase()] = 25000000n * E18; await p.fill('#devAmt', '5,000,000'); await p.click('#devCheck'); await p.waitForFunction(() => !document.querySelector('#devBtn').disabled); ok('the dev burn names the amount on its button', /Burn 5,000,000 QUARK/.test(await p.textContent('#devBtn')));
  await p.click('#devBtn'); await p.waitForFunction(() => /^Done\./.test(document.querySelector('#devMsg').textContent), null, { timeout: 15000 }); const burn = seen.at(-1);
  ok('the wallet was asked for a plain transfer to the dead address', burn.to.toLowerCase() === TOKEN && BigInt(burn.value || 0) === 0n && burn.data.startsWith('0xa9059cbb') && burn.data.toLowerCase().includes(DEAD.slice(2).toLowerCase()) && BigInt('0x' + burn.data.slice(-64)) === 5000000n * E18);
  await p.fill('#devAmt', ''); await p.click('#devCheck'); await p.waitForFunction(() => /Burn all 20,000,000 QUARK/.test(document.querySelector('#devBtn').textContent)); ok('an empty amount means the whole balance', true);
  await p.waitForFunction(() => document.querySelectorAll('#hist tr').length === 2); ok('both burns are in the history with their transactions', await p.evaluate(() => [...document.querySelectorAll('#hist a')].every((a) => /^https:\/\/robinhoodchain\.blockscout\.com\/tx\/0x[0-9a-f]{64}$/.test(a.href) && a.rel.includes('noreferrer'))));
  ok('the steps show as done', await p.evaluate(() => ['st1', 'st2', 'st3'].every((i) => document.getElementById(i).className === 'done'))); ok('the owner page fits at 1440', (await fits(p)) <= 1, await fits(p)); await p.screenshot({ path: path.join(SHOTS, 'owner-1440.png'), fullPage: true });
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300); ok('the owner page fits at 390', (await fits(p)) <= 1, await fits(p)); await p.screenshot({ path: path.join(SHOTS, 'owner-390.png'), fullPage: true });
  await p.reload(); await p.waitForSelector('#app:not([hidden])'); ok('a reload keeps the session', true); await p.click('#signOut'); await p.waitForSelector('#gate:not([hidden])'); await p.waitForFunction(() => /Connect the owner wallet/.test(document.querySelector('#gateTxt').textContent)); ok('sign out goes back to the gate, which no longer offers a claim', (await p.evaluate(() => sessionStorage.length)) === 0); await p.close();

  // a browser without a wallet, and what a visitor sees now
  const nw = await page(1280, 800); await nw.goto(B + SECRET); await nw.click('#connect'); await nw.waitForFunction(() => /No wallet was found/.test(document.querySelector('#gateMsg').textContent)); ok('without a wallet the page says so', true); await nw.close();
  for (const [w, h] of [[1440, 900], [768, 1024], [390, 844]]) {
    home = await page(w, h); await home.goto(B + '/'); await home.waitForSelector('#cabar:not([hidden])', { timeout: 8000 });
    const s = await home.evaluate(() => ({ ca: document.querySelector('#caaddr').textContent, sym: document.querySelector('#casym').textContent, check: document.querySelector('#cacheck').getAttribute('href'), rows: document.querySelectorAll('#burns tr').length, sum: document.querySelector('#burnsum').textContent, tx: [...document.querySelectorAll('#burns a')].map((a) => a.href), on: !!document.querySelector('#cabar').offsetParent, h1: [...document.querySelectorAll('h1')].filter((x) => x.offsetParent).length }));
    ok(`${w} front page shows the contract address and its launch check`, s.ca === CA && s.sym === 'QUARK contract' && s.check === '/t/' + TOKEN && s.on && s.h1 === 1, JSON.stringify(s).slice(0, 160));
    ok(`${w} front page lists the two burns`, s.rows === 2 && /6,000,000 QUARK sent to the dead address so far, 0\.6% of supply/.test(s.sum) && s.tx.every((x) => /blockscout\.com\/tx\/0x/.test(x)), s.sum);
    ok(`${w} front page fits`, (await fits(home)) <= 1, await fits(home)); await home.screenshot({ path: path.join(SHOTS, `home-coin-${w}.png`) });
    await home.locator('#coin').scrollIntoViewIfNeeded(); await home.waitForTimeout(900); await home.screenshot({ path: path.join(SHOTS, `home-burns-${w}.png`) });
    if (w === 1440) { await home.context().grantPermissions(['clipboard-read', 'clipboard-write']); await home.click('#coincopy'); ok('the copy button copies the address', (await home.evaluate(() => navigator.clipboard.readText())) === CA && (await home.textContent('#coincopy')) === 'Copied'); }
    await home.close();
  }
  ok('no page errors and nothing blocked by the content policy', !errs.length, errs.slice(0, 3).join(' | '));
} catch (e) { ok('the run finished', false, e.message); } finally { await browser.close(); await stop(); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
