// 特性模块统一入口：各特性 index.ts 里 registerMods/registerHook/registerSheet/registerSlot。
// 集成时（P1/P2/P3 批次）在此追加 import；特性目录之间不得互相 import。
// P1：称号 / 季节天气 / 三叶草圃 / 福签
import './titles';
import './season';
import './clover';
import './lottery';
// P2：访客好感口味订单 / 明信片墙心情
import './visitors';
import './home';
// P3：在线社交 / 集章护照月度回顾
import './social';
import './collection';
// v0.5：UR 联动奇遇（隐藏地点 / 特殊明信片 / 笔记）
import './special';
// v1.1：主程序账号绑定 / 数据互通 / 双向兑换
import './link';