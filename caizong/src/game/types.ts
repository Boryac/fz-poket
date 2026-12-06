// 菜总出门 —— 独立版块的领域类型。存档只保存在服务端，客户端不落本地存档。

export type Rarity = 'N' | 'R' | 'SR' | 'SSR' | 'UR';
export type Season = '春' | '夏' | '秋' | '冬';
export type AlbumId = 'architecture' | 'taste' | 'finale' | 'special';
export type ItemId = 'food' | 'umbrella' | 'map' | 'tea' | 'seal' | 'clover';
export type SeedId = 'greens' | 'radish' | 'pumpkin';
export type FurnitureId = 'teaTable' | 'rockingChair' | 'bookshelf' | 'catBed' | 'lantern';
export type MealId = 'guobianhu' | 'luobofan' | 'nanguatang' | 'fotiaoqiang';
export type PackItem = ItemId | MealId;
/** 可以拿来招待访客的东西：菜园食材、小灶便当、两种特产 */
export type FeedId = SeedId | MealId | 'tea' | 'seal';
export type FriendId = 'bee' | 'bird' | 'butterfly' | 'crab' | 'frog' | 'mouse' | 'snail' | 'turtle';
export type JourneyKind = 'walk' | 'refill' | 'setback' | 'sight' | 'encounter';
export type WeatherKind = 'sunny' | 'cloudy' | 'rain' | 'fog' | 'wind';

/** 称号 id（12 个，定义与效果在 features/titles） */
export type TitleId =
  | 'first-step' | 'walker' | 'veteran' | 'collector'
  | 'gardener' | 'chef' | 'host' | 'gourmand'
  | 'lucky' | 'guide' | 'social' | 'curator';

/** 访客订单：6 游戏小时内完成，过期只扣好感，不生病 */
export interface VisitorOrder {
  id: string;
  friendId: FriendId;
  need: FeedId;
  createdAt: number;
  /** 真实时间戳（创建时按当时 timeScale 折算） */
  expiresAt: number;
}

/** 月度回顾统计 */
export interface MonthlySummary {
  /** 'YYYY-MM' */
  month: string;
  trips: number;
  postcards: number;
  regions: string[];
  meals: number;
  visits: number;
  tickets: number;
  dust: number;
}

/** 口味笔记：喂过才知道，喜欢/不喜欢都留痕 */
export type TasteVerdict = 'like' | 'dislike';

export interface PostcardDef {
  /** 与素材文件名一致，如 postcard-n-01-yushan-winter */
  id: string;
  title: string;
  /** 区县名，如 鼓楼区 */
  region: string;
  season: Season;
  rarity: Rarity;
  album: AlbumId;
  /** 明信片背面的一句话故事 */
  story: string;
}

export interface DestinationDef {
  id: string;
  name: string;
  tier: 1 | 2 | 3;
  blurb: string;
  postcardIds: string[];
  /** 隐藏地点：不列入散步范围，不参与 13 区县护照计数 */
  hidden?: boolean;
  /** 解锁这张隐藏地点需要的 UR 卡 id（主项目卡 id） */
  urCardId?: string;
  /** 归入哪个区县（月报与集章用） */
  regionId?: string;
  /** UR 特殊事件奖励额度（可调，写入 docs/caizong-expansion/ur-bridge.md） */
  rewardDust?: number;
  rewardFragments?: number;
  /** 特殊明信片集齐后的重复奖励额度（无明信片的事件直接使用基础额度） */
  repeatDust?: number;
  repeatFragments?: number;
}

/** 主项目 UR 卡与菜总隐藏地点的联动目录。后续新增 UR 卡只需在这里补一行。 */
export interface URCardDef {
  id: string;
  name: string;
  rarity: 'UR';
  poi: string;
  desc: string;
  sceneId: string;
}

/** 隐藏地点带回的特殊笔记 */
export interface SpecialNoteDef {
  id: string;
  sceneId: string;
  title: string;
  text: string;
}

/** 隐藏地点的固定剧情片段 */
export interface SpecialJourneyStepDef {
  kind: JourneyKind;
  title: string;
  text: string;
}

export interface ItemDef {
  id: ItemId;
  name: string;
  desc: string;
  /** 装包槽位：干粮必带，伞解锁中程，地图解锁远程，特产是自由槽 */
  slot: 'food' | 'umbrella' | 'map' | 'special';
  /** 背包内可兑换的价格（碎片） */
  fragmentCost: number;
}

export interface ShopLevelDef {
  level: 1 | 2 | 3;
  name: string;
  desc: string;
  bg: string;
  /** 升到该等级需要的建设点（从上一等级累计） */
  buildNeed: number;
}

export type LootKind = 'postcard' | 'dust' | 'card' | 'fragment' | 'diary' | 'item' | 'note';

