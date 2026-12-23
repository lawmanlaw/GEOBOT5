# GeoBots

Community crime map for Gaborone, by Neoterra.

## How it fits together

- `src/` is the web app (Preact, MapLibre, OpenStreetMap data from OpenFreeMap). Vercel builds and hosts it.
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

## Switch on email codes

1. Verify a sending domain in Resend.
2. Set `MAIL_FROM` in `wrangler.jsonc`, for example `GeoBots <codes@your-domain>`.
3. `npx wrangler secret put RESEND_API_KEY`, then `npx wrangler deploy`.

The email form appears in the app by itself once both are set.

## Good to know

- Thusa! shares a live location with people the user picks. It does not contact police or any responder, and says so.
- Payments are requests only. Prices live in the Worker. An admin marks a request as paid.
- A report is hidden after three flags if flags outnumber confirmations, then waits on the review desk.
- GBV records are encrypted on the phone with the user's PIN and never reach the server.
- Passkeys belong to one web address. Choose the final domain before inviting many people, because moving means making new passkeys.
