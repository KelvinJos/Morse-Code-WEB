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
