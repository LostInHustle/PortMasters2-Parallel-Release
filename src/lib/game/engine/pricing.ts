// =====================================================================
// Every "what does this cost" question the game asks: freight, VAT,
// income tax, the price of a market card, the wage of an artisan, and the
// Broker's cut on a favor.
//
// Everything here is a pure function of state plus its arguments. Nothing
// in this file writes to GameState, pushes a log line, or draws from the
// RNG, which is what makes it the safest part of the engine to reason
// about and the natural first real subsystem to stand on its own.
//
// The explain* functions are deliberate duplicates of their calc*
// counterparts rather than the calc* functions delegating to them. That
// keeps the balance critical math, ported verbatim from the original
// single player build, from ever having to change shape to accommodate a
// tooltip. The cost of that choice is that a balance change has to be made
// in two places; the benefit is that a tooltip bug can never become a
// pricing bug.
// =====================================================================
import {
  BOONS,
  BROKERS_FAVOR_PAYOUT_CAP,
  COMMODITIES,
  PRODUCT_PRICES,
  RECIPES,
  RESOURCES,
  WAGES,
  workerType,
} from "../constants";
import type { GameState, OrderCard, ResourceCard } from "../types";
import { hasModule } from "./core";

export type PriceStep = { label: string; delta: number };
export type PriceBreakdown = {
  base: number;
  steps: PriceStep[];
  final: number;
};

export type ExpectedPrice = {
  min: number;
  max: number;
  isProduct: boolean;
  modifiers: string[];
};

// At most one boon's modifiers are ever active at a time (selecting a new
// one replaces state.modifierFlags wholesale, see applyBoon), so finding
// whichever boon owns a given modifier key reliably names the source of a
// price adjustment for the breakdowns below.
function boonNameForModifierKey(key: string): string {
  return BOONS.find((b) => key in b.modifiers)?.name ?? "Active boon";
}

// ========== Transport ==========
export function calcTransportCost(
  state: GameState,
  totalItems: number,
  hasSilk = false,
): number {
  let base = totalItems * 2;
  let discount = state.shipLevel * 5;
  if (state.modifierFlags.transport_flat_discount)
    discount += state.modifierFlags.transport_flat_discount;
  let cost = Math.max(5, base - discount);
  if (hasSilk && state.modifierFlags.transport_silk_discount)
    cost = Math.max(
      5,
      Math.floor(cost * state.modifierFlags.transport_silk_discount),
    );
  if (hasModule(state, "bulk_hauler")) cost = Math.max(0, cost - totalItems);
  if (hasModule(state, "overdrive_engine")) cost = Math.max(0, cost - 5);
  if (hasModule(state, "silk_monopoly") && hasSilk) cost = 0;
  return Math.max(0, cost);
}

// A separate, display only mirror of calcTransportCost above. Kept as its
// own function rather than having calcTransportCost delegate to it, so the
// balance critical "preserved verbatim" math above never has to change to
// accommodate a tooltip.
export function explainTransportCost(
  state: GameState,
  totalItems: number,
  hasSilk = false,
): PriceBreakdown {
  const steps: PriceStep[] = [];
  const base = totalItems * 2;
  let cost = base;

  const shipDiscount = state.shipLevel * 5;
  if (shipDiscount > 0) {
    const next = Math.max(5, cost - shipDiscount);
    steps.push({
      label: `Ship Level ${state.shipLevel} discount`,
      delta: next - cost,
    });
    cost = next;
  }
  if (state.modifierFlags.transport_flat_discount) {
    const next = Math.max(
      5,
      cost - state.modifierFlags.transport_flat_discount,
    );
    steps.push({
      label: `${boonNameForModifierKey("transport_flat_discount")} (${state.modifierFlags.transport_flat_discount}g off)`,
      delta: next - cost,
    });
    cost = next;
  }
  if (hasSilk && state.modifierFlags.transport_silk_discount) {
    const next = Math.max(
      5,
      Math.floor(cost * state.modifierFlags.transport_silk_discount),
    );
    steps.push({
      label: `${boonNameForModifierKey("transport_silk_discount")} on Silk goods`,
      delta: next - cost,
    });
    cost = next;
  }
  if (hasModule(state, "bulk_hauler")) {
    const next = Math.max(0, cost - totalItems);
    steps.push({ label: "Bulk Hauler Rigging module", delta: next - cost });
    cost = next;
  }
  if (hasModule(state, "overdrive_engine")) {
    const next = Math.max(0, cost - 5);
    steps.push({ label: "Overdrive Engine module", delta: next - cost });
    cost = next;
  }
  if (hasModule(state, "silk_monopoly") && hasSilk) {
    steps.push({
      label: "Silk Road Monopoly module (Silk freight waived)",
      delta: -cost,
    });
    cost = 0;
  }
  return { base, steps, final: Math.max(0, cost) };
}

