# The Harbor Manifest: eighteen systems for PortMasters 2 Parallel Release

The design source for every numbered harbor system. Each entry records the situation the idea answered, what was proposed, why it fit this game rather than a generic one, and, for the ones that shipped, how the built version differs from the proposal. [NEW_FEATURES_GUIDE.md](NEW_FEATURES_GUIDE.md) is the player facing companion and covers only what is playable. When the two disagree about what exists, the guide is right about status and this file is right about intent. Code comments tagged `[MANIFEST nn]` point back to the entries here.

The "situation today" paragraphs describe the codebase as it stood when each entry was written, not as it stands now, and are kept because they explain the reasoning. Where the shipped version diverged from the proposal, an "As built" note says so.

## Status at a glance

| #   | Entry                   | Group                                 | Effort                                                  | Status    |
| --- | ----------------------- | ------------------------------------- | ------------------------------------------------------- | --------- |
| 01  | The Harbor Pulse        | I. Market rhythm                      | moderate                                                | Shipped   |
| 02  | Word on the Docks       | I. Market rhythm                      | light to moderate                                       | Shipped   |
| 03  | Tidewatch Alerts        | I. Market rhythm                      | moderate                                                | Shipped   |
| 04  | Convoy Ventures         | II. The peer economy                  | substantial                                             | Shipped   |
| 05  | Backing                 | II. The peer economy                  | moderate                                                | Shipped   |
| 06  | Partial Sight           | II. The peer economy                  | moderate                                                | Not built |
| 07  | Bequest Routing         | II. The peer economy                  | light                                                   | Shipped   |
| 08  | Trading Houses          | III. Identity and the long game       | moderate, needs a balance session                       | Not built |
| 09  | House Rally             | III. Identity and the long game       | light, once entry eight exists                          | Not built |
| 10  | Ages of the Ledger      | III. Identity and the long game       | moderate                                                | Not built |
| 11  | Captain's Rival         | III. Identity and the long game       | moderate                                                | Not built |
| 12  | Voyage Chronicle        | III. Identity and the long game       | light to moderate                                       | Not built |
| 13  | Ledger Integrity Pass   | IV. Trust and safety                  | moderate, do this before entries eight, ten, and eleven | Shipped   |
| 14  | Harbor Watch            | IV. Trust and safety                  | light                                                   | Shipped   |
| 15  | Bilingual Harbor        | V. Getting more captains to the table | substantial                                             | Dropped   |
| 16  | Colorblind Safe Palette | V. Getting more captains to the table | light                                                   | Shipped   |
| 17  | Quick Start Match       | V. Getting more captains to the table | moderate                                                | Shipped   |
| 18  | Fleet Ticker            | VI. Reading the room                  | light                                                   | Shipped   |

Entry 15, Bilingual Harbor, is **dropped, not pending**. English and Chinese localization was built in full and then removed at the project owner's request. Do not treat it as outstanding work.

## I. Market rhythm

### 01. The Harbor Pulse

_The market remembers what the room just did to it._

New mechanism. Effort: moderate. **Shipped.**

**The situation today.** Every captain's port market is generated from a seed built out of the room id, that captain's own user id, the current voyage epoch, and the round number, inside `genResourceCard` in `src/lib/game/engine/market.ts`. Two captains in the same harbor see different prices for the same goods on the same round, on purpose, and nothing about what one captain buys ever changes what any other captain sees. The market is private and self contained.

**What we add.** At the moment Phase 1 closes each round, every client already knows exactly what it bought, broken down by good. Relay a single small tally of that, summed across the whole room, once per round, the same way the server already relays a room wide barter board and aid board. At the start of the next round's Phase 1, fold that tally into the price roll `genResourceCard` already runs: a good the room leaned into heavily last round tightens and gets a little pricier, a good nobody touched softens. The effect is a lean, not a shove, and it never overrides the underlying seeded roll, only nudges it.

**Why this fits.** A captain who wants to profit from the pulse has to pay attention to what the rest of the harbor is doing, not to a hidden die roll nobody could ever see coming. That is a genuinely different kind of attention, and it only makes sense in a game where a room of real people already share a table, which is exactly what this game already is.

