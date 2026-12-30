-- Ad Launcher database. Every table belongs to one user, and nothing opens until that user passed the second login step.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- ---------- who may sign up, and who owns the app ----------
create table private.config (
  id int primary key default 1 check (id = 1),
  signup_open boolean not null default false
);
insert into private.config(id) values (1);
-- Owners can flip the signup switch, invite people, and use the META_TOKEN secret.
create table private.owners (email text primary key check (email = lower(email)));
-- starter = settings that are filled in for that person on day one. Kept here, never in the code.
create table private.invites (email text primary key check (email = lower(email)), starter jsonb not null default '{}'::jsonb, created_at timestamptz not null default now());

create function private.guard_signup() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and lower(new.email) is not distinct from lower(old.email) then return new; end if;
  if new.email is null then raise exception 'An email is needed'; end if;
  if (select signup_open from private.config where id = 1) then return new; end if;
  if exists (select 1 from private.invites where email = lower(new.email)) or exists (select 1 from private.owners where email = lower(new.email)) then return new; end if;
  raise exception 'Signup is invite-only right now';
end $$;
create trigger guard_signup before insert or update of email on auth.users for each row execute function private.guard_signup();

-- ---------- second login step ----------
create table private.passes (
  session_id uuid primary key, user_id uuid not null references auth.users on delete cascade,
  method text not null check (method in ('email','app')), passed_at timestamptz not null default now(), expires_at timestamptz not null
);
create index on private.passes(user_id);
create table private.steps (
  user_id uuid primary key references auth.users on delete cascade,
  wrong int not null default 0, locked_until timestamptz, first_done_at timestamptz, trusted_apps uuid[] not null default '{}'
);
create table private.email_codes (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade, session_id uuid not null,
  code_hash text not null, expires_at timestamptz not null, used_at timestamptz, created_at timestamptz not null default now()
);
create index on private.email_codes(user_id, created_at desc);

create function private.session_id() returns uuid language sql stable set search_path = '' as $$ select nullif(auth.jwt() ->> 'session_id', '')::uuid $$;
-- The signed-in user, but only when this exact login passed the second step and is still signed in. Otherwise nothing.
create function private.me() returns uuid language sql stable security definer set search_path = '' as $$
  select p.user_id from private.passes p join auth.sessions s on s.id = p.session_id
  where p.session_id = private.session_id() and p.user_id = auth.uid() and p.expires_at > now()
$$;

-- ---------- tables ----------
create table public.settings (
  user_id uuid primary key references auth.users on delete cascade,
  brand text not null default 'Ad Launcher' check (length(brand) between 1 and 40),
  ad_account_id text check (ad_account_id ~ '^\d{5,25}$'), ad_account_name text,
  page_id text check (page_id ~ '^\d{5,25}$'), page_name text,
  instagram_id text check (instagram_id ~ '^\d{5,25}$'), instagram_name text,
  pixel_id text check (pixel_id ~ '^\d{5,25}$'), pixel_name text,
  currency text not null default 'USD', account_checked_at timestamptz,
  daily_budget_limit numeric not null default 50 check (daily_budget_limit between 1 and 100000),
  daily_ad_limit int not null default 10 check (daily_ad_limit between 1 and 100),
  pace_seconds int not null default 8 check (pace_seconds between 5 and 120),
  points_limit int not null default 60 check (points_limit between 20 and 9000),
  allow_existing boolean not null default false,
  mode text not null default 'practice' check (mode in ('practice','live')),
  first_live_done boolean not null default false,
  queue_stopped boolean not null default false, queue_reason text, fails_in_row int not null default 0,
  copy_rules jsonb not null default '{}'::jsonb,
  concepts text[] not null default '{}', creators text[] not null default '{}',
  name_pattern text not null default '{product} | {format} {number} | {concept} | {creator} | {date}' check (length(name_pattern) between 3 and 200),
  link_tags text not null default 'utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_term={{adset.name}}&utm_content={{ad.name}}' check (length(link_tags) <= 500),
  updated_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 120), link text check (length(link) <= 1000), price numeric check (price >= 0),
  other_prices text not null default '' check (length(other_prices) <= 300),
  copy jsonb not null default '{}'::jsonb, name_pattern text check (length(name_pattern) <= 200),
  on_channel_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.products(user_id);

create table public.presets (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 80), data jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create index on public.presets(user_id);

create table public.drafts (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 120), data jsonb not null default '{}'::jsonb, ad_count int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.drafts(user_id, updated_at desc);

