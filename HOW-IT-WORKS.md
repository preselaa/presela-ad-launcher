# Ad Launcher: how everything works

For another AI or developer. It describes the real code as of December 30, 2026. The repo is public: no keys, account numbers or emails belong in it.

## 1. What it is

A web app that launches up to 100 Facebook ads at once from a folder of images and videos. The owner sells physical products, can't code, and turns ads on himself in Ads Manager. The app only makes things, always paused.

## 2. The parts

| Part | Where | Job |
|---|---|---|
| Screen | `index.html`, `web/`, on GitHub Pages (branch `gh-pages`) | Plain JavaScript, no build step |
| Engine | `supabase/functions/api/`, Edge Function `api` | Login step two, checks, launches, all calls to Meta |
| Worker | `supabase/functions/worker/`, Edge Function `worker` | Moves the queue. The database timer calls it every minute when something waits |
| Database, login, files | Supabase project `yrpyqzilbxrxibobupqh` | Postgres, Auth, private bucket `creatives` |

```
Browser --> its own rows (row level security: right user AND second step passed)
        --> files straight into storage
        --> POST {action, ...} --> api --> guard() in meta.js --> Meta, or the pretend Meta
pg_cron, every minute --> worker --> queue.js --> guard() in meta.js --> Meta, or the pretend Meta
```

## 3. Rules another AI must follow

1. **Never add a way to edit, pause, turn on or delete anything in Meta.** `meta.js` is the only file that talks to Meta, and `guard()` checks every call. Keep it that way.
2. Everything that can run is created with `status: 'PAUSED'`.
3. Never put a key, account number or email in this repo, a log or a chat. Keys are typed by the owner on Supabase's page.
4. Test with the pretend Meta server. Real mode is only for the owner to turn on.
5. Store names, prices, ids and copy rules are settings of a user, never code.
6. Run the tests before every push.
7. Keep words simple. The owner does not read tech talk.
8. Don't touch the Product Tester's project or repo, the store or its theme.

## 4. Files

