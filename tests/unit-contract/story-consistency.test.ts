// 故事内容契约：shared/story.json 与 edge 内容副本必须深度相等，
// 且剧本引用的点位/卡牌、verify/unlock 白名单、task 结构都合法。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

function readJson(path: string) {
  return JSON.parse(readFileSync(`${repoRoot}${path}`, 'utf8'));
}

const shared = readJson('shared/story.json');
const edge = readJson('edge/internal/api/content/story.json');
const cards = readJson('edge/internal/api/content/cards.json');
const pois = readJson('edge/internal/api/content/pois.json');

// 与 edge/internal/api/content.go 的 storyIDAliases 保持一致。
const ALIASES: Record<string, string> = {
  'poi-sanfang-qixiang': 'poi-sanfang',
  'poi-shangxia-hang': 'poi-shangxiahang',
  'poi-zhongzhou-island': 'poi-zhongzhou',
  'card-r-01': 'card-r-01-shoushan-stone',
};

const resolve = (id: string) => ALIASES[id] ?? id;
const cardIds = new Set(cards.map((card: { id: string }) => card.id));
const poiIds = new Set(pois.map((poi: { id: string }) => poi.id));

const VERIFY = new Set([
  'pack_opened',
  'pack_settled',
  'cards_owned_min',
  'duplicate_min',
  'decompose_any',
  'exchange_any',
  'shop_purchase_any',
  'checkin_success',
  'battle_queued',
  'cz_trip',
  'attested',
]);
const UNLOCKS = new Set(['open', 'collection', 'shop', 'exchange', 'battle', 'growth']);
const BEAT_KINDS = new Set(['narration', 'say', 'scene', 'task']);
const WHOS = new Set(['rongrong', 'xiaofang', 'xiangxiang', 'qiqi', 'yuwan', 'fufu', 'caizong', 'you']);
const MOODS = new Set(['idle', 'smug', 'surprised']);

test('story.json 两份副本深度相等', () => {
  assert.deepEqual(edge, shared);
  assert.equal(shared.version.length > 0, true);
  assert.equal(shared.acts.length, 5);
});

test('每幕结构完整：标题/场景/解锁/入场奖励/对白/步骤', () => {
  for (const act of shared.acts) {
    assert.ok(act.id.startsWith('act'), `${act.id} id`);
    assert.ok(Number.isInteger(act.no) && act.no >= 1, `${act.id} no`);
    assert.ok(act.title.length > 0, `${act.id} title`);
    assert.ok(act.scene.bg.endsWith('.webp'), `${act.id} scene.bg`);
    assert.ok(Array.isArray(act.beats) && act.beats.length >= 50, `${act.id} beats`);
    assert.ok(Array.isArray(act.steps) && act.steps.length >= 2, `${act.id} steps`);
    assert.ok(Array.isArray(act.unlocks), `${act.id} unlocks`);
  }
});

test('step id 全局不重复，task 指向同幕步骤', () => {
  const seen = new Set<string>();
  for (const act of shared.acts) {
    for (const step of act.steps) {
      assert.ok(!seen.has(step.id), `重复 step id: ${step.id}`);
      seen.add(step.id);
      assert.ok(step.title.length <= 10, `${step.id} title 超 10 字`);
      assert.ok(step.hint.length <= 28, `${step.id} hint 超 28 字`);
      assert.ok(VERIFY.has(step.verify), `${step.id} verify 不在白名单: ${step.verify}`);
      assert.ok(step.route && step.route.startsWith('/'), `${step.id} route`);
    }
    const stepIds = new Set(act.steps.map((step) => step.id));
    for (const beat of act.beats) {
      if (beat.kind !== 'task') continue;
      assert.ok(stepIds.has(beat.step), `${beat.id} 的 task 指向未知步骤 ${beat.step}`);
    }
    // 每个步骤恰好被一个 task beat 引用
    const referenced = act.beats.filter((beat) => beat.kind === 'task').map((beat) => beat.step);
    assert.deepEqual([...referenced].sort(), [...stepIds].sort(), `${act.id} task 与步骤未一一对应`);
  }
});

test('对白类型与说话人合法', () => {
  for (const act of shared.acts) {
    for (const beat of act.beats) {
      assert.ok(BEAT_KINDS.has(beat.kind), `${beat.id} kind 不在白名单: ${beat.kind}`);
      assert.ok(beat.id.startsWith(`${act.id}.`), `${beat.id} id 前缀`);
      assert.ok(beat.text.length > 0, `${beat.id} text`);
      if (beat.kind === 'say') {
        assert.ok(WHOS.has(beat.who), `${beat.id} who 不在白名单: ${beat.who}`);
        assert.ok(MOODS.has(beat.mood), `${beat.id} say 缺 mood 或不在白名单: ${beat.mood}`);
      } else {
        assert.equal(beat.who, undefined, `${beat.id} 非 say 不应带 who`);
        assert.equal(beat.mood, undefined, `${beat.id} 非 say 不应带 mood`);
      }
    }
  }
});

test('unlocks 单调不减且值合法', () => {
  const previous = new Set<string>();
  for (const act of shared.acts) {
    const current = new Set<string>();
    for (const key of act.unlocks) {
      assert.ok(UNLOCKS.has(key), `${act.id} unlock 不在白名单: ${key}`);
      current.add(key);
    }
    for (const key of previous) assert.ok(current.has(key), `${act.id} 解锁回退: ${key}`);
    for (const key of current) previous.add(key);
  }
});

