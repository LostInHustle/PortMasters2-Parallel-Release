// =====================================================================
// PortMasters 2 Parallel Release: realtime layer (Socket.IO)
// Attached directly to the same HTTP server as the Next.js app (see
// server.ts), so it shares the app's origin and port, no CORS and no
// second process to run.
//
// Responsibilities:
//   Session token authentication against the shared database
//   Online presence (unique per user, multiple tabs allowed)
//   Room channels (join, leave, member roster, system notices)
//   Cleaning up a player's seat once they're truly gone (grace timer below)
//   Live game status broadcast (round, phase, gold, reputation)
//   Starting the voyage: host only, and only once the harbor has two
//   captains in it (see "room:start" below)
//   Phase/round ready checks after that, so a room advances together
//   instead of each captain racing ahead on their own clock
//   Relaying on demand player detail requests (cargo, workers, logs) so
//   the roster can show a quick summary without broadcasting it constantly
//   Room chat (persisted) and one to one direct messages (persisted)
//   The Bartering phase's open offer board: the one place this file is
//   briefly authoritative over real state instead of just a vote/relay
// =====================================================================
import type { Server as HttpServer } from "http";
import { Server, type Socket } from "socket.io";
import { db } from "../lib/db";
import { getUserFromToken, SESSION_COOKIE_NAME } from "../lib/auth";
import {
  PUBLIC_USER_SELECT,
  publicUser,
  type PublicUser,
} from "../lib/publicUser";
import {
  generateRoomCode,
  joinRoom,
  leaveRoomForUser,
  ROOM_SUMMARY_INCLUDE,
  roomMemberIds,
  roomSummary,
  type RoomWithRoster,
} from "../lib/rooms";
import {
  findCompatibleQueuedOpponent,
  normalizeQuickMatchPreference,
  pickOpenRoomForQuickMatch,
  quickMatchRoomName,
  resolveMatchedDifficulty,
  type QueuedCaptain,
  type QuickMatchPreference,
} from "../lib/quickMatch";
import { registerRealtimeModeration } from "../lib/admin/bridge";
import {
  levelForRenownXP,
  parseStatsByDifficulty,
  recordVoyageInStats,
  renownTitleForLevel,
} from "../lib/game/legacy";
import {
  BARTER_ITEMS,
  BROKERS_FAVOR_UNLOCK_LEVEL,
  CONVOY_VENTURE_MAX_CONTRIBUTOR_SHARE,
  CONVOY_VENTURE_MAX_ROUNDS_AHEAD,
  CONVOY_VENTURE_MAX_TARGET,
  CONVOY_VENTURE_MIN_ROUNDS_AHEAD,
  CONVOY_VENTURE_MIN_TARGET,
  CONVOY_VENTURE_PAYOUT_MULTIPLIER,
  TIDEWATCH_SURGE_THRESHOLD,
  WORD_ON_THE_DOCKS_REWARD,
  WORD_ON_THE_DOCKS_THRESHOLD,
} from "../lib/game/constants";
import { meritById, qualifyingMerits } from "../lib/game/merits";
import { checkSave, describeFindings } from "../lib/game/integrity";
import {
  normalizeDifficulty,
  renownMultiplierFor,
  roundsFor,
} from "../lib/game/difficulty";
import {
  computeAcceptedContribution,
  computeSettlements,
  computeVentureDeadlineBounds,
  parseVentureContributions,
  ventureAnnouncementFor,
  ventureTotal,
  type VentureOutcome,
} from "../lib/game/convoy";
import { computeBackingResolution } from "../lib/game/backing";
import { computeHarborPulse } from "../lib/game/harborPulse";

// ========== Types ==========
type SocketState = {
  userId: string;
  user: PublicUser;
  roomId: string | null;
  authed: boolean;
};

// One captain's last reported status, as cached per room and rebroadcast on
// the "game:status" channel. Mirrors GameStatusUpdate in src/lib/realtime.ts
// rather than importing it: that module is a client entry point that pulls
// in the Socket.IO client, which has no business inside this Node server.
// Spelled out here instead of left as `any`, so the several readers that
// reach for `.phase` or `.reputation` are checked rather than trusted.
type CaptainStatus = {
  roomId: string;
  user: PublicUser;
  round: number;
  phase: number | string;
  phaseLabel: string;
  gold: number;
  reputation: number;
  shipLevel: number;
  gameOver: boolean;
  at: number;
};

