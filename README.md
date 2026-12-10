# Dr. Bridget Charles — South Anna Campaign Website

Responsive campaign website for Dr. Bridget Charles, candidate for Hanover County Board of Supervisors, South Anna District.

## Development

Use Node.js 22.17 or newer (the tests use the built-in SQLite module):

```sh
npm ci
npm test
npm run dev
```

`npm run build` copies only public files into `dist/`. The Worker serves the contact API, private `/admin` pages, reporting APIs, and `/api/traffic`; public assets use the static asset binding. Do not deploy the repository root as public assets because it includes server source and development files.

## Contact form

Visitors can share a concern, volunteer, or request campaign updates. Concerns require a message. Update requests require separate email permission. Cloudflare Email Service delivers submissions to the private campaign inbox through `CONTACT_RECIPIENT_EMAIL`, and sends a confirmation to the visitor. The client-approved campaign Gmail address is displayed as a mailto link in Get involved. Delivery routing remains configured in Cloudflare and is not returned in public API errors. Confirmations use the campaign Gmail address as Reply-To, so residents can reply to reach the team.

The server validates email format, origin, size, fields, consent, and Turnstile hostname/action before sending. Notifications use the validated visitor email as Reply-To. Confirmations do not repeat visitor-supplied content. No contact details are written to application logs. Concerns and volunteers are never subscribed automatically; explicit update requests are saved only when the admin database is configured. This site does not send recurring newsletters.

For concerns and volunteers, success requires Cloudflare acceptance of the notification. For updates, success requires durable subscriber storage; a notification failure does not undo the subscription. A failed confirmation never asks the visitor to resubmit an accepted request. Provider acceptance does not guarantee inbox delivery: check the Cloudflare Email Sending activity log and recipient inbox/spam folders. Until runtime configuration is complete, the form stays hidden with an unavailable message; no private email address is disclosed.

## Production setup — Cloudflare Workers

1. Use Worker `boardofsupers` with the existing custom domains and routes.
2. In Cloudflare **Compute → Email Service → Email Sending**, onboard `bcharles4supervisor.com` and confirm sending is Enabled with DNS Configured. Sending to visitors requires an account plan that permits non-verified recipients. Email Routing alone, restricted to verified destinations, is insufficient for visitor confirmations.
3. Deploy the committed `send_email` binding named `EMAIL`. It allows only `campaign@bcharles4supervisor.com` as sender and permits visitor recipients for confirmations. No Resend key is required.
4. Keep these production runtime values; encrypt the Turnstile secret and never paste it into chat or commit it:

| Name | Value |
| --- | --- |
| `MAIL_FROM` | `campaign@bcharles4supervisor.com` (onboarded Cloudflare sender) |
| `TURNSTILE_SITE_KEY` | Existing widget's public site key |
| `TURNSTILE_SECRET_KEY` | Existing widget's encrypted secret |
| `CAMPAIGN_EMAIL` | Private campaign mailbox (set in Cloudflare runtime variables) |
| `CONTACT_RECIPIENT_EMAIL` | Private campaign mailbox (set in Cloudflare runtime variables) |

The form requires `EMAIL.send`, `CAMPAIGN_DB`, both rate-limit bindings, valid sender/recipient/Reply-To addresses, and both Turnstile settings. Missing protection or storage fails closed rather than sending without limits. `keep_vars: true` preserves dashboard-created non-secret runtime settings during subsequent deployments; values explicitly listed in `vars` still come from the file. Private inbox addresses are intentionally absent from source defaults and Wrangler vars; preserve their existing Cloudflare runtime values. Secrets remain managed in Cloudflare. For local development use a gitignored `.dev.vars`; local email simulation does not deliver messages. Never use dummy Turnstile keys in production.

5. Run `npm ci`, `npm test`, and `npm run deploy`. Cloudflare Git build command: `npm run build`; deploy command: `npx wrangler deploy`.
6. Submit a real form test from production. Verify the notification reaches the Gmail inbox, its Reply button addresses the visitor, and the visitor receives a confirmation whose Reply button addresses the campaign. Check Cloudflare Email Sending activity and spam folders. Also test invalid addresses, consent, security failure and mobile layout.

## Rate limits and unsubscribe behavior

