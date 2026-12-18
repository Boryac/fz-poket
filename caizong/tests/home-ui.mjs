// node caizong/tests/home-ui.mjs  (BROWSER_CHANNEL=msedge for installed Edge)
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
  server: { hmr: false, watch: null, host: '127.0.0.1', port: 55261, strictPort: false },
  plugins: [
    {
      name: 'fixture-home',
      enforce: 'pre',
      transform(_, id) {
        if (!id.endsWith('/src/main.tsx')) return;
        return `
 import {createRoot} from 'react-dom/client'
 import './styles/global.css'
 import './features'
 import {useScene} from './game/sceneState'
 import {BEHAVIOR_SPOTS} from './game/caizongBehavior'
 window.visitSpot=i=>{
   const spot=BEHAVIOR_SPOTS[i%BEHAVIOR_SPOTS.length]
   const scene=useScene.getState()
   if(scene.scene!==spot.scene)scene.setScene(spot.scene)
   scene.applySpot(spot)
 }
 import {HomeScreen} from './screens/HomeScreen'
 import {TopBar} from './components/TopBar'
 import {useGame} from './game/store'
 import {POSTCARDS} from './game/data'
 const cards=POSTCARDS.slice(0,3).map(p=>p.id)
 useGame.setState({furniture:{owned:['teaTable','rockingChair','lantern'],placed:['teaTable','rockingChair','lantern']},pantry:{greens:9,pumpkin:9,radish:9},meals:{guobianhu:1},postcards:cards,wall:cards,garden:{plots:['greens','radish','pumpkin'].map(seedId=>({seedId,plantedAt:1}))}})
 window.dishes=()=>useGame.getState().meals.guobianhu
 window.remaining=()=>useGame.getState().garden.plots.filter(Boolean).length
 const noop=()=>{}
 createRoot(document.querySelector('#root')).render(<div className="app-bg"><div className="phone"><div className="phone-inner"><HomeScreen onFurnish={noop} onNavigate={noop} onBuild={noop} onOpenMail={noop} onOpenReturn={noop} notify={noop}/><TopBar tab="home" notify={noop}/></div></div></div>)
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
    [360, 800],
    [844, 390],
    [768, 1024],
    [1920, 1080],
    [2560, 1080],
    [1440, 900],
  ]) {
    if (process.env.CZ_SOAK && width !== 1440) continue;
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 390 });
    page.setDefaultTimeout(9000);
    page.on('pageerror', (e) => console.log(e.message) || errors.push(e.message));
    await page.route('**/api/**', (r) => r.abort());
    await page.route('**/fonts/**', (r) => r.abort());
    const url = server.resolvedUrls.local[0];
    const shot = async (name) => {
      await page.waitForTimeout(360);
      await page.screenshot({ path: out + name + '-' + width + '.png' });
    };
    await page.goto(url);
    await page.locator('.cz-actor[style]').waitFor();
    await page.waitForTimeout(500);
    if (width === 1440 || width === 390) await page.waitForTimeout(2300);
    await shot('home');
    for (const selector of ['.hotspot-pack', '.hotspot-album', '.hotspot-stove', '.cz-actor']) {
      const r = await page.locator(selector).boundingBox();
      assert(r.x + r.width / 2 > 0 && r.x + r.width / 2 < width && r.y + r.height / 2 < height, selector);
    }
    await page.locator('.cz-actor').click();
    await page.locator('.hotspot-table').click();
    await page.locator('.life-meals button').first().click();
    assert.equal(await page.evaluate(() => window.dishes()), 0);
    await shot('meal');
    await page.locator('.hotspot-stove').click();
    await page.locator('.meal-row button').first().click();
    assert.equal(await page.evaluate(() => window.dishes()), 1);
    await page.locator('.sheet-head button').click();
    await page.getByRole('button', { name: '去庭院', exact: true }).last().click();
    await page.locator('.yard-patch').waitFor();
    await page.waitForTimeout(500);
    await shot('yard');
    const r = await page.locator('.yard-patch').boundingBox();
    const y = r.y + r.height * 0.65;
    if (width === 390) {
      const c = await page.context().newCDPSession(page);
      for (const [type, f] of [
        ['touchStart', 0.12],
        ['touchMove', 0.5],
        ['touchMove', 0.87],
        ['touchEnd', 0],
      ])
        await c.send('Input.dispatchTouchEvent', { type, touchPoints: f ? [{ x: r.x + r.width * f, y }] : [] });
    } else {
      await page.mouse.move(r.x + r.width * 0.12, y);
      await page.mouse.down();
      await page.mouse.move(r.x + r.width * 0.88, y, { steps: 10 });
      await page.mouse.up();
    }
    await page.waitForFunction(() => window.remaining() === 0);
    if (process.env.CZ_SOAK && width === 1440) {
      const result = await page.evaluate(async () => {
        let samples = 0,
          empty = 0;
        const actions = new Set();
        const tick = setInterval(() => {
          const button = document.querySelector('.cz-actor');
          const canvas = button?.querySelector('canvas');
          if (!canvas) return;
          actions.add([...button.classList].find((s) => s.startsWith('action-')));
          const data = canvas.getContext('2d').getImageData(0, 0, 320, 310).data;
          samples++;
          if (!data.some((v, i) => i % 4 === 3 && v > 128)) empty++;
        }, 120);
        for (let i = 0; i < 60; i++) {
          window.visitSpot(i);
          await new Promise((r) => setTimeout(r, 5000));
        }
        clearInterval(tick);
        return { samples, empty, actions: [...actions] };
      });
      console.log(result);
      assert(result.samples > 1000 && result.empty === 0 && result.actions.length >= 12);
    }
    await page.close();
    console.log(width, 'OK');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
