// =====================================================================
// PortMasters 2 Parallel Release: Lords of the Silk Road
// Game constants. Balance, descriptions, and overall wording come from the
// original PortMasters build this project branches from, with the fixes and
// small clarity edits made since. The project's own name is updated wherever
// it appears in the text (see README.md).
// =====================================================================

import {
  difficultyConfig,
  type Difficulty,
  type DifficultyConfig,
} from "./difficulty";

// Single source of truth for the project's display name. Every screen,
// log line, and metadata tag that shows the game's name should pull from
// this constant rather than hardcoding the string, so a future rebrand
// only has to happen in one place.
export const APP_NAME = "PortMasters 2 Parallel Release";

export const ICONS: Record<string, string> = {
  Gold: "💰",
  Hemp: "🧶",
  Silk: "👘",
  Tea: "🍵",
  "Linen Clothes": "👔",
  "Cotton Clothes": "👕",
  Brocade: "👗",
  Sachet: "🌸",
  "Porcelain Clay": "🧱",
  "Copper Ore": "⛏️",
  "Celadon Ware": "🫖",
  "Bronze Mirror": "🪞",
  Spices: "🌶️",
  Pearls: "🦪",
  "Foreign Balm": "🧴",
  "Pearl String": "📿",
};

export const COLORS: Record<string, string> = {
  Gold: "#D4A017",
  Hemp: "#8B7355",
  Silk: "#DC143C",
  Tea: "#228B22",
  "Linen Clothes": "#D2691E",
  "Cotton Clothes": "#4169E1",
  Brocade: "#8B008B",
  Sachet: "#FF1493",
  "Porcelain Clay": "#8FA5B6",
  "Copper Ore": "#B87333",
  "Celadon Ware": "#6FA292",
  "Bronze Mirror": "#8C7853",
  Spices: "#C1440E",
  Pearls: "#9AA7B1",
  "Foreign Balm": "#C99B6E",
  "Pearl String": "#B9A0E0",
};

// [MANIFEST 16: Colorblind Safe Palette] The set above puts Silk (a
// crimson red) and Tea (a forest green) close enough on the color wheel
// that a red green colorblind captain, the most common form by far, would
// struggle to tell them apart at a glance in the same list. This is a
// second, complete mapping for the same set of goods, built around the
// design technique that actually works for red green colorblindness:
// separate every color by lightness and saturation as well as by hue,
// never by hue alone, and keep any two colors that would clash under
// protanopia or deuteranopia (reds, greens, and browns collapsing toward
// each other) as far apart as possible. Anchored on the Okabe and Ito
// palette, a widely cited set of hues confirmed distinguishable under
// every common form of color vision deficiency. Selecting it changes
// nothing about game rules, balance, or what any other captain sees, only
// how one captain's own client renders a color already being shown to
// them anyway; see useColorPreference in src/lib/useColorPreference.ts
// for where a player turns it on.
export const COLORS_COLORBLIND_SAFE: Record<string, string> = {
  Gold: "#E8A33D",
  Hemp: "#A67C52",
  Silk: "#CC79A7",
  Tea: "#009E73",
  "Linen Clothes": "#0072B2",
  "Cotton Clothes": "#56B4E9",
  Brocade: "#D55E00",
  Sachet: "#F0E442",
  "Porcelain Clay": "#7A93A6",
  "Copper Ore": "#B5651D",
  "Celadon Ware": "#4FA98C",
  "Bronze Mirror": "#7D6852",
  Spices: "#B33F1E",
  Pearls: "#A8B4BD",
  "Foreign Balm": "#C99B6E",
  "Pearl String": "#7B6FA6",
};

// =====================================================================
// Content tiers. The founding trade (tier 0) is what every voyage starts
// with; each charter a difficulty schedules opens the next tier of goods,
// ports, and artisans (see tierUnlock in ./difficulty). Fair Winds never
// leaves tier 0, which is what keeps the entry tier exactly the game it
// has always been.
//
// Tier 2 is the final charter: spices and pearls with their finished goods,
// ports, artisans, boons, and modules. Every tier is authored and priced, so
// a difficulty that unlocks it gains a complete slice of the trade rather
// than an empty label.
// =====================================================================
export const RESOURCES_TIER0 = ["Hemp", "Silk", "Tea"] as const;
export const RESOURCES_TIER1 = ["Porcelain Clay", "Copper Ore"] as const;
export const RESOURCES_TIER2 = ["Spices", "Pearls"] as const;
export const RESOURCES = [
  ...RESOURCES_TIER0,
  ...RESOURCES_TIER1,
  ...RESOURCES_TIER2,
] as const;

export const PRODUCTS_TIER0 = [
  "Linen Clothes",
  "Cotton Clothes",
  "Brocade",
  "Sachet",
] as const;
export const PRODUCTS_TIER1 = ["Bronze Mirror", "Celadon Ware"] as const;
export const PRODUCTS_TIER2 = ["Foreign Balm", "Pearl String"] as const;
export const PRODUCTS = [
  ...PRODUCTS_TIER0,
  ...PRODUCTS_TIER1,
  ...PRODUCTS_TIER2,
] as const;
// Every tradable good across every tier, unlocked or not. This is the
// catalogue the cargo hold is built from, so a key exists for each good from
// the moment a voyage starts and no write can ever land on an absent key.
export const ITEMS = [...RESOURCES, ...PRODUCTS] as const;

// The stock a captain begins a voyage with. Anything not named here starts at
// zero; the hold is filled in from ITEMS rather than listed by hand, so a good
// a charter introduces is always represented.
export const STARTING_STOCK: Record<string, number> = {
  Hemp: 8,
  Silk: 5,
  Tea: 3,
};

// Anything a captain can put up for barter: Gold plus every raw material
// and finished good. Kept separate from RESOURCES/PRODUCTS (rather than
// folding Gold into one of those) so the existing buying/inventory
// listings that iterate those two arrays don't suddenly pick up Gold.
export const BARTER_ITEMS = ["Gold", ...RESOURCES, ...PRODUCTS] as const;
export const PORTS_TIER0 = [
  "Quanzhou Port",
  "Guangzhou Port",
  "Ningbo Port",
  "Yangzhou Port",
  "Hangzhou Port",
] as const;
export const PORTS_TIER1 = ["Fuzhou Port", "Goryeo Port"] as const;
export const PORTS_TIER2 = ["Srivijaya Port", "Dashi Port"] as const;

export const RECIPES: Record<
  string,
  { materials: Record<string, number>; value: number; worker_type: string }
