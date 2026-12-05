import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { learningProgress, morseNotes, users } from './schema.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null,
) {
  try {
    const safeName = displayName ? displayName.trim().slice(0, 80) : null;
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: safeName,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: safeName,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Gagal menyinkronkan profil pengguna.', { cause: error });
  }
}

export async function updateUserAudioPreferences(
  userId: number,
  prefs: { wpm: number; frequency: number; volumePercent: number },
) {
  try {
    const wpm = Math.max(5, Math.min(35, Math.round(prefs.wpm)));
    const frequency = Math.max(300, Math.min(1100, Math.round(prefs.frequency)));
    const volumePercent = Math.max(0, Math.min(100, Math.round(prefs.volumePercent)));

    const updated = await db
      .update(users)
      .set({
        audioWpm: wpm,
        audioFrequency: frequency,
        audioVolume: volumePercent,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();

    return updated[0];
  } catch (error) {
    console.error('Database audio preferences update failed:', error);
    throw new Error('Gagal menyimpan pengaturan audio.', { cause: error });
  }
}

export async function getUserLearningProgress(userId: number) {
  try {
    return await db
      .select()
      .from(learningProgress)
      .where(eq(learningProgress.userId, userId));
  } catch (error) {
    console.error('Database learning progress read failed:', error);
    throw new Error('Gagal memuat progres belajar.', { cause: error });
  }
}

export async function upsertUserStageProgress(
  userId: number,
  stageId: number,
  input: { quizScorePct?: number; tapIncrement?: number },
) {
  try {
    const existingRows = await db
      .select()
      .from(learningProgress)
      .where(
        and(
          eq(learningProgress.userId, userId),
          eq(learningProgress.stageId, stageId),
        ),
      )
      .limit(1);

    const existing = existingRows[0];
    const incomingScore =
      typeof input.quizScorePct === 'number'
        ? Math.max(0, Math.min(100, Math.round(input.quizScorePct)))
        : 0;
    const incomingTap =
      typeof input.tapIncrement === 'number' && input.tapIncrement > 0
        ? Math.min(10, Math.round(input.tapIncrement))
        : 0;

    const nextBestScore = Math.max(existing?.bestScore ?? 0, incomingScore);
    const nextCompleted = Boolean(existing?.completed) || incomingScore >= 75;
    const nextTapMastered = (existing?.tapMastered ?? 0) + incomingTap;

    const result = await db
      .insert(learningProgress)
      .values({
        userId,
        stageId,
        bestScore: nextBestScore,
        completed: nextCompleted,
        tapMastered: nextTapMastered,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [learningProgress.userId, learningProgress.stageId],
        set: {
          bestScore: nextBestScore,
          completed: nextCompleted,
          tapMastered: nextTapMastered,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database learning progress upsert failed:', error);
    throw new Error('Gagal menyimpan progres belajar.', { cause: error });
  }
}

export async function getUserMorseNotes(userId: number) {
  try {
    return await db
      .select()
      .from(morseNotes)
      .where(eq(morseNotes.userId, userId))
      .orderBy(desc(morseNotes.createdAt))
      .limit(20);
  } catch (error) {
    console.error('Database morse notes read failed:', error);
    throw new Error('Gagal memuat riwayat catatan Morse.', { cause: error });
  }
}

export async function createUserMorseNote(
  userId: number,
  input: { source: 'bebas' | 'penerjemah'; morse: string; decodedText: string },
) {
  try {
    const inserted = await db
      .insert(morseNotes)
      .values({
        userId,
        source: input.source,
        morse: input.morse.slice(0, 600),
        decodedText: input.decodedText.slice(0, 300),
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error('Database morse note insert failed:', error);
    throw new Error('Gagal menyimpan catatan Morse.', { cause: error });
  }
}

export async function deleteUserMorseNote(userId: number, noteId: number) {
  try {
    const deleted = await db
      .delete(morseNotes)
      .where(and(eq(morseNotes.id, noteId), eq(morseNotes.userId, userId)))
      .returning();

    return deleted[0] ?? null;
  } catch (error) {
    console.error('Database morse note delete failed:', error);
    throw new Error('Gagal menghapus catatan Morse.', { cause: error });
  }
}

export async function clearUserMorseNotes(userId: number) {
  try {
    await db.delete(morseNotes).where(eq(morseNotes.userId, userId));
  } catch (error) {
    console.error('Database morse notes clear failed:', error);
    throw new Error('Gagal membersihkan catatan Morse.', { cause: error });
  }
}
