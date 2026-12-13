import { api, request } from './client';

export type BattleStakeRarity = 'N' | 'R' | 'SR' | 'SSR';

export interface BattleCharacter {
  id: string;
  name: string;
  category: string;
  categoryLabel: string;
}

export interface BattleStakeRule {
  rarity: BattleStakeRarity;
  copies: number;
  draws: number;
}

export interface BattleGapTier {
  minGap: number;
  maxGap: number;
  rarity: string;
}

export interface BattleConfig {
  configVersion: string;
  characters: BattleCharacter[];
  unlockedCharacters?: string[];
  stakeRules: BattleStakeRule[];
  gapTiers: BattleGapTier[];
  questionSeconds: number;
  questionsPerPlayer: number;
  maxRounds: number;
  preferredPercent: number;
  revealMs: number;
  roundBreakMs: number;
  matchStartMs: number;
}

export interface BattleStakeCard {
  cardDefId: string;
  copies: number;
}

export interface BattleStake {
  cards: BattleStakeCard[];
  rarity: BattleStakeRarity;
  copies: number;
  draws: number;
}

export interface ActiveSynergy {
  id: string;
  name: string;
  axis?: 'origin' | 'class' | 'combo';
  count: number;
  level: number;
  tier?: 'bronze' | 'gold' | 'prismatic' | 'combo';
  isCombo?: boolean;
  desc: string;
}

export interface AugmentDef {
  id: string;
  name: string;
  tier: 'silver' | 'gold' | 'prismatic';
  desc: string;
}

export interface AugmentView {
  stage: 'open' | 'mid';
  tier: 'silver' | 'gold' | 'prismatic';
  choices: AugmentDef[];
  rerolled: boolean;
  selectedId?: string;
  opponentSelected: boolean;
}

export interface QuestionEvent {
  type: 'option_vanish' | 'double_score' | 'rush_clock' | 'fifty_fifty' | 'blur_options' | 'steal_point';
  name: string;
  desc: string;
  polarity: 'positive' | 'negative' | 'neutral';
  hiddenOption?: number;
  eliminatedOptions?: number[];
  negatedBySynergy?: boolean;
}

export interface BattlePlayerView {
  playerId: string;
  name: string;
  characterId: string;
  characterName: string;
  category: string;
  categoryLabel: string;
  score: number;
  answered: number;
  stake: BattleStake;
  activeSynergies?: ActiveSynergy[];
  augments?: AugmentDef[];
  streak?: number;
  breakCharges?: number;
  swapCharges?: number;
  wagerCharges?: number;
  sabotageCharges?: number;
  pendingSabotage?: boolean;
  negativeShields?: number;
}

export interface BattleQuestionView {
  id: string;
  category: string;
  categoryLabel: string;
  stem: string;
  options: string[];
  index: number;
  turnPlayerId: string;
  selected?: number;
  correct?: boolean;
  correctIndex?: number;
  event?: QuestionEvent;
  eliminated?: number[];
  usedWager?: boolean;
  sabotaged?: boolean;
  scoreBreakdown?: string[];
  pointsDelta?: number;
  durationSec?: number;
}

export type BattlePhase = 'augment' | 'roundStart' | 'question' | 'reveal' | 'roundEnd' | 'matchEnd';

export interface BattleRoomSnapshot {
  matchId: string;
  phase: BattlePhase;
  round: number;
  maxRounds: number;
  serverNow: number;
  players: [BattlePlayerView, BattlePlayerView];
  you: number;
  current?: BattleQuestionView;
  augment?: AugmentView;
  deadline?: number;
  nextAt?: number;
  roundScores: Array<{ round: number; scores: [number, number] }>;
  winnerId?: string;
  endReason?: string;
  firstPlayerId?: string;
  portal?: { id: string; name: string; desc: string };
  totalAnswered: [number, number];
}

export interface BattleQueueView {
  inQueue: boolean;
  since?: number;
  characterId?: string;
  stake?: BattleStake;
}

export interface BattleResultView {
  matchId: string;
  outcome: 'win' | 'lose' | 'draw' | 'cancelled' | 'abandoned';
  winnerId?: string;
  scores: [number, number];
  rounds: Array<{ round: number; scores: [number, number] }>;
  rewards: Array<{
    cardDefId: string;
    name: string;
    rarity: string;
    artUrl: string;
    isNew: boolean;
  }>;
  lostStake: BattleStakeCard[];
  rewardBoosted?: boolean;
}

export interface BattleRematchView {
  matchId: string;
  state: 'open' | 'invitedByMe' | 'invitedByOpponent' | 'stake' | 'closed';
  deadline: number;
  serverNow: number;
  opponent: { name: string; isBot?: boolean };
  closedReason?: 'declined' | 'timeout' | 'left' | 'invalid_stake';
  prefillStake?: BattleStakeCard[];
  confirmed?: boolean;
}

export interface BattleSnapshotEvent {
  kind: 'idle' | 'queue' | 'room';
  queue?: BattleQueueView;
  room?: BattleRoomSnapshot;
  result?: BattleResultView;
  rematch?: BattleRematchView;
}

export interface BattleEventEnvelope<T = unknown> {
  type: string;
  data: T;
}

export async function fetchBattleConfig(): Promise<BattleConfig> {
  return (await api.getBattleConfig()) as BattleConfig;
}

export async function joinBattleQueue(characterId: string, stake: BattleStakeCard[], loadoutCardIds: string[] = []): Promise<void> {
  await request('/battle/queue', { method: 'POST', body: { characterId, stake, loadoutCardIds } });
}

