// The queue worker. The database timer calls it every minute, only when something is waiting. It works for up to 45 seconds, then stops.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import { workFor } from '../api/store.js';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

Deno.serve(async (req) => {
  // Only the database timer knows this key. It is made at random and kept in the Supabase Vault.
  const ok = await db.rpc('srv_worker_ok', { p_key: req.headers.get('x-worker-key') || '' }); if (req.method !== 'POST' || ok.data !== true) return new Response('Not allowed', { status: 401 });
  const { data } = await db.from('launches').select('user_id').eq('status', 'running'); const users = [...new Set((data || []).map((x) => x.user_id as string))].slice(0, 20);
  const all = Promise.all(users.map(async (user) => {
    try { const { data: step } = await db.rpc('srv_owner', { p_user: user }); return await workFor({ db, user, fallback: step === true ? Deno.env.get('META_TOKEN') || null : null }); } catch (e) { console.error('worker', String((e as Error).message).slice(0, 300)); return 'error'; }
  }));
  // Answer right away, so the timer does not wait. The work goes on in the background.
  (globalThis as any).EdgeRuntime?.waitUntil(all); return new Response(JSON.stringify({ users: users.length }), { headers: { 'content-type': 'application/json' } });
});
