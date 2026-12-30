# To do for James

The app is live and works in practice mode. These are the clicks only you can do, in order.
Never paste a key in a chat, in an email or in GitHub. Keys only go in Supabase, on the pages linked below.

## Part A: log in for the first time (about 10 minutes)

**1. Get an email sender (free).** Login codes need one.
1. Go to https://resend.com and sign up **with the same email you use to log in to the Product Tester**. The free test sender only reaches the email that owns the Resend account.
2. Click **API Keys**, then **Create API Key**. Name it `ad launcher`, pick **Sending access**, click **Add**, and copy the key.
3. Open https://supabase.com/dashboard/project/yrpyqzilbxrxibobupqh/functions/secrets
4. Name: `RESEND_API_KEY`. Value: paste the key. Click **Save**.

**2. Let Supabase use the same sender.** This is for the "confirm your email" and "forgot password" emails.
1. Open https://supabase.com/dashboard/project/yrpyqzilbxrxibobupqh/auth/smtp
2. Turn on **Enable custom SMTP** and fill in:
   - Sender email: `onboarding@resend.dev`
   - Sender name: `Ad Launcher`
   - Host: `smtp.resend.com`
   - Port: `465`
   - Username: `resend`
   - Password: the same Resend key
3. Click **Save**.

**3. Tell Supabase where the app lives.** Without this, the links in those emails open a broken page.
1. Open https://supabase.com/dashboard/project/yrpyqzilbxrxibobupqh/auth/url-configuration
2. Site URL: `https://preselaa.github.io/presela-ad-launcher/`. Click **Save**.
3. Under Redirect URLs click **Add URL**, paste the same address, and save.

**4. Make your account.**
1. Open https://preselaa.github.io/presela-ad-launcher/ and click **Create an account**.
2. Use the same email as step 1. It is already invited, and your ad account, Page, Instagram, pixel and copy rules fill in by themselves.
3. Click the link in the email, then log in and type the 6-digit code.
4. Good idea: in **Settings > Login**, also add an authenticator app. Then you can still get in if an email is slow.

**5. Try a practice launch.** Drop in a folder, pick a product, press Launch Ads. Nothing reaches Facebook.

## Part B: connect Facebook (when you want real ads)

Meta moves its buttons around, so a label may differ a little.

**6. Make the Meta app.** Go to https://developers.facebook.com, click **My Apps**, then **Create App**. Pick the ads or Marketing API option and connect it to your business portfolio.

**7. Add the privacy link.** In the app, open **App settings > Basic**. Put your store's privacy policy page in **Privacy Policy URL** and save.

**8. Switch the app to Live.** It is the switch at the top of the app page. Ads fail if you skip this.

**9. Make a system user.** Open Meta Business Settings, then **Users > System users**, and click **Add**. Then click **Assign assets** and give it the ad account, the Page, the Instagram account, the pixel and the new app.

**10. Make the token.** Click **Generate token** on that system user and pick the new app. Pick **Never** if it asks when it should expire. Tick these:
`ads_management`, `ads_read`, `pages_show_list`, `pages_read_engagement`, `pages_manage_ads`, `instagram_basic`, `business_management`.
If one is not in the list, skip it and go on.

**11. Save the token.** Open https://supabase.com/dashboard/project/yrpyqzilbxrxibobupqh/functions/secrets. Name: `META_TOKEN`. Value: paste the token. Click **Save**.

**12. Test it.** In the app open **Settings > Facebook** and press **Test connection**. All four lines must be green. This only reads names.

**13. Your first real ad.** Press **Turn on real mode** and type REAL. This is your "go". The app only allows 1 ad in the first real launch. Then look at it in Ads Manager: it must be paused, with every enhancement off. If it fails, send the message on the red line to the AI that works on this.

After that, stay at 10 ads a day for a few days, then 25, then 50. Change it in **Settings > Limits and safety**.

## Not needed now

- **Sales channel check by itself.** Today you tick a box on each product. To make it automatic, add three secrets on the same Supabase page: `SHOPIFY_STORE` (your `.myshopify.com` address), `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET`. The last two are the same ones the Product Tester uses.
- **Emails to other people.** The free test sender only reaches you. To send codes to others, add and verify your domain in Resend, then add the secret `MAIL_FROM`, like `Ad Launcher <login@yourdomain.com>`, and change the sender email in step 2.
- **Google Drive.** Works for shared folders without a key. If Google ever blocks it, a `GOOGLE_API_KEY` secret (Google Drive API) makes it use the official way.
- **Other people's ad accounts.** They need Meta's App Review and business verification first.
