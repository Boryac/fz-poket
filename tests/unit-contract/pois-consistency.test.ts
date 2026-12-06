import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * POI data consistency (CI gate).
 *
 * edge/internal/api/content/pois.json and web/src/data/pois.ts must contain
 * exactly the same 20 POIs with identical GCJ-02 coordinates. Every card's
 * poiId must resolve, and the three removed generic B POIs must stay gone.
 *
 * Run: node --test tests/unit-contract/
 */

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

interface EdgePoi {
  id: string;
  lat: number;
  lng: number;
}

const edgePois = JSON.parse(
  readFileSync(`${repoRoot}edge/internal/api/content/pois.json`, 'utf8'),
) as EdgePoi[];

const webPoisSrc = readFileSync(`${repoRoot}web/src/data/pois.ts`, 'utf8');
const cardsSrc = readFileSync(`${repoRoot}web/src/data/cards.ts`, 'utf8');
const edgeCards = JSON.parse(
  readFileSync(`${repoRoot}edge/internal/api/content/cards.json`, 'utf8'),
) as { id: string; poiId?: string }[];

function webPois(): { id: string; lat: number; lng: number }[] {
  const out: { id: string; lat: number; lng: number }[] = [];
  for (const match of webPoisSrc.matchAll(/id: '([^']+)',[\s\S]*?lat: ([\d.]+),\s*lng: ([\d.]+)/g)) {
    out.push({ id: match[1], lat: Number(match[2]), lng: Number(match[3]) });
  }
  return out;
}

const web = webPois();

test('edge and web POI lists have the same 20 ids', () => {
  assert.equal(edgePois.length, 20, `edge pois.json has ${edgePois.length} entries`);
  assert.equal(web.length, 20, `web pois.ts has ${web.length} entries`);
  assert.deepEqual(new Set(edgePois.map((p) => p.id)), new Set(web.map((p) => p.id)));
});

test('coordinates match exactly between edge and web', () => {
  const byId = new Map(web.map((p) => [p.id, p]));
  for (const poi of edgePois) {
    const candidate = byId.get(poi.id);
    assert.ok(candidate, `web pois.ts missing ${poi.id}`);
    assert.ok(Math.abs(candidate.lat - poi.lat) < 1e-6, `${poi.id} lat mismatch`);
    assert.ok(Math.abs(candidate.lng - poi.lng) < 1e-6, `${poi.id} lng mismatch`);
  }
});

test('removed generic B POIs never come back', () => {
  const ids = new Set(edgePois.map((p) => p.id));
  for (const removed of ['poi-b-community', 'poi-b-oldshop', 'poi-b-metro']) {
    assert.ok(!ids.has(removed), `removed POI ${removed} still present`);
    assert.ok(!webPoisSrc.includes(`'${removed}'`), `web pois.ts still references ${removed}`);
  }
});

test('every card poiId resolves to an existing POI', () => {
  const ids = new Set(edgePois.map((p) => p.id));
  for (const card of edgeCards) {
    assert.ok(card.poiId && ids.has(card.poiId), `card ${card.id} has invalid poiId ${card.poiId}`);
  }
  for (const match of cardsSrc.matchAll(/poiId: '([^']+)'/g)) {
    assert.ok(ids.has(match[1]), `web card references missing poiId ${match[1]}`);
  }
});

test('key POIs stay within 30m of the verified survey fixture', () => {
  // fixture: GCJ-02 from OSM/Wikivoyage WGS-84 + repo conversion
  const fixture: Record<string, [number, number]> = {
    'poi-sanfang': [26.079386, 119.2967936],
    'poi-shangxiahang': [26.0528664, 119.3079049],
    'poi-yantai': [26.0448357, 119.313318],
    'poi-wuta': [26.0774115, 119.3003921],
    'poi-baita': [26.077779, 119.307694],
    'poi-zhongzhou': [26.0479864, 119.3136457],
    'poi-mawei': [25.9896514, 119.4465361],
    'poi-gushan': [26.0555609, 119.3955232],
    'poi-xihu': [26.0895346, 119.2946246],
    'poi-wenquan': [26.0975333, 119.3124273],
    'poi-yungtai-qingyun': [25.7540893, 118.982375],
    'poi-minhou-tanshi': [26.1435786, 119.1560339],
    'poi-minhou-xuefeng': [26.3970054, 119.0440994],
    'poi-fuqing-huangbo': [25.6422569, 119.2569907],
    'poi-fuqing-shizhu': [25.7256328, 119.2969323],
    'poi-minhou-wuhu': [25.9273164, 119.2922232],
    'poi-lianjiang-qida': [26.3696166, 119.8736796],
    'poi-luoyuan-she': [26.4367983, 119.5561522],
    'poi-minqing-honglin': [26.0925334, 118.7738252],
    'pingtan-beigang': [25.5837813, 119.8288814],
  };
  const byId = new Map(edgePois.map((p) => [p.id, p]));
  for (const [id, [lat, lng]] of Object.entries(fixture)) {
    const poi = byId.get(id);
    assert.ok(poi, `fixture POI ${id} missing`);
    // ~30m: 0.0003° latitude
    assert.ok(Math.abs(poi.lat - lat) < 0.0003, `${id} lat drifted`);
    assert.ok(Math.abs(poi.lng - lng) < 0.0003, `${id} lng drifted`);
  }
});
