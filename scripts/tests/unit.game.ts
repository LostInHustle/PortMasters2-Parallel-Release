// =====================================================================
// Unit tests: pure functions in src/lib/game, difficulty selectors,
// content pools, price/VAT/transport math, legacy XP curve, and merit
// qualification. No GameState simulation here (see integration.voyage.ts
// for that); every assertion targets one function in isolation.
// Run with: npx tsx scripts/tests/unit.game.ts
// =====================================================================
import {
  suite,
  test,
  assert,
  assertEqual,
  assertClose,
  assertArrayEqual,
  summary,
} from "./harness";
import {
  DIFFICULTIES,
  normalizeDifficulty,
  roundsFor,
  unlockedTierFor,
  marketCountsFor,
  charterOpensOn,
  pirateChanceFor,
  mandateIndexFor,
} from "../../src/lib/game/difficulty";
import {
  unlockedResources,
  unlockedPorts,
  unlockedBoons,
  unlockedModules,
  unlockedWorkerTypes,
  unlockedResourceDraw,
} from "../../src/lib/game/pools";
import {
  RESOURCES_TIER0,
  RESOURCES_TIER1,
  RESOURCES_TIER2,
  WAGES,
  MERCHANT_RATINGS,
  WORD_ON_THE_DOCKS_THRESHOLD,
  WORD_ON_THE_DOCKS_REWARD,
  TIDEWATCH_SURGE_THRESHOLD,
  BARTER_ITEMS,
  ITEMS,
  WORKER_TYPES,
  BOONS,
  MODULES,
  tutorialSteps,
  guideSections,
  tipsSections,
  guideText,
  tipsText,
} from "../../src/lib/game/constants";
import { GLOSSARY } from "../../src/lib/game/glossary";
import {
  applyBoon,
  calcEscortCost,
  calcPirateChance,
  calcTransportCost,
  explainOrderTransportCost,
  explainTransportCost,
  explainExpectedPrice,
  calcVAT,
  explainVAT,
  calcIncomeTax,
  equipModule,
  getHireCost,
  brokersFavorCommission,
  explainCardPrice,
  merchantRatingForScore,
  hasModule,
  tallyPurchasesByResource,
  applyHarborPulse,
  applyTidewatchSurge,
  claimWordOnTheDocksReward,
  completeOrder,
  finishSettlement,
  previewOrder,
  purchaseCard,
  receiveRepayment,
  skipUpgrade,
  clearRedirectedLoan,
} from "../../src/lib/game/engine";
import { orderHasSilk } from "../../src/lib/game/engine/pricing";
import {
  createInitialGameState,
  type GameState,
  type OrderCard,
  type ResourceCard,
} from "../../src/lib/game/types";
import {
  xpRequiredForLevel,
  levelForRenownXP,
  renownStartingGoldBonus,
  parseStatsByDifficulty,
  recordVoyageInStats,
} from "../../src/lib/game/legacy";
import { qualifyingMerits } from "../../src/lib/game/merits";
import { computeHarborPulse, PULSE_CAP } from "../../src/lib/game/harborPulse";
import {
  checkSave,
  describeFindings,
  plausibleCeiling,
  snapshotFromSave,
  MAX_PLAUSIBLE_GOLD_PER_ROUND,
} from "../../src/lib/game/integrity";

function freshState(
  difficulty: "fair_winds" | "open_waters" | "monsoon" = "fair_winds",
  round = 1,
): GameState {
  const s = createInitialGameState(0, 1, 0, difficulty);
  s.currentRound = round;
  return s;
}

// ========== Difficulty selectors ==========
suite("difficulty selectors");

test("normalizeDifficulty falls back to fair_winds on garbage input", () => {
  assertEqual(normalizeDifficulty("nonsense"), "fair_winds", "unknown string");
  assertEqual(normalizeDifficulty(undefined), "fair_winds", "undefined");
  assertEqual(normalizeDifficulty(null), "fair_winds", "null");
  assertEqual(normalizeDifficulty(42), "fair_winds", "number");
  assertEqual(
    normalizeDifficulty("monsoon"),
    "monsoon",
    "valid value passes through",
  );
});

test("roundsFor matches each tier's configured voyage length", () => {
  assertEqual(roundsFor("fair_winds"), 8, "fair_winds");
  assertEqual(roundsFor("open_waters"), 12, "open_waters");
  assertEqual(roundsFor("monsoon"), 16, "monsoon");
});

test("unlockedTierFor: fair_winds never leaves tier 0", () => {
  for (const round of [1, 4, 8, 100]) {
    assertEqual(unlockedTierFor("fair_winds", round), 0, `round ${round}`);
  }
});

test("unlockedTierFor: open_waters opens tier 1 at round 4, tier 2 at round 8", () => {
  assertEqual(unlockedTierFor("open_waters", 1), 0, "round 1");
  assertEqual(unlockedTierFor("open_waters", 3), 0, "round 3");
  assertEqual(unlockedTierFor("open_waters", 4), 1, "round 4 (charter opens)");
  assertEqual(unlockedTierFor("open_waters", 7), 1, "round 7");
  assertEqual(unlockedTierFor("open_waters", 8), 2, "round 8 (charter opens)");
  assertEqual(unlockedTierFor("open_waters", 12), 2, "round 12");
});

test("unlockedTierFor: monsoon opens tier 1 at round 6, tier 2 at round 11", () => {
  assertEqual(unlockedTierFor("monsoon", 5), 0, "round 5");
  assertEqual(unlockedTierFor("monsoon", 6), 1, "round 6 (charter opens)");
  assertEqual(unlockedTierFor("monsoon", 10), 1, "round 10");
  assertEqual(unlockedTierFor("monsoon", 11), 2, "round 11 (charter opens)");
  assertEqual(unlockedTierFor("monsoon", 16), 2, "round 16");
});

test("marketCountsFor: fair_winds is a flat 6/6 board all voyage", () => {
  for (const round of [1, 4, 8]) {
    const c = marketCountsFor("fair_winds", round);
    assertEqual(c.purchase, 6, `purchase round ${round}`);
    assertEqual(c.order, 6, `order round ${round}`);
  }
});

test("marketCountsFor: open_waters widens 6 -> 8 -> 10 on schedule", () => {
  assertEqual(marketCountsFor("open_waters", 1).purchase, 6, "round 1");
  assertEqual(marketCountsFor("open_waters", 4).purchase, 8, "round 4");
  assertEqual(marketCountsFor("open_waters", 8).purchase, 10, "round 8");
  assertEqual(marketCountsFor("open_waters", 12).purchase, 10, "round 12");
  // order board grows in lockstep with the purchase board
  assertEqual(marketCountsFor("open_waters", 8).order, 10, "order round 8");
});

test("marketCountsFor: monsoon widens 6 -> 8 -> 11 on schedule", () => {
  assertEqual(marketCountsFor("monsoon", 1).purchase, 6, "round 1");
  assertEqual(marketCountsFor("monsoon", 6).purchase, 8, "round 6");
  assertEqual(marketCountsFor("monsoon", 11).purchase, 11, "round 11");
  assertEqual(marketCountsFor("monsoon", 16).purchase, 11, "round 16");
});

test("charterOpensOn fires exactly on tierUnlock rounds, nowhere else", () => {
  assert(!charterOpensOn("fair_winds", 4), "fair_winds never charters");
  assert(charterOpensOn("open_waters", 4), "open_waters round 4");
  assert(charterOpensOn("open_waters", 8), "open_waters round 8");
  assert(!charterOpensOn("open_waters", 5), "open_waters round 5 (no charter)");
  assert(charterOpensOn("monsoon", 6), "monsoon round 6");
  assert(charterOpensOn("monsoon", 11), "monsoon round 11");
});

test("pirateChanceFor: fair_winds is a flat 20% all voyage", () => {
  for (const round of [1, 4, 8]) {
    assertEqual(pirateChanceFor("fair_winds", round, 8), 0.2, `round ${round}`);
  }
});

