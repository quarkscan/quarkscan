// QuarkScan owner panel, in the browser. It talks to the wallet in this browser (window.ethereum): keys never leave the wallet.
(() => {
  'use strict';
  const CHAIN = '0x1237';   // Robinhood Chain, 4663
  const CHAIN_ADD = { chainId: CHAIN, chainName: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://rpc.mainnet.chain.robinhood.com'], blockExplorerUrls: ['https://robinhoodchain.blockscout.com'] };
  const HERE = location.pathname.replace(/\/+$/, ''), $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v == null) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v); } e.append(...kids.filter((x) => x != null)); return e; };
  const short = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '');
  const num = (v, d = 2) => { const n = Number(v); return isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 0 : d }) : '–'; };
  let KEY = sessionStorage.getItem('qs.key') || '', WALLET = sessionStorage.getItem('qs.wallet') || '', EXPLORER = 'https://robinhoodchain.blockscout.com', SYM = 'the coin';
  let pendingBuy = null, pendingDev = null, busy = false, stale = 0;

  const out = (h, label) => el('a', { href: `${EXPLORER}/${/^0x[0-9a-fA-F]{64}$/.test(h) ? 'tx' : 'address'}/${h}`, target: '_blank', rel: 'noopener noreferrer', text: label || short(h) });
  /** Shows a line of text, optionally followed by a link to a transaction. */
  function msg(id, text, kind = '', hash = '') { const m = $(id); m.className = 'msg' + (kind ? ' ' + kind : ''); m.replaceChildren(); if (!text) return; m.append(text); if (/^0x[0-9a-fA-F]{64}$/.test(hash)) m.append(' ', out(hash)); }
  const rows = (dl, list) => { dl.replaceChildren(...list.filter(Boolean).map(([k, v]) => el('div', {}, el('dt', { text: k }), el('dd', { text: v })))); dl.hidden = false; };

  async function api(path, body) {
    const r = await fetch('/api/panel/' + path, { method: body ? 'POST' : 'GET', cache: 'no-store', referrerPolicy: 'no-referrer', headers: Object.assign({ 'content-type': 'application/json', 'x-panel-path': HERE }, KEY ? { 'x-panel-key': KEY } : {}), body: body ? JSON.stringify(body) : undefined });
    let j = {}; try { j = await r.json(); } catch { /* empty answer */ }
    if (r.status === 401 && KEY && path !== 'verify') { signOut('Your session ended. Connect the wallet again.'); throw new Error('Your session ended. Connect the wallet again.'); }
    if (!r.ok) throw Object.assign(new Error(j.error || `The request failed (${r.status}).`), { status: r.status });
    return j;
  }
  const wallet = () => { if (!window.ethereum) throw new Error('No wallet was found in this browser. Open this page in a browser with MetaMask, Rabby or another EVM wallet.'); return window.ethereum; };
  function walletError(e) {
    if (e && (e.code === 4001 || /reject|denied|cancel/i.test(e.message || ''))) return 'You cancelled it in the wallet. Nothing was sent.';
    if (e && /insufficient funds/i.test(e.message || '')) return 'This wallet does not have enough ETH on Robinhood Chain for this amount plus gas.';
    return String((e && ((e.data && e.data.message) || e.message)) || e).slice(0, 300);
  }
  async function onChain() {
    const w = wallet(), cur = await w.request({ method: 'eth_chainId' });
    if (String(cur).toLowerCase() === CHAIN) return;
    try { await w.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN }] }); } catch (e) { if (e && (e.code === 4902 || /unrecognized|not added|unknown chain/i.test(e.message || ''))) await w.request({ method: 'wallet_addEthereumChain', params: [CHAIN_ADD] }); else throw e; }
  }
  /** Sends a prepared transaction from the owner wallet, after making sure the wallet is on the right chain and account. */
  async function send(tx) {
    await onChain();
    const a = await wallet().request({ method: 'eth_accounts' }), now = (a && a[0]) || '';
    if (now.toLowerCase() !== WALLET.toLowerCase()) throw new Error(`Your wallet is on ${short(now) || 'no account'}, not the owner wallet ${short(WALLET)}. Switch accounts in the wallet.`);
    return wallet().request({ method: 'eth_sendTransaction', params: [Object.assign({ from: WALLET }, tx)] });
  }

  // ---------------------------------------------------------------- sign in
  async function connect() {
    if (busy) return; busy = true; $('connect').disabled = true; msg('gateMsg', '');
    try {
      const accs = await wallet().request({ method: 'eth_requestAccounts' }), me = accs && accs[0]; if (!me) throw new Error('The wallet returned no account.');
      $('connect').textContent = 'Sign the message in your wallet…';
      const n = await api('nonce', { wallet: me }), hexMsg = '0x' + Array.from(new TextEncoder().encode(n.message), (x) => x.toString(16).padStart(2, '0')).join('');
      const signature = await wallet().request({ method: 'personal_sign', params: [hexMsg, me] }), v = await api('verify', { wallet: me, nonce: n.nonce, signature });
      KEY = v.token; WALLET = v.wallet; sessionStorage.setItem('qs.key', KEY); sessionStorage.setItem('qs.wallet', WALLET); showApp();
    } catch (e) { msg('gateMsg', walletError(e), 'bad'); } finally { busy = false; $('connect').disabled = false; $('connect').textContent = 'Connect wallet'; }
  }
  function signOut(reason) {
    if (KEY && !reason) api('signout', {}).catch(() => {});
    KEY = ''; WALLET = ''; sessionStorage.removeItem('qs.key'); sessionStorage.removeItem('qs.wallet'); pendingBuy = pendingDev = null;
    $('app').hidden = true; $('gate').hidden = false; $('who').hidden = true; $('signOut').hidden = true; msg('gateMsg', reason || '', reason ? 'bad' : ''); loadOpen();
  }
  async function loadOpen() {
    try { const o = await api('open'); $('gateTxt').textContent = o.claimOpen ? 'This panel has no owner yet. The first wallet that connects and signs becomes its only owner, so connect the wallet you launch with.' : 'Connect the owner wallet and sign one message. Signing is free and sends nothing.'; } catch (e) { if (e.status === 404) { $('gateTxt').textContent = 'This page is not available.'; $('connect').hidden = true; } }
  }
  function showApp() { $('gate').hidden = true; $('app').hidden = false; $('who').hidden = false; $('signOut').hidden = false; $('who').textContent = short(WALLET); refresh(); }

  // ---------------------------------------------------------------- what the panel knows
  async function refresh() {
    try {
      const s = await api('status'), c = s.config || {}, ca = c.ca || '', h = s.history || [], t = s.totals;
      EXPLORER = s.explorer || EXPLORER; SYM = c.symbol || 'the coin';
      $('sCa').replaceChildren(ca ? out(ca) : 'Not posted'); if (document.activeElement !== $('ca')) $('ca').value = ca;
      $('caState').textContent = ca ? (s.venue ? `${SYM} · ${s.venue}` : `${SYM} · posted`) : 'Not posted yet'; $('caState').className = 'state' + (ca ? ' on' : '');
      $('sBurned').textContent = t && Number(t.burned) > 0 ? `${num(t.burned)} ${SYM}` + (t.percent ? ` · ${num(t.percent, 4)}%` : '') : '0';
      $('sBuys').textContent = t && t.buybacks ? `${t.buybacks} · ${num(t.spentEth, 5)} ETH` : '0';
      $('sEth').textContent = s.ethUsd ? '$' + Number(s.ethUsd).toFixed(2) : 'Not available';
      $('maxUsd').textContent = `Up to $${s.maxUsd} each time.`;
      $('devBal').textContent = ca && s.balance != null ? `This wallet holds ${num(s.balance)} ${SYM}.` : '';
      const done = [!!ca, h.some((x) => x.kind === 'buyback'), h.some((x) => x.kind === 'devburn')]; ['st1', 'st2', 'st3'].forEach((id, i) => { $(id).className = done[i] ? 'done' : done.indexOf(false) === i ? 'now' : ''; });
      for (const b of document.querySelectorAll('#chips button')) b.disabled = !ca; $('quoteBtn').disabled = !ca; $('devCheck').disabled = !ca; $('buyBtn').disabled = !pendingBuy; $('devBtn').disabled = !pendingDev; $('devBtn').textContent = pendingDev ? $('devBtn').textContent : 'Burn';
      $('hist').replaceChildren(...h.map((x) => el('tr', {}, el('td', { title: new Date(x.t).toLocaleString(), text: new Date(x.t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }), el('td', { text: x.kind === 'buyback' ? 'Buyback' : 'Dev burn' }), el('td', { class: 'num', text: `${num(x.burned)} ${SYM}` }), el('td', { class: 'num opt', text: x.kind === 'buyback' ? `${num(x.spentEth, 6)} ETH` + (x.usd ? ` · $${num(x.usd)}` : '') : '–' }), el('td', { class: 'num' }, out(x.tx)))));
      $('noHist').hidden = h.length > 0; $('noHist').textContent = ca ? 'Nothing has been burned yet.' : 'Nothing has been burned yet. Post the contract address first.';
      $('log').replaceChildren(...((s.logs || []).length ? s.logs.map((l) => el('li', { text: `${new Date(l.t).toLocaleString()} · ${l.text}` })) : [el('li', { text: 'Nothing yet.' })]));
      msg('topMsg', ca && s.native === false ? 'The posted coin is not paired with ETH, so Buy back and burn will not work for it.' : '', 'bad');
    } catch (e) { msg('topMsg', e.message, 'bad'); }
  }

  // ---------------------------------------------------------------- 1. post the contract address
  $('caForm').addEventListener('submit', async (ev) => {
    ev.preventDefault(); const b = $('caSave'); b.disabled = true; msg('caMsg', 'Checking the address with the Pons v2 factory…');
    try {
      const r = await api('token', { ca: $('ca').value.trim() }); dropBuy(); dropDev();
      if (!r.config.ca) msg('caMsg', 'Removed. The home page no longer shows a contract address.', 'ok'); else msg('caMsg', `Posted. The home page now shows ${short(r.config.ca)} (${r.config.symbol}, ${r.venue}).` + (r.warn ? ' ' + r.warn : ''), r.warn ? '' : 'ok');
      refresh();
    } catch (e) { msg('caMsg', e.message, 'bad'); } finally { b.disabled = false; }
  });

  // ---------------------------------------------------------------- 2. buy back and burn
  const press = () => { for (const x of document.querySelectorAll('#chips button')) x.setAttribute('aria-pressed', String(x.dataset.usd === $('usd').value.trim())); };
  function dropBuy() { pendingBuy = null; clearTimeout(stale); $('buyBtn').disabled = true; $('quote').hidden = true; }
  $('chips').addEventListener('click', (e) => { const b = e.target.closest('button[data-usd]'); if (!b) return; $('usd').value = b.dataset.usd; quote(); });
  $('usd').addEventListener('input', () => { dropBuy(); press(); });
  $('buyForm').addEventListener('submit', (e) => { e.preventDefault(); quote(); });
  async function quote() {
    press(); dropBuy(); msg('buyMsg', 'Reading the price and running the buy without sending it…');
    try {
      const q = await api('quote', { usd: $('usd').value });
      rows($('quote'), [['You pay', `${num(q.eth, 6)} ETH ($${num(q.usd)})`], ['ETH price on Robinhood Chain', '$' + Number(q.ethUsd).toFixed(2)], ['Bought where', q.venue], ['Goes to 0x…dEaD, about', `${num(q.tokens)} ${q.symbol}`], ['At least, or it cancels', `${num(q.minTokens)} ${q.symbol}`], q.feePct != null ? ['Pons fee and taxes right now', num(q.feePct) + '%, already counted above'] : null, ['Dry run on the latest block', 'passed']]);
      pendingBuy = q; $('buyBtn').disabled = false; msg('buyMsg', '');
      stale = setTimeout(() => { if (pendingBuy === q) { dropBuy(); msg('buyMsg', 'That price check is two minutes old. Check the price again.'); } }, (q.goodForSeconds || 120) * 1000);
    } catch (e) { msg('buyMsg', e.message, 'bad'); }
  }
  $('buyBtn').addEventListener('click', async () => {
    if (!pendingBuy || busy) return; busy = true; $('buyBtn').disabled = true;
    try { msg('buyMsg', 'Confirm the transaction in your wallet…'); const hash = await send(pendingBuy.tx); dropBuy(); await recordHash(hash, 'buyMsg'); } catch (e) { msg('buyMsg', walletError(e), 'bad'); $('buyBtn').disabled = !pendingBuy; } finally { busy = false; }
  });

  // ---------------------------------------------------------------- 3. dev burn
  function dropDev() { pendingDev = null; $('devBtn').disabled = true; $('devBtn').textContent = 'Burn'; $('devQuote').hidden = true; }
  $('devAmt').addEventListener('input', dropDev);
  $('devForm').addEventListener('submit', async (e) => {
    e.preventDefault(); dropDev(); msg('devMsg', 'Reading this wallet’s balance…');
    try {
      const d = await api('devburn', { amount: $('devAmt').value });
      rows($('devQuote'), [['This wallet holds', `${num(d.balance)} ${d.symbol}`], ['Goes to 0x…dEaD', `${num(d.amount)} ${d.symbol}` + (d.all ? ' (all of it)' : '')], ['Dry run on the latest block', d.checked ? 'passed' : 'not available, your wallet will estimate']]);
      pendingDev = d; $('devBtn').disabled = false; $('devBtn').textContent = d.all ? `Burn all ${num(d.amount)} ${d.symbol}` : `Burn ${num(d.amount)} ${d.symbol}`; msg('devMsg', '');
    } catch (err) { msg('devMsg', err.message, 'bad'); }
  });
  $('devBtn').addEventListener('click', async () => {
    if (!pendingDev || busy) return; busy = true; $('devBtn').disabled = true;
    try { msg('devMsg', `Confirm in your wallet: ${num(pendingDev.amount)} ${pendingDev.symbol} to 0x…dEaD. This cannot be undone.`); const hash = await send(pendingDev.tx); dropDev(); await recordHash(hash, 'devMsg'); } catch (e) { msg('devMsg', walletError(e), 'bad'); $('devBtn').disabled = !pendingDev; } finally { busy = false; }
  });

  // ---------------------------------------------------------------- read the receipt and record it (waits while the transaction confirms)
  async function recordHash(hash, box) {
    msg(box, 'Sent. Waiting for it to confirm…', '', hash);
    for (let i = 0; i < 10; i++) {
      try { const r = await api('record', { hash }); msg(box, `Done. ${num(r.burned)} ${SYM} reached 0x…dEaD.`, 'ok', hash); refresh(); return; } catch (e) {
        if ((e.status === 409 || e.status === 502) && i < 9) { await new Promise((s) => setTimeout(s, 4000)); continue; }
        msg(box, e.message + (e.status === 409 || e.status === 502 ? ' It is not recorded yet: paste the hash under "Record a burn sent from another app" in a minute.' : ''), 'bad', hash); return;
      }
    }
  }
  $('recForm').addEventListener('submit', async (e) => { e.preventDefault(); const h = $('recHash').value.trim(); if (!h) return; $('recBtn').disabled = true; await recordHash(h, 'recMsg'); $('recBtn').disabled = false; });
  $('refresh').addEventListener('click', refresh); $('connect').addEventListener('click', connect); $('signOut').addEventListener('click', () => signOut(''));
  if (window.ethereum && window.ethereum.on) window.ethereum.on('accountsChanged', (a) => { if (KEY && (!a || !a[0] || a[0].toLowerCase() !== WALLET.toLowerCase())) signOut('The wallet switched accounts. Connect the owner wallet again.'); });
  if (KEY && WALLET) showApp(); else loadOpen();
  setInterval(() => { if (KEY && !$('app').hidden && !busy && !document.hidden) refresh(); }, 60000);
})();
