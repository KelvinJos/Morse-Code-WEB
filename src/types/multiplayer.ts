export type RoomMode = 'chat' | 'duel';
export type DuelType = 'ketuk' | 'tebak';
export type DuelStatus = 'idle' | 'playing' | 'round_result' | 'finished';

export interface DuelState {
  status: DuelStatus;
  duelType: DuelType;
  round: number;
  maxRounds: number;
  targetChar: string;
  targetCode: string;
  options: string[];
  roundStartedAt: number;
  roundWinnerId: string;
  roundWinnerName: string;
  hostWrongAnswer: string;
  guestWrongAnswer: string;
  matchWinnerId: string;
}

export interface RoomDoc {
  roomId: string;
  hostId: string;
  hostName: string;
  guestId: string;
  guestName: string;
  hostScore: number;
  guestScore: number;
  hostLiveBuffer: string;
  guestLiveBuffer: string;
  mode: RoomMode;
  duel: DuelState;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  morse: string;
  text: string;
  createdAtMs: number;
}

export interface SignalPulse {
  id: string;
  senderId: string;
  symbol: '.' | '-';
  seq: number;
  createdAtMs: number;
}