test("pirateChanceFor: open_waters steps up past the midpoint (round 6 of 12)", () => {
  assertEqual(pirateChanceFor("open_waters", 1, 12), 0.22, "round 1");
  assertEqual(
    pirateChanceFor("open_waters", 6, 12),
    0.22,
    "round 6 (still first half)",
  );
  assertEqual(
    pirateChanceFor("open_waters", 7, 12),
    0.3,
    "round 7 (past midpoint)",
  );
  assertEqual(pirateChanceFor("open_waters", 12, 12), 0.3, "round 12");
});

test("pirateChanceFor: monsoon steps up past the midpoint (round 8 of 16)", () => {
  assertEqual(
    pirateChanceFor("monsoon", 8, 16),
    0.28,
    "round 8 (still first half)",
  );
  assertEqual(
    pirateChanceFor("monsoon", 9, 16),
    0.38,
    "round 9 (past midpoint)",
  );
});

test("mandateIndexFor matches each tier's schedule exactly", () => {
  assertEqual(
    mandateIndexFor("fair_winds", 4),
    undefined,
    "fair_winds never mandates",
  );
  assertEqual(
    mandateIndexFor("open_waters", 4),
    0,
    "open_waters round 4 -> small",
  );
  assertEqual(
    mandateIndexFor("open_waters", 8),
    1,
    "open_waters round 8 -> medium",
  );
  assertEqual(
    mandateIndexFor("open_waters", 12),
    2,
    "open_waters round 12 -> large",
  );
  assertEqual(
    mandateIndexFor("open_waters", 5),
    undefined,
    "open_waters round 5 -> none",
  );
  assertEqual(mandateIndexFor("monsoon", 6), 1, "monsoon round 6 -> medium");
  assertEqual(mandateIndexFor("monsoon", 12), 2, "monsoon round 12 -> large");
  assertEqual(mandateIndexFor("monsoon", 16), 2, "monsoon round 16 -> large");
});

// ========== Content pools ==========
suite("content pools");

test("unlockedResources: fair_winds only ever sees the founding trio", () => {
  for (const round of [1, 4, 8]) {
    assertArrayEqual(
      unlockedResources("fair_winds", round),
      [...RESOURCES_TIER0],
      `round ${round}`,
    );
  }
});

test("unlockedResources: open_waters accumulates tier1 then tier2", () => {
  assertArrayEqual(
    unlockedResources("open_waters", 1),
    [...RESOURCES_TIER0],
    "round 1: tier0 only",
  );
  assertArrayEqual(
    unlockedResources("open_waters", 4),
    [...RESOURCES_TIER0, ...RESOURCES_TIER1],
    "round 4: tier0+1",
  );
  assertArrayEqual(
    unlockedResources("open_waters", 8),
    [...RESOURCES_TIER0, ...RESOURCES_TIER1, ...RESOURCES_TIER2],
    "round 8: tier0+1+2",
  );
});

test("unlockedPorts/Products/Boons/Modules grow in lockstep with the same tier schedule", () => {
  const roundsAndTiers: [string, number, number][] = [
    ["open_waters", 1, 0],
    ["open_waters", 4, 1],
    ["open_waters", 8, 2],
  ];
  for (const [diff, round, tier] of roundsAndTiers) {
    const expectedPortCount = tier === 0 ? 5 : tier === 1 ? 7 : 9;
    const expectedBoonCount = tier === 0 ? 8 : tier === 1 ? 11 : 14;
    const expectedModuleCount = tier === 0 ? 8 : tier === 1 ? 11 : 14;
    assertEqual(
      unlockedPorts(diff, round).length,
      expectedPortCount,
      `${diff} r${round} ports`,
    );
    assertEqual(
      unlockedBoons(diff, round).length,
      expectedBoonCount,
      `${diff} r${round} boons`,
    );
    assertEqual(
      unlockedModules(diff, round).length,
      expectedModuleCount,
      `${diff} r${round} modules`,
    );
  }
});

test("unlockedWorkerTypes: gains coppersmith+potter at tier1, perfumer+jeweler at tier2", () => {
  assertEqual(
    unlockedWorkerTypes("fair_winds", 8).length,
    3,
    "fair_winds always 3",
  );
  assertEqual(
    unlockedWorkerTypes("open_waters", 1).length,
    3,
    "open_waters round 1",
  );
  assertEqual(
    unlockedWorkerTypes("open_waters", 4).length,
    5,
    "open_waters round 4 (+coppersmith,potter)",
  );
  assertEqual(
    unlockedWorkerTypes("open_waters", 8).length,
    7,
    "open_waters round 8 (+perfumer,jeweler)",
  );
  const tier1Ids = unlockedWorkerTypes("open_waters", 4).map((w) => w.id);
  assert(tier1Ids.includes("coppersmith"), "coppersmith present at tier1");
  assert(tier1Ids.includes("potter"), "potter present at tier1");
  assert(!tier1Ids.includes("perfumer"), "perfumer absent before tier2");
});

test("unlockedResourceDraw sums to 1.0 at every tier", () => {
  const cases: [string, number][] = [
    ["fair_winds", 1],
    ["open_waters", 4],
    ["open_waters", 8],
    ["monsoon", 6],
    ["monsoon", 11],
  ];
  for (const [diff, round] of cases) {
    const { probs } = unlockedResourceDraw(diff, round);
    const total = probs.reduce((s, p) => s + p, 0);
    assertClose(total, 1.0, 1e-9, `${diff} r${round} draw table sums to 1`);
  }
});

test("unlockedResourceDraw: Fair Winds keeps the exact legacy 0.40/0.35/0.25 table", () => {
  const { items, probs } = unlockedResourceDraw("fair_winds", 8);
  const byItem = Object.fromEntries(items.map((it, i) => [it, probs[i]]));
  assertClose(byItem["Hemp"], 0.4, 1e-9, "Hemp");
  assertClose(byItem["Silk"], 0.35, 1e-9, "Silk");
  assertClose(byItem["Tea"], 0.25, 1e-9, "Tea");
});

// ========== Price / VAT / transport math ==========
suite("price and tax math");

test("calcTransportCost: base formula, ship level discount, floor at 5 (no modules)", () => {
  const s = freshState();
  assertEqual(calcTransportCost(s, 5), 10, "5 items, no ship level: 5*2=10");
  s.shipLevel = 3;
  assertEqual(
    calcTransportCost(s, 5),
    5,
    "5 items, ship level 3: max(5, 10 minus 15) = 5",
  );
});

test("calcTransportCost: bulk_hauler subtracts 1 per item, overdrive_engine subtracts flat 5", () => {
  const s = freshState();
  s.equippedModules = [
    { id: "bulk_hauler", name: "Bulk Hauler Rigging", icon: "🏗️", desc: "" },
  ];
  // 10 items: base 20, bulk_hauler -10 -> 10
  assertEqual(calcTransportCost(s, 10), 10, "bulk_hauler: 20 - 10 items = 10");

  const s2 = freshState();
  s2.equippedModules = [
    { id: "overdrive_engine", name: "Overdrive Engine", icon: "⚙️", desc: "" },
  ];
  assertEqual(calcTransportCost(s2, 10), 15, "overdrive_engine: 20 - 5 = 15");
});

test("calcTransportCost: silk_monopoly zeroes freight only when the order carries Silk", () => {
  const s = freshState();
  s.equippedModules = [
    { id: "silk_monopoly", name: "Silk Road Monopoly", icon: "👘", desc: "" },
  ];
  assertEqual(
    calcTransportCost(s, 10, true),
    0,
    "hasSilk=true -> free freight",
  );
  assertEqual(
    calcTransportCost(s, 10, false),
    20,
    "hasSilk=false -> unaffected",
  );
});

test("explainTransportCost mirrors calcTransportCost's final cost across module combos", () => {
  const combos: string[][] = [
    [],
    ["bulk_hauler"],
    ["overdrive_engine"],
    ["bulk_hauler", "overdrive_engine"],
    ["silk_monopoly"],
  ];
  for (const ids of combos) {
    const s = freshState();
    s.shipLevel = 2;
    s.equippedModules = ids.map((id) => ({ id, name: id, icon: "", desc: "" }));
    for (const hasSilk of [true, false]) {
      const a = calcTransportCost(s, 12, hasSilk);
      const b = explainTransportCost(s, 12, hasSilk).final;
      assertEqual(b, a, `modules=[${ids}] hasSilk=${hasSilk}`);
    }
  }
});

