"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { api } from "@/lib/api";
import type { Socket } from "socket.io-client";
import {
  phaseLabel,
  showWelcome,
  snapToCheckpoint,
  startBoonDrafting,
} from "@/lib/game/engine";
import {
  createInitialGameState,
  normalizeInventory,
  normalizeWorkerRoster,
  type GameContext,
  type GameState,
} from "@/lib/game/types";
import { renownStartingGoldBonus } from "@/lib/game/legacy";
import { normalizeDifficulty, type Difficulty } from "@/lib/game/difficulty";

// The most log lines a session keeps around at once (see the APPLY case
// below, the only place this is enforced). Named so the two places that
// once used a bare 500 stay in sync by construction rather than by habit.
const LEDGER_LINE_CAP = 500;

// Exported (along with Action and reducer below) so the reducer, a pure
// function with no React dependency, can be unit tested directly without
// mounting a component or a browser. See scripts/tests/unit.session.ts.
export type SessionState = {
  game: GameState;
  logs: string[];
  // The lines a single APPLY just added, before the LEDGER_LINE_CAP trim
  // (below) drops entries off the front. GameRoom's toast effect used to
  // infer "what's new" by diffing state.logs.length against a remembered
  // count, which silently stopped working the moment a voyage's ledger hit
  // that cap: once logs.length pins at the cap forever, length never grows
  // again, so the diff read as "nothing new" for every action from then on,
  // even though each one was still landing in the ledger. Handing the
  // actual new lines out of the reducer sidesteps length entirely.
  newLines: string[];
  loaded: boolean;
  saving: boolean;
  lastSavedAt: number | null;
  // True while the game in hand is a stand in (the load timed out or failed).
  // Autosave holds off until a real save arrives, so the stand in can never
  // overwrite a voyage that was only slow to load.
  provisional?: boolean;
  // Whether the most recent autosave failed, so the control bar can say so
  // instead of claiming the voyage is saved.
  saveFailed?: boolean;
};

type Action =
  | { type: "INIT"; game: GameState; logs: string[] }
  | { type: "APPLY"; fn: (g: GameState, logs: string[]) => void }
  | {
      type: "START_FRESH";
      checkpoint?: { round: number; phase: string } | null;
      ctx?: GameContext;
      startingGoldBonus?: number;
      renownLevel?: number;
      voyageEpoch?: number;
      difficulty?: Difficulty;
      provisional?: boolean;
    }
  | { type: "SET_SAVING"; saving: boolean; at: number; failed?: boolean };

export function reducer(state: SessionState, action: Action): SessionState {
  switch (action.type) {
    case "INIT":
      return {
        ...state,
        game: action.game,
        logs: action.logs,
        newLines: [],
        loaded: true,
        provisional: false,
      };
    case "START_FRESH": {
      const g = createInitialGameState(
        action.startingGoldBonus ?? 0,
        action.renownLevel ?? 1,
        action.voyageEpoch ?? 0,
        action.difficulty,
      );
      const logs: string[] = [];
      showWelcome(g, logs);
      // A genuinely new captain (no save of their own yet) joins wherever
      // the room's checkpoint already is, instead of always at round 1.
      const cp = action.checkpoint;
      if (cp && action.ctx && (cp.round > 1 || cp.phase !== "0")) {
        snapToCheckpoint(g, action.ctx, cp.round, cp.phase, logs);
      }
      return {
        ...state,
        game: g,
        logs,
        newLines: [],
        loaded: true,
        provisional: action.provisional ?? false,
      };
    }
    case "APPLY": {
      const game = structuredClone(state.game) as GameState;
      const logs = [...state.logs];
      const before = logs.length;
      action.fn(game, logs);
      const newLines = logs.slice(before);
      if (logs.length > LEDGER_LINE_CAP)
        logs.splice(0, logs.length - LEDGER_LINE_CAP);
      return { ...state, game, logs, newLines };
    }
    case "SET_SAVING":
      return {
        ...state,
        saving: action.saving,
        lastSavedAt: action.at,
        saveFailed: action.failed ?? false,
      };
    default:
      return state;
  }
}