> = {
  "Linen Clothes": { materials: { Hemp: 2 }, value: 15, worker_type: "weaver" },
  "Cotton Clothes": {
    materials: { Hemp: 2, Silk: 1 },
    value: 35,
    worker_type: "weaver",
  },
  Brocade: { materials: { Silk: 3 }, value: 60, worker_type: "master" },
  Sachet: {
    materials: { Silk: 1, Tea: 2 },
    value: 80,
    worker_type: "sachet_maker",
  },
  "Bronze Mirror": {
    materials: { "Copper Ore": 3 },
    value: 45,
    worker_type: "coppersmith",
  },
  "Celadon Ware": {
    materials: { "Porcelain Clay": 3 },
    value: 65,
    worker_type: "potter",
  },
  "Foreign Balm": {
    materials: { Spices: 2, Silk: 1 },
    value: 85,
    worker_type: "perfumer",
  },
  "Pearl String": {
    materials: { Pearls: 2, Silk: 1 },
    value: 105,
    worker_type: "jeweler",
  },
};

export const COMMODITIES: Record<
  string,
  { ports: string[]; basePrice: [number, number] }
> = {
  Hemp: { ports: ["Quanzhou Port", "Ningbo Port"], basePrice: [3, 6] },
  Silk: { ports: ["Hangzhou Port", "Yangzhou Port"], basePrice: [6, 10] },
  Tea: { ports: ["Guangzhou Port", "Quanzhou Port"], basePrice: [10, 14] },
  "Porcelain Clay": {
    ports: ["Quanzhou Port", "Fuzhou Port"],
    basePrice: [8, 12],
  },
  "Copper Ore": {
    ports: ["Guangzhou Port", "Goryeo Port"],
    basePrice: [10, 15],
  },
  Spices: { ports: ["Srivijaya Port", "Dashi Port"], basePrice: [14, 20] },
  Pearls: {
    ports: ["Guangzhou Port", "Srivijaya Port"],
    basePrice: [16, 24],
  },
};

export const PRODUCT_PRICES: Record<string, [number, number]> = {
  "Linen Clothes": [30, 42],
  "Cotton Clothes": [50, 65],
  Brocade: [70, 90],
  Sachet: [95, 120],
  "Bronze Mirror": [55, 72],
  "Celadon Ware": [78, 100],
  "Foreign Balm": [100, 130],
  "Pearl String": [125, 160],
};

// Relative draw weights for the port market, not probabilities: the engine
// normalizes them across whichever resources are currently unlocked (see
// genResourceCard). Weights rather than fixed probabilities is what keeps the
// founding trio at exactly 0.40 / 0.35 / 0.25 while tier 0 is all that is
// open, so Fair Winds draws precisely the market it always did, while the
// newer goods stay rarer than the staples once a charter opens.
export const RESOURCE_WEIGHTS: Record<string, number> = {
  Hemp: 40,
  Silk: 35,
  Tea: 25,
  "Porcelain Clay": 14,
  "Copper Ore": 12,
  Spices: 8,
  Pearls: 6,
};

// The artisan roster. Each type belongs to a content tier and is only
// hirable once that tier's charter has opened. WAGES is derived from this
// rather than repeated, so a wage can never drift between the two.
export type WorkerTypeId =
  | "weaver"
  | "master"
  | "sachet_maker"
  | "coppersmith"
  | "potter"
  | "perfumer"
  | "jeweler";

export type WorkerType = {
  id: WorkerTypeId;
  label: string;
  plural: string;
  icon: string;
  wage: number;
  tier: number;
};

export const WORKER_TYPES: WorkerType[] = [
  {
    id: "weaver",
    label: "Weaver",
    plural: "Weavers",
    icon: "👩‍🔧",
    wage: 8,
    tier: 0,
  },
  {
    id: "master",
    label: "Master Weaver",
    plural: "Masters",
    icon: "👩‍🎨",
    wage: 12,
    tier: 0,
  },
  {
    id: "sachet_maker",
    label: "Sachet Maker",
    plural: "Makers",
    icon: "🌸",
    wage: 20,
    tier: 0,
  },
  {
    id: "coppersmith",
    label: "Coppersmith",
    plural: "Coppersmiths",
    icon: "🪞",
    wage: 12,
    tier: 1,
  },
  {
    id: "potter",
    label: "Potter",
    plural: "Potters",
    icon: "🫖",
    wage: 14,
    tier: 1,
  },
  {
    id: "perfumer",
    label: "Perfumer",
    plural: "Perfumers",
    icon: "🧴",
    wage: 18,
    tier: 2,
  },
  {
    id: "jeweler",
    label: "Jeweler",
    plural: "Jewelers",
    icon: "📿",
    wage: 24,
    tier: 2,
  },
];

export const WORKER_TYPE_IDS: WorkerTypeId[] = WORKER_TYPES.map((w) => w.id);

export function workerType(id: string): WorkerType | undefined {
  return WORKER_TYPES.find((w) => w.id === id);
}

export const WAGES: Record<string, number> = Object.fromEntries(
  WORKER_TYPES.map((w) => [w.id, w.wage]),
);

// Reputation a captain gains for lending Gold to another captain short on
// funds, scaled to the amount so a token loan doesn't pay the same as
// bailing someone out completely. Floored at 1 so even a small loan is
// worth something.
export const AID_REPUTATION_PER_GOLD = 1 / 5;

// The most Reputation one captain can earn in a single voyage from helping
// others, counting lending (AID_REPUTATION_PER_GOLD above) and backing
// (BACKING_REPUTATION_PER_GOLD below) together.
//
// Why there is a ceiling at all: without one this was the only exploit in
// the game that needed no tampering. Two captains agree in chat, one
// requests a large loan, the other grants it and banks a fifth of it as
// Reputation, and the borrower hands the Gold straight back. aid:post
// accepts any whole number, so the pair could repeat that until Reputation
// stopped meaning anything. Capping the total rather than a single loan is
// what closes it: splitting one large loan into ten small ones earns
// exactly the same.
//
// Why it is derived rather than written down: a sixteen round Monsoon
// voyage offers twice the chances to help that an eight round Fair Winds
// one does, and holds far more Gold by its midpoint. One fixed number for
// all three tiers is either mean to the long voyage or generous to the
// short one. Scaling with the tier's own length lets the ceiling breathe,
// and means a tier added later gets a sensible allowance without anyone
// remembering to come back here.
//
// The base covers a captain who is generous early in a short voyage; the
// per round term is what a long voyage adds on top. At the shipped tiers
// that works out to 96, 120 and 144, each worth five times its own number
// in Gold lent, or ten times in Gold pledged and returned whole.
//
// On the longest tier this does pass 100, the Successful Merchant rating.
// That is deliberate and not the loophole it looks like: Reputation earned
// this way requires Gold, and Gold has to be traded for first. A captain
// cannot lend their way up the ladder without having earned the stake to
// lend, so the ladder still measures trading.
const HELPER_REPUTATION_BASE = 48;
const HELPER_REPUTATION_PER_ROUND = 6;

export function helperReputationCapFor(difficulty: unknown): number {
  return (
    HELPER_REPUTATION_BASE +
    HELPER_REPUTATION_PER_ROUND * difficultyConfig(difficulty).rounds
  );
}