test("calcVAT: no VAT when the margin is zero or negative", () => {
  const s = freshState();
  // Sachet: materials Silk×1 (avg 8) + Tea×2 (avg 12) = 32, worker wage 20 -> break even at 52
  assertEqual(calcVAT(s, "Sachet", 52), 0, "exactly break even");
  assertEqual(calcVAT(s, "Sachet", 40), 0, "below break even");
});

test("calcVAT: 5% of the margin above material + wage cost, floored", () => {
  const s = freshState();
  // taxable = 152 - 32 - 20 = 100 -> vat = floor(100*0.05) = 5
  assertEqual(calcVAT(s, "Sachet", 152), 5, "5% of a 100 Gold margin");
});

test("calcVAT: vat_discount and tax_evasion module stack multiplicatively, each floored in turn", () => {
  const s = freshState();
  s.modifierFlags = { vat_discount: 0.5 };
  // vat = floor(100*0.05) = 5; discount -> floor(5*0.5) = 2
  assertEqual(calcVAT(s, "Sachet", 152), 2, "vat_discount 0.5 halves 5 -> 2");

  const s2 = freshState();
  s2.equippedModules = [
    { id: "tax_evasion", name: "Tax Evasion Ledger", icon: "📕", desc: "" },
  ];
  assertEqual(calcVAT(s2, "Sachet", 152), 2, "tax_evasion halves 5 -> 2");

  const s3 = freshState();
  s3.modifierFlags = { vat_discount: 0.5 };
  s3.equippedModules = [
    { id: "tax_evasion", name: "Tax Evasion Ledger", icon: "📕", desc: "" },
  ];
  // 5 -> floor(5*0.5)=2 -> floor(2*0.5)=1
  assertEqual(calcVAT(s3, "Sachet", 152), 1, "both stack: 5 -> 2 -> 1");
});

test("explainVAT mirrors calcVAT's final figure", () => {
  const s = freshState();
  s.modifierFlags = { vat_discount: 0.5 };
  s.equippedModules = [
    { id: "tax_evasion", name: "Tax Evasion Ledger", icon: "📕", desc: "" },
  ];
  assertEqual(
    explainVAT(s, "Sachet", 152).final,
    calcVAT(s, "Sachet", 152),
    "breakdown matches calc",
  );
});

test("calcIncomeTax: 10% default rate, smugglers_hold +20%, tax_evasion -50%, no tax on loss", () => {
  const s = freshState();
  assertEqual(calcIncomeTax(s, 100), 10, "default 10%");
  assertEqual(calcIncomeTax(s, -50), 0, "no tax on a loss");
  const s2 = freshState();
  s2.equippedModules = [
    { id: "smugglers_hold", name: "Smuggler's Hold", icon: "🏴‍☠️", desc: "" },
  ];
  assertEqual(calcIncomeTax(s2, 100), 12, "smugglers_hold: floor(10*1.2)=12");
  const s3 = freshState();
  s3.equippedModules = [
    { id: "tax_evasion", name: "Tax Evasion Ledger", icon: "📕", desc: "" },
  ];
  assertEqual(calcIncomeTax(s3, 100), 5, "tax_evasion: floor(10*0.5)=5");
});

test("getHireCost: hire_discount and artisans_workshop surcharge apply to every wage lookup", () => {
  const s = freshState();
  assertEqual(
    getHireCost(s, "weaver"),
    WAGES.weaver,
    "no modifiers: base wage",
  );
  const s2 = freshState();
  s2.modifierFlags = { hire_discount: 0.5 };
  assertEqual(
    getHireCost(s2, "weaver"),
    Math.floor(WAGES.weaver * 0.5),
    "50% hire discount",
  );
  const s3 = freshState();
  s3.equippedModules = [
    {
      id: "artisans_workshop",
      name: "Artisan's Workshop",
      icon: "🛠️",
      desc: "",
    },
  ];
  assertEqual(
    getHireCost(s3, "weaver"),
    Math.floor(WAGES.weaver * 1.2),
    "artisans_workshop +20%",
  );
});

test("brokersFavorCommission: zero reward has zero commission; net payout is bounded below the cap", () => {
  assertEqual(brokersFavorCommission(0), 0, "zero reward");
  const cap = 200;
  for (const reward of [50, 200, 1000, 100000]) {
    const commission = brokersFavorCommission(reward);
    const net = reward - commission;
    // At extreme rewards (>~7300 here) Math.exp underflows far enough that
    // 1 - Math.exp(-reward/cap) rounds to exactly 1.0 in double precision, so
    // net payout saturates at exactly the cap rather than approaching it from
    // strictly below. No real Broker's Favor order gets anywhere near that
    // reward, so <= (not <) is the correct bound here.
    assert(
      net <= cap,
      `net payout ${net} must never exceed the ${cap} Gold cap (reward=${reward})`,
    );
    assert(
      commission >= 0,
      `commission must never be negative (reward=${reward})`,
    );
  }
  // Monotonic: a bigger ask never nets the captain less than a smaller one.
  let prevNet = -1;
  for (const reward of [10, 50, 100, 300, 1000, 5000]) {
    const net = reward - brokersFavorCommission(reward);
    assert(
      net >= prevNet,
      `net payout should be never decreasing in reward (reward=${reward})`,
    );
    prevNet = net;
  }
});

test("explainCardPrice: kiln_cellar discounts Porcelain Clay/Copper Ore by 2g/unit", () => {
  const s = freshState();
  s.equippedModules = [
    { id: "kiln_cellar", name: "Kiln Cellar", icon: "🔥", desc: "" },
  ];
  const card = {
    id: 0,
    port: "Fuzhou Port",
    resources: [{ type: "Porcelain Clay", quantity: 3, price: 10 }],
    totalCost: 30,
    isProductCard: false,
  };
  assertEqual(explainCardPrice(s, card).final, 24, "30 - (3 units * 2g) = 24");
});

test("explainCardPrice: foreign_quarter_pass discounts Spices/Pearls by 3g/unit", () => {
  const s = freshState();
  s.equippedModules = [
    {
      id: "foreign_quarter_pass",
      name: "Foreign Quarter Pass",
      icon: "🪪",
      desc: "",
    },
  ];
  const card = {
    id: 0,
    port: "Srivijaya Port",
    resources: [{ type: "Pearls", quantity: 2, price: 20 }],
    totalCost: 40,
    isProductCard: false,
  };
  assertEqual(explainCardPrice(s, card).final, 34, "40 - (2 units * 3g) = 34");
});

test("hasModule reflects equippedModules membership exactly", () => {
  const s = freshState();
  assert(!hasModule(s, "kiln_cellar"), "not equipped yet");
  s.equippedModules = [
    { id: "kiln_cellar", name: "Kiln Cellar", icon: "🔥", desc: "" },
  ];
  assert(hasModule(s, "kiln_cellar"), "now equipped");
  assert(!hasModule(s, "bureau_token"), "different module still absent");
});

test("merchantRatingForScore picks the highest threshold the score clears", () => {
  assertEqual(merchantRatingForScore(0).label, "Novice Merchant", "score 0");
  assertEqual(
    merchantRatingForScore(49).label,
    "Novice Merchant",
    "score 49 (just under Qualified)",
  );
  assertEqual(merchantRatingForScore(50).label, "Qualified Trader", "score 50");
  assertEqual(
    merchantRatingForScore(300).label,
    "King of Silk Road",
    "score 300",
  );
  assertEqual(
    merchantRatingForScore(9999).label,
    "King of Silk Road",
    "way above top threshold",
  );
  assertEqual(
    merchantRatingForScore(-5).label,
    MERCHANT_RATINGS[MERCHANT_RATINGS.length - 1].label,
    "negative score floors to lowest tier",
  );
});

test("orderHasSilk: every good crafted from Silk counts, Tier 2 included", () => {
  const orderWith = (type: string): OrderCard => ({
    id: 0,
    demandPort: "Quanzhou Port",
    resources: [{ type, required: 1 }],
    reward: 10,
    totalItems: 1,
    isProductOrder: false,
  });
  for (const item of [
    "Silk",
    "Brocade",
    "Sachet",
    "Cotton Clothes",
    "Foreign Balm",
    "Pearl String",
  ]) {
    assert(orderHasSilk(orderWith(item)), `${item} should count as Silk`);
  }
  for (const item of ["Hemp", "Tea", "Bronze Mirror", "Spices", "Pearls"]) {
    assert(!orderHasSilk(orderWith(item)), `${item} should not count as Silk`);
  }
});

