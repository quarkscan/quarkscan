import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath } from 'node:url';
import { scan, NotFound } from './scan.mjs'; import { state, stats, remember, loop, save, repeats, before } from './watch.mjs';
import { door, panelOn } from './owner.mjs'; import { publicView } from './panel.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site'), PORT = Number(process.env.PORT || 5510), HOST = process.env.HOST || '127.0.0.1';
const TYPE = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.webm': 'video/webm', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.ico': 'image/x-icon' };
const SAFE = { 'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'DENY', 'permissions-policy': 'camera=(), microphone=(), geolocation=()' };
const PAGES = { '/': 'index.html', '/launches': 'launches.html', '/repeat': 'repeat.html', '/method': 'method.html', '/api': 'api.html' }, cache = new Map(), busy = new Map(), hits = new Map(); let live = 0;
// per-address counters in a rolling minute; the map is capped so a flood of addresses cannot grow it without end
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.t > 60000) hits.delete(k); }, 30000).unref();
const ip = (q) => (process.env.TRUST_PROXY && String(q.headers['x-real-ip'] || '')) || q.socket.remoteAddress;
function limited(q, cost, max, lane = 'scan') { const k = lane + ' ' + ip(q), now = Date.now(); let v = hits.get(k); if (!v || now - v.t > 60000) { if (hits.size > 20000) hits.clear(); v = { n: 0, t: now }; hits.set(k, v); } v.n += cost; return v.n > max; }
// the last full report of each coin is kept on disk, so a busy chain never turns a known coin into an error page
const KEPT = path.join(process.env.DATA_DIR || path.join(ROOT, '..', 'data'), 'reports'); fs.mkdirSync(KEPT, { recursive: true });
let writes = 0; const MOST = Number(process.env.KEEP_REPORTS || 20000);
// saved reports are capped: past the cap the oldest files go first
function prune() { fs.readdir(KEPT, (e, l) => { if (e || l.length <= MOST) return; const a = l.map((n) => { try { return [n, fs.statSync(path.join(KEPT, n)).mtimeMs]; } catch { return [n, 0]; } }).sort((x, y) => x[1] - y[1]); for (const [n] of a.slice(0, l.length - MOST)) fs.unlink(path.join(KEPT, n), () => {}); }); }
const keep = (r) => { if (r.complete) fs.writeFile(path.join(KEPT, r.token + '.json'), JSON.stringify(r), () => { if (++writes % 200 === 0) prune(); }); }, kept = (t) => { try { return JSON.parse(fs.readFileSync(path.join(KEPT, t + '.json'), 'utf8')); } catch { return null; } };
state.keep = keep;
const json = (s, code, o, age = 0) => { s.writeHead(code, { ...SAFE, 'content-type': 'application/json', 'cache-control': age ? `public, max-age=${age}` : 'no-store', 'access-control-allow-origin': '*' }); s.end(JSON.stringify(o)); };
async function check(t) {
  const c = cache.get(t); if (c && Date.now() - c.at < 45000) return c.r; if (busy.has(t)) return busy.get(t);
  if (live >= 6) throw Object.assign(new Error('Many checks are running. Try again in a few seconds.'), { code: 503 });
  live++; const p = scan(t, { block: state.items.get(t)?.block }).then((r) => { cache.set(t, { at: Date.now(), r }); keep(r); if (cache.size > 500) cache.delete(cache.keys().next().value); if (state.items.has(t) || r.time >= state.since) remember(r); return r; }).finally(() => { live--; busy.delete(t); }); busy.set(t, p); return p;
}
async function api(q, s, u) {
  if (q.method !== 'GET' && q.method !== 'HEAD') return json(s, 405, { error: 'Read only: use GET.' });
  if (limited(q, 1, 300, 'api')) return json(s, 429, { error: 'Too many requests from this address. Wait a minute.' });
  if (u.pathname === '/api/stats') return json(s, 200, stats(), 5);
  if (u.pathname === '/api/token') return json(s, 200, publicView(), 15);              // the coin's posted contract address and its recorded burns; { live: false } until the owner posts one
  if (u.pathname === '/api/launches') { const only = u.searchParams.get('show') === 'linked', n = Math.min(1000, Math.max(1, Number(u.searchParams.get('limit')) || 50)); let l = [...state.items.values()]; if (only) l = l.filter((x) => x.share >= 5); l.sort(u.searchParams.get('sort') === 'share' ? (a, b) => b.share - a.share : (a, b) => b.block - a.block); return json(s, 200, { stats: stats(), launches: l.slice(0, n) }, 5); }
  if (u.pathname === '/api/repeat') { const l = repeats(); return json(s, 200, { since: state.since, checked: state.items.size, launchers: l.filter((g) => g.side === 'launcher').slice(0, 40), buyers: l.filter((g) => g.side === 'buyer').slice(0, 40) }, 10); }
  if (u.pathname === '/api/featured') {                           // a real, saved check with several wallets, for the front page
    const r = [...state.items.values()].filter((x) => x.wallets >= 4 && x.wallets <= 6 && x.share >= 20).sort((a, b) => (b.stage === 'pool') - (a.stage === 'pool') || b.share - a.share).slice(0, 12).map((x) => kept(x.token)).find(Boolean);
    return r ? json(s, 200, full(r), 60) : json(s, 404, { error: 'No saved example yet.' });
  }
  if (u.pathname === '/api/scan') {
    const t = String(u.searchParams.get('token') || '').trim(); if (!/^0x[0-9a-f]{40}$/i.test(t)) return json(s, 400, { error: 'Give a token address: 0x followed by 40 characters.' });
    if (limited(q, 1, 20)) return json(s, 429, { error: 'Too many checks from this address. Wait a minute.' });
    try {
      const run = check(t.toLowerCase()), old = kept(t.toLowerCase()); if (!old) return json(s, 200, full(await run));
      run.catch(() => {}); let timer; const r = await Promise.race([run, new Promise((ok) => { timer = setTimeout(ok, 7000); })]); clearTimeout(timer); return json(s, 200, full(r || { ...old, stale: true }));   // a slow chain shows the saved check, and says so
    } catch (e) { if (e instanceof NotFound) return json(s, 404, { error: e.message }); if (e.code !== 503) console.error('[scan]', t, e.message); const old = kept(t.toLowerCase()); if (old) return json(s, 200, full({ ...old, stale: true })); return json(s, e.code === 503 ? 503 : 502, { error: e.code === 503 ? e.message : 'Robinhood Chain did not answer in time, so there is no result. Try again.' }); }
  }
  json(s, 404, { error: 'No such address in this API.' });
}
const owner = door(SAFE, (s) => json(s, 404, { error: 'No such address in this API.' }));      // the owner panel: off, and not found, unless OWNER_PATH is set
const full = (r) => ({ ...r, seen: before(r) });               // other launches that involve the same wallets, looked up fresh each time
const files = new Map();
function file(p) { const st = fs.statSync(p), c = files.get(p); if (c && c.m === st.mtimeMs) return c; const b = fs.readFileSync(p), f = { m: st.mtimeMs, b, z: /\.(html|css|js|json|svg|txt|xml)$/.test(p) ? zlib.gzipSync(b) : null, tag: `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"` }; files.set(p, f); return f; }
http.createServer(async (q, s) => {
  try {
    let u, name; try { u = new URL(q.url, 'http://x'); name = decodeURIComponent(u.pathname); } catch { s.writeHead(400, SAFE); return s.end('Bad address'); }
    if (name === '/healthz') return json(s, 200, { ok: true, updatedAt: state.okAt });
    if (await owner(q, s, name, ip(q))) return;
    if (name.startsWith('/api/')) return await api(q, s, u);
    let rel = PAGES[name] || (/^\/t\/0x[0-9a-f]{40}$/i.test(name) ? 'report.html' : name.slice(1)), full = path.join(ROOT, rel), code = 200;
    if (!full.startsWith(ROOT + path.sep) || /(^|[\\/])\./.test(rel) || !TYPE[path.extname(full)] || !fs.existsSync(full)) { full = path.join(ROOT, '404.html'); code = 404; }
    const f = file(full), ext = path.extname(full), gz = f.z && /gzip/.test(q.headers['accept-encoding'] || ''), h = { ...SAFE, 'content-type': TYPE[ext], etag: f.tag, 'cache-control': /woff2|png|jpg|webp|webm/.test(ext) ? 'public, max-age=604800' : 'no-cache', vary: 'accept-encoding' };
    if (code === 200 && q.headers['if-none-match'] === f.tag) { s.writeHead(304, h); return s.end(); }
    if (gz) h['content-encoding'] = 'gzip'; s.writeHead(code, h); s.end(q.method === 'HEAD' ? undefined : gz ? f.z : f.b);
  } catch (e) { console.error('[http]', e.message); if (!s.headersSent) s.writeHead(500, SAFE); s.end('Something went wrong'); }
}).listen(PORT, HOST, () => console.log(`QuarkScan on http://${HOST}:${PORT}` + (panelOn ? ', owner panel on' : '')));
if (!process.env.NO_WATCH) loop();
for (const g of ['SIGINT', 'SIGTERM']) process.on(g, () => { save(); process.exit(0); });
