-- More than one ad account per user. "settings" always holds the account in use. "accounts" remembers all of them.
create table public.accounts (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  label text not null check (length(label) between 1 and 60),
  ad_account_id text, ad_account_name text, page_id text, page_name text, instagram_id text, instagram_name text, pixel_id text, pixel_name text,
  currency text not null default 'USD', account_checked_at timestamptz, mode text not null default 'practice' check (mode in ('practice','live')),
  has_token boolean not null default false, created_at timestamptz not null default now()
);
create unique index accounts_one_each on public.accounts(user_id, ad_account_id);
alter table public.accounts enable row level security;
revoke all on public.accounts from anon, authenticated;
grant all on public.accounts to service_role;
grant select on public.accounts to authenticated;
create policy mine_read on public.accounts for select to authenticated using (user_id = (select private.me()));

alter table public.settings add column account_id uuid references public.accounts;
create index on public.settings(account_id);

-- Every change to the account in use is copied to its saved row, so switching back brings everything back.
create function private.sync_account() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.account_id is null then
    if new.ad_account_id is null then return new; end if;
    insert into public.accounts(user_id, label) values (new.user_id, left(coalesce(nullif(new.ad_account_name, ''), 'My ad account'), 60)) returning id into new.account_id;
  end if;
  update public.accounts set ad_account_id = new.ad_account_id, ad_account_name = new.ad_account_name, page_id = new.page_id, page_name = new.page_name,
    instagram_id = new.instagram_id, instagram_name = new.instagram_name, pixel_id = new.pixel_id, pixel_name = new.pixel_name,
    currency = new.currency, account_checked_at = new.account_checked_at, mode = new.mode
  where id = new.account_id and user_id = new.user_id;
  return new;
end $$;
create trigger sync_account before update on public.settings for each row execute function private.sync_account();
-- People who already typed their numbers get their first saved account now.
update public.settings set account_id = account_id where ad_account_id is not null;

-- Each account can have its own Facebook key. It is kept encrypted in the Vault and never sent to the browser.
create function private.drop_key() returns trigger language plpgsql security definer set search_path = '' as $$
begin delete from vault.secrets where name = 'meta_token:' || old.id::text; return old; end $$;
create trigger drop_key after delete on public.accounts for each row execute function private.drop_key();

create function public.srv_save_token(p_user uuid, p_account uuid, p_token text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.accounts where id = p_account and user_id = p_user for update;
  if not found then return false; end if;
  delete from vault.secrets where name = 'meta_token:' || p_account::text;
  if p_token is not null then perform vault.create_secret(p_token, 'meta_token:' || p_account::text); end if;
  update public.accounts set has_token = p_token is not null where id = p_account;
  return true;
end $$;
create function public.srv_token(p_user uuid, p_account uuid) returns text language sql stable security definer set search_path = '' as $$
  select s.decrypted_secret from vault.decrypted_secrets s join public.accounts a on s.name = 'meta_token:' || a.id::text where a.id = p_account and a.user_id = p_user
$$;
create function public.srv_use_account(p_user uuid, p_account uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.settings s set account_id = a.id, ad_account_id = a.ad_account_id, ad_account_name = a.ad_account_name, page_id = a.page_id, page_name = a.page_name,
    instagram_id = a.instagram_id, instagram_name = a.instagram_name, pixel_id = a.pixel_id, pixel_name = a.pixel_name,
    currency = a.currency, account_checked_at = a.account_checked_at, mode = a.mode
  from public.accounts a where s.user_id = p_user and a.id = p_account and a.user_id = p_user;
  return found;
end $$;
create function public.srv_new_account(p_user uuid, p_label text) returns uuid language plpgsql security definer set search_path = '' as $$
declare i uuid;
begin
  if (select count(*) from public.accounts where user_id = p_user) >= 25 then raise exception 'Too many accounts'; end if;
  insert into public.accounts(user_id, label) values (p_user, p_label) returning id into i;
  perform public.srv_use_account(p_user, i);
  return i;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, n.nspname s from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'private' and p.proname in ('sync_account','drop_key')) or (n.nspname = 'public' and p.proname in ('srv_save_token','srv_token','srv_use_account','srv_new_account')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.s = 'public' then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $$;