// ========== Legacy / Renown ==========
suite("legacy and renown");

test("xpRequiredForLevel follows the documented triangular curve", () => {
  assertEqual(xpRequiredForLevel(1), 0, "level 1");
  assertEqual(xpRequiredForLevel(2), 100, "level 2");
  assertEqual(xpRequiredForLevel(3), 300, "level 3");
  assertEqual(xpRequiredForLevel(4), 600, "level 4");
  assertEqual(xpRequiredForLevel(5), 1000, "level 5");
});

test("levelForRenownXP inverts xpRequiredForLevel at every boundary", () => {
  assertEqual(levelForRenownXP(0), 1, "0 xp");
  assertEqual(levelForRenownXP(99), 1, "just under level 2");
  assertEqual(levelForRenownXP(100), 2, "exactly level 2's threshold");
  assertEqual(levelForRenownXP(299), 2, "just under level 3");
  assertEqual(levelForRenownXP(300), 3, "exactly level 3's threshold");
});

test("renownStartingGoldBonus: +3/level above 1, capped at 60", () => {
  assertEqual(renownStartingGoldBonus(1), 0, "level 1: no bonus");
  assertEqual(renownStartingGoldBonus(2), 3, "level 2");
  assertEqual(renownStartingGoldBonus(21), 60, "level 21: cap reached");
  assertEqual(renownStartingGoldBonus(50), 60, "level 50: still capped");
});

test("parseStatsByDifficulty / recordVoyageInStats round trip and degrade gracefully", () => {
  assertEqual(
    Object.keys(parseStatsByDifficulty(null)).length,
    0,
    "null -> empty",
  );
  assertEqual(
    Object.keys(parseStatsByDifficulty("not json")).length,
    0,
    "malformed -> empty",
  );
  assertEqual(
    Object.keys(parseStatsByDifficulty("[1,2,3]")).length,
    0,
    "array -> empty",
  );

  let stats = parseStatsByDifficulty("{}");
  stats = recordVoyageInStats(stats, "monsoon", {
    crowned: true,
    reputation: 250,
  });
  assertEqual(stats.monsoon.crowns, 1, "first monsoon crown recorded");
  assertEqual(stats.monsoon.bestScore, 250, "best score recorded");
  stats = recordVoyageInStats(stats, "monsoon", {
    crowned: false,
    reputation: 400,
  });
  assertEqual(stats.monsoon.crowns, 1, "uncrowned voyage doesn't add a crown");
  assertEqual(stats.monsoon.bestScore, 400, "best score still tracks the max");
});

// ========== Merits ==========
suite("difficulty scoped merits");

test("open_water_captain requires open_waters and no bankruptcy", () => {
  const base = {
    newVoyagesCompleted: 1,
    crowned: false,
    priorSeaMasterCrowns: 0,
    reputation: 10,
    newRenownLevel: 1,
    consecutiveSolventVoyages: 1,
  };
  assert(
    qualifyingMerits({
      ...base,
      difficulty: "open_waters",
      bankrupt: false,
    }).includes("open_water_captain"),
    "solvent open_waters voyage qualifies",
  );
  assert(
    !qualifyingMerits({
      ...base,
      difficulty: "open_waters",
      bankrupt: true,
    }).includes("open_water_captain"),
    "bankrupt open_waters voyage does not qualify",
  );
  assert(
    !qualifyingMerits({
      ...base,
      difficulty: "fair_winds",
      bankrupt: false,
    }).includes("open_water_captain"),
    "fair_winds never qualifies",
  );
});

test("storm_sovereign requires a monsoon crown; eye_of_the_storm requires monsoon + 200 reputation", () => {
  const base = {
    newVoyagesCompleted: 1,
    priorSeaMasterCrowns: 0,
    newRenownLevel: 1,
    consecutiveSolventVoyages: 1,
    bankrupt: false,
  };
  assert(
    qualifyingMerits({
      ...base,
      difficulty: "monsoon",
      crowned: true,
      reputation: 10,
    }).includes("storm_sovereign"),
    "crowned monsoon voyage qualifies for storm_sovereign",
  );
  assert(
    !qualifyingMerits({
      ...base,
      difficulty: "monsoon",
      crowned: false,
      reputation: 10,
    }).includes("storm_sovereign"),
    "uncrowned monsoon voyage does not",
  );
  assert(
    qualifyingMerits({
      ...base,
      difficulty: "monsoon",
      crowned: false,
      reputation: 200,
    }).includes("eye_of_the_storm"),
    "200+ reputation on monsoon qualifies regardless of crown",
  );
  assert(
    !qualifyingMerits({
      ...base,
      difficulty: "open_waters",
      crowned: true,
      reputation: 200,
    }).includes("eye_of_the_storm"),
    "eye_of_the_storm is monsoon only",
  );
});

// ========== Sanity on the config table itself ==========
suite("difficulty config integrity");

test("every difficulty's mandate schedule only references valid MANDATE_TEMPLATES indices", () => {
  for (const [key, cfg] of Object.entries(DIFFICULTIES)) {
    for (const [round, idx] of Object.entries(cfg.mandates)) {
      assert(
        idx >= 0 && idx <= 2,
        `${key} round ${round}: mandate index ${idx} out of range`,
      );
    }
  }
});

test("every difficulty's tierUnlock rounds fall within its own voyage length", () => {
  for (const [key, cfg] of Object.entries(DIFFICULTIES)) {
    for (const [tier, round] of Object.entries(cfg.tierUnlock)) {
      assert(
        round <= cfg.rounds,
        `${key} tier ${tier} unlocks at round ${round}, past its ${cfg.rounds}-round voyage`,
      );
    }
  }
});

// ========== Harbor systems (Manifests 01 to 03) ==========
// Pure function coverage for the three room wide harbor systems merged via
// PR #12: The Harbor Pulse (price nudge), Word on the Docks (the race to
// three orders), and Tidewatch Alerts (combined reputation surge). Each system's
// authoritative "who won" or "did the room cross the line" arbitration
// lives server side in src/server/realtime.ts (roomPulseTallies,
// roomDocksWinners, roomSurges), which needs a live socket connection to
// exercise and is out of scope for this framework free script; what's
// tested here is every piece of it that's a pure function reachable
// without one: the pricing formula itself (computeHarborPulse, hoisted out
// of realtime.ts into src/lib/game/harborPulse.ts for exactly this reason,
// the same move pools.ts made for difficulty.ts) and every exported engine
// function these systems added or touched.
suite("harbor systems (Manifests 01 to 03)");

function orderCard(
  overrides: Partial<OrderCard> & { resources: OrderCard["resources"] },
): OrderCard {
  return {
    id: 0,
    demandPort: "Quanzhou Port",
    reward: 50,
    totalItems: overrides.resources.reduce((s, r) => s + (r.required ?? 0), 0),
    isProductOrder: false,
    ...overrides,
  };
}

// ========== The Harbor Pulse: computeHarborPulse ==========

test("computeHarborPulse: no tally (round 1, or nobody reported) is neutral", () => {
  assertEqual(
    Object.keys(computeHarborPulse(undefined)).length,
    0,
    "undefined tally -> {}",
  );
  assertEqual(
    Object.keys(computeHarborPulse({})).length,
    0,
    "empty tally -> {}",
  );
});

test("computeHarborPulse: an item bought at exactly an even 1/3 share is untouched", () => {
  const pulse = computeHarborPulse({ Hemp: 10, Silk: 10, Tea: 10 });
  assertClose(pulse.Hemp, 0, 1e-9, "Hemp at baseline share");
  assertClose(pulse.Silk, 0, 1e-9, "Silk at baseline share");
  assertClose(pulse.Tea, 0, 1e-9, "Tea at baseline share");
});

