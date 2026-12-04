// rarity.ts — pack.ts 所需的最小稀有度色表（移植自 openpack src/rarity.js 的 TIER_HEX）。
// 我方稀有度 N/R/SR/SSR/UR 在 OpenPage 映射为 tier 0/1/4/6/8；表长 10 保持 openpack 索引约定。
export const TIER_HEX: string[] = [
  '#aab3c2', // 0 common
  '#5fcf8e', // 1 uncommon
  '#57a6ee', // 2 rare
  '#3fd6c8', // 3 holo
  '#f2c84b', // 4 double rare
  '#b072e6', // 5 ultra rare
  '#C9A227', // 6 坊巷金
  '#0E7C74', // 7 闽江青
  '#7C5CBF', // 8 UR 紫
  '#ffd24a', // 9 secret
];