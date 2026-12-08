import { mkdir, copyFile, rm } from 'node:fs/promises';
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
for (const file of ['index.html', 'site.js', '_headers', 'DrBree.JPG', 'contact.js', 'email-validation.js', 'traffic.js', 'admin.css', 'admin.js', 'admin-favicon.svg', 'robots.txt', 'sitemap.xml']) await copyFile(file, `dist/${file}`);
console.log('Built public assets in dist/');