test("computeHarborPulse: an even split across more than three goods is untouched", () => {
  const pulse = computeHarborPulse({
    Hemp: 10,
    Silk: 10,
    Tea: 10,
    "Porcelain Clay": 10,
    "Copper Ore": 10,
    Spices: 10,
    Pearls: 10,
  });
  assertEqual(Object.keys(pulse).length, 7, "all seven goods are represented");
  for (const [item, value] of Object.entries(pulse)) {
    assertClose(value, 0, 1e-9, `${item} at an even share of seven goods`);
  }
});

test("computeHarborPulse: an item the room leaned into gets a positive nudge, clamped to PULSE_CAP", () => {
  // Hemp takes almost all of a three good tally: share = 0.98, unclamped
  // nudge = (0.98 - 1/3) * 0.6 = 0.388, far past the 0.12 cap, so the clamp
  // is what this test is actually pinning down.
  const pulse = computeHarborPulse({ Hemp: 98, Silk: 1, Tea: 1 });
  assertClose(pulse.Hemp, PULSE_CAP, 1e-9, "clamped to +PULSE_CAP");
});

test("computeHarborPulse: a reported but untouched item still gets a negative nudge, clamped to -PULSE_CAP", () => {
  // Silk/Tea split the room's buying and Hemp gets none of it: share = 0,
  // unclamped nudge = (0 - 1/3) * 0.6 = -0.2, past the cap on the low side.
  // This is the signal a captain's zero entry in the tally carries all the
  // way through addPulseReport.
  const pulse = computeHarborPulse({ Hemp: 0, Silk: 50, Tea: 50 });
  assertClose(pulse.Hemp, -PULSE_CAP, 1e-9, "clamped to -PULSE_CAP");
});

test("computeHarborPulse: an underrepresented but present item still clamps at -PULSE_CAP", () => {
  const pulse = computeHarborPulse({ Hemp: 1, Silk: 495, Tea: 495 });
  assertClose(pulse.Hemp, -PULSE_CAP, 1e-9, "clamped to -PULSE_CAP");
});

test("computeHarborPulse: a total of zero (all reported quantities zero or negative) is neutral", () => {
  // A round whose combined tally is all zeros has no relative signal to
  // read, so it stays neutral rather than guessing at a direction. The pure
  // function is defensive on its own terms too, independently of the caller
  // that normally fills in the zeros.
  const pulse = computeHarborPulse({ Hemp: 0 });
  assertEqual(Object.keys(pulse).length, 0, "zero total -> {}");
});

// ========== The Harbor Pulse: tallyPurchasesByResource ==========

test("tallyPurchasesByResource: sums only purchased, raw resource cards", () => {
  const s = freshState();
  s.resourceCards = [
    {
      id: 0,
      port: "Quanzhou Port",
      resources: [{ type: "Hemp", quantity: 2, price: 4 }],
      totalCost: 8,
      isProductCard: false,
    },
    {
      id: 1,
      port: "Hangzhou Port",
      resources: [{ type: "Silk", quantity: 1, price: 8 }],
      totalCost: 8,
      isProductCard: false,
    },
    // Purchased but a finished good card: the pulse is about raw goods, so
    // this must never contribute, even though it's in purchasedCards below.
    {
      id: 2,
      port: "Guangzhou Port",
      resources: [{ type: "Sachet", quantity: 1, price: 100 }],
      totalCost: 100,
      isProductCard: true,
    },
    // On the board but never bought: must not contribute either.
    {
      id: 3,
      port: "Quanzhou Port",
      resources: [{ type: "Hemp", quantity: 5, price: 4 }],
      totalCost: 20,
      isProductCard: false,
    },
  ] as ResourceCard[];
  s.purchasedCards = [0, 1, 2];
  const tally = tallyPurchasesByResource(s);
  assertEqual(tally.Hemp, 2, "only the purchased Hemp card counts");
  assertEqual(tally.Silk, 1, "purchased Silk card counts");
  assertEqual(tally.Tea, 0, "an unlocked good nobody bought reports zero");
  assertEqual(
    tally.Sachet,
    undefined,
    "product cards never enter the pulse tally",
  );
});

test("tallyPurchasesByResource: sums multiple purchased cards of the same resource", () => {
  const s = freshState();
  s.resourceCards = [
    {
      id: 0,
      port: "Quanzhou Port",
      resources: [{ type: "Hemp", quantity: 2, price: 4 }],
      totalCost: 8,
      isProductCard: false,
    },
    {
      id: 1,
      port: "Ningbo Port",
      resources: [{ type: "Hemp", quantity: 3, price: 5 }],
      totalCost: 15,
      isProductCard: false,
    },
  ] as ResourceCard[];
  s.purchasedCards = [0, 1];
  assertEqual(tallyPurchasesByResource(s).Hemp, 5, "2 + 3 across two cards");
});

test("tallyPurchasesByResource: nothing purchased reports every unlocked raw good at zero", () => {
  const s = freshState();
  s.resourceCards = [
    {
      id: 0,
      port: "Quanzhou Port",
      resources: [{ type: "Hemp", quantity: 2, price: 4 }],
      totalCost: 8,
      isProductCard: false,
    },
  ] as ResourceCard[];
  s.purchasedCards = [];
  const tally = tallyPurchasesByResource(s);
  assertEqual(
    Object.keys(tally).length,
    3,
    "Fair Winds unlocks three raw goods",
  );
  assertEqual(tally.Hemp, 0, "Hemp reported at zero");
  assertEqual(tally.Silk, 0, "Silk reported at zero");
  assertEqual(tally.Tea, 0, "Tea reported at zero");
});

test("tallyPurchasesByResource: seeds only the goods this round's tier has unlocked", () => {
  const s = freshState("monsoon", 11);
  const tally = tallyPurchasesByResource(s);
  assertEqual(
    Object.keys(tally).length,
    7,
    "Monsoon round 11 unlocks all seven raw goods",
  );
  assertEqual(tally["Porcelain Clay"], 0, "a charter good is seeded at zero");
  assertEqual(tally.Pearls, 0, "the rarest charter good is seeded at zero");
});

// ========== The Harbor Pulse: applyHarborPulse ==========

test("applyHarborPulse replaces state.harborPulse wholesale, not a merge", () => {
  const s = freshState();
  s.harborPulse = { Silk: 0.05 };
  applyHarborPulse(s, { Hemp: 0.1 });
  assertEqual(s.harborPulse.Hemp, 0.1, "new pulse value present");
  assertEqual(s.harborPulse.Silk, undefined, "prior round's pulse is gone");
});

// ========== Tidewatch Alerts: applyTidewatchSurge ==========

test("applyTidewatchSurge: flips the flag once and logs exactly once", () => {
  const s = freshState();
  const logs: string[] = [];
  applyTidewatchSurge(s, logs);
  assertEqual(s.tidewatchSurge, true, "flag set");
  assertEqual(logs.length, 1, "exactly one log line");
  assert(logs[0].includes("Tidewatch"), "log names the system");
});

test("applyTidewatchSurge: idempotent once already flipped, never a repeat announcement", () => {
  const s = freshState();
  const logs: string[] = [];
  applyTidewatchSurge(s, logs);
  applyTidewatchSurge(s, logs);
  applyTidewatchSurge(s, logs);
  assertEqual(logs.length, 1, "still exactly one log line after 3 calls");
  assertEqual(s.tidewatchSurge, true, "flag stays true");
});

// ========== Word on the Docks: claimWordOnTheDocksReward ==========

test("claimWordOnTheDocksReward: pays the reward exactly once per call and logs it", () => {
  const s = freshState();
  const before = s.money;
  const logs: string[] = [];
  claimWordOnTheDocksReward(s, logs);
  assertEqual(s.money, before + WORD_ON_THE_DOCKS_REWARD, "reward credited");
  assertEqual(logs.length, 1, "exactly one log line");
  assert(logs[0].includes("Word on the Docks"), "log names the system");
});

// ========== Word on the Docks: completeOrder's one shot claim signal ==========

