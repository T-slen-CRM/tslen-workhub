// Project keys and Task keys (see GLOSSARY.md and docs/adr/0005).
// A Project key is 2-6 uppercase Latin letters, unique within its Company;
// a Task key is `<Project key>-<number>`, e.g. `WEB-42`.

export const PROJECT_KEY_MIN_LENGTH = 2;
export const PROJECT_KEY_MAX_LENGTH = 6;
export const PROJECT_KEY_PATTERN = /^[A-Z]{2,6}$/;

/** Task numbers and ids are Postgres `integer`s; anything larger can't name a row. */
export const MAX_TASK_NUMBER = 2147483647;

const TASK_KEY_PATTERN =/^([A-Za-z]{2,6})-([1-9][0-9]{0,9})$/;

export interface ParsedTaskKey {
  projectKey: string;
  number: number;
}

/** What `GET /tasks/key/:key` answers: where the task (found by a current or old key) lives now. */
export interface TaskKeyLookup {
  id: number;
  /** The task's current Task key, which differs from the one asked for after a move. */
  key: string;
  projectId: number;
  projectName: string | null;
}

export function isValidProjectKey(key: unknown): key is string {
  return typeof key === 'string' && PROJECT_KEY_PATTERN.test(key);
}

/** Trimmed and upper-cased; null for anything but a string. Not validated. */
export function normalizeProjectKey(key: unknown): string | null {
  return typeof key === 'string' ? key.trim().toUpperCase() : null;
}

export function formatTaskKey(
  projectKey: string | null | undefined,
  number: number | null | undefined,
): string | null {
  if (!projectKey || number === null || number === undefined) {
    return null;
  }
  return `${projectKey}-${number}`;
}

/** `web-42` / ` WEB-42 ` → { projectKey: 'WEB', number: 42 }; null when it is not a Task key. */
export function parseTaskKey(input: unknown): ParsedTaskKey | null {
  if (typeof input !== 'string') {
    return null;
  }
  const match = TASK_KEY_PATTERN.exec(input.trim());
  if (!match) {
    return null;
  }
  const number = Number(match[2]);
  if (!Number.isSafeInteger(number) || number > MAX_TASK_NUMBER) {
    return null;
  }
  return { projectKey: match[1].toUpperCase(), number };
}

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ye', ё: 'yo',
  ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'yi', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh',
  ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e',
  ю: 'yu', я: 'ya',
};

/** The name's words in Latin letters only: Cyrillic transliterated, diacritics dropped, anything else a separator. */
export function latinWords(name: string | null | undefined): string[] {
  if (!name) {
    return [];
  }
  const latin = [...name.toLowerCase()]
    .map((char) => CYRILLIC_TO_LATIN[char] ?? char)
    .join('')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  return latin.split(/[^a-z]+/).filter((word) => word.length > 0).map((word) => word.toUpperCase());
}

/**
 * A Project key suggested from a Project name: the initials of a
 * multi-word name (up to six), or the first three letters of a one-word
 * name. Empty when the name has fewer than two Latin letters to offer.
 */
export function suggestProjectKey(name: string | null | undefined): string {
  const words = latinWords(name);
  if (words.length >= 2) {
    return words.map((word) => word[0]).join('').slice(0, PROJECT_KEY_MAX_LENGTH);
  }
  if (words.length === 1 && words[0].length >= PROJECT_KEY_MIN_LENGTH) {
    return words[0].slice(0, 3);
  }
  return '';
}

/** What generateProjectKeys needs of a Project. */
export interface ProjectKeySource {
  id: number;
  companyId: number | null;
  name: string | null;
}

/** The key given to a Project whose name offers fewer than two Latin letters. */
export const FALLBACK_PROJECT_KEY = 'PRJ';
const KEY_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Keys to try for one name, best first: the suggestion, longer prefixes of the name, then letter suffixes. */
export function* projectKeyCandidates(name: string | null | undefined): Generator<string> {
  const base = suggestProjectKey(name) || FALLBACK_PROJECT_KEY;
  yield base;
  const letters = latinWords(name).join('');
  if (letters.startsWith(base)) {
    for (let length = base.length + 1; length <= Math.min(PROJECT_KEY_MAX_LENGTH, letters.length); length++) {
      yield letters.slice(0, length);
    }
  }
  for (const a of KEY_LETTERS) {
    yield base.slice(0, 5) + a;
  }
  for (const a of KEY_LETTERS) {
    for (const b of KEY_LETTERS) {
      yield base.slice(0, 4) + a + b;
    }
  }
  for (const a of KEY_LETTERS) {
    for (const b of KEY_LETTERS) {
      for (const c of KEY_LETTERS) {
        yield base.slice(0, 3) + a + b + c;
      }
    }
  }
}

/**
 * A Project key for every Project, derived from its name and unique
 * within its Company: on a collision the lower id keeps the plain key and
 * later ones get longer or suffixed keys. Used by the migration that
 * introduced Project keys.
 */
export function generateProjectKeys(projects: ProjectKeySource[]): Map<number, string> {
  const taken = new Map<number | null, Set<string>>();
  const keys = new Map<number, string>();
  for (const project of [...projects].sort((a, b) => Number(a.id) - Number(b.id))) {
    const companyId =
      project.companyId === null || project.companyId === undefined ? null : Number(project.companyId);
    const used = taken.get(companyId) ?? new Set<string>();
    taken.set(companyId, used);
    let key: string | null = null;
    for (const candidate of projectKeyCandidates(project.name)) {
      if (isValidProjectKey(candidate) && !used.has(candidate)) {
        key = candidate;
        break;
      }
    }
    if (key === null) {
      throw new Error(`No free Project key left for project ${project.id}`);
    }
    used.add(key);
    keys.set(Number(project.id), key);
  }
  return keys;
}