create table public.files (
  id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users on delete cascade,
  path text not null unique, thumb_path text, name text not null check (length(name) between 1 and 300),
  kind text not null check (kind in ('image','video')), mime text not null, size bigint not null check (size > 0),
  width int, height int, seconds numeric, sha256 text,
  meta jsonb not null default '{}'::jsonb, -- ids from Meta, by "mode:account", so a file is never uploaded twice
  cleared_at timestamptz, created_at timestamptz not null default now()
);
create index on public.files(user_id, created_at desc);
create index on public.files(user_id, sha256);

create table public.launches (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  name text not null, mode text not null check (mode in ('practice','live')),
  status text not null default 'running' check (status in ('running','stopped','failed','done')),
  target text not null check (target in ('new_campaign','new_adset','existing_adset')),
  setup jsonb not null, draft jsonb not null default '{}'::jsonb, checks jsonb not null default '[]'::jsonb,
  ad_account_id text not null, campaign_id text, adset_id text, made_campaign boolean not null default false, made_adset boolean not null default false,
  pending text, last_error text, note text, tries int not null default 0, next_at timestamptz, ad_count int not null default 0,
  approved_by uuid not null, approved_at timestamptz not null default now(), created_at timestamptz not null default now(), finished_at timestamptz
);
create index on public.launches(user_id, created_at desc);
create index on public.launches(status) where status = 'running';

create table public.ads (
  id uuid primary key default gen_random_uuid(), launch_id uuid not null references public.launches on delete cascade, user_id uuid not null references auth.users on delete cascade,
  position int not null, name text not null, feed_file uuid references public.files on delete set null, story_file uuid references public.files on delete set null,
  copy jsonb not null, copy_hash text, link text not null,
  status text not null default 'waiting' check (status in ('waiting','uploading','made','checked','failed')),
  pending text, meta jsonb not null default '{}'::jsonb, creative_id text, ad_id text unique,
  last_error text, error_detail text, tries int not null default 0, next_at timestamptz, made_at timestamptz, checked_at timestamptz,
  created_at timestamptz not null default now(), unique (launch_id, position)
);
create index on public.ads(user_id, made_at desc);
create index on public.ads(feed_file);
create index on public.ads(story_file);

create table public.api_log (
  id bigint generated always as identity primary key, user_id uuid not null references auth.users on delete cascade,
  launch_id uuid references public.launches on delete cascade, ad uuid references public.ads on delete cascade,
  mode text not null, action text not null, method text not null, path text not null, ok boolean not null, blocked boolean not null default false,
  http int, points int not null default 0, ms int, error text, created_at timestamptz not null default now()
);
create index on public.api_log(user_id, created_at desc);
create index on public.api_log(launch_id);
create index on public.api_log(ad);

-- What the pretend Meta server "made" in practice mode. Only the engine sees this.
create table public.practice_objects (
  id text primary key, user_id uuid not null references auth.users on delete cascade, kind text not null, parent text, data jsonb not null, created_at timestamptz not null default now()
);
create index on public.practice_objects(user_id, kind, parent);

-- One worker at a time per user.
create table private.leases (user_id uuid primary key references auth.users on delete cascade, holder uuid not null, until timestamptz not null);

create function private.touch() returns trigger language plpgsql set search_path = '' as $$ begin new.updated_at = now(); return new; end $$;
create trigger touch before update on public.settings for each row execute function private.touch();
create trigger touch before update on public.products for each row execute function private.touch();
create trigger touch before update on public.drafts for each row execute function private.touch();

-- Every new account gets its own settings, plus any starter settings saved with the invite.
create function private.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare s jsonb;
begin
  select starter into s from private.invites where email = lower(new.email);
  s := coalesce(s, '{}'::jsonb);
  insert into public.settings(user_id) values (new.id);
  update public.settings set
    brand = coalesce(s ->> 'brand', brand), ad_account_id = s ->> 'ad_account_id', ad_account_name = s ->> 'ad_account_name', page_id = s ->> 'page_id', page_name = s ->> 'page_name',
    instagram_id = s ->> 'instagram_id', instagram_name = s ->> 'instagram_name', pixel_id = s ->> 'pixel_id', pixel_name = s ->> 'pixel_name',
    copy_rules = coalesce(s -> 'copy_rules', copy_rules),
    concepts = coalesce((select array_agg(x) from jsonb_array_elements_text(s -> 'concepts') x), concepts)
  where user_id = new.id;
  return new;
end $$;
create trigger new_user after insert on auth.users for each row execute function private.new_user();

