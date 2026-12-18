// Run against a local edge instance with a disposable SQLite database.
import { chromium, expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { acceptPrivacy, registerTestAccount, skipStoryViaApi } from './lib/session.mjs';
import { tearPack } from './lib/seed-pack.mjs';

const base = process.env.UI_BASE;
if (!base || new URL(base).hostname !== '127.0.0.1' || !process.env.FZ_DB) throw Error('需要本地服务与测试库');
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL });
try {
  const ctx = await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  await acceptPrivacy(ctx);
  const {username} = await registerTestAccount(ctx.request,base);
  await skipStoryViaApi(ctx.request,base);
  const db = new DatabaseSync(process.env.FZ_DB);
  const {player_id} = db.prepare('SELECT player_id FROM accounts WHERE username=?').get(username);
  const ids = [1,2,3].map(n=>username+'-'+n);
  const cards = ['card-n-01','card-n-01','card-r-01-shoushan-stone'];
  for(const id of ids) db.prepare("INSERT INTO packs(id,player_id,pack_type,poi_id,seed,card_ids,status,granted_at,idempotency_key) VALUES (?,?,'B','poi-sanfang','test',?,'unopened',?,?)")
    .run(id,player_id,JSON.stringify(cards),Math.floor(Date.now()/1000),id);
  const count = () => db.prepare('SELECT COUNT(*) n FROM user_cards WHERE player_id=? AND settled=1').get(player_id).n;
  const before=count();
  const page=await ctx.newPage();
  page.setDefaultTimeout(12000);
  const posts=[];
  page.on('request',req=>{if(req.method()==='POST' && req.url().includes('/packs/'))posts.push(req.url())});
  const tear=async()=>{
    await page.locator('.pack-wrap').waitFor();
    await page.waitForTimeout(700);
    await tearPack(page);
    await page.getByText('已入库',{exact:true}).first().waitFor();
  };
  await page.goto(base+'/play/open/'+ids[0]);
  await tear();
  expect(count()).toBe(before+3);
  await page.getByLabel('返回',{exact:true}).first().click();
  await page.reload();
  expect(count()).toBe(before+3);
  await page.goto(base+'/play/open/'+ids[1]);
  await tear();
  await page.getByRole('button',{name:'一键全部翻开'}).click();
  await page.getByRole('link',{name:/查看结算/}).click();
  await page.getByText('继续抽卡',{exact:true}).waitFor();
  expect(count()).toBe(before+6);
  await page.waitForTimeout(650);
  await page.screenshot({path:'.integration-logs/instant-pc.png'});
  await page.getByText('继续抽卡',{exact:true}).click();
  await expect(page).toHaveURL(base+'/play/open/'+ids[2]);
  expect(count()).toBe(before+6);
  await tear();
  await page.getByRole('button',{name:'一键全部翻开'}).click();
  await page.getByRole('link',{name:/查看结算/}).click();
  await expect(page.locator('main ul li')).toHaveCount(3);
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByText('继续抽卡',{exact:true})).toHaveAttribute('href','/play/packs');
  await page.waitForTimeout(650);
  await page.screenshot({path:'.integration-logs/instant-phone.png'});
  await page.getByRole('button',{name:'确认入库'}).click();
  await expect(page).toHaveURL(base+'/play/packs');
  expect(count()).toBe(before+9);
  expect(posts).toEqual(ids.map(id=>base+'/api/v1/packs/'+id+'/open'));
  console.log('PASS 3 packs, 9 cards, no confirmation writes');
  db.close();
} finally { await browser.close(); }
