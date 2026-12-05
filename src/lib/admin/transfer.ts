// =====================================================================
// PortMasters 2 Parallel Release: admin user export & import schema
// Pure validation and serialization (no database or Next imports), so
// both the API routes, the browser import dialog, and the admin unit
// tests share the exact same strict contract.
//
// Exports include credentials (passwordHash), profile fields, role,
// ban state, CaptainLegacy progression (renownLevel + milestones, with
// renownXP omitted), and earned meritIds. On import, any malformed
// envelope, invalid field, duplicate username, or role/ban conflict is
// rejected up front before any database write runs, and renownXP is
// always derived from renownLevel rather than trusted from input.
// =====================================================================
import { z } from "zod";
import { BAN_REASON_MAX_LENGTH, normalizeRole, type Role } from "./rules";
import { MERITS, type MeritId } from "../game/merits";
import { parseStatsByDifficulty, type StatsByDifficulty } from "../game/legacy";
import { hueFromString } from "../publicUser";

export const USER_EXPORT_VERSION = 1 as const;
export const MAX_IMPORT_USERS = 2000;

export const USERNAME_REGEX = /^[a-zA-Z0-9_]+$/;
export const PASSWORD_HASH_REGEX = /^[0-9a-f]{32}:[0-9a-f]{128}$/i;

const VALID_MERIT_IDS = MERITS.map((m) => m.id) as [MeritId, ...MeritId[]];
const CHECK_IN_CYCLE_LENGTH = 7;

export type ExportedUserRecord = {
  username: string;
  displayName: string;
  passwordHash: string;
  avatarHue: number;
  role: Role;
  bannedAt: string | null;
  banReason: string | null;
  createdAt: string;
  renownLevel: number;
  voyagesCompleted: number;
  seaMasterCrowns: number;
  bestScore: number;
  consecutiveSolventVoyages: number;
  statsByDifficulty: StatsByDifficulty;
  checkInCount: number;
  lastCheckInDate: string | null;
  meritIds: MeritId[];
};

export type UserDataExport = {
  version: typeof USER_EXPORT_VERSION;
  exportedAt: string;
  users: ExportedUserRecord[];
};

export type NormalizedImportUser = {
  username: string;
  displayName: string;
  passwordHash?: string;
  password?: string;
  avatarHue?: number;
  role?: Role;
  bannedAt?: string | null;
  banReason?: string | null;
  createdAt?: string;
  renownLevel: number;
  voyagesCompleted?: number;
  seaMasterCrowns?: number;
  bestScore?: number;
  consecutiveSolventVoyages?: number;
  statsByDifficulty?: StatsByDifficulty;
  checkInCount?: number;
  lastCheckInDate?: string | null;
  meritIds?: MeritId[];
};

const DifficultyStatsSchema = z.strictObject({
  crowns: z.number().int().min(0),
  bestScore: z.number().int(),
});

const ImportUserSchema = z
  .strictObject({
    username: z
      .string()
      .min(3, "Username must be at least 3 characters")
      .max(20, "Username must be at most 20 characters")
      .regex(
        USERNAME_REGEX,
        "Username may only contain letters, numbers, and underscores",
      ),
    displayName: z
      .string()
      .trim()
      .min(1, "Display name cannot be empty")
      .max(24, "Display name must be at most 24 characters"),
    passwordHash: z
      .string()
      .regex(
        PASSWORD_HASH_REGEX,
        "Invalid passwordHash format (expected 32-hex salt : 128-hex hash)",
      )
      .optional(),
    password: z
      .string()
      .min(6, "Password must be at least 6 characters")
      .max(72, "Password must be at most 72 characters")
      .optional(),
    avatarHue: z.number().int().min(0).max(359).optional(),
    role: z.enum(["player", "moderator", "admin"]).optional(),
    bannedAt: z.iso.datetime({ offset: true }).nullable().optional(),
    banReason: z.string().max(BAN_REASON_MAX_LENGTH).nullable().optional(),
    createdAt: z.iso.datetime({ offset: true }).optional(),
    renownLevel: z
      .number()
      .int("renownLevel must be a whole number")
      .min(1, "renownLevel must be at least 1")
      .max(1000, "renownLevel must be at most 1000"),
    // Experience is intentionally ignored on export and import; if an external
    // payload still happens to carry it, ignore it instead of failing .strict().
    renownXP: z.unknown().optional(),
    voyagesCompleted: z.number().int().min(0).optional(),
    seaMasterCrowns: z.number().int().min(0).optional(),
    bestScore: z.number().int().optional(),
    consecutiveSolventVoyages: z.number().int().min(0).optional(),
    statsByDifficulty: z
      .record(z.string().min(1).max(32), DifficultyStatsSchema)
      .optional(),
    checkInCount: z
      .number()
      .int()
      .min(0)
      .max(CHECK_IN_CYCLE_LENGTH - 1)
      .optional(),
    lastCheckInDate: z.iso.date().nullable().optional(),
    meritIds: z.array(z.enum(VALID_MERIT_IDS)).optional(),
  })
  .superRefine((u, ctx) => {
    const hasHash = u.passwordHash !== undefined;
    const hasPlain = u.password !== undefined;
    if (!hasHash && !hasPlain) {
      ctx.addIssue({
        code: "custom",
        path: ["passwordHash"],
        message: "Each user must include either passwordHash or password.",
      });
    } else if (hasHash && hasPlain) {
      ctx.addIssue({
        code: "custom",
        path: ["password"],
        message: "Provide either passwordHash or password, not both.",
      });
    }

    if (u.role && u.role !== "player" && u.bannedAt) {
      ctx.addIssue({
        code: "custom",
        path: ["bannedAt"],
        message: "A banned account cannot hold a staff role.",
      });
    }

    const normalizedReason =
      typeof u.banReason === "string" ? u.banReason.trim() : null;
    if (!u.bannedAt && normalizedReason) {
      ctx.addIssue({
        code: "custom",
        path: ["banReason"],
        message: "banReason cannot be set when bannedAt is null.",
      });
    }
  });

