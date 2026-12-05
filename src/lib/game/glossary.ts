// =====================================================================
// PortMasters 2 Parallel Release: terminology glossary
// Short, plain language descriptions for anything a new captain might
// hover over and wonder about. Pulled in by the <Term> component
// (src/components/portmasters/Term.tsx) wherever that term is used as a
// label across the status panel, the phase screens, and the player
// detail popup.
// =====================================================================
import { BOONS, MODULES } from "./constants";

export const GLOSSARY: Record<string, string> = {
  // Raw materials
  Hemp: "A cheap raw material, bought at port. Weavers turn it into Linen Clothes, or combine it with Silk for Cotton Clothes.",
  Silk: "A pricier raw material. Goes into Cotton Clothes, Brocade, Sachets, Foreign Balm, and Pearl Strings.",
  Tea: "A raw material used only in Sachets, alongside Silk.",
  "Porcelain Clay":
    "A Charter raw material (Tier 1, 8 to 12 Gold). Potters fire 3 units into Celadon Ware.",
  "Copper Ore":
    "A Charter raw material (Tier 1, 10 to 15 Gold). Coppersmiths cast 3 units into a Bronze Mirror.",
  Spices:
    "An Exotic Charter raw material (Tier 2, 14 to 20 Gold). Perfumers blend 2 Spices and 1 Silk into Foreign Balm.",
  Pearls:
    "An Exotic Charter raw material (Tier 2, 16 to 24 Gold). Jewelers craft 2 Pearls and 1 Silk into a Pearl String.",

  // Finished goods
  "Linen Clothes":
    "A Weaver's product: 2 Hemp in, one item out. The cheapest finished good to produce.",
  "Cotton Clothes":
    "A Weaver's product: 2 Hemp + 1 Silk in. Worth more than Linen Clothes, costs more to make.",
  Brocade:
    "A Master Weaver's product: 3 Silk in. One of the two highest value founding finished goods.",
  Sachet:
    "A Sachet Maker's product: 1 Silk + 2 Tea in. The most valuable founding finished good, and the only one that needs Tea.",
  "Bronze Mirror":
    "A Coppersmith's product (Tier 1): 3 Copper Ore in, 55 to 72 Gold market value.",
  "Celadon Ware":
    "A Potter's product (Tier 1): 3 Porcelain Clay in, 78 to 100 Gold market value.",
  "Foreign Balm":
    "A Perfumer's product (Tier 2): 2 Spices + 1 Silk in, 100 to 130 Gold market value.",
  "Pearl String":
    "A Jeweler's product (Tier 2): 2 Pearls + 1 Silk in, 125 to 160 Gold market value.",

  // Artisans
  Weaver:
    "Makes Linen Clothes or Cotton Clothes (8 Gold/round). Paid at Phase 3 whether or not they're working.",
  "Master Weaver":
    "Makes Linen Clothes, Cotton Clothes, or Brocade (12 Gold/round). Pricier than a Weaver, and the only one who can make Brocade.",
  "Sachet Maker":
    "Makes Sachets (20 Gold/round). The highest tier founding artisan.",
  Coppersmith:
    "Tier 1 Charter artisan (12 Gold/round). Casts Copper Ore into Bronze Mirrors.",
  Potter:
    "Tier 1 Charter artisan (14 Gold/round). Fires Porcelain Clay into Celadon Ware.",
  Perfumer:
    "Tier 2 Charter artisan (18 Gold/round). Blends Spices and Silk into Foreign Balm.",
  Jeweler:
    "Tier 2 Charter artisan (24 Gold/round). Crafts Pearls and Silk into Pearl Strings.",

  // Core stats
  Reputation:
    "Your score for the voyage, roughly your accumulated trading profit. Highest Reputation when the voyage ends wins.",
  Gold: "Your spendable funds. Hit zero with bills still due and the voyage ends in bankruptcy.",
  VAT: "A 5% tax on the profit margin of finished good sales (selling price minus material cost minus wage). Raw material sales and Imperial Mandates aren't taxed this way.",
  "Income Tax":
    "A 10% tax on your net profit for the round, charged at Phase 3 settlement after everything else is paid.",
  Freight:
    "The shipping fee for completing a trade order, based on how many items you're moving. Reduced by your ship level and certain boons or modules.",
  Maintenance:
    "A fixed per round upkeep fee for your ship (15 Gold on Fair Winds, 18 on Open Waters, 22 on Monsoon Season), due at Phase 3 regardless of how the round went.",
  "Ship Level":
    "Raises your module slots and gives a flat discount on freight costs. Upgraded from the Shipyard in Phase 4.",
  Wages:
    "What your hired artisans cost per round, paid at Phase 3 whether they produced anything or not.",
  Boon: "A one round bonus you draft at the start of each round. It's picked personally, so your three choices differ from everyone else's.",
  Module:
    "A permanent ship upgrade, drafted from the Shipyard once you have a free slot. Stays equipped until you swap it out.",
  Barter:
    "A short window right after buying where captains trade directly with each other instead of through the market. Post what you have for what you want; the offered amount is set aside the moment you post it, and comes back to you if it's canceled or nobody takes it.",
  "Pirate Attack":
    "A chance each round (20% on Fair Winds, 22% rising to 30% on Open Waters, 28% rising to 38% on Monsoon Season), rolled at Phase 3 before wages and maintenance come due, of losing every Gold coin you're carrying. Hire an escort beforehand to guarantee safe passage instead of risking it.",
  Escort:
    "Guarantees safe passage from that round's pirate attack (10% of current Gold on Fair Winds, 12% on Open Waters, 15% on Monsoon Season). Once hired, that round's pirates are no longer a risk.",
  "Financial Aid":
    "A loan from another captain when you can't cover this round's wages or maintenance on your own. The lender's Gold transfers to you immediately; you owe it back before the voyage ends, or it's deducted automatically and handed to them on the final round.",
  Debt: "Gold you owe another captain after taking a loan. Repay it any time before the final round ends. If you still can't cover it by then, the amount still owed comes straight out of your funds and you're marked bankrupt when the voyage finishes.",
};

for (const b of BOONS) GLOSSARY[b.name] = b.desc;
for (const m of MODULES) GLOSSARY[m.name] = m.desc;