- Cloudflare edge limit: **5 contact attempts per IP per 60 seconds** before validation/Turnstile. Only Cloudflare's `CF-Connecting-IP` is used; client-supplied forwarded headers cannot select the key. IPs are hashed before use and are not stored in campaign tables.
- Recipient edge limit: **1 accepted attempt per email per 60 seconds**, after a successful Turnstile check. Edge counters are approximate and scoped to each Cloudflare location.
- Durable D1 reservations: **3 submissions per recipient per UTC day** and **450 submissions per campaign per UTC day** across locations. Each submission sends at most two emails (900 total/day). Atomic conditional increments enforce the caps even across concurrent requests. Failures still consume a reservation conservatively; quota rows expire and are cleaned on later submissions. Daily limits reset at midnight UTC; the 60-second edge window still applies.
- Rejections return HTTP **429** with a `Retry-After` header; protection/storage failures return **503**. Subscriber writes and email sends cannot proceed after a rejection. Turnstile, consent and email validation remain required.
- Every confirmation has navy/gold HTML and plain-text versions, a campaign website link and an unsubscribe link. No resident-provided content is reflected in confirmations. Cloudflare signs `List-Unsubscribe` and supports the `List-Unsubscribe-Post: List-Unsubscribe=One-Click` header.
- Each unsubscribe token has 256 random bits; only its SHA-256 hash is stored. The URL contains no email address. Tokens remain valid so older emails can still opt out. GET/HEAD render a confirmation and never change consent; POST applies the preference idempotently, including RFC 8058 one-click POSTs. The unsubscribe page is private/no-store/noindex with no referrer or external resources. No login is required.

## Content and assets

The biography opens with the supplied Rockville and government-service statement. The mission reproduces the supplied copy. Seven priority cards cover schools, farmland, water and rural character, spending, emergency response, broadband, and public input. The water card links to the client-supplied Mountain Road case study with a Richmond BizSense source link; an adjacent note contains the client’s road-plan commitment. Official Virginia voter information remains linked.

