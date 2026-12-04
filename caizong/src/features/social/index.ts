// 社交模块入口：注册 Hub / Sheet / 首页角标。
// 社交数据由本模块 store 管理，不进 SaveData。
import { registerHub, registerSheet, registerSlot } from '../slots';
import { SocialSheet } from './SocialSheet';
import { VisitBadge } from './VisitBadge';
import './social.css';

registerHub({ id: 'social', label: '好友串门', hint: '加好友 · 串门留言 · 互寄明信片' });
registerSheet({ id: 'social', title: '好友串门', wide: true, component: SocialSheet });
registerSlot('home', 50, VisitBadge);

export { useSocial } from './store';
