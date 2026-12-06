"use client";

import { useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scrollArea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  tutorialSteps,
  type GuideDocument,
  type GuideSection,
  type GuideTone,
  type TutorialCallout,
} from "@/lib/game/constants";
import type { Difficulty } from "@/lib/game/difficulty";
import {
  unlockedProducts,
  unlockedResources,
  unlockedWorkerTypes,
} from "@/lib/game/pools";
import type { GameState } from "@/lib/game/types";
import { phaseLabel } from "@/lib/game/engine";
import type { PlayerDetailData } from "@/lib/usePlayerDetail";
import type { PublicUser } from "@/lib/api";
import type { CaptainLegacySummary } from "@/lib/game/legacy";
import { clockTime, cn } from "@/lib/utils";
import { itemColorResolver } from "@/lib/useColorPreference";
import { Avatar, Pill, ItemIcon } from "../shared";
import { CaptainLegacyCard } from "../CaptainLegacyCard";
import {
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Coins,
  Trophy,
  Ship,
  Loader2,
  Eye,
  RotateCcw,
  Bell,
  BellOff,
} from "lucide-react";
import type { NotificationItem } from "@/lib/useNotifications";

// Both help modals share one frame, so they read as one family. The box has a
// fixed height: it does not resize between tutorial steps or guide tabs, and
// only the body scrolls. Three overrides of the shared dialog are deliberate:
// the shell scrolls as a whole (so its wrapper is pinned to the shell height
// and the body does the scrolling), its 92dvh cap is lifted because this
// frame already fits the viewport, and on short landscape screens the height
// is marked !important because Tailwind emits the base height after the
// variant.
const HELP_FRAME_CLASS = [
  "h-[min(40rem,calc(100dvh-2rem))] max-h-none max-w-[calc(100%-2rem)] gap-0 p-0",
  "[@media(max-height:540px)]:!h-[calc(100dvh-1rem)]",
  "[&>div]:h-full [&>div]:gap-0 [&>div]:overflow-hidden",
].join(" ");

// Harbor tones, from the same palette as the rest of the app (see the Pill
// tones in shared.tsx). Full class names only, so Tailwind can see every one.
const TONE: Record<GuideTone, { edge: string; tint: string; ring: string }> = {
  sea: {
    edge: "border-l-teal-500",
    tint: "bg-teal-500/[0.08]",
    ring: "border-teal-500/35",
  },
  emerald: {
    edge: "border-l-emerald-500",
    tint: "bg-emerald-500/[0.08]",
    ring: "border-emerald-500/35",
  },
  amber: {
    edge: "border-l-amber-500",
    tint: "bg-amber-500/[0.1]",
    ring: "border-amber-500/40",
  },
  rose: {
    edge: "border-l-rose-500",
    tint: "bg-rose-500/[0.08]",
    ring: "border-rose-500/35",
  },
  violet: {
    edge: "border-l-violet-500",
    tint: "bg-violet-500/[0.08]",
    ring: "border-violet-500/35",
  },
  sky: {
    edge: "border-l-sky-500",
    tint: "bg-sky-500/[0.08]",
    ring: "border-sky-500/35",
  },
};

const CALLOUT_STYLES: Record<TutorialCallout["tone"], string> = {
  sea: `rounded-xl border px-4 py-3 leading-relaxed ${TONE.sea.ring} ${TONE.sea.tint}`,
  emerald: `rounded-xl border-2 px-4 py-4 text-center text-[15px] font-semibold leading-relaxed ${TONE.emerald.ring} ${TONE.emerald.tint}`,
  amber: `rounded-xl border px-4 py-3 leading-relaxed ${TONE.amber.ring} ${TONE.amber.tint}`,
  rose: `rounded-xl border px-4 py-3 leading-relaxed ${TONE.rose.ring} ${TONE.rose.tint}`,
  violet: `rounded-xl border px-4 py-3 leading-relaxed ${TONE.violet.ring} ${TONE.violet.tint}`,
  sky: `rounded-xl border px-4 py-3 leading-relaxed ${TONE.sky.ring} ${TONE.sky.tint}`,
  danger:
    "rounded-xl bg-rose-600 px-4 py-3 text-center text-sm font-semibold leading-relaxed text-white dark:bg-rose-700",
};

