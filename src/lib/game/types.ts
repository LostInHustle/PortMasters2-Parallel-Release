// =====================================================================
// PortMasters 2 Parallel Release: game state types
// =====================================================================
import {
  ITEMS,
  STARTING_STOCK,
  WORKER_TYPE_IDS,
  type Boon,
  type Module,
  type WorkerTypeId,
} from "./constants";
import {
  DEFAULT_DIFFICULTY,
  difficultyConfig,
  type Difficulty,
} from "./difficulty";

type Phase =
  | 0 // welcome
  | 1 // port purchase
  | 2 // trade orders
  | 3 // maintenance / settlement
  | 4 // shipyard
  | 5 // boon drafting
  | "barter"
  | "worker_mgmt"
  | "module_draft"
  | "module_swap"
  | "bankruptcy"
  | "endgame";

type ResourceRef = {
  type: string;
  required?: number;
  quantity?: number;
  price?: number;
  materialCost?: number;
  materialDetails?: string;
};

export type ResourceCard = {
  id: number;
  port: string;
  resources: ResourceRef[];
  totalCost: number;
  isProductCard: boolean;
};

export type OrderCard = {
  id: number;
  demandPort: string;
  resources: ResourceRef[];
  reward: number;
  totalItems: number;
  isProductOrder: boolean;
  // Set only on the extra order a captain conjures with Broker's Favor (see
  // callBrokersFavor in engine.ts). completeOrder reads it to take the
  // Broker's commission off this order's reward; every other order leaves it
  // undefined and is unaffected.
  isBrokerFavor?: boolean;
  // Set only on the Emperor's scheduled commission (see the mandate injection
  // in startPhase2 and MANDATE_TEMPLATES in ./difficulty). Purely a marker for
  // the trade board's styling; the order settles like any other, except that it
  // carries isProductOrder: false so no VAT is charged on an imperial levy.
  isMandate?: boolean;
};

export type IntelItem = {
  item: string;
  port: string;
  // The id of the one Phase 2 order this rumor overwrote in startPhase2.
  // It stays undefined until that phase deals its board, and the trade
  // manifest reads it to badge only that exact card.
  orderId?: number;
};

export type Worker = {
  task: string | null;
  progress: number;
  producedCount: number;
  isSkilled: boolean;
};

// A loan between two captains. The same shape is used on both sides: the
// borrower's `debts` list and the lender's `loansGiven` list each hold one
// of these per outstanding loan, kept in sync through the aid:* socket
// events (see src/lib/useAid.ts) rather than any shared server record,
// the same trust model bartering already uses for cross player state.
type Loan = {
  id: string;
  counterpartyId: string;
  counterpartyName: string;
  amount: number;
  roundBorrowed: number;
};

