// 主程序联动模块入口：首页面板 + 小院 Hub + 详情 Sheet。
import { registerHub, registerSheet, registerSlot } from '../slots';
import { LinkPanel } from './LinkPanel';
import { LinkSheet } from './LinkSheet';
import './link.css';

registerSlot('homePanel', 10, LinkPanel);
registerSheet({ id: 'link', title: '主程序联动', wide: true, component: LinkSheet });
registerHub({ id: 'link', label: '主程序', hint: '账号、尘与四叶草互通' });