**System notes.** One new small object relayed by `src/server/realtime.ts` at the top of each round's Phase 1 transition, read by every client's `genResourceCard` call as one more multiplier, alongside the ones already applied there for Boons and modules.

**As built.** Each client reports what it bought over `harbor:pulse:report` as it leaves Phase 1 (see `usePhaseSync`); every raw good the tier has unlocked is reported, with a zero for any good that captain skipped, so a good nobody in the room bought still softens. The server adds the reports up per room and round in `roomPulseTallies`, and hands the finished tally over on the `phase:advance` that opens the next round's Phase 1. The math is `computeHarborPulse` in `src/lib/game/harborPulse.ts`: a good's share of the room's spend against an even split across the tallied goods, scaled by 0.6 and clamped to twelve percent either way, applied by `applyHarborPulse` before the client rolls its cards. Nothing is persisted; a server restart costs one round of neutral prices.

### 02. Word on the Docks

_The room's biggest moment happens to whoever gets there first, not on a fixed round number._

New mechanism. Effort: light to moderate. **Shipped.**

**The situation today.** Open Waters and Monsoon Season already schedule Imperial Mandates, large guaranteed orders that appear on a fixed round every single voyage, defined per tier in `src/lib/game/difficulty.ts`. Those stay exactly as they are. This adds a second, different kind of peak moment alongside them, not instead of them.

**What we add.** A milestone reached through ordinary play, being first in the room to complete a set number of trade orders in one voyage, say, or first to clear a chosen profit total. The check runs on every client alongside the order completion logic already in `src/lib/game/engine/orders.ts`. The first client to detect a crossing reports it to the server, which arbitrates exactly the way it already arbitrates who wins a race to accept the same barter offer, first report wins, every later report is quietly ignored. The winner is announced to the whole room over the same `room:system` channel already used for Merit and Renown announcements, and gets first pick of a small reward before the rest of the table can even react.

**Why this fits.** Which round it lands on and who wins it depends entirely on how this specific table plays this specific voyage, so no two harbors experience it on the same round or see the same captain win it. That unpredictability is only possible because real captains are racing each other in a shared room, something a script reading a difficulty table can never reproduce no matter how it is tuned.

**System notes.** Reuses the exact arbitration pattern already proven in the barter board's accept race, and the exact broadcast channel already used for Merit and Renown system messages, so the amount of genuinely new server code stays small.

**As built.** The threshold is five completed orders (`WORD_ON_THE_DOCKS_THRESHOLD`) and the prize is 25 Gold (`WORD_ON_THE_DOCKS_REWARD`), both in `src/lib/game/constants.ts`. `completeOrder` sets a transient claim flag the moment a captain's own total crosses the line; the client relays it as `docks:claim`, the server keeps one winner per room in `roomDocksWinners`, announces `docks:won`, and only the winner's client credits the Gold through `claimWordOnTheDocksReward`.

### 03. Tidewatch Alerts

_A strong room earns a moment, never a different game._

Reworked idea. Effort: moderate. **Shipped.**

**The situation today.** Nothing currently reacts to how well a room is doing together, only to how well one captain is doing individually.

**What we add.** Once per voyage, if the room's combined current Reputation, the same score already tracked on every `GameState` and already summed for other purposes inside the phase advance flow in `src/server/realtime.ts`, crosses a threshold scaled to the difficulty tier the host already chose, every captain's board gets one additional bonus card for the remainder of that round only, framed in the log as the harbor taking notice of a bustling crew. It never changes round count, never changes which tier's mandate schedule or raid odds apply, and never fires more than once per voyage, so it reads as a flourish a strong table earns, not a second difficulty system quietly overruling the host's first one.

**Why this fits.** It keeps the part of the source page's Widening Chart idea worth keeping, a room's own performance should be able to shape what happens next, while dropping the part that could not coexist with the difficulty system already shipped, as explained in full above.

