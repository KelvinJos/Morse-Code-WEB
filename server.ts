import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  clearUserMorseNotes,
  createUserMorseNote,
  deleteUserMorseNote,
  getOrCreateUser,
  getUserLearningProgress,
  getUserMorseNotes,
  updateUserAudioPreferences,
  upsertUserStageProgress,
} from './src/db/users.ts';
import {
  createMultiplayerRoom,
  executeMultiplayerAction,
  joinMultiplayerRoom,
  leaveMultiplayerRoom,
  pruneExpiredRoomsAndSignals,
  RoomActionError,
  sanitizeText,
  syncMultiplayerRoomState,
} from './src/db/multiplayer.ts';
import type { MultiplayerAction } from './src/types/multiplayer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function extractPlayerToken(req: express.Request): string {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }
  const bodyToken = req.body?.playerToken;
  return typeof bodyToken === 'string' ? bodyToken.trim() : '';
}

function handleMpError(res: express.Response, error: unknown, fallbackMessage: string): void {
  if (error instanceof RoomActionError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  const message = error instanceof Error ? error.message : fallbackMessage;
  res.status(500).json({ error: message });
}

setInterval(() => {
  void pruneExpiredRoomsAndSignals();
}, 5 * 60 * 1000).unref();

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);

  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/me/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const user = await getOrCreateUser(uid, email, displayName);
      const [progressRows, noteRows] = await Promise.all([
        getUserLearningProgress(user.id),
        getUserMorseNotes(user.id),
      ]);

      res.json({
        user: {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
        },
        audioSettings: {
          wpm: user.audioWpm,
          frequency: user.audioFrequency,
          volume: user.audioVolume / 100,
        },
        learningProgress: progressRows.map((row) => ({
          stageId: row.stageId,
          bestScore: row.bestScore,
          completed: row.completed,
          tapMastered: row.tapMastered,
        })),
        notes: noteRows.map((note) => ({
          id: note.id,
          source: note.source,
          morse: note.morse,
          decodedText: note.decodedText,
          createdAt: note.createdAt,
        })),
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal memuat profil pengguna.';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/me/audio', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const wpm = Number(req.body?.wpm);
      const frequency = Number(req.body?.frequency);
      const volume = Number(req.body?.volume);
      if (!Number.isFinite(wpm) || !Number.isFinite(frequency) || !Number.isFinite(volume)) {
        res.status(400).json({ error: 'Nilai pengaturan audio tidak valid.' });
        return;
      }

      const user = await getOrCreateUser(uid, email, displayName);
      const updated = await updateUserAudioPreferences(user.id, {
        wpm,
        frequency,
        volumePercent: Math.round(volume * 100),
      });

      res.json({
        audioSettings: {
          wpm: updated.audioWpm,
          frequency: updated.audioFrequency,
          volume: updated.audioVolume / 100,
        },
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal menyimpan pengaturan audio.';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/me/progress/:stageId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const stageId = Number(req.params.stageId);
      if (![1, 2, 3].includes(stageId)) {
        res.status(400).json({ error: 'Tahap belajar tidak valid.' });
        return;
      }

      const quizScorePct =
        typeof req.body?.quizScorePct === 'number' ? req.body.quizScorePct : undefined;
      const tapIncrement =
        typeof req.body?.tapIncrement === 'number' ? req.body.tapIncrement : undefined;

      const user = await getOrCreateUser(uid, email, displayName);
      const row = await upsertUserStageProgress(user.id, stageId, {
        quizScorePct,
        tapIncrement,
      });

      res.json({
        stageId: row.stageId,
        bestScore: row.bestScore,
        completed: row.completed,
        tapMastered: row.tapMastered,
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal memperbarui progres belajar.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/me/notes', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const morse = sanitizeText(req.body?.morse, 600);
      const decodedText = sanitizeText(req.body?.decodedText, 300);
      const source = req.body?.source === 'penerjemah' ? 'penerjemah' : 'bebas';

      if (!morse || !decodedText) {
        res.status(400).json({ error: 'Isi kode Morse dan teks tidak boleh kosong.' });
        return;
      }

      const user = await getOrCreateUser(uid, email, displayName);
      const note = await createUserMorseNote(user.id, {
        source,
        morse,
        decodedText,
      });

      res.status(201).json({
        note: {
          id: note.id,
          source: note.source,
          morse: note.morse,
          decodedText: note.decodedText,
          createdAt: note.createdAt,
        },
      });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal menyimpan catatan Morse.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/me/notes/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const noteId = Number(req.params.id);
      if (!Number.isInteger(noteId) || noteId <= 0) {
        res.status(400).json({ error: 'ID catatan tidak valid.' });
        return;
      }

      const user = await getOrCreateUser(uid, email, displayName);
      const deleted = await deleteUserMorseNote(user.id, noteId);
      if (!deleted) {
        res.status(404).json({ error: 'Catatan tidak ditemukan.' });
        return;
      }

      res.json({ deletedId: deleted.id });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal menghapus catatan Morse.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/me/notes', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      const email = req.user?.email || '';
      const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
      if (!uid) {
        res.status(401).json({ error: 'Identitas pengguna tidak ditemukan.' });
        return;
      }

      const user = await getOrCreateUser(uid, email, displayName);
      await clearUserMorseNotes(user.id);
      res.json({ ok: true });
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal membersihkan catatan Morse.';
      res.status(500).json({ error: message });
    }
  });

  // Stateless PostgreSQL-backed multiplayer endpoints
  app.post('/api/mp/rooms', async (req, res) => {
    try {
      const result = await createMultiplayerRoom(req.body?.name);
      res.status(201).json(result);
    } catch (error) {
      handleMpError(res, error, 'Gagal membuat room multiplayer.');
    }
  });

  app.post('/api/mp/rooms/join', async (req, res) => {
    try {
      const result = await joinMultiplayerRoom(req.body?.roomId, req.body?.name);
      res.json(result);
    } catch (error) {
      handleMpError(res, error, 'Gagal bergabung ke room multiplayer.');
    }
  });

  app.get('/api/mp/rooms/:roomId/state', async (req, res) => {
    try {
      const playerToken = extractPlayerToken(req);
      const sinceSeq = Number(req.query.sinceSeq) || 0;
      const state = await syncMultiplayerRoomState(req.params.roomId, playerToken, sinceSeq);
      res.json(state);
    } catch (error) {
      handleMpError(res, error, 'Gagal menyinkronkan status room.');
    }
  });

  app.post('/api/mp/rooms/:roomId/action', async (req, res) => {
    try {
      const playerToken = extractPlayerToken(req);
      const action = req.body?.action as MultiplayerAction | undefined;
      const sinceSeq = Number(req.body?.sinceSeq) || 0;

      if (!action || typeof action !== 'object' || typeof action.type !== 'string') {
        res.status(400).json({ error: 'Aksi multiplayer tidak valid.' });
        return;
      }

      const state = await executeMultiplayerAction(
        req.params.roomId,
        playerToken,
        action,
        sinceSeq,
      );
      res.json(state);
    } catch (error) {
      handleMpError(res, error, 'Gagal memproses aksi multiplayer.');
    }
  });

  app.post('/api/mp/rooms/:roomId/leave', async (req, res) => {
    try {
      const playerToken = extractPlayerToken(req);
      await leaveMultiplayerRoom(req.params.roomId, playerToken);
      res.json({ ok: true });
    } catch (error) {
      handleMpError(res, error, 'Gagal keluar dari room.');
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Studio Morse server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
