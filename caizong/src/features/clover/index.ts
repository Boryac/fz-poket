// 四叶草圃特性入口：tick 钩子补算生长 + 菜园插槽面板 + Hub 入口。
import { registerHook } from '../../game/featureHooks';
import { registerSlot, registerHub } from '../../features/slots';
import { advancePatch } from './logic';
import { CloverPatchPanel } from './CloverPatchPanel';
import './clover.css';

// 补算草圃：tick/boot 都走这里；函数补丁拿最新状态，避免与别的特性互相覆盖。
registerHook('tick', 'clover-grow', (api) => {
  const now = Date.now();
  const s = api.get();
  const timeScale = s.timeScale;
  api.transact((cur) => {
    const patch = cur.cloverPatch ?? { amount: 0, updatedAt: now };
    const next = advancePatch(patch, now, timeScale);
    return { cloverPatch: next };
  });
});

registerSlot('garden', 5, CloverPatchPanel);
registerHub({ id: 'clover', label: '三叶草圃', hint: '每 3 游戏小时长 1 株' });
