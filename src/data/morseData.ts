export type MorseSymbol = '.' | '-';

export interface MorseEntry {
  char: string;
  code: string;
  category: 'huruf' | 'angka' | 'tanda_baca';
  stage: 1 | 2 | 3;
  phonetic: string;
  tip: string;
}

export const MORSE_ENTRIES: MorseEntry[] = [
  // Tahap 1: Huruf Inti & Ritme
  { char: 'E', code: '.', category: 'huruf', stage: 1, phonetic: 'di', tip: '1 ketukan singkat' },
  { char: 'T', code: '-', category: 'huruf', stage: 1, phonetic: 'daa', tip: '1 ketukan panjang' },
  { char: 'I', code: '..', category: 'huruf', stage: 1, phonetic: 'di-di', tip: '2 titik cepat' },
  { char: 'A', code: '.-', category: 'huruf', stage: 1, phonetic: 'di-daa', tip: 'Pendek lalu panjang' },
  { char: 'N', code: '-.', category: 'huruf', stage: 1, phonetic: 'daa-di', tip: 'Panjang lalu pendek' },
  { char: 'M', code: '--', category: 'huruf', stage: 1, phonetic: 'daa-daa', tip: '2 garis mantap' },

  // Tahap 2: Kombinasi & Pola Populer
  { char: 'S', code: '...', category: 'huruf', stage: 2, phonetic: 'di-di-di', tip: '3 titik cepat (awal SOS)' },
  { char: 'O', code: '---', category: 'huruf', stage: 2, phonetic: 'daa-daa-daa', tip: '3 garis panjang (tengah SOS)' },
  { char: 'R', code: '.-.', category: 'huruf', stage: 2, phonetic: 'di-daa-di', tip: 'Garis diapit 2 titik' },
  { char: 'K', code: '-.-', category: 'huruf', stage: 2, phonetic: 'daa-di-daa', tip: 'Titik diapit 2 garis' },
  { char: 'D', code: '-..', category: 'huruf', stage: 2, phonetic: 'daa-di-di', tip: '1 garis diikuti 2 titik' },
  { char: 'U', code: '..-', category: 'huruf', stage: 2, phonetic: 'di-di-daa', tip: '2 titik diikuti 1 garis' },
  { char: 'W', code: '.--', category: 'huruf', stage: 2, phonetic: 'di-daa-daa', tip: '1 titik diikuti 2 garis' },
  { char: 'G', code: '--.', category: 'huruf', stage: 2, phonetic: 'daa-daa-di', tip: '2 garis diikuti 1 titik' },
  { char: 'H', code: '....', category: 'huruf', stage: 2, phonetic: 'di-di-di-di', tip: '4 titik beruntun' },
  { char: 'L', code: '.-..', category: 'huruf', stage: 2, phonetic: 'di-daa-di-di', tip: 'Titik, garis, lalu 2 titik' },

  // Tahap 3: Alfabet Penuh
  { char: 'B', code: '-...', category: 'huruf', stage: 3, phonetic: 'daa-di-di-di', tip: '1 garis lalu 3 titik' },
  { char: 'C', code: '-.-.', category: 'huruf', stage: 3, phonetic: 'daa-di-daa-di', tip: 'Panjang-pendek berselang' },
  { char: 'F', code: '..-.', category: 'huruf', stage: 3, phonetic: 'di-di-daa-di', tip: '2 titik, 1 garis, 1 titik' },
  { char: 'J', code: '.---', category: 'huruf', stage: 3, phonetic: 'di-daa-daa-daa', tip: '1 titik lalu 3 garis' },
  { char: 'P', code: '.--.', category: 'huruf', stage: 3, phonetic: 'di-daa-daa-di', tip: '2 garis diapit 2 titik' },
  { char: 'Q', code: '--.-', category: 'huruf', stage: 3, phonetic: 'daa-daa-di-daa', tip: '2 garis, 1 titik, 1 garis' },
  { char: 'V', code: '...-', category: 'huruf', stage: 3, phonetic: 'di-di-di-daa', tip: '3 titik lalu 1 garis' },
  { char: 'X', code: '-..-', category: 'huruf', stage: 3, phonetic: 'daa-di-di-daa', tip: '2 titik diapit 2 garis' },
  { char: 'Y', code: '-.--', category: 'huruf', stage: 3, phonetic: 'daa-di-daa-daa', tip: 'Garis, titik, lalu 2 garis' },
  { char: 'Z', code: '--..', category: 'huruf', stage: 3, phonetic: 'daa-daa-di-di', tip: '2 garis lalu 2 titik' },

  // Angka 0–9
  { char: '1', code: '.----', category: 'angka', stage: 3, phonetic: 'di-daa-daa-daa-daa', tip: '1 titik, sisanya garis (5 sinyal)' },
  { char: '2', code: '..---', category: 'angka', stage: 3, phonetic: 'di-di-daa-daa-daa', tip: '2 titik di awal, 3 garis' },
  { char: '3', code: '...--', category: 'angka', stage: 3, phonetic: 'di-di-di-daa-daa', tip: '3 titik di awal, 2 garis' },
  { char: '4', code: '....-', category: 'angka', stage: 3, phonetic: 'di-di-di-di-daa', tip: '4 titik di awal, 1 garis' },
  { char: '5', code: '.....', category: 'angka', stage: 3, phonetic: 'di-di-di-di-di', tip: '5 titik seluruhnya' },
  { char: '6', code: '-....', category: 'angka', stage: 3, phonetic: 'daa-di-di-di-di', tip: '1 garis di awal, 4 titik' },
  { char: '7', code: '--...', category: 'angka', stage: 3, phonetic: 'daa-daa-di-di-di', tip: '2 garis di awal, 3 titik' },
  { char: '8', code: '---..', category: 'angka', stage: 3, phonetic: 'daa-daa-daa-di-di', tip: '3 garis di awal, 2 titik' },
  { char: '9', code: '----.', category: 'angka', stage: 3, phonetic: 'daa-daa-daa-daa-di', tip: '4 garis di awal, 1 titik' },
  { char: '0', code: '-----', category: 'angka', stage: 3, phonetic: 'daa-daa-daa-daa-daa', tip: '5 garis seluruhnya' },

  // Tanda Baca
  { char: '.', code: '.-.-.-', category: 'tanda_baca', stage: 3, phonetic: 'di-daa-di-daa-di-daa', tip: 'Pola titik-garis 3 pasang' },
  { char: ',', code: '--..--', category: 'tanda_baca', stage: 3, phonetic: 'daa-daa-di-di-daa-daa', tip: '2 garis, 2 titik, 2 garis' },
  { char: '?', code: '..--..', category: 'tanda_baca', stage: 3, phonetic: 'di-di-daa-daa-di-di', tip: 'Simetris: 2 titik, 2 garis, 2 titik' },
  { char: '!', code: '-.-.--', category: 'tanda_baca', stage: 3, phonetic: 'daa-di-daa-di-daa-daa', tip: 'Tanda seru standar internasional' },
  { char: '/', code: '-..-.', category: 'tanda_baca', stage: 3, phonetic: 'daa-di-di-daa-di', tip: 'Garis miring pemisah' },
  { char: '-', code: '-....-', category: 'tanda_baca', stage: 3, phonetic: 'daa-di-di-di-di-daa', tip: '4 titik diapit 2 garis' },
  { char: ':', code: '---...', category: 'tanda_baca', stage: 3, phonetic: 'daa-daa-daa-di-di-di', tip: '3 garis lalu 3 titik' },
  { char: '(', code: '-.--.', category: 'tanda_baca', stage: 3, phonetic: 'daa-di-daa-daa-di', tip: 'Kurung buka' },
  { char: ')', code: '-.--.-', category: 'tanda_baca', stage: 3, phonetic: 'daa-di-daa-daa-di-daa', tip: 'Kurung tutup' },
  { char: '@', code: '.--.-.', category: 'tanda_baca', stage: 3, phonetic: 'di-daa-daa-di-daa-di', tip: 'Simbol surel (A + C digabung)' },
];

