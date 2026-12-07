// 四叶草圃特性入口：tick 钩子补算生长 + 菜园插槽面板（移除无对应 Sheet 的死 Hub 入口）。
import { registerHook } from '../../game/featureHooks';
import { registerSlot } from '../../features/slots';
import { advancePatch } from './logic';
import { CloverPatchPanel } from './CloverPatchPanel';
import './clover.css';

registerHook('tick', 'clover-grow', (api, { now }) => {
  api.transact((cur) => {
    const patch = cur.cloverPatch ?? { amount: 0, updatedAt: now };
    const next = advancePatch(patch, now, cur.timeScale);
    if (next.amount === patch.amount && next.updatedAt === patch.updatedAt) return;
    return { cloverPatch: next };
  });
});

registerSlot('garden', 5, CloverPatchPanel);
