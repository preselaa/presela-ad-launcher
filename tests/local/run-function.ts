// Runs one of our real functions on this computer, with a pretend shop so no real store is opened.
const [name, port] = Deno.args, real = globalThis.fetch, serve = Deno.serve;
const product = (handle: string, price: number, available = true) => ({ title: handle, handle, available, variants: [{ price, compare_at_price: 2995, available }] });
const shop: Record<string, any> = { 'pickup-tool': product('pickup-tool', 995), 'sold-out': product('sold-out', 1495, false), 'off-channel': product('off-channel', 995) };
globalThis.fetch = (async (u: any, init?: any) => {
  const x = new URL(typeof u === 'string' ? u : u.url ?? u.href);
  if (x.hostname === 'shop.example.com') { const m = x.pathname.match(/^\/products\/([^/.]+)(\.js)?$/), p = m && shop[m[1]]; return p ? new Response(m![2] ? JSON.stringify(p) : '<html><title>x</title></html>', { status: 200 }) : new Response('gone', { status: 404 }); }
  if (x.hostname === 'test-store.myshopify.com') { // the shop's own admin, for the sales channel check
    if (x.pathname.endsWith('/access_token')) return new Response('{"access_token":"t","expires_in":86399}'); const h = JSON.parse(init.body).variables.h;
    return new Response(JSON.stringify({ data: { shop: { myshopifyDomain: 'test-store.myshopify.com', primaryDomain: { host: 'shop.example.com' } }, productByIdentifier: shop[h] ? { handle: h, resourcePublicationsV2: { nodes: [{ isPublished: h !== 'off-channel', publication: { catalog: { title: 'Channel Catalog 1 for Facebook & Instagram' } } }] } } : null } }));
  }
  if (x.hostname === 'graph.facebook.com') return real(`${Deno.env.get('SUPABASE_URL')}/test/graph${x.pathname}${x.search}`, init);
  if (x.hostname !== 'localhost' && x.hostname !== '127.0.0.1') throw new Error('The test stack never calls the internet: ' + x.hostname);
  return real(u, init);
}) as typeof fetch;
(Deno as any).resolveDns = async () => ['203.0.113.1'];
(globalThis as any).EdgeRuntime = { waitUntil: (p: Promise<unknown>) => { p.catch(() => {}); } };
(Deno as any).serve = (h: any) => serve({ port: Number(port), hostname: '127.0.0.1', onListen() {} }, h);
await import(`../../supabase/functions/${name}/index.ts`);