**System notes.** One threshold check added to the same per round summed score calculation `src/server/realtime.ts` already performs, gated behind a per voyage flag on the room's in memory checkpoint so it can only fire once.

**As built.** The threshold is a flat 500 combined Reputation (`TIDEWATCH_SURGE_THRESHOLD`) rather than one scaled per tier, checked on every `game:status` report and guarded by `roomSurges`. The reward also grew from the proposal: the extra cargo lot joins every captain's purchase board for the rest of the voyage, not for one round, applied on each client by `applyTidewatchSurge` when `tidewatch:surge` arrives.

## II. The peer economy

### 04. Convoy Ventures

_An order too big for one hold becomes a shared bet on the room._

New mechanism. Effort: substantial. **Shipped.**

**The situation today.** Nothing today lets more than two captains combine toward the same trade goal at once. Every existing tool, barter, loans, Broker's Favor, tops out at two captains.

**What we add.** A captain posts a Convoy Venture, an order sized larger than any one captain's stock could fill alone, open for other captains to buy into with Gold or goods before a deadline round. If the venture fills in time, the reward splits by how much each captain actually contributed. If the deadline passes unfilled, every stake only returns in part, so joining one is a real bet on the room finishing it together, not a favor with no downside.

**Why this fits.** It gives the peer economy this game already leads on a fourth register entirely, pooled stakes rather than one to one trades, something neither this project nor the sibling codebase the source audit compared it against has ever attempted.

**System notes.** A new record scoped to a room and voyage, contributions tracked the same way `loansGiven` already tracks lending in `src/lib/game/types.ts`, settlement resolved deterministically at the deadline round, announced over the existing `room:system` channel. This is the single largest addition on this entire list, and the first to introduce a genuinely new table to the schema.

**As built.** Ventures live in the `ConvoyVenture` table, scoped by room and voyage epoch, and are settled by the server (`settleVenture` in `src/server/realtime.ts`) rather than by each client, because a venture spans rounds and outlives any one client's session. The pure money math is `src/lib/game/convoy.ts`. Three outcomes exist: filled pays 1.5 times each stake, failed refunds half, and destroyed refunds everything, which happens to every other open venture the instant one fills, since a harbor gets exactly one filled venture per voyage. Two exploit guards were added during the build: no captain may fund more than half of a target (rounded up to the next whole Gold), so a venture always needs a second backer, and a deadline can never reach the voyage's final round.

### 05. Backing

_Trust becomes something a captain can actually spend._

New mechanism. Effort: moderate. **Shipped.**

**The situation today.** The loan system already tracks exactly who owes what to whom, on both the borrower's `debts` list and the lender's `loansGiven` list, defined in `src/lib/game/types.ts`. That data is pure bookkeeping today. It never changes how any captain treats any other captain.

**What we add.** A third captain, one who already has an established lending history with the borrower, can co sign part of an outstanding loan, splitting the risk of default between the co signer and the original lender. If the loan goes unpaid, both absorb a share instead of one captain absorbing all of it.

**Why this fits.** The sibling codebase this game gets compared against has no lending system at all, so there was never anything there to react to. This grows directly out of loan history this project already records and has not yet made socially meaningful.

**System notes.** One additional small record splitting an existing debt entry between two lenders, built on top of the `aid:*` socket events already wired in `src/server/realtime.ts` and `src/lib/useAid.ts`.

**As built.** The "established lending history" gate was dropped: any third captain in the room may back an outstanding loan, one backer per loan, and the pledge leaves their purse the moment it is accepted. Outstanding loans moved from server memory into the `Loan` table so a restart cannot destroy escrowed Gold. Resolution is `computeBackingResolution` in `src/lib/game/backing.ts`: a full repayment returns the pledge with a small Reputation bonus, a shortfall calls the pledge up to its own size and returns the rest. Reputation from lending and backing together is capped per voyage by `helperReputationCapFor`, so two captains cannot farm it by passing one loan back and forth.

### 06. Partial Sight

_A trusted partner sees a blur, not a wall and not a full ledger._

