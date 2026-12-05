import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  audioWpm: integer('audio_wpm').default(15).notNull(),
  audioFrequency: integer('audio_frequency').default(650).notNull(),
  audioVolume: integer('audio_volume').default(75).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const learningProgress = pgTable(
  'learning_progress',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    stageId: integer('stage_id').notNull(),
    bestScore: integer('best_score').default(0).notNull(),
    completed: boolean('completed').default(false).notNull(),
    tapMastered: integer('tap_mastered').default(0).notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('learning_progress_user_stage_idx').on(table.userId, table.stageId),
  ],
);

export const morseNotes = pgTable('morse_notes', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  source: text('source').default('bebas').notNull(),
  morse: text('morse').notNull(),
  decodedText: text('decoded_text').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mpRooms = pgTable('mp_rooms', {
  roomId: text('room_id').primaryKey(),
  hostPlayerId: text('host_player_id').notNull(),
  mode: text('mode').default('chat').notNull(),
  duelJson: text('duel_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const mpPlayers = pgTable('mp_players', {
  id: text('id').primaryKey(),
  roomId: text('room_id')
    .references(() => mpRooms.roomId, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: text('token_hash').notNull(),
  name: text('name').notNull(),
  score: integer('score').default(0).notNull(),
  isKeyDown: boolean('is_key_down').default(false).notNull(),
  liveBuffer: text('live_buffer').default('').notNull(),
  joinedAt: timestamp('joined_at').defaultNow().notNull(),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
});

export const mpMessages = pgTable('mp_messages', {
  id: text('id').primaryKey(),
  roomId: text('room_id')
    .references(() => mpRooms.roomId, { onDelete: 'cascade' })
    .notNull(),
  senderId: text('sender_id').notNull(),
  senderName: text('sender_name').notNull(),
  morse: text('morse').notNull(),
  text: text('text').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mpSignals = pgTable('mp_signals', {
  seq: serial('seq').primaryKey(),
  roomId: text('room_id')
    .references(() => mpRooms.roomId, { onDelete: 'cascade' })
    .notNull(),
  playerId: text('player_id').notNull(),
  symbol: text('symbol').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  learningProgress: many(learningProgress),
  morseNotes: many(morseNotes),
}));

export const learningProgressRelations = relations(learningProgress, ({ one }) => ({
  user: one(users, {
    fields: [learningProgress.userId],
    references: [users.id],
  }),
}));

export const morseNotesRelations = relations(morseNotes, ({ one }) => ({
  user: one(users, {
    fields: [morseNotes.userId],
    references: [users.id],
  }),
}));

export const mpRoomsRelations = relations(mpRooms, ({ many }) => ({
  players: many(mpPlayers),
  messages: many(mpMessages),
  signals: many(mpSignals),
}));

export const mpPlayersRelations = relations(mpPlayers, ({ one }) => ({
  room: one(mpRooms, {
    fields: [mpPlayers.roomId],
    references: [mpRooms.roomId],
  }),
}));

export const mpMessagesRelations = relations(mpMessages, ({ one }) => ({
  room: one(mpRooms, {
    fields: [mpMessages.roomId],
    references: [mpRooms.roomId],
  }),
}));

export const mpSignalsRelations = relations(mpSignals, ({ one }) => ({
  room: one(mpRooms, {
    fields: [mpSignals.roomId],
    references: [mpRooms.roomId],
  }),
}));
