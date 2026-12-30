-- More choices for each launch, more kinds of ads, and setup that people can finish on their own.
alter table public.settings
  add column enh_on text[] not null default '{}' check (cardinality(enh_on) <= 40),
  add column dsa_beneficiary text check (length(dsa_beneficiary) <= 100),
  add column dsa_payor text check (length(dsa_payor) <= 100),
  add column guide_done text[] not null default '{}' check (cardinality(guide_done) <= 40),
  add column default_preset uuid references public.presets on delete set null;
create index on public.settings(default_preset);
grant update (enh_on, dsa_beneficiary, dsa_payor, guide_done, default_preset) on public.settings to authenticated;
alter table public.accounts add column dsa_beneficiary text, add column dsa_payor text;

-- Every ad set of a launch: [{ n, name, id, placed }]. Old launches keep an empty list and use adset_id.
alter table public.launches add column sets jsonb not null default '[]'::jsonb;
-- set_no = which of those ad sets. cards = a carousel. post_id = a post that is already up.
alter table public.ads add column set_no int not null default 1, add column cards jsonb, add column post_id text check (post_id ~ '^\d{5,25}_\d{5,25}$');
-- The user's own cover picture for a video.
alter table public.files add column cover_id uuid references public.files on delete set null;
create index on public.files(cover_id);
grant update (cover_id) on public.files to authenticated;

-- The names the EU asks for belong to an ad account, so they switch with it.
create or replace function private.sync_account() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.account_id is null then
    if new.ad_account_id is null then return new; end if;
    insert into public.accounts(user_id, label) values (new.user_id, left(coalesce(nullif(new.ad_account_name, ''), 'My ad account'), 60)) returning id into new.account_id;
  end if;
  update public.accounts set ad_account_id = new.ad_account_id, ad_account_name = new.ad_account_name, page_id = new.page_id, page_name = new.page_name,
    instagram_id = new.instagram_id, instagram_name = new.instagram_name, pixel_id = new.pixel_id, pixel_name = new.pixel_name,
    currency = new.currency, timezone = new.timezone, account_checked_at = new.account_checked_at, mode = new.mode,
    dsa_beneficiary = new.dsa_beneficiary, dsa_payor = new.dsa_payor
  where id = new.account_id and user_id = new.user_id;
  return new;
end $$;
create or replace function public.srv_use_account(p_user uuid, p_account uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.settings s set account_id = a.id, ad_account_id = a.ad_account_id, ad_account_name = a.ad_account_name, page_id = a.page_id, page_name = a.page_name,
    instagram_id = a.instagram_id, instagram_name = a.instagram_name, pixel_id = a.pixel_id, pixel_name = a.pixel_name,
    currency = a.currency, timezone = a.timezone, account_checked_at = a.account_checked_at, mode = a.mode,
    dsa_beneficiary = a.dsa_beneficiary, dsa_payor = a.dsa_payor
  from public.accounts a where s.user_id = p_user and a.id = p_account and a.user_id = p_user;
  return found;
end $$;

create or replace function public.srv_make_launch(p_launch jsonb, p_ads jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare l uuid; u uuid := (p_launch ->> 'user_id')::uuid;
begin
  if jsonb_array_length(p_ads) not between 1 and 100 then raise exception 'A launch holds 1 to 100 ads'; end if;
  perform pg_advisory_xact_lock(hashtext('launch' || u::text));
  -- A double click must not launch twice.
  select id into l from public.launches where user_id = u and setup ->> 'click_id' = p_launch -> 'setup' ->> 'click_id';
  if l is not null then return l; end if;
  insert into public.launches(user_id, name, mode, target, setup, draft, checks, ad_account_id, campaign_id, adset_id, sets, ad_count, approved_by)
    values (u, p_launch ->> 'name', p_launch ->> 'mode', p_launch ->> 'target', p_launch -> 'setup', p_launch -> 'draft', p_launch -> 'checks', p_launch ->> 'ad_account_id', p_launch ->> 'campaign_id', p_launch ->> 'adset_id', coalesce(p_launch -> 'sets', '[]'::jsonb), jsonb_array_length(p_ads), u)
    returning id into l;
  insert into public.ads(launch_id, user_id, position, name, feed_file, story_file, copy, copy_hash, link, set_no, cards, post_id)
    select l, u, (a.n)::int, a.x ->> 'name', (select f.id from public.files f where f.id = (a.x ->> 'feed_file')::uuid and f.user_id = u), (select f.id from public.files f where f.id = (a.x ->> 'story_file')::uuid and f.user_id = u), a.x -> 'copy', a.x ->> 'copy_hash', a.x ->> 'link',
      coalesce((a.x ->> 'set_no')::int, 1), nullif(a.x -> 'cards', 'null'::jsonb), a.x ->> 'post_id'
    from jsonb_array_elements(p_ads) with ordinality a(x, n);
  return l;
end $$;

-- ---------- people ----------
-- "Joined" now means they opened their link and have a login. An invite link alone already makes an empty account.
create or replace function public.srv_admin(p_do text, p_email text default null, p_open boolean default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_do = 'open' then update private.config set signup_open = p_open where id = 1;
  elsif p_do = 'invite' then insert into private.invites(email) values (lower(trim(p_email))) on conflict do nothing;
  elsif p_do = 'uninvite' then delete from private.invites i where i.email = lower(trim(p_email)) and not exists(select 1 from private.owners o where o.email = i.email);
  end if;
  return jsonb_build_object('signup_open', (select signup_open from private.config where id = 1),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('email', i.email, 'joined', exists(select 1 from auth.users u where lower(u.email) = i.email and u.email_confirmed_at is not null)) order by i.created_at) from private.invites i), '[]'::jsonb));
end $$;
-- The owner can help someone who is stuck. The engine checks that the caller is the owner before it asks.
create function public.srv_person(p_email text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', u.id, 'confirmed', u.email_confirmed_at is not null, 'owner', exists(select 1 from private.owners o where o.email = lower(u.email))) from auth.users u where lower(u.email) = lower(trim(p_email))
$$;
-- For someone who lost the phone with their authenticator app. They set up the second step again at their next login.
create function public.srv_fresh_step(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from private.passes where user_id = p_user;
  update private.steps set trusted_apps = '{}', first_done_at = null, wrong = 0, locked_until = null where user_id = p_user;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('srv_person','srv_fresh_step') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