export interface LootEntry {
  kind: LootKind;
  amount?: number;
  postcardId?: string;
  cardId?: string;
  diaryText?: string;
  itemId?: ItemId;
  /** 特殊笔记 id（隐藏地点） */
  noteId?: string;
  /** 是否为首次获得（用于「新！」角标） */
  isNew?: boolean;
}

export interface JourneyStep {
  /** 这一步被菜总"走到"的时间点（真实时间戳） */
  at: number;
  kind: JourneyKind;
  title: string;
  text: string;
}

export interface Journey {
  reached: boolean;
  /** 是否被雨淋过（伞可以避免） */
  soaked: boolean;
  /** 旅途中遇到的动物朋友 */
  companionId: FriendId | null;
  steps: JourneyStep[];
}

export interface Trip {
  id: string;
  destinationId: string;
  durationMs: number;
  departedAt: number;
  packed: PackItem[];
  /** 出发时按真实日期定的季节与天气（不受演示倍率影响） */
  season?: Season;
  weather?: WeatherKind;
  /** 出发时就结算好，回来只负责展示与入账，避免重复刷新重抽 */
  loot: LootEntry[];
  /** 途中会寄回的明信片（到达时间已按行程排好） */
  mail: MailPlan[];
  journey: Journey;
}

export interface MailPlan {
  postcardId: string;
  /** 这封信被菜总寄出的真实时间戳 */
  at: number;
}

export interface MailDelivery {
  id: string;
  tripId: string;
  postcardId: string;
  arrivedAt: number;
  read: boolean;
}

export interface DiaryEntry {
  id: string;
  regionId: string;
  regionName: string;
  text: string;
  date: string;
}

export interface SeedDef {
  id: SeedId;
  name: string;
  growMs: number;
  yieldMin: number;
  yieldMax: number;
  costDust: number;
  desc: string;
}

export interface GardenPlot {
  seedId: SeedId;
  plantedAt: number;
}

export interface FurnitureDef {
  id: FurnitureId;
  name: string;
  costDust: number;
  /** 摆放后的效果说明（也用于 info 气泡） */
  effect: string;
}

export interface MealDef {
  id: MealId;
  name: string;
  /** 消耗的菜园食材 */
  need: Partial<Record<SeedId, number>>;
  desc: string;
  /** 装包后对旅途的效果（在界面上用 info 展示） */
  effectText: string;
  bonusRolls: number;
  dustBonus: number;
  fragmentBonus: number;
  /** 便当分量：影响这一趟走多久（1 为不变） */
  durationFactor: number;
  /** 分量足的便当让菜总更愿意往远处走（只对已解锁的更高一档生效） */
  rangeBias: number;
}

export interface FriendDef {
  id: FriendId;
  name: string;
  sprite: string;
  /** 串门时的待机动画（11 帧 WebP）；无则由 sprite 兜底 */
  idle?: string;
  /** 随机到访的基础权重（越低越稀有）；默认 1 */
  visitWeight?: number;
  /** 喜欢待在家里的哪件家具附近 */
  likes: FurnitureId[];
  /** 最爱吃的东西：招待它时回礼翻倍 */
  favorite: FeedId;
  favoriteLine: string;
  lines: string[];
  /** 第一次打招呼时送的小礼物 */
  giftDust: [number, number];
  giftFragments: [number, number];
}

export interface AchievementDef {
  id: string;
  group: '旅行' | '收藏' | '菜园' | '家' | '在线';
  name: string;
  desc: string;
  rewardDust: number;
  rewardFragments: number;
  check: (save: SaveData) => boolean;
}

export interface Visitor {
  friendId: FriendId;
  arrivedAt: number;
  leavesAt: number;
  greeted: boolean;
  fed: boolean;
  /** 喂了不喜欢的东西：不高兴提前走，好感 -1（无生病/死亡） */
  displeased?: boolean;
}

