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

Visitors can share a concern, volunteer, or request campaign updates. Concerns require a message. Update requests require separate email permission. Submission records, including that permission, are temporarily emailed to **hligon@getsparqd.com** through `CONTACT_RECIPIENT_EMAIL`. The public campaign email and visitor confirmation Reply-To remain **bc4supervisor@gmail.com** through `CAMPAIGN_EMAIL`. With the admin database configured, explicit campaign update requests are also saved to the subscriber list. Concerns and volunteer requests are never subscribed automatically. This site does not send recurring campaign updates.

The server validates request origin, size, fields, consent, and Turnstile hostname/action before calling Resend. Each accepted request sends a campaign notification with the visitor as Reply-To, then a plain-text confirmation with the campaign as Reply-To. The reply does not repeat visitor-supplied content. No contact details are written to application logs.

For concerns and volunteer requests, the UI shows success only when Resend accepts the campaign notification. For campaign update sign-ups, success requires durable subscriber storage; email notification failure does not erase an accepted subscription or ask the resident to sign up again. Provider acceptance does not prove inbox delivery; check Resend delivery events during the live test. If only the confirmation fails, the visitor is told the campaign received the request and not to resubmit. If a network failure makes delivery uncertain, the UI asks visitors to contact the campaign before retrying.

Until runtime configuration is complete, the form stays hidden and the direct email remains available. There is no development bypass for server-side spam checks.

## Production setup — Cloudflare Workers

1. Confirm the existing Worker name matches `wrangler.jsonc` (`boardofsupers`), and preserve the existing production domain/routes. If the site currently uses GitHub Pages, it needs a backend deployment or migration before this form can run. If it uses Cloudflare Pages, adapt the deployment to Pages Functions rather than publishing static assets alone.
2. In Resend, verify a domain you control and choose a sender such as `Dr. Bridget Charles Campaign <campaign@YOUR_VERIFIED_DOMAIN>`. The recipient and public campaign Reply-To are separate from the authenticated sender; keep `MAIL_FROM` on an existing Resend-verified domain. Use a sending key authorized for that domain.
3. Create a Cloudflare Turnstile widget for the exact production hostname(s).
4. Set these production values in the Worker's Settings → Variables and Secrets. Encrypt API keys and the Turnstile secret. Never put secret values into HTML, Git, build logs, or chat:

| Name | Value |
| --- | --- |
| `RESEND_API_KEY` | Resend sending API key (secret) |
| `MAIL_FROM` | Verified sender, including campaign display name |
| `TURNSTILE_SITE_KEY` | Turnstile public site key |
| `TURNSTILE_SECRET_KEY` | Turnstile secret (secret) |
| `CAMPAIGN_EMAIL` | `bc4supervisor@gmail.com` (public campaign contact / confirmation Reply-To) |
| `CONTACT_RECIPIENT_EMAIL` | `hligon@getsparqd.com` (temporary submission recipient, already in Wrangler vars) |

The contact form is available only when **all four** runtime settings are present: `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, and `MAIL_FROM`. Turnstile keys by themselves do not enable delivery. Store `RESEND_API_KEY` and `TURNSTILE_SECRET_KEY` as encrypted secrets on the **boardofsupers production Worker**, rather than only in Build variables or Previews Base. `MAIL_FROM` must use a Resend-verified sending domain; it is separate from the submission recipient `hligon@getsparqd.com`. Do not paste secret values into chat or commit them.

`keep_vars: true` preserves non-secret runtime settings added through the Cloudflare dashboard during subsequent Wrangler deployments. Values explicitly listed in `vars` still come from this file; encrypted secrets remain managed in Cloudflare. This also preserves dashboard-configured Access settings such as `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, and `ADMIN_EMAILS`.

For local development, put the same values in a gitignored `.dev.vars` file. Turnstile's allowed hostname must match the local URL, and server validation stays enabled. Do not use dummy keys in production.

