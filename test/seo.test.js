import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleRequest } from '../src/worker.js';
import { SITE_ORIGIN } from '../src/site-config.js';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const assets = { ASSETS: { fetch: async () => new Response('asset', { headers: { 'Content-Type': 'text/html' } }) } };
test('canonical, sitemap and social metadata agree on the real campaign domain', () => {
 const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)[1];
 assert.equal(canonical, `${SITE_ORIGIN}/`);
 const sitemap = readFileSync(new URL('../sitemap.xml', import.meta.url), 'utf8');
 const locations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
 assert.deepEqual(locations, [canonical]);
 for (const match of html.matchAll(/<meta (?:property|name)="(?:og:url|og:image|twitter:image)" content="([^"]+)"/g)) assert.equal(new URL(match[1]).origin, SITE_ORIGIN);
 assert.match(html, /<meta name="description" content="[^"]*Hanover County Board of Supervisors, South Anna District/);
 assert.equal((html.match(/<h1[ >]/g) || []).length, 1);
});
test('machine-readable identity refers to visible facts, sections and an actual image', () => {
 const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
 const person = graph.find(node => node['@type'] === 'Person');
 assert.equal(person.name, 'Dr. Bridget Charles');
 assert.match(person.jobTitle, /^Candidate for /);
 assert.match(html, new RegExp(person.jobTitle.replaceAll('.', '\\.')));
 const page = graph.find(node => node['@type'] === 'WebPage');
 assert.equal(page.mainEntity['@id'], person['@id']);
 for (const section of page.hasPart) assert.ok(html.includes(`id="${new URL(section['@id']).hash.slice(1)}"`));
 assert.equal(graph.find(node => node['@type'] === 'ImageObject').url, `${SITE_ORIGIN}/DrBree.JPG`);
 assert.ok(readFileSync(new URL('../DrBree.JPG', import.meta.url)).length > 0);
 assert.doesNotMatch(JSON.stringify(graph), /hligon@getsparqd|streetAddress|ElectionEvent/);
});
test('crawler rules permit public discovery and exclude admin/API paths', () => {
 const robots = readFileSync(new URL('../robots.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // normalize CRLF from Windows checkouts
 assert.match(robots, /User-agent: \*\nAllow: \/\n/);
 assert.match(robots, /Disallow: \/admin\//);
 assert.match(robots, /Disallow: \/api\//);
 assert.ok(robots.includes(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`));
});
test('canonical redirects preserve campaign query strings without redirecting form writes', async () => {
 for (const [input, expected] of [
  ['https://www.bcharles4supervisor.com/?utm_source=email', `${SITE_ORIGIN}/?utm_source=email`],
  ['http://bcharles4supervisor.com/', `${SITE_ORIGIN}/`],
  [`${SITE_ORIGIN}/index.html?utm_source=email`, `${SITE_ORIGIN}/?utm_source=email`],
 ]) {
  const response = await handleRequest(new Request(input), assets);
  assert.equal(response.status, 308); assert.equal(response.headers.get('Location'), expected);
 }
 const canonical = await handleRequest(new Request(SITE_ORIGIN + '/'), assets);
 assert.equal(canonical.status, 200); assert.equal(canonical.headers.get('X-Robots-Tag'), null);
 const config = await handleRequest(new Request('https://www.bcharles4supervisor.com/api/contact/config'), assets);
 assert.equal(config.status, 200); assert.equal(config.headers.get('Location'), null);
});
test('preview hosts are noindex and robots/private API responses cannot be indexed', async () => {
 const preview = await handleRequest(new Request('https://boardofsupers.example.workers.dev/'), assets);
 assert.match(preview.headers.get('X-Robots-Tag'), /noindex/);
 const robots = await handleRequest(new Request('https://boardofsupers.example.workers.dev/robots.txt'), assets);
 assert.equal(await robots.text(), 'User-agent: *\nDisallow: /\n');
 const api = await handleRequest(new Request(SITE_ORIGIN + '/api/contact/config'), assets);
 assert.match(api.headers.get('X-Robots-Tag'), /noindex/);
 const login = await handleRequest(new Request(SITE_ORIGIN + '/admin/login'), assets);
 assert.match(login.headers.get('X-Robots-Tag'), /noindex/);
});