export interface MonthlyPackReward {
  packType: 'S' | 'A' | 'B';
  count: number;
}

export interface BattleLeaderboardEntry {
  rank: number;
  playerId: string;
  displayName: string;
  totalScore: number;
  wins: number;
  matches: number;
  bestMatchScore: number;
  rewards?: MonthlyPackReward[];
}

export interface BattleLeaderboardView {
  monthKey: string;
  settled: boolean;
  entries: BattleLeaderboardEntry[];
  myRank: number;
  myScore: number;
  myWins: number;
  myMatches: number;
  gapToTop10: number;
  rewardTiers: Array<{ rankLabel: string; rewards: MonthlyPackReward[] }>;
}

export async function fetchBattleLoadout(): Promise<string[]> {
  const res = await request<{ cardIds?: string[] }>('/battle/loadout');
  return res.cardIds ?? [];
}

export async function saveBattleLoadout(cardIds: string[]): Promise<string[]> {
  const res = await request<{ cardIds?: string[] }>('/battle/loadout', { method: 'PUT', body: { cardIds } });
  return res.cardIds ?? [];
}

export async function selectBattleAugment(augmentId: string): Promise<void> {
  await request('/battle/augment/select', { method: 'POST', body: { augmentId } });
}

export async function rerollBattleAugment(): Promise<AugmentDef[]> {
  const res = await request<{ choices?: AugmentDef[] }>('/battle/augment/reroll', { method: 'POST' });
  return res.choices ?? [];
}

export async function useBattleSkill(skill: 'break' | 'swap' | 'wager' | 'sabotage'): Promise<void> {
  await request('/battle/skill', { method: 'POST', body: { skill } });
}

// --- 8-player 「闽都之战」 API ---

export interface TftUnit {
  instanceId: string;
  cardDefId: string;
  name: string;
  rarity: string;
  cost: number;
  star: number;
  power?: number;
  tags: string[];
}

export interface TftShopOffer {
  cardDefId: string;
  name: string;
  rarity: string;
  cost: number;
  tags: string[];
  bought: boolean;
}

export interface TftSeat {
  index: number;
  playerId: string;
  name: string;
  isBot: boolean;
  hp: number;
  gold: number;
  level: number;
  xp: number;
  xpNext: number;
  streak: number;
  board: TftUnit[];
  bench: TftUnit[];
  shop: TftShopOffer[];
  activeSynergies: ActiveSynergy[];
  boardPower?: number;
  augments: AugmentDef[];
  ready: boolean;
  eliminated: boolean;
  rank: number;
  rewardDust: number;
  rewardScore: number;
}

export interface TftLobbyView {
  matchId: string;
  mode: 'free' | 'bounty';
  portal?: { id: string; name: string; desc: string };
  stage: number;
  phase: 'augment' | 'prep' | 'combat' | 'finished';
  deadline: number;
  serverNow: number;
  youSeat: number;
  seats: TftSeat[];
  me?: TftSeat;
  finished: boolean;
  augment?: { choices: AugmentDef[]; rerolled: boolean; tier: 'silver' | 'gold' | 'prismatic' };
  combat?: { pairId: string; ghostOf: number; room: BattleRoomSnapshot };
}

export function openTftEventSource(): EventSource {
  return new EventSource('/api/v1/battle/tft/events', { withCredentials: true });
}

export async function joinTftQueue(mode: 'free' | 'bounty', quickStart = false): Promise<void> {
  await request('/battle/tft/queue', { method: 'POST', body: { mode, quickStart } });
}

export async function cancelTftQueue(): Promise<void> {
  await request('/battle/tft/queue', { method: 'DELETE' });
}

export async function sendTftAction(body: {
  matchId?: string;
  action: 'buy' | 'sell' | 'reroll' | 'level' | 'toggle' | 'ready' | 'augment' | 'rerollAugment' | 'answer' | 'skill' | 'surrender' | 'leave';
  offerIndex?: number;
  instanceId?: string;
  augmentId?: string;
  questionId?: string;
  option?: number;
  skill?: 'break' | 'swap' | 'wager' | 'sabotage';
}): Promise<void> {
  await request('/battle/tft/action', { method: 'POST', body });
}

export async function fetchBattleLeaderboard(month?: string): Promise<BattleLeaderboardView> {
  const q = month ? `?month=${encodeURIComponent(month)}` : '';
  return await request<BattleLeaderboardView>(`/battle/leaderboard${q}`);
}

export async function cancelBattleQueue(): Promise<void> {
  await api.cancelBattleQueue();
}

export async function submitBattleAnswer(input: {
  matchId: string;
  round: number;
  questionId: string;
  option: number;
}): Promise<void> {
  await api.submitBattleAnswer(input);
}

export async function forfeitBattle(matchId: string): Promise<void> {
  await api.forfeitBattle({ matchId });
}

export async function rematchBattle(input: {
  matchId: string;
  action: 'invite' | 'accept' | 'decline' | 'confirm';
  stake?: BattleStakeCard[];
}): Promise<void> {
  await request('/battle/rematch', { method: 'POST', body: input });
}

export async function ackBattleResult(matchId: string): Promise<void> {
  await request('/battle/result/ack', { method: 'POST', body: { matchId } });
}

export function openBattleEventSource(): EventSource {
  return new EventSource('/api/v1/battle/events', { withCredentials: true });
}
