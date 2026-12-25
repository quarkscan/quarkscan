// A made-up Robinhood Chain for the owner panel tests: one coin that Pons v2 launched, its curve, the ETH/USDG pool and a node that answers over HTTP.
import http from 'node:http'; import { ethers } from 'ethers';
export const A = (n) => '0x' + n.toString(16).padStart(40, '0'), W = (x) => BigInt(x).toString(16).padStart(64, '0'), top = (a) => '0x' + a.slice(2).toLowerCase().padStart(64, '0'), E18 = 10n ** 18n, H = (i) => '0x' + i.toString(16).padStart(64, '0');
export const FACTORY = '0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e', PM = '0x8366a39cc670b4001a1121b8f6a443a643e40951', ROUTER = '0x8876789976dEcBfCbBbe364623C63652db8C0904', HOOK = '0xE5e702641Ea86F4ae6cC3cDaeD2B886f976Be044', USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168', DEAD = '0x000000000000000000000000000000000000dEaD';
export const TOKEN = A(0xaaa1), CURVE = A(0xccc1), OTHER = A(0xbbb1), TRANSFER = ethers.id('Transfer(address,address,uint256)'), coder = ethers.AbiCoder.defaultAbiCoder(); const sel = (s) => ethers.id(s).slice(0, 10);
export const SQRT_2500 = 79228162514264337593543950336n * 5n / 100000n;          // the pool's stored price when one ETH is 2,500 USDG
export const ETH_SLOT = ethers.keccak256(coder.encode(['bytes32', 'uint256'], [ethers.keccak256(coder.encode(['address', 'address', 'uint24', 'int24', 'address'], [ethers.ZeroAddress, USDG, 100, 1, ethers.ZeroAddress])), 6]));
export const chain = {};
export function reset(dev) { for (const k of Object.keys(chain)) delete chain[k]; Object.assign(chain, { phase: 0, pair: ethers.ZeroAddress, dev, bal: {}, txs: {}, simOut: 1000000n * E18, simFail: false, down: false, sims: [], slots: [] }); }
export const moved = (token, from, to, n) => ({ address: token, topics: [TRANSFER, top(from), top(to)], data: '0x' + W(n) });
/** Puts a finished transaction on the chain: its receipt with the given logs, and who sent it with how much ETH. */
export const burnTx = (hash, from, value, logs, status = '0x1') => { chain.txs[hash] = { receipt: { transactionHash: hash, status, blockNumber: '0x10', logs }, tx: { hash, from, value: '0x' + value.toString(16), to: CURVE } }; return hash; };
function answer(m, p) {
  if (m === 'eth_simulateV1') { const c = p[0].blockStateCalls[0].calls[0]; chain.sims.push(p[0].blockStateCalls[0]); if (chain.simFail) return [{ calls: [{ status: '0x0', gasUsed: '0x0', logs: [], error: { message: 'execution reverted' } }] }];
    const logs = c.to.toLowerCase() === TOKEN ? [moved(TOKEN, c.from, DEAD, BigInt('0x' + c.data.slice(-64)))] : [moved(TOKEN, CURVE, DEAD, chain.simOut), moved(OTHER, CURVE, DEAD, 5n)]; return [{ calls: [{ status: '0x1', gasUsed: '0x30d40', logs }] }]; }
  if (m === 'eth_getTransactionReceipt') return chain.txs[p[0]]?.receipt ?? null; if (m === 'eth_getTransactionByHash') return chain.txs[p[0]]?.tx ?? null; if (m === 'eth_getBlockByNumber') return { number: p[0], timestamp: '0x' + (chain.time || 1766000000).toString(16) };
  if (m !== 'eth_call') throw new Error('the made-up chain does not know ' + m);
  const to = p[0].to.toLowerCase(), d = p[0].data, s = d.slice(0, 10), str = (x) => coder.encode(['string'], [x]);
  if (to === FACTORY) { if ('0x' + d.slice(-40) !== TOKEN) return '0x'; const w = Array(15).fill(W(0)); w[0] = W(TOKEN); w[1] = W(CURVE); w[2] = W(chain.dev); w[4] = W(chain.pair); w[6] = W(0x800000); w[7] = W(200); w[10] = W(chain.phase); w[14] = W(1); return '0x' + w.join(''); }
  if (to === PM) { chain.slots.push('0x' + d.slice(10)); return '0x' + W(SQRT_2500); }
  if (to === CURVE) return '0x' + W(s === sel('currentSnipeTaxBps(address)') ? 0 : 100);
  if (to === TOKEN) { if (s === sel('symbol()')) return str('$QUARK'); if (s === sel('name()')) return str('Quark\u202E Scan'); if (s === sel('decimals()')) return '0x' + W(18); if (s === sel('totalSupply()')) return '0x' + W(1000000000n * E18); if (s === sel('balanceOf(address)')) return '0x' + W(chain.bal['0x' + d.slice(-40)] || 0n); }
  return '0x';
}
/** Starts the node and gives back its address, for RPC_URL. It stops with the test. */
export async function startChain() { const node = http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)).on('end', () => { if (chain.down) { r.writeHead(500); return r.end(); } const j = JSON.parse(b); r.end(JSON.stringify((Array.isArray(j) ? j : [j]).map((x) => { try { return { id: x.id, result: answer(x.method, x.params) }; } catch (e) { return { id: x.id, error: { message: e.message } }; } }))); }); }); await new Promise((ok) => node.listen(0, '127.0.0.1', ok)); node.unref(); return `http://127.0.0.1:${node.address().port}`; }
