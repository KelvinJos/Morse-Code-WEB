export type RoomMode = 'chat' | 'duel';
export type DuelType = 'ketuk' | 'tebak';
export type DuelStatus = 'idle' | 'playing' | 'round_result' | 'finished';

export interface RoomPlayer {
  id: string;
  name: string;
  score: number;
  isKeyDown: boolean;
  liveBuffer: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  morse: string;
  text: string;
  createdAt: number;
}

export interface DuelSubmission {
  value: string;
  correct: boolean;
  timeMs: number;
}

export interface DuelState {
  status: DuelStatus;
  duelType: DuelType;
  round: number;
  maxRounds: number;
  targetChar: string;
  targetCode: string;
  options: string[];
  roundStartedAt: number;
  roundWinnerId: string | null;
  roundWinnerName: string | null;
  lastSubmissionBy: Record<string, DuelSubmission>;
  matchWinnerId: string | null;
}

export interface RoomSnapshot {
  roomId: string;
  hostId: string;
  mode: RoomMode;
  players: RoomPlayer[];
  messages: ChatMessage[];
  duel: DuelState;
}

export interface SignalPulse {
  seq: number;
  playerId: string;
  symbol: '.' | '-';
}

export interface CreateOrJoinResponse {
  playerId: string;
  playerToken: string;
  room: RoomSnapshot;
  latestSeq: number;
}

export interface RoomSyncResponse {
  room: RoomSnapshot;
  signals: SignalPulse[];
  latestSeq: number;
}

export type MultiplayerAction =
  | { type: 'mode:switch'; mode: RoomMode }
  | { type: 'signal:tap'; symbol: '.' | '-' }
  | { type: 'signal:buffer'; buffer: string }
  | { type: 'chat:send'; morse: string; text: string }
  | { type: 'duel:start'; duelType: DuelType }
  | { type: 'duel:submitAnswer'; answer: string }
  | { type: 'duel:nextRound' }
  | { type: 'duel:reset' };
