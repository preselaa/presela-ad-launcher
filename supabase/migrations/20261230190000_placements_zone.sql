-- 1. Which placements are off. Each user changes their own in Settings. The engine sends it with every new ad set.
-- 2. The ad account's time zone, read from Meta, so a start time means the same here as in Ads Manager.
alter table public.settings
  add column placements_off text[] not null default array['facebook:marketplace','facebook:instream_video','facebook:facebook_reels_overlay','threads:threads_stream','audience_network:classic','audience_network:rewarded_video'] check (cardinality(placements_off) <= 30),
  add column timezone text check (length(timezone) <= 60);
alter table public.accounts add column timezone text;
grant update (placements_off) on public.settings to authenticated;

create or replace function private.sync_account() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.account_id is null then
    if new.ad_account_id is null then return new; end if;
    insert into public.accounts(user_id, label) values (new.user_id, left(coalesce(nullif(new.ad_account_name, ''), 'My ad account'), 60)) returning id into new.account_id;
  end if;
  update public.accounts set ad_account_id = new.ad_account_id, ad_account_name = new.ad_account_name, page_id = new.page_id, page_name = new.page_name,
    instagram_id = new.instagram_id, instagram_name = new.instagram_name, pixel_id = new.pixel_id, pixel_name = new.pixel_name,
    currency = new.currency, timezone = new.timezone, account_checked_at = new.account_checked_at, mode = new.mode
  where id = new.account_id and user_id = new.user_id;
  return new;
end $$;
create or replace function public.srv_use_account(p_user uuid, p_account uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.settings s set account_id = a.id, ad_account_id = a.ad_account_id, ad_account_name = a.ad_account_name, page_id = a.page_id, page_name = a.page_name,
    instagram_id = a.instagram_id, instagram_name = a.instagram_name, pixel_id = a.pixel_id, pixel_name = a.pixel_name,
    currency = a.currency, timezone = a.timezone, account_checked_at = a.account_checked_at, mode = a.mode
  from public.accounts a where s.user_id = p_user and a.id = p_account and a.user_id = p_user;
  return found;
end $$;
