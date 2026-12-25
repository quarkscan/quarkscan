// A wallet that came back, drawn as the logo: the wallet is the core and every coin it touched is an electron on an orbit.
import { el, pc, short, many, ago, eth, link } from '/ui.js';
const COL = { heavy: [255, 67, 38], found: [255, 176, 58], small: [63, 155, 255], none: [170, 178, 188] }, calm = matchMedia('(prefers-reduced-motion: reduce)').matches, live = new Set();
const io = new IntersectionObserver((l) => { for (const e of l) { const d = e.target.draw; if (e.isIntersecting) { live.add(d); d(performance.now()); wake(); } else live.delete(d); } }); let run = 0;
const wake = () => { if (!run && !calm) run = requestAnimationFrame(tick); }, tick = (t) => { run = 0; if (!live.size) return; if (!document.hidden) for (const d of live) d(t); run = requestAnimationFrame(tick); };
function drawing(coins) {
  const c = el('canvas', { 'aria-hidden': 'true' }), g = c.getContext('2d'), L = coins.slice(0, 24); let near = -1;
  c.draw = (t) => {
    const w = c.clientWidth, h = c.clientHeight, q = Math.min(devicePixelRatio || 1, 2); if (!w) return; if (c.width !== Math.round(w * q) || c.height !== Math.round(h * q)) { c.width = Math.round(w * q); c.height = Math.round(h * q); }
    g.setTransform(q, 0, 0, q, w * q / 2, h * q / 2); g.clearRect(-w, -h, w * 2, h * 2); g.globalCompositeOperation = 'lighter'; const R = Math.min(w, h) * .45, T = t / 1000;
    for (let k = 0; k < 3; k++) { g.save(); g.rotate(Math.PI / 2 + k * Math.PI / 3); const s = g.createLinearGradient(-R, 0, R, 0), a = k % 2 ? ['63,110,255', '255,67,38'] : ['255,67,38', '63,110,255']; s.addColorStop(0, `rgba(${a[0]},.95)`); s.addColorStop(.5, 'rgba(255,190,120,.35)'); s.addColorStop(1, `rgba(${a[1]},.95)`); g.strokeStyle = s; for (const [lw, al] of [[7, .13], [1.4, .9]]) { g.lineWidth = lw; g.globalAlpha = al; g.beginPath(); g.ellipse(0, 0, R, R * .34, 0, 0, 7); g.stroke(); } g.restore(); }
    g.globalAlpha = 1; const glow = (x, y, r, k, al) => { const s = g.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, `rgba(${k},${al})`); s.addColorStop(1, `rgba(${k},0)`); g.fillStyle = s; g.fillRect(x - r, y - r, r * 2, r * 2); }; glow(0, 0, R * .5, '255,225,190', .75); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, R * .055, 0, 7); g.fill();
    L.forEach((x, i) => { const k = i % 3, a = i * 2.399 + (calm ? 0 : T * (.16 + k * .03) * (k % 2 ? -1 : 1)), b = Math.PI / 2 + k * Math.PI / 3, X = Math.cos(a) * R, Y = Math.sin(a) * R * .34, px = X * Math.cos(b) - Y * Math.sin(b), py = X * Math.sin(b) + Y * Math.cos(b), on = i === near, col = COL[x.level].join(); if (on) { g.strokeStyle = `rgba(${col},.9)`; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, 0); g.lineTo(px, py); g.stroke(); } glow(px, py, on ? 30 : 17, col, on ? 1 : .8); g.fillStyle = '#fff'; g.beginPath(); g.arc(px, py, on ? 5 : 3.2, 0, 7); g.fill(); });
  };
  io.observe(c); return { c, point: (i) => { near = i; if (calm) c.draw(0); } };
}
const DID = { launched: 'deployed coins', bought: 'received launch buys', signed: 'signed bundle buys' };
export function chips(coins, point) { return el('ul', { class: 'chips' }, ...coins.map((x, i) => { const a = el('a', { href: '/t/' + x.token, class: x.level, title: `${x.name || 'No name'}, ${ago(x.time)}` }, el('b', { text: x.symbol || short(x.token) }), el('span', { text: x.share ? pc(x.share) : '0%' })); if (point) { a.addEventListener('pointerenter', () => point(i)); a.addEventListener('pointerleave', () => point(-1)); a.addEventListener('focus', () => point(i)); a.addEventListener('blur', () => point(-1)); } return el('li', {}, a); })); }
export function card(g, max = 24) {
  const d = drawing(g.coins), did = [...new Set(g.wallets.flatMap((w) => w.as))].map((x) => DID[x]), gone = g.emptied === g.flagged ? (g.flagged === 1 ? 'It has' : 'All of them have') : `${g.emptied} of them ${g.emptied === 1 ? 'has' : 'have'}`;
  return el('article', { class: 'crew' }, d.c, el('div', {}, el('h3', { text: many(g.launches, 'launch').replace('launchs', 'launches') + (g.wallets.length > 1 ? `, ${g.wallets.length} shared wallets` : ', one wallet') }),
    el('p', { class: 'who' }, ...g.wallets.slice(0, 3).flatMap((w, i) => [i ? ' ' : null, link('address', w.address)]), g.wallets.length > 3 ? ` and ${g.wallets.length - 3} more` : null),
    el('p', { text: `${g.wallets.length > 1 ? 'They' : 'It'} ${did.length > 1 ? did.slice(0, -1).join(', ') + ' and ' + did.at(-1) : did[0]}. In ${g.flagged === g.launches ? (g.flagged === 2 ? 'both' : 'every one') : g.flagged + ' of these launches'}, linked wallets took 5% of supply or more, ${pc(g.average)} on average. ${gone} been emptied since.` }),
    g.paid > 0 && g.received > 0 ? el('p', { class: 'mono', text: `${eth(g.paid)} in, ${eth(g.received)} back from the curve` }) : null, chips(g.coins.slice(0, max), d.point), g.coins.length > max ? el('p', { class: 'more', text: `and ${g.coins.length - max} more` }) : null));
}