5. Run `npm ci`, `npm test`, then `npm run deploy`. For Cloudflare Git builds, use build command `npm run build` and deploy command `npx wrangler deploy`. Keep the committed lockfile so `npm ci` works.
6. Open the production contact section and submit each request type using a real test inbox. Confirm the campaign notification arrives at hligon@getsparqd.com, its Reply button addresses the submitter, and the submitter receives an acknowledgement whose Reply button addresses the campaign. Confirm inbox/spam placement and Resend delivery events. Test validation, update consent, and mobile layout before announcing launch.

## Content and assets

The biography opens with the supplied Rockville and government-service statement. The mission reproduces the supplied copy. Seven priority cards cover schools, farmland, growth, spending, emergency response, broadband, and public input. Official Virginia voter information remains linked.

The candidate portrait is the supplied `DrBree.JPG`; see [ASSET_CREDITS.md](ASSET_CREDITS.md). Biographical background comes from [B3U](https://b3unstoppable.net/about/). Campaign committee details and any required authorization wording must be supplied by the campaign; they are not invented here.


## Campaign admin — two pages only

`/admin` opens **Traffic Analytics** and **Subscribers** in a shared responsive shell. The design uses the campaign's navy, gold, typography, star motif, and Dr. Bridget Charles identity. No B3U branding or other admin modules are included.

- **Traffic Analytics**: real daily page-view counts, 7/30-day periods, daily average, top pages, accessible daily totals, and refresh. This is currently a single-page site, so `/` is its only tracked page. Counts start after database setup and deployment. Reloads count; these are not unique-visitor counts, and browser privacy preferences are respected. IP addresses, visitor cookies, user agents, query strings, and personal details are not collected by this tracker.
- **Subscribers**: explicit update sign-ups, name/email search, 25-row pagination, and CSV download of the **complete matching list**, including the original sign-up timestamp and consent version. Names and email addresses remain private. Export records the administrator identity and timestamp in Worker logs, without subscriber contents. CSV cells are escaped and spreadsheet formula prefixes are neutralized.

Earlier update requests existed only as campaign emails. They are not retroactively imported, and unrelated contact or volunteer submissions never appear in the subscriber list. Duplicate sign-ups are normalized by email and keep the original consent record. The pages have no subscriber editing, sending, inbox, or campaign content controls. Requests to stop receiving updates go to the campaign email; the campaign must remove those addresses from its stored/exported list and any external sending service before sending further updates.

### One-time Cloudflare setup

1. Authenticate Wrangler to the existing campaign Cloudflare account. Create a dedicated database and let Wrangler add the real binding/ID to `wrangler.jsonc`:

   ```sh
   npx wrangler d1 create boardofsupers-admin --binding CAMPAIGN_DB --update-config
   npx wrangler d1 migrations apply boardofsupers-admin --remote
   ```

   The SQL migration is in `migrations/0001_campaign_admin.sql`. Keep the resulting `d1_databases` entry in deployment configuration. Use `--local` instead of `--remote` for a local database. No production database ID is invented in this repository; until this step, the admin APIs report unavailable and contact requests for concerns/volunteering continue to work. The update sign-up option is disabled until a database binding exists.

2. Create one **self-hosted Cloudflare Access application** for the campaign hostname with these application paths: `/admin/analytics`, `/admin/subscribers`, and `/api/admin/*`. Include trailing slash variants when entering the path rules. Keep `/admin` and `/admin/login` public so the campaign-branded sign-in page can load. Configure its Allow policy for the specific campaign administrators' email addresses, using Google or email one-time PIN as desired. Do not protect the public contact form or `/api/traffic` with Access. Use the **same application audience** for both the admin pages and API paths.
3. Add the following non-secret Worker values to `vars` in `wrangler.jsonc`, and also to a gitignored `.dev.vars` for local development (see `.dev.vars.example`). Keeping them in Wrangler configuration preserves them on later deployments:

   | Variable | Required value |
   | --- | --- |
   | `CF_ACCESS_TEAM_DOMAIN` | The actual team hostname, such as `your-team.cloudflareaccess.com` |
   | `CF_ACCESS_AUD` | That Access application's audience (AUD) tag |
   | `ADMIN_EMAILS` | Comma-separated email allowlist matching the Access policy |

   Start with the approved campaign administrator(s), such as `bc4supervisor@gmail.com` if authorized. Neither a plain email header nor an unverified JWT grants access. The Worker checks the Access RSA signature, trusted issuer, audience, expiry, and email allowlist on every admin page/API request. Missing configuration denies data access. There is no development auth bypass. Local full-page tests can use locally signed test identities and mock certificates outside production code, as the test suite does.
4. Run `npm test`, `npm run build`, and `npx wrangler deploy --dry-run`. Apply the remote migration **before** deploying the new Worker. Then run `npm run deploy` when the existing domain and configuration are ready.
5. Test production sign-in, sign-out, denied email addresses, expired sessions, both pages on desktop/mobile, and a consented update sign-up. Verify the new record appears in CSV and unrelated requests do not. Open the public page and confirm the daily view count changes. Check initial empty states before any production sign-ups or traffic are collected.

All admin responses are private/no-store. Read-only reporting/export endpoints validate authentication independently of the edge application. The asset build includes only public files; Worker source, migrations, tests, and configuration are not served as assets. Only the two admin pages and essential sign-in/account controls are exposed.


## Search and AI discovery — bcharles4supervisor.com

The canonical public URL is **https://bcharles4supervisor.com/**. Wrangler routes include the apex and `www` custom domains; the domain must be active in the existing Cloudflare account before deploying. Public GET/HEAD requests to the `www` alias, HTTP apex, or `/index.html` redirect permanently to the HTTPS apex while preserving campaign query parameters. APIs and authenticated routes retain their request origin.

The public HTML includes the campaign title/description, canonical URL, Open Graph and Twitter previews, the existing portrait and its dimensions, a branded favicon, direct font loading with preconnects, and a linked JSON-LD graph for Person, WebSite, WebPage, page sections, and ImageObject. Structured facts reflect the visible candidate/office/location information; they do not invent election dates, endorsements, social profiles, street addresses, or an elected position. Campaign messaging is unchanged.

`robots.txt` permits public crawling (including search/AI search bots that obey the wildcard group) and excludes admin/API paths. `sitemap.xml` contains the single canonical page, with no private URLs or fragment-only entries. Admin/API responses have noindex headers. Preview/Workers hostnames receive noindex headers and a disallow-all robots file; the production sitemap and canonical URL continue to point to the real domain. Robots directives do not replace the existing admin authentication.

Google's [AI search guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) emphasizes normal SEO and accessible, accurate content. OpenAI's [crawler documentation](https://developers.openai.com/api/docs/bots) describes OAI-SearchBot's role in ChatGPT search. The site allows public search discovery without a special AI-only page or unsupported ranking promises. No crawler training preferences were changed.

After production deployment, verify the domain in Google Search Console and Bing Webmaster Tools, submit `https://bcharles4supervisor.com/sitemap.xml`, and inspect the homepage/canonical URL and social previews. If Cloudflare security settings challenge legitimate search crawlers, review those settings in the account; robots.txt cannot override an edge block. Search-engine indexing, domain DNS/activation, and live delivery have not been verified by local tests.

### Email validation and routing

The browser and Worker import the same `email-validation.js` policy. It trims surrounding spaces, normalizes domain case, permits plus tags, and rejects incomplete/multiple addresses, malformed domain labels, repeated local-part dots, overlength values, and control/header-injection characters. It does not guess corrections or verify mailbox ownership/existence. Visitors see an inline error, an accessible invalid state, and focus on the email field before a send attempt. Invalid email API requests return HTTP 400 with `field: email` before Turnstile, database writes, or email sending. Non-JSON/server and uncertain network failures display a safe retry/contact message without clearing the form.

Change `CONTACT_RECIPIENT_EMAIL` in Wrangler configuration when temporary routing is over. Setting this variable does not grant admin access, change the public contact address, or change the verified sending domain. Add **bcharles4supervisor.com** (and `www` if served) to the existing Turnstile widget hostname allowlist before the live form test. Apply the database migration and Access setup above before testing the two admin pages.
