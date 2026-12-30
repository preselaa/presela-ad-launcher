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

## Part B: connect Facebook

The app now has the full guide, with every click: **Settings > Setup guide**. It ticks off steps by itself. What is left:

1. Check that the Meta app is **Live** (step 3 in the guide). The app can't see this.
2. Launch 1 real ad and look at it in Ads Manager (step 10).
3. Raise the limits slowly (step 11).

## Not needed now

- **Sales channel check.** Add three secrets on the same Supabase page: `SHOPIFY_STORE` (your store's `.myshopify.com` address), `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET`. The last two come from the Shopify app you made for the Product Tester: Shopify Dev Dashboard > your app > Overview > Credentials. Until then you get a yellow warning.
- **Emails to other people.** Not needed. Others join with a link from **Settings > People**. If you want emails to reach them too, the same page shows the four steps.
- **Google Drive.** Works for shared folders without a key. If Google ever blocks it, a `GOOGLE_API_KEY` secret (Google Drive API) makes it use the official way.
- **Other people.** Open **Settings > People**, type their email, press **Make an invite link**, and send it to them. They make their own Meta app and paste their own key. The guide in the app shows them every click.
