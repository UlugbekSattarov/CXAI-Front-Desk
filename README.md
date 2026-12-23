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
| Database, security rules, kiosk functions | Supabase | `supabase/migrations/`, `supabase/seed.sql` |
| Emails | Supabase Edge Function + Resend | `supabase/functions/visit-notify` |
| Inviting users | Supabase Edge Function | `supabase/functions/invite-user` |
| Keeping the free database awake | GitHub Actions, daily | `.github/workflows/keep-alive.yml` |

### Who can do what

| Role | Can |
| --- | --- |
| Administrator | Everything: edit visit details, lock times, protect, anonymise, delete, settings, users, audit log |
| Everyone else | What their **user group** allows, at their own site or at all sites. The built-in Reception group can see visits, sign people in and out, pre-register and check IDs. |
| Reception tablet | Only the sign-in screen. It can't read the visit list, emails or photos. |

Administrators create groups under **Settings > User groups** and put people in them under **Settings > Users**.

The security rules live in the database, so they hold even if someone pokes at the app.

### Sites
**Settings > Sites and welcome screens** creates sites and edits each one's welcome screen: texts, button labels, and a white, coloured or picture background. People, notices, visits and tablets belong to one site. A tablet shows the site set on its account.

### Returning visitors
After typing their name, a pre-registered or returning visitor is asked "Are you this person?". Past visitors only come up for an exact full name, and the tablet only ever sees a masked email.

### Photo ID check
When a visitor photographs their ID, the tablet compares the name with what they typed. It reads the barcode on the back of a Canadian or US driver's licence if shown, otherwise the text on the front. All of this happens on the tablet; the ID isn't sent to any outside service, and only the name is kept from the barcode. If the name differs or can't be read, the visitor can still sign in and the visit is marked **check ID** for reception to confirm. A photo ID can be made compulsory per site.

## Setting it up (about 30 minutes, once)

### 1. Supabase (database)
1. Create a free account at supabase.com and a new project. Pick the **Canada (Central)** region if offered.
2. Open **SQL Editor**, paste all of `supabase/migrations/0001_init.sql` and run it. Then do the same with `supabase/seed.sql`, and then the other files in `supabase/migrations/` in number order.
3. **Authentication > Providers > Email**: keep Email on. Turn **off** "Allow new users to sign up" so only invited people get in.
4. **Authentication > Users > Add user**: create your own admin login (email + password, tick "Auto confirm"). The first user is made an administrator automatically.
5. **Project settings > API**: copy the **Project URL** and the **anon public** key for step 2.

### 2. Cloudflare (website)
1. Create a free account at cloudflare.com and verify your email.
2. **Compute > Workers & Pages > Create application > Import a repository**, connect GitHub and pick this repository.
3. Keep the build command `npm run build` and the deploy command `npx wrangler deploy`, then click **Deploy**. `wrangler.jsonc` tells Cloudflare to serve the `dist` folder. Under **Settings > Build > Branch control**, set the production branch to `prod`.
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

npm test                     # code tests
npm run test:db              # security rules, on a local Postgres (TEST_DATABASE_URL)
npm run test:e2e             # the tablet and dashboard in a real browser
```

### Releasing
Work on `dev`. Each push runs all the tests, and if they pass, `prod` moves to the same commit and Cloudflare puts it live. Never push to `prod` directly.

Database changes go in a new numbered file in `supabase/migrations/`, which must also raise `schema_version()`. Run it in the Supabase SQL Editor. The release waits, with a message naming the file, until the live database has it. Because the database is updated first, a migration must keep the website that is already live working.

## Known limits of version 1
- The reception screen needs Wi-Fi. If it drops, the visitor sees an error and can try again.
- The PDF uses a built-in font, so letters outside Western European alphabets show as "?".
- Delivery logging (phase 3) and QR code sign-in (phase 4) aren't built yet.