test("completeOrder: _pendingDocksClaim is unset before the threshold, set exactly at it", () => {
  const s = freshState();
  s.inventory.Hemp = 100;
  s.customerCards = Array.from(
    { length: WORD_ON_THE_DOCKS_THRESHOLD },
    (_, i) => orderCard({ id: i, resources: [{ type: "Hemp", required: 1 }] }),
  );
  for (let i = 0; i < WORD_ON_THE_DOCKS_THRESHOLD - 1; i++) {
    completeOrder(s, i, []);
    assertEqual(
      s._pendingDocksClaim,
      undefined,
      `order ${i + 1}/${WORD_ON_THE_DOCKS_THRESHOLD}: not yet at the threshold`,
    );
  }
  completeOrder(s, WORD_ON_THE_DOCKS_THRESHOLD - 1, []);
  assertEqual(
    s._pendingDocksClaim?.total,
    WORD_ON_THE_DOCKS_THRESHOLD,
    "claim fires the instant the threshold is crossed",
  );
});

test("completeOrder: never sets _pendingDocksClaim a second time past the threshold", () => {
  const s = freshState();
  s.inventory.Hemp = 100;
  s.customerCards = Array.from(
    { length: WORD_ON_THE_DOCKS_THRESHOLD + 1 },
    (_, i) => orderCard({ id: i, resources: [{ type: "Hemp", required: 1 }] }),
  );
  for (let i = 0; i < WORD_ON_THE_DOCKS_THRESHOLD; i++) completeOrder(s, i, []);
  assertEqual(
    s._pendingDocksClaim?.total,
    WORD_ON_THE_DOCKS_THRESHOLD,
    "sanity: fired at the threshold",
  );
  // Simulate GameRoom.tsx relaying and clearing the signal, the same
  // handshake the real client performs (see GameRoom.tsx's docks:claim
  // relay) before this captain's very next order completes.
  delete s._pendingDocksClaim;
  completeOrder(s, WORD_ON_THE_DOCKS_THRESHOLD, []);
  assertEqual(
    s._pendingDocksClaim,
    undefined,
    "the === guard is one shot: a 4th completed order never resets the claim",
  );
});

// ========== Constant sanity: guards silent balance drift ==========
// These numbers are load bearing in guideText()/tipsText() copy and in the
// server's arbitration logic; a change here should be a deliberate design
// decision, not a typo that silently desyncs the rules text from the code.

test("harbor system constants match the documented design", () => {
  assertEqual(WORD_ON_THE_DOCKS_THRESHOLD, 5, "first to 5 completed orders");
  assertEqual(WORD_ON_THE_DOCKS_REWARD, 25, "25 Gold reward");
  assertEqual(TIDEWATCH_SURGE_THRESHOLD, 500, "combined Reputation past 500");
});

// ========== Bequest Routing (Manifest 07) ==========
suite("Bequest Routing");

function stateWithLoanGiven(): GameState {
  const s = freshState();
  s.loansGiven = [
    {
      id: "debt1",
      counterpartyId: "borrower1",
      counterpartyName: "Captain Borrower",
      amount: 40,
      roundBorrowed: 2,
    },
  ];
  return s;
}

test("receiveRepayment credits Gold and removes the closed loan (the ordinary, unredirected path)", () => {
  const s = stateWithLoanGiven();
  const before = s.money;
  const logs: string[] = [];
  receiveRepayment(s, "debt1", 40, "Captain Borrower", logs);
  assertEqual(s.money, before + 40, "Gold credited to the original lender");
  assertEqual(s.loansGiven.length, 0, "closed loan removed from loansGiven");
  assertEqual(logs.length, 1, "one log line");
});

test("clearRedirectedLoan removes the loan without touching Gold, since the redirect target was credited instead", () => {
  const s = stateWithLoanGiven();
  const before = s.money;
  const logs: string[] = [];
  clearRedirectedLoan(s, "debt1", "Captain Ally", logs);
  assertEqual(
    s.money,
    before,
    "no Gold change on the original lender's own client",
  );
  assertEqual(
    s.loansGiven.length,
    0,
    "the redirected loan still gets removed, so it never sits stale forever",
  );
  assertEqual(logs.length, 1, "one log line naming who it was paid out to");
  assert(logs[0].includes("Captain Ally"), "log names the redirect target");
});

test("clearRedirectedLoan only removes the matching debt, leaving any other outstanding loan untouched", () => {
  const s = stateWithLoanGiven();
  s.loansGiven.push({
    id: "debt2",
    counterpartyId: "borrower2",
    counterpartyName: "Captain Other",
    amount: 15,
    roundBorrowed: 3,
  });
  clearRedirectedLoan(s, "debt1", "Captain Ally", []);
  assertEqual(s.loansGiven.length, 1, "only debt1 was removed");
  assertEqual(s.loansGiven[0].id, "debt2", "debt2 is still tracked");
});

// ========== [MANIFEST 13] Ledger Integrity Pass ==========
// The guard only ever flags, never rejects, so the property that actually
// matters is that ordinary play can never trip it. These pin both ends: a
// real voyage's numbers stay plausible, and a forged one does not.
suite("Ledger Integrity: implausible saves are flagged, real ones never are");

test("the three bands are ordered: ok, then suspect, then impossible", () => {
  const ceiling = plausibleCeiling(MAX_PLAUSIBLE_GOLD_PER_ROUND, 4);
  assertEqual(
    checkSave({ money: 500, score: 300 }, 4).severity,
    "ok",
    "ordinary play is ok",
  );
  assertEqual(
    checkSave({ money: Math.floor(ceiling / 2), score: 0 }, 4).severity,
    "suspect",
    "well past normal but under the ceiling only records",
  );
  assertEqual(
    checkSave({ money: ceiling + 1, score: 0 }, 4).severity,
    "impossible",
    "over the ceiling is the band that acts",
  );
});

test("only the impossible band is ever acted on, so suspect stays a recording band", () => {
  const ceiling = plausibleCeiling(MAX_PLAUSIBLE_GOLD_PER_ROUND, 8);
  const suspect = checkSave({ money: Math.floor(ceiling / 2), score: 0 }, 8);
  assert(!suspect.plausible, "a suspect save is still reported");
  assert(
    suspect.severity !== "impossible",
    "but it is never escalated to the band that costs a captain their Renown",
  );
});

test("corruption is always impossible, never merely suspect", () => {
  assertEqual(
    checkSave({ money: NaN, score: 0 }, 3).severity,
    "impossible",
    "NaN cannot be explained by a good round",
  );
  assertEqual(
    checkSave({ money: Infinity, score: 0 }, 3).severity,
    "impossible",
    "nor can an infinite figure",
  );
});

test("a captain in the red is never treated as a forger", () => {
  // Both of these are ordinary bad luck, not tampering. The Tax Evasion
  // Ledger's audit takes a flat 20 Gold whether or not the captain has it,
  // and an order whose transport outruns its reward moves Reputation down.
  assertEqual(
    checkSave({ money: -15, score: 30 }, 4).severity,
    "ok",
    "an audit suffered while poor leaves honest Gold below zero",
  );
  assertEqual(
    checkSave({ money: 100, score: -18 }, 4).severity,
    "ok",
    "a badly judged order leaves honest Reputation below zero",
  );
  assertEqual(
    checkSave({ money: -999999, score: -999999 }, 4).severity,
    "ok",
    "and there is nothing to gain by forging a negative anyway",
  );
});

test("a save from an ordinary voyage is plausible at every round", () => {
  for (let round = 1; round <= 16; round++) {
    const v = checkSave({ money: 400, score: 300 }, round);
    assert(v.plausible, `round ${round} of ordinary play stays plausible`);
  }
});

test("the top merchant rating is nowhere near the ceiling, even in round one", () => {
  const v = checkSave({ money: 1000, score: 300 }, 1);
  assert(
    v.plausible,
    "a whole voyage's best score is still plausible in a single round, by design",
  );
});

test("a forged fortune is flagged, naming the field and the ceiling", () => {
  const v = checkSave({ money: 9_999_999, score: 300 }, 4);
  assert(!v.plausible, "millions of Gold by round four is not plausible");
  assertEqual(v.findings.length, 1, "only the offending field is reported");
  assertEqual(v.findings[0].field, "money", "the Gold field is named");
  assert(
    describeFindings(v.findings).includes("money=9999999"),
    "the description carries the claimed value",
  );
});

test("both fields are reported when both are forged", () => {
  const v = checkSave({ money: 9_999_999, score: 9_999_999 }, 2);
  assertEqual(v.findings.length, 2, "Gold and Reputation are both named");
});