export interface SaveData {
  version: 1;
  shopLevel: 1 | 2 | 3;
  /** 当前等级已攒的建设点 */
  build: number;
  /** 坊巷尘：与主程序同一钱包，服务端存档里只是镜像 */
  dust: number;
  /** 旧档的菜总尘已并入坊巷尘钱包（服务端合并标记） */
  dustMerged?: boolean;
  fragments: number;
  items: Record<ItemId, number>;
  /** 普通卡：cardId -> 张数 */
  cards: Record<string, number>;
  /** 已收集明信片 id */
  postcards: string[];
  diaries: DiaryEntry[];
  trip: Trip | null;
  dustJar: { amount: number; updatedAt: number };
  daily: { date: string; trips: number };
  stats: {
    trips: number;
    postcards: number;
    cards: number;
    dust: number;
    harvests: number;
    meals: number;
    visits: number;
    gifts: number;
    feeds: number;
    /** v0.4 扩展计数 */
    orders?: number;
    lottery?: number;
    stamps?: number;
    /** 佩戴称号期间累计的出行次数（用于称号领悟） */
    titledTrips?: number;
    /** 今日已获取签券（每日上限用） */
    ticketsToday?: number;
    ticketsDate?: string;
    /** 前往隐藏地点的次数 */
    hiddenTrips?: number;
    /** 收到 UR 联动卡的次数 */
    urUnlocks?: number;
  };
  /** 演示时间倍率（1 / 60 / 300） */
  timeScale: number;
  lastSeenAt: number;
  /** 家庭菜园：3 块地，空地为 null */
  garden: { plots: (GardenPlot | null)[]; seeds: Record<SeedId, number> };
  /** 菜园收下来的食材 */
  pantry: Record<SeedId, number>;
  /** 小灶做好的便当 */
  meals: Record<MealId, number>;
  /** 家具：已拥有 / 已摆放（最多 3 件） */
  furniture: { owned: FurnitureId[]; placed: FurnitureId[] };
  /** 当前来访的动物朋友 */
  visitor: Visitor | null;
  /** 下一次可能有人来串门的时间 */
  visitorNextAt: number;
  /** 见过的动物朋友次数 */
  friends: Record<FriendId, number>;
  /** 旅途中收到的明信片信件（最多保留最近 40 封） */
  mailbox: MailDelivery[];
  /** 已解锁成就 id */
  achievements: string[];
  /** 新人礼包是否已领取 */
  newbieGiftClaimed: boolean;
  // ---------------- v0.4 扩展（全部可选字段由 normalizeSave 补默认） ----------------
  /** 称号：已解锁 / 佩戴中 / 各称号领悟进度（佩戴出行次数） */
  title?: { equipped: TitleId | null; unlocked: TitleId[]; insight: Partial<Record<TitleId, number>> };
  /** 福签货币：签券（有每日上限）/ 金签（重复签文兑换，保底用） */
  tickets?: number;
  goldTickets?: number;
  lotteryPity?: number;
  /** 已收集签文 id */
  charms?: string[];
  /** 三叶草圃：每 3 游戏小时长 1 株，上限 20，满仓停止生长 */
  cloverPatch?: { amount: number; updatedAt: number };
  /** 好感 0-5 级（friends 仍是见面次数，不动旧成就语义） */
  affinity?: Record<FriendId, number>;
  /** 口味笔记：喂过才有记录 */
  tasteNotes?: Partial<Record<FriendId, Partial<Record<FeedId, TasteVerdict>>>>;
  /** 菜总心情 0-100，缓慢回归 60；不惩罚、不拒绝出门 */
  mood?: { value: number; updatedAt: number };
  /** 明信片墙：3 格，已拥有明信片 id */
  wall?: (string | null)[];
  /** 墙满心情奖励已发放的墙签名（清缓存不重复发放；由 migrateHomeMarkers 迁移） */
  wallFullGranted?: string;
  /** 心情变化日志（最近 5 条，随存档持久化；由 migrateHomeMarkers 迁移） */
  moodLog?: Array<{ label: string; delta: number; at: number }>;
  /** 当前店铺订单（同一时间最多一单） */
  order?: VisitorOrder | null;
  /** 集章护照：区县 id -> 首次到达与次数 */
  stamps?: Record<string, { firstAt: number; count: number }>;
  /** 本月统计与历史归档 */
  monthly?: MonthlySummary;
  monthlyArchive?: MonthlySummary[];
  /** 设置：直白模式（true 时称号效果/口味直接显示数值） */
  settings?: { clarity: boolean };
  // ---------------- v0.5 UR 联动与隐藏地点（同样由 normalizeSave 补默认） ----------------
  /** 已收到的 UR 卡 id（来自主项目联动） */
  urCards?: string[];
  /** 已解锁的隐藏地点 id */
  hiddenUnlocks?: string[];
  /** 已带回的特殊笔记 id */
  specialNotes?: string[];
  /** 隐藏地点出行次数（用于剧情笔记推进） */
  specialVisits?: Record<string, number>;
  // ---------------- v1.1 主程序联动（由 normalizeSave 补默认） ----------------
  /** 主程序账号绑定与联动奖励领取记录 */
  link?: LinkSave;
}

export interface LinkSave {
  mainPlayerId?: string;
  mainName?: string;
  linkedAt?: number;
  lastSyncAt?: number;
  /** 已领取的主程序→菜总里程碑 id */
  claimed?: string[];
  /** 主程序今日停留的每日奖励日期（YYYY-MM-DD） */
  dailyDate?: string;
  /** 已应用的主程序→菜总兑换 requestId（防止重试重复发放） */
  exchanges?: string[];
}

export interface CommonCardDef {
  id: string;
  name: string;
  img: string;
}