const CARD_GRID_CLASSES: Record<2 | 3, string> = {
  2: "grid-cols-1 min-[360px]:grid-cols-2",
  3: "grid-cols-2 sm:grid-cols-3",
};

function RichText({ text }: { text: string }) {
  const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return (
    <>
      {tokens.map((tok, i) => {
        if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
          return (
            <strong key={i} className="font-semibold text-foreground">
              {tok.slice(2, -2)}
            </strong>
          );
        }
        if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
          return <em key={i}>{tok.slice(1, -1)}</em>;
        }
        return <span key={i}>{tok}</span>;
      })}
    </>
  );
}

function KbdBadge({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border border-border bg-muted/70 px-1.5 py-0.5 font-mono text-[11px] leading-none font-medium whitespace-nowrap text-foreground/90">
      {children}
    </kbd>
  );
}

function KbdText({ text, keys }: { text: string; keys: string[] }) {
  if (keys.length === 0) return <>{text}</>;
  const escaped = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(${escaped.join("|")})`, "g");
  const keySet = new Set(keys);
  return (
    <>
      {text
        .split(pattern)
        .map((part, i) =>
          keySet.has(part) ? (
            <KbdBadge key={i}>{part}</KbdBadge>
          ) : (
            <span key={i}>{part}</span>
          ),
        )}
    </>
  );
}

// The Navigation Guide and the Trade Strategy Advice are the same modal around
// different copy: a title, an icon, and a GuideDocument from
// src/lib/game/constants.ts. The document's own tabs group its sections, each
// section sits in a two column grid, and a colSpan of 2 takes the full row.
// The plain text builders (guideText / tipsText) stay in constants for the
// unit tests and for any copy that needs one string.
export function GuideModal({
  open,
  onOpenChange,
  title,
  description,
  icon,
  guide,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  // Read by screen readers only; the visible content is the guide itself.
  description: string;
  icon: React.ReactNode;
  guide: GuideDocument;
}) {
  const tabs = guide.tabs ?? [{ id: "all", label: "All" }];
  const firstTab = tabs[0].id;
  const [tab, setTab] = useState(firstTab);

  function close() {
    setTab(firstTab);
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) setTab(firstTab);
        onOpenChange(v);
      }}
    >
      <DialogContent className={cn(HELP_FRAME_CLASS, "sm:max-w-[42rem]")}>
        <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto]">
          <DialogHeader className="shrink-0 gap-0 px-6 pt-6 pr-14 pb-4 text-left [@media(max-height:540px)]:pt-4 [@media(max-height:540px)]:pb-3">
            <DialogTitle className="flex items-center gap-2.5 text-lg leading-snug font-semibold">
              {icon}
              {title}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {description}
            </DialogDescription>
          </DialogHeader>

          <Tabs
            value={tab}
            onValueChange={setTab}
            className="flex min-h-0 flex-col gap-0"
          >
            <TabsList className="mx-6 grid h-auto w-auto auto-cols-max grid-flow-col justify-start overflow-x-auto sm:auto-cols-fr">
              {tabs.map((t) => (
                <TabsTrigger
                  key={t.id}
                  value={t.id}
                  className="px-3 py-1.5 text-[13px] whitespace-nowrap"
                >
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>

            {tabs.map((t) => {
              const sections = guide.sections.filter(
                (s) => (s.tab ?? firstTab) === t.id,
              );
              const lead = t.id === firstTab;
              return (
                <TabsContent
                  key={t.id}
                  value={t.id}
                  className="pm-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-4 pb-5 outline-none [@media(max-height:540px)]:pt-3 [@media(max-height:540px)]:pb-3"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {lead && guide.overview && (
                      <OverviewCards overview={guide.overview} />
                    )}
                    {lead && guide.overview && (
                      <PhasesCard overview={guide.overview} />
                    )}
                    {sections.map((section) => (
                      <GuideSectionCard key={section.id} section={section} />
                    ))}
                    {lead && guide.shortcuts && guide.shortcuts.length > 0 && (
                      <ShortcutsCard shortcuts={guide.shortcuts} />
                    )}
                  </div>
                </TabsContent>
              );
            })}
          </Tabs>

          <div className="flex shrink-0 items-center justify-between gap-4 border-t px-6 py-3.5 [@media(max-height:540px)]:py-2.5">
            {guide.closingNote && (
              <p className="min-w-0 text-xs leading-relaxed text-muted-foreground">
                {guide.closingNote}
              </p>
            )}
            <Button
              variant="secondary"
              size="sm"
              className="ml-auto"
              onClick={close}
            >
              Close
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// The waters and the objective open the first tab as two quiet summary cards,
// so the guide's header stays one line tall on every screen.
function OverviewCards({
  overview,
}: {
  overview: NonNullable<GuideDocument["overview"]>;
}) {
  return (
    <>
      <section className="rounded-xl bg-muted/60 p-4">
        <p className="text-[11px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
          🌊 These Waters
        </p>
        <p className="mt-1.5 text-sm font-semibold">{overview.watersLabel}</p>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
          {overview.watersSummary}
        </p>
      </section>
      <section className="rounded-xl bg-muted/60 p-4">
        <p className="text-[11px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
          🚢 Objective
        </p>
        <p className="mt-1.5 text-sm leading-relaxed">{overview.objective}</p>
      </section>
    </>
  );
}

function GuideSectionCard({ section }: { section: GuideSection }) {
  const tone = TONE[section.tone];
  const itemClass = "text-[13px] leading-relaxed text-foreground/85";
  const items = section.items.map((item, i) => (
    <li key={i}>
      <RichText text={item} />
    </li>
  ));
  return (
    <section
      className={cn(
        "rounded-xl border border-l-[3px] bg-white/70 p-4 dark:bg-white/[0.04]",
        tone.edge,
        section.colSpan === 2 && "sm:col-span-2",
      )}
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span aria-hidden className="text-base leading-none">
          {section.icon}
        </span>
        {section.title}
      </h3>
      {section.ordered ? (
        <ol
          className={cn(
            itemClass,
            "mt-2.5 list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-muted-foreground",
          )}
        >
          {items}
        </ol>
      ) : (
        <ul
          className={cn(
            itemClass,
            "mt-2.5 list-disc space-y-1.5 pl-5 marker:text-muted-foreground",
          )}
        >
          {items}
        </ul>
      )}
    </section>
  );
}

function PhasesCard({
  overview,
}: {
  overview: NonNullable<GuideDocument["overview"]>;
}) {
  return (
    <section className="rounded-xl border bg-white/70 p-4 sm:col-span-2 dark:bg-white/[0.04]">
      <h3 className="text-sm font-semibold">{overview.phasesTitle}</h3>
      <ol className="mt-3 grid gap-3.5 sm:grid-cols-2">
        {overview.phases.map((phase) => (
          <li key={phase.step} className="flex gap-3">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/15 text-xs font-semibold tabular-nums text-primary">
              {phase.step}
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold">{phase.label}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                {phase.detail}
              </p>
              {phase.subnote && (
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground/80">
                  {phase.subnote}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ShortcutsCard({
  shortcuts,
}: {
  shortcuts: NonNullable<GuideDocument["shortcuts"]>;
}) {
  return (
    <section className="rounded-xl border bg-white/70 p-4 sm:col-span-2 dark:bg-white/[0.04]">
      <h3 className="text-sm font-semibold">⌨️ Shortcuts</h3>
      <dl className="mt-3 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
        {shortcuts.map((k) => (
          <div
            key={k.keys}
            className="flex items-center justify-between gap-3 text-[13px]"
          >
            <dt className="text-muted-foreground">{k.label}</dt>
            <dd>
              <KbdBadge>{k.keys}</KbdBadge>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * The notification button's "expand" target: every ledger digest, harbor
 * chat message, and direct message that's arrived this session, newest
 * first. Only one ever shows as a floating bubble at a time (see
 * NotificationCenter.tsx); this is where the rest still are. A Dialog
 * here instead of a dropdown anchored to the button reuses the same
 * open/close pattern every other modal in this file already has, rather
 * than inventing click outside/positioning logic from scratch.
 */
export function NotificationHistoryModal({
  open,
  onOpenChange,
  items,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  items: NotificationItem[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-teal-600 dark:text-teal-400" />
            Notifications
          </DialogTitle>
          <DialogDescription className="sr-only">
            Every ledger update, harbor message, and direct message this session
          </DialogDescription>
        </DialogHeader>
        <ScrollArea className="max-h-[60vh]">
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 text-muted-foreground text-sm py-10">
              <BellOff className="h-6 w-6" /> Nothing yet this voyage.
            </div>
          ) : (
            <div className="space-y-2 pr-2">
              {items.map((n) => (
                <button
                  key={n.id}
                  onClick={() => {
                    n.onActivate?.();
                    onOpenChange(false);
                  }}
                  className={cn(
                    "w-full text-left rounded-xl px-3.5 py-2.5 border border-black/5 dark:border-white/10 bg-background/50 transition-colors",
                    n.onActivate && "hover:border-teal-500/40 cursor-pointer",
                  )}
                >
                  <div className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                    <span className="text-base">{n.icon}</span> {n.title}
                    <span className="ml-auto text-[10px] text-muted-foreground font-normal">
                      {clockTime(n.at)}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    {n.lines.map((line, i) => (
                      <div
                        key={i}
                        className="text-[12.5px] text-foreground/80 leading-snug break-words"
                      >
                        {line}
                      </div>
                    ))}
                  </div>
                </button>
              ))}
            </div>
          )}
        </ScrollArea>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RumorBoardModal({
  open,
  onOpenChange,
  game,
  onBuy,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  game: GameState;
  onBuy: () => void;
}) {
  // Broker's Network makes one purchase reveal two paid rumors, so the button
  // has to show the full charge for that click rather than a single rumor.
  const rumorCount = game.equippedModules.some(
    (m) => m.id === "brokers_network",
  )
    ? 2
    : 1;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            Broker's Rumor Board
          </DialogTitle>
          <DialogDescription>
            Spend Gold to reveal Phase 2 demand rumors!
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-center my-2">
          <Button
            className="pm-grad-gold text-amber-950 rounded-xl"
            onClick={onBuy}
          >
            🔮 Buy {rumorCount === 1 ? "Rumor" : `${rumorCount} Rumors`} (
            {game.intelCost * rumorCount}💰)
          </Button>
        </div>
        <div className="rounded-lg border border-teal-500/15 bg-teal-500/[0.04] p-3.5 min-h-[110px]">
          {game.revealedIntel.length ? (
            <>
              <div className="font-semibold text-teal-700 dark:text-teal-300 text-sm mb-1.5">
                📜 Revealed Intel:
              </div>
              {game.revealedIntel.map((i, idx) => (
                <div key={idx} className="text-[13px] py-0.5">
                  • 🗣️ '{i.port} wants {i.item}'
                </div>
              ))}
            </>
          ) : (
            <div className="text-muted-foreground text-center py-5 text-sm">
              ✨ No rumors revealed yet... Spend Gold to listen to the Broker's
              whispers.
            </div>
          )}
        </div>
        <div className="flex justify-end mt-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close Board
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Host only confirmation before a restart goes out over the wire. A
 * restart resets every captain currently in the harbor back to round one,
 * not just whoever clicks the button, and reopens the room to new joins,
 * so it's worth one extra click to make sure that's actually intended.
 */
export function RestartConfirmModal({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <RotateCcw className="h-5 w-5 text-rose-600 dark:text-rose-400" />{" "}
            Restart the voyage?
          </DialogTitle>
          <DialogDescription>
            Every captain currently in this harbor goes back to round one: Gold,
            cargo, artisans, and ship upgrades all reset. The harbor also
            reopens, so new captains can join again. This can't be undone.
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end gap-2 mt-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            Restart for Everyone
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function TutorialModal({
  open,
  onOpenChange,
  difficulty,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  difficulty: Difficulty;
}) {
  const [step, setStep] = useState(0);
  const steps = useMemo(() => tutorialSteps(difficulty), [difficulty]);
  const total = steps.length;
  const s = steps[step];
  const pct = Math.round(((step + 1) / total) * 100);
  const isLast = step === total - 1;

  function close() {
    setStep(0);
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) setStep(0);
        onOpenChange(v);
      }}
    >
      <DialogContent
        className={cn(HELP_FRAME_CLASS, "sm:max-w-[36rem] lg:max-w-[44rem]")}
      >
        <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto]">
          <header className="shrink-0 px-6 pt-6 pr-14 pb-4 [@media(max-height:540px)]:pt-4 [@media(max-height:540px)]:pb-3">
            <p className="text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase tabular-nums">
              Step {step + 1} of {total}
            </p>
            <DialogTitle className="mt-1.5 text-lg leading-snug font-semibold">
              {s.title}
            </DialogTitle>
            <DialogDescription className="sr-only">
              Tutorial step {step + 1} of {total}: {s.title}
            </DialogDescription>
            <Progress
              value={pct}
              className="mt-3.5 h-1 [@media(max-height:540px)]:mt-2.5"
            />
          </header>

          <div className="grid min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-6 px-6 lg:grid-cols-[12.5rem_minmax(0,1fr)]">
            <nav
              aria-label="Tutorial steps"
              className="hidden min-h-0 flex-col gap-0.5 overflow-y-auto pb-5 lg:flex"
            >
              {steps.map((st, i) => {
                const active = i === step;
                const done = i < step;
                return (
                  <button
                    key={st.id}
                    type="button"
                    aria-current={active ? "step" : undefined}
                    onClick={() => setStep(i)}
                    className={cn(
                      "flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors",
                      active
                        ? "bg-primary/10 font-semibold text-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums",
                        active
                          ? "bg-primary text-primary-foreground"
                          : done
                            ? "bg-primary/20 text-primary"
                            : "bg-muted text-muted-foreground",
                      )}
                    >
                      {i + 1}
                    </span>
                    <span className="truncate">{st.shortTitle}</span>
                  </button>
                );
              })}
            </nav>

            <div className="pm-scroll min-h-0 overflow-y-auto overscroll-contain pt-1 pr-2 pb-5 [@media(max-height:540px)]:pb-3">
              <div className="space-y-3.5 text-sm leading-[1.65] text-foreground/90">
                {s.paragraphs.map((p, i) => (
                  <p key={i}>
                    <RichText text={p} />
                  </p>
                ))}

                {s.subnote && (
                  <p className="text-[13px] text-muted-foreground">
                    {s.subnote}
                  </p>
                )}

                {s.cards && s.cards.length > 0 && (
                  <div
                    className={cn(
                      "grid gap-2.5",
                      CARD_GRID_CLASSES[s.cardColumns ?? 2],
                    )}
                  >
                    {s.cards.map((card, i) =>
                      card.icon ? (
                        <div
                          key={i}
                          className={cn(
                            "rounded-xl px-3 py-3.5 text-center",
                            TONE[card.tone].tint,
                          )}
                        >
                          <div className="text-[22px] leading-none">
                            {card.icon}
                          </div>
                          <p className="mt-2 text-[13px] font-semibold">
                            {card.title}
                          </p>
                          <p className="mt-1 text-[13px] leading-relaxed text-foreground/75">
                            {card.body}
                          </p>
                        </div>
                      ) : (
                        <div
                          key={i}
                          className={cn(
                            "rounded-xl border-l-[3px] px-3.5 py-3",
                            TONE[card.tone].edge,
                            TONE[card.tone].tint,
                          )}
                        >
                          <p className="text-[13px] font-semibold">
                            {card.title}
                          </p>
                          <p className="mt-1 text-[13px] leading-relaxed text-foreground/75">
                            {card.body}
                          </p>
                        </div>
                      ),
                    )}
                  </div>
                )}

                {s.bullets && s.bullets.length > 0 && (
                  <ul className="list-disc space-y-1.5 pl-5 marker:text-muted-foreground">
                    {s.bullets.map((b, i) => (
                      <li key={i}>
                        <RichText text={b} />
                      </li>
                    ))}
                    {s.kbdHint && (
                      <li>
                        <KbdText text={s.kbdHint.text} keys={s.kbdHint.keys} />
                      </li>
                    )}
                  </ul>
                )}

                {s.callout && (
                  <div className={CALLOUT_STYLES[s.callout.tone]}>
                    {s.callout.body.split("\n").map((line, i) => (
                      <div key={i}>
                        <RichText text={line} />
                      </div>
                    ))}
                  </div>
                )}

                {s.closingParagraphs && s.closingParagraphs.length > 0 && (
                  <div className="space-y-2.5">
                    {s.closingParagraphs.map((p, i) => (
                      <p key={i}>
                        <RichText text={p} />
                      </p>
                    ))}
                  </div>
                )}

                {!s.bullets && s.kbdHint && (
                  <p className="text-xs text-muted-foreground">
                    <KbdText text={s.kbdHint.text} keys={s.kbdHint.keys} />
                  </p>
                )}
              </div>
            </div>
          </div>

          <footer className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-t px-6 py-3.5 [@media(max-height:540px)]:py-2.5">
            <Button
              variant="ghost"
              size="sm"
              className="justify-self-start"
              disabled={step === 0}
              onClick={() => setStep((cur) => Math.max(0, cur - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Back
            </Button>
            <button
              type="button"
              onClick={close}
              className="cursor-pointer justify-self-center text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Skip tutorial
            </button>
            {isLast ? (
              <Button
                size="sm"
                className="justify-self-end pm-grad-primary text-white"
                onClick={close}
              >
                🚢 Set Sail!
              </Button>
            ) : (
              <Button
                size="sm"
                className="justify-self-end pm-grad-primary text-white"
                onClick={() => setStep((cur) => cur + 1)}
              >
                Continue <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </footer>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// One stat, its own tile instead of a pill sharing a row with three
// others. Reused for every number the profile leads with (Gold,
// Reputation, Ship Level), so a future stat is one more tile, not a
// rework of a cramped row.
function ProfileStatTile({
  icon,
  value,
  label,
  toneClassName,
}: {
  icon: React.ReactNode;
  value: string | number;
  label: string;
  toneClassName: string;
}) {
  return (
    <div className="rounded-lg bg-black/[0.03] dark:bg-white/[0.05] py-2 text-center">
      <div
        className={cn(
          "text-sm font-semibold flex items-center justify-center gap-1",
          toneClassName,
        )}
      >
        {icon} {value}
      </div>
      <div className="text-[10px] text-muted-foreground mt-0.5">{label}</div>
    </div>
  );
}

function CargoColumn({
  title,
  items,
  inventory,
  colorFor,
}: {
  title: string;
  items: string[];
  inventory: Record<string, number>;
  colorFor: (item: string) => string | undefined;
}) {
  return (
    <div>
      <div className="text-[10px] font-medium text-muted-foreground mb-1">
        {title}
      </div>
      {items.map((item) => (
        <div key={item} className="flex items-center text-[12px] py-0.5">
          <ItemIcon item={item} className="mr-1.5 h-3.5 w-3.5" />
          <span className="flex-1" style={{ color: colorFor(item) }}>
            {item}
          </span>
          <b style={{ color: colorFor(item) }}>{inventory[item] || 0}</b>
        </div>
      ))}
    </div>
  );
}

/**
 * The "click a collapsed roster bar, see everything" popup. Doubles as a
 * bankrupt captain's spectator window. There's no separate read only
 * board, watching the rest of the room just means opening their popups.
 *
 * Laid out as a profile: an identity header, a headline stat row, Renown
 * underneath it, then cargo/workers and modules/log side by side. The
 * previous version stacked seven separate boxes in one narrow column
 * inside a wide dialog, tightly packed text top to bottom while using
 * barely half the available width; this uses the width instead.
 */
export function PlayerDetailModal({
  open,
  onOpenChange,
  player,
  isMe,
  detail,
  loading,
  legacy,
  difficulty,
  colorFor,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  player: PublicUser | null;
  isMe: boolean;
  detail: PlayerDetailData | null | undefined;
  loading: boolean;
  legacy: CaptainLegacySummary | null | undefined;
  // The viewer's own tier. Difficulty is room wide, so this correctly
  // describes any captain in the harbor without adding it to the payload.
  difficulty: Difficulty;
  // [MANIFEST 16: Colorblind Safe Palette] Optional, falls back to the
  // plain COLORS lookup when a caller hasn't wired useColorPreference in.
  colorFor?: (item: string) => string | undefined;
}) {
  const resolveColor = itemColorResolver(colorFor);
  // Only artisans this voyage has actually unlocked, and each group reports
  // how many are trained. Difficulty is a room property so the viewer's own
  // tier is authoritative for everyone; the round comes from the subject's own
  // payload, so a captain a checkpoint behind is still described correctly.
  const workerGroups = detail
    ? unlockedWorkerTypes(difficulty, detail.round).map((w) => {
        const list = detail.workers?.[w.id] ?? [];
        return {
          icon: w.icon,
          name: w.plural,
          list,
          skilled: list.filter((x) => x.isSkilled).length,
        };
      })
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              {player && (
                <Avatar
                  hue={player.avatarHue}
                  name={player.displayName}
                  size={44}
                />
              )}
              <div>
                <DialogTitle className="flex items-center gap-2 text-base">
                  {player?.displayName ?? "Captain"}
                  {isMe && (
                    <span className="text-xs text-muted-foreground font-normal">
                      (you)
                    </span>
                  )}
                </DialogTitle>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {detail
                    ? phaseLabel({
                        phase: detail.phase,
                        currentRound: detail.round,
                      })
                    : loading
                      ? "Loading…"
                      : "Unavailable"}
                </div>
              </div>
            </div>
            {detail?.phase === "bankruptcy" && (
              <Pill tone="rose" className="shrink-0">
                💥 Bankrupt, spectating
              </Pill>
            )}
            {detail?.phase === "endgame" && (
              <Pill tone="amber" className="shrink-0">
                🏁 Voyage Complete
              </Pill>
            )}
          </div>
          <DialogDescription className="sr-only">
            Detailed voyage status
          </DialogDescription>
        </DialogHeader>

        {!detail ? (
          <div className="flex items-center justify-center gap-2 text-muted-foreground text-sm py-10">
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Asking the harbor
                master…
              </>
            ) : (
              "Not available right now, they may have stepped away."
            )}
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Headline: this voyage's numbers, each in its own tile
                instead of a row of pills competing for space. */}
            <div className="grid grid-cols-3 gap-2">
              <ProfileStatTile
                icon={<Coins className="h-3.5 w-3.5" />}
                value={detail.money}
                label="Gold"
                toneClassName="text-emerald-600 dark:text-emerald-400"
              />
              <ProfileStatTile
                icon={<Trophy className="h-3.5 w-3.5" />}
                value={detail.score}
                label="Reputation"
                toneClassName="text-amber-600 dark:text-amber-400"
              />
              <ProfileStatTile
                icon={<Ship className="h-3.5 w-3.5" />}
                value={detail.shipLevel}
                label="Ship Level"
                toneClassName="text-teal-600 dark:text-teal-400"
              />
            </div>

            {/* Renown is server side, account wide data (see
                src/lib/game/legacy.ts), so it's shown independently of
                the live cargo/workers/log below, which relies on that
                captain's own client relaying it back and can be
                unavailable if they've stepped away. */}
            {legacy && <CaptainLegacyCard legacy={legacy} compact />}

            {/* Body: cargo and workers on the left, modules and the log
                on the right, instead of four boxes stacked one under
                the other in a single narrow column. */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              <div className="space-y-3.5">
                <div className="rounded-xl border border-teal-500/15 bg-teal-500/[0.03] p-3.5">
                  <h4 className="text-xs font-semibold text-muted-foreground mb-2">
                    📦 Cargo
                  </h4>
                  <div className="grid grid-cols-2 gap-x-4">
                    <CargoColumn
                      title="Raw Materials"
                      items={unlockedResources(difficulty, detail.round)}
                      inventory={detail.inventory}
                      colorFor={resolveColor}
                    />
                    <CargoColumn
                      title="Finished Goods"
                      items={unlockedProducts(difficulty, detail.round)}
                      inventory={detail.inventory}
                      colorFor={resolveColor}
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-black/10 dark:border-white/10 p-3.5">
                  <h4 className="text-xs font-semibold text-muted-foreground mb-2">
                    👥 Artisans
                  </h4>
                  {workerGroups.every((g) => g.list.length === 0) ? (
                    <p className="text-xs text-muted-foreground">
                      No artisans hired yet.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {workerGroups
                        .filter((g) => g.list.length > 0)
                        .map((g) => (
                          <div key={g.name}>
                            <div className="text-[11px] font-semibold mb-1">
                              {g.icon} {g.name} ({g.list.length})
                            </div>
                            {g.list.map((w, i) => (
                              <div
                                key={i}
                                className="text-[11px] text-muted-foreground"
                              >
                                {w.task
                                  ? `Working: ${w.task}${w.isSkilled ? " ⭐" : ""}`
                                  : `Idle${w.isSkilled ? " ⭐" : ""}`}
                              </div>
                            ))}
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3.5">
                <div className="rounded-xl border border-black/10 dark:border-white/10 p-3.5">
                  <h4 className="text-xs font-semibold text-muted-foreground mb-2">
                    🔧 Equipped Modules
                  </h4>
                  {detail.equippedModules.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No modules installed.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {detail.equippedModules.map((m) => (
                        <div key={m.id} className="text-[12px]">
                          {m.icon} <strong>{m.name}</strong>: {m.desc}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-black/10 dark:border-white/10 p-3.5">
                  <h4 className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5" /> Recent Log
                  </h4>
                  <ScrollArea className="h-40 pr-2">
                    {detail.logs.length === 0 ? (
                      <p className="text-xs text-muted-foreground/70 italic">
                        Nothing logged yet.
                      </p>
                    ) : (
                      <div className="space-y-0.5 font-mono text-[11px] leading-relaxed">
                        {detail.logs.map((l, i) => (
                          <div
                            key={i}
                            className="whitespace-pre-wrap break-words"
                          >
                            {l}
                          </div>
                        ))}
                      </div>
                    )}
                  </ScrollArea>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
