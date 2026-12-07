import { api } from './client';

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
}

export type BattlePhase = 'roundStart' | 'question' | 'reveal' | 'roundEnd' | 'matchEnd';

export interface BattleRoomSnapshot {
  matchId: string;
  phase: BattlePhase;
  round: number;
  maxRounds: number;
  serverNow: number;
  players: [BattlePlayerView, BattlePlayerView];
  you: number;
  current?: BattleQuestionView;
  deadline?: number;
  nextAt?: number;
  roundScores: Array<{ round: number; scores: [number, number] }>;
  winnerId?: string;
  endReason?: string;
  firstPlayerId?: string;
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

export interface BattleSnapshotEvent {
  kind: 'idle' | 'queue' | 'room';
  queue?: BattleQueueView;
  room?: BattleRoomSnapshot;
  result?: BattleResultView;
}

export interface BattleEventEnvelope<T = unknown> {
  type: string;
  data: T;
}

export async function fetchBattleConfig(): Promise<BattleConfig> {
  return (await api.getBattleConfig()) as BattleConfig;
}

export async function joinBattleQueue(characterId: string, stake: BattleStakeCard[]): Promise<void> {
  await api.joinBattleQueue({ characterId, stake });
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

export function openBattleEventSource(): EventSource {
  return new EventSource('/api/v1/battle/events', { withCredentials: true });
}