export type Boon = {
  id: string;
  name: string;
  icon: string;
  desc: string;
  modifiers: Record<string, number>;
};

export const BOONS_TIER0: Boon[] = [
  {
    id: "silk_wind",
    name: "Silk Winds",
    icon: "🌬️",
    desc: "Freight for Silk & Silk products is halved this round.",
    modifiers: { transport_silk_discount: 0.5 },
  },
  {
    id: "favorable_tides",
    name: "Favorable Tides",
    icon: "🌊",
    desc: "Base freight reduced by 4 Gold this round.",
    modifiers: { transport_flat_discount: 4 },
  },
  {
    id: "merchant_charm",
    name: "Merchant's Charm",
    icon: "✨",
    desc: "15% discount on all port purchases this round.",
    modifiers: { purchase_discount: 0.15 },
  },
  {
    id: "artisan_inspiration",
    name: "Artisan's Inspiration",
    icon: "🔨",
    desc: "All artisans produce +1 extra item this round.",
    modifiers: { worker_bonus_production: 1 },
  },
  {
    id: "emergency_loan",
    name: "Emergency Loan",
    icon: "💰",
    desc: "Gain 40 Gold immediately. No strings attached.",
    modifiers: { instant_gold: 40 },
  },
  {
    id: "tax_shelter",
    name: "Tax Shelter",
    icon: "📜",
    desc: "Income tax rate reduced to 5% this round.",
    modifiers: { income_tax_override: 0.05 },
  },
  {
    id: "hemp_monopoly",
    name: "Hemp Monopoly",
    icon: "🧶",
    desc: "Hemp purchase prices reduced by 2 Gold per unit.",
    modifiers: { hemp_price_reduction: 2 },
  },
  {
    id: "master_apprentice",
    name: "Master's Apprentice",
    icon: "🎓",
    desc: "All artisan wages are halved this round.",
    modifiers: { hire_discount: 0.5 },
  },
];

// Drafted only once the first charter has opened, so they can lean on the
// goods it brings without ever appearing in a voyage that has no use for them.
export const BOONS_TIER1: Boon[] = [
  {
    id: "farsight",
    name: "Farsight",
    icon: "🔮",
    desc: "Reveals one Broker's rumor for free this round.",
    modifiers: { free_intel: 1 },
  },
  {
    id: "kiln_and_forge_guild",
    name: "Kiln and Forge Guild",
    icon: "🏮",
    desc: "Celadon Ware & Bronze Mirror orders pay 15% more this round.",
    modifiers: { charter_order_bonus: 0.15 },
  },
  {
    id: "frontier_tariff_relief",
    name: "Frontier Tariff Relief",
    icon: "🧾",
    desc: "VAT on finished goods is halved this round.",
    modifiers: { vat_discount: 0.5 },
  },
];

export const BOONS_TIER2: Boon[] = [
  {
    id: "exotic_treasures",
    name: "Exotic Treasures",
    icon: "💎",
    desc: "Foreign Balm & Pearl String orders pay 15% more this round.",
    modifiers: { exotic_order_bonus: 0.15 },
  },
  {
    id: "deep_sea_escort_pact",
    name: "Deep Sea Escort Pact",
    icon: "🛡️",
    desc: "Escort cost halved; pirate risk halved this round.",
    modifiers: { escort_discount: 0.5, pirate_risk_discount: 0.5 },
  },
  {
    id: "merchants_converge",
    name: "Merchants Converge",
    icon: "🛍️",
    desc: "One extra trade order appears this round's board.",
    modifiers: { extra_order: 1 },
  },
];

export const BOONS: Boon[] = [...BOONS_TIER0, ...BOONS_TIER1, ...BOONS_TIER2];

export type Module = { id: string; name: string; icon: string; desc: string };

export const MODULES_TIER0: Module[] = [
  {
    id: "smugglers_hold",
    name: "Smuggler's Hold",
    icon: "🏴‍☠️",
    desc: "Purchase costs 15% lower. Income Tax +20%.",
  },
  {
    id: "bulk_hauler",
    name: "Bulk Hauler Rigging",
    icon: "🏗️",
    desc: "Freight is 1 Gold cheaper per item. Ship upgrades cost +15 Gold.",
  },
  {
    id: "artisans_workshop",
    name: "Artisan's Workshop",
    icon: "🛠️",
    desc: "Artisans produce +1 item. Wages +20%.",
  },
  {
    id: "tax_evasion",
    name: "Tax Evasion Ledger",
    icon: "📕",
    desc: "Income Tax & VAT halved. 15% chance to lose 20 Gold on order complete (Audit).",
  },
  {
    id: "silk_monopoly",
    name: "Silk Road Monopoly",
    icon: "👘",
    desc: "Freight on Silk & Silk products is 0. Silk & Silk product orders yield +20% reward.",
  },
  {
    id: "brokers_network",
    name: "Broker's Network",
    icon: "🕵️",
    desc: "Intel costs 2 Gold. Reveals 2 rumors per purchase.",
  },
  {
    id: "salvage_crane",
    name: "Salvage Crane",
    icon: "♻️",
    desc: "30% chance to refund freight on order complete.",
  },
  {
    id: "overdrive_engine",
    name: "Overdrive Engine",
    icon: "⚙️",
    desc: "Freight is 5 Gold cheaper. Maintenance +10 Gold.",
  },
];

// Drafted only once the first charter has opened, same as BOONS_TIER1.
export const MODULES_TIER1: Module[] = [
  {
    id: "bureau_token",
    name: "Maritime Bureau Token",
    icon: "🎫",
    desc: "Charter goods (Porcelain Clay, Copper Ore, Bronze Mirror, Celadon Ware) pay +10% on orders.",
  },
  {
    id: "kiln_cellar",
    name: "Kiln Cellar",
    icon: "🔥",
    desc: "Porcelain Clay and Copper Ore cost 2 Gold less per unit.",
  },
  {
    id: "ocean_relay",
    name: "Ocean Interpreter",
    icon: "📡",
    desc: "Broker's Whisper reveals 1 extra rumor at no extra cost.",
  },
];

export const MODULES_TIER2: Module[] = [
  {
    id: "foreign_quarter_pass",
    name: "Foreign Quarter Pass",
    icon: "🪪",
    desc: "Spices and Pearls cost 3 Gold less per unit.",
  },
  {
    id: "persian_dome_compass",
    name: "Persian Dome Compass",
    icon: "🧿",
    desc: "Pirate raid risk reduced by 30%.",
  },
  {
    id: "fleet_of_treasures",
    name: "Fleet of Treasures",
    icon: "⛵",
    desc: "Freight on Foreign Balm & Pearl String orders is 3 Gold cheaper per unit.",
  },
];

export const MODULES: Module[] = [
  ...MODULES_TIER0,
  ...MODULES_TIER1,
  ...MODULES_TIER2,
];

