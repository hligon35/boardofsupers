# Dr. Bridget Charles — South Anna Campaign Website

Responsive campaign website for Dr. Bridget Charles, candidate for Hanover County Board of Supervisors, South Anna District.

## Development

Use Node.js 22 or newer:

```sh
npm ci
npm test
npm run dev
```

`npm run build` copies only public files into `dist/`. The Worker serves `/api/contact` and `/api/contact/config`; all other requests use the static asset binding. Do not deploy the repository root as public assets because it includes server source and development files.

## Contact form

Visitors can share a concern, volunteer, or request campaign updates. Concerns require a message. Update requests require separate email permission. Submission records, including that permission, are emailed to **bc4supervisor@gmail.com**. This does not create a mailing list or send recurring campaign updates automatically.

The server validates request origin, size, fields, consent, and Turnstile hostname/action before calling Resend. Each accepted request sends a campaign notification with the visitor as Reply-To, then a plain-text confirmation with the campaign as Reply-To. The reply does not repeat visitor-supplied content. No contact details are written to application logs.

The UI shows success only when Resend accepts the campaign notification. Provider acceptance does not prove inbox delivery; check Resend delivery events during the live test. If only the confirmation fails, the visitor is told the campaign received the request and not to resubmit. If a network failure makes delivery uncertain, the UI asks visitors to contact the campaign before retrying.

Until runtime configuration is complete, the form stays hidden and the direct email remains available. There is no development bypass for server-side spam checks.

## Production setup — Cloudflare Workers

1. Confirm the existing Worker name matches `wrangler.jsonc` (`boardofsupers`), and preserve the existing production domain/routes. If the site currently uses GitHub Pages, it needs a backend deployment or migration before this form can run. If it uses Cloudflare Pages, adapt the deployment to Pages Functions rather than publishing static assets alone.
2. In Resend, verify a domain you control and choose a sender such as `Dr. Bridget Charles Campaign <campaign@YOUR_VERIFIED_DOMAIN>`. Gmail is the recipient/Reply-To, not the authenticated sender. Use a sending key authorized for that domain.
3. Create a Cloudflare Turnstile widget for the exact production hostname(s).
4. Set these production values in the Worker's Settings → Variables and Secrets. Encrypt API keys and the Turnstile secret. Never put secret values into HTML, Git, build logs, or chat:

| Name | Value |
| --- | --- |
| `RESEND_API_KEY` | Resend sending API key (secret) |
| `MAIL_FROM` | Verified sender, including campaign display name |
| `TURNSTILE_SITE_KEY` | Turnstile public site key |
| `TURNSTILE_SECRET_KEY` | Turnstile secret (secret) |
| `CAMPAIGN_EMAIL` | `bc4supervisor@gmail.com` (already in Wrangler vars) |

For local development, put the same values in a gitignored `.dev.vars` file. Turnstile's allowed hostname must match the local URL, and server validation stays enabled. Do not use dummy keys in production.

5. Run `npm ci`, `npm test`, then `npm run deploy`. For Cloudflare Git builds, use build command `npm run build` and deploy command `npx wrangler deploy`. Keep the committed lockfile so `npm ci` works.
6. Open the production contact section and submit each request type using a real test inbox. Confirm the campaign notification arrives at Gmail, its Reply button addresses the submitter, and the submitter receives an acknowledgement whose Reply button addresses the campaign. Confirm inbox/spam placement and Resend delivery events. Test validation, update consent, and mobile layout before announcing launch.

## Content and assets

The biography opens with the supplied Rockville and government-service statement. The mission reproduces the supplied copy. Seven priority cards cover schools, farmland, growth, spending, emergency response, broadband, and public input. Official Virginia voter information remains linked.

The candidate portrait is the supplied `DrBree.JPG`; see [ASSET_CREDITS.md](ASSET_CREDITS.md). Biographical background comes from [B3U](https://b3unstoppable.net/about/). Campaign committee details and any required authorization wording must be supplied by the campaign; they are not invented here.