export type GameState = {
  inventory: Record<string, number>;
  money: number;
  score: number;
  currentRound: number;
  maxRounds: number;
  // The room's difficulty tier (see src/lib/game/difficulty.ts), stamped onto
  // this state when the voyage is created and refreshed from the room on every
  // load, so the engine derives voyage length, market breadth, and raid odds
  // from a single room wide source. Every captain in a room carries their own
  // copy of the same room value, which is what keeps their conclusion aligned.
  difficulty: Difficulty;
  // The room's voyage epoch (see Room.voyageEpoch in prisma/schema.prisma),
  // stamped onto this state when the voyage is created and folded into the
  // deterministic seed so a restart (which bumps the epoch) rerolls every
  // captain's market, orders, and Broker intel into a brand new voyage.
  voyageEpoch: number;
  totalRevenue: number;
  totalCosts: number;
  materialCosts: number;
  workerWages: number;
  maintenanceCosts: number;
  vatPaid: number;
  incomeTaxPaid: number;
  roundRevenue: number;
  roundCosts: number;
  // Every artisan the captain employs, keyed by type (see WORKER_TYPES in
  // ./constants). One record rather than a field per type, so a charter that
  // brings new artisans needs no new state field and no new migration: the
  // roster normalizer below fills in whatever key a save predates. This
  // replaced the three separate weavers / masterWeavers / sachetMakers arrays.
  workers: Record<WorkerTypeId, Worker[]>;
  fixedCost: number;
  shipLevel: number;
  shipUpgradeCost: number[];
  shipUpgradePenalty: number;
  maintenancePenalty: number;
  phase: Phase;
  resourceCards: ResourceCard[];
  customerCards: OrderCard[];
  purchasedCards: number[];
  completedOrders: number[];
  purchaseCount: number;
  orderCount: number;
  // Reputation already earned this voyage from lending and backing, kept
  // so both can share one ceiling (see HELPER_REPUTATION_VOYAGE_CAP).
  helperReputationEarned: number;
  // [MANIFEST 02: Word on the Docks] Trade orders completed across the whole
  // voyage, never reset per round the way orderCount is, only by a fresh
  // voyage (createInitialGameState). completeOrder increments this alongside
  // orderCount; it's what the milestone race below actually watches.
  totalOrdersCompleted: number;
  // [MANIFEST 02: Word on the Docks] Set once, by completeOrder, the instant
  // totalOrdersCompleted crosses WORD_ON_THE_DOCKS_THRESHOLD, since the pure
  // engine has no way to call socket.emit itself. GameRoom.tsx relays it as
  // a docks:claim report and clears it, the same convention
  // _pendingDebtSettlements/_draftChoices/_newModule already use for an
  // engine function that needs the React layer to act on its behalf.
  _pendingDocksClaim?: { total: number };
  gameOver: boolean;
  modifierFlags: Record<string, number>;
  phase2DemandTags: string[];
  revealedIntel: IntelItem[];
  intelCost: number;
  // [MANIFEST 01: The Harbor Pulse] A per resource price nudge for this
  // round's Phase 1, keyed by every raw good the tier has unlocked, derived
  // room wide from what the whole harbor bought last round (see
  // computeHarborPulse in src/lib/game/harborPulse.ts) and delivered on the
  // same phase:advance broadcast that already carries every captain into
  // Phase 1 together. Read by genResourceCard in engine.ts as one more
  // multiplier alongside Boons and modules; never persisted beyond the round
  // it was delivered for, and empty on round 1 since there is no prior round
  // to react to. A captain who buys nothing still reports zeros for every
  // unlocked good, and those zeros count toward the room wide total exactly
  // like every other captain's.
  harborPulse: Record<string, number>;
  // [MANIFEST 03: Tidewatch Alerts] Flips true, once, the moment the whole
  // room's combined Reputation crosses TIDEWATCH_SURGE_THRESHOLD (see the
  // game:status handler in src/server/realtime.ts, which is where every
  // captain's Reputation is already visible). Read by startPhase1 to add one
  // extra card to this captain's board from the next round onward; never
  // flips back, and never touches maxRounds, difficulty, or which tier's
  // content is visible, all of which stay the host's own choice.
  tidewatchSurge: boolean;
  // The captain's persistent Renown level (see src/lib/game/legacy.ts),
  // copied onto the voyage state so the engine can gate Renown locked skills
  // like Broker's Favor without reaching back into account data. Personal to
  // each captain, exactly like money, so it never touches the shared room
  // seed. Refreshed from the captain's legacy on every load / restart.
  renownLevel: number;
  // Broker's Favor is a once per voyage skill (unlocks at Renown Level 5, see
  // BROKERS_FAVOR_UNLOCK_LEVEL). Flipped true the moment it is used and reset
  // only by starting a fresh voyage (createInitialGameState / restartGame),
  // never in endRound, which is what keeps it to one use per game rather than
  // one per round.
  brokersFavorUsed: boolean;
  equippedModules: Module[];
  // Each round's boon and module draft pools, fixed once rolled (see
  // startBoonDrafting / startModuleDrafting in engine.ts) so reopening the
  // draft screen, backing out, or reloading the page never rerolls them.
  // The only way to get a new pool mid round is the corresponding swap
  // action below, each capped at one use per round.
  boonChoices: Boon[];
  boonSwapUsed: boolean;
  _draftChoices?: Module[];
  moduleSwapUsed: boolean;
  _newModule?: Module;
  // Reset every round in startBoonDrafting, same as boonSwapUsed/
  // moduleSwapUsed above. Resolved once per round, in Phase 3, before the
  // wages and maintenance settlement: either a 20% chance of losing every
  // Gold on hand, or a guaranteed safe escort for 10% of it.
  pirateAttackResolved: boolean;
  escortHired: boolean;
  // Set when a corrupt broker leaked this captain's position (Monsoon only,
  // see purchaseIntel). The rumor itself is always delivered and always true;
  // the leak only raises this round's raid chance, once, and is announced in
  // the log rather than hidden. Reset every round in startBoonDrafting.
  brokerTippedPirates: boolean;
  // Loans currently owed to other captains (debts) and by other captains
  // to this one (loansGiven). Settled voluntarily at any time, or forced
  // at the end of the final round (see settleOutstandingDebts in engine/aid.ts).
  debts: Loan[];
  loansGiven: Loan[];
  // Set only by settleOutstandingDebts, when a forced repayment at the end
  // of the final round still couldn't fully cover what was owed. Drives the
  // endgame screen's outcome instead of the normal merchant rank.
  defaultedDebt: boolean;
  // Transient: a signal for the React layer to relay over the aid:repay
  // socket event and then clear, since the pure engine functions that
  // populate it (settleOutstandingDebts) have no way to call socket.emit
  // themselves. Same convention as _draftChoices/_newModule above.
  _pendingDebtSettlements?: {
    lenderId: string;
    lenderName: string;
    amount: number;
    debtId: string;
  }[];
};

