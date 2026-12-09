import { mkdir, copyFile, rm, readFile, writeFile } from 'node:fs/promises';
import { execSync } from 'node:child_process';
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
for (const file of ['index.html', 'site.js', '_headers', 'DrBree.JPG', 'contact.js', 'email-validation.js', 'traffic.js', 'admin.css', 'admin.js', 'admin-favicon.svg', 'robots.txt', 'sitemap.xml']) await copyFile(file, `dist/${file}`);
// Stamp the sitemap with the last commit date of the page content
try {
  const lastmod = execSync('git log -1 --format=%cs -- index.html', { encoding: 'utf8' }).trim();
  if (lastmod) await writeFile('dist/sitemap.xml', (await readFile('sitemap.xml', 'utf8')).replace('</loc>', `</loc><lastmod>${lastmod}</lastmod>`));
} catch { /* no git available: ship sitemap without lastmod */ }
console.log('Built public assets in dist/');