// Voyage length, raid odds, the escort fee, and how many cards each board
// rolls all used to be flat constants in this file. They vary by difficulty
// tier now, so they live in ./difficulty instead; the fair_winds tier carries
// the exact values this file used to hold. The starting fixed cost, ship
// upgrade cost ladder, and intel cost still live directly on the initial
// GameState (see createInitialGameState in ./types.ts).

// How a single voyage's final Reputation reads on the Endgame screen (see
// merchantRatingForScore in engine.ts). Ordered highest threshold first so
// the lookup is a plain first match scan; the last entry's minScore of 0
// is the catch all floor. The top entry also doubles as the threshold for
// the "king_of_silk_road" merit in src/lib/game/merits.ts, so retuning it
// here moves both places at once instead of drifting apart.
export type MerchantRating = { minScore: number; icon: string; label: string };
export const MERCHANT_RATINGS: MerchantRating[] = [
  { minScore: 300, icon: "👑", label: "King of Silk Road" },
  { minScore: 200, icon: "🏆", label: "Maritime Tycoon" },
  { minScore: 100, icon: "⭐", label: "Successful Merchant" },
  { minScore: 50, icon: "👍", label: "Qualified Trader" },
  { minScore: 0, icon: "🌊", label: "Novice Merchant" },
];

// Broker's Favor: a Renown gated, once per voyage skill a captain invokes in
// Phase 2 to summon one extra guaranteed trade order for a chosen quantity of
// a good they are already holding, so a hold full of otherwise unsellable
// stock still has a buyer. Unlocks at Renown Level 5 (the Trade Officer
// tier, see src/lib/game/legacy.ts). A captain may ask for any quantity up
// to their full hold; the Broker's commission (see brokersFavorCommission in
// engine.ts) is a saturating curve rather than a flat rate, so net payout
// approaches this cap but can never exceed it, no matter how large the ask.
export const BROKERS_FAVOR_UNLOCK_LEVEL = 5;
export const BROKERS_FAVOR_PAYOUT_CAP = 200;

// [MANIFEST 02: Word on the Docks] A room wide race, layered alongside the
// scheduled Imperial Mandates above rather than replacing them: whichever
// captain is first in the harbor to complete this many trade orders across
// the whole voyage (cumulative, not per round, see GameState.
// totalOrdersCompleted) wins a flat Gold reward, announced to the room the
// moment it happens. Deliberately tier independent, same reward and same
// threshold on every difficulty, since the point is a spontaneous race
// between real captains, not one more dial to retune per tier.
export const WORD_ON_THE_DOCKS_THRESHOLD = 5;
export const WORD_ON_THE_DOCKS_REWARD = 25;

// [MANIFEST 03: Tidewatch Alerts] Deliberately not a difficulty dial: this
// never changes voyage length, card count baseline, or which tier's content
// is visible, all of which stay entirely the host's choice (see
// difficulty.ts). Once every active captain's own reported Reputation
// (GameState.score) sums past this, room wide, the harbor takes notice of a
// bustling crew and every captain's Phase 1 board gets one extra card for
// the rest of the voyage. A one time, one direction flip per voyage, purely
// additive on top of whatever the difficulty tier's own charter schedule is
// already doing, and never subtracted back out. See the game:status handler
// in src/server/realtime.ts for where the combined total is actually read.
export const TIDEWATCH_SURGE_THRESHOLD = 500;

// [MANIFEST 04: Convoy Ventures] A pooled, multi captain investment: gold
// only (see the ConvoyVenture Prisma model), too large a target for one
// captain to fund comfortably alone, open to contributions from anyone in
// the room until its deadline round. Fills the instant contributions reach
// targetGold, splitting a reward (targetGold times the payout multiplier)
// across every contributor in exact proportion to what they put in. Missing
// the deadline instead pays every contributor back only a fraction of their
// own stake, so joining one is a real wager on the room finishing it, not a
// free favor with no downside. See src/server/realtime.ts for where a
// venture is actually posted, contributed to, and resolved.
export const CONVOY_VENTURE_MIN_TARGET = 150;
export const CONVOY_VENTURE_MAX_TARGET = 2000;
export const CONVOY_VENTURE_MIN_ROUNDS_AHEAD = 1;
export const CONVOY_VENTURE_MAX_ROUNDS_AHEAD = 6;
export const CONVOY_VENTURE_PAYOUT_MULTIPLIER = 1.5;
export const CONVOY_VENTURE_FAILURE_REFUND_RATE = 0.5;
// [MANIFEST 04 fix] No single captain may ever fund more than this share of
// a venture's own target, on their own. Without this, a captain could post
// a venture and instantly fill it entirely with their own Gold, alone,
// which is worse than the original repeat fill exploit: it still prints a
// bounded amount of free Gold, and it burns the whole room's one shared
// chance for the voyage in the process, locking every other captain out
// for personal gain instead of the room's. Capping each contributor's own
// share below half is what actually forces at least one other captain to
// genuinely take part before a venture can ever fill.
export const CONVOY_VENTURE_MAX_CONTRIBUTOR_SHARE = 0.5;

// [MANIFEST 05: Backing] A third captain can cosign part of an existing
// loan between two others, pledging their own Gold as a safety net for the
// lender. The pledge is escrowed immediately, the same moment every other
// commitment in this game is (a barter offer, an aid loan, a Convoy
// Venture contribution), and is only ever spent if the loan actually
// defaults, up to whatever the backer pledged. If the loan is repaid in
// full and the backing is never called on, the backer gets their whole
// pledge back, plus a small Reputation bonus for having genuinely put
// Gold at risk that paid off, half of what the lender themselves earns per
// Gold lent (see AID_REPUTATION_PER_GOLD), since backing is a supporting
// role, not the primary loan.
export const BACKING_REPUTATION_PER_GOLD = AID_REPUTATION_PER_GOLD / 2;

// =====================================================================
// Player facing copy. The wording is preserved from the original game; the
// numbers are not baked in any more, because they now depend on the room's
// difficulty tier (see ./difficulty). Every figure a captain could act on
// (voyage length, raid odds, escort fee, mandate rounds) is derived from the
// tier's config, so the guide can never quote a number the engine doesn't use.
// =====================================================================

// "a 20% chance", or "a 22% chance that rises to 30% past the midpoint" on a
// tier whose raid odds step up at the halfway mark.
function raidCopy(cfg: DifficultyConfig): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const [first, second] = cfg.pirateChance;
  return second === undefined || second === first
    ? `a ${pct(first)} chance`
    : `a ${pct(first)} chance that rises to ${pct(second)} past the midpoint`;
}

function escortPct(cfg: DifficultyConfig): string {
  return `${Math.round(cfg.escortCostRate * 100)}%`;
}

function mandateRounds(cfg: DifficultyConfig): number[] {
  return Object.keys(cfg.mandates)
    .map(Number)
    .sort((a, b) => a - b);
}

export type GuideTone = "sea" | "emerald" | "amber" | "rose" | "violet" | "sky";