// Every good crafted from Silk, so the Silk boons and modules reach the whole
// Silk family, Tier 2 products included.
const SILK_ORDER_ITEMS = new Set<string>([
  "Silk",
  "Brocade",
  "Sachet",
  "Cotton Clothes",
  "Foreign Balm",
  "Pearl String",
]);

const FLEET_TREASURES_ITEMS = new Set<string>(["Foreign Balm", "Pearl String"]);

export function orderHasSilk(order: OrderCard): boolean {
  return order.resources.some((r) => SILK_ORDER_ITEMS.has(r.type));
}

export function fleetOfTreasuresDiscount(
  state: GameState,
  order: OrderCard,
): number {
  if (!hasModule(state, "fleet_of_treasures")) return 0;
  return (
    order.resources
      .filter((r) => FLEET_TREASURES_ITEMS.has(r.type))
      .reduce((sum, r) => sum + (r.required ?? 0), 0) * 3
  );
}

export function explainOrderTransportCost(
  state: GameState,
  order: OrderCard,
): PriceBreakdown {
  const bd = explainTransportCost(state, order.totalItems, orderHasSilk(order));
  const rawDiscount = fleetOfTreasuresDiscount(state, order);
  if (rawDiscount > 0) {
    const next = Math.max(0, bd.final - rawDiscount);
    if (next !== bd.final) {
      bd.steps.push({
        label: "Fleet of Treasures module (saves 3g per Tier 2 good)",
        delta: next - bd.final,
      });
      bd.final = next;
    }
  }
  return bd;
}

// ========== Taxes ==========
export function calcVAT(
  state: GameState,
  product: string,
  sellingPrice: number,
): number {
  const recipe = RECIPES[product];
  let matCost = 0;
  for (const [m, a] of Object.entries(recipe.materials)) {
    matCost +=
      ((COMMODITIES[m].basePrice[0] + COMMODITIES[m].basePrice[1]) / 2) * a;
  }
  const workerCost = WAGES[recipe.worker_type];
  const taxable = sellingPrice - matCost - workerCost;
  if (taxable > 0) {
    let vat = Math.floor(taxable * 0.05);
    if (state.modifierFlags.vat_discount)
      vat = Math.floor(vat * (1 - state.modifierFlags.vat_discount));
    if (hasModule(state, "tax_evasion")) vat = Math.floor(vat * 0.5);
    return vat;
  }
  return 0;
}

// Display only mirror of calcVAT above, same reasoning as
// explainTransportCost: the tooltip gets its own copy of the math instead
// of touching the function the actual sale relies on.
export function explainVAT(
  state: GameState,
  product: string,
  sellingPrice: number,
): PriceBreakdown {
  const recipe = RECIPES[product];
  let matCost = 0;
  for (const [m, a] of Object.entries(recipe.materials)) {
    matCost +=
      ((COMMODITIES[m].basePrice[0] + COMMODITIES[m].basePrice[1]) / 2) * a;
  }
  const workerCost = WAGES[recipe.worker_type];
  const taxable = sellingPrice - matCost - workerCost;
  const steps: PriceStep[] = [
    { label: "Average material cost", delta: -matCost },
    {
      label: `${workerType(recipe.worker_type)?.label ?? recipe.worker_type} wage`,
      delta: -workerCost,
    },
  ];
  if (taxable <= 0) return { base: sellingPrice, steps, final: 0 };
  let vat = Math.floor(taxable * 0.05);
  steps.push({ label: "5% VAT on the margin", delta: -vat });
  if (state.modifierFlags.vat_discount) {
    const next = Math.floor(vat * (1 - state.modifierFlags.vat_discount));
    steps.push({
      label: `${boonNameForModifierKey("vat_discount")} (${Math.round(state.modifierFlags.vat_discount * 100)}% lower)`,
      delta: next - vat,
    });
    vat = next;
  }
  if (hasModule(state, "tax_evasion")) {
    const next = Math.floor(vat * 0.5);
    steps.push({
      label: "Tax Evasion Ledger module (50% lower)",
      delta: next - vat,
    });
    vat = next;
  }
  return { base: sellingPrice, steps, final: vat };
}