export const MORSE_MAP: Record<string, string> = MORSE_ENTRIES.reduce(
  (acc, item) => {
    acc[item.char] = item.code;
    return acc;
  },
  {} as Record<string, string>,
);

export const REVERSE_MORSE_MAP: Record<string, string> = MORSE_ENTRIES.reduce(
  (acc, item) => {
    acc[item.code] = item.char;
    return acc;
  },
  {} as Record<string, string>,
);

export const ENTRY_BY_CHAR: Record<string, MorseEntry> = MORSE_ENTRIES.reduce(
  (acc, item) => {
    acc[item.char] = item;
    return acc;
  },
  {} as Record<string, MorseEntry>,
);

export interface TextMorseToken {
  id: string;
  char: string;
  code: string;
  isWordSpace: boolean;
  supported: boolean;
}

export interface DecodedMorseResult {
  text: string;
  tokens: {
    id: string;
    code: string;
    char: string;
    isWordSpace: boolean;
    valid: boolean;
  }[];
  hasInvalid: boolean;
}

export function normalizeMorseInput(raw: string): string {
  return raw
    .replace(/[·•●]/g, '.')
    .replace(/[—–−▬_]/g, '-')
    .replace(/\|/g, '/');
}

export function parseTextToMorseTokens(text: string): {
  morseString: string;
  tokens: TextMorseToken[];
  unsupportedChars: string[];
} {
  const trimmed = text.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (!trimmed) {
    return { morseString: '', tokens: [], unsupportedChars: [] };
  }

  const tokens: TextMorseToken[] = [];
  const morseParts: string[] = [];
  const unsupportedSet = new Set<string>();

  for (let i = 0; i < trimmed.length; i++) {
    const rawChar = trimmed[i];
    if (rawChar === ' ') {
      tokens.push({
        id: `tok-${i}`,
        char: ' ',
        code: '/',
        isWordSpace: true,
        supported: true,
      });
      morseParts.push('/');
      continue;
    }

    const upper = rawChar.toUpperCase();
    const code = MORSE_MAP[upper];
    if (code) {
      tokens.push({
        id: `tok-${i}`,
        char: upper,
        code,
        isWordSpace: false,
        supported: true,
      });
      morseParts.push(code);
    } else {
      unsupportedSet.add(rawChar);
      tokens.push({
        id: `tok-${i}`,
        char: upper,
        code: '?',
        isWordSpace: false,
        supported: false,
      });
      morseParts.push('?');
    }
  }

  return {
    morseString: morseParts.join(' '),
    tokens,
    unsupportedChars: Array.from(unsupportedSet),
  };
}