// The status line every captain broadcasts to the room (see the game:status
// handler in src/server/realtime.ts), sent both on change and on a heartbeat.
function statusOf(roomId: string, game: GameState) {
  return {
    roomId,
    round: game.currentRound,
    phase: game.phase,
    phaseLabel: phaseLabel(game),
    gold: game.money,
    reputation: game.score,
    shipLevel: game.shipLevel,
    gameOver: game.gameOver,
  };
}

export function useGameSession(
  roomId: string,
  socket: Socket | null,
  userId: string,
  knownDifficulty?: Difficulty,
) {
  // The captain's own deterministic seed identity. Folding userId in is what
  // gives every captain their own market, orders, and Broker intel instead of
  // the room wide identical economy this used to derive from roomId alone.
  const ctx: GameContext = useMemo(
    () => ({ seedBase: `${roomId}:${userId}` }),
    [roomId, userId],
  );
  const [state, dispatch] = useReducer(reducer, {
    game: createInitialGameState(),
    logs: [],
    newLines: [],
    loaded: false,
    saving: false,
    lastSavedAt: null,
    provisional: false,
    saveFailed: false,
  });
  // The captain's Renown level translates to a small starting Gold bonus
  // (see src/lib/game/legacy.ts) applied both to a brand new voyage below
  // and, later, to a host triggered restart (see usePhaseSync, which
  // takes this as a parameter so its own reset stays consistent with
  // whatever a fresh join would grant).
  const [startingGoldBonus, setStartingGoldBonus] = useState(0);

  // The room's tier, read by the load fallbacks below. A ref rather than a
  // dependency, so a change in tier never reruns the load itself.
  const knownDifficultyRef = useRef(knownDifficulty);
  useEffect(() => {
    knownDifficultyRef.current = knownDifficulty;
  }, [knownDifficulty]);

  // Load saved state on mount / room change.
  useEffect(() => {
    let alive = true;

    // Safety net: if the API call hangs (network hiccup, server spinning up),
    // fall back to a fresh game after 12 s instead of showing "Weighing
    // anchor…" forever. This is the fix at the root of the loading freeze
    // reported when joining or hosting a room. The stand in game is
    // provisional, so autosave waits for the real save rather than writing
    // over it.
    const LOAD_TIMEOUT_MS = 12_000;
    let loadTimedOut = false;
    const timeoutId = setTimeout(() => {
      if (!alive) return;
      loadTimedOut = true;
      dispatch({
        type: "START_FRESH",
        checkpoint: null,
        ctx,
        provisional: true,
        difficulty: knownDifficultyRef.current,
      });
    }, LOAD_TIMEOUT_MS);

    (async () => {
      try {
        const [
          { state: raw, checkpoint, difficulty: roomDifficulty },
          legacyResult,
        ] = await Promise.all([
          api.getGameState(roomId),
          // A brand new captain (no CaptainLegacy row yet) or a fetch
          // that fails outright just means no bonus this load; never
          // block picking up the actual voyage over it.
          api.getLegacy().catch(() => null),
        ]);
        // A save that arrives after the timeout still wins over the stand in
        // game the timeout installed, so a slow load is never lost.
        if (!alive) return;
        clearTimeout(timeoutId);
        const goldBonus = legacyResult
          ? renownStartingGoldBonus(legacyResult.legacy.renownLevel)
          : 0;
        const renownLevel = legacyResult ? legacyResult.legacy.renownLevel : 1;
        setStartingGoldBonus(goldBonus);
        if (raw) {
          const game = JSON.parse(raw) as GameState;
          // Ensure required arrays exist (compatibility).
          game.purchasedCards = game.purchasedCards ?? [];
          game.completedOrders = game.completedOrders ?? [];
          game.resourceCards = game.resourceCards ?? [];
          game.customerCards = game.customerCards ?? [];
          game.equippedModules = game.equippedModules ?? [];
          // Rebuild the artisan roster defensively: fills in any type this
          // save predates, and reads a pre charter save that still carried
          // three separate weavers / masterWeavers / sachetMakers arrays.
          game.workers = normalizeWorkerRoster(
            (game as unknown as { workers?: unknown }).workers,
            game as unknown as {
              weavers?: GameState["workers"]["weaver"];
              masterWeavers?: GameState["workers"]["master"];
              sachetMakers?: GameState["workers"]["sachet_maker"];
            },
          );
          game.revealedIntel = game.revealedIntel ?? [];
          game.phase2DemandTags = game.phase2DemandTags ?? [];
          game.modifierFlags = game.modifierFlags ?? {};
          // Guarantees a key for every catalogued good and scrubs any value a
          // pre catalogue save poisoned with NaN (stored as null by JSON), so
          // a damaged hold heals on load instead of staying broken forever.
          game.inventory = normalizeInventory(game.inventory);
          game.boonChoices = game.boonChoices ?? [];
          game.boonSwapUsed = game.boonSwapUsed ?? false;
          game.moduleSwapUsed = game.moduleSwapUsed ?? false;
          game.pirateAttackResolved = game.pirateAttackResolved ?? false;
          game.escortHired = game.escortHired ?? false;
          game.brokerTippedPirates = game.brokerTippedPirates ?? false;
          game.debts = game.debts ?? [];
          game.loansGiven = game.loansGiven ?? [];
          game.defaultedDebt = game.defaultedDebt ?? false;
          // Refresh Renown from the freshly loaded legacy so a captain who
          // leveled up since this voyage was saved gets the current unlock
          // state; fall back to the saved value (then 1) if legacy is missing.
          game.renownLevel = legacyResult
            ? renownLevel
            : (game.renownLevel ?? 1);
          game.brokersFavorUsed = game.brokersFavorUsed ?? false;
          // A save written before helping other captains had a per voyage
          // ceiling has no tally at all, and the ceiling is arithmetic:
          // cap minus undefined is NaN, which would then be added straight
          // into score the first time that captain lent anyone Gold. A NaN
          // score is not merely wrong, it reads as impossible to the Ledger
          // Integrity Pass and would cost an innocent captain their Renown.
          game.helperReputationEarned = game.helperReputationEarned ?? 0;
          // Old saves predate per voyage seeding; default their epoch to 0.
          // Their already generated cards restore from the blob untouched, so
          // only a future round would reseed, which is fine.
          game.voyageEpoch = game.voyageEpoch ?? 0;
          // Refresh difficulty from the room (the authoritative source), the
          // same reason renownLevel is refreshed above; default an old save
          // that predates difficulty to whatever tier the room is on.
          game.difficulty = normalizeDifficulty(
            roomDifficulty ?? game.difficulty,
          );
          // A save still at round 1 phase 0 while the room has moved on means
          // this captain never started the voyage: they missed the room:started
          // broadcast and the room carried on without them. Nothing was chosen
          // yet, so they join where the room is, the same as a new captain.
          const behindRoom =
            checkpoint !== null &&
            game.currentRound === 1 &&
            String(game.phase) === "0" &&
            (checkpoint.currentRound > 1 ||
              (checkpoint.currentPhase !== "0" &&
                checkpoint.currentPhase !== "5"));
          if (behindRoom && checkpoint) {
            dispatch({
              type: "START_FRESH",
              checkpoint: {
                round: checkpoint.currentRound,
                phase: checkpoint.currentPhase,
              },
              ctx,
              startingGoldBonus: goldBonus,
              renownLevel,
              voyageEpoch: checkpoint.voyageEpoch,
              difficulty: roomDifficulty,
            });
          } else {
            dispatch({ type: "INIT", game, logs: [] });
          }
        } else {
          dispatch({
            type: "START_FRESH",
            checkpoint: checkpoint
              ? {
                  round: checkpoint.currentRound,
                  phase: checkpoint.currentPhase,
                }
              : null,
            ctx,
            startingGoldBonus: goldBonus,
            renownLevel,
            voyageEpoch: checkpoint?.voyageEpoch ?? 0,
            difficulty: roomDifficulty,
          });
        }
        // The host's room:start is a one shot broadcast. A captain who
        // reloaded, or whose transport blipped, at that exact moment has a
        // save still at round 1 phase 0 while the room already opened the boon
        // draft. The checkpoint says so, so start the draft here. The guard
        // skips the transition if the live broadcast already ran, so the
        // deterministic draft is never rerolled.
        if (checkpoint?.currentRound === 1 && checkpoint.currentPhase === "5") {
          dispatch({
            type: "APPLY",
            fn: (g, logs) => {
              if (g.currentRound === 1 && String(g.phase) === "0")
                startBoonDrafting(g, logs);
            },
          });
        }
      } catch {
        if (alive && !loadTimedOut) {
          clearTimeout(timeoutId);
          // The load failed outright, so there is no room checkpoint to join
          // at. The stand in game is provisional until a later load succeeds.
          dispatch({
            type: "START_FRESH",
            checkpoint: null,
            ctx,
            provisional: true,
            difficulty: knownDifficultyRef.current,
          });
        }
      }
    })();
    return () => {
      alive = false;
      clearTimeout(timeoutId);
    };
  }, [roomId, ctx]);

  // Broadcast live status to the room on every game change.
  const broadcastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!state.loaded || !socket) return;
    if (broadcastTimer.current) clearTimeout(broadcastTimer.current);
    broadcastTimer.current = setTimeout(() => {
      socket.emit("game:status", statusOf(roomId, state.game));
    }, 120);
    return () => {
      if (broadcastTimer.current) clearTimeout(broadcastTimer.current);
    };
  }, [state.game, state.loaded, socket, roomId]);

  // Heartbeat: rebroadcast status every 8s so the server side cache stays
  // fresh and late joiners (or reconnects after a realtime restart) hydrate.
  useEffect(() => {
    if (!state.loaded || !socket) return;
    const t = setInterval(() => {
      socket.emit("game:status", statusOf(roomId, state.game));
    }, 8000);
    return () => clearInterval(t);
  }, [
    state.loaded,
    socket,
    roomId,
    state.game.currentRound,
    state.game.phase,
    state.game.money,
    state.game.score,
    state.game.shipLevel,
    state.game.gameOver,
  ]);

  // Autosave (debounced) to the server.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Mirrors the latest game state / unsaved changes flag outside React state so
  // the unmount cleanup below can see them without becoming stale.
  const latestGameRef = useRef(state.game);
  const dirtyRef = useRef(false);

  useEffect(() => {
    if (!state.loaded) return;
    // Nothing is saved while the game in hand is a stand in, so say so rather
    // than claim the voyage is saved.
    if (state.provisional) {
      dispatch({
        type: "SET_SAVING",
        saving: false,
        at: state.lastSavedAt ?? 0,
        failed: true,
      });
      return;
    }
    latestGameRef.current = state.game;
    dirtyRef.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    dispatch({ type: "SET_SAVING", saving: true, at: state.lastSavedAt ?? 0 });
    saveTimer.current = setTimeout(async () => {
      try {
        await api.saveGameState(roomId, latestGameRef.current);
        dirtyRef.current = false;
        dispatch({ type: "SET_SAVING", saving: false, at: Date.now() });
      } catch {
        dispatch({
          type: "SET_SAVING",
          saving: false,
          at: state.lastSavedAt ?? 0,
          failed: true,
        });
      }
    }, 700);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [state.game, state.loaded, state.provisional, roomId]);

  // Flush any unsaved changes immediately. Call this before deliberately
  // leaving a room so the debounce window above can't silently drop the
  // player's last action.
  const flush = useCallback(async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (!dirtyRef.current) return;
    try {
      await api.saveGameState(roomId, latestGameRef.current);
      dirtyRef.current = false;
      dispatch({ type: "SET_SAVING", saving: false, at: Date.now() });
    } catch {
      // Leave dirtyRef set so the unmount safety net below still tries once more.
    }
  }, [roomId]);

  // Safety net: if the component unmounts (or the room changes) while a save
  // is still pending, flush it instead of silently losing the player's most
  // recent action. Covers any future unmount path that doesn't call flush().
  useEffect(() => {
    return () => {
      if (dirtyRef.current) {
        api.saveGameState(roomId, latestGameRef.current).catch(() => {});
        dirtyRef.current = false;
      }
    };
  }, [roomId]);

  const act = useCallback(
    (fn: (g: GameState, logs: string[]) => void) =>
      dispatch({ type: "APPLY", fn }),
    [],
  );

  return { state, act, ctx, flush, startingGoldBonus };
}