type TutorialCard = {
  title: string;
  body: string;
  tone: GuideTone;
  icon?: string;
};

export type TutorialCallout = {
  tone: GuideTone | "danger";
  body: string;
};

type TutorialStep = {
  id: string;
  title: string;
  shortTitle: string;
  paragraphs: string[];
  subnote?: string;
  cards?: TutorialCard[];
  cardColumns?: 2 | 3;
  callout?: TutorialCallout;
  bullets?: string[];
  closingParagraphs?: string[];
  kbdHint?: { keys: string[]; text: string };
};

type GuideTab = {
  id: string;
  label: string;
};

export type GuideSection = {
  id: string;
  tab?: string;
  icon: string;
  title: string;
  tone: GuideTone;
  items: string[];
  ordered?: boolean;
  /** Desktop grid column span inside its tab/grid (defaults to 1). */
  colSpan?: 1 | 2 | 3;
};

type GuidePhaseSummary = {
  step: string;
  label: string;
  detail: string;
  subnote?: string;
};

export type GuideDocument = {
  tabs?: GuideTab[];
  overview?: {
    watersLabel: string;
    watersSummary: string;
    objective: string;
    phasesTitle: string;
    phases: GuidePhaseSummary[];
  };
  sections: GuideSection[];
  shortcuts?: { keys: string; label: string }[];
  closingNote?: string;
};

export function tutorialSteps(difficulty: Difficulty): TutorialStep[] {
  const cfg = difficultyConfig(difficulty);
  const mandates = mandateRounds(cfg);
  const maxTier = Math.max(0, ...Object.keys(cfg.tierUnlock).map(Number));
  const unlockedWages = WORKER_TYPES.filter((w) => w.tier <= maxTier).map(
    (w) => w.wage,
  );
  const minWage = Math.min(...unlockedWages);
  const maxWage = Math.max(...unlockedWages);
  return [
    {
      id: "welcome",
      shortTitle: "Welcome aboard",
      title: "⚓ Welcome aboard",
      paragraphs: [
        `${APP_NAME} puts you on the ancient Silk Road. ${cfg.rounds} rounds, limited Gold, and rival merchants competing at every port.`,
        `These waters are **${cfg.name}**: ${cfg.tagline}`,
        `The rules are easy to pick up, but money is tight early on and a string of bad calls compounds quickly. This covers the basics that catch new captains out most.`,
      ],
      subnote: "Two minutes to read. Saves a lot of frustrated restarts.",
    },
    {
      id: "objective",
      shortTitle: "Sea Master & solvency",
      title: "🏆 What you're playing for",
      paragraphs: [
        `After ${cfg.rounds} rounds, the captain with the highest Reputation wins the title of **Sea Master**. Reputation comes from trading profits, completed orders, and helping other captains.`,
        `One rule overrides everything else: **do not go bankrupt**. Hit zero Gold when bills come due and your voyage ends immediately. There is no coming back from it.`,
        `Starting Gold is **${cfg.startingGold}**. That is enough to get going, but not enough to be careless with.`,
      ],
    },
    {
      id: "phases",
      shortTitle: "How a round works",
      title: "🔄 How a round works",
      paragraphs: [
        `Each of the ${cfg.rounds} rounds opens with a Boon draft and runs through four core phases, with Bartering and Artisan Crew in between:`,
      ],
      cardColumns: 3,
      cards: [
        {
          title: "1️⃣ Buy",
          body: "Stock up at port markets",
          tone: "emerald",
        },
        {
          title: "🤝 Barter",
          body: "Swap goods with other captains",
          tone: "amber",
        },
        {
          title: "👥 Crew",
          body: "Hire artisans and assign tasks",
          tone: "sea",
        },
        {
          title: "2️⃣ Trade",
          body: "Sell to waiting buyers",
          tone: "sky",
        },
        {
          title: "3️⃣ Settle",
          body: "Goods arrive, pirates roll, bills come due",
          tone: "amber",
        },
        {
          title: "4️⃣ Upgrade",
          body: "Upgrade your ship and rig modules",
          tone: "rose",
        },
      ],
      kbdHint: {
        keys: ["Ctrl+N"],
        text: "Ctrl+N advances to the next phase without clicking.",
      },
    },
    {
      id: "buying",
      shortTitle: "Phase 1: Buying",
      title: "🏪 Phase 1: Buying",
      paragraphs: [
        `The port market opens with Hemp, Silk, and Tea${maxTier >= 1 ? " (with rarer Charter goods unlocking later in the voyage)" : ""} at prices that shift every round. Buy now, barter if you need to, then sell in Phase 2. That is the core loop.`,
        `One thing worth knowing about: the **Broker**. Pay a small fee for a demand rumor and a matching trade order is *guaranteed* to appear when Phase 2 opens. Useful when you have stocked a particular good and want to make sure a buyer shows up.`,
      ],
      callout: {
        tone: "amber",
        body: "💡 For the first two or three rounds, stick to raw materials. They sell the same round you buy them. No waiting and no risk.",
      },
    },
    {
      id: "bartering",
      shortTitle: "Bartering",
      title: "🤝 Bartering",
      paragraphs: [
        `Right after buying, there's a short window where captains can trade directly with each other instead of through the market. Post an offer, like Hemp you don't need for Silk you do, and any other captain in the harbor can accept it with one click.`,
        `It is the easiest way to recover from a bad draw. All Tea and no Silk, with a Sachet order already on the board? Someone else in the harbor has probably drawn the opposite problem.`,
      ],
      callout: {
        tone: "amber",
        body: "A few ground rules: you can't offer an item for itself, both amounts have to be whole numbers of at least one, and you can never offer more than you currently have. The moment you post an offer, that amount is set aside until someone takes it or you cancel it.",
      },
      closingParagraphs: [
        "Nobody has to barter. If nothing on the board interests you, or nobody is offering anything, just move on to the next phase.",
      ],
    },
    {
      id: "orders",
      shortTitle: "Phase 2: Orders",
      title: "📋 Phase 2: Filling orders",
      paragraphs: [
        `Trade orders appear and you match your cargo to them. Each one shows the goods needed, the reward, and the freight cost. Your net gain is whatever is left after freight and tax.`,
        `You can fill as many orders as your cargo allows in a single phase.`,
      ],
      callout: {
        tone: "sky",
        body: `📌 **Finished goods** (Linen Clothes, Cotton Clothes, Brocade, Sachet${maxTier >= 1 ? ", plus Charter specialties later on" : ""}) pay two to three times more than raw materials. The catch is they need artisans, and goods queued this round finish in Phase 3, ready to sell next round.`,
      },
      closingParagraphs: mandates.length
        ? [
            `📜 On round${mandates.length === 1 ? "" : "s"} ${mandates.join(", ")} the Emperor commissions a **mandate**: one large order at a fixed reward, and the only order exempt from VAT. It often asks for more than one captain's own stock can cover, so plan to barter or borrow to fill it.`,
          ]
        : undefined,
    },
    {
      id: "artisans",
      shortTitle: "The artisan trap",
      title: "⚠️ The artisan trap",
      paragraphs: [
        `Artisans turn raw materials into high value finished goods and collect wages at each Phase 3. That part is simple. What catches most new players is this:`,
      ],
      callout: {
        tone: "danger",
        body: "Assign a task this round.\nFinished goods arrive at Phase 3, ready to sell next round.",
      },
      closingParagraphs: [
        `Weavers (8 Gold), Master Weavers (12 Gold), and Sachet Makers (20 Gold)${maxTier >= 1 ? " plus Charter artisans unlocked later" : ""} all charge wages **every round**, even when idle. Only hire once you have enough Gold to cover at least two rounds of wages alongside your other bills.`,
      ],
    },
    {
      id: "pirates",
      shortTitle: "Pirates at Phase 3",
      title: "🏴‍☠️ Pirates at Phase 3",
      paragraphs: [
        `Before the bills below come due each round, there's ${raidCopy(cfg)} that pirates find your ship and take every coin you're carrying.`,
        `You get one choice before that roll happens: hire an escort for ${escortPct(cfg)} of your current Gold and sail through guaranteed safe, or set sail anyway and keep the Gold if the pirates don't show.`,
        ...(cfg.brokerCorruption
          ? [
              "In these waters a broker can be corrupt. The rumor you buy is still true and still arrives, always, but a corrupt one also leaks your position to the pirates. The log says so plainly when it happens, and the odds you see already include it.",
            ]
          : []),
      ],
      callout: {
        tone: "amber",
        body: "💡 The escort costs a share of whatever you're carrying that round, so it's cheapest exactly when you have the least to protect. Often worth it once your funds are already thin.",
      },
    },
    {
      id: "settlement",
      shortTitle: "Phase 3: Settlement",
      title: "💸 Phase 3: Settlement",
      paragraphs: ["Once the pirates are dealt with, two bills come due:"],
      cardColumns: 2,
      cards: [
        {
          icon: "🔧",
          title: "Ship Maintenance",
          body: `${cfg.maintenance} Gold, every round, fixed`,
          tone: "sky",
        },
        {
          icon: "👥",
          title: "Artisan Wages",
          body: `${minWage} to ${maxWage} Gold per artisan per round`,
          tone: "rose",
        },
      ],
      closingParagraphs: [
        "The **Dues** tab in your status sidebar shows exactly what is owed. Check it before spending anything.",
        "Coming up short isn't the end on its own. Right there on the settlement screen, you can ask another captain in the harbor for a loan, and they can send it to you on the spot if they've got the Gold to spare. Just repay it before the voyage's last round ends, or it comes out of your funds automatically and goes straight to them.",
      ],
    },
    {
      id: "ready",
      shortTitle: "You are ready",
      title: "🚢 You are ready",
      paragraphs: ["Keep these points in mind as you play:"],
      bullets: [
        "Start with raw material orders. Fast money, no complications.",
        "Always keep at least **30 Gold above** what Phase 3 will cost you.",
        "Hire artisans only when you can cover **two full rounds of wages**.",
        "Phase 4 ship upgrades compound quickly. Do not skip them.",
        "Caught short by pirates or a bad round? Ask the harbor for a loan before you assume the voyage is over.",
        "Every voyage's final Reputation becomes Renown on your account, forever, win or lose. Check your Captain's Legacy any time from the Lobby.",
      ],
      kbdHint: {
        keys: ["Ctrl+S", "F1"],
        text: "Ctrl+S saves your run · F1 opens the full guide.",
      },
      callout: {
        tone: "emerald",
        body: "**Good winds and good margins, Captain. ⚓**",
      },
    },
  ];
}

