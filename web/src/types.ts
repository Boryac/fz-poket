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
  type: 'luckBoost' | 'dustBonus';
  multiplier?: number;
  dustBonusPct?: number;
}

export interface ShopItem {
  id: string;
  name: string;
  description: string;
  price: number;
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