**Engine** (`supabase/functions/api/`)
- `index.ts`: login check and every action.
- `meta.js`: the lock and the Meta client. `CREATE` lists what may be made and which fields may be sent. `READ` lists the reads.
- `queue.js`: the queue, one small step at a time. No network and no database in it, only the `store` and `connect` it is given.
- `store.js`: the database side of the queue, and `connectFor()`, which picks real or pretend Meta.
- `payloads.js`: builds the campaign, ad set, creative and ad.
- `options.js`: every choice for a launch (bidding, events, audience, split, buttons), `cleanSetup()` that cleans what the screen sends, `planSets()` that decides which ad set each ad goes into, and `readPost()`. The screen uses it too, so both sides always agree.
- `results.js`: what the Results page asks Meta, and how the answer becomes rows. A sale has several names in Meta's answer. Only one is counted.
- `enhancements.js`: every Meta enhancement, and `readBack()`.
- `placements.js`: every placement, which are off by default, what is sent, and `stillOn()` for the read-back. The screen uses it too.
- `errors.js`: turns Meta errors into plain words and decides what stops the queue.
- `fake-meta.js`: the pretend Meta server, for practice mode and tests.
- `checks.js`: the red and yellow checks. The engine gathers facts, this file judges them.
- `names.js`: file pairing, ad names, pasted spreadsheets. The screen uses it too.
- `shop.js`: reads the product page (Shopify's `/products/x.js`, or JSON-LD on other sites). Refuses private addresses.
- `drive.js`: Google Drive folders shared by link.
- `mail.js`: sends login codes, invites and the test email through Resend. `mailFor()` says if emails can reach a person: without `MAIL_FROM` only the owner.

**Screen** (`web/`): `app.js` (the frame, the batch, launches, settings), `choices.js` (audience, budget and bidding in box 2, and the boxes you search in), `ads.js` (carousels, ads you already have, covers, the drawing of an ad), `results.js`, `people.js`, `guide.js` (the words of the setup guide), `files.js` (sizes, previews, fingerprints), `when.js` (the start date and time box, and time zones), `style.css`, `config.js` (public address and key), `supabase.js` (library copy).

**Other**: `supabase/migrations/`, `tests/`.

**The launch page, top to bottom:** 1 upload (one slim row once there are files), 2 names, link and budget (`drawDest()`), 3 the ads, 4 text for every ad (`drawBase()`). The bar at the bottom always shows campaign, ad set and budget (`goesHtml()`), and popups sit just above it (`placeToast()`). Every box in an ad has its own label. The ad table changes shape with its own width (`@container ads`), not the window's. On phones an ad is closed until "Edit text" is pressed.

**The link.** `base.link` in box 2 is the one link for all ads. A row only keeps its own `link` when it is different (`oneLink()`). `linkState()` shows what is missing, and Launch Ads does not open without a link on every ad. Bulk Edit changes the one link when no ads are ticked, and only the ticked ads when some are.

**Kinds of rows.** A row is one of: feed and story files, `cards` (a carousel, 2 to 10), or `post` (an ad that already exists, as `page_post`). `rowFiles()` gives all files of any kind. A post row has no text or link of its own.

**Ad sets.** `setup.split` is `one`, `each` or `groups`. `planSets()` runs on the screen for the map and in `gather()` for the launch. `launches.sets` holds `[{ n, name, id, placed }]`, and `ads.set_no` says which one an ad is in. Old launches have an empty list and use `adset_id`. Always go through `setsOf()`.

**First visit.** `isNew()` shows a welcome page once. The setup guide ticks what the app can see, and saves what only the person can know in `settings.guide_done`.

**Start and end time.** `startBox()` draws both. `setup.start_time` is the wall clock in the ad account's time zone (`2026-12-31T04:00`). `payload()` turns it into a real moment with `toIso()`. The zone is `settings.timezone`, read from Meta by `connection` or once by the action `zone`. Without it the computer's zone is used. On a touch screen the box is the phone's own date and time picker.

**Placements.** `settings.placements_off` lists what is off. `setup.who` keeps it for a running launch.

**Sales channel.** `onChannel()` in `shop.js` asks Shopify for the product in the link and gives back `on`, `off` or why it could not check. `off` stops a launch, the rest is a warning. `products.on_channel_at` is an old tick box and is not used anymore.

**Names.** `batchNames()` in `names.js`. Without a product it uses the file name, and leaves the number out if the file name already ends in one, unless two ads would get the same name.

## 5. Accounts

- Signup is invite-only. The trigger `private.guard_signup` checks `private.config`, `private.invites` and `private.owners`. The owner opens it in Settings > People.
- `private.invites.starter` holds settings that fill in when that person signs up.
- After the password, `srv_step` says if this login (`session_id` in the token) has passed the second step. `private.passes` holds that for 24 hours.
- `private.me()` gives back the user only when the second step was passed and the login still exists. Every table and file rule uses it, so the check runs on every request, not only on the login page.
- Email code: 6 digits, only an HMAC is saved, 10 minutes, works once, tied to one login. 5 wrong tries lock it for 15 minutes.
- Authenticator app: Supabase's own TOTP. It only counts if its id is in `private.steps.trusted_apps`. Apps added with just a password are removed at the next email code.
- `private.owners` marks who may use `META_TOKEN`, flip signup and help other people.
- **Invite links need no email.** `admin` with `do: 'link'` makes a one-time token (`invite` for someone new, `recovery` for a new password). The page puts it in `#invite=` or `#reset=`. Opening the link does nothing, because chat apps open links to show a preview. The button uses it up. The person then sets a password and an authenticator app.
- The owner can also reset a lost second step (`fresh_step`) and remove a person (`remove`, which runs `erase()`). People can delete their own account (`delete_me`). Owners can't be removed here.

**Ad accounts and keys.** `accounts` remembers every ad account a user set up. `settings` always holds the one in use, and the trigger `private.sync_account` copies every change back to its row. `srv_use_account` switches. Each account can have its own Facebook key, kept in the Supabase Vault as `meta_token:<account id>`. `key_save` tests it with Meta first. `keyFor()` in `store.js` picks the account's own key, or `META_TOKEN` for the owner. A key never goes to the browser or a log.

## 6. Tables

| Table | Holds | Browser can |
|---|---|---|
| `settings` | The ad account in use, limits, pace, mode, queue state, copy rules, name pattern, enhancements that are on, EU names, guide ticks, the usual template | Read, change some columns (also `placements_off`, `enh_on`, `dsa_beneficiary`, `dsa_payor`, `guide_done`, `default_preset`) |
| `accounts` | Every saved ad account: ids, mode, last good test, if it has a key | Read |
| `products`, `presets`, `drafts` | Saved products, templates, unfinished batches | Everything |
| `files` | Images and videos, with their Meta ids by `mode:account`. `cover_id` is the user's own cover for a video | Add, read, change the cover |
| `launches`, `ads` | Every launch, who approved it, each ad's state | Read |
| `api_log` | Every call to Meta, refused ones too, never the token | Read |
| `practice_objects` | What the pretend Meta "made" | Nothing |

`mode`, `allow_existing`, the queue columns and all Meta ids can only be changed by the engine.

**Practice without an account.** `withPretend()` in `store.js` fills in a pretend ad account, Page, Instagram and pixel when a user has none. Only in practice mode, and never saved in `settings`.

**Reading with a key.** `find`, `my_ads`, `ad_post` and `results` only read. With a saved key they use the real account, even in practice mode (`reader()`). Without one they use the pretend Meta. Pretend picks have “(practice)” in their name, and `checks.js` refuses those in real mode.

## 7. A launch, step by step

1. The screen sends the batch to `check`. `gather()` cleans it, `judge()` opens each product link, reads real file sizes from storage, and runs `checks.js`.
2. `launch` runs all of it again. Any red item refuses the launch. `click_id` makes a double click one launch.
3. `srv_make_launch` saves the launch and its ads together. `setup.who` keeps the Page, Instagram, pixel, currency, tags and account it was approved with. The queue uses those, never the account that is open on the screen now.
4. `queue.js` makes the campaign, then each ad set, then for each ad: upload, creative, ad, read back. Each id is saved right away.
5. A new ad set is read back once (`placeStep()`). `setup.placed` is `ok`, `left_on` (names in `setup.left_on`) or `unsure`, and the launch page shows a warning for the last two.
6. The read-back of each ad must show `PAUSED` and no enhancement as `OPT_IN`. If not, the ad is red. An ad that is not paused also stops the whole queue.

**No doubles.** Before making a campaign, ad set, video or ad, `pending` is saved. If the answer gets lost or the worker dies, the next try sees `pending` and looks in Meta first. An ad is found by its creative, which no other ad uses. If you change this, keep `pending` when the error is on our side.

**When the queue stops for everyone:** rate limit, permission or token error, account restriction, app in Development mode, an ad that is not paused, or three failures in a row. `settings.queue_stopped` holds it until the owner presses Resume.

**Speed.** Reads cost 1 point and writes 3. Real mode stays under 85% of `points_limit` (60) in 5 minutes, waits `pace_seconds` between writes, and stops at `daily_ad_limit` in 24 hours. Practice mode has none of these. If Meta gives the app Full access, raise `points_limit` in the database.

**One worker per user.** `srv_lease` makes sure of it.

## 8. What is sent to Meta (v27.0)

- Campaign: `OUTCOME_SALES`, daily or lifetime budget, on the campaign or the ad set. Lowest cost, or a cost cap, bid cap or minimum ROAS. The amount goes on the ad set (`bid_amount`, or `bid_constraints.roas_average_floor` times 10,000).
- With nothing changed, a launch sends exactly what it sent before these choices existed. A test holds that.
- A picked state, city or zip replaces its whole country, because Meta refuses both together.
- `advantage_audience: 1` only takes a lowest age of 18 to 25 and no highest age. Narrower ages go in `age_range`.
- EU countries need `dsa_beneficiary` and `dsa_payor`. A check asks for them first.
- Carousel: `link_data.child_attachments`, with `multi_share_optimized` and `multi_share_end_card` off. An ad that already exists: only `object_story_id`, tags and enhancements. A cover: `image_hash`, or `thumbnail_hash` on a pair, never together with Meta's own picture.
- Ad set: purchases on the pixel, countries and ages, `advantage_audience: 0`, and the placements that are on (`placementSpec()`). With nothing off, no list. An ad set that already exists is never changed. `placement_soft_opt_out` is not sent, so Meta's "5% on excluded placements" stays off, which is its default for apps.
- One file and one text: a plain ad. More texts: `asset_feed_spec` with `DEGREES_OF_FREEDOM`. Feed and story files: `PLACEMENT` with two rules. The first sends the tall file to the stories and reels that are on (`tallSpec()`), the second has no limits and covers the rest.
- Every feature in `enhancements.js` is sent as `OPT_OUT`, except the ones the user switched on in Enhancements (`enh_on`). The read-back only complains about ones the user did not ask for. The list also sends plus `contextual_multi_ads` and empty `audios` for images. From v27.0, Meta may turn on `product_extensions` if it is left out, so the read-back warns when Meta does not confirm it.
- Tracking tags go in `url_tags`.

**Not proven on the real Meta yet.** Nothing was sent to a real ad account while building. Look here first if the first real ad fails:
- `asset_feed_spec: { audios: [] }` on a plain image ad (last line of `creative()` in `payloads.js`).
- A feature name Meta no longer knows (`enhancements.js`). The error names it. Remove it there.
- Several texts that share one label on a feed and story pair. Meta's page does not say if that is allowed. It does say only one description is.
- **The placement list on a sales ad set.** Meta is removing this choice from sales campaigns, one ad account at a time, and has not said what its API does then. The read-back shows it. If Meta refuses it, turn every placement on in Settings and launch again.
- The empty second placement rule, and `facebook_reels` in the first one.
- Everything added on the evening of December 30, 2026: bidding, lifetime budgets, audiences, several ad sets, carousels, covers, old posts (also `instagram_user_id` next to `object_story_id`), EU names, and the shown link. They follow Meta's pages and the pretend Meta checks the same rules, but no real ad was made with them.
- Whether `promote_pages`, `connected_instagram_accounts` (plus the Page's `instagram_business_account`) and `adspixels` show the right things for the system user.

## 9. Secrets (Supabase > Edge Functions > Secrets)

| Name | For |
|---|---|
| `RESEND_API_KEY`, optional `MAIL_FROM` | Login codes |
| `META_TOKEN` | The owner's ad account |
| `SHOPIFY_STORE`, `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | The sales channel check, for the owner's own store. Read-only, needs `read_products` and `read_publications` |
| `GOOGLE_API_KEY` | Optional: official Drive API |

The database Vault holds `project_url` and `worker_key`. The key is random, made by the migration, and only the timer and the worker use it.

## 10. Tests

- `npm test`: 98 tests with no setup. The lock, 100 ads, lost answers, stop rules, checks, names, links, placements, and the date and time box.
- `tests/local/`: a small stand-in for Supabase on a plain Postgres, running the real migration and the real functions.
  - `node tests/local/stack.mjs` needs Postgres (`PGURL`), Deno (`DENO`), and the npm packages `pg` and `@supabase/supabase-js` (`PG_FROM` points at a package.json that has them).
  - `node --test tests/local/engine.test.mjs`: 34 tests of accounts, privacy, launches, invites, removing people, and real mode against a pretend graph.facebook.com with two ad accounts. Start the stack fresh each time.
  - `python3 tests/local/screen_test.py <media folder> <screenshot folder>`: clicks through the whole app with Playwright, desktop and phone.
  - `python3 tests/local/new_test.py <media folder> <screenshot folder>`: a brand-new person, from an invite link to real mode, and every newer feature. Start the stack with `NO_FROM=1`, which is how the live app is set up.
- In practice mode, words in an ad name cause faults: `[fail once]`, `[fail]`, `[stuck]` (an enhancement stays on), `[reject]`. In an ad set name: `[keeps placements]` (Meta ignores the list), `[no placements]` (Meta refuses it).

## 11. Putting changes live

1. Raise `VERSION` in `web/app.js` and the number in `web/version.json` together. Open pages see the new number within 5 minutes and show a “Get the new version” button. Without it, people keep an old page for a while.
2. Run the tests, commit, then `git push origin main main:gh-pages`. The page updates in about a minute. When the database or the engine changed too, do those first.
3. If anything in `supabase/functions/` changed, deploy both functions again. Each live function is one line that imports its `index.ts` from this repo, locked to a commit. Put the new commit id in it. `api` has `verify_jwt` on. `worker` has it off, because it checks its own key.
4. New database changes go in a new file in `supabase/migrations/`. Never change an old one. The two first ones were run in Supabase by a small loader that read them from this repo and checked their fingerprint.

## 12. Not built yet

- Facebook login button for other users. Today everyone makes their own Meta app and pastes their own key.
- TikTok and Snapchat. `ads` and `queue.js` can carry them, but `meta.js` and `payloads.js` are Meta only.
- Turning ads on or off, editing and deleting. Left out on purpose, see rule 1.
- Catalog ads, collections, lead forms, app installs, partnership ads, A/B tests, hours of the day, special ad categories, and countries where Meta wants a verified advertiser. The guide in the app says to make those in Ads Manager.
- Making custom audiences. The app only picks ones that exist.
- Files over 50 MB. That is the storage limit of the free plan.
- "Used before" for ads made outside this app.