The candidate portrait is the supplied `DrBree.JPG`; see [ASSET_CREDITS.md](ASSET_CREDITS.md). Biographical background comes from [B3U](https://b3unstoppable.net/about/). Campaign committee details and any required authorization wording must be supplied by the campaign; they are not invented here.


## Campaign admin — two pages only

`/admin` opens **Traffic Analytics** and **Subscribers** in a shared responsive shell. The design uses the campaign's navy, gold, typography, star motif, and Dr. Bridget Charles identity. No B3U branding or other admin modules are included.

- **Traffic Analytics**: real daily page-view counts, 7/30-day periods, daily average, top pages, accessible daily totals, and refresh. This is currently a single-page site, so `/` is its only tracked page. Counts start after database setup and deployment. Reloads count; these are not unique-visitor counts, and browser privacy preferences are respected. IP addresses, visitor cookies, user agents, query strings, and personal details are not collected by this tracker.
- **Subscribers**: explicit update sign-ups, name/email search, 25-row pagination, and CSV download of the **complete matching list**, including the original sign-up timestamp and consent version. Names and email addresses remain private. Export records the administrator identity and timestamp in Worker logs, without subscriber contents. CSV cells are escaped and spreadsheet formula prefixes are neutralized.

Earlier update requests existed only as campaign emails. They are not retroactively imported, and unrelated contact or volunteer submissions never appear in the subscriber list. Duplicate active sign-ups are normalized by email and keep the original consent record; an explicit new update request can reactivate an unsubscribed address with a new consent timestamp. The pages have no subscriber editing, sending, inbox, or campaign content controls. Unsubscribe links immediately mark the address unsubscribed. Subscriber searches and CSV exports include only active consented addresses. Existing CSV copies and any external sending service must also honor subsequent opt-outs; use a fresh export before sending. Request confirmations remain transactional and are sent only after a resident initiates a new request.

### One-time Cloudflare setup

1. Use the committed dedicated database `boardofsupers-campaign` with binding `CAMPAIGN_DB`. It was created in the campaign Cloudflare account and initialized with migrations `0001_campaign_admin.sql` and `0002_email_preferences.sql`. For subsequent schema updates:

   ```sh
   npx wrangler d1 migrations apply boardofsupers-campaign --remote
   ```

   For a fresh local database use `npx wrangler d1 migrations apply boardofsupers-campaign --local`. Apply migrations before deploying a Worker that uses new tables. Do not create a replacement production database or discard existing subscriber preferences.

2. Create one **self-hosted Cloudflare Access application** for the campaign hostname with these application paths: `/admin/analytics`, `/admin/subscribers`, and `/api/admin/*`. Include trailing slash variants when entering the path rules. Keep `/admin` and `/admin/login` public so the campaign-branded sign-in page can load. Configure its Allow policy for the specific campaign administrators' email addresses, using Google or email one-time PIN as desired. Do not protect the public contact form or `/api/traffic` with Access. Use the **same application audience** for both the admin pages and API paths.
3. Add the following non-secret Worker values to `vars` in `wrangler.jsonc`, and also to a gitignored `.dev.vars` for local development (see `.dev.vars.example`). Keeping them in Wrangler configuration preserves them on later deployments:

   | Variable | Required value |
   | --- | --- |
   | `CF_ACCESS_TEAM_DOMAIN` | The actual team hostname, such as `your-team.cloudflareaccess.com` |
   | `CF_ACCESS_AUD` | That Access application's audience (AUD) tag |
   | `ADMIN_EMAILS` | Comma-separated email allowlist matching the Access policy |

   Start with the approved campaign administrator(s), such as `approved-admin@example.com` if authorized. Neither a plain email header nor an unverified JWT grants access. The Worker checks the Access RSA signature, trusted issuer, audience, expiry, and email allowlist on every admin page/API request. Missing configuration denies data access. There is no development auth bypass. Local full-page tests can use locally signed test identities and mock certificates outside production code, as the test suite does.
4. Run `npm test`, `npm run build`, and `npx wrangler deploy --dry-run`. Apply the remote migration **before** deploying the new Worker. Then run `npm run deploy` when the existing domain and configuration are ready.
5. Test production sign-in, sign-out, denied email addresses, expired sessions, both pages on desktop/mobile, and a consented update sign-up. Verify the new record appears in CSV and unrelated requests do not. Open the public page and confirm the daily view count changes. Check initial empty states before any production sign-ups or traffic are collected.

All admin responses are private/no-store. Read-only reporting/export endpoints validate authentication independently of the edge application. Public assets use explicit CSP/security headers, revalidation for HTML, short script/style caching, and one-day portrait/favicon caching. Executable JavaScript is external so script CSP does not need unsafe-inline. Turnstile and Cloudflare analytics are explicitly permitted. Unknown public routes return real HTTP 404 responses. The asset build includes only public files; Worker source, migrations, tests, and configuration are not served as assets. Only the two admin pages and essential sign-in/account controls are exposed.


## Search and AI discovery — bcharles4supervisor.com

The canonical public URL is **https://bcharles4supervisor.com/**. Wrangler routes include the apex and `www` custom domains; the domain must be active in the existing Cloudflare account before deploying. Public GET/HEAD requests to the `www` alias, HTTP apex, or `/index.html` redirect permanently to the HTTPS apex while preserving campaign query parameters. APIs and authenticated routes retain their request origin.

The public HTML includes the campaign title/description, canonical URL, Open Graph and Twitter previews, the existing portrait and its dimensions, a branded favicon, direct font loading with preconnects, and a linked JSON-LD graph for Person, WebSite, WebPage, page sections, and ImageObject. Structured facts reflect the visible candidate/office/location information; they do not invent election dates, endorsements, social profiles, street addresses, or an elected position. Campaign messaging is unchanged.

`robots.txt` permits public crawling (including search/AI search bots that obey the wildcard group) and excludes admin/API paths. `sitemap.xml` contains the single canonical page, with no private URLs or fragment-only entries. Admin/API/unsubscribe responses have noindex headers; unsubscribe links are excluded from the sitemap and robots discovery. Preview/Workers hostnames receive noindex headers and a disallow-all robots file; the production sitemap and canonical URL continue to point to the real domain. Robots directives do not replace the existing admin authentication.

Google's [AI search guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) emphasizes normal SEO and accessible, accurate content. OpenAI's [crawler documentation](https://developers.openai.com/api/docs/bots) describes OAI-SearchBot's role in ChatGPT search. The site allows public search discovery without a special AI-only page or unsupported ranking promises. No crawler training preferences were changed.

After production deployment, verify the domain in Google Search Console and Bing Webmaster Tools, submit `https://bcharles4supervisor.com/sitemap.xml`, and inspect the homepage/canonical URL and social previews. If Cloudflare security settings challenge legitimate search crawlers, review those settings in the account; robots.txt cannot override an edge block. Search-engine indexing, domain DNS/activation, and live delivery have not been verified by local tests.

### Email validation and routing

The browser and Worker import the same `email-validation.js` policy. It trims surrounding spaces, normalizes domain case, permits plus tags, and rejects incomplete/multiple addresses, malformed domain labels, repeated local-part dots, overlength values, and control/header-injection characters. It does not guess corrections or verify mailbox ownership/existence. Visitors see an inline error, an accessible invalid state, and focus on the email field before a send attempt. Invalid email API requests return HTTP 400 with `field: email` before Turnstile, database writes, or email sending. Non-JSON/server and uncertain network failures display a safe retry/contact message without clearing the form.

Change `CONTACT_RECIPIENT_EMAIL` in Wrangler configuration when temporary routing is over. Setting this variable does not grant admin access, change the public contact address, or change the verified sending domain. Add **bcharles4supervisor.com** (and `www` if served) to the existing Turnstile widget hostname allowlist before the live form test. Apply the database migration and Access setup above before testing the two admin pages.