export function parseMorseToText(rawMorse: string): DecodedMorseResult {
  const normalized = normalizeMorseInput(rawMorse).trim();
  if (!normalized) {
    return { text: '', tokens: [], hasInvalid: false };
  }

  // Treat 3 or more spaces as word separator if '/' is not used
  const standardized = normalized
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/ {3,}/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim();

  const rawParts = standardized.split(' ');
  const tokens: DecodedMorseResult['tokens'] = [];
  let textOutput = '';
  let hasInvalid = false;

  rawParts.forEach((part, idx) => {
    if (part === '/') {
      tokens.push({
        id: `dec-${idx}`,
        code: '/',
        char: ' ',
        isWordSpace: true,
        valid: true,
      });
      textOutput += ' ';
      return;
    }

    const decoded = REVERSE_MORSE_MAP[part];
    if (decoded) {
      tokens.push({
        id: `dec-${idx}`,
        code: part,
        char: decoded,
        isWordSpace: false,
        valid: true,
      });
      textOutput += decoded;
    } else {
      hasInvalid = true;
      tokens.push({
        id: `dec-${idx}`,
        code: part,
        char: '?',
        isWordSpace: false,
        valid: false,
      });
      textOutput += '?';
    }
  });

  return { text: textOutput, tokens, hasInvalid };
}

