// =====================================================================
// The voyage's spine: what happens at the end of a round, how the phases
// chain into one another, and how a voyage begins, concludes and restarts.
//
// Everything here is orchestration. Each function's job is to call into
// the subsystems in the right order and move state.phase along, which is
// why this module imports from nearly every sibling and none of them
// import back. That one way flow is deliberate: the subsystems stay
// independently testable, and the sequencing lives in exactly one place.
//
// nextPhase and snapToCheckpoint are the two dispatch tables. The first
// advances a captain one step from wherever they are; the second drops a
// captain straight onto a given round and phase, which is what lets
// someone joining a room mid voyage land where everyone else already is
// rather than back at round 1.
// =====================================================================
import { APP_NAME, MERCHANT_RATINGS, type MerchantRating } from "../constants";
import { DEFAULT_DIFFICULTY, type Difficulty } from "../difficulty";
import {
  createInitialGameState,
  type GameContext,
  type GameState,
} from "../types";
import { settleOutstandingDebts } from "./aid";
import { completeBarterPhase } from "./barter";
import { startBoonDrafting } from "./boons";
import { completePhase1, startPhase1 } from "./market";
import { startPhase2 } from "./orders";
import { resolvePirateAttack } from "./pirates";
import { calcIncomeTax, calcIncomeTaxRate } from "./pricing";
import { payMaintenance, payWages, processProduction } from "./workers";

function endRound(state: GameState, logs: string[]) {
  logs.push(`\n📊=== Round ${state.currentRound} Settlement ===`);
  logs.push(`💰 Revenue this round: ${state.roundRevenue} Gold`);
  const totalCost =
    state.roundCosts + state.maintenanceCosts + state.workerWages;
  logs.push(`💸 Total Cost this round: ${totalCost} Gold`);
  logs.push(`   🔧 Maintenance: ${state.maintenanceCosts} Gold`);
  logs.push(`   📦 Materials: ${state.materialCosts} Gold`);
  logs.push(`   👥 Wages: ${state.workerWages} Gold`);
  const preTax = state.roundRevenue - totalCost;
  logs.push(`📈 Pre tax Profit: ${preTax} Gold`);
  const tax = calcIncomeTax(state, preTax);
  if (tax > 0) {
    state.money -= tax;
    state.incomeTaxPaid += tax;
    const rawPct = Math.round(calcIncomeTaxRate(state) * 1000) / 10;
    const rateLabel = Number.isInteger(rawPct)
      ? rawPct.toFixed(0)
      : rawPct.toFixed(1);
    logs.push(`🏛️ Income Tax Paid (${rateLabel}%): ${tax} Gold`);
  } else logs.push("🏛️ No profit, no income tax due");
  if (state.vatPaid > 0)
    logs.push(`🧾 VAT Paid this round: ${state.vatPaid} Gold`);

  state.modifierFlags = {};
  state.phase2DemandTags = [];
  state.revealedIntel = [];
  state.roundRevenue = 0;
  state.roundCosts = 0;
  state.maintenanceCosts = 0;
  state.materialCosts = 0;
  state.workerWages = 0;
  state.currentRound++;
  if (state.currentRound > state.maxRounds) {
    settleOutstandingDebts(state, logs);
    endGame(state, logs);
    return;
  }
  logs.push(`\n🔄=== Preparing for Round ${state.currentRound} ===`);
  state.phase = 0;
  state.purchaseCount = 0;
  state.orderCount = 0;
  state.resourceCards = [];
  state.customerCards = [];
  state.purchasedCards = [];
  state.completedOrders = [];
  startBoonDrafting(state, logs);
}

export function completePhase2(state: GameState, logs: string[]) {
  if (state.orderCount === 0) logs.push("⏭️ Trading skipped");
  else logs.push(`✅ Trading ended, completed ${state.orderCount} trades`);
  startPhase3(state, logs);
}

function startPhase3(state: GameState, logs: string[]) {
  state.phase = 3;
  logs.push("\n👥=== Processing Artisan Production ===");
  processProduction(state, logs);
}

// Moved to ./engine/pirates and reexported so existing imports of
// `@/lib/game/engine` keep working. Imported below as well, since
// nextPhase and snapToCheckpoint still dispatch to resolvePirateAttack.

// Pays wages then maintenance in one confirmed step (the financial aid
// request, if a captain needed one, has already happened by the time this
// is called), bankrupting only if either still can't be covered. Replaces
// the old split where wages were deducted the instant Phase 3 started and
// only maintenance waited for a click, since that split left no room for
// a captain to react before wages alone could force a bankruptcy.
export function finishSettlement(state: GameState, logs: string[]) {
  logs.push("\n💰=== Paying Artisan Wages ===");
  const wageResult = payWages(state, logs);
  if (wageResult === "bankruptcy") {
    state.gameOver = true;
    state.phase = "bankruptcy";
    return;
  }
  logs.push(
    `\n🔧=== Round ${state.currentRound} · Phase 3: Ship Maintenance ===`,
  );
  const maintResult = payMaintenance(state, logs);
  if (maintResult === "bankruptcy") {
    state.gameOver = true;
    state.phase = "bankruptcy";
    return;
  }
  startPhase4(state, logs);
}

function startPhase4(state: GameState, logs: string[]) {
  state.phase = 4;
  logs.push(
    `\n🚢=== Round ${state.currentRound} · Phase 4: Shipyard & Modules ===`,
  );
}

