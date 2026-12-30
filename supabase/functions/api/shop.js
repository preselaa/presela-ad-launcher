// Looks at a product page the way a shopper would: does it open, is it in stock, what does it cost. Read-only.
export const privateAddress = (ip) => {
  const s = String(ip).toLowerCase().replace(/^::ffff:/, ''), p = s.split('.').map(Number);
  if (p.length === 4 && p.every((n) => n >= 0 && n <= 255)) return p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && (p[1] === 168 || (p[1] === 0 && p[2] === 0))) || (p[0] === 198 && (p[1] === 18 || p[1] === 19));
  return s === '::' || s === '::1' || /^(f[cd]|fe[89ab]|ff)/.test(s) || !s.includes(':');
};
export function safeUrl(u) {
  let x; try { x = new URL(String(u).trim()); } catch { throw new Error('That link does not look right.'); }
  const h = x.hostname.toLowerCase();
  if (x.protocol !== 'https:' && x.protocol !== 'http:') throw new Error('Use a normal web link.');
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || /(^|\.)(localhost|local|internal|lan|home|arpa)$/.test(h) || x.username || x.password || x.port) throw new Error('That link cannot be opened.');
  return x;
}
/** Opens a public web page. Every hop is checked, so a link can never point the server at something private. */
export async function open(u, { fetch: go = fetch, resolve, max = 3e6, timeout = 15000 } = {}) {
  let x = safeUrl(u);
  for (let i = 0; i < 6; i++) {
    if (resolve) { const ips = await resolve(x.hostname).catch(() => []); if (ips.some(privateAddress)) throw new Error('That link cannot be opened.'); }
    const r = await go(x.href, { redirect: 'manual', signal: AbortSignal.timeout(timeout), headers: { 'user-agent': 'Mozilla/5.0 (compatible; AdLauncher/1.0)', accept: 'text/html,application/json;q=0.9,*/*;q=0.5', 'accept-language': 'en-US,en;q=0.9' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { x = safeUrl(new URL(r.headers.get('location'), x).href); await r.body?.cancel(); continue; }
    const parts = []; let size = 0; for await (const c of r.body ?? []) { size += c.length; if (size > max) break; parts.push(c); }
    const b = new Uint8Array(parts.reduce((a, c) => a + c.length, 0)); let o = 0; for (const c of parts) { b.set(c, o); o += c.length; }
    return { ok: r.ok, status: r.status, url: x, text: new TextDecoder().decode(b), headers: r.headers };
  }
  throw new Error('That link keeps redirecting.');
}
export async function readProduct(link, opts = {}) {
  try {
    const page = await open(link, opts); if (!page.ok) return { ok: false, why: `The link does not open (${page.status})` };
    const m = page.url.pathname.match(/\/products\/([^/]+)\/?$/);
    if (m) { const r = await open(`${page.url.origin}/products/${m[1].replace(/\.js$/, '')}.js`, opts).catch(() => null); let p = null; try { p = r?.ok && JSON.parse(r.text); } catch { /* not a Shopify store */ }
      if (p?.variants?.length) return { ok: true, shop: 'shopify', host: page.url.hostname, title: p.title, handle: p.handle, prices: [...new Set(p.variants.flatMap((v) => [v.price, v.compare_at_price]).filter((n) => n > 0).map((n) => n / 100))], in_stock: p.available ?? p.variants.some((v) => v.available) }; }
    const out = { ok: true, shop: 'other', title: (page.text.match(/<title[^>]*>([^<]*)/i) || [])[1]?.trim() || '', prices: [], in_stock: null };
    for (const j of page.text.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) try {
      const walk = (o) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(walk); for (const f of /Product/.test(String(o['@type'])) ? [].concat(o.offers || []) : []) { for (const n of [f.price, f.lowPrice, f.highPrice]) if (Number(n) > 0) out.prices.push(Number(n)); if (f.availability) out.in_stock = out.in_stock || /InStock|PreOrder|BackOrder|Limited/i.test(f.availability); } if (o['@graph']) walk(o['@graph']); }; walk(JSON.parse(j[1]));
    } catch { /* broken data on their page */ }
    out.prices = [...new Set(out.prices)]; return out;
  } catch (e) { return { ok: false, why: /private|cannot be opened|look right|normal web|redirect/i.test(e.message) ? e.message.replace(/\.$/, '') : 'The link did not open in time' }; }
}
/** What each answer means for the person. on and off are real answers. The rest means it could not be checked. */
export const CHANNEL = {
  on: 'On the Facebook & Instagram channel',
  off: 'Not on the Facebook & Instagram channel. In Shopify, open the product, look under Publishing, and turn it on',
  nokeys: 'Not checked. Add your three Shopify keys and this is checked by itself. The setup guide shows how',
  badkeys: 'Not checked. Shopify did not accept the keys. Check that the app is installed on the store and copy both keys again',
  noscope: 'Not checked. The Shopify app is missing read_products or read_publications',
  other: 'Not checked. This link is from a different store than your Shopify keys',
  gone: 'Not checked. Shopify has no product with this link',
  failed: 'Not checked. Shopify did not answer. Try again in a minute',
  notshop: 'Not checked. This link is not a Shopify product page',
  user: 'Not checked. Look in Shopify that the product is on the Facebook & Instagram channel',
};
const bare = (h) => String(h || '').toLowerCase().replace(/^www\./, '');
/** The store and product name inside a Shopify product link, without opening it. */
export function productOf(link) { try { const x = new URL(link), m = x.pathname.match(/\/products\/([^/]+?)(?:\.js)?\/?$/); return m ? { host: x.hostname, handle: decodeURIComponent(m[1]) } : null; } catch { return null; } }
export const shopifyReady = (env) => !!(env('SHOPIFY_STORE') && env('SHOPIFY_CLIENT_ID') && env('SHOPIFY_CLIENT_SECRET'));
let token = null, until = 0;
/** Asks Shopify if a product is on the Facebook & Instagram channel. Read-only. Gives back a key of CHANNEL. */
export async function onChannel({ host, handle }, env, go = fetch) {
  if (!shopifyReady(env)) return 'nokeys'; const shop = env('SHOPIFY_STORE').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) return 'badkeys';
  try {
    if (!token || Date.now() > until) { const r = await go(`https://${shop}/admin/oauth/access_token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env('SHOPIFY_CLIENT_ID').trim(), client_secret: env('SHOPIFY_CLIENT_SECRET').trim() }), signal: AbortSignal.timeout(15000) }); if (!r.ok) return r.status >= 500 ? 'failed' : 'badkeys'; const d = await r.json(); if (!d.access_token) return 'badkeys'; token = d.access_token; until = Date.now() + (d.expires_in - 600) * 1000; }
    const r = await go(`https://${shop}/admin/api/2026-10/graphql.json`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-shopify-access-token': token }, body: JSON.stringify({ query: 'query($h:String!){ shop{ myshopifyDomain primaryDomain{ host } } productByIdentifier(identifier:{handle:$h}){ handle resourcePublicationsV2(first:50){ nodes{ isPublished publication{ catalog{ title } } } } } }', variables: { h: handle } }), signal: AbortSignal.timeout(15000) });
    if (r.status === 401) { token = null; return 'badkeys'; } if (!r.ok) return 'failed'; const d = await r.json(); if (d.errors) return /ACCESS_DENIED|access denied|access scope/i.test(JSON.stringify(d.errors)) ? 'noscope' : 'failed';
    // The same product name can exist in two stores, so the link must belong to the store of the keys.
    if (![d.data.shop.myshopifyDomain, d.data.shop.primaryDomain?.host].map(bare).includes(bare(host))) return 'other'; const p = d.data.productByIdentifier; if (!p) return 'gone';
    return p.resourcePublicationsV2.nodes.some((x) => x.isPublished && /facebook/i.test(x.publication?.catalog?.title || '')) ? 'on' : 'off';
  } catch { return 'failed'; }
}
