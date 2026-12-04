import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

function readJson(path: string) {
  return JSON.parse(readFileSync(`${repoRoot}${path}`, 'utf8'));
}

const shared = readJson('shared/shop.json');
const edge = readJson('edge/internal/api/content/shop.json');

test('shop catalog is synced between shared and edge content', () => {
  assert.deepEqual(edge, shared);
  assert.ok(Array.isArray(shared.items) && shared.items.length >= 2);
  const ids = new Set(shared.items.map((item: { id: string }) => item.id));
  assert.ok(ids.has('lucky-charm'));
  assert.ok(ids.has('treasure-charm'));
  for (const item of shared.items) {
    assert.ok(item.price > 0, `${item.id} price`);
    assert.ok(item.effect?.type, `${item.id} effect`);
  }
});
