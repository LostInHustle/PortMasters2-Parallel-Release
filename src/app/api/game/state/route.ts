// GET /api/game/state?roomId=...: load my saved game state for a room
// PUT /api/game/state: save my game state for a room
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/apiAuth";
import {
  checkSave,
  describeFindings,
  snapshotFromSave,
} from "@/lib/game/integrity";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const roomId = req.nextUrl.searchParams.get("roomId");
  if (!roomId) return NextResponse.json({ state: null });

  const state = await db.gameState.findUnique({
    where: { userId_roomId: { userId: user.id, roomId } },
  });

  // Always load the room's difficulty so the client can seed a fresh voyage on
  // the right tier and refresh a restored one from the room. The room is the
  // single source of truth for difficulty (a save can predate a restart that
  // changed it), the same reason renownLevel is refreshed on load.
  // A brand new captain (no save yet) should also drop into the voyage at
  // wherever the room currently is, not back at round 1. The room's
  // checkpoint is what the synchronized ready check (src/server/realtime.ts)
  // keeps everyone else lined up against.
  const room = await db.room.findUnique({
    where: { id: roomId },
    select: {
      currentRound: true,
      currentPhase: true,
      voyageEpoch: true,
      difficulty: true,
    },
  });
  const difficulty = room?.difficulty ?? "fair_winds";
  const checkpoint =
    !state && room
      ? {
          currentRound: room.currentRound,
          currentPhase: room.currentPhase,
          voyageEpoch: room.voyageEpoch,
        }
      : null;

  return NextResponse.json({
    state: state?.data ?? null,
    checkpoint,
    difficulty,
  });
}

const SaveSchema = z.object({
  roomId: z.string().min(1),
  data: z.record(z.string(), z.any()),
});

export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = SaveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }
  const { roomId, data } = parsed.data;

  // Must be a member of the room to save state there.
  const member = await db.roomMember.findUnique({
    where: { userId_roomId: { userId: user.id, roomId } },
  });
  if (!member)
    return NextResponse.json(
      { error: "Not a member of that room" },
      { status: 403 },
    );

  // A captain whose initial load failed or timed out starts from a blank round
  // 1 phase 0 game and autosaves it. Without this check that fallback would
  // overwrite a voyage already underway, which is data loss on a transient
  // network error. A genuine restart is unaffected: it bumps voyageEpoch, so
  // its blank start is a newer voyage, not a stale fallback. Only the blank
  // start of the same voyage is refused. A save that is merely one phase
  // behind is still accepted, since two open tabs can legitimately race there.
  const incoming = data as {
    currentRound?: unknown;
    phase?: unknown;
    voyageEpoch?: unknown;
  };
  if (incoming.currentRound === 1 && incoming.phase === 0) {
    const existing = await db.gameState.findUnique({
      where: { userId_roomId: { userId: user.id, roomId } },
      select: { data: true },
    });
    if (existing) {
      type ExistingSave = {
        currentRound?: unknown;
        phase?: unknown;
        voyageEpoch?: unknown;
      };
      let existingSave: ExistingSave | null = null;
      try {
        existingSave = JSON.parse(existing.data) as ExistingSave;
      } catch {
        existingSave = null;
      }
      const incomingEpoch =
        typeof incoming.voyageEpoch === "number" ? incoming.voyageEpoch : 0;
      const existingEpoch =
        existingSave && typeof existingSave.voyageEpoch === "number"
          ? existingSave.voyageEpoch
          : 0;
      const progressed =
        !!existingSave &&
        (existingSave.currentRound !== 1 || existingSave.phase !== 0);
      if (progressed && incomingEpoch <= existingEpoch) {
        return NextResponse.json(
          { error: "A newer save for this voyage already exists." },
          { status: 409 },
        );
      }
    }
  }

  // [MANIFEST 13: Ledger Integrity Pass] The content check on an endpoint that
  // otherwise writes whatever arrives. The save is still accepted either
  // way: a captain mid voyage must never lose their game to a false
  // positive, and the ceiling in integrity.ts is set from the theoretical
  // maximum precisely so it cannot produce one. What an implausible save
  // does earn is a permanent mark on the row, so the account level features
  // that later read standings can decline to trust it.
  //
  // Judged against the room's own currentRound rather than anything in the
  // payload. That is the one number here the client cannot forge: the
  // synchronized ready check in src/server/realtime.ts owns it.
  const room = await db.room.findUnique({
    where: { id: roomId },
    select: { currentRound: true },
  });
  const snapshot = snapshotFromSave(data);
  const verdict = snapshot
    ? checkSave(snapshot, room?.currentRound ?? 1)
    : { plausible: true, severity: "ok" as const, findings: [] };

  const json = JSON.stringify(data);
  // Only ever set the mark, never clear it. A save that was implausible once
  // stays flagged even if every later save looks ordinary, since the point
  // is that this account claimed it at all. The severity rides alongside so
  // the voyage conclusion can act on an impossible one without having to
  // read the note (see maybeConcludeVoyage in src/server/realtime.ts).
  const flag = verdict.plausible
    ? {}
    : {
        integritySeverity: verdict.severity,
        integrityNote: describeFindings(verdict.findings),
      };

  if (!verdict.plausible) {
    console.warn(
      `[integrity] ${verdict.severity} save user=${user.id} room=${roomId} ${describeFindings(verdict.findings)}`,
    );
  }

  const record = await db.gameState.upsert({
    where: { userId_roomId: { userId: user.id, roomId } },
    create: { userId: user.id, roomId, data: json, ...flag },
    update: { data: json, ...flag },
  });

  // Deliberately unchanged in shape. A tampering client learns nothing about
  // whether it tripped the guard, and an honest one has nothing to act on.
  return NextResponse.json({ ok: true, updatedAt: record.updatedAt });
}