export function calcIncomeTaxRate(state: GameState): number {
  let rate = state.modifierFlags.income_tax_override || 0.1;
  if (hasModule(state, "smugglers_hold")) rate *= 1.2;
  if (hasModule(state, "tax_evasion")) rate *= 0.5;
  return rate;
}

export function calcIncomeTax(state: GameState, preTax: number): number {
  if (preTax <= 0) return 0;
  const rate = state.modifierFlags.income_tax_override || 0.1;
  let tax = Math.floor(preTax * rate);
  if (hasModule(state, "smugglers_hold")) tax = Math.floor(tax * 1.2);
  if (hasModule(state, "tax_evasion")) tax = Math.floor(tax * 0.5);
  return tax;
}

// ========== Market card pricing ==========
// The same math as getCardFinalCost, but reported as a step by step
// breakdown so the buying phase tooltip can show exactly where a price
// came from: base cost, then whatever boon or module touched it.
export function explainCardPrice(
  state: GameState,
  card: ResourceCard,
): PriceBreakdown {
  const steps: PriceStep[] = [];
  let cost = card.totalCost;

  if (state.modifierFlags.purchase_discount) {
    const next = Math.floor(cost * (1 - state.modifierFlags.purchase_discount));
    steps.push({
      label: `${boonNameForModifierKey("purchase_discount")} (${Math.round(state.modifierFlags.purchase_discount * 100)}% lower)`,
      delta: next - cost,
    });
    cost = next;
  }
  if (state.modifierFlags.hemp_price_reduction) {
    const reduction = card.resources.reduce(
      (sum, r) =>
        r.type === "Hemp"
          ? sum + r.quantity! * state.modifierFlags.hemp_price_reduction
          : sum,
      0,
    );
    if (reduction > 0) {
      steps.push({
        label: `${boonNameForModifierKey("hemp_price_reduction")} (${state.modifierFlags.hemp_price_reduction}g off per Hemp)`,
        delta: -reduction,
      });
      cost -= reduction;
    }
  }
  if (hasModule(state, "kiln_cellar")) {
    const reduction = card.resources.reduce(
      (sum, r) =>
        r.type === "Porcelain Clay" || r.type === "Copper Ore"
          ? sum + (r.quantity ?? 0) * 2
          : sum,
      0,
    );
    if (reduction > 0) {
      steps.push({
        label: "Kiln Cellar module (2g off per unit)",
        delta: -reduction,
      });
      cost -= reduction;
    }
  }
  if (hasModule(state, "foreign_quarter_pass")) {
    const reduction = card.resources.reduce(
      (sum, r) =>
        r.type === "Spices" || r.type === "Pearls"
          ? sum + (r.quantity ?? 0) * 3
          : sum,
      0,
    );
    if (reduction > 0) {
      steps.push({
        label: "Foreign Quarter Pass module (3g off per unit)",
        delta: -reduction,
      });
      cost -= reduction;
    }
  }
  if (hasModule(state, "smugglers_hold")) {
    const next = Math.floor(cost * 0.85);
    steps.push({
      label: "Smuggler's Hold module (15% lower)",
      delta: next - cost,
    });
    cost = next;
  }

  const final = Math.max(0, cost);
  if (final !== cost)
    steps.push({ label: "Floor at 0 Gold", delta: final - cost });
  return { base: card.totalCost, steps, final };
}

export function getCardFinalCost(state: GameState, card: ResourceCard): number {
  return explainCardPrice(state, card).final;
}

