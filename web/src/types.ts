export type Rarity = 'N' | 'R' | 'SR' | 'SSR' | 'UR';

export type PackType = 'S' | 'A' | 'B';

export type VolumeId = 'culture-axis' | 'min-river' | 'seaside';

export interface Poi {
  id: string;
  name: string;
  level: 'S' | 'A' | 'B';
  lat: number;
  lng: number;
  radiusM: number;
  staySec: number;
  dailyLimit: number;
  packType: PackType;
  theme: string;
  needsScan: boolean;
  volumeId: VolumeId;
  address: string;
  tagline?: string;
  imageUrl?: string;
}

export interface CardDef {
  id: string;
  name: string;
  rarity: Rarity;
  poiId: string;
  volumeId: VolumeId;
  setId?: string;
  artUrl: string;
  desc: string;
  story?: string;
  culture?: string;
  knowledge?: string[];
  tags: string[];
  unlocked: boolean;
}

export interface PackDef {
  type: PackType;
  name: string;
  artUrl: string;
  countMin: number;
  countMax: number;
  pool: CardDef[];
}

export interface VolumeDef {
  id: VolumeId;
  name: string;
  cardCount: number;
  reward: string;
}

export interface SetDef {
  id: string;
  name: string;
  cardIds: string[];
  reward: string;
}

export interface PackInstance {
  id: string;
  packType: PackType;
  poiId: string;
  seed: string;
  grantedAt: string;
  openedAt?: string;
  status: 'unopened' | 'opened';
  cardIds: string[];
  pitySnapshot?: {
    packsSinceSsr: number;
  };
}

export interface UserCard {
  id: string;
  packId: string;
  cardDefId: string;
  poiId: string;
  obtainedAt: string;
  source: 'pack' | 'task' | 'exchange' | 'battle';
  isNew?: boolean;
  settled?: boolean;
  /** collection API 返回的副本总数；bootstrap 的 user_cards 行为 1。 */
  count?: number;
}

export interface DustBalance {
  poiId: string;
  amount: number;
}

export interface CheckinLog {
  id: string;
  poiId: string;
  startedAt: string;
  completedAt?: string;
  result: 'pending' | 'success' | 'failed';
  failReason?: string;
  staySec?: number;
}

export interface PityState {
  packType: PackType;
  packsSinceSsr: number;
}

export interface OddsTable {
  packType: PackType;
  name: string;
  counts: Record<Rarity, number>;
  guaranteedRPlus: boolean;
  pity10Ssr: boolean;
  note?: string;
}

export interface Bootstrap {
  playerId: string;
  mode: 'real' | 'demo';
  configVersion: string;
  dust: DustBalance[];
  /** 与菜总共用的碎片钱包（服务端权威，存档内只是镜像）。 */
  fragments: number;
  caizong?: {
    linked: boolean;
    trips: number;
    postcards: number;
    stamps: number;
    achievements: number;
    shopLevel: number;
  };
  packs: PackInstance[];
  cards: UserCard[];
  pity: PityState[];
  checkins: CheckinLog[];
  daily: Record<string, number>;
  account?: AccountProfile;
  /** 故事模式进度：幕位置、已完成步骤、累计解锁（服务端权威）。 */
  story?: StoryProgress;
}

export interface AccountProfile {
  authenticated: boolean;
  playerId: string;
  username: string;
  displayName: string;
  avatar: string;
  recoverySecret: string;
  createdAt: string;
}

export interface AuthResponse {
  account: AccountProfile;
  csrfToken?: string;
}

export interface ApiError {
  code: string;
  message: string;
  next?: string;
}


export interface ShopEffect {
  type: 'luckBoost' | 'dustBonus' | 'battleCharacter';
  multiplier?: number;
  dustBonusPct?: number;
  characterId?: string;
  categoryLabel?: string;
}

export interface ShopItem {
  id: string;
  name: string;
  description: string;
  price: number;
  oneTime?: boolean;
  icon: string;
  effect: ShopEffect;
}

export interface ShopState {
  configVersion: string;
  items: ShopItem[];
  inventory: Record<string, number>;
  dust: number;
}

/** 主程序「养成」与菜总出门联动。 */
export interface GrowthConfig {
  url: string;
  available: boolean;
}

export interface CaizongSummary {
  id?: string;
  name: string;
  postcards: number;
  specialPostcards: number;
  trips: number;
  tripsToday: number;
  stamps: number;
  shopLevel: number;
  achievements: number;
  lastSeenAt: number;
  updatedAt: number;
}

export interface GrowthStatus {
  linked: boolean;
  available: boolean;
  url: string;
  caizong?: CaizongSummary;
}

export interface GrowthSyncResult {
  linked: boolean;
  available: boolean;
  granted: { id: string; amount: number }[];
  dust: DustBalance[];
  caizong?: CaizongSummary;
}

// ---------------- 故事模式 + 新手模式 ----------------
// 内容源为 shared/story.json（edge 内容副本同源），客户端只消费不改写。

export type StoryUnlockKey = 'open' | 'collection' | 'shop' | 'exchange' | 'battle' | 'growth';

export type StoryVerify =
  | 'pack_opened'
  | 'pack_settled'
  | 'cards_owned_min'
  | 'duplicate_min'
  | 'decompose_any'
  | 'exchange_any'
  | 'shop_purchase_any'
  | 'checkin_success'
  | 'battle_finished'
  | 'cz_trip'
  | 'attested';

export type StoryBeatKind = 'narration' | 'say' | 'scene' | 'task';

export type StoryWho = 'rongrong' | 'xiaofang' | 'xiangxiang' | 'qiqi' | 'yuwan' | 'fufu' | 'caizong' | 'you';

/** 立绘表情：剧本 say beat 显式携带，决定用哪套差分。 */
export type StoryMood = 'idle' | 'smug' | 'surprised';

export interface StoryPackReward {
  packType: PackType;
  poiId: string;
  cards: string[];
}

export interface StoryReward {
  id: string;
  pack?: StoryPackReward;
  dust?: number;
  fragments?: number;
  cards?: string[];
}

export interface StoryBeat {
  id: string;
  kind: StoryBeatKind;
  text: string;
  who?: StoryWho;
  /** kind === 'say' 时的表情；旧内容缺失时前端按文案特征兜底推断。 */
  mood?: StoryMood;
  /** kind === 'task' 时指向本幕的 step id，剧情在此交接给新手模式。 */
  step?: string;
}

export interface StoryVerifyParam {
  minCards?: number;
  cardId?: string;
  minDuplicates?: number;
}

export interface StoryStep {
  id: string;
  title: string;
  hint: string;
  anchor?: string;
  /** 约定路由（如 /pack/open），客户端映射到真实路由。 */
  route?: string;
  verify: StoryVerify;
  verifyParam?: StoryVerifyParam;
  optional?: boolean;
  reward?: StoryReward;
}

export interface StoryAct {
  id: string;
  no: number;
  title: string;
  summary: string;
  scene: { bg: string; tone: string };
  unlocks: StoryUnlockKey[];
  entryRewards: StoryReward[];
  /** 本幕必做步骤全部完成后的通关奖励（每幕三个卡包）。 */
  completionRewards?: StoryReward[];
  beats: StoryBeat[];
  steps: StoryStep[];
}

export interface StoryFile {
  version: string;
  acts: StoryAct[];
}

/** 服务端权威的剧情进度（bootstrap.story 与 /api/v1/story/progress 响应同形）。 */
export interface StoryProgress {
  maxActId?: string;
  actId: string;
  beat: number;
  skipped: boolean;
  steps: string[];
  unlocks: StoryUnlockKey[];
}