New mechanism. Effort: moderate.

**The situation today.** A captain's cargo hold is fully visible to themselves and completely invisible to everyone else, with one exception: any captain can already open another captain's detail popup for a live, exact view, but only once that other captain has gone bankrupt or reached the endgame screen. While a voyage is still in progress, there is no middle ground between total privacy and nothing at all.

**What we add.** A trusted partner, defined the same way Backing above defines trust, gets a rough, rounded read of what a captain is carrying while their voyage is still ongoing, a banded range rather than an exact count, computed entirely on the viewing client's own side rather than requested from anywhere, so it needs no new server trust boundary at all.

**Why this fits.** Real trading depends on imperfect information, knowing roughly what someone is holding without knowing exactly, and neither this project nor the sibling codebase it gets compared against currently has any version of that during active play.

**System notes.** A pure client side rounding function applied to inventory numbers the viewing client has no way to see today, gated behind the same trust threshold Backing establishes.

### 07. Bequest Routing

_A bankrupt captain still gets to decide where their Gold goes next._

Extends a shipped feature. Effort: light. **Shipped.**

**The situation today.** The bankruptcy screen already shows a captain every loan still owed to them, under the heading Silent Partner, and that Gold already lands the moment each borrower repays, exactly as described in the correction above. What it does not do yet is give the bankrupt captain any choice in the matter. The Gold simply accumulates on an account with no voyage left to spend it in.

**What we add.** At the moment bankruptcy is reached, a captain with open loans still owed to them can designate one still active captain in the same room to receive future repayments instead, turning an inert number into one more decision the room can see a bankrupt captain still making.

**Why this fits.** It respects what already shipped instead of redoing it, and answers the one real gap the shipped version leaves open: Gold that currently has nowhere useful to go once its original owner is out of the voyage.

**System notes.** Built as `redirectToUserId`/`redirectToName` on the server's own `LoanRecord`, set only by the lender through a new `loan:redirect` event, checked at the same `aid:repay` settlement point `src/server/realtime.ts` already runs when a debt is repaid. One nuance the original proposal did not anticipate: the original lender's own client still carries the loan in its local `loansGiven` list, and since `aid:repaid` now goes to the redirect target instead of them, they would never otherwise learn it closed. A second event that moves no Gold, `aid:redirected`, tells their client to stop tracking it (see `clearRedirectedLoan` in `src/lib/game/engine/aid.ts`) without crediting them a second time. The Bankruptcy screen itself gained a `members`/`backing` prop pair to render the picker, both optional so no other caller of that screen needs to change.

## III. Identity and the long game

### 08. Trading Houses

_A second identity to argue about, separate from the Renown grind._

New mechanism. Effort: moderate, needs a balance session.

**The situation today.** There is no identity a captain picks and carries that has nothing to do with their own personal score. Every account level system this project has is a single achievement axis.

**What we add.** At any point before a voyage, a captain pledges to one of three Trading Houses, each carrying one small, distinct passive perk, one house hires its first artisan free every voyage, one banks extra cargo capacity, one trades a little more pirate risk for cheaper wages, plus its own separate House Standing counter that has nothing to do with Renown.

**Why this fits.** This is the one idea on this list that does not answer anything in the sibling codebase, because that codebase has no faction concept at all to react to. It instead extends an instinct this project has already proven works on its own, Renown, into a second, parallel track built for identity rather than achievement.

**System notes.** A `house` field and a `houseStanding` counter added to `CaptainLegacy`, the passive folded into `modifierFlags` exactly the way a Boon or a module already injects a modifier inside `createInitialGameState`, no new mechanism required. This is the one idea with no existing number inside this project to calibrate its perks against, since Renown's own balance was tuned gradually over several releases, so it is flagged for its own dedicated balance session before any line of it is built.

### 09. House Rally

_A room where friends share a pledge notices it._

New mechanism. Effort: light, once entry eight exists.

**The situation today.** Nothing yet, since this depends entirely on Trading Houses existing first.