const UserImportEnvelopeSchema = z.strictObject({
  version: z.literal(USER_EXPORT_VERSION, {
    error: `Export format version must be ${USER_EXPORT_VERSION}.`,
  }),
  exportedAt: z.iso.datetime({ offset: true }).optional(),
  users: z
    .array(ImportUserSchema)
    .min(1, "Import file must contain at least one user.")
    .max(
      MAX_IMPORT_USERS,
      `At most ${MAX_IMPORT_USERS} users can be imported at once.`,
    ),
});

export type ImportValidationResult =
  { ok: true; users: NormalizedImportUser[] } | { ok: false; error: string };

function formatIssue(issue: z.core.$ZodIssue): string {
  const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
  return `${path}${issue.message}`;
}

export function validateUserImportPayload(
  raw: unknown,
): ImportValidationResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      error: "Import data must be a JSON object with version and users.",
    };
  }
  const parsed = UserImportEnvelopeSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: first ? formatIssue(first) : "Invalid user import format.",
    };
  }

  const seenUsernames = new Set<string>();
  let adminCount = 0;
  const users: NormalizedImportUser[] = [];

  for (let i = 0; i < parsed.data.users.length; i++) {
    const u = parsed.data.users[i];
    if (seenUsernames.has(u.username)) {
      return {
        ok: false,
        error: `users.${i}.username: Duplicate username '${u.username}' in import data.`,
      };
    }
    seenUsernames.add(u.username);
    if (u.role === "admin") {
      adminCount++;
      if (adminCount > 1) {
        return {
          ok: false,
          error: `users.${i}.role: Import data cannot assign the admin role to more than one user.`,
        };
      }
    }

    const trimmedReason =
      typeof u.banReason === "string"
        ? u.banReason.trim() || null
        : u.banReason;
    users.push({
      username: u.username,
      displayName: u.displayName,
      passwordHash: u.passwordHash,
      password: u.password,
      avatarHue: u.avatarHue,
      role: u.role,
      bannedAt: u.bannedAt,
      banReason: u.bannedAt === null ? null : trimmedReason,
      createdAt: u.createdAt,
      renownLevel: u.renownLevel,
      voyagesCompleted: u.voyagesCompleted,
      seaMasterCrowns: u.seaMasterCrowns,
      bestScore: u.bestScore,
      consecutiveSolventVoyages: u.consecutiveSolventVoyages,
      statsByDifficulty: u.statsByDifficulty,
      checkInCount: u.checkInCount,
      lastCheckInDate: u.lastCheckInDate,
      meritIds: u.meritIds ? [...new Set(u.meritIds)] : undefined,
    });
  }

  return { ok: true, users };
}

export type ExportableUserRow = {
  username: string;
  displayName: string;
  passwordHash: string;
  avatarHue: number;
  role: string;
  bannedAt: Date | null;
  banReason: string | null;
  createdAt: Date;
  legacy: {
    renownLevel: number;
    voyagesCompleted: number;
    seaMasterCrowns: number;
    bestScore: number;
    consecutiveSolventVoyages: number;
    statsByDifficulty: string;
    checkInCount: number;
    lastCheckInDate: string | null;
  } | null;
  merits: { meritId: string }[];
};

const VALID_MERIT_SET = new Set<string>(VALID_MERIT_IDS);

export function buildExportedUserRecord(
  row: ExportableUserRow,
): ExportedUserRecord {
  const l = row.legacy;
  const meritIds: MeritId[] = [];
  for (const m of row.merits) {
    if (
      VALID_MERIT_SET.has(m.meritId) &&
      !meritIds.includes(m.meritId as MeritId)
    ) {
      meritIds.push(m.meritId as MeritId);
    }
  }
  const checkInCount = l
    ? ((l.checkInCount % CHECK_IN_CYCLE_LENGTH) + CHECK_IN_CYCLE_LENGTH) %
      CHECK_IN_CYCLE_LENGTH
    : 0;
  return {
    username: row.username,
    displayName: row.displayName,
    passwordHash: row.passwordHash,
    avatarHue:
      Number.isInteger(row.avatarHue) &&
      row.avatarHue >= 0 &&
      row.avatarHue <= 359
        ? row.avatarHue
        : hueFromString(row.username),
    role: normalizeRole(row.role),
    bannedAt: row.bannedAt ? row.bannedAt.toISOString() : null,
    banReason: row.bannedAt ? row.banReason : null,
    createdAt: row.createdAt.toISOString(),
    renownLevel: l ? Math.max(1, l.renownLevel) : 1,
    voyagesCompleted: l?.voyagesCompleted ?? 0,
    seaMasterCrowns: l?.seaMasterCrowns ?? 0,
    bestScore: l?.bestScore ?? 0,
    consecutiveSolventVoyages: l?.consecutiveSolventVoyages ?? 0,
    statsByDifficulty: parseStatsByDifficulty(l?.statsByDifficulty),
    checkInCount,
    lastCheckInDate: l?.lastCheckInDate ?? null,
    meritIds,
  };
}