test('奖励引用的点位与卡牌都存在（含别名归一化）', () => {
  const checkReward = (reward: { pack?: { poiId: string; cards?: string[] }; cards?: string[] }, where: string) => {
    if (reward.pack) {
      assert.ok(poiIds.has(resolve(reward.pack.poiId)), `${where} 点位不存在: ${reward.pack.poiId}`);
      for (const cardId of reward.pack.cards ?? []) {
        assert.ok(cardIds.has(resolve(cardId)), `${where} 卡牌不存在: ${cardId}`);
      }
    }
    for (const cardId of reward.cards ?? []) {
      assert.ok(cardIds.has(resolve(cardId)), `${where} 卡牌不存在: ${cardId}`);
    }
  };

  for (const act of shared.acts) {
    for (const reward of act.entryRewards) {
      assert.ok(reward.id, `${act.id} 入场奖励缺 id`);
      checkReward(reward, `${act.id} 入场奖励 ${reward.id}`);
    }
    for (const reward of act.completionRewards ?? []) {
      assert.ok(reward.id, `${act.id} 通关奖励缺 id`);
      checkReward(reward, `${act.id} 通关奖励 ${reward.id}`);
    }
    for (const step of act.steps) {
      if (step.reward) checkReward(step.reward, `${act.id} 步骤 ${step.id}`);
    }
  }
});

test('每幕通关奖励为三个卡包，奖励 id 全局唯一', () => {
  const ids = new Set<string>();
  const remember = (id: string, where: string) => {
    assert.ok(id, `${where} 缺 id`);
    assert.ok(!ids.has(id), `奖励 id 重复: ${id}`);
    ids.add(id);
  };
  for (const act of shared.acts) {
    const rewards = act.completionRewards ?? [];
    const packRewards = rewards.filter((r: any) => Boolean(r.pack));
    assert.equal(packRewards.length, 3, `${act.id} 通关奖励应为三个卡包`);
    if (act.id === 'act1') {
      const dustReward = rewards.find((r: any) => r.id === 'act1-complete-dust');
      assert.equal(dustReward?.dust, 500, 'act1 通关应包含 500 坊巷尘');
    } else {
      assert.equal(rewards.length, 3, `${act.id} 通关奖励应为三个卡包`);
    }
    for (const reward of rewards) {
      remember(reward.id, `${act.id} 通关奖励`);
      if (reward.pack) {
        assert.ok(
          ['S', 'A', 'B'].includes(reward.pack.packType),
          `${reward.id} 包型非法: ${reward.pack.packType}`,
        );
      } else {
        assert.ok(typeof reward.dust === 'number' && reward.dust > 0, `${reward.id} 应为卡包或正数粉尘奖励`);
      }
    }
    for (const reward of act.entryRewards) remember(reward.id, `${act.id} 入场奖励`);
    for (const step of act.steps) {
      if (step.reward) remember(step.reward.id, `${act.id} 步骤 ${step.id} 奖励`);
    }
  }
});

test('步骤 anchor 指向真实点位', () => {
  for (const act of shared.acts) {
    for (const step of act.steps) {
      if (!step.anchor) continue;
      assert.ok(poiIds.has(resolve(step.anchor)), `${step.id} anchor 点位不存在: ${step.anchor}`);
    }
  }
});

test('verifyParam 与 verify 匹配', () => {
  for (const act of shared.acts) {
    for (const step of act.steps) {
      if (!step.verifyParam) continue;
      if (step.verify === 'cards_owned_min') {
        assert.ok(Number.isInteger(step.verifyParam.minCards) && step.verifyParam.minCards >= 1, `${step.id} minCards`);
      }
      if (step.verify === 'duplicate_min') {
        assert.ok(Number.isInteger(step.verifyParam.minDuplicates) && step.verifyParam.minDuplicates >= 1, `${step.id} minDuplicates`);
        if (step.verifyParam.cardId) {
          assert.ok(cardIds.has(resolve(step.verifyParam.cardId)), `${step.id} cardId 不存在`);
        }
      }
    }
  }
});

test('scene.bg 指向真实存在的背景素材（横竖版都要有文件）', () => {
  const bgDir = `${repoRoot}web/public/assets/story/bg`;
  for (const act of shared.acts) {
    const landscape = act.scene.bg;
    assert.ok(existsSync(`${bgDir}/${landscape}`), `${act.id} 横版背景缺失: ${landscape}`);
    const portrait = landscape.endsWith('-landscape.webp')
      ? landscape.replace('-landscape.webp', '-portrait.webp')
      : landscape;
    assert.ok(existsSync(`${bgDir}/${portrait}`), `${act.id} 竖版背景缺失: ${portrait}`);
  }
});

test('每步 verify 确定性可达：不依赖对手匹配等硬限制', () => {
  for (const act of shared.acts) {
    for (const step of act.steps) {
      // 纯 PVP 匹配无机器人兜底，battle_finished 在低活跃时段可能永远无法达成。
      assert.notEqual(step.verify, 'battle_finished', `${step.id} 使用会卡教程的 battle_finished`);
      if (step.route === '/play/battle') {
        assert.ok(
          step.verify === 'battle_queued' || step.verify === 'attested',
          `${step.id} 对战步骤应为入队即完成或到达即完成，实际: ${step.verify}`,
        );
      }
    }
  }
});
