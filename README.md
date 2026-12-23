# GeoBots

Community crime map for Gaborone, by Neoterra.

## Who uses it

- **Anyone, free, no account:** hotspot map, week, month and all time, trends, downloads, reports and unsafe spots.
- **Legae, P25 a month:** a panic alarm for one home, answered by a private security firm.
- **Tsela, P50 a month:** the home alarm, plus an alarm that follows you anywhere in Gaborone.
- **Security firms:** added by an admin, staff join with a one-time link. They see a member's details only while that member's alarm is open.
- Police have no accounts here. The app only offers 999, 997 and 998 as numbers to call.

## How it fits together

- `src/` is the web app (Preact). The map is Google Maps when a key is set, otherwise OpenStreetMap. Vercel builds and hosts it.
- `worker/index.js` is the API. It runs on Cloudflare Workers with a D1 database.
- The app calls `/api/...` on its own address and Vercel passes that to the Worker, so the session cookie stays first party.

## Run it

```
npm install
npx wrangler d1 execute geobots --local --file worker/schema.sql
npm run api      # API on 8787
npm run dev      # app on 5173
npm test         # API tests, needs the API running
```

## Deploy

- App: push to `main`, Vercel does the rest. To undo a release, use Instant Rollback in Vercel.
- API: `npx wrangler deploy`. To undo, `npx wrangler rollback`.
- Database: `npx wrangler d1 execute geobots --remote --file worker/schema.sql`. D1 Time Travel can restore an earlier point.
- Backup copy: `npx wrangler d1 export geobots --remote --output backup.sql`. Keep it somewhere private, not in this repo.

## Switch on Google Maps

1. In Google Cloud, use a project with billing, enable **Maps JavaScript API** and create an API key.
2. Restrict the key. Websites: `https://geobot5.vercel.app/*` and `https://geobot5-git-rebuild-lawrencejane520-1730s-projects.vercel.app/*`. APIs: Maps JavaScript API only. The key is visible in the page by design, so these limits are what protect it.
3. Set a daily quota on map loads, so a busy day cannot become a surprise bill.
4. In Vercel, add `VITE_GOOGLE_MAPS_KEY` to the project and redeploy.

If the key is missing, wrong or blocked, the app falls back to OpenStreetMap by itself. Before there is a key, add `?map=google` to a preview link to see Google's watermarked test map.

## Switch on email codes

1. Verify a sending domain in Resend.
2. Set `MAIL_FROM` in `wrangler.jsonc`, for example `GeoBots <codes@your-domain>`.
3. `npx wrangler secret put RESEND_API_KEY`, then `npx wrangler deploy`.

The email form appears in the app by itself once both are set.

## Private details

- Address, phone, photos and medical details are encrypted with `DATA_KEY`, a Worker secret. It is not in this repo or the database. If it is lost, members have to set up again.
- Medical details open only for the officer who took the alarm, only while it is live, and never for tests or cancelled alarms. Members see who opened what.
- Botswana's Data Protection Act, 2024 applies. Get a lawyer to check consent, storage outside Botswana and the impact assessment before taking real members.

## Good to know

- The home alarm sends the saved pin, so it works without GPS. The anywhere alarm needs GPS and refuses outside 20 km of central Gaborone (`COVER`).
- Payments are arranged by hand. Prices live in the Worker. An admin switches a plan on for 31 days.
- Notifications carry no private content. On iPhone they need GeoBots added to the home screen.
- Passkeys belong to one web address, so choose the final domain before inviting many people.
