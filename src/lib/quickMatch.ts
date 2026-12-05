// =====================================================================
// PortMasters 2 Parallel Release: Quick Start Match
// [MANIFEST 17] Pure matching and preference rules with no database or
// Socket.IO imports, so eligibility, tie breaking, and difficulty
// pairing can be unit tested directly and shared cleanly between server
// handlers and client controls.
// =====================================================================
import {
  DEFAULT_DIFFICULTY,
  DIFFICULTIES,
  type Difficulty,
} from "./game/difficulty";

export type QuickMatchPreference = Difficulty | "any";

// Rooms holding at least this many captains already have a healthy table,
// so Quick Start only routes solo captains into open rooms smaller than
// this cap (always filling one captain lone hosts first).
export const QUICK_MATCH_MAX_MEMBERS = 4;

export type QuickMatchRoomCandidate = {
  id: string;
  isPublic: boolean;
  started: boolean;
  currentPhase: string;
  difficulty: string;
  memberIds: string[];
  createdAtMs: number;
};

export type QueuedCaptain = {
  userId: string;
  preference: QuickMatchPreference;
  joinedAt: number;
};

export function isValidQuickMatchPreference(
  value: unknown,
): value is QuickMatchPreference {
  return (
    value === "any" ||
    (typeof value === "string" &&
      Object.prototype.hasOwnProperty.call(DIFFICULTIES, value))
  );
}

export function normalizeQuickMatchPreference(
  value: unknown,
): QuickMatchPreference {
  return isValidQuickMatchPreference(value) ? value : "any";
}

export function arePreferencesCompatible(
  a: QuickMatchPreference,
  b: QuickMatchPreference,
): boolean {
  return a === "any" || b === "any" || a === b;
}

export function resolveMatchedDifficulty(
  a: QuickMatchPreference,
  b: QuickMatchPreference,
): Difficulty {
  if (a !== "any") return a;
  if (b !== "any") return b;
  return DEFAULT_DIFFICULTY;
}

export function pickOpenRoomForQuickMatch<T extends QuickMatchRoomCandidate>(
  rooms: readonly T[],
  userId: string,
  preference: QuickMatchPreference,
): T | null {
  const eligible = rooms.filter((r) => {
    if (!r.isPublic || r.started || r.currentPhase !== "0") return false;
    if (r.memberIds.length < 1 || r.memberIds.length >= QUICK_MATCH_MAX_MEMBERS)
      return false;
    if (r.memberIds.includes(userId)) return false;
    return preference === "any" || r.difficulty === preference;
  });
  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    const sizeDiff = a.memberIds.length - b.memberIds.length;
    if (sizeDiff !== 0) return sizeDiff;
    return a.createdAtMs - b.createdAtMs;
  });
  return eligible[0];
}

export function findCompatibleQueuedOpponent<T extends QueuedCaptain>(
  queue: Iterable<T>,
  userId: string,
  preference: QuickMatchPreference,
): T | null {
  const ordered = Array.from(queue)
    .filter((entry) => entry.userId !== userId)
    .sort((a, b) => a.joinedAt - b.joinedAt);
  for (const entry of ordered) {
    if (arePreferencesCompatible(entry.preference, preference)) return entry;
  }
  return null;
}

export function quickMatchRoomName(code: string): string {
  return `Quick Voyage · ${code}`;
}