export function skipUpgrade(state: GameState, logs: string[]) {
  logs.push("⏭️ Skipped Shipyard Actions");
  endRound(state, logs);
}

// The single lookup behind both the Endgame log line below and the
// Endgame screen's rating badge (see GamePhasePanel.tsx), so the two
// never drift the way they briefly did before this was pulled out: the
// screen was missing the "defaulted on a loan" case entirely, still
// showing a captain's score tier as if nothing had happened.
// MERCHANT_RATINGS is ordered highest threshold first, so the first
// match scanning down the list is always the correct tier.
export function merchantRatingForScore(score: number): MerchantRating {
  return (
    MERCHANT_RATINGS.find((r) => score >= r.minScore) ??
    MERCHANT_RATINGS[MERCHANT_RATINGS.length - 1]
  );
}

function endGame(state: GameState, logs: string[]) {
  state.gameOver = true;
  state.phase = "endgame";
  logs.push("\n" + "=".repeat(50));
  logs.push(`🎮 ${APP_NAME} · Voyage Complete`);
  logs.push(`💰 Final Funds: ${state.money} Gold`);
  logs.push(`🏆 Final Reputation: ${state.score}`);
  logs.push(`🧾 Total Taxes Paid: ${state.vatPaid + state.incomeTaxPaid} Gold`);
  let rating: string;
  if (state.defaultedDebt) {
    rating = "💥 Bankrupt: Defaulted on a Loan";
  } else {
    const r = merchantRatingForScore(state.score);
    rating = `${r.icon} ${r.label}`;
  }
  logs.push(`📈 Rank: ${rating}`);
  logs.push("=".repeat(50));
}

export function restartGame(
  state: GameState,
  logs: string[],
  startingGoldBonus: number = 0,
  renownLevel: number = 1,
  voyageEpoch: number = 0,
  difficulty: Difficulty = DEFAULT_DIFFICULTY,
) {
  const fresh = createInitialGameState(
    startingGoldBonus,
    renownLevel,
    voyageEpoch,
    difficulty,
  );
  Object.assign(state, fresh);
  logs.length = 0;
  showWelcome(state, logs);
}

export function showWelcome(state: GameState, logs: string[]) {
  state.phase = 0;
  logs.push("=".repeat(50));
  logs.push(`⚓ Welcome to ${APP_NAME}!`);
  logs.push("🚢 Sail across ports, build your business empire!");
  logs.push("👥 Hire artisans to craft valuable goods for higher profits!");
  logs.push("=".repeat(50));
}

// The control bar's Next Phase button (and Ctrl+N) stays enabled during
// bartering, so it can end the phase while this captain's offers are still
// open. The caller passes those unmatched offers as barterRefunds (see
// takeMyOpenRefunds in useBarter) so the escrowed goods come back.
export function nextPhase(
  state: GameState,
  ctx: GameContext,
  logs: string[],
  barterRefunds: { item: string; amount: number }[] = [],
) {
  if (state.phase === 1) completePhase1(state, logs);
  else if (state.phase === "barter")
    completeBarterPhase(state, barterRefunds, logs);
  else if (state.phase === "worker_mgmt") startPhase2(state, ctx, logs);
  else if (state.phase === 2) completePhase2(state, logs);
  else if (state.phase === 3) {
    if (!state.pirateAttackResolved) resolvePirateAttack(state, logs);
    else finishSettlement(state, logs);
  } else if (state.phase === 4) skipUpgrade(state, logs);
}

export function snapToCheckpoint(
  state: GameState,
  ctx: GameContext,
  round: number,
  phaseStr: string,
  logs: string[],
): void {
  state.currentRound = round;
  switch (phaseStr) {
    case "5":
      startBoonDrafting(state, logs);
      return;
    case "1":
      startPhase1(state, ctx, logs);
      return;
    case "barter":
      state.phase = "barter";
      return;
    case "worker_mgmt":
      state.phase = "worker_mgmt";
      return;
    case "2":
      startPhase2(state, ctx, logs);
      return;
    case "3":
      startPhase3(state, logs);
      return;
    case "4":
      startPhase4(state, logs);
      return;
    default:
      return;
  }
}

// Human readable label for the current phase (for the multiplayer status
// panel and the player detail popup). Takes just the two fields it needs
// rather than a full GameState so it can also describe the lighter weight
// snapshot used for someone else's detail popup.
export function phaseLabel(state: {
  phase: GameState["phase"];
  currentRound: GameState["currentRound"];
}): string {
  switch (state.phase) {
    case 0:
      return "In Harbor";
    case 5:
      return "Drafting Boon";
    case 1:
      return `R${state.currentRound} · Buying`;
    case "barter":
      return `R${state.currentRound} · Bartering`;
    case "worker_mgmt":
      return `R${state.currentRound} · Crew`;
    case 2:
      return `R${state.currentRound} · Trading`;
    case 3:
      return `R${state.currentRound} · Settling`;
    case 4:
      return `R${state.currentRound} · Shipyard`;
    case "module_draft":
      return "Drafting Module";
    case "module_swap":
      return "Swapping Module";
    case "bankruptcy":
      return "Bankrupt";
    case "endgame":
      return "Voyage Complete";
    default:
      return "Sailing";
  }
}