test("corrupt values are caught, not just large ones", () => {
  assert(!checkSave({ money: NaN, score: 0 }, 3).plausible, "NaN is flagged");
  assert(
    !checkSave({ money: Infinity, score: 0 }, 3).plausible,
    "Infinity is flagged",
  );
  assert(
    checkSave({ money: -5, score: 0 }, 3).plausible,
    "a captain in the red is honest bad luck, not corruption",
  );
});

test("the ceiling grows with the rounds actually elapsed on the server", () => {
  const early = plausibleCeiling(MAX_PLAUSIBLE_GOLD_PER_ROUND, 1);
  const late = plausibleCeiling(MAX_PLAUSIBLE_GOLD_PER_ROUND, 12);
  assert(late > early, "a longer voyage allows more");
  const forged = { money: late - 1, score: 0 };
  assertEqual(
    checkSave(forged, 1).severity,
    "impossible",
    "a round twelve fortune claimed in round one is impossible",
  );
  assertEqual(
    checkSave(forged, 12).severity,
    "suspect",
    "the same figure at round twelve is under the ceiling, so it records without acting",
  );
});

test("a round count of zero or nonsense still allows one full round", () => {
  assertEqual(
    plausibleCeiling(100, 0),
    plausibleCeiling(100, 1),
    "zero rounds is treated as one",
  );
});

test("leaving a field out is not a way around the guard", () => {
  // The hole this closes: requiring both fields meant a save could skip the
  // check entirely by omitting one, and the forged half was written as sent.
  assertEqual(
    checkSave({ money: 9_999_999 }, 2).severity,
    "impossible",
    "forged Gold is caught even with no Reputation alongside it",
  );
  assertEqual(
    checkSave({ score: 9_999_999 }, 2).severity,
    "impossible",
    "and the same the other way round",
  );
  assertEqual(
    checkSave({ money: 200 }, 2).severity,
    "ok",
    "an honest partial save is still fine",
  );
  assertEqual(
    checkSave({}, 2).severity,
    "ok",
    "a save carrying neither field has nothing to judge",
  );
});

test("snapshotFromSave reads only real numbers, and rejects everything else", () => {
  assertEqual(
    snapshotFromSave({ money: 10, score: 20 })?.money,
    10,
    "a well formed save is read",
  );
  assertEqual(snapshotFromSave(null), null, "null is not a save");
  assertEqual(snapshotFromSave([1, 2]), null, "an array is not a save");
  assertEqual(
    snapshotFromSave({ money: "10", score: 20 })?.money,
    undefined,
    "a stringified number is not trusted, and is simply not judged",
  );
  assertEqual(
    snapshotFromSave({ money: "10", score: 20 })?.score,
    20,
    "while the readable field beside it still is",
  );
  assertEqual(
    snapshotFromSave({ score: 20 })?.money,
    undefined,
    "a save missing Gold carries no Gold to judge",
  );
});

// ========== Tier aware tutorial and guide copy ==========
suite("tier aware tutorial and guide copy");

test("tutorialSteps stays aligned with every difficulty tier", () => {
  for (const key of ["fair_winds", "open_waters", "monsoon"] as const) {
    const cfg = DIFFICULTIES[key];
    const steps = tutorialSteps(key);
    assertEqual(steps.length, 10, `${key}: 10 tutorial steps`);
    const ids = new Set(steps.map((s) => s.id));
    assertEqual(ids.size, 10, `${key}: unique step ids`);
    for (const s of steps) {
      assert(s.shortTitle.length > 0, `${key}/${s.id}: shortTitle present`);
      assert(s.title.length > 0, `${key}/${s.id}: title present`);
      assert(s.paragraphs.length > 0, `${key}/${s.id}: paragraphs present`);
    }
    const objective = steps.find((s) => s.id === "objective")!;
    assert(
      objective.paragraphs.some((p) => p.includes(String(cfg.startingGold))),
      `${key}: starting Gold matches config (${cfg.startingGold})`,
    );
    const settlement = steps.find((s) => s.id === "settlement")!;
    assert(
      settlement.cards?.some((c) =>
        c.body.includes(`${cfg.maintenance} Gold`),
      ) ?? false,
      `${key}: maintenance matches config (${cfg.maintenance})`,
    );
    const pirates = steps.find((s) => s.id === "pirates")!;
    const mentionsCorrupt = pirates.paragraphs.some((p) =>
      p.includes("corrupt"),
    );
    assertEqual(
      mentionsCorrupt,
      cfg.brokerCorruption,
      `${key}: corrupt broker paragraph matches config`,
    );
    const orders = steps.find((s) => s.id === "orders")!;
    const hasMandateNote = (orders.closingParagraphs ?? []).some((p) =>
      p.includes("mandate"),
    );
    assertEqual(
      hasMandateNote,
      Object.keys(cfg.mandates).length > 0,
      `${key}: mandate note matches config`,
    );
  }
});

test("explainVAT names Tier 1 and Tier 2 artisan wages accurately", () => {
  const s = freshState("monsoon", 12);
  assert(
    explainVAT(s, "Bronze Mirror", 100).steps.some((st) =>
      st.label.includes("Coppersmith wage"),
    ),
    "Bronze Mirror VAT cites Coppersmith wage",
  );
  assert(
    explainVAT(s, "Celadon Ware", 100).steps.some((st) =>
      st.label.includes("Potter wage"),
    ),
    "Celadon Ware VAT cites Potter wage",
  );
  assert(
    explainVAT(s, "Foreign Balm", 130).steps.some((st) =>
      st.label.includes("Perfumer wage"),
    ),
    "Foreign Balm VAT cites Perfumer wage",
  );
  assert(
    explainVAT(s, "Pearl String", 160).steps.some((st) =>
      st.label.includes("Jeweler wage"),
    ),
    "Pearl String VAT cites Jeweler wage",
  );
});

test("explainExpectedPrice reflects Kiln Cellar and Foreign Quarter Pass module discounts", () => {
  const s = freshState("monsoon", 12);
  s.shipLevel = 2;
  equipModule(
    s,
    MODULES.find((m) => m.id === "kiln_cellar")!,
    null,
    [],
  );
  equipModule(
    s,
    MODULES.find((m) => m.id === "foreign_quarter_pass")!,
    null,
    [],
  );
  const clay = explainExpectedPrice(s, "Porcelain Clay");
  assertEqual(clay.min, 6, "Porcelain Clay min 8 - 2 = 6");
  assertEqual(clay.max, 10, "Porcelain Clay max 12 - 2 = 10");
  const pearls = explainExpectedPrice(s, "Pearls");
  assertEqual(pearls.min, 13, "Pearls min 16 - 3 = 13");
  assertEqual(pearls.max, 21, "Pearls max 24 - 3 = 21");
});

test("previewOrder and explainOrderTransportCost match completeOrder across Fleet, Silk, and Charter buffs", () => {
  const s = freshState("monsoon", 12);
  s.shipLevel = 2;
  equipModule(
    s,
    MODULES.find((m) => m.id === "silk_monopoly")!,
    null,
    [],
  );
  equipModule(
    s,
    MODULES.find((m) => m.id === "fleet_of_treasures")!,
    null,
    [],
  );
  applyBoon(
    s,
    BOONS.find((b) => b.id === "exotic_treasures")!,
    [],
  );
  s.inventory["Foreign Balm"] = 5;
  s.inventory["Celadon Ware"] = 5;

  const balmOrder: OrderCard = {
    id: 0,
    demandPort: "Srivijaya Port",
    resources: [{ type: "Foreign Balm", required: 2 }],
    reward: 240,
    totalItems: 2,
    isProductOrder: true,
  };
  s.customerCards = [balmOrder];
  const pBalm = previewOrder(s, balmOrder);
  const bdBalm = explainOrderTransportCost(s, balmOrder);
  assertEqual(
    bdBalm.final,
    pBalm.transport,
    "explain matches preview transport",
  );
  const moneyBefore = s.money;
  completeOrder(s, 0, []);
  assertEqual(
    s.money - moneyBefore,
    pBalm.netProfit,
    "actual money delta matches previewOrder netProfit (Foreign Balm)",
  );

  const celadonOrder: OrderCard = {
    id: 1,
    demandPort: "Fuzhou Port",
    resources: [{ type: "Celadon Ware", required: 1 }],
    reward: 95,
    totalItems: 1,
    isProductOrder: true,
    isBrokerFavor: true,
  };
  const s2 = freshState("open_waters", 5);
  s2.shipLevel = 1;
  equipModule(
    s2,
    MODULES.find((m) => m.id === "bureau_token")!,
    null,
    [],
  );
  applyBoon(
    s2,
    BOONS.find((b) => b.id === "kiln_and_forge_guild")!,
    [],
  );
  s2.inventory["Celadon Ware"] = 3;
  s2.customerCards = [celadonOrder];
  const pCeladon = previewOrder(s2, celadonOrder);
  const m2 = s2.money;
  completeOrder(s2, 1, []);
  assertEqual(
    s2.money - m2,
    pCeladon.netProfit,
    "actual money delta matches previewOrder netProfit (Celadon + Charter buffs + Favor)",
  );
});

