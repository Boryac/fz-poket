// 奇遇模块入口：UR 联动解锁的隐藏地点、特殊明信片与笔记。
// 不写共享层，通过 slots 注册 UI；出行逻辑在 game/logic 与 store 里由 UR 目录驱动。
import { registerHub, registerSheet, registerSlot } from '../slots';
import { SpecialSheet } from './SpecialSheet';
import { SpecialTripPanel } from './SpecialTripPanel';
import './special.css';

registerSlot('trip', 20, SpecialTripPanel);
registerSheet({ id: 'special', title: '奇遇', wide: true, component: SpecialSheet });
registerHub({ id: 'special', label: '奇遇', hint: 'UR 卡解锁的隐藏地点' });