export function guideSections(difficulty: Difficulty): GuideDocument {
  const cfg = difficultyConfig(difficulty);
  const mandates = mandateRounds(cfg);
  const maxTier = Math.max(0, ...Object.keys(cfg.tierUnlock).map(Number));
  const rawList = [
    ...RESOURCES_TIER0,
    ...(maxTier >= 1 ? RESOURCES_TIER1 : []),
    ...(maxTier >= 2 ? RESOURCES_TIER2 : []),
  ]
    .map(
      (r) =>
        `${r} (${COMMODITIES[r].basePrice[0]} to ${COMMODITIES[r].basePrice[1]}💰)`,
    )
    .join(", ");
  const productList = [
    ...PRODUCTS_TIER0,
    ...(maxTier >= 1 ? PRODUCTS_TIER1 : []),
    ...(maxTier >= 2 ? PRODUCTS_TIER2 : []),
  ]
    .map((p) => `${p} (${PRODUCT_PRICES[p][0]} to ${PRODUCT_PRICES[p][1]}💰)`)
    .join(", ");
  const workerSummary = WORKER_TYPES.filter((w) => w.tier <= maxTier).map(
    (w) => {
      const crafts = Object.entries(RECIPES)
        .filter(
          ([, r]) =>
            r.worker_type === w.id ||
            (w.id === "master" && r.worker_type === "weaver"),
        )
        .map(([name]) => name)
        .join(", ");
      const unlockNote =
        w.tier > 0 ? ` (unlocks Round ${cfg.tierUnlock[w.tier]})` : "";
      return `${w.label} (${w.wage} Gold/Round${unlockNote}): Makes ${crafts}`;
    },
  );
  return {
    tabs: [
      { id: "basics", label: "Basics" },
      { id: "trade", label: "Trade & Risk" },
      { id: "harbor", label: "Harbor" },
      { id: "loans", label: "Loans & Legacy" },
    ],
    overview: {
      watersLabel: `${cfg.icon} ${cfg.name}`,
      watersSummary: cfg.summary,
      objective: `Play ${cfg.rounds} rounds, accumulate wealth and Reputation!`,
      phasesTitle: "🌊 Round Phases",
      phases: [
        {
          step: "1",
          label: "Port Purchase",
          detail: "buy resources at ports (plus Broker rumors)",
          subnote:
            "↳ Each round opens with a Boon draft; Bartering and Artisan Crew follow buying",
        },
        {
          step: "2",
          label: "Trade Transaction",
          detail: "complete orders",
        },
        {
          step: "3",
          label: "Settlement",
          detail:
            "production lands, pirates may strike, then wages and maintenance come due (ask for a loan if you're short)",
        },
        {
          step: "4",
          label: "Shipyard & Modules",
          detail: "upgrade ship and draft or swap modules",
        },
      ],
    },
    sections: [
      {
        id: "goods",
        tab: "basics",
        icon: "📦",
        title: "Goods System",
        tone: "emerald",
        items: [`Raw Materials: ${rawList}`, `Finished Goods: ${productList}`],
      },
      {
        id: "workers",
        tab: "basics",
        icon: "👥",
        title: "Artisan System",
        tone: "sea",
        items: workerSummary,
      },
      {
        id: "taxes",
        tab: "basics",
        icon: "🧾",
        title: "Tax System",
        tone: "rose",
        items: [
          "VAT: 5% on finished product profit margin (Imperial Mandates are exempt)",
          "Income Tax: 10% on round net profit",
        ],
      },
      {
        id: "modules",
        tab: "basics",
        icon: "🔧",
        title: "Ship Modules",
        tone: "sky",
        items: [
          "Phase 4: Upgrade your ship to unlock Module Slots",
          "Draft powerful modules to create unique synergies",
          "Swap modules (once per round) to adapt to your current run!",
        ],
      },
      {
        id: "broker",
        tab: "trade",
        icon: "🔮",
        title: "Broker's Whisper & Favor",
        tone: "violet",
        items: [
          'Phase 1: Click "Broker\'s Rumor Board" to open the window',
          'Spend 5 Gold (2 Gold with Broker\'s Network) to reveal a "rumor" about Phase 2 demand',
          "Revealed intel guarantees a matching order appears in Phase 2, always true on every tier",
          `Renown Level ${BROKERS_FAVOR_UNLOCK_LEVEL}+ unlocks Broker's Favor: summon one guaranteed buyer per voyage`,
          ...(cfg.brokerCorruption
            ? [
                "Here a broker may still be corrupt: you get the true rumor, but your position leaks and this round's raid risk rises, and the log tells you when",
              ]
            : []),
        ],
      },
      {
        id: "pirates",
        tab: "trade",
        icon: "🏴‍☠️",
        title: "Pirates and Escorts",
        tone: "rose",
        items: [
          `Phase 3, before the bills below: ${raidCopy(cfg)} of losing every Gold coin you're carrying`,
          `Hire an escort for ${escortPct(cfg)} of your current Gold to guarantee safe passage instead`,
          "The choice has to be made before that round's pirates are rolled for",
        ],
      },
      {
        id: "bartering",
        tab: "trade",
        icon: "🤝",
        title: "Bartering",
        tone: "amber",
        colSpan: mandates.length ? 1 : 2,
        items: [
          "Right after Phase 1, before Artisan Crew opens: trade directly with the other captains in your harbor",
          "Post what you have and what you want for it; anyone can accept it with one click",
          "An offer can't be an item for itself, and both amounts must be whole numbers of at least 1",
          "You can never offer more than you currently own, it's set aside the moment you post, and returned to you if you cancel or nobody takes it",
          'Want to make sure a specific captain gets your offer, not whoever clicks fastest? Pick their name under "With" when you post: only the two of you will ever see it',
        ],
      },
      {
        id: "docks",
        tab: "harbor",
        icon: "📣",
        title: "Word on the Docks",
        tone: "emerald",
        items: [
          `Whichever captain is first in the harbor to complete ${WORD_ON_THE_DOCKS_THRESHOLD} trade orders total this voyage wins ${WORD_ON_THE_DOCKS_REWARD} Gold on the spot`,
          "It's a race against the rest of the room, not a scheduled event: it can land on any round, for any captain",
          "Announced to the whole harbor the moment it's won, same as any other harbor wide milestone",
        ],
      },
      {
        id: "tidewatch",
        tab: "harbor",
        icon: "🌊",
        title: "Tidewatch Alerts",
        tone: "sky",
        items: [
          `Once everyone in the harbor's own Reputation adds up to ${TIDEWATCH_SURGE_THRESHOLD} or more, the harbor takes notice of a bustling crew`,
          "From the next Port Purchase onward, every captain's board gets one extra cargo lot, for the rest of the voyage",
          "This never changes your voyage length or which tier's goods you see, only how busy the market gets",
        ],
      },
      {
        id: "convoy",
        tab: "harbor",
        icon: "⚓",
        title: "Convoy Ventures",
        tone: "sea",
        colSpan: 2,
        items: [
          "Found on the Dues tab of your captain's rail: any captain can post a venture, a Gold target and a deadline round",
          "Anyone in the harbor, including the poster, can chip in Gold toward that target at any time before the deadline",
          `Reach the target in time and it fills: every contributor is paid back ${Math.round((CONVOY_VENTURE_PAYOUT_MULTIPLIER - 1) * 100)}% more Gold than they put in, split in exact proportion to their share`,
          `Miss the deadline and it fails: every contributor only gets back ${Math.round(CONVOY_VENTURE_FAILURE_REFUND_RATE * 100)}% of their own stake, the rest is lost`,
          "Contributing is a real wager on the rest of the harbor coming through, not a free favor",
          "Your whole harbor only ever gets one filled venture per voyage: the moment any venture fills, every other open venture is cancelled and fully refunded, and posting a new one is disabled until the next voyage",
          "A deadline can never land on your voyage's final round: it always leaves at least one full round afterward to actually spend whatever you're paid",
          `No single captain can ever fund more than ${Math.round(CONVOY_VENTURE_MAX_CONTRIBUTOR_SHARE * 100)}% of a venture's target alone (rounded up to the next whole Gold): it always needs at least one other captain to fund the rest before it can fill`,
        ],
      },
      {
        id: "aid",
        tab: "loans",
        icon: "🆘",
        title: "Financial Aid",
        tone: "amber",
        items: [
          "Can't cover this round's wages or maintenance? Ask the harbor for a loan, right on the settlement screen",
          "Any captain with enough Gold can lend it to you on the spot; it's in your hands immediately",
          "Repay it any time before the voyage's last round ends, or it's taken from your funds automatically and handed to your lender",
          "Still short when the voyage finishes? That unpaid loan is what bankrupts you, not the round it was borrowed in",
          "Lending Gold raises your own reputation, scaled to how much you lent",
        ],
      },
      {
        id: "backing",
        tab: "loans",
        icon: "🛡️",
        title: "Backing",
        tone: "violet",
        items: [
          "Every outstanding loan in your harbor is visible on the settlement screen, to everyone, not just the lender and borrower",
          "A third captain can back one: pledge some of their own Gold as a safety net for the lender, escrowed the instant they pledge it",
          "Only spent if the loan actually defaults, and only up to whatever was pledged; the lender still eats any shortfall past that",
          "Never called on when the loan is repaid in full? The whole pledge comes back, plus a small Reputation bonus for the risk paying off",
          "One backer per loan; you can't back a loan you're the lender or borrower on yourself",
        ],
      },
      {
        id: "legacy",
        tab: "loans",
        icon: "⭐",
        title: "Captain's Legacy",
        tone: "amber",
        colSpan: 2,
        items: [
          "Every voyage's final Reputation becomes Renown XP on your account the moment the voyage ends, win or lose",
          "Renown is permanent: it survives a restart and carries into every future voyage, in any harbor, unlike Gold, cargo, and ship level",
          "Each Renown level grants a small Gold bonus at the start of your next fresh voyage",
          "Whoever ends a voyage with the highest Reputation among everyone who reached the endgame screen is crowned Sea Master",
          "Check your current Renown level, title, and Sea Master crowns any time from the Lobby",
        ],
      },
      ...(mandates.length
        ? [
            {
              id: "mandates",
              tab: "trade",
              icon: "📜",
              title: "Imperial Mandates",
              tone: "amber" as const,
              items: [
                `On round${mandates.length === 1 ? "" : "s"} ${mandates.join(", ")} the Emperor commissions one large order at a fixed reward`,
                "A mandate is the only order exempt from VAT",
                "Every captain in the harbor is dealt the same mandate, so it is a race",
              ],
            },
          ]
        : []),
    ],
    shortcuts: [
      { keys: "Ctrl+S", label: "Save Game" },
      { keys: "Ctrl+N", label: "Next Phase" },
      { keys: "Ctrl+R", label: "Restart" },
      { keys: "F1", label: "Guide" },
    ],
    closingNote: "⚓ Bon Voyage and Good Luck!",
  };
}

