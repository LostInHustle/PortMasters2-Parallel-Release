// =====================================================================
// Quick Start Match unit tests (src/lib/quickMatch.ts): preference
// validation/compatibility, open room eligibility and priority ordering,
// FIFO opponent pairing, and difficulty resolution.
//
// Run with: npm run test:quickmatch
// =====================================================================
import { suite, test, assert, assertEqual, summary } from "./harness";
import {
  arePreferencesCompatible,
  findCompatibleQueuedOpponent,
  isValidQuickMatchPreference,
  normalizeQuickMatchPreference,
  pickOpenRoomForQuickMatch,
  QUICK_MATCH_MAX_MEMBERS,
  quickMatchRoomName,
  resolveMatchedDifficulty,
  type QueuedCaptain,
  type QuickMatchRoomCandidate,
} from "../../src/lib/quickMatch";

function room(
  overrides: Partial<QuickMatchRoomCandidate> & { id: string },
): QuickMatchRoomCandidate {
  return {
    isPublic: true,
    started: false,
    currentPhase: "0",
    difficulty: "fair_winds",
    memberIds: ["host1"],
    createdAtMs: 1000,
    ...overrides,
  };
}

suite("quickMatch :: preferences");

test("isValidQuickMatchPreference and normalizeQuickMatchPreference validate tiers and any", () => {
  assert(isValidQuickMatchPreference("any"), "any is valid");
  assert(isValidQuickMatchPreference("fair_winds"), "fair_winds is valid");
  assert(isValidQuickMatchPreference("open_waters"), "open_waters is valid");
  assert(isValidQuickMatchPreference("monsoon"), "monsoon is valid");
  assert(!isValidQuickMatchPreference("storm"), "unknown tier rejected");
  assert(!isValidQuickMatchPreference(null), "null rejected");

  assertEqual(
    normalizeQuickMatchPreference("monsoon"),
    "monsoon",
    "valid tier preserved",
  );
  assertEqual(
    normalizeQuickMatchPreference("invalid"),
    "any",
    "invalid preference falls back to any",
  );
});

test("arePreferencesCompatible and resolveMatchedDifficulty pair preferences cleanly", () => {
  assert(arePreferencesCompatible("any", "any"), "any + any");
  assert(arePreferencesCompatible("any", "monsoon"), "any + specific");
  assert(arePreferencesCompatible("open_waters", "any"), "specific + any");
  assert(
    arePreferencesCompatible("fair_winds", "fair_winds"),
    "matching tiers",
  );
  assert(
    !arePreferencesCompatible("fair_winds", "monsoon"),
    "mismatched specific tiers",
  );

  assertEqual(
    resolveMatchedDifficulty("any", "any"),
    "fair_winds",
    "any + any defaults to fair_winds",
  );
  assertEqual(
    resolveMatchedDifficulty("any", "monsoon"),
    "monsoon",
    "specific choice wins over any",
  );
  assertEqual(
    resolveMatchedDifficulty("open_waters", "any"),
    "open_waters",
    "first captain's specific choice wins over any",
  );
});

suite("quickMatch :: open room eligibility and priority");

test("pickOpenRoomForQuickMatch ignores private, started, mid game, own, or full rooms", () => {
  const fullMembers = Array.from(
    { length: QUICK_MATCH_MAX_MEMBERS },
    (_, i) => `u${i}`,
  );
  const candidates = [
    room({ id: "priv", isPublic: false }),
    room({ id: "started", started: true }),
    room({ id: "midgame", currentPhase: "1" }),
    room({ id: "already_in", memberIds: ["me"] }),
    room({ id: "full", memberIds: fullMembers }),
    room({ id: "empty", memberIds: [] }),
  ];
  assertEqual(
    pickOpenRoomForQuickMatch(candidates, "me", "any"),
    null,
    "no ineligible room selected",
  );
});

test("pickOpenRoomForQuickMatch prioritizes lone hosts and oldest waiting rooms", () => {
  const candidates = [
    room({
      id: "two_old",
      memberIds: ["h1", "h2"],
      createdAtMs: 100,
    }),
    room({
      id: "solo_newer",
      memberIds: ["h3"],
      createdAtMs: 500,
    }),
    room({
      id: "solo_oldest",
      memberIds: ["h4"],
      createdAtMs: 200,
    }),
  ];
  assertEqual(
    pickOpenRoomForQuickMatch(candidates, "me", "any")?.id,
    "solo_oldest",
    "picks the oldest waiting room with one member first",
  );
  assertEqual(
    pickOpenRoomForQuickMatch([candidates[0]], "me", "any")?.id,
    "two_old",
    "still fills open rooms with two or three members when no lone host room is open",
  );
});

test("pickOpenRoomForQuickMatch respects specific difficulty preference", () => {
  const candidates = [
    room({ id: "fw", difficulty: "fair_winds", createdAtMs: 100 }),
    room({ id: "ow", difficulty: "open_waters", createdAtMs: 200 }),
  ];
  assertEqual(
    pickOpenRoomForQuickMatch(candidates, "me", "open_waters")?.id,
    "ow",
    "matches requested difficulty",
  );
  assertEqual(
    pickOpenRoomForQuickMatch(candidates, "me", "monsoon"),
    null,
    "returns null when no room matches requested tier",
  );
});

suite("quickMatch :: queue pairing");

test("findCompatibleQueuedOpponent picks FIFO compatible opponent and never self-matches", () => {
  const queue: QueuedCaptain[] = [
    { userId: "me", preference: "any", joinedAt: 100 },
    { userId: "monsoon_waiter", preference: "monsoon", joinedAt: 200 },
    { userId: "any_waiter", preference: "any", joinedAt: 300 },
    { userId: "fw_waiter", preference: "fair_winds", joinedAt: 400 },
  ];
  assertEqual(
    findCompatibleQueuedOpponent(queue, "me", "fair_winds")?.userId,
    "any_waiter",
    "skips self and incompatible monsoon waiter, picks earliest compatible captain",
  );
  assertEqual(
    findCompatibleQueuedOpponent(queue, "me", "monsoon")?.userId,
    "monsoon_waiter",
    "picks earliest monsoon waiter for monsoon request",
  );
  assertEqual(
    findCompatibleQueuedOpponent([queue[1]], "me", "fair_winds"),
    null,
    "returns null when no queued opponent is compatible",
  );
});

test("quickMatchRoomName stays within room name limit", () => {
  const name = quickMatchRoomName("ABCD23");
  assert(name.length <= 40 && name.includes("ABCD23"), "valid room name");
});

process.exit(summary() ? 0 : 1);
