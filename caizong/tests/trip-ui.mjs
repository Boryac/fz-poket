// node caizong/tests/trip-ui.mjs  (BROWSER_CHANNEL=msedge for installed Edge)
// Replace the dev entry only in this process. No accounts, backend, or persisted fixtures.
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const root = fileURLToPath(new URL('../', import.meta.url));
const out = root + '../.integration-logs/caizong/';
await mkdir(out, { recursive: true });
const server = await createServer({
  root,
  server: { host: '127.0.0.1', port: 55251, strictPort: false },
  plugins: [
    {
      name: 'fixture-trip',
      enforce: 'pre',
      transform(_, id) {
        if (!id.endsWith('/src/main.tsx')) return;
        return `
 import {createRoot} from 'react-dom/client'
 import './styles/global.css'
 import './features'
 import {TripScreen} from './screens/TripScreen'
 import {AlbumScreen} from './screens/AlbumScreen'
 import {ReturnSheet} from './components/ReturnSheet'
 import {useGame} from './game/store'
 import {POSTCARDS} from './game/data'
 const root=createRoot(document.querySelector('#root'))
 const cards=POSTCARDS.slice(0,15).map(p=>p.id)
 useGame.setState({items:{...useGame.getState().items,food:1,umbrella:2,tea:2,map:1},postcards:cards})
 window.arrive=()=>useGame.setState(({trip})=>({trip:{...trip,departedAt:0,loot:[{kind:'postcard',postcardId:POSTCARDS.findLast(p=>p.rarity==='UR').id}]}}))
 function claim(){
 const state=useGame.getState()
 const loot=state.claimTrip()
 if(!loot||state.claimTrip()!==null) throw Error('Invalid settlement')
 root.render(<ReturnSheet open loot={loot} journey={state.trip.journey} mail={[]} onClose={()=>{}}/>)
 }
 root.render(location.search==='?album'?<AlbumScreen notify={()=>{}}/>:<TripScreen onClaim={claim} notify={()=>{}}/>)
 `;
      },
    },
  ],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
  const errors = [];
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 390 });
    page.setDefaultTimeout(5000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/api/**', (r) => r.abort());
    await page.route('**/fonts/**', (r) => r.abort());
    const url = server.resolvedUrls.local[0];
    const shot = async (name) => {
      await page.waitForTimeout(360);
      await page.screenshot({ path: out + name + '-' + width + '.png' });
    };
    await page.goto(url);
    const umbrella = page.locator('.cz-stock button').nth(1);
    await umbrella.dragTo(page.locator('.cz-bag [data-cz-slot=map]'));
    assert.equal(await umbrella.getAttribute('aria-pressed'), 'false');
    await umbrella.dragTo(page.locator('.cz-bag [data-cz-slot=umbrella]'));
    assert.equal(await umbrella.getAttribute('aria-pressed'), 'true');
    await shot('packing');
    const go = page.locator('.cz-pack-controls button');
    if (width === 390) await go.tap();
    else await go.click();
    await page.locator('.cz-depart').click();
    await shot('map');
    await page.locator('.cz-land button').first().click();
    await page.locator('.sheet-head button').click();
    await page.locator('.cz-zoom button').last().click();
    await page.evaluate(() => window.arrive());
    await page.locator('.trip-claim').click();
    await shot('welcome');
    await page.locator('.cz-unpack').click();
    await page.locator('.cz-skip').click();
    await page.locator('.cz-rare').waitFor();
    await page.locator('.cz-haul .cz-turn-print').click();
    await shot('return');
    await page.goto(url + '?album');
    await page.getByRole('button', { name: '下一页' }).click();
    await shot('album');
    await page.locator('.cz-leaf .postcard').first().click();
    await page.locator('.cz-turn-print').click();
    assert.equal(await page.locator('.cz-turn-print').getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: '挂到照片墙' }).click();
    await page.getByRole('button', { name: '已挂在小屋' }).waitFor();
    await page.close();
    console.log(width, 'OK');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
