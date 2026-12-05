import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import type { AudioSettings } from '../utils/morseAudio';

export interface RemoteStageProgress {
  stageId: number;
  bestScore: number;
  completed: boolean;
  tapMastered: number;
}

export interface SavedMorseNote {
  id: number;
  source: string;
  morse: string;
  decodedText: string;
  createdAt: string;
}

interface AuthContextValue {
  user: User | null;
  authLoading: boolean;
  authError: string | null;
  profileLoaded: boolean;
  remoteProgress: Record<number, RemoteStageProgress>;
  savedNotes: SavedMorseNote[];
  remoteAudioSettings: AudioSettings | null;
  signInWithGoogle: () => Promise<void>;
  signOutAccount: () => Promise<void>;
  saveAudioPreferences: (settings: AudioSettings) => Promise<void>;
  saveStageProgress: (
    stageId: 1 | 2 | 3,
    payload: { quizScorePct?: number; tapIncrement?: number },
  ) => Promise<void>;
  saveMorseNote: (payload: {
    source: 'bebas' | 'penerjemah';
    morse: string;
    decodedText: string;
  }) => Promise<SavedMorseNote | null>;
  deleteMorseNote: (noteId: number) => Promise<void>;
  clearAllMorseNotes: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [remoteProgress, setRemoteProgress] = useState<Record<number, RemoteStageProgress>>({});
  const [savedNotes, setSavedNotes] = useState<SavedMorseNote[]>([]);
  const [remoteAudioSettings, setRemoteAudioSettings] = useState<AudioSettings | null>(null);

  const authFetch = useCallback(
    async (targetUser: User, path: string, init?: RequestInit) => {
      const token = await targetUser.getIdToken();
      const headers = new Headers(init?.headers);
      headers.set('Authorization', `Bearer ${token}`);
      if (init?.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      return fetch(path, { ...init, headers });
    },
    [],
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthLoading(false);

      if (!nextUser) {
        setProfileLoaded(false);
        setRemoteProgress({});
        setSavedNotes([]);
        setRemoteAudioSettings(null);
        return;
      }

      try {
        const res = await authFetch(nextUser, '/api/me/profile');
        if (!res.ok) {
          return;
        }
        const data = (await res.json()) as {
          audioSettings?: AudioSettings;
          learningProgress?: RemoteStageProgress[];
          notes?: SavedMorseNote[];
        };

        if (data.audioSettings) {
          setRemoteAudioSettings(data.audioSettings);
        }
        if (Array.isArray(data.learningProgress)) {
          const map: Record<number, RemoteStageProgress> = {};
          for (const row of data.learningProgress) {
            map[row.stageId] = row;
          }
          setRemoteProgress(map);
        }
        if (Array.isArray(data.notes)) {
          setSavedNotes(data.notes);
        }
        setProfileLoaded(true);
      } catch {
        // Keep local experience active if profile sync fails
      }
    });

    return () => unsubscribe();
  }, [authFetch]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/unauthorized-domain' || code === 'auth/popup-blocked') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        try {
          await signInWithRedirect(auth, googleAuthProvider);
          return;
        } catch (redirectErr: unknown) {
          setAuthError(
            `Gagal login di "${host}". Pastikan domain "${host}" sudah ditambahkan di Firebase Console → Authentication → Settings → Authorized domains.`,
          );
          return;
        }
      }
      setAuthError('Gagal masuk dengan akun Google. Coba lagi.');
    }
  }, []);

  const signOutAccount = useCallback(async () => {
    setAuthError(null);
    try {
      await signOut(auth);
    } catch {
      setAuthError('Gagal keluar dari akun.');
    }
  }, []);

  const saveAudioPreferences = useCallback(
    async (settings: AudioSettings) => {
      if (!user) return;
      try {
        await authFetch(user, '/api/me/audio', {
          method: 'PUT',
          body: JSON.stringify(settings),
        });
      } catch {
        // Non-blocking background sync
      }
    },
    [authFetch, user],
  );

  const saveStageProgress = useCallback(
    async (
      stageId: 1 | 2 | 3,
      payload: { quizScorePct?: number; tapIncrement?: number },
    ) => {
      if (!user) return;
      try {
        const res = await authFetch(user, `/api/me/progress/${stageId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        if (!res.ok) return;
        const row = (await res.json()) as RemoteStageProgress;
        setRemoteProgress((prev) => ({
          ...prev,
          [row.stageId]: row,
        }));
      } catch {
        // Keep local progress intact
      }
    },
    [authFetch, user],
  );

  const saveMorseNote = useCallback(
    async (payload: { source: 'bebas' | 'penerjemah'; morse: string; decodedText: string }) => {
      if (!user) return null;
      try {
        const res = await authFetch(user, '/api/me/notes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { note: SavedMorseNote };
        setSavedNotes((prev) => [data.note, ...prev].slice(0, 20));
        return data.note;
      } catch {
        return null;
      }
    },
    [authFetch, user],
  );

  const deleteMorseNote = useCallback(
    async (noteId: number) => {
      if (!user) return;
      try {
        const res = await authFetch(user, `/api/me/notes/${noteId}`, {
          method: 'DELETE',
        });
        if (!res.ok) return;
        setSavedNotes((prev) => prev.filter((item) => item.id !== noteId));
      } catch {
        // Ignore
      }
    },
    [authFetch, user],
  );

  const clearAllMorseNotes = useCallback(async () => {
    if (!user) return;
    try {
      const res = await authFetch(user, '/api/me/notes', {
        method: 'DELETE',
      });
      if (!res.ok) return;
      setSavedNotes([]);
    } catch {
      // Ignore
    }
  }, [authFetch, user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        authLoading,
        authError,
        profileLoaded,
        remoteProgress,
        savedNotes,
        remoteAudioSettings,
        signInWithGoogle,
        signOutAccount,
        saveAudioPreferences,
        saveStageProgress,
        saveMorseNote,
        deleteMorseNote,
        clearAllMorseNotes,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