test("calcPirateChance and calcEscortCost include boon and module modifiers", () => {
  const s = freshState("monsoon", 1);
  s.money = 200;
  applyBoon(
    s,
    BOONS.find((b) => b.id === "deep_sea_escort_pact")!,
    [],
  );
  s.shipLevel = 1;
  equipModule(
    s,
    MODULES.find((m) => m.id === "persian_dome_compass")!,
    null,
    [],
  );
  // Base 0.28 * 0.5 (pact) * 0.7 (compass) = 0.098
  assert(
    Math.abs(calcPirateChance(s) - 0.098) < 1e-9,
    "calcPirateChance stacks pact and compass",
  );
  // Base 0.15 * 0.5 * 200 = 15
  assertEqual(calcEscortCost(s), 15, "calcEscortCost halves escort rate");
});

test("GLOSSARY covers every item, artisan, boon, and module", () => {
  for (const item of ITEMS) {
    assert(
      typeof GLOSSARY[item] === "string" && GLOSSARY[item].length > 0,
      `GLOSSARY entry missing for item '${item}'`,
    );
  }
  for (const w of WORKER_TYPES) {
    assert(
      typeof GLOSSARY[w.label] === "string" && GLOSSARY[w.label].length > 0,
      `GLOSSARY entry missing for artisan '${w.label}'`,
    );
  }
  for (const b of BOONS) {
    assert(
      typeof GLOSSARY[b.name] === "string" && GLOSSARY[b.name].length > 0,
      `GLOSSARY entry missing for boon '${b.name}'`,
    );
  }
  for (const m of MODULES) {
    assert(
      typeof GLOSSARY[m.name] === "string" && GLOSSARY[m.name].length > 0,
      `GLOSSARY entry missing for module '${m.name}'`,
    );
  }
});

test("guideSections and tipsSections match tier rules and omit defunct shortcuts", () => {
  for (const key of ["fair_winds", "open_waters", "monsoon"] as const) {
    const cfg = DIFFICULTIES[key];
    const guide = guideSections(key);
    assert(Boolean(guide.overview), `${key}: guide has overview`);
    assertEqual(
      guide.overview?.phases.length,
      4,
      `${key}: guide lists 4 voyage phases`,
    );
    assert(
      guide.overview?.objective.includes(String(cfg.rounds)) ?? false,
      `${key}: guide objective cites ${cfg.rounds} rounds`,
    );
    const hasMandates = guide.sections.some((s) => s.id === "mandates");
    assertEqual(
      hasMandates,
      Object.keys(cfg.mandates).length > 0,
      `${key}: Imperial Mandates card matches config`,
    );
    assert(
      !(guide.shortcuts ?? []).some((s) => s.keys === "Ctrl+H"),
      `${key}: defunct Ctrl+H shortcut is absent`,
    );
    const goodsItems =
      guide.sections.find((s) => s.id === "goods")?.items.join(" ") ?? "";
    assertEqual(
      goodsItems.includes("Porcelain Clay"),
      1 in cfg.tierUnlock,
      `${key}: guide goods list matches tier 1 unlock`,
    );
    assertEqual(
      goodsItems.includes("Spices"),
      2 in cfg.tierUnlock,
      `${key}: guide goods list matches tier 2 unlock`,
    );

    const guidePlain = guideText(key);
    for (const s of guide.sections) {
      assert(
        guidePlain.includes(s.title),
        `${key}: guideText contains ${s.title}`,
      );
    }

    const tips = tipsSections(key);
    assertEqual(tips.sections.length, 10, `${key}: 10 strategy tip cards`);
    const tipsPlain = tipsText(key);
    for (const s of tips.sections) {
      assert(
        tipsPlain.includes(s.title),
        `${key}: tipsText contains ${s.title}`,
      );
    }
    const aidText =
      tips.sections.find((s) => s.id === "aid")?.items.join(" ") ?? "";
    assert(
      aidText.includes(`Round ${cfg.rounds}`),
      `${key}: tips aid section cites Round ${cfg.rounds}`,
    );
    assert(
      tipsPlain.includes(`Round ${cfg.rounds}`),
      `${key}: tipsText cites Round ${cfg.rounds}`,
    );

    for (const [docName, doc] of [
      ["guideSections", guide],
      ["tipsSections", tips],
    ] as const) {
      const tabIds = new Set((doc.tabs ?? []).map((t) => t.id));
      assert(tabIds.size > 0, `${key}: ${docName} declares tabs`);
      for (const tab of doc.tabs ?? []) {
        const count = doc.sections.filter((s) => s.tab === tab.id).length;
        assert(count > 0, `${key}: ${docName} tab '${tab.id}' has sections`);
      }
      for (const sec of doc.sections) {
        assert(
          typeof sec.tab === "string" && tabIds.has(sec.tab),
          `${key}: ${docName} section '${sec.id}' belongs to a declared tab`,
        );
      }
    }
  }
});

suite("settlement accounting and barter catalog");

test("purchaseCard records spent Gold in materialCosts without double counting revenue", () => {
  const s = createInitialGameState();
  s.phase = 1;
  s.resourceCards = [
    {
      id: 0,
      port: "Quanzhou Port",
      resources: [{ type: "Hemp", quantity: 3, price: 6 }],
      totalCost: 18,
      isProductCard: false,
    },
  ];
  const logs: string[] = [];
  purchaseCard(s, 0, logs);
  assertEqual(s.materialCosts, 18, "materialCosts tracks Phase 1 purchases");
  assertEqual(s.roundCosts, 18, "roundCosts tracks Phase 1 purchases");
  assertEqual(s.totalCosts, 18, "totalCosts tracks Phase 1 purchases");
});

test("skipUpgrade (endRound) logs actual modified income tax rate with tax modules", () => {
  const logsSmuggler: string[] = [];
  const s1 = createInitialGameState();
  s1.shipLevel = 1;
  s1.phase = 3;
  s1.pirateAttackResolved = true;
  equipModule(
    s1,
    MODULES.find((m) => m.id === "smugglers_hold")!,
    null,
    [],
  );
  s1.roundRevenue = 130;
  finishSettlement(s1, logsSmuggler);
  skipUpgrade(s1, logsSmuggler);
  assert(
    logsSmuggler.some((l) => l.includes("Income Tax Paid (12%): 12 Gold")),
    "Smuggler's Hold logs 12% income tax rate",
  );

  const logsEvasion: string[] = [];
  const s2 = createInitialGameState();
  s2.shipLevel = 1;
  s2.phase = 3;
  s2.pirateAttackResolved = true;
  equipModule(
    s2,
    MODULES.find((m) => m.id === "tax_evasion")!,
    null,
    [],
  );
  s2.roundRevenue = 130;
  finishSettlement(s2, logsEvasion);
  skipUpgrade(s2, logsEvasion);
  assert(
    logsEvasion.some((l) => l.includes("Income Tax Paid (5%): 5 Gold")),
    "Tax Evasion logs 5% income tax rate",
  );
});

test("BARTER_ITEMS covers Gold plus every catalogued good", () => {
  const list = BARTER_ITEMS as readonly string[];
  assert(list.includes("Gold"), "Gold is barterable");
  for (const item of ITEMS) {
    assert(list.includes(item), `${item} is in BARTER_ITEMS`);
  }
  assert(!list.includes("ContrivedItem"), "unknown goods are excluded");
});

const ok = summary();
process.exit(ok ? 0 : 1);