export function tipsSections(difficulty: Difficulty): GuideDocument {
  const cfg = difficultyConfig(difficulty);
  const maxTier = Math.max(0, ...Object.keys(cfg.tierUnlock).map(Number));
  return {
    tabs: [
      { id: "economy", label: "Buying & Trade" },
      { id: "risk", label: "Risk & Aid" },
    ],
    sections: [
      {
        id: "finance",
        tab: "economy",
        icon: "💰",
        title: "Financial Management",
        tone: "emerald",
        ordered: true,
        items: [
          "Always maintain reserve funds for expenses",
          "Maintenance + Wages are fixed round costs",
          "Calculate total expenditure before buying",
        ],
      },
      {
        id: "workers",
        tab: "economy",
        icon: "👥",
        title: "Artisan Management",
        tone: "sea",
        ordered: true,
        items: [
          ...WORKER_TYPES.filter((w) => w.tier <= maxTier).map(
            (w) => `${w.label} Wage: ${w.wage} Gold / Round`,
          ),
          "Hire only as needed",
        ],
      },
      {
        id: "buying",
        tab: "economy",
        icon: "🛒",
        title: "Buying Strategy",
        tone: "sky",
        ordered: true,
        items: [
          "Reserve funds for maintenance + wages first",
          "Select goods with high value for money",
          "Prioritize port specialties + revealed intel",
        ],
      },
      {
        id: "broker",
        tab: "economy",
        icon: "🔮",
        title: "Broker's Whisper Strategy",
        tone: "violet",
        ordered: true,
        items: [
          "Buy rumors early if you have spare Gold",
          "Hoard revealed items to guarantee Phase 2 profits",
          "Balance intel purchases with other investments",
        ],
      },
      {
        id: "bartering",
        tab: "economy",
        icon: "🔄",
        title: "Bartering Strategy",
        tone: "amber",
        ordered: true,
        items: [
          "Trade away surplus raw materials for the one you're actually short on",
          "A modest Gold offer can secure a needed item faster than waiting on next round's market",
          "Cancel an offer that's sitting unclaimed if you'd rather keep the material yourself",
        ],
      },
      {
        id: "trading",
        tab: "economy",
        icon: "🤝",
        title: "Trading Strategy",
        tone: "emerald",
        ordered: true,
        items: [
          "Prioritize highest profit orders",
          "Consider freight impact on margins",
          "Finished orders yield high profit but incur VAT",
        ],
      },
      {
        id: "risk",
        tab: "risk",
        icon: "⚠️",
        title: "Risk Control",
        tone: "rose",
        ordered: true,
        items: [
          "Calculate fixed round costs: Maintenance + Wages",
          "Keep funds consistently > fixed costs",
          "Avoid overexpansion cash flow issues",
        ],
      },
      {
        id: "pirates",
        tab: "risk",
        icon: "🏴‍☠️",
        title: "Pirates and Escorts",
        tone: "rose",
        ordered: true,
        items: [
          "The escort fee scales with your own Gold, so it's relatively cheap exactly when you're poor and the stakes are also low",
          "Hire one when you're carrying enough Gold that losing it would actually hurt",
          "Sailing without one is a fair bet when you have little to lose anyway",
        ],
      },
      {
        id: "aid",
        tab: "risk",
        icon: "🆘",
        title: "Borrowing and Lending",
        tone: "amber",
        ordered: true,
        items: [
          `Repay a loan as soon as you can afford it, instead of waiting for it to be deducted automatically at Round ${cfg.rounds}`,
          "Lending Gold raises your own reputation, so helping a captain who can clearly repay you is rarely a bad trade",
          "Watch how much you've lent out across the voyage; it's still your Gold until it's actually repaid",
        ],
      },
      {
        id: "backing",
        tab: "risk",
        icon: "🛡️",
        title: "Backing Strategy",
        tone: "violet",
        ordered: true,
        items: [
          "Back a loan you'd have happily lent Gold on yourself; you're taking on the same risk without earning the lender's own full reputation rate",
          "Only pledge what you can afford to lose outright, the same rule as lending directly",
          "A loan to a captain who's clearly about to turn a profit is a safer backing bet than one taken late in the voyage with little runway left to repay it",
        ],
      },
    ],
    closingNote: "💾 Save game progress frequently with Ctrl+S!",
  };
}