export function getUnitDurationMs(wpm: number): number {
  const clamped = Math.max(5, Math.min(35, wpm));
  return Math.round(1200 / clamped);
}

export interface LearningStage {
  id: 1 | 2 | 3;
  title: string;
  subtitle: string;
  description: string;
  chars: string[];
  practiceWords: string[];
}

export const LEARNING_STAGES: LearningStage[] = [
  {
    id: 1,
    title: 'Tahap 1: Huruf Inti & Ritme Dasar',
    subtitle: '6 huruf dasar · E, T, I, A, N, M',
    description:
      'Mulai dari dua sinyal paling mendasar: titik singkat (Dit) dan garis panjang (Dah), lalu kombinasikan menjadi 6 huruf pertama.',
    chars: ['E', 'T', 'I', 'A', 'N', 'M'],
    practiceWords: ['ET', 'AT', 'IN', 'AM', 'TIM', 'MATA', 'NAMA', 'AMAN', 'MINI'],
  },
  {
    id: 2,
    title: 'Tahap 2: Kombinasi & Kata Populer',
    subtitle: '10 huruf menengah · S, O, R, K, D, U, W, G, H, L',
    description:
      'Kuasai kombinasi 3 hingga 4 sinyal yang sering muncul dalam kata sehari-hari dan sinyal darurat internasional SOS.',
    chars: ['S', 'O', 'R', 'K', 'D', 'U', 'W', 'G', 'H', 'L'],
    practiceWords: ['SOS', 'HALO', 'KOTA', 'SUKA', 'LAGU', 'RUMAH', 'GURU', 'KLM', 'AWAL'],
  },
  {
    id: 3,
    title: 'Tahap 3: Alfabet Penuh & Angka',
    subtitle: '10 huruf lanjutan & angka 0–9',
    description:
      'Lengkapi seluruh 26 huruf alfabet serta pola 5-sinyal terstruktur untuk angka 0 sampai 9.',
    chars: ['B', 'C', 'F', 'J', 'P', 'Q', 'V', 'X', 'Y', 'Z', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    practiceWords: ['RADIO', 'MORSE', 'SINYAL', 'JAYA', 'ZEBRA', '2026', '505', 'KODE 12'],
  },
];

export interface DichotomyNode {
  code: string;
  label: string;
  sublabel?: string;
  dit?: DichotomyNode;
  dah?: DichotomyNode;
}

export const DICHOTOMY_TREE: DichotomyNode = {
  code: '',
  label: 'Mulai',
  sublabel: 'Kiri: Dit (.) · Kanan: Dah (-)',
  dit: {
    code: '.',
    label: 'E',
    dit: {
      code: '..',
      label: 'I',
      dit: {
        code: '...',
        label: 'S',
        dit: { code: '....', label: 'H' },
        dah: { code: '...-', label: 'V' },
      },
      dah: {
        code: '..-',
        label: 'U',
        dit: { code: '..-.', label: 'F' },
      },
    },
    dah: {
      code: '.-',
      label: 'A',
      dit: {
        code: '.-.',
        label: 'R',
        dit: { code: '.-..', label: 'L' },
      },
      dah: {
        code: '.--',
        label: 'W',
        dit: { code: '.--.', label: 'P' },
        dah: { code: '.---', label: 'J' },
      },
    },
  },
  dah: {
    code: '-',
    label: 'T',
    dit: {
      code: '-.',
      label: 'N',
      dit: {
        code: '-..',
        label: 'D',
        dit: { code: '-...', label: 'B' },
        dah: { code: '-..-', label: 'X' },
      },
      dah: {
        code: '-.-',
        label: 'K',
        dit: { code: '-.-.', label: 'C' },
        dah: { code: '-.--', label: 'Y' },
      },
    },
    dah: {
      code: '--',
      label: 'M',
      dit: {
        code: '--.',
        label: 'G',
        dit: { code: '--..', label: 'Z' },
        dah: { code: '--.-', label: 'Q' },
      },
      dah: {
        code: '---',
        label: 'O',
      },
    },
  },
};