// The hold every voyage starts with: a key for every good in the catalogue,
// carrying the founding stock where there is any and zero otherwise. Built
// rather than hand written, because a hand written literal is what let charter
// goods start life absent, and an absent key is what turned a purchase into
// NaN (see normalizeInventory below and addOwnedAmount in ./engine).
function initialInventory(): Record<string, number> {
  const inv: Record<string, number> = {};
  for (const item of ITEMS) inv[item] = STARTING_STOCK[item] ?? 0;
  return inv;
}

// Repairs a hold read back from a save. Guarantees a key for every catalogued
// good, and coerces anything non numeric to zero: a hold damaged before the
// catalogue existed stored NaN, which JSON writes as null and which would
// otherwise stay poisoned for the life of the account. Unknown but valid
// entries are preserved rather than dropped, so a good retired from the
// catalogue never silently deletes a captain's cargo.
export function normalizeInventory(raw: unknown): Record<string, number> {
  const src = (raw ?? {}) as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const item of ITEMS) {
    const v = src[item];
    out[item] = typeof v === "number" && Number.isFinite(v) ? v : 0;
  }
  for (const [key, v] of Object.entries(src)) {
    if (key in out) continue;
    if (typeof v === "number" && Number.isFinite(v)) out[key] = v;
  }
  return out;
}

function emptyWorkerRoster(): Record<WorkerTypeId, Worker[]> {
  return Object.fromEntries(
    WORKER_TYPE_IDS.map((id) => [id, [] as Worker[]]),
  ) as unknown as Record<WorkerTypeId, Worker[]>;
}

// Accepts whatever a save actually holds and returns a complete roster: any
// artisan type the save predates comes back empty rather than undefined, and a
// save written before the roster existed is read from the three separate
// arrays it used to carry. Deliberately tolerant, since this runs on every
// load and a malformed roster should cost a captain their artisans, not their
// whole voyage.
export function normalizeWorkerRoster(
  raw: unknown,
  legacy?: {
    weavers?: Worker[];
    masterWeavers?: Worker[];
    sachetMakers?: Worker[];
  },
): Record<WorkerTypeId, Worker[]> {
  const roster = emptyWorkerRoster();
  const src = (raw ?? {}) as Partial<Record<string, Worker[]>>;
  for (const id of WORKER_TYPE_IDS) {
    if (Array.isArray(src[id])) roster[id] = src[id] as Worker[];
  }
  if (legacy) {
    if (!Array.isArray(src.weaver) && Array.isArray(legacy.weavers))
      roster.weaver = legacy.weavers;
    if (!Array.isArray(src.master) && Array.isArray(legacy.masterWeavers))
      roster.master = legacy.masterWeavers;
    if (!Array.isArray(src.sachet_maker) && Array.isArray(legacy.sachetMakers))
      roster.sachet_maker = legacy.sachetMakers;
  }
  return roster;
}