**What we add.** When a majority of the captains in one room share the same House pledge, a small flavor banner appears at the top of the harbor for that voyage, and everyone in that majority earns a small bonus tick toward their House Standing at voyage end. Nothing about round count, market, or difficulty changes, only the standing gain.

**Why this fits.** It gives a real returning friend group a reason to coordinate their pledge on purpose before a session, the same way a group might agree on a shared team color before a match, which only means anything in a game built around small, known groups gathering by invitation, exactly as this one already is.

**System notes.** A majority check run once when the host starts the voyage, alongside the difficulty read already happening at that moment in `src/server/realtime.ts`, and a bonus multiplier applied to the House Standing write that already happens at voyage conclusion.

### 10. Ages of the Ledger

_The three peer economy tools take turns in the spotlight._

Reworked idea. Effort: moderate.

**The situation today.** Lending, bartering, and Broker's Favor all reward a captain identically no matter when they use them. There is no sense that the harbor's own mood shifts over the weeks a returning captain keeps playing.

**What we add.** A rotating multi week emphasis: an Age of the Lender that pays extra Renown for backing another captain's loan, an Age of the Trader that sweetens barter outcomes slightly, an Age of the Broker that cuts the cost of Broker's Favor, one active at a time, rotating on a fixed schedule.

**Why this fits.** The rotation only means anything because those three distinct peer economy tools already exist here and nowhere in the sibling codebase, so rotating emphasis between them is specific to what this project already built, not a generic season reset borrowed from somewhere else.

**System notes.** The source page that first proposed this claimed it would need a new kind of background job this project's architecture does not have. That claim does not hold up under a direct read of the code: `server.ts` already runs one long lived Node process for as long as the app is up, the same process already handling every socket event, so a plain interval check comparing the current date against a stored age start date, run from inside that same process, is enough. No separate scheduler infrastructure needs to be introduced.

### 11. Captain's Rival

_The friend you keep sailing against gets a scoreboard of their own._

New mechanism. Effort: moderate.

**The situation today.** `CaptainLegacy` tracks a captain's own history in complete isolation from every other captain. There is no record anywhere of which specific captains have shared a room before, or who came out ahead when they did.

**What we add.** A small account level counter, incremented whenever two specific captains finish a voyage in the same room, tracking how many times they have sailed together and who has out scored whom more often. Shown as a compact head to head line on the Captain's Legacy card, but only ever between two captains currently in the same room together, so it surfaces exactly when it is relevant and stays invisible otherwise.

**Why this fits.** This game is built for small groups who already know each other and keep coming back, exactly as laid out in the audience section above. A running record of a specific rivalry between two specific people is worth more here than a global leaderboard would ever be, since the entire point of a global leaderboard, comparing yourself to strangers, is not how this game's own onboarding expects anyone to play it.

**System notes.** One new small table keyed on an unordered pair of user ids, written at the same voyage conclusion checkpoint in `src/server/realtime.ts` that already writes Renown, Merits, and `statsByDifficulty` for everyone finishing at once.

### 12. Voyage Chronicle

_A voyage becomes a short story a captain can read again later, not just a score._

New mechanism. Effort: light to moderate.

**The situation today.** Once a voyage ends, its only remaining trace is a handful of numbers folded into `CaptainLegacy`: Renown gained, whether the captain was crowned, whether they went bankrupt. The voyage itself, the specific trades, the specific close calls, leaves nothing behind to look back on.

**What we add.** An opt in short recap, generated the moment a voyage concludes, built from a few real numbers already available at that moment: peak Reputation reached, the single largest trade completed, how many times the captain lent or borrowed Gold. Saved to the account and viewable later from the Lobby, alongside Captain's Legacy.

**Why this fits.** Daily Check In already gives a returning captain a reason to open the Lobby every day. This gives that same daily visit something to actually read once they are there, turning a habit built purely around a reward counter into one that also has something narrative behind it.

**System notes.** A pure text template function, similar in spirit to the difficulty aware tutorial and guide text already generated in `src/lib/game/constants.ts`, fed by fields already computed at the voyage conclusion checkpoint, stored as one more field alongside the account's other persistent records.