-- ---------- row level security ----------
do $$ declare t text; begin
  foreach t in array array['settings','products','presets','drafts','files','launches','ads','api_log','practice_objects'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
  foreach t in array array['products','presets','drafts'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy mine on public.%I for all to authenticated using (user_id = (select private.me())) with check (user_id = (select private.me()))', t);
  end loop;
  foreach t in array array['settings','files','launches','ads','api_log'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy mine_read on public.%I for select to authenticated using (user_id = (select private.me()))', t);
  end loop;
end $$;
-- The browser can change these columns only. Mode, the existing-campaign lock, the queue and Meta ids belong to the engine.
grant update (brand, daily_budget_limit, daily_ad_limit, pace_seconds, copy_rules, concepts, creators, name_pattern, link_tags) on public.settings to authenticated;
create policy mine_change on public.settings for update to authenticated using (user_id = (select private.me())) with check (user_id = (select private.me()));
grant insert (id, path, thumb_path, name, kind, mime, size, width, height, seconds, sha256) on public.files to authenticated;
grant update (thumb_path, width, height, seconds, sha256) on public.files to authenticated;
create policy mine_add on public.files for insert to authenticated with check (user_id = (select private.me()) and split_part(path, '/', 1) = user_id::text and (thumb_path is null or split_part(thumb_path, '/', 1) = user_id::text));
create policy mine_change on public.files for update to authenticated using (user_id = (select private.me())) with check (user_id = (select private.me()) and (thumb_path is null or split_part(thumb_path, '/', 1) = user_id::text));
do $$ declare t text; begin
  foreach t in array array['config','owners','invites','passes','steps','email_codes','leases'] loop
    execute format('alter table private.%I enable row level security', t);
    execute format('revoke all on private.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ---------- engine-only functions (service key) ----------
create function public.srv_step(p_user uuid, p_session uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s private.steps; em text;
begin
  insert into private.steps(user_id) values (p_user) on conflict do nothing;
  select * into s from private.steps where user_id = p_user;
  select lower(email) into em from auth.users where id = p_user and email_confirmed_at is not null;
  return jsonb_build_object(
    'passed', exists(select 1 from private.passes p join auth.sessions x on x.id = p.session_id where p.session_id = p_session and p.user_id = p_user and p.expires_at > now()),
    'first', s.first_done_at is null, 'apps', to_jsonb(s.trusted_apps), 'confirmed', em is not null,
    'locked_until', case when s.locked_until > now() then s.locked_until end,
    'owner', exists(select 1 from private.owners where email = em));
end $$;

create function public.srv_new_code(p_user uuid, p_session uuid, p_hash text) returns text language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('code' || p_user::text));
  if exists(select 1 from private.steps where user_id = p_user and locked_until > now()) then return 'locked'; end if;
  if exists(select 1 from private.email_codes where user_id = p_user and created_at > now() - interval '30 seconds') then return 'soon'; end if;
  if (select count(*) from private.email_codes where user_id = p_user and created_at > now() - interval '1 hour') >= 6 then return 'many'; end if;
  update private.email_codes set used_at = now() where user_id = p_user and used_at is null; -- only the newest code works
  delete from private.email_codes where user_id = p_user and created_at < now() - interval '1 day';
  insert into private.email_codes(user_id, session_id, code_hash, expires_at) values (p_user, p_session, p_hash, now() + interval '10 minutes');
  return 'ok';
end $$;

create function private.give_pass(p_user uuid, p_session uuid, p_method text) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from private.passes where user_id = p_user and expires_at < now();
  insert into private.passes(session_id, user_id, method, expires_at) values (p_session, p_user, p_method, now() + interval '24 hours')
    on conflict (session_id) do update set method = excluded.method, passed_at = now(), expires_at = excluded.expires_at where private.passes.user_id = excluded.user_id;
  update private.steps set wrong = 0, locked_until = null, first_done_at = coalesce(first_done_at, now()) where user_id = p_user;
end $$;

create function public.srv_try_code(p_user uuid, p_session uuid, p_hash text) returns text language plpgsql security definer set search_path = '' as $$
declare c private.email_codes; s private.steps;
begin
  perform pg_advisory_xact_lock(hashtext('code' || p_user::text));
  insert into private.steps(user_id) values (p_user) on conflict do nothing;
  select * into s from private.steps where user_id = p_user for update;
  if s.locked_until > now() then return 'locked'; end if;
  select * into c from private.email_codes where user_id = p_user and session_id = p_session and used_at is null order by created_at desc limit 1;
  if c.id is null or c.expires_at < now() then return 'expired'; end if;
  if c.code_hash <> p_hash then
    if s.wrong + 1 >= 5 then
      update private.steps set wrong = 0, locked_until = now() + interval '15 minutes' where user_id = p_user;
      update private.email_codes set used_at = now() where user_id = p_user and used_at is null;
      return 'locked';
    end if;
    update private.steps set wrong = wrong + 1 where user_id = p_user;
    return 'wrong';
  end if;
  update private.email_codes set used_at = now() where id = c.id;
  perform private.give_pass(p_user, p_session, 'email');
  return 'ok';
end $$;

-- An authenticator app counts only if it was added during the very first setup, or by someone who had already passed.
create function public.srv_pass_app(p_user uuid, p_session uuid, p_apps uuid[]) returns text language plpgsql security definer set search_path = '' as $$
declare s private.steps;
begin
  insert into private.steps(user_id) values (p_user) on conflict do nothing;
  select * into s from private.steps where user_id = p_user for update;
  if coalesce(array_length(p_apps, 1), 0) = 0 then return 'none'; end if;
  if not (p_apps <@ s.trusted_apps) then
    if s.first_done_at is not null then return 'unknown'; end if;
    update private.steps set trusted_apps = p_apps where user_id = p_user;
  end if;
  perform private.give_pass(p_user, p_session, 'app');
  return 'ok';
end $$;
create function public.srv_trust_apps(p_user uuid, p_apps uuid[]) returns void language sql security definer set search_path = '' as $$ update private.steps set trusted_apps = p_apps where user_id = p_user $$;

create function public.srv_admin(p_do text, p_email text default null, p_open boolean default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_do = 'open' then update private.config set signup_open = p_open where id = 1;
  elsif p_do = 'invite' then insert into private.invites(email) values (lower(trim(p_email))) on conflict do nothing;
  elsif p_do = 'uninvite' then delete from private.invites i where i.email = lower(trim(p_email)) and not exists(select 1 from private.owners o where o.email = i.email);
  end if;
  return jsonb_build_object('signup_open', (select signup_open from private.config where id = 1),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('email', i.email, 'joined', exists(select 1 from auth.users u where lower(u.email) = i.email)) order by i.created_at) from private.invites i), '[]'::jsonb));
end $$;

create function public.srv_owner(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from auth.users u join private.owners o on o.email = lower(u.email) where u.id = p_user and u.email_confirmed_at is not null)
$$;
create function public.srv_lease(p_user uuid, p_holder uuid, p_seconds int) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  insert into private.leases(user_id, holder, until) values (p_user, p_holder, now() + make_interval(secs => p_seconds))
    on conflict (user_id) do update set holder = excluded.holder, until = excluded.until where private.leases.until < now() or private.leases.holder = excluded.holder;
  return found;
end $$;
create function public.srv_unlease(p_user uuid, p_holder uuid) returns void language sql security definer set search_path = '' as $$ delete from private.leases where user_id = p_user and holder = p_holder $$;

-- Saves a launch and all its ads together, or nothing at all.
create function public.srv_make_launch(p_launch jsonb, p_ads jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare l uuid; u uuid := (p_launch ->> 'user_id')::uuid;
begin
  if jsonb_array_length(p_ads) not between 1 and 100 then raise exception 'A launch holds 1 to 100 ads'; end if;
  perform pg_advisory_xact_lock(hashtext('launch' || u::text));
  -- A double click must not launch twice.
  select id into l from public.launches where user_id = u and setup ->> 'click_id' = p_launch -> 'setup' ->> 'click_id';
  if l is not null then return l; end if;
  insert into public.launches(user_id, name, mode, target, setup, draft, checks, ad_account_id, campaign_id, adset_id, ad_count, approved_by)
    values (u, p_launch ->> 'name', p_launch ->> 'mode', p_launch ->> 'target', p_launch -> 'setup', p_launch -> 'draft', p_launch -> 'checks', p_launch ->> 'ad_account_id', p_launch ->> 'campaign_id', p_launch ->> 'adset_id', jsonb_array_length(p_ads), u)
    returning id into l;
  insert into public.ads(launch_id, user_id, position, name, feed_file, story_file, copy, copy_hash, link)
    select l, u, (a.n)::int, a.x ->> 'name', (select f.id from public.files f where f.id = (a.x ->> 'feed_file')::uuid and f.user_id = u), (select f.id from public.files f where f.id = (a.x ->> 'story_file')::uuid and f.user_id = u), a.x -> 'copy', a.x ->> 'copy_hash', a.x ->> 'link'
    from jsonb_array_elements(p_ads) with ordinality a(x, n);
  return l;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('private') or (n.nspname = 'public' and p.proname like 'srv\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'srv\_%' loop
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
grant execute on function private.me(), private.session_id() to authenticated;
grant usage on schema private to supabase_auth_admin;

-- ---------- private file storage: each user has their own folder ----------
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('creatives', 'creatives', false, 52428800, array['image/jpeg','image/png','video/mp4','video/quicktime']);
create policy creatives_read on storage.objects for select to authenticated using (bucket_id = 'creatives' and split_part(name, '/', 1) = (select private.me())::text);
create policy creatives_add on storage.objects for insert to authenticated with check (bucket_id = 'creatives' and split_part(name, '/', 1) = (select private.me())::text);