export function attachRealtime(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // ========== In memory presence ==========
  const sockets = new Map<string, SocketState>(); // socketId -> state
  // userId -> Set<socketId>  (a user may have multiple tabs)
  const userSockets = new Map<string, Set<string>>();

  function onlineUsers(): Array<PublicUser & { roomId: string | null }> {
    const seen = new Map<string, PublicUser & { roomId: string | null }>();
    for (const s of sockets.values()) {
      if (!seen.has(s.userId))
        seen.set(s.userId, { ...s.user, roomId: s.roomId });
    }
    return Array.from(seen.values());
  }

  function broadcastPresence() {
    io.emit("presence:update", { users: onlineUsers() });
  }

  // One row per *user*, never per socket. A captain can hold several
  // sockets at once, legitimately (two browser tabs) or transiently (a
  // reconnect's brand new socket while the dropped one is still inside
  // pingTimeout and so still sitting in `sockets` with its roomId set).
  // The roster has to collapse all of them down to a single seat. This
  // mirrors how onlineUsers() already dedupes presence by userId; without
  // the same dedupe here, any network that recycles idle WebSockets (a
  // hosting edge proxy is the common one) makes the same captain appear
  // two or three times, each frozen on a different game:status, exactly
  // the "duplicate me with different statuses" symptom.
  function roomMembers(roomId: string) {
    const byUser = new Map<string, PublicUser & { socketId: string }>();
    // Iterate in reverse so the newest socket (inserted last) wins the dedup.
    // When a hosting edge proxy recycles an idle WebSocket, the stale one
    // hangs around in `sockets` until pingTimeout fires, if it wins the
    // dedup, every other captain sees a frozen status for that user.  By
    // walking newest first, the freshly reconnected (or even just more
    // recently active) socket always claims the roster slot.
    for (const [sid, s] of Array.from(sockets.entries()).reverse()) {
      if (s.roomId === roomId && !byUser.has(s.userId)) {
        byUser.set(s.userId, { ...s.user, socketId: sid });
      }
    }
    return Array.from(byUser.values());
  }

  // Includes the room's current host so a reassigned host (the original
  // one left before anyone else did) sees the Start Game control without
  // needing to refresh. Read fresh from the database every time rather
  // than cached, since host changes are rare and this only fires on
  // join/leave/disconnect, never on the hot game action path.
  //
  // [MANIFEST 14: Harbor Watch] mutedUserIds rides along on the same
  // broadcast every client already listens to for the roster itself, so
  // muting someone needs no separate client subscription: the roster (and
  // the muted captain's own client) simply see the flag the next time
  // membership is emitted again, which mute/unmute below always triggers.
  async function emitRoomMembers(roomId: string) {
    const members = roomMembers(roomId).map(({ socketId: _sid, ...u }) => u);
    const room = await db.room.findUnique({
      where: { id: roomId },
      select: { hostId: true },
    });
    io.to(`room:${roomId}`).emit("room:members", {
      roomId,
      members,
      hostId: room?.hostId ?? null,
      mutedUserIds: Array.from(roomMutedUsers.get(roomId) ?? []),
    });
  }

  // [MANIFEST 14: Harbor Watch] Who the host has muted from room chat this
  // voyage, in memory only, the same reasoning startingRooms/restartingRooms
  // above use: no horizontal scaling, so a plain in process Set is all the
  // durability a per voyage flag needs. Cleared on room:restart and on room
  // deletion, alongside every other per voyage structure this file keeps.
  const roomMutedUsers = new Map<string, Set<string>>();

  // Last known game status per (room, user) so late joiners can hydrate the
  // roster immediately instead of seeing "loading…" until the next broadcast.
  const roomStatuses = new Map<string, Map<string, CaptainStatus>>();

  function rememberStatus(roomId: string, payload: CaptainStatus) {
    let m = roomStatuses.get(roomId);
    if (!m) {
      m = new Map();
      roomStatuses.set(roomId, m);
    }
    m.set(payload.user.id, payload);
  }

  function sendStatusBatchTo(roomId: string, socketId: string) {
    const m = roomStatuses.get(roomId);
    if (!m) return;
    for (const st of m.values()) {
      io.to(socketId).emit("game:status", st);
    }
  }

  // Drop a user's cached status when they leave a room (or disconnect), so a
  // later joiner doesn't get hydrated with stale phase/gold/reputation for
  // someone who isn't actually there anymore. Also reclaims empty room entries.
  function forgetStatus(roomId: string, userId: string) {
    const m = roomStatuses.get(roomId);
    if (!m) return;
    m.delete(userId);
    if (m.size === 0) roomStatuses.delete(roomId);
  }

  // Like forgetStatus, but only actually forgets when the user has no live
  // sockets left at all.  A socket disconnect (or a transport blip that
  // looks like one to the server) shouldn't erase the one piece of data the
  // roster uses to show live gold/reputation/phase, not while another tab
  // or a just reconnected socket is still around to keep it current.
  function forgetStatusIfLastSocket(roomId: string, userId: string) {
    const set = userSockets.get(userId);
    if (!set || set.size === 0) forgetStatus(roomId, userId);
  }

  // ========== Abandoned room cleanup ==========
  // A player who closes their tab (crash, lost connection, refresh) never
  // sends an explicit "leave", so without this their seat would stay
  // occupied forever and the room would never empty out. Closing the tab
  // schedules a grace timer instead of leaving immediately, so a refresh or
  // a brief network drop doesn't cost them their seat, only a sustained
  // absence does. Keyed by "roomId:userId" since a user can only hold one
  // pending departure per room at a time.
  const departureTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const DEPARTURE_GRACE_MS = 30_000;

  // Returns whether a pending departure was actually found and canceled,
  // which room:join below uses to tell a genuine first join (or a switch
  // from another room) apart from a captain whose connection merely
  // blipped and is rejoining the same room moments later.
  function cancelDeparture(roomId: string, userId: string): boolean {
    const key = `${roomId}:${userId}`;
    const t = departureTimers.get(key);
    if (t) {
      clearTimeout(t);
      departureTimers.delete(key);
      return true;
    }
    return false;
  }

  function scheduleDeparture(
    roomId: string,
    userId: string,
    displayName: string,
  ) {
    const key = `${roomId}:${userId}`;
    cancelDeparture(roomId, userId);
    const t = setTimeout(async () => {
      departureTimers.delete(key);
      // They may have reconnected to a different room, or signed back in,
      // in the time it took the timer to fire, so only act if they're
      // still gone from this one.
      if (userSockets.get(userId)?.size) return;
      removeUserBarterOffers(roomId, userId);
      removeUserAidRequest(roomId, userId);
      const result = await leaveRoomForUser(userId, roomId).catch(() => null);
      if (!result) return;
      if (result.roomDeleted) {
        // The room was deleted because this was its last member.  Tear
        // down every in memory structure for it so a future room (with a
        // different id) doesn't inherit stale checkpoint / status /
        // barter / aid data from a room that no longer exists.
        roomCheckpoints.delete(roomId);
        roomStatuses.delete(roomId);
        roomBarterOffers.delete(roomId);
        roomAidRequests.delete(roomId);
        // Straight to the Map, deliberately not through clearLoans: the room
        // row is already gone, so the Loan rows went with it on cascade, and
        // there is nobody left in the channel to broadcast an empty ledger to.
        roomOutstandingLoans.delete(roomId);
        roomPulseTallies.delete(roomId);
        roomDocksWinners.delete(roomId);
        roomSurges.delete(roomId);
        concludedRooms.delete(roomId);
        roomMutedUsers.delete(roomId);
      } else {
        io.to(`room:${roomId}`).emit("room:system", {
          roomId,
          content: `${displayName}'s voyage has ended; they are no longer a member of this harbor`,
        });
        emitRoomMembers(roomId);
        // The captain who just left might have been the only one still
        // out at sea; everyone else could already be sitting at their
        // endgame screen waiting on exactly this.
        await maybeConcludeVoyage(roomId);
      }
    }, DEPARTURE_GRACE_MS);
    departureTimers.set(key, t);
  }

  // ========== Phase/round ready check ==========
  // The room's shared checkpoint: the round + phase every captain is
  // expected to be at. Phase is kept as a string here purely for
  // comparison. This file never runs game rules, it only counts who has
  // said "ready" for the checkpoint it already knows about and tells the
  // room to go once everyone active has. Each client independently runs
  // its own (identical, deterministic) transition in src/lib/game/engine.ts
  // when it gets the "go", which is how they all land on the same next
  // phase without this server needing to know what that phase is.
  type Checkpoint = {
    round: number;
    phase: string;
    readyUserIds: Set<string>;
    advancing: boolean;
  };
  const roomCheckpoints = new Map<string, Checkpoint>();

  // Guards "room:start" against firing twice for the same room if the
  // host double clicks or has two tabs open. There's no horizontal
  // scaling here (one process, see docs/deployment.md), so this in memory
  // set is all the locking a single "is this room already starting?"
  // check needs.
  const startingRooms = new Set<string>();

  // Same guard, for "room:restart" below.
  const restartingRooms = new Set<string>();

  // Order of the phases that make up one synchronized lap of a round. Only
  // these eight are gated; substates like module drafting/swapping, and
  // terminal ones like bankruptcy/endgame, are personal and never become a
  // room checkpoint.
  const CHECKPOINT_PHASE_ORDER = [
    "0",
    "5",
    "1",
    "barter",
    "worker_mgmt",
    "2",
    "3",
    "4",
  ];
  function checkpointRank(round: number, phase: string): number | null {
    const idx = CHECKPOINT_PHASE_ORDER.indexOf(phase);
    if (idx === -1) return null;
    return round * CHECKPOINT_PHASE_ORDER.length + idx;
  }

  async function getCheckpoint(roomId: string): Promise<Checkpoint> {
    let cp = roomCheckpoints.get(roomId);
    if (cp) return cp;
    const room = await db.room.findUnique({
      where: { id: roomId },
      select: { currentRound: true, currentPhase: true },
    });
    cp = {
      round: room?.currentRound ?? 1,
      phase: room?.currentPhase ?? "0",
      readyUserIds: new Set(),
      advancing: false,
    };
    roomCheckpoints.set(roomId, cp);
    return cp;
  }

  // Every member of the room (straight from the membership table) minus
  // anyone with nothing left to ready up for (bankrupt or already at the
  // endgame screen). This is also what lets the rest of a room keep
  // advancing once a captain goes bankrupt.
  //
  // This is deliberately based on durable room membership, not on who
  // currently has a live socket connected. An earlier version used
  // connected sockets for this, which meant a slow page load or a brief
  // network drop could shrink the roster down to whoever happened to be
  // online at that exact moment, and that lone connected player's ready
  // click would satisfy "everyone's ready" by itself and race the room
  // forward without the others. Membership only changes on an actual
  // departure (explicit leave, logout, or the disconnect grace timer
  // above expiring), so a member who is just slow to load still correctly
  // counts as someone the room needs to wait for.
  async function activeRosterSet(roomId: string): Promise<Set<string>> {
    const statuses = roomStatuses.get(roomId);
    const memberIds = await roomMemberIds(roomId);
    const out = new Set<string>();
    for (const id of memberIds) {
      const ph = statuses?.get(id)?.phase;
      if (ph !== "bankruptcy" && ph !== "endgame") out.add(id);
    }
    return out;
  }

  // The Harbor Pulse for a round, computed from last round's room wide
  // purchase tally (see computeHarborPulse). Shared by the phase:advance
  // broadcast and the ready state payload below, so a client that missed the
  // broadcast while it was behind can recover the same pulse instead of
  // dealing its phase 1 market without one.
  function harborPulseFor(
    roomId: string,
    round: number,
  ): Record<string, number> {
    return computeHarborPulse(roomPulseTallies.get(roomId)?.get(round - 1));
  }

  async function readyStatePayload(roomId: string, cp: Checkpoint) {
    const roster = Array.from(await activeRosterSet(roomId));
    return {
      roomId,
      round: cp.round,
      phase: cp.phase,
      readyUserIds: Array.from(cp.readyUserIds).filter((id) =>
        roster.includes(id),
      ),
      requiredUserIds: roster,
      // Phase 1 is the checkpoint that consumes the pulse. A captain who
      // missed the phase:advance that delivered it may still be sitting at
      // phase 5 when this update arrives, so carrying the pulse here lets
      // their catch up step apply the same prices everyone else already drew.
      ...(cp.phase === "1"
        ? { harborPulse: harborPulseFor(roomId, cp.round) }
        : {}),
    };
  }

  async function broadcastReadyState(roomId: string, cp: Checkpoint) {
    io.to(`room:${roomId}`).emit(
      "phase:ready_update",
      await readyStatePayload(roomId, cp),
    );
  }

  // Once every active member has signaled ready for the checkpoint they're
  // all sitting at, tell the room to go. "advancing" guards against firing
  // twice while everyone's clients are still catching up to the new phase.
  async function maybeAdvance(roomId: string, cp: Checkpoint) {
    if (cp.advancing) return;
    const roster = await activeRosterSet(roomId);
    if (roster.size === 0) return;
    for (const id of roster) {
      if (!cp.readyUserIds.has(id)) return;
    }
    cp.advancing = true;
    // [MANIFEST 01: The Harbor Pulse] cp.phase is still "5" here, the
    // checkpoint everyone just readied out of; whoever's pendingFn runs next
    // is startPhase1 for cp.round. That makes this the one moment to hand
    // over last round's finished tally, computed once and read by every
    // client's genResourceCard before this round's cards are ever rolled.
    const harborPulse =
      cp.phase === "5" ? harborPulseFor(roomId, cp.round) : undefined;
    io.to(`room:${roomId}`).emit("phase:advance", {
      roomId,
      round: cp.round,
      phase: cp.phase,
      ...(harborPulse ? { harborPulse } : {}),
    });
  }

  // ========== Voyage conclusion & Captain's Legacy ==========
  // Fires once per room, the moment every current member has reported
  // reaching either "endgame" or "bankruptcy": the whole harbor's voyage
  // is over for everyone still seated in it, the same "who's actually
  // still sailing" definition activeRosterSet uses above, just inverted.
  // Whoever reached "endgame" (not bankrupt) with the highest reported
  // Reputation is crowned Sea Master, the title this game has always
  // promised the tutorial and README without any code that actually
  // awarded it. This is also the one place a CaptainLegacy row ever gets
  // written: Reputation earned this voyage becomes Renown XP on every
  // finisher's account, persisting across every future voyage they ever
  // sail, unlike Gold, cargo, and ship level, which a restart (see
  // "room:restart" below) wipes on purpose. concludedRooms guards against
  // firing twice for the same voyage; "room:restart" clears it so a
  // room that plays again can conclude, and be crowned, again.
  const concludedRooms = new Set<string>();

  async function maybeConcludeVoyage(roomId: string) {
    if (concludedRooms.has(roomId)) return;
    const memberIds = await roomMemberIds(roomId);
    if (memberIds.length === 0) return;
    const statuses = roomStatuses.get(roomId);
    if (!statuses) return;

    const finished: {
      userId: string;
      user: PublicUser;
      reputation: number;
      gold: number;
      phase: string;
    }[] = [];
    for (const id of memberIds) {
      const st = statuses.get(id);
      // A member with no cached status at all has certainly not finished, so
      // they are "still out at sea" exactly like one mid voyage. That was
      // already the behavior, reached indirectly: a missing status produced
      // an empty phase string, which matched neither terminal phase and so
      // returned below. Saying it outright keeps the invariant visible to the
      // reader, and lets the compiler see that `st` is present past this line
      // rather than leaving the field reads below to be taken on trust.
      const phase = st ? String(st.phase) : "";
      if (!st || (phase !== "endgame" && phase !== "bankruptcy")) return;
      finished.push({
        userId: id,
        user: st.user,
        reputation: st.reputation ?? 0,
        gold: st.gold ?? 0,
        phase,
      });
    }

    // Guard set right after the roster check passes, before any `await`
    // below, so a second game:status arriving while the first captain's
    // legacy write is still in flight can't slip through and process the
    // same conclusion twice.
    concludedRooms.add(roomId);

    // The room's difficulty scales how much Reputation banks as Renown XP, so a
    // harder voyage advances the permanent Captain's Legacy faster. Fair Winds
    // is 1.0, leaving the entry tier exactly as it was.
    const roomForDifficulty = await db.room.findUnique({
      where: { id: roomId },
      select: { difficulty: true, voyageEpoch: true },
    });
    const roomDifficulty = normalizeDifficulty(roomForDifficulty?.difficulty);
    const renownMultiplier = renownMultiplierFor(roomDifficulty);

    // [MANIFEST 04: Convoy Ventures] The voyage is genuinely over for
    // everyone in the room; any venture still open at this point never will
    // fill, so it resolves as failed right now rather than sitting open
    // forever with no one left to contribute to it.
    if (roomForDifficulty) {
      await resolveExpiredVentures(
        roomId,
        roomForDifficulty.voyageEpoch,
        0,
        true,
      );
    }

    // [MANIFEST 05: Backing] The backstop for a loan nobody ever reported.
    // Normally the borrower's own client closes every debt it holds at the
    // forced final settlement (see settleOutstandingDebts in
    // src/lib/game/engine.ts, which reports even a 0 Gold default), and that
    // report is what resolves the backer's pledge. A borrower who dropped out
    // and never came back never sends it, which would leave their backer's
    // escrowed Gold stranded forever, neither returned nor called.
    //
    // Deliberately limited to borrowers with no live socket. A still connected
    // borrower is one whose report may simply not have arrived yet, and
    // sweeping that loan here would race their genuine settlement and rob the
    // lender of whatever the borrower actually did pay. An absent borrower
    // paid nothing by definition, so 0 is the honest repaid amount.
    let sweptAny = false;
    for (const loan of [...loanList(roomId)]) {
      if ((userSockets.get(loan.borrowerId)?.size ?? 0) > 0) continue;
      removeLoan(roomId, loan.debtId);
      sweptAny = true;
      // An absent borrower paid nothing, so 0 is the honest repaid amount.
      resolveBackingFor(roomId, loan, 0);
    }
    if (sweptAny) broadcastLoans(roomId);

    // [MANIFEST 13: Ledger Integrity Pass] Judged once, up front, because the
    // verdict decides the crown as well as the Renown. A forged finisher is
    // taken out of the running entirely rather than crowned and then stripped:
    // leaving them in would let an impossible score deny the crown to the
    // captain who actually earned it, since the winner is whoever reported the
    // highest Reputation.
    //
    // Two sources, because the live figures alone are not enough. A captain
    // who forged a save at round three, spent the Gold down, and reports an
    // ordinary total at the end would pass a check that only ever looks at
    // what they finish holding. The mark left on their saved state is the
    // memory of what they already claimed, so both are consulted and either
    // one is enough to disqualify.
    const forgedUsers = new Set<string>();
    for (const f of finished) {
      const verdict = checkSave(
        { money: f.gold, score: f.reputation },
        roundsFor(roomDifficulty),
      );
      if (verdict.severity !== "ok") {
        console.warn(
          `[integrity] ${verdict.severity} finish user=${f.userId} room=${roomId} ${describeFindings(verdict.findings)}`,
        );
      }
      if (verdict.severity === "impossible") forgedUsers.add(f.userId);
    }
    const marked = await db.gameState.findMany({
      where: { roomId, integritySeverity: "impossible" },
      select: { userId: true, integrityNote: true },
    });
    for (const row of marked) {
      if (!forgedUsers.has(row.userId)) {
        console.warn(
          `[integrity] finish disqualified by an earlier save user=${row.userId} room=${roomId} ${row.integrityNote ?? ""}`,
        );
      }
      forgedUsers.add(row.userId);
    }
    const isForged = (userId: string) => forgedUsers.has(userId);

    const crownable = finished.filter(
      (f) => f.phase === "endgame" && !isForged(f.userId),
    );
    const winnerId = crownable.length
      ? crownable.reduce((best, f) =>
          f.reputation > best.reputation ? f : best,
        ).userId
      : null;

    const standings: {
      userId: string;
      displayName: string;
      avatarHue: number;
      reputation: number;
      gold: number;
      crowned: boolean;
      bankrupt: boolean;
      renownLevel: number;
      renownTitle: string;
      xpGained: number;
      leveledUp: boolean;
      brokersFavorUnlocked: boolean;
      newMerits: string[];
    }[] = [];

    for (const f of finished) {
      // [MANIFEST 13: Ledger Integrity Pass] The consequence, at the one
      // moment a voyage's numbers stop being local and become a permanent
      // account record.
      //
      // The guard on PUT /api/game/state was never enough on its own: this
      // conclusion reads roomStatuses, filled by the game:status heartbeat,
      // and never opens the GameState table at all. A client that simply
      // never sent an odd save, and instead reported an impossible figure on
      // the heartbeat, banked Renown and merits with nothing in its way.
      //
      // Only the impossible band acts. A suspect finish is recorded and paid
      // in full, since that band exists to gather data, not to punish. An
      // impossible one still finishes the voyage and still appears in the
      // standings, so the room is never left broken or waiting; it simply
      // banks nothing that outlives the voyage.
      const forged = isForged(f.userId);
      const xpGained = forged
        ? 0
        : Math.round(Math.max(0, f.reputation) * renownMultiplier);
      const crowned = f.userId === winnerId;
      const bankrupt = f.phase === "bankruptcy";
      const prior = await db.captainLegacy.findUnique({
        where: { userId: f.userId },
      });
      const priorLevel = prior?.renownLevel ?? 1;
      const newXP = (prior?.renownXP ?? 0) + xpGained;
      const newLevel = levelForRenownXP(newXP);
      const leveledUp = newLevel > priorLevel;
      // A big Reputation haul can jump several levels in one voyage, so this
      // checks the whole span crossed rather than newLevel === the unlock
      // level, which would miss a captain who skipped past it entirely.
      const brokersFavorUnlocked =
        priorLevel < BROKERS_FAVOR_UNLOCK_LEVEL &&
        newLevel >= BROKERS_FAVOR_UNLOCK_LEVEL;
      // [MANIFEST 13] A forged finish contributes nothing permanent at all,
      // not merely no Renown. Withholding the XP, the merits and the crown
      // while still writing these was a hole big enough to drive the whole
      // exploit through: bestScore is the headline account statistic, so an
      // invented Reputation was being recorded as a personal best forever,
      // and the two counters below feed the Century Club and Iron Hull
      // merits, so a forged voyage still pushed a captain toward earning
      // them on some later honest one.
      //
      // Every field therefore holds at its prior value. The captain keeps
      // the voyage they played; the account simply does not remember it.
      const newBestScore = forged
        ? (prior?.bestScore ?? 0)
        : Math.max(prior?.bestScore ?? 0, f.reputation);
      const newVoyagesCompleted =
        (prior?.voyagesCompleted ?? 0) + (forged ? 0 : 1);
      // Resets on any bankruptcy rather than only incrementing on a clean
      // finish, so a single defaulted voyage costs the whole streak, the
      // same "start over" feel as the streak shaped systems this project
      // already has (a missed pirate roll undoing an escort free run). A
      // forged finish neither extends the streak nor breaks it, since
      // breaking it would be a punishment beyond simply not counting.
      const newConsecutiveSolventVoyages = forged
        ? (prior?.consecutiveSolventVoyages ?? 0)
        : bankrupt
          ? 0
          : (prior?.consecutiveSolventVoyages ?? 0) + 1;
      // The per tier breakdown behind the all tier totals above, so a crown or
      // a high score can be attributed to the waters it was earned on (see
      // statsByDifficulty in prisma/schema.prisma).
      const priorStats = parseStatsByDifficulty(prior?.statsByDifficulty);
      const newStatsByDifficulty = forged
        ? priorStats
        : recordVoyageInStats(priorStats, roomDifficulty, {
            crowned,
            reputation: f.reputation,
          });
      await db.captainLegacy.upsert({
        where: { userId: f.userId },
        create: {
          userId: f.userId,
          renownXP: newXP,
          renownLevel: newLevel,
          // Written from the gated figure rather than a literal 1, so a
          // forged first voyage does not create the account already credited
          // with having completed one.
          voyagesCompleted: newVoyagesCompleted,
          seaMasterCrowns: crowned ? 1 : 0,
          bestScore: newBestScore,
          consecutiveSolventVoyages: newConsecutiveSolventVoyages,
          statsByDifficulty: JSON.stringify(newStatsByDifficulty),
        },
        update: {
          renownXP: newXP,
          renownLevel: newLevel,
          // Still an increment rather than a set, so two rooms concluding for
          // the same captain at once cannot lose a count, but skipped
          // entirely for a forged finish.
          ...(forged ? {} : { voyagesCompleted: { increment: 1 } }),
          ...(crowned ? { seaMasterCrowns: { increment: 1 } } : {}),
          bestScore: newBestScore,
          consecutiveSolventVoyages: newConsecutiveSolventVoyages,
          statsByDifficulty: JSON.stringify(newStatsByDifficulty),
        },
      });

      // Captain's Merits (see src/lib/game/merits.ts): qualifyingMerits
      // returns everything this account currently qualifies for, not just
      // what's new, so the existing rows on file are what turn that into
      // a delta. skipDuplicates is a second line of defense alongside the
      // @@unique constraint, not load bearing on its own.
      const existingMerits = await db.captainMerit.findMany({
        where: { userId: f.userId },
        select: { meritId: true },
      });
      const existingMeritIds = new Set(existingMerits.map((m) => m.meritId));
      const qualifying = qualifyingMerits({
        newVoyagesCompleted,
        crowned,
        priorSeaMasterCrowns: prior?.seaMasterCrowns ?? 0,
        reputation: f.reputation,
        newRenownLevel: newLevel,
        consecutiveSolventVoyages: newConsecutiveSolventVoyages,
        difficulty: roomDifficulty,
        bankrupt,
      });
      // [MANIFEST 13] A forged finish earns no merits either. Merits are
      // permanent and account wide, so they are exactly the kind of record
      // this entry exists to keep clean, and awarding one off an impossible
      // Reputation would outlast the voyage that invented it.
      const newMerits = forged
        ? []
        : qualifying.filter((id) => !existingMeritIds.has(id));
      // One upsert per merit rather than a single createMany: SQLite's
      // Prisma client (unlike Postgres/MySQL) doesn't support
      // skipDuplicates, and there are never more than a handful of merits
      // to grant in one voyage, so the per row round trip costs nothing
      // worth avoiding in exchange for a write that can't ever throw on
      // the @@unique constraint racing with itself.
      for (const meritId of newMerits) {
        await db.captainMerit.upsert({
          where: { userId_meritId: { userId: f.userId, meritId } },
          create: { userId: f.userId, meritId },
          update: {},
        });
      }

      standings.push({
        userId: f.userId,
        displayName: f.user.displayName,
        avatarHue: f.user.avatarHue,
        reputation: f.reputation,
        gold: f.gold,
        crowned,
        bankrupt,
        renownLevel: newLevel,
        renownTitle: renownTitleForLevel(newLevel),
        xpGained,
        leveledUp,
        brokersFavorUnlocked,
        newMerits,
      });
      if (leveledUp) {
        io.to(`room:${roomId}`).emit("room:system", {
          roomId,
          content: `${f.user.displayName} reached Renown Level ${newLevel}: ${renownTitleForLevel(newLevel)}!`,
        });
      }
      for (const meritId of newMerits) {
        const merit = meritById(meritId);
        if (!merit) continue;
        io.to(`room:${roomId}`).emit("room:system", {
          roomId,
          content: `${f.user.displayName} earned the Captain's Merit: ${merit.name}!`,
        });
      }
    }
    standings.sort((a, b) => b.reputation - a.reputation);

    io.to(`room:${roomId}`).emit("room:voyage_complete", {
      roomId,
      winnerId,
      standings,
    });
  }

  // ========== Bartering ==========
  // The one piece of real cross player state this file owns. Everything
  // else here is either a vote count or a relay; an open barter offer is
  // an actual object two different captains' inventories need to agree
  // happened, so unlike the rest of this file, this server is briefly
  // authoritative over it. It still doesn't know what's in anyone's
  // inventory or wallet though: posting and accepting are validated
  // against each captain's own local state on their own client (see
  // src/lib/game/engine.ts), this just makes sure only one captain can
  // ever claim a given offer. Ephemeral by design, same as the checkpoint
  // and status maps above: a server restart loses in flight offers, which
  // is exactly as durable as the ready vote state already is.
  // targetUserId/targetName are optional: unset for an ordinary open offer,
  // anyone in the room can see and accept it. Set for a direct offer to one
  // specific captain, a safeguard against exactly the failure mode an open
  // board has, agreeing on a trade with someone in chat and then having a
  // third captain accept it first. A direct offer is only ever visible to
  // its poster and its one named target, see visibleBarterOffers below;
  // everyone else in the room never even learns it exists.
  type BarterOffer = {
    id: string;
    fromUserId: string;
    fromName: string;
    offerItem: string;
    offerAmount: number;
    requestItem: string;
    requestAmount: number;
    targetUserId?: string;
    targetName?: string;
  };
  const roomBarterOffers = new Map<string, BarterOffer[]>();

  function barterList(roomId: string): BarterOffer[] {
    return roomBarterOffers.get(roomId) ?? [];
  }

  // An open offer (no target) is visible to everyone; a direct offer is
  // visible only to the two captains it actually involves, its poster and
  // its named target, so the rest of the room never sees, and can never
  // accept, a trade that was never meant for them.
  function visibleBarterOffers(
    offers: BarterOffer[],
    userId: string,
  ): BarterOffer[] {
    return offers.filter(
      (o) =>
        !o.targetUserId || o.targetUserId === userId || o.fromUserId === userId,
    );
  }

  // Personalized per connected socket, unlike every other room wide
  // broadcast in this file: a direct offer means two different captains in
  // the same room can legitimately see two different boards. Iterates the
  // presence map already kept for onlineUsers()/roomMembers() rather than
  // asking Socket.IO's own room registry, so this stays a synchronous, in
  // memory operation like the rest of this file's broadcasts.
  function broadcastBarter(roomId: string, cleared = false) {
    const offers = barterList(roomId);
    for (const [sid, state] of sockets.entries()) {
      if (state.roomId !== roomId) continue;
      io.to(sid).emit("barter:update", {
        roomId,
        offers: visibleBarterOffers(offers, state.userId),
        ...(cleared ? { cleared: true } : {}),
      });
    }
  }

  // Drops every open offer for a room (phase moved on, or the room
  // restarted) and tells everyone still in it the board is now empty.
  // The "cleared" flag marks this phase end sweep as different from an
  // ordinary update: an empty board here does not mean the recipient's offers
  // were accepted, and it must not erase the refunds a lagging client still
  // needs when its pending barter completion runs after this broadcast.
  function clearBarter(roomId: string) {
    if (!roomBarterOffers.has(roomId)) return;
    roomBarterOffers.delete(roomId);
    broadcastBarter(roomId, true);
  }

  // Drops just one departed captain's own offers, so nobody can accept a
  // dangling offer from someone who isn't in the room (or online) anymore.
  function removeUserBarterOffers(roomId: string, userId: string) {
    const list = roomBarterOffers.get(roomId);
    if (!list) return;
    const next = list.filter((o) => o.fromUserId !== userId);
    if (next.length === list.length) return;
    if (next.length) roomBarterOffers.set(roomId, next);
    else roomBarterOffers.delete(roomId);
    broadcastBarter(roomId);
  }

  // ========== Financial aid ==========
  // A captain short on Gold for this round's wages or maintenance can ask
  // the rest of the harbor for a loan before being forced into a bankrupt
  // payment. Structurally the same problem as a barter offer (real
  // cross player state two clients need to agree happened), so this is
  // deliberately built the same way: this server only keeps one captain
  // from claiming the same request twice, it never sees anyone's actual
  // Gold total. Whether the helper can really afford to lend is decided
  // on their own client against their own GameState, same as a barter
  // offer's affordability (see grantLoan in src/lib/game/engine.ts).
  type AidRequest = {
    id: string;
    fromUserId: string;
    fromName: string;
    amount: number;
    round: number;
  };
  const roomAidRequests = new Map<string, AidRequest[]>();

  function aidList(roomId: string): AidRequest[] {
    return roomAidRequests.get(roomId) ?? [];
  }

  function broadcastAid(roomId: string) {
    io.to(`room:${roomId}`).emit("aid:update", {
      roomId,
      requests: aidList(roomId),
    });
  }

  function clearAid(roomId: string) {
    if (!roomAidRequests.has(roomId)) return;
    roomAidRequests.delete(roomId);
    broadcastAid(roomId);
  }

  // Drops just one departed captain's own open request, so nobody can
  // fund a request from someone who isn't in the room (or online) anymore.
  function removeUserAidRequest(roomId: string, userId: string) {
    const list = roomAidRequests.get(roomId);
    if (!list) return;
    const next = list.filter((r) => r.fromUserId !== userId);
    if (next.length === list.length) return;
    if (next.length) roomAidRequests.set(roomId, next);
    else roomAidRequests.delete(roomId);
    broadcastAid(roomId);
  }

  // ========== Backing ==========
  // [MANIFEST 05] A granted loan (see aid:help above) used to vanish from
  // this server's view entirely the moment it was handed over: the two
  // captains it involved were the only ones who ever knew it existed. This
  // is the one piece of state that makes it visible to the rest of the
  // harbor, so a third captain can back it. Unlike roomAidRequests (which
  // clears the instant Settlement's phase ends), a granted loan is a real
  // debt that can span the rest of the voyage, so this only ever clears on
  // repayment (see aid:repay below) or a fresh voyage (room:restart).
  type LoanRecord = {
    debtId: string;
    borrowerId: string;
    borrowerName: string;
    lenderId: string;
    lenderName: string;
    amount: number;
    round: number;
    backerId?: string;
    backerName?: string;
    backedAmount?: number;
    // [MANIFEST 07: Bequest Routing] Set only by loan:redirect below, only
    // by the lender themselves. When present, aid:repay hands the Gold to
    // this captain's own client instead of the original lender's, since a
    // bankrupt lender has no voyage left to receive it in. The lender of
    // record never changes, only who actually gets credited: backing
    // above still resolves against lenderId exactly as it always did,
    // since a redirect is about where the Gold lands, not who was owed it.
    redirectToUserId?: string;
    redirectToName?: string;
  };
  // The in process copy stays the read path, so every handler below reads a
  // loan synchronously exactly as it always did. What changed is that the
  // Map is no longer the only copy: every mutation is written through to the
  // Loan table, and the Map is rebuilt from that table when the process
  // starts (see hydrateLoans below).
  //
  // Why a cache and not a straight database read: this file is a single
  // process with no horizontal scaling, the same assumption every other
  // per room structure here already makes, so the Map cannot go stale
  // against another writer. Reading through it keeps the socket handlers
  // synchronous, which matters because a loan is read in the middle of
  // settlement paths that already have their own ordering to get right.
  //
  // Why persist at all, when the mute list and the price tallies do not:
  // a backer's pledge leaves their purse the moment it is accepted. Losing a
  // mute costs nothing. Losing a loan destroys Gold a captain actually paid.
  const roomOutstandingLoans = new Map<string, LoanRecord[]>();

  function loanList(roomId: string): LoanRecord[] {
    return roomOutstandingLoans.get(roomId) ?? [];
  }

  function broadcastLoans(roomId: string) {
    io.to(`room:${roomId}`).emit("loans:update", {
      roomId,
      loans: loanList(roomId),
    });
  }

  // Every write below is deliberately not awaited by its caller. The Map is
  // already correct the instant the caller continues, so awaiting would only
  // delay a socket handler on a write nothing reads back. A failure is
  // logged rather than thrown for the same reason: losing durability for one
  // loan must never take down the settlement that was mid flight.
  // Writes for a room are chained rather than fired independently, because
  // each one is two round trips and they are not commutative. Two races were
  // reachable without this. A loan granted and repaid in quick succession
  // issued its delete while its own create was still in flight, so the delete
  // matched nothing and the create landed afterwards, leaving a settled loan
  // in the table to be restored as a phantom debt on the next restart. And a
  // pledge accepted immediately after the loan was granted issued an update
  // against a row that did not exist yet, which Prisma rejects, so the
  // backer's Gold silently stopped being tracked, which is the exact loss
  // this table was added to prevent.
  //
  // Keyed by room rather than by loan: the volume is a handful of writes per
  // voyage, so the coarser key costs nothing and also orders clearLoans,
  // which deletes by room and has no single loan to key on.
  const loanWriteChain = new Map<string, Promise<unknown>>();

  function persistLoanWrite(
    roomId: string,
    what: string,
    work: () => Promise<unknown>,
  ) {
    const previous = loanWriteChain.get(roomId) ?? Promise.resolve();
    const next = previous
      .catch(() => {})
      .then(work)
      .catch((err) => {
        console.error(`[loans] failed to persist ${what}:`, err);
      });
    loanWriteChain.set(roomId, next);
    void next.then(() => {
      if (loanWriteChain.get(roomId) === next) loanWriteChain.delete(roomId);
    });
  }

  // The voyage epoch is read inside the write rather than passed in, so the
  // caller stays synchronous and gains no database round trip on a path that
  // is already mid settlement. The Map is correct before this resolves.
  function rememberLoan(roomId: string, loan: LoanRecord) {
    roomOutstandingLoans.set(roomId, [...loanList(roomId), loan]);
    persistLoanWrite(roomId, `loan ${loan.debtId}`, async () => {
      const room = await db.room.findUnique({
        where: { id: roomId },
        select: { voyageEpoch: true },
      });
      if (!room) return;
      await db.loan.create({
        data: {
          id: loan.debtId,
          roomId,
          voyageEpoch: room.voyageEpoch,
          borrowerId: loan.borrowerId,
          borrowerName: loan.borrowerName,
          lenderId: loan.lenderId,
          lenderName: loan.lenderName,
          amount: loan.amount,
          round: loan.round,
        },
      });
    });
  }

  // Called whenever a backer or a redirect is attached to a loan already on
  // the ledger. The Map holds the same object the handler just mutated, so
  // only the database needs catching up.
  function updateLoan(roomId: string, loan: LoanRecord) {
    persistLoanWrite(roomId, `loan ${loan.debtId}`, () =>
      db.loan.update({
        where: { id: loan.debtId },
        data: {
          backerId: loan.backerId ?? null,
          backerName: loan.backerName ?? null,
          backedAmount: loan.backedAmount ?? null,
          redirectToUserId: loan.redirectToUserId ?? null,
          redirectToName: loan.redirectToName ?? null,
        },
      }),
    );
  }

  function clearLoans(roomId: string) {
    if (!roomOutstandingLoans.has(roomId)) return;
    roomOutstandingLoans.delete(roomId);
    persistLoanWrite(roomId, `clear for room ${roomId}`, () =>
      db.loan.deleteMany({ where: { roomId } }),
    );
    broadcastLoans(roomId);
  }

  function removeLoan(roomId: string, debtId: string) {
    const list = roomOutstandingLoans.get(roomId);
    if (!list) return;
    const next = list.filter((l) => l.debtId !== debtId);
    if (next.length) roomOutstandingLoans.set(roomId, next);
    else roomOutstandingLoans.delete(roomId);
    persistLoanWrite(roomId, `settlement of ${debtId}`, () =>
      db.loan.deleteMany({ where: { id: debtId } }),
    );
  }

  // [MANIFEST 05: Backing] Resolves whatever pledge sits on a loan that has
  // just closed, and tells both sides. Shared because there are exactly two
  // ways a loan closes and they were carrying byte for byte copies of this:
  // a borrower reporting their own settlement over aid:repay, and the
  // conclusion sweep standing in for a borrower who never did. They differ
  // only in how much the borrower actually paid, which is the argument.
  //
  // Both recipients come off the loan record rather than off anything a
  // caller passes in. The loan is the server's own copy of who lent and who
  // backed; a payload is whatever a client said.
  function resolveBackingFor(
    roomId: string,
    loan: LoanRecord,
    repaidAmount: number,
  ) {
    if (!loan.backerId || !loan.backedAmount) return;
    const { calledAmount, refundAmount } = computeBackingResolution(
      loan.amount,
      repaidAmount,
      loan.backedAmount,
    );
    for (const sid of userSockets.get(loan.backerId) ?? []) {
      io.to(sid).emit("backing:resolved", {
        roomId,
        debtId: loan.debtId,
        refundAmount,
        calledAmount,
      });
    }
    if (calledAmount > 0) {
      for (const sid of userSockets.get(loan.lenderId) ?? []) {
        io.to(sid).emit("backing:covered", {
          roomId,
          debtId: loan.debtId,
          amount: calledAmount,
          backerName: loan.backerName,
          borrowerName: loan.borrowerName,
        });
      }
    }
  }

  // Rebuilds the ledger when the process starts. Without this the table
  // would be write only and the durability it exists for would never arrive:
  // a restart mid voyage would still forget every loan, every pledge and
  // every redirect. Loans whose room has moved on to a later voyage are
  // dropped rather than restored, the same scoping ConvoyVenture uses, so a
  // restarted voyage never inherits the last one's debts.
  async function hydrateLoans() {
    try {
      const rows = await db.loan.findMany({
        include: { room: { select: { voyageEpoch: true } } },
      });
      let restored = 0;
      const stale: string[] = [];
      for (const row of rows) {
        if (row.voyageEpoch !== row.room.voyageEpoch) {
          stale.push(row.id);
          continue;
        }
        const record: LoanRecord = {
          debtId: row.id,
          borrowerId: row.borrowerId,
          borrowerName: row.borrowerName,
          lenderId: row.lenderId,
          lenderName: row.lenderName,
          amount: row.amount,
          round: row.round,
          ...(row.backerId ? { backerId: row.backerId } : {}),
          ...(row.backerName ? { backerName: row.backerName } : {}),
          ...(row.backedAmount !== null
            ? { backedAmount: row.backedAmount }
            : {}),
          ...(row.redirectToUserId
            ? { redirectToUserId: row.redirectToUserId }
            : {}),
          ...(row.redirectToName ? { redirectToName: row.redirectToName } : {}),
        };
        roomOutstandingLoans.set(row.roomId, [
          ...(roomOutstandingLoans.get(row.roomId) ?? []),
          record,
        ]);
        restored++;
      }
      if (stale.length) {
        await db.loan.deleteMany({ where: { id: { in: stale } } });
      }
      if (restored || stale.length) {
        console.log(
          `[loans] restored ${restored} outstanding loan(s), dropped ${stale.length} from an earlier voyage`,
        );
      }
    } catch (err) {
      console.error("[loans] failed to restore the ledger on startup:", err);
    }
  }
  void hydrateLoans();

  // ========== The Harbor Pulse ==========
  // [MANIFEST 01] Every client already knows what it bought this round; this
  // just adds up everyone's reports so the next round's market can lean
  // toward or away from whatever the room actually did, instead of every
  // captain's price roll staying completely blind to the rest of the harbor.
  // Keyed by room, then by round, since a report can arrive for the round
  // that's just ending while a slower captain is still mid report for the
  // one before it. Reports for a round are only ever read once, the moment
  // the room advances into the next round's Phase 1 (see maybeAdvance
  // below), and are never written to the database: losing this on a server
  // restart just means one round rolls with a neutral market, which is the
  // same as round 1 every voyage already looks like.
  const roomPulseTallies = new Map<
    string,
    Map<number, Record<string, number>>
  >();

  function addPulseReport(
    roomId: string,
    round: number,
    tally: Record<string, number>,
  ) {
    let byRound = roomPulseTallies.get(roomId);
    if (!byRound) {
      byRound = new Map();
      roomPulseTallies.set(roomId, byRound);
    }
    const existing = byRound.get(round) ?? {};
    for (const [item, qty] of Object.entries(tally)) {
      // Zero is kept on purpose: it is a captain reporting that they bought
      // none of that good, which is what lets the pulse soften it next
      // round. Negative and non finite values are still discarded as junk.
      if (typeof qty !== "number" || !Number.isFinite(qty) || qty < 0) continue;
      existing[item] = (existing[item] ?? 0) + qty;
    }
    byRound.set(round, existing);
  }

  // ========== Word on the Docks ==========
  // [MANIFEST 02] A spontaneous, room wide race layered alongside the
  // scheduled Imperial Mandates (see difficulty.ts), which stay untouched.
  // Whoever's own client is first to report crossing the completed orders
  // threshold wins; this server's only job is deciding who was first, the
  // same "first report wins" arbitration the barter board already uses for
  // who gets to accept a given offer. One winner per room per voyage, so
  // this is keyed by room, not by round, and cleared on restart below.
  const roomDocksWinners = new Map<string, { userId: string; name: string }>();

  // ========== Tidewatch Alerts ==========
  // [MANIFEST 03] Never a difficulty dial: voyage length, tier content, and
  // card count baseline all stay entirely the host's choice (see
  // difficulty.ts). This only reads Reputation every captain is already
  // reporting through the ordinary game:status heartbeat (see rememberStatus
  // above) and, once the room's combined total clears
  // TIDEWATCH_SURGE_THRESHOLD, flips a one direction, one time flag for the
  // room. roomSurges tracks which rooms have already triggered this voyage,
  // so a status report arriving after the flip does nothing rather than
  // triggering it again.
  const roomSurges = new Set<string>();

  function combinedReputation(roomId: string): number {
    const statuses = roomStatuses.get(roomId);
    if (!statuses) return 0;
    let total = 0;
    for (const st of statuses.values()) total += st.reputation ?? 0;
    return total;
  }

  // Pushes the room's open ventures to one socket. Used by the on demand
  // request and by room:join, which hands the board over directly because the
  // client's own request can arrive before its join completes.
  async function emitVentureState(targetId: string, roomId: string) {
    const room = await db.room.findUnique({
      where: { id: roomId },
      select: { voyageEpoch: true },
    });
    if (!room) return;
    const ventures = await db.convoyVenture.findMany({
      where: { roomId, voyageEpoch: room.voyageEpoch, status: "open" },
      orderBy: { createdAt: "asc" },
    });
    io.to(targetId).emit("venture:update", {
      roomId,
      ventures: ventures.map(ventureSummary),
      locked: await hasRoomClaimedVenture(roomId, room.voyageEpoch),
    });
  }

  // ========== Convoy Ventures ==========
  // [MANIFEST 04] Persisted through the ConvoyVenture Prisma model rather
  // than kept in memory like the barter and aid boards: a venture can sit
  // open across many rounds, not one phase, so losing it to a server
  // restart would erase real Gold every contributor already put in. Scoped
  // by (roomId, voyageEpoch), never just roomId, so a host restart's fresh
  // epoch can never resolve, or even see, a venture from a voyage that no
  // longer exists.
  function ventureSummary(v: {
    id: string;
    posterId: string;
    posterName: string;
    targetGold: number;
    deadlineRound: number;
    payoutMultiplier: number;
    contributions: string;
    status: string;
  }) {
    const contributions = parseVentureContributions(v.contributions);
    return {
      id: v.id,
      posterId: v.posterId,
      posterName: v.posterName,
      targetGold: v.targetGold,
      deadlineRound: v.deadlineRound,
      payoutMultiplier: v.payoutMultiplier,
      status: v.status,
      total: ventureTotal(contributions),
      contributions: Object.entries(contributions).map(([userId, c]) => ({
        userId,
        name: c.name,
        amount: c.amount,
      })),
    };
  }

  async function broadcastVentures(roomId: string, voyageEpoch: number) {
    const ventures = await db.convoyVenture.findMany({
      where: { roomId, voyageEpoch, status: "open" },
      orderBy: { createdAt: "asc" },
    });
    // [MANIFEST 04 fix] Told to every client alongside the (possibly empty)
    // open list, so the Dues tab can explain why posting is disabled rather
    // than just showing an empty board with no reason given.
    const locked = await hasRoomClaimedVenture(roomId, voyageEpoch);
    io.to(`room:${roomId}`).emit("venture:update", {
      roomId,
      ventures: ventures.map(ventureSummary),
      locked,
    });
  }

  // [MANIFEST 04 fix] Two captains could otherwise post a venture, both
  // instantly self fund it, both collect CONVOY_VENTURE_PAYOUT_MULTIPLIER
  // times their own stake, and repeat that indefinitely: every fill printed
  // real Gold with no offsetting cost anywhere, so contribution times 1.5
  // compounded without bound the more times a room repeated it. A single
  // shared chance per voyage bounds the whole mechanism to at most one
  // payout event, ever, no matter how many times a room tries it: once any
  // venture in a room's current voyage has ever reached "filled", nothing
  // else can. hasRoomClaimedVenture is the one check both venture:post and
  // venture:contribute run before doing anything else.
  async function hasRoomClaimedVenture(
    roomId: string,
    voyageEpoch: number,
  ): Promise<boolean> {
    const filled = await db.convoyVenture.findFirst({
      where: { roomId, voyageEpoch, status: "filled" },
      select: { id: true },
    });
    return Boolean(filled);
  }

  // Ends a venture one of three ways: "filled", paying each contributor
  // their own stake times CONVOY_VENTURE_PAYOUT_MULTIPLIER; "failed",
  // refunding each contributor only CONVOY_VENTURE_FAILURE_REFUND_RATE of
  // their own stake, its own deadline round ran out short of target;
  // "destroyed", refunding each contributor their full stake, untouched,
  // because a different venture in the same room's voyage reached "filled"
  // first and claimed the one shared chance before this one got the chance
  // to. Either way every contributor gets a personal payout figure; nobody
  // who never contributed to this particular venture hears anything at all.
  async function settleVenture(
    venture: { id: string; roomId: string; contributions: string },
    outcome: VentureOutcome,
  ) {
    const contributions = parseVentureContributions(venture.contributions);
    const settlements = computeSettlements(contributions, outcome);
    await db.convoyVenture.update({
      where: { id: venture.id },
      data: { status: outcome, resolvedAt: new Date() },
    });
    io.to(`room:${venture.roomId}`).emit("venture:settled", {
      roomId: venture.roomId,
      ventureId: venture.id,
      outcome,
      settlements,
    });
    if (settlements.length) {
      io.to(`room:${venture.roomId}`).emit("room:system", {
        roomId: venture.roomId,
        content: ventureAnnouncementFor(outcome),
      });
    }
  }

  // [MANIFEST 04 fix] Called once, immediately after any venture is settled
  // as "filled" (see venture:contribute below): every other still open
  // venture in that same room and voyage is destroyed on the spot, refunded
  // in full, rather than left to sit open and silently violate the one
  // shared chance per voyage rule the moment someone next contributes to it.
  async function destroyOtherOpenVentures(
    roomId: string,
    voyageEpoch: number,
    exceptVentureId: string,
  ) {
    const others = await db.convoyVenture.findMany({
      where: {
        roomId,
        voyageEpoch,
        status: "open",
        id: { not: exceptVentureId },
      },
    });
    for (const v of others) await settleVenture(v, "destroyed");
  }

  // Checked whenever a room's round advances (see the game:status handler
  // below) and once more, unconditionally, when a voyage concludes or
  // restarts, so no venture can ever sit open forever past its own deadline
  // or past the voyage it belongs to. A venture stays open through its own
  // deadline round, and only expires once the room's round moves past it.
  async function resolveExpiredVentures(
    roomId: string,
    voyageEpoch: number,
    currentRound: number,
    forceAll: boolean,
  ) {
    const open = await db.convoyVenture.findMany({
      where: { roomId, voyageEpoch, status: "open" },
    });
    let anyResolved = false;
    for (const v of open) {
      if (forceAll || currentRound > v.deadlineRound) {
        await settleVenture(v, "failed");
        anyResolved = true;
      }
    }
    if (anyResolved) await broadcastVentures(roomId, voyageEpoch);
  }

  // ========== Authentication ==========
  // The session cookie rides on the WebSocket handshake like on any other
  // same origin request, so this reads it off the raw Cookie header and
  // validates it through the very same getUserFromToken the API routes
  // use. One door, one lock: an expired or banned session fails here for
  // exactly the reasons it fails there.
  function readSessionCookie(cookieHeader: string | undefined): string | null {
    if (!cookieHeader) return null;
    for (const part of cookieHeader.split(";")) {
      const [k, ...rest] = part.trim().split("=");
      if (k === SESSION_COOKIE_NAME) return decodeURIComponent(rest.join("="));
    }
    return null;
  }

  async function authenticate(socket: Socket): Promise<PublicUser | null> {
    const token = readSessionCookie(socket.handshake?.headers?.cookie);
    if (!token) {
      socket.emit("auth:fail", { error: "Missing session" });
      return null;
    }
    const row = await getUserFromToken(token);
    if (!row) {
      socket.emit("auth:fail", { error: "Invalid or expired session" });
      return null;
    }
    const user = publicUser(row);
    const state = sockets.get(socket.id);
    if (!state) return null;
    // If this socket is switching to a different user, clean up the old presence first.
    if (state.authed && state.userId && state.userId !== user.id) {
      const oldSet = userSockets.get(state.userId);
      if (oldSet) {
        oldSet.delete(socket.id);
        if (oldSet.size === 0) userSockets.delete(state.userId);
      }
      if (state.roomId) {
        socket.leave(`room:${state.roomId}`);
        forgetStatusIfLastSocket(state.roomId, state.userId);
        emitRoomMembers(state.roomId);
      }
    }
    state.userId = user.id;
    state.user = user;
    state.authed = true;
    // The lobby channel is available to every signed in captain, including
    // one who is currently aboard a room. Joining here keeps the channel
    // scoped to authenticated sockets without a second auth check on send.
    socket.join("lobby");
    let set = userSockets.get(user.id);
    if (!set) {
      set = new Set();
      userSockets.set(user.id, set);
    }
    set.add(socket.id);
    socket.emit("auth:ok", { user });
    socket.emit("presence:update", { users: onlineUsers() });
    socket.emit("quickmatch:lobby", { waitingCount: quickMatchQueue.size });
    emitQuickMatchStatus(user.id);
    broadcastPresence();
    return user;
  }

  // ========== Quick Start Match ==========
  // [MANIFEST 17] Serialized in memory so two solo captains clicking Quick
  // Start in the same millisecond cannot miss each other in the queue or
  // double match the same waiting host.
  const quickMatchQueue = new Map<string, QueuedCaptain>();
  let quickMatchSerial: Promise<void> = Promise.resolve();

  function emitToUser(userId: string, event: string, data: unknown) {
    for (const sid of userSockets.get(userId) ?? []) {
      io.to(sid).emit(event, data);
    }
  }

  function emitQuickMatchLobby() {
    io.to("lobby").emit("quickmatch:lobby", {
      waitingCount: quickMatchQueue.size,
    });
  }

  function emitQuickMatchStatus(userId: string) {
    const entry = quickMatchQueue.get(userId);
    emitToUser(userId, "quickmatch:status", {
      queued: Boolean(entry),
      preference: entry?.preference ?? null,
      waitingCount: quickMatchQueue.size,
    });
  }

  function removeFromQuickMatchQueue(userId: string) {
    if (!quickMatchQueue.delete(userId)) return;
    emitQuickMatchStatus(userId);
    emitQuickMatchLobby();
  }

  async function runQuickMatch(
    userId: string,
    preference: QuickMatchPreference,
  ) {
    if (!userSockets.get(userId)?.size) return;

    const existingSeat = await db.roomMember.findFirst({
      where: { userId },
      orderBy: { joinedAt: "desc" },
      include: { room: { include: ROOM_SUMMARY_INCLUDE } },
    });
    if (existingSeat?.room) {
      quickMatchQueue.delete(userId);
      emitQuickMatchStatus(userId);
      emitQuickMatchLobby();
      emitToUser(userId, "quickmatch:matched", {
        room: roomSummary(existingSeat.room),
      });
      return;
    }

    const openRooms = await db.room.findMany({
      where: { isPublic: true, started: false, currentPhase: "0" },
      include: ROOM_SUMMARY_INCLUDE,
      orderBy: { createdAt: "asc" },
      take: 50,
    });
    const skippedRoomIds = new Set<string>();
    while (true) {
      const candidates = openRooms
        .filter((r) => !skippedRoomIds.has(r.id))
        .map((r) => ({
          id: r.id,
          isPublic: r.isPublic,
          started: r.started,
          currentPhase: r.currentPhase,
          difficulty: r.difficulty,
          memberIds: r.members.map((m) => m.userId),
          createdAtMs: r.createdAt.getTime(),
        }));
      const picked = pickOpenRoomForQuickMatch(candidates, userId, preference);
      if (!picked) break;
      const freshRoom = await db.room.findUnique({
        where: { id: picked.id },
        include: ROOM_SUMMARY_INCLUDE,
      });
      if (!freshRoom) {
        skippedRoomIds.add(picked.id);
        continue;
      }
      const joined = await joinRoom(userId, freshRoom);
      if (joined.ok) {
        quickMatchQueue.delete(userId);
        emitQuickMatchStatus(userId);
        emitQuickMatchLobby();
        emitToUser(userId, "quickmatch:matched", { room: joined.room });
        return;
      }
      skippedRoomIds.add(picked.id);
    }

    while (true) {
      const opponent = findCompatibleQueuedOpponent(
        quickMatchQueue.values(),
        userId,
        preference,
      );
      if (!opponent) break;
      if (!userSockets.get(opponent.userId)?.size) {
        quickMatchQueue.delete(opponent.userId);
        continue;
      }
      const oppSeat = await db.roomMember.findFirst({
        where: { userId: opponent.userId },
        select: { id: true },
      });
      if (oppSeat) {
        quickMatchQueue.delete(opponent.userId);
        continue;
      }

      quickMatchQueue.delete(opponent.userId);
      quickMatchQueue.delete(userId);

      const difficulty = resolveMatchedDifficulty(
        opponent.preference,
        preference,
      );
      let created: RoomWithRoster | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const code = generateRoomCode();
        try {
          created = await db.room.create({
            data: {
              code,
              name: quickMatchRoomName(code),
              hostId: opponent.userId,
              isPublic: true,
              difficulty,
              members: {
                create: [{ userId: opponent.userId }, { userId }],
              },
            },
            include: ROOM_SUMMARY_INCLUDE,
          });
          break;
        } catch {
          if (attempt === 2) throw new Error("Failed to allocate room code");
        }
      }
      if (!created) return;

      const summary = roomSummary(created);
      emitQuickMatchStatus(opponent.userId);
      emitQuickMatchStatus(userId);
      emitQuickMatchLobby();
      emitToUser(opponent.userId, "quickmatch:matched", { room: summary });
      emitToUser(userId, "quickmatch:matched", { room: summary });
      return;
    }

    if (!userSockets.get(userId)?.size) return;
    const existing = quickMatchQueue.get(userId);
    quickMatchQueue.set(userId, {
      userId,
      preference,
      joinedAt: existing?.joinedAt ?? Date.now(),
    });
    emitQuickMatchStatus(userId);
    emitQuickMatchLobby();
  }

  // ========== Connection handling ==========
  io.on("connection", (socket) => {
    sockets.set(socket.id, {
      userId: "",
      user: { id: "", username: "", displayName: "", avatarHue: 0 },
      roomId: null,
      authed: false,
    });

    // Every new connection is authenticated from its handshake cookie
    // straight away. The explicit "auth" event exists for a client that
    // mounts onto an already open socket and needs a fresh auth:ok to know
    // where it stands (see useRealtime in src/lib/useRealtime.ts).
    authenticate(socket);

    socket.on("auth", async () => {
      await authenticate(socket);
    });

    const requireAuth = (): SocketState | null => {
      const s = sockets.get(socket.id);
      if (!s || !s.authed) {
        socket.emit("auth:fail", { error: "Authenticate first" });
        return null;
      }
      return s;
    };

    socket.on("room:join", async (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId;
      if (!roomId) return;

      // Verify membership in DB.
      const member = await db.roomMember.findUnique({
        where: { userId_roomId: { userId: s.userId, roomId } },
      });
      if (!member) {
        socket.emit("room:error", {
          roomId,
          error: "Not a member of that room",
        });
        return;
      }

      removeFromQuickMatchQueue(s.userId);

      // Leave previous room channel if any.
      if (s.roomId) {
        const previousRoomId = s.roomId;
        socket.leave(`room:${previousRoomId}`);
        // Clear this socket's room BEFORE sending the old room its roster again.
        // roomMembers() builds that roster from live sockets whose own
        // s.roomId still points at the room, so emitting while this socket
        // still claimed the old room left the departing captain listed on
        // everyone else's roster, and nothing sent it again afterwards to
        // correct it. Only this socket is cleared: another tab of the same
        // captain genuinely still sitting in the old room keeps its own
        // s.roomId and so correctly stays on the roster, the same reasoning
        // the guarded forgetStatusIfLastSocket below follows.
        s.roomId = null;
        forgetStatusIfLastSocket(previousRoomId, s.userId);
        io.to(`room:${previousRoomId}`).emit("room:system", {
          roomId: previousRoomId,
          content: `${s.user.displayName} set sail for another port`,
        });
        // Safe to leave unawaited: emitRoomMembers snapshots the member list
        // synchronously before its own database await, so it already sees the
        // cleared s.roomId above.
        emitRoomMembers(previousRoomId);
      }

      // They're back, so don't let a grace timer started by an earlier
      // disconnect remove their seat out from under them. Also tells a
      // genuine first join apart from a reconnect rejoining the same
      // room: a captain whose connection blipped never really "left," so
      // skip the system notice that would otherwise misleadingly repeat
      // every time their connection hiccups.
      const wasReconnecting = cancelDeparture(roomId, s.userId);

      s.roomId = roomId;
      socket.join(`room:${roomId}`);
      if (!wasReconnecting) {
        io.to(`room:${roomId}`).emit("room:system", {
          roomId,
          content: `${s.user.displayName} entered the harbor`,
        });
      }
      emitRoomMembers(roomId);
      // Hydrate the joiner with everyone's last known game status, the
      // room's current synchronized checkpoint + who's already readied
      // up, and the live Bartering/aid boards. This is also what makes
      // room:join safe (and necessary) to call again on every reconnect,
      // not just the first time: a socket that drops and reconnects gets
      // a brand new id and starts with no room at all server side, so
      // without rejoining, every subsequent room scoped event from that
      // captain (ready votes, status, barter, aid) would silently fail
      // the `roomId !== s.roomId` checks those handlers rely on, with no
      // error and no way to recover short of a full page reload.
      sendStatusBatchTo(roomId, socket.id);
      const cp = await getCheckpoint(roomId);
      io.to(socket.id).emit(
        "phase:ready_update",
        await readyStatePayload(roomId, cp),
      );
      io.to(socket.id).emit("barter:update", {
        roomId,
        offers: visibleBarterOffers(barterList(roomId), s.userId),
      });
      // Backing and Convoy boards are also requested on mount, and that
      // request can race ahead of this join and be dropped, so the join hands
      // both over directly, the same way it does barter and aid.
      io.to(socket.id).emit("loans:update", {
        roomId,
        loans: loanList(roomId),
      });
      await emitVentureState(socket.id, roomId);
      io.to(socket.id).emit("aid:update", {
        roomId,
        requests: aidList(roomId),
      });
      broadcastPresence();
    });

    // A captain deliberately leaving a room, emitted by handleLeave in
    // GameRoom.tsx right after POST /api/rooms/[id]/leave has actually ended
    // their membership.
    //
    // This is only ever the deliberate act. It must NOT be emitted from a
    // component's unmount cleanup (see the note in MembersPanel.tsx): dropping
    // the channel on a mere tab switch silently breaks every later room scoped
    // event for that captain.
    //
    // The REST route cannot do this itself. It runs in a Next request, with no
    // handle on the socket server, so without this event the leaver's socket
    // kept claiming the room: they stayed on everyone else's roster until they
    // happened to join elsewhere or their socket dropped. Their open barter
    // offers and aid request would likewise have outlived them, letting another
    // captain trade with someone who is no longer in the harbor.
    socket.on("room:leave", (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId) return;
      socket.leave(`room:${roomId}`);
      // Cleared before emitRoomMembers below, for the same reason room:join
      // clears it before sending the room it is leaving a fresh roster.
      if (s.roomId === roomId) s.roomId = null;
      forgetStatus(roomId, s.userId);
      removeUserBarterOffers(roomId, s.userId);
      removeUserAidRequest(roomId, s.userId);
      io.to(`room:${roomId}`).emit("room:system", {
        roomId,
        content: `${s.user.displayName} left the harbor`,
      });
      emitRoomMembers(roomId);
      broadcastPresence();
    });

    socket.on(
      "game:status",
      async (payload: {
        roomId?: string;
        round?: number;
        phase?: number | string;
        phaseLabel?: string;
        gold?: number;
        reputation?: number;
        shipLevel?: number;
        gameOver?: boolean;
      }) => {
        const s = requireAuth();
        if (!s) return;
        if (!s.roomId) return;
        const roomId = payload?.roomId ?? s.roomId;
        if (roomId !== s.roomId) return;

        // Only the newest socket for a user is allowed to update the room's
        // status cache and broadcast.  A stale socket that hasn't been cleaned
        // up yet (Railway edge proxy recycling, pingTimeout not yet fired)
        // would otherwise keep spraying frozen phase/gold/reputation data
        // across the room, making the same captain flicker between two
        // different statuses on everyone else's roster, the exact "duplicate
        // me with different statuses" symptom.
        {
          let newest = false;
          for (const [sid, st] of Array.from(sockets.entries()).reverse()) {
            if (st.userId === s.userId) {
              newest = sid === socket.id;
              break;
            }
          }
          if (!newest) return;
        }

        const broadcast = {
          roomId,
          user: s.user,
          round: payload?.round ?? 0,
          phase: payload?.phase ?? 0,
          phaseLabel: payload?.phaseLabel ?? "",
          gold: payload?.gold ?? 0,
          reputation: payload?.reputation ?? 0,
          shipLevel: payload?.shipLevel ?? 0,
          gameOver: Boolean(payload?.gameOver),
          at: Date.now(),
        };
        rememberStatus(roomId, broadcast);
        io.to(`room:${roomId}`).emit("game:status", broadcast);

        // [MANIFEST 03: Tidewatch Alerts] Checked on every status report,
        // right after this one's Reputation is folded into the room's
        // remembered totals above, so the sum is always current. Fires at
        // most once per room per voyage; roomSurges is what makes every
        // later report, from anyone, do nothing instead of triggering it
        // again.
        if (
          !roomSurges.has(roomId) &&
          combinedReputation(roomId) >= TIDEWATCH_SURGE_THRESHOLD
        ) {
          roomSurges.add(roomId);
          io.to(`room:${roomId}`).emit("tidewatch:surge", { roomId });
          io.to(`room:${roomId}`).emit("room:system", {
            roomId,
            content:
              "🌊 Tidewatch Alert: the harbor takes notice of a bustling crew! One more cargo lot joins every captain's Port Purchase board, for the rest of this voyage.",
          });
        }

        // Move the room's synchronized checkpoint forward if this report puts
        // someone further along than where the room currently is, and recheck
        // readiness. A status change can shrink the active roster (e.g.
        // someone just went bankrupt), which can be the only thing blocking
        // the rest of the room from advancing.
        //
        // Gated on the room's own "started" column, read fresh rather than
        // off any in memory copy, because a stale report can otherwise
        // resurrect a checkpoint a host just reset. A captain's client keeps
        // a status broadcast in flight on a 120ms debounce and an 8s
        // heartbeat (see useGameSession.ts); if either is already on the
        // wire the instant a host hits "Restart Voyage", it lands at the
        // server moments after "started" flips back to false and, without
        // this check, immediately advances the checkpoint right back to
        // whatever phase that stale report claims, persisting "started:
        // false, currentPhase: <mid game>" forever. The very next captain to
        // join that room then gets snapped straight into that orphaned phase
        // with a blank, never initialized game state (see snapToCheckpoint
        // in engine.ts), instead of the fresh lobby it should be.
        const room = await db.room.findUnique({
          where: { id: roomId },
          select: { started: true, voyageEpoch: true },
        });
        // [MANIFEST 04: Convoy Ventures] Checked on every status report too,
        // using whatever round this particular captain just reported: any
        // open venture whose deadline that round has now passed gets force
        // resolved as failed. Harmless to check repeatedly, since a venture
        // already resolved is no longer "open" and resolveExpiredVentures
        // only ever looks at ones that still are.
        if (room) {
          await resolveExpiredVentures(
            roomId,
            room.voyageEpoch,
            broadcast.round,
            false,
          );
        }
        const cp = await getCheckpoint(roomId);
        const phaseStr = String(broadcast.phase);
        const newRank = checkpointRank(broadcast.round, phaseStr);
        const curRank = checkpointRank(cp.round, cp.phase);
        if (
          room?.started &&
          newRank !== null &&
          (curRank === null || newRank > curRank)
        ) {
          cp.round = broadcast.round;
          cp.phase = phaseStr;
          cp.readyUserIds.clear();
          cp.advancing = false;
          await db.room
            .update({
              where: { id: roomId },
              data: { currentRound: cp.round, currentPhase: cp.phase },
            })
            .catch(() => {});
          // The room has moved off the Bartering checkpoint (or, on a fresh
          // join, was never on it to begin with), either way any offers
          // left over from it are now stale and should disappear for
          // whoever's left looking at that board.
          if (cp.phase !== "barter") clearBarter(roomId);
          // Same reasoning for any open aid request: Phase 3 is the only
          // checkpoint it's ever relevant at.
          if (cp.phase !== "3") clearAid(roomId);
        }
        await broadcastReadyState(roomId, cp);
        await maybeAdvance(roomId, cp);
        // gameOver only ever becomes true at "bankruptcy" or "endgame" (see
        // GameState.gameOver in src/lib/game/types.ts), the two phases this
        // report could have just moved someone into, so this is the one
        // handler that can ever be the report that completes a room.
        if (broadcast.gameOver) await maybeConcludeVoyage(roomId);
      },
    );

    socket.on(
      "phase:ready",
      async (payload: {
        roomId?: string;
        round?: number;
        phase?: string | number;
      }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        if (!roomId || roomId !== s.roomId) return;
        const cp = await getCheckpoint(roomId);
        // Phase 0 is the pre game lobby. It only ever moves forward through
        // the host's "room:start" (see below), never through a per player
        // ready vote, so a solitary host (or whoever happens to be the only
        // one connected at that instant) can't accidentally start the
        // voyage alone.
        if (cp.phase === "0") return;
        if (
          payload?.round !== cp.round ||
          String(payload?.phase) !== cp.phase
        ) {
          // The client is voting on a stale checkpoint.  Instead of
          // silently dropping the vote (which leaves them stuck at
          // "Waiting…" forever on a tunnelled connection where the
          // earlier phase:advance was eaten by a proxy), send them the
          // authoritative ready state right now so their self healing
          // desync catch up in usePhaseSync can get them back in sync.
          io.to(socket.id).emit(
            "phase:ready_update",
            await readyStatePayload(roomId, cp),
          );
          return;
        }
        cp.readyUserIds.add(s.userId);
        await broadcastReadyState(roomId, cp);
        await maybeAdvance(roomId, cp);
      },
    );

    socket.on("phase:unready", async (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId || roomId !== s.roomId) return;
      const cp = await getCheckpoint(roomId);
      cp.readyUserIds.delete(s.userId);
      await broadcastReadyState(roomId, cp);
    });

    // [MANIFEST 01: The Harbor Pulse] Fired once per captain per round, the
    // moment their own client is about to leave Phase 1 for good (see
    // usePhaseSync.ts), carrying what they personally bought. Purely
    // additive and read only once, by maybeAdvance above when the next
    // round's Phase 1 begins, so there is nothing here for a late or
    // duplicate report to corrupt: the worst a stale or repeated report can
    // do is nudge the pulse by one captain's draw a little further than
    // intended, never break it.
    socket.on(
      "harbor:pulse:report",
      (payload: {
        roomId?: string;
        round?: number;
        tally?: Record<string, number>;
      }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        if (!roomId || roomId !== s.roomId) return;
        if (typeof payload?.round !== "number" || !payload.tally) return;
        addPulseReport(roomId, payload.round, payload.tally);
      },
    );

    // [MANIFEST 02: Word on the Docks] Fired by a captain's own client the
    // instant their local totalOrdersCompleted crosses the threshold (see
    // completeOrder in engine.ts). First claim in for a room wins; every
    // later claim, including one from the same captain if this ever fired
    // twice, is silently ignored, the same "first report wins, everything
    // else does nothing" shape maybeAdvance already uses for the ready check.
    socket.on("docks:claim", (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId || roomId !== s.roomId) return;
      if (roomDocksWinners.has(roomId)) return;
      roomDocksWinners.set(roomId, {
        userId: s.userId,
        name: s.user.displayName,
      });
      io.to(`room:${roomId}`).emit("docks:won", {
        roomId,
        winnerId: s.userId,
        winnerName: s.user.displayName,
        reward: WORD_ON_THE_DOCKS_REWARD,
      });
      io.to(`room:${roomId}`).emit("room:system", {
        roomId,
        content: `📣 Word on the Docks: ${s.user.displayName} was first to complete ${WORD_ON_THE_DOCKS_THRESHOLD} trade orders this voyage, and pockets ${WORD_ON_THE_DOCKS_REWARD} Gold for it!`,
      });
    });

    // [MANIFEST 04: Convoy Ventures] A fresh snapshot of the room's open
    // ventures, independent of the broadcasts below, mirroring
    // "barter:state:request" right underneath this.
    socket.on("venture:state:request", async (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId || roomId !== s.roomId) return;
      await emitVentureState(socket.id, roomId);
    });

    // [MANIFEST 04 fix] One filled venture, shared by the whole room, per
    // voyage. hasRoomClaimedVenture only checks for a "filled" outcome, on
    // purpose: a venture that legitimately misses its own deadline already
    // costs its contributors half their stake, there's no exploit in
    // letting a room try again after a real failure, only in letting a
    // second venture ever pay out the 1.5x reward. The instant any venture
    // in this voyage actually fills, this check starts rejecting every
    // future post, forever, for this voyage. Validated for shape and sane
    // bounds beyond that, the same way barter posting only validates
    // structure (see postBarterOffer in src/lib/game/engine.ts): whether
    // the poster can actually afford to seed it themselves isn't checked
    // here, since this server has no visibility into anyone's Gold, only
    // their own client does.
    socket.on(
      "venture:post",
      async (payload: {
        roomId?: string;
        targetGold?: number;
        deadlineRound?: number;
      }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        if (!roomId || roomId !== s.roomId) return;
        const targetGold = Math.floor(Number(payload?.targetGold));
        const deadlineRound = Math.floor(Number(payload?.deadlineRound));
        if (!Number.isFinite(targetGold) || !Number.isFinite(deadlineRound)) {
          socket.emit("venture:error", { roomId, error: "Invalid venture." });
          return;
        }
        if (
          targetGold < CONVOY_VENTURE_MIN_TARGET ||
          targetGold > CONVOY_VENTURE_MAX_TARGET
        ) {
          socket.emit("venture:error", {
            roomId,
            error: `Target must be between ${CONVOY_VENTURE_MIN_TARGET} and ${CONVOY_VENTURE_MAX_TARGET} Gold.`,
          });
          return;
        }
        const room = await db.room.findUnique({
          where: { id: roomId },
          select: { voyageEpoch: true, currentRound: true, difficulty: true },
        });
        if (!room) return;
        if (await hasRoomClaimedVenture(roomId, room.voyageEpoch)) {
          socket.emit("venture:error", {
            roomId,
            error:
              "This harbor has already used its one Convoy Venture for this voyage.",
          });
          return;
        }
        // [MANIFEST 04 fix] The deadline can never land on, or past, the
        // voyage's actual final round for this room's tier: a venture that
        // filled on the very last round would hand its contributors Gold
        // with no round left in which spending it could still raise their
        // final Reputation, and a deadline past the voyage's own end would
        // never really get judged on its own terms at all, it would just
        // get swept up as "failed" the moment the voyage concludes (see
        // maybeConcludeVoyage above). Capping one round short guarantees
        // whoever contributes always has at least one full round left to
        // actually use whatever they're paid.
        const voyageRounds = roundsFor(room.difficulty);
        const bounds = computeVentureDeadlineBounds(
          room.currentRound,
          voyageRounds,
          CONVOY_VENTURE_MIN_ROUNDS_AHEAD,
          CONVOY_VENTURE_MAX_ROUNDS_AHEAD,
        );
        if (!bounds) {
          socket.emit("venture:error", {
            roomId,
            error:
              "Too late in the voyage to post a new Convoy Venture: there's no round left that would leave time to spend the reward.",
          });
          return;
        }
        const { minRound, maxRound } = bounds;
        if (deadlineRound < minRound || deadlineRound > maxRound) {
          socket.emit("venture:error", {
            roomId,
            error: `Deadline must be between round ${minRound} and round ${maxRound}.`,
          });
          return;
        }
        await db.convoyVenture.create({
          data: {
            roomId,
            voyageEpoch: room.voyageEpoch,
            posterId: s.userId,
            posterName: s.user.displayName,
            targetGold,
            deadlineRound,
            payoutMultiplier: CONVOY_VENTURE_PAYOUT_MULTIPLIER,
          },
        });
        await broadcastVentures(roomId, room.voyageEpoch);
        io.to(`room:${roomId}`).emit("room:system", {
          roomId,
          content: `⚓ ${s.user.displayName} posted a Convoy Venture: ${targetGold} Gold needed by Round ${deadlineRound}.`,
        });
      },
    );

    // A contribution is escrowed on the contributor's own client the moment
    // this server confirms it (see venture:contributed below), the same
    // escrow on post timing barter offers already use. If this contribution
    // would overshoot the target, only the portion still needed is ever
    // accepted; venture:contributed tells the contributor exactly how much
    // actually landed, so their own client never deducts more than that.
    socket.on(
      "venture:contribute",
      async (payload: {
        roomId?: string;
        ventureId?: string;
        amount?: number;
      }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        if (!roomId || roomId !== s.roomId) return;
        const ventureId = payload?.ventureId;
        const amount = Math.floor(Number(payload?.amount));
        if (!ventureId || !Number.isFinite(amount) || amount <= 0) {
          socket.emit("venture:error", {
            roomId,
            error: "Invalid contribution.",
          });
          return;
        }
        const venture = await db.convoyVenture.findUnique({
          where: { id: ventureId },
        });
        if (
          !venture ||
          venture.roomId !== roomId ||
          venture.status !== "open"
        ) {
          socket.emit("venture:error", {
            roomId,
            error: "That venture is no longer open.",
          });
          return;
        }
        // [MANIFEST 04 fix] Defense in depth: destroyOtherOpenVentures
        // already cleans up every other open venture the instant one fills,
        // but this closes the narrow window where a contribution to a
        // second venture could theoretically be mid flight at that exact
        // moment, by refusing it outright rather than letting it briefly
        // fill a venture that's about to be destroyed anyway.
        if (await hasRoomClaimedVenture(roomId, venture.voyageEpoch)) {
          socket.emit("venture:error", {
            roomId,
            error:
              "This harbor has already used its one Convoy Venture for this voyage.",
          });
          return;
        }
        const room = await db.room.findUnique({
          where: { id: roomId },
          select: { currentRound: true },
        });
        if (room && room.currentRound > venture.deadlineRound) {
          socket.emit("venture:error", {
            roomId,
            error: "That venture's deadline has already passed.",
          });
          return;
        }
        const contributions = parseVentureContributions(venture.contributions);
        const currentTotal = ventureTotal(contributions);
        const existing = contributions[s.userId];
        const accepted = computeAcceptedContribution(
          currentTotal,
          venture.targetGold,
          amount,
          existing?.amount ?? 0,
          CONVOY_VENTURE_MAX_CONTRIBUTOR_SHARE,
        );
        if (accepted <= 0) {
          // [MANIFEST 04 fix] Two different reasons a contribution can be
          // refused outright, told apart so the message actually explains
          // what's going on: the venture itself has no room left for
          // anyone, versus this one captain personally has already put in
          // as much as any single captain is ever allowed to.
          const atOwnShareCap =
            currentTotal < venture.targetGold &&
            (existing?.amount ?? 0) >=
              Math.ceil(
                venture.targetGold * CONVOY_VENTURE_MAX_CONTRIBUTOR_SHARE,
              );
          socket.emit("venture:error", {
            roomId,
            error: atOwnShareCap
              ? "You've already backed this venture as much as any single captain can. It needs another captain to fund the rest."
              : "That venture is already fully funded.",
          });
          return;
        }
        contributions[s.userId] = {
          name: s.user.displayName,
          amount: (existing?.amount ?? 0) + accepted,
        };
        const newTotal = currentTotal + accepted;
        const updated = await db.convoyVenture.update({
          where: { id: ventureId },
          data: { contributions: JSON.stringify(contributions) },
        });
        socket.emit("venture:contributed", { roomId, ventureId, accepted });
        if (newTotal >= venture.targetGold) {
          await settleVenture(updated, "filled");
          // [MANIFEST 04 fix] The room's one shared chance is spent the
          // instant this happens: every other venture still open in this
          // voyage is destroyed right now, refunded in full, rather than
          // left to sit open and get quietly rejected one contribution at a
          // time by the guard above.
          await destroyOtherOpenVentures(
            roomId,
            venture.voyageEpoch,
            venture.id,
          );
        }
        await broadcastVentures(roomId, venture.voyageEpoch);
      },
    );

    // ========== Bartering ==========
    // A fresh snapshot of the room's open offers, independent of the
    // broadcasts below, lets the Bartering phase panel ask for the
    // current board the moment it mounts, mirroring "phase:state:request".
    socket.on("barter:state:request", (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId || roomId !== s.roomId) return;
      socket.emit("barter:update", {
        roomId,
        offers: visibleBarterOffers(barterList(roomId), s.userId),
      });
    });

    // Structural validation only (integers, ≥1, the two sides differ).
    // Whether the poster can actually afford to offer that much is decided
    // on their own client against their own GameState before this ever
    // fires, see postBarterOffer in src/lib/game/engine.ts, since this
    // server has no visibility into anyone's inventory or gold.
    //
    // targetUserId is optional: omitted (or absent), this posts an ordinary
    // open offer exactly as before. Set, it posts a direct offer visible
    // only to the poster and that one named captain, a safeguard against a
    // third captain sniping a trade two people already agreed to elsewhere,
    // over chat or in person. The target's display name is looked up here,
    // from the room's own membership, rather than trusted from the client,
    // the same reason fromName is always s.user.displayName and never
    // whatever a payload happens to claim.
    socket.on(
      "barter:post",
      async (payload: {
        roomId?: string;
        offerItem?: string;
        offerAmount?: number;
        requestItem?: string;
        requestAmount?: number;
        targetUserId?: string;
      }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        if (!roomId || roomId !== s.roomId) return;
        const { offerItem, offerAmount, requestItem, requestAmount } =
          payload ?? {};
        if (
          typeof offerItem !== "string" ||
          !(BARTER_ITEMS as readonly string[]).includes(offerItem) ||
          typeof requestItem !== "string" ||
          !(BARTER_ITEMS as readonly string[]).includes(requestItem) ||
          offerItem === requestItem ||
          !Number.isInteger(offerAmount) ||
          (offerAmount as number) < 1 ||
          !Number.isInteger(requestAmount) ||
          (requestAmount as number) < 1
        ) {
          socket.emit("barter:error", {
            roomId,
            error: "Invalid barter offer",
          });
          return;
        }
        let targetUserId: string | undefined;
        let targetName: string | undefined;
        if (payload?.targetUserId) {
          if (payload.targetUserId === s.userId) {
            socket.emit("barter:error", {
              roomId,
              error: "You can't direct an offer to yourself.",
            });
            return;
          }
          const targetMember = await db.roomMember.findUnique({
            where: {
              userId_roomId: { userId: payload.targetUserId, roomId },
            },
            include: { user: { select: { displayName: true } } },
          });
          if (!targetMember) {
            socket.emit("barter:error", {
              roomId,
              error: "That captain isn't in this harbor.",
            });
            return;
          }
          targetUserId = payload.targetUserId;
          targetName = targetMember.user.displayName;
        }
        const offer: BarterOffer = {
          id: `${roomId}:${s.userId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
          fromUserId: s.userId,
          fromName: s.user.displayName,
          offerItem,
          offerAmount: offerAmount as number,
          requestItem,
          requestAmount: requestAmount as number,
          ...(targetUserId ? { targetUserId, targetName } : {}),
        };
        roomBarterOffers.set(roomId, [...barterList(roomId), offer]);
        // No separate ack to the poster: broadcastBarter below already sends
        // the whole board, including this offer, to every captain in the room
        // and the poster with it. There used to be a "barter:posted" emit here
        // carrying a client supplied tempId, the usual optimistic insert
        // handshake, but the client half was never built: nothing ever sent a
        // tempId and nothing ever listened for the ack.
        broadcastBarter(roomId);
      },
    );

    socket.on(
      "barter:cancel",
      (payload: { roomId?: string; offerId?: string }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        if (!roomId || roomId !== s.roomId || !payload?.offerId) return;
        const list = barterList(roomId);
        const next = list.filter(
          (o) => !(o.id === payload.offerId && o.fromUserId === s.userId),
        );
        if (next.length === list.length) return; // not found, or not theirs to cancel
        if (next.length) roomBarterOffers.set(roomId, next);
        else roomBarterOffers.delete(roomId);
        broadcastBarter(roomId);
      },
    );

    // First accept to reach the server wins: the offer is deleted from the
    // room's list immediately (this handler runs to completion before the
    // next one does, so there's no real concurrency to race), so a second,
    // near simultaneous accept for the same offer simply finds it already
    // gone.
    socket.on(
      "barter:accept",
      (payload: { roomId?: string; offerId?: string }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        if (!roomId || roomId !== s.roomId || !payload?.offerId) return;
        const list = barterList(roomId);
        const offer = list.find((o) => o.id === payload.offerId);
        if (!offer) {
          socket.emit("barter:accept:fail", {
            roomId,
            offerId: payload.offerId,
            reason: "That offer is no longer available.",
          });
          return;
        }
        if (offer.fromUserId === s.userId) {
          socket.emit("barter:accept:fail", {
            roomId,
            offerId: payload.offerId,
            reason: "You can't accept your own offer.",
          });
          return;
        }
        // Defense in depth: a direct offer is never even sent to anyone
        // but its poster and its named target (see visibleBarterOffers),
        // so the ordinary UI can't produce an offerId for this to fire on
        // in the first place. This only catches a raw call that bypasses
        // that filtering.
        if (offer.targetUserId && offer.targetUserId !== s.userId) {
          socket.emit("barter:accept:fail", {
            roomId,
            offerId: payload.offerId,
            reason: "That offer is only open to a specific captain.",
          });
          return;
        }
        const next = list.filter((o) => o.id !== offer.id);
        if (next.length) roomBarterOffers.set(roomId, next);
        else roomBarterOffers.delete(roomId);
        broadcastBarter(roomId);
        const fulfilled = {
          roomId,
          offer,
          accepterId: s.userId,
          accepterName: s.user.displayName,
        };
        socket.emit("barter:fulfilled", fulfilled);
        const posterSockets = userSockets.get(offer.fromUserId);
        if (posterSockets) {
          for (const sid of posterSockets)
            io.to(sid).emit("barter:fulfilled", fulfilled);
        }
      },
    );

    // ========== Financial aid ==========
    socket.on("aid:state:request", (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId || roomId !== s.roomId) return;
      socket.emit("aid:update", { roomId, requests: aidList(roomId) });
    });

    // Structural validation only (a positive integer). Whether the
    // requester actually needs this much, and whether a helper can really
    // afford to fund it, are both decided on each client's own GameState;
    // this server has no visibility into anyone's Gold. One open request
    // per captain: posting a new one replaces whatever they had open.
    socket.on("aid:post", (payload: { roomId?: string; amount?: number }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId || roomId !== s.roomId) return;
      const amount = payload?.amount;
      if (!Number.isInteger(amount) || (amount as number) < 1) {
        socket.emit("aid:error", { roomId, error: "Invalid aid request" });
        return;
      }
      const cp = roomCheckpoints.get(roomId);
      const request: AidRequest = {
        id: `${roomId}:${s.userId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
        fromUserId: s.userId,
        fromName: s.user.displayName,
        amount: amount as number,
        round: cp?.round ?? 1,
      };
      const others = aidList(roomId).filter((r) => r.fromUserId !== s.userId);
      roomAidRequests.set(roomId, [...others, request]);
      broadcastAid(roomId);
    });

    socket.on("aid:cancel", (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId || roomId !== s.roomId) return;
      removeUserAidRequest(roomId, s.userId);
    });

    // First help to reach the server wins: the request is removed from
    // the room's list immediately, so a second, near simultaneous offer
    // to fund the same request simply finds it already gone, the same
    // race safety as barter:accept above.
    socket.on(
      "aid:help",
      (payload: { roomId?: string; requestId?: string }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        if (!roomId || roomId !== s.roomId || !payload?.requestId) return;
        const list = aidList(roomId);
        const request = list.find((r) => r.id === payload.requestId);
        if (!request) {
          socket.emit("aid:help:fail", {
            roomId,
            requestId: payload.requestId,
            reason: "That request is no longer open.",
          });
          return;
        }
        if (request.fromUserId === s.userId) {
          socket.emit("aid:help:fail", {
            roomId,
            requestId: payload.requestId,
            reason: "You can't fund your own request.",
          });
          return;
        }
        const next = list.filter((r) => r.id !== request.id);
        if (next.length) roomAidRequests.set(roomId, next);
        else roomAidRequests.delete(roomId);
        broadcastAid(roomId);
        const granted = {
          roomId,
          requestId: request.id,
          borrowerId: request.fromUserId,
          borrowerName: request.fromName,
          helperId: s.userId,
          helperName: s.user.displayName,
          amount: request.amount,
          round: request.round,
        };
        // [MANIFEST 05: Backing] The request just became a real debt; from
        // here it's tracked room wide until it's repaid, so a third captain
        // can back it (see backing:offer below).
        rememberLoan(roomId, {
          debtId: request.id,
          borrowerId: request.fromUserId,
          borrowerName: request.fromName,
          lenderId: s.userId,
          lenderName: s.user.displayName,
          amount: request.amount,
          round: request.round,
        });
        broadcastLoans(roomId);
        socket.emit("aid:granted", granted);
        const borrowerSockets = userSockets.get(request.fromUserId);
        if (borrowerSockets) {
          for (const sid of borrowerSockets)
            io.to(sid).emit("aid:granted", granted);
        }
      },
    );

    // A direct relay between two known captains settling one specific
    // loan, the same shape as a direct message: no room wide state to
    // keep here, just forward to every socket the lender currently has
    // open so their own client can credit itself. Covers both a
    // voluntary repayment and the forced one at the final round's end (see
    // settleOutstandingDebts in src/lib/game/engine.ts) since, from the
    // lender's side, receiving the Gold back looks identical either way.
    socket.on(
      "aid:repay",
      (payload: {
        roomId?: string;
        lenderId?: string;
        amount?: number;
        debtId?: string;
      }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        const lenderId = payload?.lenderId;
        const amount = payload?.amount;
        const debtId = payload?.debtId;
        // 0 is a legal amount, and means a total default: the borrower
        // reached the forced settlement holding no Gold at all. It still has
        // to be processed, because this event is what closes the debt and
        // resolves any Backing pledge on it, not merely what credits the
        // lender. Only a negative or fractional amount is nonsense.
        //
        // lenderId is checked for presence and then deliberately ignored.
        // Clients have always sent it and the wire contract keeps it, but
        // who gets paid is read off the loan itself further down, never off
        // a field the borrower filled in.
        if (
          !roomId ||
          roomId !== s.roomId ||
          !lenderId ||
          !debtId ||
          !Number.isInteger(amount) ||
          (amount as number) < 0
        )
          return;
        // [MANIFEST 05: Backing] This debt is now settled, one way or
        // another (a voluntary repayment, or the forced one at the voyage's
        // final round), so it's done being tracked. amount can be less than
        // the loan's original amount only in the forced case (see
        // settleOutstandingDebts in src/lib/game/engine.ts); whatever gap
        // that leaves is exactly what a backer, if any, is on the hook for,
        // up to whatever they pledged. No gap at all means the backing was
        // never needed, and the whole pledge comes back with a Reputation
        // bonus (see receiveBackingOutcome in src/lib/game/engine.ts).
        //
        // Everything below, the lender's credit included, is deliberately
        // gated on the loan still being open. Two reasons: only the borrower
        // may settle their own debt, since otherwise any captain could clear
        // a loan they have no part in and call someone else's pledge doing
        // it; and settling has to be idempotent, since a duplicated or
        // replayed event must not credit the lender a second time for a debt
        // already closed.
        const loan = loanList(roomId).find((l) => l.debtId === debtId);
        if (loan && loan.borrowerId === s.userId) {
          removeLoan(roomId, debtId);
          // [MANIFEST 07: Bequest Routing] A redirect only ever changes
          // who receives this direct credit; backing:covered/resolved
          // below stay addressed to the loan's own lenderId/backerId
          // exactly as before, since a redirect is not a transfer of who
          // was owed the debt, only of where the actual Gold lands.
          //
          // Both branches read the loan, never the payload's own lenderId.
          // The borrower is the one sending this, so a doctored client could
          // otherwise name itself as the lender and have the repayment
          // credited to its own screen while the captain who actually lent
          // the Gold was never told the debt closed at all.
          const repaySockets = userSockets.get(
            loan.redirectToUserId ?? loan.lenderId,
          );
          if (repaySockets) {
            const repaid = {
              roomId,
              debtId,
              amount,
              fromUserId: s.userId,
              fromName: s.user.displayName,
            };
            for (const sid of repaySockets)
              io.to(sid).emit("aid:repaid", repaid);
          }
          // [MANIFEST 07: Bequest Routing] The original lender's own client
          // still carries this loan in its own loansGiven list and has no
          // other way to learn it closed, since aid:repaid above went to
          // the redirect target instead of them. This never credits their
          // Gold, the redirect target already got that; it only tells
          // their client to stop tracking a debt that is no longer open.
          if (loan.redirectToUserId) {
            const originalLenderSockets = userSockets.get(loan.lenderId);
            if (originalLenderSockets) {
              const redirected = {
                roomId,
                debtId,
                redirectedToName: loan.redirectToName ?? "another captain",
              };
              for (const sid of originalLenderSockets)
                io.to(sid).emit("aid:redirected", redirected);
            }
          }
          resolveBackingFor(roomId, loan, amount as number);
          broadcastLoans(roomId);
        }
      },
    );

    // [MANIFEST 07: Bequest Routing] Only the lender of record can redirect
    // their own outstanding loan, and only to a captain currently online in
    // the same room, never to themselves, the borrower, or nobody at all
    // with an empty id. Passing an empty targetUserId clears a redirect
    // already set, the same "empty payload undoes it" shape the rest of
    // this file uses for a cleared value.
    socket.on(
      "loan:redirect",
      (payload: {
        roomId?: string;
        debtId?: string;
        targetUserId?: string;
      }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        const debtId = payload?.debtId;
        const targetUserId = payload?.targetUserId ?? "";
        if (!roomId || roomId !== s.roomId || !debtId) return;
        const loan = loanList(roomId).find((l) => l.debtId === debtId);
        if (!loan || loan.lenderId !== s.userId) return;
        if (!targetUserId) {
          delete loan.redirectToUserId;
          delete loan.redirectToName;
          updateLoan(roomId, loan);
          broadcastLoans(roomId);
          return;
        }
        if (targetUserId === loan.lenderId || targetUserId === loan.borrowerId)
          return;
        const target = roomMembers(roomId).find((m) => m.id === targetUserId);
        if (!target) return;
        loan.redirectToUserId = target.id;
        loan.redirectToName = target.displayName;
        updateLoan(roomId, loan);
        broadcastLoans(roomId);
      },
    );

    socket.on("loans:state:request", (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId || roomId !== s.roomId) return;
      socket.emit("loans:update", { roomId, loans: loanList(roomId) });
    });

    // A third captain cosigns part of an existing loan between two
    // others. One backer per loan, capped at whatever the loan still owes,
    // and never the lender or borrower themselves, who each already have
    // their own stake in it. First to reach the server wins the slot, the
    // same race safety as barter:accept and aid:help above.
    socket.on(
      "backing:offer",
      (payload: { roomId?: string; debtId?: string; amount?: number }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        const debtId = payload?.debtId;
        const amount = payload?.amount;
        if (
          !roomId ||
          roomId !== s.roomId ||
          !debtId ||
          !Number.isInteger(amount) ||
          (amount as number) < 1
        )
          return;
        const loan = loanList(roomId).find((l) => l.debtId === debtId);
        if (!loan) {
          socket.emit("backing:fail", {
            roomId,
            debtId,
            reason: "That loan is no longer outstanding.",
          });
          return;
        }
        if (loan.borrowerId === s.userId || loan.lenderId === s.userId) {
          socket.emit("backing:fail", {
            roomId,
            debtId,
            reason: "You can't back a loan you're already part of.",
          });
          return;
        }
        if (loan.backerId) {
          socket.emit("backing:fail", {
            roomId,
            debtId,
            reason: "That loan already has a backer.",
          });
          return;
        }
        const accepted = Math.min(amount as number, loan.amount);
        loan.backerId = s.userId;
        loan.backerName = s.user.displayName;
        loan.backedAmount = accepted;
        updateLoan(roomId, loan);
        broadcastLoans(roomId);
        const acceptedEvent = { ...loan, roomId };
        const backerSockets = userSockets.get(s.userId);
        if (backerSockets) {
          for (const sid of backerSockets)
            io.to(sid).emit("backing:accepted", acceptedEvent);
        }
      },
    );

    // ========== On demand player detail (cargo, workers, logs) ==========
    // Kept out of the constant game:status heartbeat on purpose. Most of
    // the room never needs this, only whoever just opened that one
    // captain's detail popup, so it's a direct request/response relay
    // instead of something broadcast to everyone all the time.
    socket.on(
      "player:detail:request",
      (payload: { roomId?: string; targetUserId?: string }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        const targetUserId = payload?.targetUserId;
        if (!roomId || !targetUserId || roomId !== s.roomId) return;
        const targetSockets = userSockets.get(targetUserId);
        if (!targetSockets || targetSockets.size === 0) {
          socket.emit("player:detail:response", {
            roomId,
            targetUserId,
            data: null,
          });
          return;
        }
        for (const sid of targetSockets) {
          io.to(sid).emit("player:detail:request", {
            roomId,
            targetUserId,
            requesterId: s.userId,
          });
        }
      },
    );

    socket.on(
      "player:detail:response",
      (payload: {
        roomId?: string;
        targetUserId?: string;
        requesterId?: string;
        data?: unknown;
      }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId;
        const requesterId = payload?.requesterId;
        // Only the player being asked about may answer for themselves.
        if (!roomId || !requesterId || payload?.targetUserId !== s.userId)
          return;
        const reqSockets = userSockets.get(requesterId);
        if (!reqSockets) return;
        for (const sid of reqSockets) {
          io.to(sid).emit("player:detail:response", {
            roomId,
            targetUserId: s.userId,
            data: payload?.data ?? null,
          });
        }
      },
    );

    socket.on(
      "chat:room",
      async (payload: { roomId?: string; content?: string }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        const content = (payload?.content ?? "").trim();
        if (!roomId || !content) return;
        if (content.length > 1000) return;
        // [MANIFEST 14: Harbor Watch] A muted captain keeps playing
        // normally; they simply cannot post to room chat until the voyage
        // ends. Rejected before the message is even persisted, so a muted
        // post leaves no trace to clean up, the same silent drop DM
        // recipients who blocked each other would get if this project ever
        // added that.
        if (roomMutedUsers.get(roomId)?.has(s.userId)) {
          socket.emit("chat:muted", { roomId });
          return;
        }

        const msg = await db.message.create({
          data: { roomId, senderId: s.userId, recipientId: null, content },
          include: {
            sender: {
              select: PUBLIC_USER_SELECT,
            },
          },
        });
        io.to(`room:${roomId}`).emit("chat:room", {
          roomId,
          message: {
            id: msg.id,
            content: msg.content,
            createdAt: msg.createdAt,
            sender: publicUser(msg.sender),
          },
        });
      },
    );

    socket.on("chat:lobby", async (payload: { content?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const content = (payload?.content ?? "").trim();
      if (!content) return;
      if (content.length > 1000) return;

      const msg = await db.message.create({
        data: {
          roomId: null,
          senderId: s.userId,
          recipientId: null,
          content,
        },
        include: {
          sender: {
            select: PUBLIC_USER_SELECT,
          },
        },
      });
      io.to("lobby").emit("chat:lobby", {
        message: {
          id: msg.id,
          content: msg.content,
          createdAt: msg.createdAt,
          sender: publicUser(msg.sender),
        },
      });
    });

    socket.on(
      "chat:dm",
      async (payload: { recipientId?: string; content?: string }) => {
        const s = requireAuth();
        if (!s) return;
        const recipientId = payload?.recipientId;
        const content = (payload?.content ?? "").trim();
        if (!recipientId || !content || recipientId === s.userId) return;
        if (content.length > 1000) return;

        const msg = await db.message.create({
          data: { roomId: null, senderId: s.userId, recipientId, content },
          include: {
            sender: {
              select: PUBLIC_USER_SELECT,
            },
            recipient: {
              select: PUBLIC_USER_SELECT,
            },
          },
        });

        const messagePayload = {
          id: msg.id,
          content: msg.content,
          createdAt: msg.createdAt,
          sender: publicUser(msg.sender),
          recipient: publicUser(msg.recipient!),
          mine: false,
        };

        // Echo back to sender (as "mine: true").
        socket.emit("chat:dm", { ...messagePayload, mine: true });

        // Deliver to all of the recipient's sockets.
        const recSet = userSockets.get(recipientId);
        if (recSet) {
          for (const sid of recSet) {
            io.to(sid).emit("chat:dm", messagePayload);
          }
        }
      },
    );

    // [MANIFEST 14: Harbor Watch] Host only, same shape as room:restart's
    // own host check above: read the room fresh rather than trust anything
    // the client claims, reject with room:error if the caller isn't
    // actually the host, and only touch chat, never gold, cargo, ship, or
    // progress. emitRoomMembers rebroadcasts the roster (with the new
    // mutedUserIds) so every client, including the muted captain's own,
    // picks up the change immediately.
    socket.on(
      "chat:mute",
      async (payload: { roomId?: string; targetUserId?: string }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        const targetUserId = payload?.targetUserId;
        if (!roomId || roomId !== s.roomId || !targetUserId) return;
        const room = await db.room.findUnique({
          where: { id: roomId },
          select: { hostId: true },
        });
        if (!room || room.hostId !== s.userId) {
          socket.emit("room:error", {
            roomId,
            error: "Only the host can mute a captain.",
          });
          return;
        }
        // The host can never mute themselves; nothing to gate them with
        // if the harbor's own control disappeared from under them.
        if (targetUserId === room.hostId) return;
        let set = roomMutedUsers.get(roomId);
        if (!set) {
          set = new Set();
          roomMutedUsers.set(roomId, set);
        }
        set.add(targetUserId);
        await emitRoomMembers(roomId);
      },
    );

    socket.on(
      "chat:unmute",
      async (payload: { roomId?: string; targetUserId?: string }) => {
        const s = requireAuth();
        if (!s) return;
        const roomId = payload?.roomId ?? s.roomId;
        const targetUserId = payload?.targetUserId;
        if (!roomId || roomId !== s.roomId || !targetUserId) return;
        const room = await db.room.findUnique({
          where: { id: roomId },
          select: { hostId: true },
        });
        if (!room || room.hostId !== s.userId) return;
        const set = roomMutedUsers.get(roomId);
        if (!set || !set.delete(targetUserId)) return;
        if (set.size === 0) roomMutedUsers.delete(roomId);
        await emitRoomMembers(roomId);
      },
    );

    // A fresh snapshot of the room's checkpoint + ready state, independent
    // of "room:join". This lets a component mount its own listener first
    // and then ask, instead of racing the join reply broadcast elsewhere.
    socket.on("phase:state:request", async (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId || roomId !== s.roomId) return;
      const cp = await getCheckpoint(roomId);
      socket.emit("phase:ready_update", await readyStatePayload(roomId, cp));
    });

    // ========== Starting the voyage ==========
    // The one transition that isn't a per player ready vote: only the
    // host can fire it, and only once the harbor has at least two
    // captains in it. Everyone else is told to go via "room:started"
    // rather than the generic "phase:advance" used by the other six
    // transitions, since nobody but the host called anything to trigger
    // this. There's no per client "pending action" to resume, every
    // client just runs the same startBoonDrafting() unconditionally.
    socket.on("room:start", async (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId || roomId !== s.roomId) return;
      if (startingRooms.has(roomId)) return;

      const room = await db.room.findUnique({
        where: { id: roomId },
        select: { hostId: true, started: true },
      });
      if (!room) return;
      if (room.started) {
        socket.emit("room:error", {
          roomId,
          error: "This voyage has already set sail.",
        });
        return;
      }
      if (room.hostId !== s.userId) {
        socket.emit("room:error", {
          roomId,
          error: "Only the host can start the voyage.",
        });
        return;
      }
      const roster = await roomMemberIds(roomId);
      if (roster.length < 2) {
        socket.emit("room:error", {
          roomId,
          error: "Need at least 2 captains in the harbor to set sail.",
        });
        return;
      }

      startingRooms.add(roomId);
      try {
        await db.room.update({
          where: { id: roomId },
          data: { started: true, currentRound: 1, currentPhase: "5" },
        });
        const cp = await getCheckpoint(roomId);
        cp.round = 1;
        cp.phase = "5";
        cp.readyUserIds.clear();
        cp.advancing = false;
        io.to(`room:${roomId}`).emit("room:started", { roomId });
        await broadcastReadyState(roomId, cp);
      } finally {
        startingRooms.delete(roomId);
      }
    });

    // ========== Restarting the voyage ==========
    // Host only, same as starting it. Unlike "room:start" this is allowed
    // whether the room has set sail or not, since a harbor that never left
    // port still benefits from a clean slate. The part that actually fixes
    // the bug this exists for: flipping "started" back to false is what
    // lets the join routes (src/app/api/rooms/[id]/join,
    // src/app/api/rooms/join) let new captains back in. Without this, that
    // flag only ever moves one direction and a room that has set sail once
    // is locked out of new joins forever, restart button or not.
    //
    // A restart wipes every member's persisted GameState, not just the
    // host's, and tells every connected client to reset its own local copy
    // too. Each captain runs the same deterministic engine off the room's
    // seed, so a restart that only reset the caller (the old behavior,
    // calling restartGame() locally with no server round trip at all) just
    // desynced that one captain from everyone else's round/phase with no
    // way back, since phase 0 never participates in the ready check vote.
    socket.on("room:restart", async (payload: { roomId?: string }) => {
      const s = requireAuth();
      if (!s) return;
      const roomId = payload?.roomId ?? s.roomId;
      if (!roomId || roomId !== s.roomId) return;
      if (restartingRooms.has(roomId)) return;

      const room = await db.room.findUnique({
        where: { id: roomId },
        select: { hostId: true, voyageEpoch: true },
      });
      if (!room) return;
      if (room.hostId !== s.userId) {
        socket.emit("room:error", {
          roomId,
          error: "Only the host can restart the voyage.",
        });
        return;
      }

      restartingRooms.add(roomId);
      try {
        // [MANIFEST 04: Convoy Ventures] Captured before voyageEpoch bumps
        // below, since a venture is scoped to the voyage it was posted in:
        // once the epoch moves, the old one becomes permanently unreachable
        // to every future query this file makes, so anything still open
        // under it has to be force resolved right now or never.
        await resolveExpiredVentures(roomId, room.voyageEpoch, 0, true);

        // Bumping voyageEpoch is what makes a restart a brand new voyage:
        // every captain folds it into their deterministic seed (see
        // src/lib/useGameSession.ts and the engine's seed strings), so the
        // whole harbor rerolls fresh market, orders, and Broker intel.
        const restarted = await db.room.update({
          where: { id: roomId },
          data: {
            started: false,
            currentRound: 1,
            currentPhase: "0",
            voyageEpoch: { increment: 1 },
          },
        });
        await db.gameState.deleteMany({ where: { roomId } });

        roomCheckpoints.delete(roomId);
        roomStatuses.delete(roomId);
        clearBarter(roomId);
        clearAid(roomId);
        // A brand new voyage means every existing debt is wiped clean along
        // with everyone's Gold and GameState, so any loan (and any backing
        // pledged against it) still tracked under the old voyage has
        // nothing left to resolve against.
        clearLoans(roomId);
        // A restart resets currentRound back to 1, so any tally still held
        // under the old voyage's round numbers would otherwise leak into the
        // new voyage's identically numbered rounds.
        roomPulseTallies.delete(roomId);
        // A brand new voyage means a brand new Word on the Docks race, so
        // the old one's winner (if any) can't linger and silently block
        // every claim in the new voyage.
        roomDocksWinners.delete(roomId);
        // A brand new voyage starts with nobody's Reputation counted yet, so
        // the room can earn its own Tidewatch surge all over again rather
        // than inheriting the last voyage's already tripped flag.
        roomSurges.delete(roomId);
        // A restarted room can sail, and conclude, all over again.
        concludedRooms.delete(roomId);
        // [MANIFEST 14: Harbor Watch] A mute lasts only "for the remainder
        // of the voyage", so a fresh one clears the slate the same way
        // every other per voyage structure above does.
        if (roomMutedUsers.delete(roomId)) emitRoomMembers(roomId);

        io.to(`room:${roomId}`).emit("room:restarted", {
          roomId,
          voyageEpoch: restarted.voyageEpoch,
          difficulty: restarted.difficulty,
        });
        const cp = await getCheckpoint(roomId);
        await broadcastReadyState(roomId, cp);
      } finally {
        restartingRooms.delete(roomId);
      }
    });

    socket.on("quickmatch:join", (payload: { preference?: unknown }) => {
      const s = requireAuth();
      if (!s) return;
      const preference = normalizeQuickMatchPreference(payload?.preference);
      quickMatchSerial = quickMatchSerial
        .then(() => runQuickMatch(s.userId, preference))
        .catch((err) => {
          console.error("[quickmatch] join failed", err);
          emitToUser(s.userId, "quickmatch:error", {
            error: "Could not join Quick Start queue. Please try again.",
          });
        });
    });

    socket.on("quickmatch:cancel", () => {
      const s = requireAuth();
      if (!s) return;
      quickMatchSerial = quickMatchSerial
        .then(() => {
          removeFromQuickMatchQueue(s.userId);
        })
        .catch(() => {});
    });

    socket.on("quickmatch:sync", () => {
      const s = requireAuth();
      if (!s) return;
      socket.emit("quickmatch:lobby", { waitingCount: quickMatchQueue.size });
      emitQuickMatchStatus(s.userId);
    });

    socket.on("disconnect", () => {
      const s = sockets.get(socket.id);
      sockets.delete(socket.id);
      if (s && s.authed && s.userId) {
        const set = userSockets.get(s.userId);
        if (set) {
          set.delete(socket.id);
          if (set.size === 0) userSockets.delete(s.userId);
        }
        if (s.roomId) {
          // Don't erase the live status cache unless every socket the user
          // owns is gone; a parallel tab or a freshly reconnected socket
          // that hasn't emitted game:status yet otherwise leaves a
          // "loading…" gap on every other captain's roster.
          forgetStatusIfLastSocket(s.roomId, s.userId);
          io.to(`room:${s.roomId}`).emit("room:system", {
            roomId: s.roomId,
            content: `${s.user.displayName} has gone ashore`,
          });
          emitRoomMembers(s.roomId);
          // Only once their last socket is gone. A refresh or a second tab
          // closing shouldn't start the clock on losing their seat.
          if (!set || set.size === 0)
            scheduleDeparture(s.roomId, s.userId, s.user.displayName);
        }
        if (!userSockets.get(s.userId)?.size) {
          removeFromQuickMatchQueue(s.userId);
        }
        broadcastPresence();
      }
    });

    socket.on("error", (err) => {
      console.error("[realtime] socket error", socket.id, err);
    });
  });

  // ========== Moderation ==========
  // The one thing the admin console needs from this file: a way to reach a
  // captain who is connected right now. The database side of a ban or a
  // deletion is already done by the time this runs (sessions revoked,
  // seats given up, see src/lib/admin/actions.ts), so this only has to
  // deal with what lives in memory: their sockets, their cached status,
  // any offer or request they left on a board, and the rooms that need
  // telling. Each socket is told why before it is dropped, so the
  // captain's own screen can explain itself instead of just going dark.
  function ejectUser(userId: string, notice: string) {
    removeFromQuickMatchQueue(userId);
    const rooms = new Set<string>();
    for (const sid of Array.from(userSockets.get(userId) ?? [])) {
      const s = sockets.get(sid);
      const live = io.sockets.sockets.get(sid);
      if (s?.roomId) {
        rooms.add(s.roomId);
        live?.leave(`room:${s.roomId}`);
        // Cleared before the disconnect below fires its handler, so that
        // handler treats this as a captain with no seat: no "gone ashore"
        // line, no grace timer for a seat that no longer exists.
        s.roomId = null;
      }
      live?.emit("auth:revoked", { reason: notice });
      live?.disconnect(true);
    }
    // A pending grace timer belongs to a seat that was just given up.
    const suffix = `:${userId}`;
    for (const key of Array.from(departureTimers.keys())) {
      if (!key.endsWith(suffix)) continue;
      const roomId = key.slice(0, -suffix.length);
      rooms.add(roomId);
      cancelDeparture(roomId, userId);
    }
    for (const roomId of rooms) {
      forgetStatus(roomId, userId);
      removeUserBarterOffers(roomId, userId);
      removeUserAidRequest(roomId, userId);
      io.to(`room:${roomId}`).emit("room:system", { roomId, content: notice });
      emitRoomMembers(roomId);
      // They may have been the last captain still out at sea while everyone
      // else waited at the endgame screen, or the one vote the room was
      // waiting on. Both checks read membership fresh, which no longer
      // includes them.
      void getCheckpoint(roomId).then(async (cp) => {
        await broadcastReadyState(roomId, cp);
        await maybeAdvance(roomId, cp);
        await maybeConcludeVoyage(roomId);
      });
    }
    broadcastPresence();
  }

  registerRealtimeModeration({
    ejectUser,
    onlineUserIds: () => Array.from(userSockets.keys()),
  });

  // ========== Boot time membership reconciliation ==========
  // Every map above (sockets, userSockets, departureTimers, roomCheckpoints,
  // roomStatuses) starts this function call empty on every process boot,
  // but Room/RoomMember in the database persist across it. Without this, a
  // captain who was seated in a room the moment the process went down (a
  // dev hot reload, a Railway redeploy, a crash) keeps that seat forever:
  // there is no live socket left to ever fire the "disconnect" event that
  // would normally arm their departure grace timer, so activeRosterSet()
  // (what the ready check protocol waits on) requires a ready signal from
  // them that can now never arrive, and the whole room is stuck on
  // whatever checkpoint it was at, permanently, for everyone left in it.
  // It also never empties out and deletes itself, which is the main reason
  // disposable rooms from past sessions pile up indefinitely.
  //
  // The fix mirrors the disconnect grace period below exactly: arm the
  // same departure timer for every current member of every room as soon
  // as the process comes up, instead of only when a live socket reports
  // going away. A captain whose browser tab is still genuinely open
  // reconnects within a couple of seconds (the client authenticates again and
  // emits "room:join" again automatically, see the `authed` effect in
  // GameRoom.tsx), which cancels this the same way an ordinary
  // reconnect after a blip already does. Anyone who doesn't reconnect
  // within the window is exactly as gone as a normal disconnect would
  // make them, and is reaped the same way.
  async function reconcileMembershipAfterBoot() {
    const members = await db.roomMember.findMany({
      select: {
        roomId: true,
        userId: true,
        user: { select: { displayName: true } },
      },
    });
    for (const m of members) {
      scheduleDeparture(m.roomId, m.userId, m.user.displayName);
    }
  }
  reconcileMembershipAfterBoot().catch((err) => {
    console.error("[realtime] boot reconciliation failed", err);
  });

  return io;
}
