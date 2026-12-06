import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Cross-language odds consistency (CI gate).
 *
 * Three sources must agree:
 *   1. shared/odds.json       — the published odds (single source of truth)
 *   2. shared/openapi.yaml     — the /odds contract schema
 *   3. engine/crates/fz-core/src/lib.rs — PackType::weights()
 *   4. web/src/data/cards.ts   — current card pool coverage
 *
 * Run: node --test tests/unit-contract/  (Node native test runner)
 */

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

const odds = JSON.parse(readFileSync(`${repoRoot}shared/odds.json`, 'utf8')) as {
  currentCardCount: number;
  packs: Record<string, { weights: Record<string, number>; countMin: number; countMax: number }>;
};

const openapi = readFileSync(`${repoRoot}shared/openapi.yaml`, 'utf8');

const engineLib = readFileSync(`${repoRoot}engine/crates/fz-core/src/lib.rs`, 'utf8');

const cardsSrc = readFileSync(`${repoRoot}web/src/data/cards.ts`, 'utf8');

const webPublicOdds = JSON.parse(
  readFileSync(`${repoRoot}web/public/odds.json`, 'utf8'),
) as typeof odds;

const edgeContentOdds = JSON.parse(
  readFileSync(`${repoRoot}edge/internal/api/content/odds.json`, 'utf8'),
) as typeof odds;

/** Extract weights from the Rust weights() match arm for a pack type. */
function engineWeights(packType: string): Record<string, number> {
  const arm = engineLib.match(new RegExp(`PackType::${packType} => &\\[([\\s\\S]*?)\\]`,));
  assert.ok(arm, `engine weights arm for ${packType} not found`);
  const weights: Record<string, number> = {};
  for (const m of arm[1].matchAll(/\((Rarity::\w+),\s*([\d.]+)\)/g)) {
    const name = m[1].replace('Rarity::', '').toUpperCase();
    weights[name] = Number(m[2]);
  }
  return weights;
}

/** Compare only the rarities both sources declare; zero weights are optional. */
function assertWeightsMatch(published: Record<string, number>, engine: Record<string, number>, packType: string) {
  for (const [rarity, weight] of Object.entries(published)) {
    if (weight === 0) continue; // current pool has no R cards; zero weight is documentation
    assert.ok(rarity in engine, `${packType} engine missing rarity ${rarity}`);
    assert.ok(
      Math.abs(engine[rarity] - weight) < 1e-9,
      `${packType} ${rarity}: odds.json ${weight} vs engine ${engine[rarity]}`,
    );
  }
  // Every engine rarity with non-zero weight must be published.
  for (const [rarity, weight] of Object.entries(engine)) {
    if (weight === 0) continue;
    assert.ok(
      Math.abs((published[rarity] ?? 0) - weight) < 1e-9,
      `${packType} ${rarity}: engine ${weight} not published in odds.json`,
    );
  }
}

test('odds.json weights match engine weights for S/A/B packs', () => {
  for (const packType of ['S', 'A', 'B'] as const) {
    assertWeightsMatch(odds.packs[packType].weights, engineWeights(packType), packType);
  }
});

test('odds.json pack counts match engine count_range', () => {
  const engineCountRange = (packType: string): [number, number] => {
    const arm = engineLib.match(new RegExp(`PackType::${packType} => \\((\\d+), (\\d+)\\)`));
    assert.ok(arm, `engine count_range for ${packType} not found`);
    return [Number(arm[1]), Number(arm[2])];
  };
  for (const type of ['S', 'A', 'B'] as const) {
    const [min, max] = engineCountRange(type);
    assert.equal(odds.packs[type].countMin, min, `${type} countMin`);
    assert.equal(odds.packs[type].countMax, max, `${type} countMax`);
  }
});

test('odds.json probabilities sum to 1 per pack', () => {
  for (const [type, pack] of Object.entries(odds.packs)) {
    const sum = Object.values(pack.weights).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `${type} weights sum ${sum}, expected 1`);
  }
});

test('published odds copies match shared/odds.json', () => {
  assert.deepEqual(webPublicOdds, odds, 'web/public/odds.json must match shared/odds.json');
  assert.deepEqual(
    edgeContentOdds,
    odds,
    'edge/internal/api/content/odds.json must match shared/odds.json',
  );
});

test('duplicate decompose dust values stay at SSR 60 / UR 120', () => {
  const economy = (odds as typeof odds & {
    economy?: { dustPerDuplicate: Record<string, number>; dailyDecomposeLimit: number; ssrDuplicateGoesToSet: boolean };
  }).economy;
  assert.ok(economy, 'odds.json missing economy block');
  assert.equal(economy!.dustPerDuplicate.SSR, 60);
  assert.equal(economy!.dustPerDuplicate.UR, 120);
  assert.equal(economy!.dailyDecomposeLimit, 300);
  assert.equal(economy!.ssrDuplicateGoesToSet, false);
});

test('openapi.yaml declares the /odds endpoint and weight keys', () => {
  assert.ok(openapi.includes('/odds:'), 'openapi.yaml missing /odds path');
  assert.ok(openapi.includes('configVersion'), 'openapi.yaml missing configVersion');
  for (const key of ['N', 'SR', 'SSR', 'UR']) {
    assert.ok(openapi.includes(`${key}: { type: number }`), `openapi.yaml missing weight key ${key}`);
  }
});

test('web card pool covers every rarity drawn by the S pack', () => {
  const ids = [...cardsSrc.matchAll(/id: '(card-[^']+)'/g)].map((m) => m[1]);
  assert.ok(ids.length >= odds.currentCardCount, `current pool has ${ids.length} cards, odds.json expects ${odds.currentCardCount}`);
  const rarities = new Set([...cardsSrc.matchAll(/rarity: '(\w+)'/g)].map((m) => m[1]));
  for (const rarity of ['N', 'R', 'SR', 'SSR', 'UR']) {
    assert.ok(rarities.has(rarity), `current pool missing rarity ${rarity}`);
  }
});
