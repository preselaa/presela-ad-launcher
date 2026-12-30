-- Runs the queue worker every minute, only when something is waiting. Needs pg_cron, pg_net and Vault (all free and built in).
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- The worker's own password. Made here at random, kept in the Vault, never shown and never in the code.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'worker_key');

create function public.srv_worker_ok(p_key text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(length(p_key) = 64 and p_key = (select decrypted_secret from vault.decrypted_secrets where name = 'worker_key'), false)
$$;
revoke all on function public.srv_worker_ok(text) from public, anon, authenticated;
grant execute on function public.srv_worker_ok(text) to service_role;

create function private.run_worker() returns void language plpgsql security definer set search_path = '' as $$
declare base text;
begin
  select decrypted_secret into base from vault.decrypted_secrets where name = 'project_url';
  if base is null then return; end if;
  if not exists (select 1 from public.launches l join public.settings s using (user_id) where l.status = 'running' and not s.queue_stopped and (l.next_at is null or l.next_at <= now())) then return; end if;
  perform net.http_post(url := base || '/functions/v1/worker', body := '{}'::jsonb, timeout_milliseconds := 5000,
    headers := jsonb_build_object('content-type', 'application/json', 'x-worker-key', (select decrypted_secret from vault.decrypted_secrets where name = 'worker_key')));
end $$;
revoke all on function private.run_worker() from public, anon, authenticated;
select cron.schedule('ad-launcher-worker', '* * * * *', 'select private.run_worker()');
-- The cron history table grows forever on its own, so keep one week.
select cron.schedule('ad-launcher-tidy', '17 9 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
