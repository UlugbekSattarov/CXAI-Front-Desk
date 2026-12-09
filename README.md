# CXAI Front Desk

CXAI's own visitor sign-in system for the NCRi / CXAi office at 5060 Spectrum Way, Mississauga.

- **Reception screen** (`/reception`): runs full screen on an Android tablet or phone at the front desk. Visitors sign in with their name, company, email and who they're visiting. They can add a car registration and a photo of their ID. Then they read Health & Safety, sign the disclaimer with a finger, and have their photo taken. Signing out is a name search and one tap.
- **Dashboard** (`/visits`): reception staff and admins see who is on site, today's timeline and any date range. They can also open a visit for notes and edits, sign people in or out, pre-register visitors, export CSV, print an evacuation roll call, and manage people, notices, users and the audit log.
- **Emails**: the host gets an arrival email with the visitor's photo, and the visitor gets a thank-you email with their signed notices as a PDF.

Everything runs on free plans: Cloudflare (website), Supabase (database, logins, photos), Resend (email).

## How it fits together

| Part | Where | Code |
| --- | --- | --- |
| Web app (dashboard and reception screen) | Cloudflare Workers (static site) | `src/` (React + Vite) |
| Database, security rules, kiosk functions | Supabase | `supabase/migrations/0001_init.sql`, `supabase/seed.sql` |
| Emails | Supabase Edge Function + Resend | `supabase/functions/visit-notify` |
| Inviting users | Supabase Edge Function | `supabase/functions/invite-user` |
| Keeping the free database awake | GitHub Actions, daily | `.github/workflows/keep-alive.yml` |

### Who can do what

| Role | Can |
| --- | --- |
| Administrator | Everything: edit visit details, lock times, protect, anonymise, delete, settings, users, audit log |
| Reception | See visits, sign people in and out, pre-register, add notes, export CSV, evacuation list |
| Reception tablet | Only the sign-in screen. It can't read the visit list, emails or photos. |

The security rules live in the database, so they hold even if someone pokes at the app.

## Setting it up (about 30 minutes, once)

### 1. Supabase (database)
1. Create a free account at supabase.com and a new project. Pick the **Canada (Central)** region if offered.
2. Open **SQL Editor**, paste all of `supabase/migrations/0001_init.sql` and run it. Then do the same with `supabase/seed.sql`.
3. **Authentication > Providers > Email**: keep Email on. Turn **off** "Allow new users to sign up" so only invited people get in.
4. **Authentication > Users > Add user**: create your own admin login (email + password, tick "Auto confirm"). The first user is made an administrator automatically.
5. **Project settings > API**: copy the **Project URL** and the **anon public** key for step 2.

### 2. Cloudflare (website)
1. Create a free account at cloudflare.com and verify your email.
2. **Compute > Workers & Pages > Create application > Import a repository**, connect GitHub and pick this repository.
3. Keep the build command `npm run build` and the deploy command `npx wrangler deploy`, then click **Deploy**. `wrangler.jsonc` tells Cloudflare to serve the `dist` folder.
4. The Supabase URL and anon key are in `.env.production`. They're public by design (the database rules decide what they can do). If you move to a different Supabase project, change them there.
5. In Supabase, **Authentication > URL Configuration**: set the Site URL to your site's address (for example `https://cxai-front-desk.<your-name>.workers.dev`) and add the same address followed by `/*` to the redirect URLs.

### 3. Emails (Resend)
1. Create a free account at resend.com and add the domain `cxai.com`. Your IT team adds the DNS records Resend shows. Until then, emails only reach the address you signed up to Resend with.
2. Create an API key.
3. Deploy the two functions. You can use the Supabase dashboard (**Edge Functions > Deploy a new function**, paste each `index.ts`) or the CLI: `supabase functions deploy visit-notify` and `supabase functions deploy invite-user`.
4. In each function's **Settings**, turn off "Verify JWT" (the functions check the caller themselves; newer projects' login tokens fail that check).
5. **Edge Functions > Secrets**: add `RESEND_API_KEY`, `EMAIL_FROM` (for example `CXAI Front Desk <frontdesk@cxai.com>`) and `SITE_URL` (your Pages address).

### 4. Keep the database awake
In GitHub, **Settings > Secrets and variables > Actions**: add `SUPABASE_URL` and `SUPABASE_ANON_KEY`. The daily job then stops Supabase pausing the free project.

### 5. The reception tablet
1. In the dashboard, **Settings > Dashboard users**: invite a tablet account (for example `reception-tablet@cxai.com`) with the role **Reception tablet**, then set its password from the email.
2. On the Android tablet, open Chrome, go to your Pages address and sign in with the tablet account.
3. Chrome menu > **Add to Home screen**. Open it from the home screen: it runs full screen in landscape.
4. Allow the camera when asked. For a locked-down kiosk, use Android's **Screen pinning** (Settings > Security > App pinning).

### 5b. Android app (optional, instead of Chrome)
The `android/` folder wraps the reception screen in an Android app. GitHub builds it on every change and publishes it at **Releases > android-latest** (`cxai-front-desk.apk`).
1. On the tablet, open that release page in Chrome and download `cxai-front-desk.apk`.
2. Open it and allow "Install unknown apps" for Chrome when Android asks.
3. Open **CXAI Front Desk**, sign in with the tablet account and allow the camera.
The app shows the live reception screen, so website updates reach it without reinstalling. It stays full screen and keeps the screen on.

### Visitor badges
After sign-in the visitor sees their badge (62 x 100 mm, in colour, with a black-and-white option for one-colour label printers, with photo, host, date and a QR code). Reception can reprint it from the visit on the dashboard. Printing straight to the Brother printer from the Android app is the next step.

### 6. Fill in your data
**Settings > People visitors can see**: add the staff visitors come to see, with their work email. **Settings > Notices**: the Health & Safety notice and Disclaimer are already there. Edit them if needed.

## Working on the code

```bash
npm install
cp .env.example .env.local   # fill in the Supabase URL and anon key
npm run dev                  # http://localhost:5173
npm run build                # type-check and build to dist/
```

## Known limits of version 1
- The reception screen needs Wi-Fi. If it drops, the visitor sees an error and can try again.
- The PDF uses a built-in font, so letters outside Western European alphabets show as "?".
- Delivery logging (phase 3), QR code sign-in and badge printing (phase 4) aren't built yet.
