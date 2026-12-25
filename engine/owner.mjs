/*
 * The door to the owner panel, inside the same server as the site.
 *
 * The panel exists only when OWNER_PATH is set to /owner-<16 or more hex characters>. That address is the first lock:
 * the page is served only there, and /api/panel/* answers only to requests that carry the same address in a header,
 * which a browser can send only from that page. Everyone else gets the ordinary "not found", whether the panel is on
 * or off. The second lock is the wallet signature (panel.mjs). The address is never written to the log.
 */
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
import * as P from './panel.mjs';
const FILES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'owner'), MAX_BODY = 4096;
const RAW = String(process.env.OWNER_PATH || '').replace(/\/+$/, ''), ON = /^\/owner-[a-f0-9]{16,64}$/.test(RAW);
if (RAW && !ON) console.error('[panel] OWNER_PATH is set but is not /owner- followed by 16 to 64 hex characters, so the owner panel is off.');
export const panelOn = ON;
const digest = (x) => crypto.createHash('sha256').update(String(x)).digest(), same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

const hits = new Map(), miss = new Map();
function limited(k, max) { const now = Date.now(), v = hits.get(k) || { n: 0, t: now }; if (now - v.t > 60000) { v.n = 0; v.t = now; } v.n++; hits.set(k, v); if (hits.size > 2000) for (const [x, y] of hits) if (now - y.t > 60000) hits.delete(x); return v.n > max; }
const blocked = (ip) => { const v = miss.get(ip); return !!v && v.n >= 10 && Date.now() - v.t < 600000; };
function missed(ip) { const now = Date.now(), v = miss.get(ip) || { n: 0, t: now }; if (now - v.t > 600000) { v.n = 0; v.t = now; } v.n++; if (miss.size > 2000) for (const [k, x] of miss) if (now - x.t > 600000) miss.delete(k); miss.set(ip, v); }
const bodyOf = (q) => new Promise((ok, no) => {
  let s = '', n = 0; q.setEncoding('utf8');
  if (Number(q.headers['content-length']) > MAX_BODY) { q.resume(); return no(P.fail('The request is too large.', 413)); }
  q.on('data', (d) => { n += Buffer.byteLength(d); if (n > MAX_BODY) { s = ''; no(P.fail('The request is too large.', 413)); } else s += d; });   // the rest is read and thrown away, so the answer still arrives
  q.on('end', () => { try { const j = s ? JSON.parse(s) : {}; if (!j || typeof j !== 'object' || Array.isArray(j)) throw 0; ok(j); } catch { no(P.fail('The request is not valid JSON.', 400)); } });
  q.on('error', () => no(P.fail('The request was cut off.', 400))); q.on('close', () => no(P.fail('The request was cut off.', 400)));
});

async function route(q, name, ip) {
  if (limited(ip, 120)) throw P.fail('Too many requests. Wait a minute.', 429);
  const what = name.slice('/api/panel/'.length), post = q.method === 'POST', get = q.method === 'GET';
  if (!post && !get) throw P.fail('Use GET or POST.', 405);
  const body = post ? await bodyOf(q) : {};
  if (what === 'open' && get) return { claimOpen: P.claimOpen() };
  if (what === 'nonce' || what === 'verify') {
    if (!post) throw P.fail('Use POST.', 405);
    if (blocked(ip)) throw P.fail('Too many failed sign-ins. Wait 10 minutes.', 429);
    if (what === 'nonce') return P.authNonce(body.wallet);
    try { return P.authVerify(body.wallet, body.nonce, body.signature); } catch (e) { missed(ip); throw e; }
  }
  const key = String(q.headers['x-panel-key'] || '');
  if (!P.sessionOk(key)) throw P.fail('Your session ended. Connect the wallet again.', 401);
  const me = P.sessionWallet(key);                              // every action uses the signed-in wallet, never an address from the request
  if (what === 'status' && get) return P.status(me);
  if (post) {
    if (what === 'token') return P.saveToken(body, me);
    if (what === 'quote') return P.ownerBuyQuote(body.usd, me);
    if (what === 'devburn') return P.ownerDevBurnTx(me, body.amount);
    if (what === 'record') return P.ownerRecord(body.hash);
    if (what === 'signout') return P.signOut(key);
  }
  throw P.fail('No such address in this API.', 404);
}

/** Answers the request if it belongs to the owner panel and returns true. Returns false for everything else. */
export function door(safe, lost) {
  const H = { ...safe, 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer' };
  const send = (s, code, body, type) => { s.writeHead(code, { ...H, 'content-type': type }); s.end(body); };
  const page = (f) => fs.readFileSync(path.join(FILES, f), 'utf8');
  return async function (q, s, name, ip) {
    if (name.startsWith('/api/panel/')) {
      if (!ON || !same(q.headers['x-panel-path'] || '', RAW)) { lost(s); return true; }
      try { send(s, 200, JSON.stringify(await route(q, name, ip)), 'application/json'); } catch (e) {
        if (!e.say) console.error('[panel]', e.message);
        send(s, e.say ? e.status : 502, JSON.stringify({ error: e.say ? String(e.message).slice(0, 400) : 'Something went wrong on the way to Robinhood Chain. Try again.' }), 'application/json');
      }
      return true;
    }
    if (!ON || name.length < RAW.length || (q.method !== 'GET' && q.method !== 'HEAD')) return false;
    const rest = name.slice(RAW.length); if (!same(name.slice(0, RAW.length), RAW)) return false;
    if (rest === '' || rest === '/') send(s, 200, q.method === 'HEAD' ? undefined : page('index.html').replaceAll('__OWNER__', RAW), 'text/html; charset=utf-8');
    else if (rest === '/owner.js') send(s, 200, q.method === 'HEAD' ? undefined : page('owner.js'), 'text/javascript; charset=utf-8');
    else if (rest === '/owner.css') send(s, 200, q.method === 'HEAD' ? undefined : page('owner.css'), 'text/css; charset=utf-8');
    else return false;
    return true;
  };
}