export type GameContext = {
  // Per captain deterministic seed identity, "roomId:userId" (see
  // src/lib/useGameSession.ts). Combined with the per voyage epoch on
  // GameState, this gives every captain their own market, orders, and Broker
  // intel, reproducible on reload but different from every other captain and
  // rerolled whenever the host restarts the voyage.
  seedBase: string;
};

// startingGoldBonus comes from the captain's persistent Renown level (see
// src/lib/game/legacy.ts and useGameSession.ts's START_FRESH handling)
// so a captain with a long track record starts every fresh voyage a
// little ahead, never behind. Defaults to 0 for any caller that doesn't
// know the captain's Renown yet, so every existing call site keeps
// working unchanged.
// renownLevel defaults to 1 (Broker's Favor locked) for any caller that
// doesn't know the captain's Renown yet, mirroring startingGoldBonus above,
// so every existing call site keeps working unchanged.
// voyageEpoch defaults to 0 (the room's first voyage) for the same reason;
// callers that know the room's current epoch pass it so a fresh voyage is
// seeded distinctly from the ones before it.
// difficulty defaults to the entry tier (see DEFAULT_DIFFICULTY) so any caller
// that doesn't yet know the room's tier still produces a valid state; callers
// that know it pass it so maxRounds, starting Gold, and maintenance all follow
// the room's chosen tier.
export function createInitialGameState(
  startingGoldBonus: number = 0,
  renownLevel: number = 1,
  voyageEpoch: number = 0,
  difficulty: Difficulty = DEFAULT_DIFFICULTY,
): GameState {
  const cfg = difficultyConfig(difficulty);
  return {
    inventory: initialInventory(),
    money: cfg.startingGold + startingGoldBonus,
    difficulty,
    renownLevel,
    brokersFavorUsed: false,
    voyageEpoch,
    score: 0,
    currentRound: 1,
    maxRounds: cfg.rounds,
    totalRevenue: 0,
    totalCosts: 0,
    materialCosts: 0,
    workerWages: 0,
    maintenanceCosts: 0,
    vatPaid: 0,
    incomeTaxPaid: 0,
    roundRevenue: 0,
    roundCosts: 0,
    workers: emptyWorkerRoster(),
    fixedCost: cfg.maintenance,
    shipLevel: 0,
    shipUpgradeCost: [15, 25, 40],
    shipUpgradePenalty: 0,
    maintenancePenalty: 0,
    phase: 0,
    resourceCards: [],
    customerCards: [],
    purchasedCards: [],
    completedOrders: [],
    purchaseCount: 0,
    orderCount: 0,
    helperReputationEarned: 0,
    totalOrdersCompleted: 0,
    gameOver: false,
    modifierFlags: {},
    phase2DemandTags: [],
    revealedIntel: [],
    intelCost: 5,
    harborPulse: {},
    tidewatchSurge: false,
    equippedModules: [],
    boonChoices: [],
    boonSwapUsed: false,
    moduleSwapUsed: false,
    pirateAttackResolved: false,
    escortHired: false,
    brokerTippedPirates: false,
    debts: [],
    loansGiven: [],
    defaultedDebt: false,
    // Explicitly undefined, not simply omitted: restartGame resets a voyage
    // via Object.assign(state, fresh), which only overwrites keys fresh
    // actually has. An omitted key isn't one of those, so a transient
    // signal left set from the voyage just abandoned (mid module draft,
    // say) would otherwise survive the restart untouched and misread by
    // the new voyage (startModuleDrafting treats a defined
    // _draftChoices as "already rolled" and skips rolling a fresh pool).
    _pendingDocksClaim: undefined,
    _draftChoices: undefined,
    _newModule: undefined,
    _pendingDebtSettlements: undefined,
  };
}
