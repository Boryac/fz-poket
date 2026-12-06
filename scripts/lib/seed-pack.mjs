// Shared seeding helpers for real-mode UI scripts. Requires edge :8080.
import { readFileSync } from 'node:fs';

const POI_DATA = JSON.parse(
  readFileSync(new URL('../../edge/internal/api/content/pois.json', import.meta.url), 'utf8'),
);

/** Representative coordinates for the POIs used by UI scripts（GCJ-02）。 */
export const POI_CENTERS = Object.fromEntries(POI_DATA.map((poi) => [poi.id, { lat: poi.lat, lng: poi.lng }]));
export const POI_CENTER = POI_CENTERS['poi-sanfang'];

/** Samples covering a full 90s inside the target POI fence. */
export function fencedSamples(seconds = 90, center = POI_CENTER) {
  const start = Date.now() - (seconds + 5) * 1000;
  return Array.from({ length: seconds + 1 }, (_, i) => ({
    lat: center.lat + (i % 2 === 0 ? 0.000005 : -0.000005),
    lng: center.lng + (i % 3 === 0 ? 0.000003 : -0.000003),
    accuracyM: 12,
    speedKmh: 0.4,
    tMs: start + i * 1000,
  }));
}

/** Drive the real checkin API and return the granted pack id. */
export async function seedPack(request, base, poiId = 'poi-sanfang') {
  const bootRes = await request.get(`${base}/api/v1/bootstrap`);
  if (!bootRes.ok()) throw new Error(`bootstrap failed: ${bootRes.status()}`);
  const boot = await bootRes.json();
  const headers = { 'x-csrf-token': boot.csrfToken };
  const startRes = await request.post(`${base}/api/v1/checkins`, { headers, data: { poiId } });
  if (!startRes.ok()) throw new Error(`start checkin failed: ${startRes.status()}`);
  const checkin = await startRes.json();
  const center = POI_CENTERS[poiId] ?? POI_CENTER;
  const staySec = Number(checkin.stay_sec ?? checkin.staySec ?? 900);
  const completeRes = await request.post(`${base}/api/v1/checkins/${checkin.id}/complete`, {
    headers,
    data: { samples: fencedSamples(staySec + 2, center) },
  });
  if (!completeRes.ok()) throw new Error(`complete checkin failed: ${completeRes.status()}`);
  const result = await completeRes.json();
  if (!result.packId) throw new Error(`no pack granted: ${JSON.stringify(result)}`);
  return { packId: result.packId, staySec: checkin.stay_sec };
}

/** Open + settle a pack through the API, leaving it in the opened state. */
export async function openAndSettlePack(request, base, packId) {
  const boot = await (await request.get(`${base}/api/v1/bootstrap`)).json();
  const headers = { 'x-csrf-token': boot.csrfToken };
  const openRes = await request.post(`${base}/api/v1/packs/${packId}/open`, { headers });
  if (!openRes.ok()) throw new Error(`open pack failed: ${openRes.status()}`);
  const settleRes = await request.post(`${base}/api/v1/packs/${packId}/settle`, { headers });
  if (!settleRes.ok()) throw new Error(`settle pack failed: ${settleRes.status()}`);
}

/** Drag the pack seal across the strip to tear it open. */
export async function tearPack(page) {
  const box = await page.locator('.pack-wrap').boundingBox();
  if (!box) throw new Error('pack-wrap not found');
  const y = box.y + 9;
  const x0 = box.x + box.width - 7;
  const x1 = box.x + 3;
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 28; i += 1) {
    await page.mouse.move(x0 + ((x1 - x0) * i) / 28, y + (i % 3), { steps: 1 });
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.waitForTimeout(1600);
}
