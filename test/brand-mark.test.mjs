import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('the favicon uses the same mountain paths as the header mark', async () => {
  const [favicon, mark] = await Promise.all([
    readFile(new URL('../public/favicon.svg', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/BrandMark.jsx', import.meta.url), 'utf8')
  ]);
  const paths = source => [...source.matchAll(/<path\s+d="([^"]+)"/g)].map(match => match[1]);
  assert.ok(paths(mark).length > 0);
  assert.deepEqual(paths(favicon), paths(mark));
});
