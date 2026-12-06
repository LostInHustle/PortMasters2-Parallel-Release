// =====================================================================
// PortMasters 2 Parallel Release: REST API helpers (typed fetch wrappers)
// =====================================================================
import type { CaptainLegacySummary } from "@/lib/game/legacy";
import type { CheckInStatus } from "@/lib/game/checkin";
import type { Difficulty } from "@/lib/game/difficulty";
import type { PublicUser } from "@/lib/publicUser";
import type {
  AdminPlayer,
  BulkOutcome,
  ImportUsersOutcome,
  ModerationLogEntry,
} from "@/lib/admin/actions";
import type { UserDataExport } from "@/lib/admin/transfer";
import type { BulkAction, Role } from "@/lib/admin/rules";

export type { PublicUser } from "@/lib/publicUser";

// The signed in captain's own record: what other captains see, plus the
// role only they and the admin console are ever told about.
export type SelfUser = PublicUser & { role: Role };

export type RoomSummary = {
  id: string;
  code: string;
  name: string;
  isPublic: boolean;
  started: boolean;
  difficulty: Difficulty;
  createdAt: string;
  host: PublicUser;
  memberCount: number;
  members: Array<PublicUser & { joinedAt: string }>;
};

export type RoomDetail = RoomSummary & { isMember: boolean };

export type ChatMessage = {
  id: string;
  content: string;
  createdAt: string;
  sender: PublicUser;
  mine?: boolean;
  recipient?: PublicUser;
};

async function jfetch<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      credentials: "include",
      headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
      ...init,
    });
  } catch {
    throw new Error("Cannot reach the server. It may be temporarily offline.");
  }
  const text = await res.text();
  // Parse defensively: a proxy or gateway error can return HTML with a 5xx
  // status, and a JSON.parse throw there would hide that status behind a
  // SyntaxError. An unparsable body simply carries no message.
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const message =
      data && typeof data === "object" && "error" in data
        ? (data as { error?: unknown }).error
        : null;
    throw new Error(
      typeof message === "string" && message
        ? message
        : `Server error (${res.status}). Please try again later.`,
    );
  }
  return data as T;
}

function post<T>(url: string, body?: unknown): Promise<T> {
  return jfetch<T>(url, {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export const api = {
  // Auth
  me: () => jfetch<{ user: SelfUser | null }>("/api/auth/me"),
  register: (body: {
    username: string;
    password: string;
    displayName?: string;
  }) => post<{ user: SelfUser; expiresAt: string }>("/api/auth/register", body),
  login: (body: { username: string; password: string }) =>
    post<{ user: SelfUser; expiresAt: string }>("/api/auth/login", body),
  logout: () => post<{ ok: true }>("/api/auth/logout"),

  // Rooms
  listRooms: () => jfetch<{ rooms: RoomSummary[] }>("/api/rooms"),
  createRoom: (body: {
    name: string;
    isPublic?: boolean;
    difficulty?: Difficulty;
  }) => post<{ room: RoomSummary }>("/api/rooms", body),
  getRoom: (id: string) =>
    jfetch<{ room: RoomDetail; messages: ChatMessage[] }>(`/api/rooms/${id}`),
  // The room this captain is still seated in, or null. Used on page load to
  // put a captain who merely reloaded back aboard instead of stranding them
  // in the Lobby while the harbor waits on their ready vote; see
  // src/app/api/rooms/active/route.ts for why membership, not client state,
  // is the thing asked.
  getActiveRoom: () => jfetch<{ room: RoomDetail | null }>("/api/rooms/active"),
  joinRoomById: (id: string) =>
    post<{ room: RoomSummary }>(`/api/rooms/${id}/join`),
  joinRoomByCode: (code: string) =>
    post<{ room: RoomSummary }>("/api/rooms/join", { code }),
  leaveRoom: (id: string) => post<{ ok: true }>(`/api/rooms/${id}/leave`),

  // Game state
  getGameState: (roomId: string) =>
    jfetch<{
      state: string | null;
      checkpoint: {
        currentRound: number;
        currentPhase: string;
        voyageEpoch: number;
      } | null;
      difficulty: Difficulty;
    }>(`/api/game/state?roomId=${roomId}`),
  saveGameState: (roomId: string, data: unknown) =>
    jfetch<{ ok: true; updatedAt: string }>("/api/game/state", {
      method: "PUT",
      body: JSON.stringify({ roomId, data }),
    }),

  // Harbor wide lobby chat
  getLobbyChat: () =>
    jfetch<{ messages: ChatMessage[] }>("/api/messages/lobby"),

  // DMs
  getDmHistory: (otherUserId: string) =>
    jfetch<{ other: PublicUser; messages: ChatMessage[] }>(
      `/api/messages/dm/${otherUserId}`,
    ),

  // Captain's Legacy (persistent Renown, across every voyage the account has played).
  // The current user's own legacy also carries their daily check in status.
  getLegacy: () =>
    jfetch<{ legacy: CaptainLegacySummary; checkIn: CheckInStatus }>(
      "/api/legacy",
    ),
  getLegacyFor: (userId: string) =>
    jfetch<{ legacy: CaptainLegacySummary }>(`/api/legacy/${userId}`),
  getLegaciesFor: (userIds: string[]) =>
    post<{ legacies: Record<string, CaptainLegacySummary> }>(
      "/api/legacy/batch",
      { userIds },
    ),

  // Daily check in: claim today's reward. Returns claimed:false (not an
  // error) when today was already claimed, so the caller can just rerender.
  checkIn: () =>
    post<{
      claimed: boolean;
      day?: number;
      xpGained?: number;
      leveledUp?: boolean;
      legacy: CaptainLegacySummary;
      checkIn: CheckInStatus;
    }>("/api/checkin"),

  // Admin console (see src/lib/admin and the README's admin section).
  admin: {
    status: () =>
      jfetch<{ role: Role; configured: boolean; seatTaken: boolean }>(
        "/api/admin/status",
      ),
    claim: (key: string) =>
      post<{ role: "admin" }>("/api/admin/claim", { key }),
    players: (query: string, page: number) =>
      jfetch<{ players: AdminPlayer[]; total: number; page: number }>(
        `/api/admin/players?q=${encodeURIComponent(query)}&page=${page}`,
      ),
    ban: (id: string, reason: string) =>
      post<{ ok: true }>(`/api/admin/players/${id}/ban`, { reason }),
    unban: (id: string) => post<{ ok: true }>(`/api/admin/players/${id}/unban`),
    setRole: (id: string, role: "moderator" | "player") =>
      post<{ ok: true }>(`/api/admin/players/${id}/role`, { role }),
    remove: (id: string) =>
      jfetch<{ ok: true }>(`/api/admin/players/${id}`, { method: "DELETE" }),
    bulk: (action: BulkAction, ids: string[], reason?: string) =>
      post<BulkOutcome>("/api/admin/players/bulk", { action, ids, reason }),
    log: () => jfetch<{ entries: ModerationLogEntry[] }>("/api/admin/log"),
    clearLog: () =>
      jfetch<{ removed: number }>("/api/admin/log", { method: "DELETE" }),
    exportUsers: () => jfetch<UserDataExport>("/api/admin/users/export"),
    importUsers: (payload: unknown) =>
      post<ImportUsersOutcome>("/api/admin/users/import", payload),
  },
};