## IV. Trust and safety

### 13. Ledger Integrity Pass

_The one save endpoint that currently trusts a client completely gets one narrow guard._

New validation logic. Effort: moderate, do this before entries eight, ten, and eleven. **Shipped.**

**The situation today.** Reading `src/app/api/game/state/route.ts` directly confirms the source page's claim: `PUT /api/game/state` validates that the request has the right shape, a room id string and a data object, using Zod, but it never checks whether the actual values inside that data object are plausible given what was saved last time. A captain's browser computes their own Gold, score, and inventory, and the server currently writes back whatever arrives without comparing it to anything.

**What we add.** At that same save endpoint, compare the incoming save against the last known good one, and flag, rather than silently accept, any change larger than the largest change a single round could plausibly produce, in Gold, in score, in anything that eventually feeds Renown. This adds one check to an endpoint that already exists. It does not rewrite the endpoint or the trust model the rest of the game is built on.

**Why this fits.** This project chose, on purpose, to let every client compute its own state rather than running an authoritative server, and that choice is not being reversed here. It was a reasonable choice when the only thing at stake was one voyage's local score. It stops being reasonable the moment entries eight, ten, and eleven all start reading off account level numbers that a doctored save could inflate, which is exactly why this entry is flagged to ship before those three rather than after.

**System notes.** Confirmed directly by reading the route file before writing this proposal, rather than assumed from the source page alone.

**As built.** `src/lib/game/integrity.ts` judges a save against a ceiling derived from the largest Gold or Reputation a single round could produce, multiplied by the round the room itself has reached, which is the one number a client cannot forge. Two bands exist: "suspect" is recorded and nothing else, "impossible" is what acts. The save is always written; what an impossible one earns is a permanent `integritySeverity` and `integrityNote` on the `GameState` row. The consequence lands at voyage conclusion, which consults both the live finishing figures and that stored mark: a forged finisher still finishes and still appears in the standings, but banks no Renown, earns no merits, and is taken out of the running for the crown rather than crowned and stripped.

### 14. Harbor Watch

_A host gets a way to quiet one voice without ending anyone's voyage._

New mechanism. Effort: light. **Shipped.**

**The situation today.** Room chat and direct messages are both fully open with no moderation tool anywhere in the product, not even a basic mute. The only way a host currently has to deal with an unwanted message is the same restart option covered at length in this project's own README, which resets every captain in the room back to round one.

**What we add.** A host facing control, reachable from the same members panel that already lists everyone in the harbor, that mutes a specific captain's chat for the remainder of the voyage without touching their Gold, cargo, ship, or progress in any way. A muted captain keeps playing normally. They simply cannot post to room chat until the voyage ends.

**Why this fits.** This is a plain gap in this project's own social surface, not a reaction to anything in the sibling codebase. A game whose entire pitch is a small group of real people talking to each other in real time needs some way to handle one disruptive person that costs less than resetting everyone else's progress, and today it has none.

**System notes.** Built as a per room `Set<userId>` in memory (`roomMutedUsers`), not a schema column: a mute only ever lasts "for the remainder of the voyage," and every other flag that lasts only one voyage in this file (`roomSurges`, `roomDocksWinners`, and so on) already follows that same in memory convention of clearing on restart. Checked by `chat:room` in `src/server/realtime.ts` before a message is even persisted, host only, gated the same way `room:restart` already is. The muted set rides along on the existing `room:members` broadcast as `mutedUserIds` rather than a new event, so the roster, the host's own mute control, and the muted captain's own client all learn about a change from the one broadcast every client already listens to.

## V. Getting more captains to the table

### 15. Bilingual Harbor

_Every screen, in Chinese as well as English, switchable per player._

New infrastructure. Effort: substantial. **Dropped.**

**The situation today.** A direct search across the entire source tree for any existing localization infrastructure, translation tables, a locale switch, anything, turns up nothing beyond a handful of unrelated matches on the word translate that turn out to be CSS transform utilities, not language handling. Every piece of player facing text, from the tutorial to the endgame screen, is written directly in English with no separation between the words and the logic around them.