function formatGuideDocument(heading: string, doc: GuideDocument): string {
  const parts: string[] = [heading];
  if (doc.overview) {
    parts.push(
      `🌊 These Waters: ${doc.overview.watersLabel}\n${doc.overview.watersSummary}`,
      `🚢 Objective:\n${doc.overview.objective}`,
    );
  }
  for (const s of doc.sections) {
    const lines = s.items.map((item, i) =>
      s.ordered ? `${i + 1}. ${item}` : `• ${item}`,
    );
    parts.push(`${s.icon} ${s.title}:\n${lines.join("\n")}`);
  }
  if (doc.overview) {
    const phases = doc.overview.phases
      .map(
        (p) =>
          `${p.step}. ${p.label}: ${p.detail}${p.subnote ? `\n   ${p.subnote}` : ""}`,
      )
      .join("\n");
    parts.push(`${doc.overview.phasesTitle}:\n${phases}`);
  }
  if (doc.shortcuts?.length) {
    const keys = doc.shortcuts.map((k) => `• ${k.keys}: ${k.label}`).join("\n");
    parts.push(`⌨️ Shortcuts:\n${keys}`);
  }
  if (doc.closingNote) parts.push(doc.closingNote);
  return parts.join("\n\n");
}

export function guideText(difficulty: Difficulty): string {
  return formatGuideDocument(
    `⚓ ${APP_NAME}: Rules`,
    guideSections(difficulty),
  );
}

export function tipsText(difficulty: Difficulty): string {
  return formatGuideDocument(
    "⚓ Avoiding Bankruptcy Strategies:",
    tipsSections(difficulty),
  );
}
