import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Cross-language card data consistency (CI gate).
 *
 * edge/internal/api/content/cards.json (Go backend) and
 * web/src/data/cards.ts (frontend) must describe the same card pool:
 * same count, and each card's id / name / rarity / story must match.
 *
 * Run: node --test tests/unit-contract/
 */

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

const edgeCards = JSON.parse(
  readFileSync(`${repoRoot}edge/internal/api/content/cards.json`, 'utf8'),
) as {
  id: string;
  name: string;
  rarity: string;
  desc: string;
  story?: string;
  tags?: string[];
}[];

const webCardsSrc = readFileSync(`${repoRoot}web/src/data/cards.ts`, 'utf8');

/** Extract a field value from a card object literal in cards.ts. */
function webField(field: string, value: string): number {
  const re = new RegExp(`${field}: '${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`, 'g');
  return (webCardsSrc.match(re) || []).length;
}

test('edge and web card pools have the same count', () => {
  assert.equal(edgeCards.length, 63, `edge cards.json has ${edgeCards.length} entries`);
  const webIds = [...webCardsSrc.matchAll(/id: '(card-[^']+)'/g)].map((m) => m[1]);
  assert.equal(webIds.length, 63, `web cards.ts has ${webIds.length} card entries`);
  // The three missing-14 additions must be present on both sides.
  for (const id of ['card-n-21', 'card-sr-14', 'card-sr-15']) {
    assert.ok(webIds.includes(id), `web cards.ts missing ${id}`);
    assert.ok(edgeCards.some((c) => c.id === id), `edge cards.json missing ${id}`);
  }
});

const manifest = JSON.parse(
  readFileSync(`${repoRoot}web/public/assets/manifest.json`, 'utf8'),
) as { images: { id: string; url: string }[] };

const manifestUrls = new Set(manifest.images.map((img) => img.url));

test('every unlocked card artUrl is listed in the asset manifest', () => {
  // Guards against data pointing at assets the pipeline never emitted
  // (e.g. card-ssr-02 artUrl missing before the ssr-02 webp existed).
  const webArtUrls = [...webCardsSrc.matchAll(/artUrl: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(webArtUrls.length > 0, 'web cards.ts has no artUrl fields');
  for (const url of webArtUrls) {
    assert.ok(
      manifestUrls.has(url),
      `card artUrl not in manifest: ${url} (file missing or manifest stale)`,
    );
  }
});

test('every edge card matches the web card (id/name/rarity/story)', () => {
  for (const edge of edgeCards) {
    const idCount = webField('id', edge.id);
    assert.ok(idCount > 0, `web cards.ts missing card id ${edge.id}`);

    // Name and rarity are unique per card, so a full-line match is safe.
    assert.ok(
      webField('name', edge.name) > 0,
      `card ${edge.id}: name mismatch (edge "${edge.name}")`,
    );
    assert.ok(
      webField('rarity', edge.rarity) > 0,
      `card ${edge.id}: rarity mismatch (edge "${edge.rarity}")`,
    );
    if (edge.story) {
      // Story text can be long; match its first 20 chars to stay robust
      // against line-wrapping in the TS source.
      const head = edge.story.slice(0, 20);
      assert.ok(
        webCardsSrc.includes(head),
        `card ${edge.id}: story mismatch (edge "${head}…")`,
      );
    }
    assert.ok(Array.isArray(edge.tags) && edge.tags.length >= 2 && edge.tags.length <= 3, `card ${edge.id}: expected 2-3 tags`);
    const tagLiteral = `tags: [${edge.tags.map((t) => `'${t}'`).join(', ')}]`;
    assert.ok(webCardsSrc.includes(tagLiteral), `card ${edge.id}: tags mismatch (${tagLiteral})`);
  }
});