**What we add.** A proper separation between what a screen says and which language it says it in, covering every player facing string this project already has, chosen per player rather than per room, so two captains in the same harbor could each read the game in their own preferred language at the same time.

**Why this fits.** The team maintaining this project also maintains a sibling repository written for a bilingual audience, so the two languages this game's own historical Silk Road setting would most obviously want to speak are already ones this team has direct experience serving elsewhere. This was mentioned only once, in a single closing note on the source page, never developed as one of its nine main ideas, which is why it gets full treatment here instead.

**System notes.** The largest lift on this list by raw surface area. Every player facing string across `constants.ts` and every component in `src/components/portmasters` needs to move behind a lookup rather than staying inline, but the actual mechanism, a language field on the account plus a lookup table, is not architecturally complex on its own.

### 16. Colorblind Safe Palette

_The exact same color coding, readable by more eyes._

New mechanism. Effort: light. **Shipped.**

**The situation today.** `src/lib/game/constants.ts` assigns a fixed color to every good, Silk a deep crimson red, Tea a forest green, sitting close enough together on the color wheel that a red green colorblind player, roughly one in twelve men by most estimates, would have real difficulty telling them apart at a glance in the same list.

**What we add.** A second, colorblind safe color mapping for the exact same set of goods, selectable from a player's own settings, changing nothing about game rules, balance, or what any other captain sees, only how one captain's own client renders a color already being shown to them anyway.

**Why this fits.** It is a small, self contained fix to a specific, confirmed detail already sitting in the constants file, the kind of basic accessibility care that costs very little and excludes nobody who does not choose to use it.

**System notes.** Built as `COLORS_COLORBLIND_SAFE` in `src/lib/game/constants.ts`, shaped exactly like the existing `COLORS` constant, anchored on the Okabe and Ito palette so every hue stays distinguishable under the common forms of color vision deficiency, separated by lightness and saturation as well as hue rather than hue alone. `useColorPreference` in `src/lib/useColorPreference.ts` reads and writes the choice to `localStorage`, matching how the onboarding tutorial's own seen flag already persists; a `colorFor` function it returns threads down as an optional prop through every panel that colors a good's name (`GameStatusPanel`, `PlayerDetailModal`, and the Purchase, Barter, Artisan Management, and Orders phase panels), falling back to the plain `COLORS` lookup for any caller that does not pass it. No engine or database change, exactly as proposed.

### 17. Quick Start Match

_A solo captain gets dropped into an open harbor instead of having to go find one._

New mechanism. Effort: moderate. **Shipped.**

**The situation today.** This project's own README spells out, under its own list of common issues, that starting a voyage requires at least two members and that a solo room simply is not allowed to set sail, calling that intentional. What it does not solve is the moment right before that: a single captain with no friend's room code has to browse a list of public rooms and guess which one might actually have someone else about to join, with no way to signal that they are ready to play right now.

**What we add.** An opt in queue button in the Lobby, sitting next to the existing public room list rather than replacing it, that automatically places a waiting solo captain into an existing open public room with space to grow, or opens a fresh one and waits, the moment a second solo captain queues up too.

**Why this fits.** It does not change anything about how a room made through a shared code already works, host invites friends, waits for them, sets sail. It only lowers the very specific friction point this project's own documentation already flags, for the one kind of captain who shows up without a group already assembled.

**System notes.** A thin queue held in memory the same way `startingRooms` and `restartingRooms` already guard against double firing in `src/server/realtime.ts`, matching two waiting captains together and routing both through the existing join flow already defined in `src/app/api/rooms/join/route.ts`.

**As built.** Pure matching and tie breaking live in `src/lib/quickMatch.ts`; `src/server/realtime.ts` serializes `quickmatch:join` / `quickmatch:cancel` through `quickMatchSerial` and `quickMatchQueue` (capped at `QUICK_MATCH_MAX_MEMBERS = 4`, preferring single captain lone hosts first and oldest rooms next, or creating a fresh public room when two compatible solo captains are queued). `Lobby.tsx` adds a **Quick Start Match** control group to the Open Harbors header, with an "Any waters" or tier preference selector, and the panel subtitle shows the live waiting captain count.

