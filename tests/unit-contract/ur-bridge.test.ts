import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** 菜总 UR 联动契约：菜总 UR 目录 id 必须存在于主程序卡池，服务端映射一致。
 *  2026-12-05 口径：5 张 UR 各配一个独特隐藏地点（特殊事件）。 */

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const caizongData = readFileSync(`${repoRoot}caizong/src/game/data.ts`, 'utf8');
const webCards = readFileSync(`${repoRoot}web/src/data/cards.ts`, 'utf8');
const edgeCards = readFileSync(`${repoRoot}edge/internal/api/content/cards.json`, 'utf8');
const caizongAPI = readFileSync(`${repoRoot}edge/internal/api/caizong.go`, 'utf8');
// gofmt 会对 map 值做对齐，契约匹配前归一化空白。
const caizongAPINorm = caizongAPI.replace(/\s+/g, ' ');
const specialBlock = caizongData.slice(caizongData.indexOf('export const UR_CARDS'));

test('菜总 UR 目录 id 必须存在于主程序 63 张卡中', () => {
  const urIds = [...specialBlock.matchAll(/id: '(card-ur-[^']+)'/g)]
    .map((m) => m[1])
    .filter((id) => !id.includes('postcard'));
  assert.ok(urIds.length >= 5, `菜总 UR_CARDS 应覆盖 5 张 UR，实际 ${urIds.length}`);
  for (const id of urIds) {
    assert.ok(webCards.includes(`id: '${id}'`), `web cards.ts missing UR ${id}`);
    assert.ok(edgeCards.includes(`"id": "${id}"`), `edge cards.json missing UR ${id}`);
  }
});

test('菜总 UR id 不再带重复后缀，服务端映射使用同一 id', () => {
  assert.ok(!caizongData.includes('card-ur-02-chuanzheng-chuanzheng'), '旧 UR id 仍然存在');
  assert.ok(caizongAPINorm.includes('"card-ur-02-chuanzheng": "hidden-chuanzheng-night"'), '服务端 czURScenes 映射缺失');
});

test('全部 5 张 UR 在服务端 czURScenes 有唯一隐藏地点映射', () => {
  const expected = [
    ['card-ur-02-chuanzheng', 'hidden-chuanzheng-night'],
    ['card-ur-01-sanfang-qixiang-night', 'hidden-sanfang-lantern'],
    ['card-ur-02-min-river-light-show', 'hidden-minjiang-lights'],
    ['card-ur-03-twin-pagodas', 'hidden-twin-pagodas'],
    ['card-ur-04', 'hidden-minan-ancient'],
  ];
  for (const [cardId, sceneId] of expected) {
    assert.ok(
      caizongAPINorm.includes(`"${cardId}": "${sceneId}"`),
      `czURScenes 缺少 ${cardId} -> ${sceneId}`,
    );
    assert.ok(caizongData.includes(`id: '${cardId}'`), `UR_CARDS 缺少 ${cardId}`);
    assert.ok(caizongData.includes(`sceneId: '${sceneId}'`), `隐藏地点缺少 sceneId ${sceneId}`);
    assert.ok(caizongData.includes(`urCardId: '${cardId}'`), `隐藏地点 urCardId 未关联 ${cardId}`);
  }
});

test('隐藏地点场景映射唯一：一个 UR 卡只对应一个隐藏地点', () => {
  const mapBlock = caizongAPI.slice(caizongAPI.indexOf('var czURScenes'), caizongAPI.indexOf('func playerDisplayName'));
  const scenes = [...mapBlock.matchAll(/"(hidden-[^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(scenes).size, scenes.length, `czURScenes 存在重复场景映射: ${scenes}`);
});
