// The coin's contract address and its burns on the front page. Nothing is shown until the owner has posted an address.
import { $, el, get, ago, link, EX } from '/ui.js';
const n = (v, d = 2) => { const x = Number(v); return isFinite(x) ? x.toLocaleString('en-US', { maximumFractionDigits: x >= 1000 ? 0 : d }) : '–'; };
function copier(b, text) {
  const say = b.textContent; b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text); } catch { const t = el('textarea', { readonly: '', style: 'position:fixed;opacity:0' }); t.value = text; document.body.append(t); t.select(); try { document.execCommand('copy'); } catch { /* the address stays on screen to copy by hand */ } t.remove(); }
    b.textContent = 'Copied'; setTimeout(() => { b.textContent = say; }, 1600);
  });
}
// The coin turns only where the browser can play a see-through video; everywhere else the still stays.
{ const art = $('#coinart'), v = document.createElement('video'), safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
  if (art && !safari && v.canPlayType('video/webm; codecs="vp9"') && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
    Object.assign(v, { muted: true, loop: true, playsInline: true, preload: 'none', width: 560, height: 560 }); v.setAttribute('aria-hidden', 'true'); v.src = '/assets/coin-spin.webm';
    v.addEventListener('playing', () => art.classList.add('live'), { once: true });
    new IntersectionObserver((e, o) => { if (!e[0].isIntersecting) return v.pause(); if (!v.parentNode) art.append(v); v.play().catch(() => {}); }, { rootMargin: '200px' }).observe(art);
  } }
get('/api/token').then((c) => {
  if (!c.live || !/^0x[0-9a-fA-F]{40}$/.test(c.ca)) return;
  const sym = c.symbol || 'Coin', check = '/t/' + c.ca.toLowerCase(), t = c.totals || {}, burns = c.burns || [];
  $('#casym').textContent = `${sym} contract`; $('#caaddr').textContent = c.ca; $('#cacheck').href = check; copier($('#cacopy'), c.ca); $('#cabar').hidden = false;
  $('#coinsub').textContent = `${c.name && c.name !== sym ? `${c.name} (${sym})` : sym} launched on Pons v2 on Robinhood Chain. This is the only contract address QuarkScan has posted. Check any other address before you trust it.`;
  $('#coineye').textContent = 'Live on Pons'; $('#coinrow').hidden = false; $('#coincheck').hidden = false; $('#burnwrap').hidden = false; $('#coinaddr').textContent = c.ca; $('#coincheck').href = check; $('#coinex').href = `${EX}/token/${c.ca}`; copier($('#coincopy'), c.ca);
  $('#burnsum').textContent = burns.length ? `${n(t.burned)} ${sym} sent to the dead address so far${t.percent ? `, ${n(t.percent, 4)}% of supply` : ''}. Every line below was read from the transaction’s receipt.` : 'Nothing has been burned yet.';
  $('#burns').replaceChildren(...burns.map((b) => el('tr', {}, el('td', { text: ago(Date.parse(b.time) / 1000) }), el('td', { text: b.kind === 'buyback' ? 'Buyback' : 'Dev burn' }), el('td', { class: 'num', text: `${n(b.burned)} ${sym}` }), el('td', { class: 'num opt', text: b.eth ? `${n(b.eth, 5)} ETH` : '–' }), el('td', { class: 'num' }, link('tx', b.tx)))));
  $('#burntbl').hidden = !burns.length;
}).catch(() => {});