## VI. Reading the room

### 18. Fleet Ticker

_A glance at the whole harbor, without opening six separate popups._

New interface. Effort: light. **Shipped**, with a correction below to what "the situation today" actually was by the time this got built.

**The situation today, corrected.** By the time this entry was actually picked up, `MembersPanel.tsx` had already grown a live, always visible roster row per captain (round, phase, Gold, Reputation, no click required), built from the same `game:status` broadcast this entry's original proposal assumed was still locked behind a one captain, one click, one modal design. That earlier claim, checked directly against the source rather than assumed, did not hold up. What the roster panel does not solve is layout: it sits in the right column of the three column desktop grid, and on any screen under the `lg` breakpoint it stacks to the very bottom of the page, behind the phase panel, so a captain on a phone has to scroll past everything else to see it.

**What we actually add.** A second, genuinely distinct component: a slim horizontal strip mounted directly under the header, full width, on every screen size, so the whole harbor's headline numbers are visible without scrolling past anything, on desktop and mobile alike. It does not replace the roster panel, which still owns the fuller view of each captain, the click through to the detail popup, and now the Harbor Watch mute control too; it exists specifically to close the gap in the mobile layout the roster panel's own stacking order left open.

**Why this fits.** It still asks for no new server data. The server already computes and sends everything this needs over `game:status`, exactly as originally proposed; only the actual gap being closed changed, from "there is no glance view at all" to "the glance view that already exists is not always on screen."

**System notes.** `src/components/portmasters/FleetTicker.tsx`, a new component with its own self contained `room:members`/`game:status` subscription, the same pattern `MembersPanel.tsx` already uses rather than threading a second copy of that state down from `GameRoom.tsx`. No server change required at all.

## Suggested order of work

Three waves, each assuming the ones before it are done or far enough along to satisfy its dependencies. The original table predates entries 01 through 05 shipping, and Wave One below (Fleet Ticker, Colorblind Safe Palette, Harbor Watch, Bequest Routing) has since shipped in full too, so their rows are dropped here and the waves renumbered around what actually remains.

| Wave                                        | Entry                  | Effort            | Depends on                                              |
| ------------------------------------------- | ---------------------- | ----------------- | ------------------------------------------------------- |
| One, moderate and mostly independent        | 12. Voyage Chronicle   | Light to moderate | Nothing new                                             |
| Two, needs a decision or a dependency first | 06. Partial Sight      | Moderate          | Entry 05's trust threshold, plus a banding numbers pass |
| Two, needs a decision or a dependency first | 08. Trading Houses     | Moderate          | A dedicated balance session, ideally 13 first           |
| Two, needs a decision or a dependency first | 09. House Rally        | Light             | Entry 08                                                |
| Two, needs a decision or a dependency first | 10. Ages of the Ledger | Moderate          | A decided rollover cadence, ideally 13 first            |
| Two, needs a decision or a dependency first | 11. Captain's Rival    | Moderate          | Ideally 13 first                                        |

## Open questions, still unanswered

**How blurred is partial sight.** The banding needs a real numbers pass, chosen carefully, so it never quietly reveals an exact, decisive figure. Answer before entry 06 is built.

**House balance.** Entry 08 is the one idea here with no existing system inside the project to check its numbers against, since Renown's balance was tuned gradually over several releases. Worth its own session before 08, 09 or 10.

**Age cadence.** Does an Age in entry 10 last two weeks or four. That changes how the interval check is tuned, so decide before writing the check.

Three of the original six open questions are now closed. The Convoy Venture that outlives its voyage is resolved as failed at conclusion, Bilingual Harbor's first pass no longer applies since the entry is dropped, and Quick Start Match caps automatic placement at `QUICK_MATCH_MAX_MEMBERS = 4` while filling single captain lone hosts first.