// A general "what does this typically cost" estimate for a raw material
// or product, independent of any specific market card. Used for the
// hover preview during the buying phase (Phase 1) so a captain can size
// up the whole market, including goods that didn't happen to roll onto
// one of this round's market cards. Ports nudge a raw
// material's roll by
// 1 Gold up or down depending on whether the port specializes in it
// (see genResourceCard), which is why the range carries a margin note
// instead of trying to fold that into the numbers themselves.
export function explainExpectedPrice(
  state: GameState,
  itemType: string,
): ExpectedPrice {
  const isResource = (RESOURCES as readonly string[]).includes(itemType);
  let [min, max] = isResource
    ? COMMODITIES[itemType].basePrice
    : PRODUCT_PRICES[itemType];
  const modifiers: string[] = [];

  if (isResource) {
    if (state.modifierFlags.purchase_discount) {
      const factor = 1 - state.modifierFlags.purchase_discount;
      min = Math.floor(min * factor);
      max = Math.floor(max * factor);
      modifiers.push(
        `${boonNameForModifierKey("purchase_discount")} (${Math.round(state.modifierFlags.purchase_discount * 100)}% lower)`,
      );
    }
    if (itemType === "Hemp" && state.modifierFlags.hemp_price_reduction) {
      min = Math.max(0, min - state.modifierFlags.hemp_price_reduction);
      max = Math.max(0, max - state.modifierFlags.hemp_price_reduction);
      modifiers.push(
        `${boonNameForModifierKey("hemp_price_reduction")} (${state.modifierFlags.hemp_price_reduction}g off per unit)`,
      );
    }
    if (
      (itemType === "Porcelain Clay" || itemType === "Copper Ore") &&
      hasModule(state, "kiln_cellar")
    ) {
      min = Math.max(0, min - 2);
      max = Math.max(0, max - 2);
      modifiers.push("Kiln Cellar module (2g off per unit)");
    }
    if (
      (itemType === "Spices" || itemType === "Pearls") &&
      hasModule(state, "foreign_quarter_pass")
    ) {
      min = Math.max(0, min - 3);
      max = Math.max(0, max - 3);
      modifiers.push("Foreign Quarter Pass module (3g off per unit)");
    }
    if (hasModule(state, "smugglers_hold")) {
      min = Math.floor(min * 0.85);
      max = Math.floor(max * 0.85);
      modifiers.push("Smuggler's Hold module (15% lower)");
    }
  }

  return { min, max, isProduct: !isResource, modifiers };
}

// ========== Wages ==========
// The canonical per worker, per round wage for a given type, given every
// currently active modifier. There is no separate one time "hiring fee"
// in this game (see hireWorker, which never touches state.money);
// the number this returns is what Phase 3 actually charges for that
// worker, so every place that shows or charges a wage, this function,
// payWages, and the Pending Payroll preview in WorkerMgmt (GamePhasePanel.tsx),
// must all read from here rather than working the formula out again themselves.
// Root cause of the Master's Apprentice bug: payWages and that preview
// used to hardcode WAGES[type] with only the Artisan's Workshop
// surcharge, so hire_discount silently never reduced the actual wage
// payment even though the hiring screen's own price looked discounted.
export function getHireCost(state: GameState, type: string): number {
  let wage = WAGES[type];
  if (state.modifierFlags.hire_discount)
    wage = Math.floor(wage * (1 - state.modifierFlags.hire_discount));
  if (hasModule(state, "artisans_workshop")) wage = Math.floor(wage * 1.2);
  return wage;
}

// ========== Broker's Favor ==========
// The Broker's cut on a Broker's Favor order, a saturating curve rather
// than a flat rate. Net payout climbs almost one for one with reward at
// first (a small order keeps the feel of a low flat rate) but bends hard as
// reward grows, approaching BROKERS_FAVOR_PAYOUT_CAP without ever reaching
// it. That gives callBrokersFavor a hard ceiling on what a single favor can
// pay out regardless of how large a quantity a captain asks for, instead of
// needing to cap the quantity itself.
export function brokersFavorCommission(reward: number): number {
  const net =
    BROKERS_FAVOR_PAYOUT_CAP *
    (1 - Math.exp(-reward / BROKERS_FAVOR_PAYOUT_CAP));
  return Math.max(0, reward - Math.floor(net));
}
