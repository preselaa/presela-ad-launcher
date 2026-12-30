# Decisions

Choices made while building, Dec 30, 2026. The rule was: pick the safest one.

## Safety
1. **Practice mode is the start.** The app has a pretend Meta server built in. Everyone starts there. Real mode needs the token, a green connection test, and typing REAL. That typing is the owner's "go".
2. **The first real launch of each ad account is 1 ad.** After one real ad comes back paused and checked, bigger launches open up for that ad account.
3. **Campaign, ad set and ads are all made paused.** The owner turns on all three in Ads Manager.
4. **The lock is a short allow list.** Six kinds of create, a few reads, only the listed fields, only the saved ad account. A hidden "method" field, batches and copies are refused too.
5. **Changing the ad account number switches back to practice mode.**
6. **Enhancements can't be turned on.** The page shows them all as off with no working switch, because the owner never wants them.
7. **"Show next to other brands' ads" and music are turned off too.** They sit outside Meta's main list.
8. **Speed: at most 85% of Meta's score.** 60 points in 5 minutes means about 5 ads every 5 minutes, so 40 ads take about 40 minutes. The plan guessed 20 to 30, but reading each ad back costs a point too.
9. **The daily limit holds ads back instead of refusing them.** 40 ads with a limit of 10 go out over 4 days by themselves.
10. **No answer from Meta is not a failure.** The app looks for the ad first, then tries again, up to 3 times. A clear "no" from Meta is never sent again unless the owner presses Retry.

## Accounts
11. **An authenticator app can be the second step from day one.** Email codes need an email sender, and signing up for one is the owner's click.
12. **The second step lasts 24 hours** per login, then a new code is needed.
13. **An authenticator app only counts if it was added during the first setup or by someone already past the second step.** Otherwise a stolen password would be enough to add one.
14. **5 wrong codes lock the account for 15 minutes.** At most 6 codes an hour.
15. **Everyone uses their own Facebook key.** It is tested, then kept encrypted. Only the owner's account can use the META_TOKEN secret. The Facebook login button is not built yet.
16. **The owner's details are in the database, not in the code.** They fill in when the invited email signs up.

## Launches
17. **Audience is exact.** Meta's own audience expansion is off, so country and ages are what you typed. Placements: see 37.
18. **Pixel event is Purchase, button is Shop now, 18 to 65+, US**, unless changed.
19. **"Used before" only knows launches from this app**, not older ads in the account.
20. **The sales channel check asks Shopify.** A product that is off the channel stops the launch. If the keys are missing or Shopify does not answer, it is a yellow warning and not a stop, because the ads are paused anyway.
21. **Bundle and shipping prices** must be typed on the product as "other prices that are OK", because the store page does not list them all.
22. **WebP pictures are turned into JPG** in the browser, because Meta wants JPG or PNG.
23. **File limits are 20 MB for pictures and 50 MB for videos.** 50 MB is the most Supabase's free plan takes.
24. **A feed file and its story file must be the same type**, both pictures or both videos.
25. **Carousel ads are not in this version.** The plan only asks for one file, or one pair, per ad.

## Hosting
26. **The live page comes from the `gh-pages` branch.** That is the one that switched GitHub Pages on without a click in GitHub's settings.
27. **The Edge Functions load their code from this repo, locked to one commit.** A push never changes the live engine by accident.
28. **Fonts, colors and login style match the Product Tester.** Text is bigger and darker than in the style reference.

## Added after the first use
29. **A launch keeps the ad account, Page, pixel and key it was approved with.** Switching accounts in the middle never changes it.
30. **One batch makes one campaign and one ad set.** The page shows both names before the launch, in the launch window, and after.
31. **An unknown country stops the launch.** Before, it could fall back to the US without saying so.
32. **Files named by ad-spy tools get a yellow warning.** Using another brand's ad without permission is a common reason for a restriction.
33. **Limits and the stopped queue are per user, not per ad account.** If Meta restricts one account, everything waits until Resume.
34. **The ad rows have no heading row.** Each box has its own label instead, so it reads the same at every width.
35. **"From box 4" stays visible, and only the "+ Add" words hide** until the box is hovered or clicked. Otherwise a grey text could look typed in.
36. **The channel check only answers for the store the keys belong to.** Another store can have a product with the same name.
37. **Six placements are off by default:** Marketplace, in-stream videos, ads on Facebook Reels, Threads, apps and sites, and rewarded videos. These are the ones the owner already turns off by hand. The rest stay on. Settings > Placements changes them for every new ad set.
38. **The app does not touch the account-wide placement controls in Meta.** They would also change campaigns that are already running.
39. **If Meta leaves a placement on, the ads are still made, with a clear yellow warning.** They are paused, so nothing is spent before the owner looks.
40. **Facebook feed can't be turned off.** Meta refuses most of the others without it.
41. **A start time is in the ad account's time zone,** like in Ads Manager, not the computer's.
42. **Typing an hour sets the minutes to 00.** In Ads Manager the minutes stay. The owner asked for 4 to mean 4:00 exactly. AM or PM stays as it was, and an empty box starts at AM.
43. **No link, no launch window.** The button goes to the link box instead. The engine refuses it too.
44. **Two ads with the same name get a yellow warning,** not a stop.

## Added so other people can use it without help
45. **People join with a link the owner copies, not with an email.** The free email sender only reaches the owner, so an email invite would never arrive. A link works in any chat.
46. **Opening an invite link does not use it up.** WhatsApp, iMessage and Slack open links to show a preview, and that would break a link that works once.
47. **Others use an authenticator app as their second step** until a sender domain is set up. Nobody waits for a code that can't arrive.
48. **Practice mode needs nothing.** A pretend ad account fills the gaps, so a new person can try everything in the first minute.
49. **All new choices start on the normal setting.** Broad, exact ages, daily budget, highest volume, purchases, one ad set, no enhancements. If nobody touches them, a launch is the same as before.
50. **The audience stays exact unless someone picks wider.** The owner's own ads in Ads Manager use Advantage+ audience, so he may want to switch that and save it as a template.
51. **The daily limit counts everything together.** Every ad set times its budget, and a budget for the whole time divided by its days.
52. **Enhancements can be switched on, but music can't.** Meta wants a song with it.
53. **Results only reads.** The app still can't pause or change an ad, even when the numbers are bad.
54. **Results uses the real account as soon as there is a key,** also in practice mode. It only looks, and made-up numbers next to real ones would confuse.
55. **Countries with a verified-advertiser rule get a yellow warning, not a stop.** Meta asks for it on some ads there, not on all.
56. **The owner can reset someone's second step.** Without email, a lost phone would lock them out for good. The page tells the owner to do it only when the person really asked.
57. **An owner's account can't be deleted in the app.** Everyone else depends on it.
58. **Audiences are not carried to another ad account when a launch is copied.** They belong to the account they were made in.
