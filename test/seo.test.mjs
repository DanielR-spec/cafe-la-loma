import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('homepage metadata and crawlable introduction match the rendered homepage', async () => {
  const [html, app, home] = await Promise.all([
    read('../index.html'),
    read('../src/App.jsx'),
    read('../src/pages/Home.jsx')
  ]);
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  const description = html.match(/<meta name="description" content="([^"]+)"\s*\/>/)?.[1];

  assert.ok(title);
  assert.ok(description);
  assert.ok(app.includes(`'${title}'`));
  assert.ok(home.includes(description));
  assert.ok(html.includes(`<p>${description}</p>`));
  assert.match(html, /<link rel="canonical" href="https:\/\/cafelaloma\.co\/"\s*\/>/);

  const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(json);
  const structuredData = JSON.parse(json);
  assert.ok(structuredData['@graph'].some(item => item['@type'] === 'WebSite' && item.url === 'https://cafelaloma.co/'));
  assert.ok(structuredData['@graph'].some(item => item['@type'] === 'Organization' && item.name === 'Café La Loma'));
});

test('sitemap lists the canonical homepage without non-indexable hash routes', async () => {
  const [sitemap, robots] = await Promise.all([
    read('../public/sitemap.xml'),
    read('../public/robots.txt')
  ]);
  const locations = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(locations, ['https://cafelaloma.co/']);
  assert.match(robots, /^Sitemap: https:\/\/cafelaloma\.co\/sitemap\.xml$/m);
});
