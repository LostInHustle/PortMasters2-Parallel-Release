"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import type { Socket } from "socket.io-client";
import {
  api,
  type ChatMessage,
  type PublicUser,
  type RoomDetail,
} from "@/lib/api";
import type { VoyageCompleteEvent } from "@/lib/realtime";
import type { CaptainLegacySummary } from "@/lib/game/legacy";
import {
  APP_NAME,
  BROKERS_FAVOR_UNLOCK_LEVEL,
  guideSections,
  tipsSections,
  WORD_ON_THE_DOCKS_THRESHOLD,
} from "@/lib/game/constants";
import { meritById } from "@/lib/game/merits";
import { useRealtime } from "@/lib/useRealtime";
import { useGameSession } from "@/lib/useGameSession";
import { usePhaseSync } from "@/lib/usePhaseSync";
import { usePlayerDetail, type PlayerDetailData } from "@/lib/usePlayerDetail";
import { useBarter, type BarterOffer } from "@/lib/useBarter";
import {
  useAid,
  type GrantedLoan,
  type RepaidLoan,
  type RedirectedLoanClosed,
} from "@/lib/useAid";
import {
  useBacking,
  type BackingCovered,
  type BackingResolved,
  type OutstandingLoan,
} from "@/lib/useBacking";
import {
  useConvoy,
  type VentureOutcome,
  type VentureSettlement,
} from "@/lib/useConvoy";
import { useNotificationCenter } from "@/lib/useNotifications";
import { PlayerDetailModal } from "./game/GameModals";
import { GameStatusPanel } from "./game/GameStatusPanel";
import { GamePhasePanel } from "./game/GamePhasePanel";
import { GameControlPanel } from "./game/GameControlPanel";
import {
  GuideModal,
  RumorBoardModal,
  TutorialModal,
  RestartConfirmModal,
  NotificationHistoryModal,
} from "./game/GameModals";
import { MembersPanel } from "./MembersPanel";
import { FleetTicker } from "./FleetTicker";
import { ChatPanel } from "./ChatPanel";
import { Avatar, HarborCrest, MeritIcon, OnlineDot, Pill } from "./shared";
import { NotificationCenter } from "./NotificationCenter";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scrollArea";
import { toast } from "sonner";
import {
  BookOpen,
  DoorOpen,
  Copy,
  Lightbulb,
  Users,
  MessageCircle,
  LifeBuoy,
  Bell,
  Palette,
  Ship,
} from "lucide-react";
import { cn, normalizeRoomName } from "@/lib/utils";
import { useColorPreference } from "@/lib/useColorPreference";
import {
  acceptBarterOffer,
  applyTidewatchSurge,
  claimWordOnTheDocksReward,
  clearRedirectedLoan,
  contributeToVenture,
  grantLoan,
  nextPhase,
  pledgeBacking,
  purchaseIntel,
  receiveBackedCoverage,
  receiveBackingOutcome,
  receiveLoan,
  receiveRepayment,
  receiveVentureSettlement,
  repayLoan,
  settleBarterTrade,
} from "@/lib/game/engine";

// Browser scoped: the onboarding guide is a "you have played this before"
// signal, not per room state, so joining a second harbor does not replay it.
const TUTORIAL_SEEN_KEY = "portmasters_tutorial_seen";

export function GameRoom({
  me,
  room,
  onLeave,
}: {
  me: PublicUser;
  room: RoomDetail;
  onLeave: () => void;
}) {
  const { socket, connected, authed, onlineUsers } = useRealtime(me);
  const { state, act, ctx, flush, startingGoldBonus } = useGameSession(
    room.id,
    socket,
    me.id,
    room.difficulty,
  );
  const phaseSync = usePhaseSync(
    room.id,
    socket,
    state.game,
    act,
    authed,
    me.id,
    startingGoldBonus,
  );

  // A trade involving me just closed, on either side: as the one who
  // clicked Trade (pay the requested item, receive the offered one), or
  // as the original poster (receive the requested item, the offered
  // side was already escrowed away the moment the offer was posted).
  const onBarterFulfilled = useCallback(
    (offer: BarterOffer, accepterId: string) => {
      if (accepterId === me.id) {
        act((g, l) =>
          acceptBarterOffer(
            g,
            offer.requestItem,
            offer.requestAmount,
            offer.offerItem,
            offer.offerAmount,
            l,
          ),
        );
      } else if (offer.fromUserId === me.id) {
        act((g, l) =>
          settleBarterTrade(g, offer.requestItem, offer.requestAmount, l),
        );
      }
    },
    [act, me.id],
  );
  const barter = useBarter(socket, room.id, me.id, onBarterFulfilled);

  // A loan involving me just resolved, on either side: as the helper
  // (debit my Gold, the request I funded is now gone) or as the borrower
  // (credit my Gold, record the debt). Mirrors onBarterFulfilled above.
  const onAidGranted = useCallback(
    (loan: GrantedLoan, role: "borrower" | "helper") => {
      if (role === "borrower") {
        act((g, l) =>
          receiveLoan(
            g,
            {
              id: loan.requestId,
              fromUserId: loan.helperId,
              fromName: loan.helperName,
              amount: loan.amount,
            },
            l,
          ),
        );
      } else {
        act((g, l) =>
          grantLoan(
            g,
            {
              id: loan.requestId,
              borrowerId: loan.borrowerId,
              borrowerName: loan.borrowerName,
              amount: loan.amount,
            },
            l,
          ),
        );
      }
    },
    [act],
  );
  // I'm the lender, being repaid: either a captain paying me back early,
  // or a forced settlement at the end of the final round (see the
  // _pendingDebtSettlements effect below), identical from this side.
  const onAidRepaid = useCallback(
    (loan: RepaidLoan) => {
      act((g, l) =>
        receiveRepayment(g, loan.debtId, loan.amount, loan.fromName, l),
      );
    },
    [act],
  );
  // [MANIFEST 07: Bequest Routing] I was the lender, but redirected this
  // specific loan before it was repaid; the Gold already went to the
  // redirect target's own client via their own onAidRepaid, this only
  // stops my client from carrying a closed debt forever.
  const onAidRedirectedClosed = useCallback(
    (closed: RedirectedLoanClosed) => {
      act((g, l) =>
        clearRedirectedLoan(g, closed.debtId, closed.redirectedToName, l),
      );
    },
    [act],
  );
  const aid = useAid(
    socket,
    room.id,
    me.id,
    onAidGranted,
    onAidRepaid,
    onAidRedirectedClosed,
  );

  // [MANIFEST 05: Backing] The server just accepted my own pledge to back
  // someone else's loan (see backing:offer in src/server/realtime.ts);
  // escrow it immediately, same as any other cross player commitment.
  const onBackingAccepted = useCallback(
    (loan: OutstandingLoan) => {
      if (loan.backedAmount)
        act((g, l) => pledgeBacking(g, loan.backedAmount!, l));
    },
    [act],
  );
  // A loan I backed just resolved, one way or another: called on (partly
  // or fully) or never needed at all. Mirrors onAidRepaid above.
  const onBackingResolved = useCallback(
    (resolved: BackingResolved) => {
      act((g, l) =>
        receiveBackingOutcome(
          g,
          resolved.refundAmount,
          resolved.calledAmount,
          l,
        ),
      );
    },
    [act],
  );
  // I'm the lender: a backer just covered part of a shortfall a borrower
  // couldn't pay directly, on top of (never instead of) whatever the
  // borrower themselves paid via onAidRepaid.
  const onBackingCovered = useCallback(
    (covered: BackingCovered) => {
      act((g, l) =>
        receiveBackedCoverage(
          g,
          covered.amount,
          covered.backerName,
          covered.borrowerName,
          l,
        ),
      );
    },
    [act],
  );
  const backing = useBacking(
    socket,
    room.id,
    me.id,
    onBackingAccepted,
    onBackingResolved,
    onBackingCovered,
  );

  // [MANIFEST 04: Convoy Ventures] The server already confirmed this
  // contribution was accepted (see venture:contribute in
  // src/server/realtime.ts); this is the one place it actually gets
  // deducted from my own Gold, at exactly the accepted amount, which can be
  // less than what I asked to give if the venture was topped up moments
  // earlier by someone else.
  const onVentureContributed = useCallback(
    (_ventureId: string, accepted: number) => {
      act((g, l) => contributeToVenture(g, accepted, l));
    },
    [act],
  );
  // Fires on every client the moment any venture in the room resolves, for
  // any of the three outcomes; only apply the Gold effect if I actually
  // contributed to this particular one.
  const onVentureSettled = useCallback(
    (
      _ventureId: string,
      outcome: VentureOutcome,
      settlements: VentureSettlement[],
    ) => {
      const mine = settlements.find((s) => s.userId === me.id);
      if (!mine) return;
      act((g, l) => receiveVentureSettlement(g, mine.amount, l, outcome));
      if (outcome === "filled") {
        toast.success("⚓ Convoy Venture filled!", {
          description: `Your share: +${mine.amount} Gold.`,
        });
      } else if (outcome === "failed") {
        toast("⚓ Convoy Venture missed its deadline", {
          description: `Partial refund: +${mine.amount} Gold.`,
        });
      } else {
        toast("⚓ Convoy Venture cancelled", {
          description: `Another venture in the harbor already claimed this voyage's one chance. Full refund: +${mine.amount} Gold.`,
        });
      }
    },
    [act, me.id],
  );
  const convoy = useConvoy(
    socket,
    room.id,
    onVentureContributed,
    onVentureSettled,
  );

  // Joins this room's Socket.IO channel, rerun every time `authed` goes
  // back to true, not just on mount. The socket is a singleton (see
  // useRealtime.ts) that survives across reconnects, but the server
  // gives every reconnect a brand new connection with no room recorded
  // against it. Without rejoining here, a captain whose connection so
  // much as blips keeps looking connected, but every room scoped event
  // they send afterward (ready votes, status, barter, aid) is silently
  // dropped server side: the room ends up with everyone "ready" and no
  // way to actually advance, with no error to explain why. authed (from
  // useRealtime) flips false then back to true on every reconnect, which
  // is exactly the signal this needs, rather than the raw socket
  // "connect" event firing before authentication has actually completed.
  useEffect(() => {
    if (!socket || !authed) return;
    socket.emit("room:join", { roomId: room.id });
  }, [socket, authed, room.id]);

  // Fires once, the moment every captain still seated in the room has
  // reached either the endgame screen or bankruptcy (see
  // maybeConcludeVoyage in src/server/realtime.ts): who was crowned Sea
  // Master, and everyone's final standing. Refetches my own Captain's
  // Legacy right after, since that's the one place its Renown XP,
  // level, and Sea Master crown count actually change. Cleared on
  // "room:restarted" so a fresh voyage's Endgame screen doesn't show the
  // previous one's standings while waiting on the new one to conclude.
  const [voyageResult, setVoyageResult] = useState<VoyageCompleteEvent | null>(
    null,
  );
  const [myLegacy, setMyLegacy] = useState<CaptainLegacySummary | null>(null);
  useEffect(() => {
    if (!socket) return;
    const onVoyageComplete = (data: VoyageCompleteEvent) => {
      if (data.roomId !== room.id) return;
      setVoyageResult(data);
      api
        .getLegacy()
        .then(({ legacy }) => setMyLegacy(legacy))
        .catch(() => {});
      const mine = data.standings.find((s) => s.userId === me.id);
      if (mine?.crowned) {
        toast.success("Crowned Sea Master!", {
          description: `Highest Reputation in the harbor this voyage: ${mine.reputation}.`,
        });
      }
      if (mine?.brokersFavorUnlocked) {
        toast.success("🤝 Broker's Favor unlocked!", {
          description: `Renown Level ${BROKERS_FAVOR_UNLOCK_LEVEL} reached. The Broker owes you one, starting next voyage.`,
        });
      }
      for (const meritId of mine?.newMerits ?? []) {
        const merit = meritById(meritId);
        if (!merit) continue;
        toast.success(`Captain's Merit earned: ${merit.name}`, {
          description: merit.desc,
          icon: <MeritIcon id={merit.id} className="h-4 w-4" />,
        });
      }
    };
    const onRestarted = (data: { roomId: string }) => {
      if (data.roomId !== room.id) return;
      setVoyageResult(null);
    };
    socket.on("room:voyage_complete", onVoyageComplete);
    socket.on("room:restarted", onRestarted);
    return () => {
      socket.off("room:voyage_complete", onVoyageComplete);
      socket.off("room:restarted", onRestarted);
    };
  }, [socket, room.id, me.id]);

  // settleOutstandingDebts (engine.ts) runs deep inside the endRound
  // mutation, with no way to call socket.emit itself, so it leaves the
  // settlements it made on this transient field for this effect to relay
  // and clear, the same way _draftChoices/_newModule signal the React
  // layer for other once per round actions.
  useEffect(() => {
    const pending = state.game._pendingDebtSettlements;
    if (!pending || pending.length === 0) return;
    for (const s of pending) aid.repay(s.lenderId, s.amount, s.debtId);
    act((g) => {
      g._pendingDebtSettlements = [];
    });
  }, [state.game._pendingDebtSettlements, aid.repay, act]);

  // [MANIFEST 02: Word on the Docks] completeOrder (engine.ts) sets this the
  // instant this captain's own running total crosses the threshold; only
  // the server actually knows whether anyone else in the room got there
  // first, so this just reports the claim and clears the flag, the same
  // relay then clear shape as _pendingDebtSettlements above.
  useEffect(() => {
    if (!state.game._pendingDocksClaim || !socket) return;
    socket.emit("docks:claim", { roomId: room.id });
    act((g) => {
      g._pendingDocksClaim = undefined;
    });
  }, [state.game._pendingDocksClaim, socket, room.id, act]);

  // The server has decided who, if anyone, won this voyage's Word on the
  // Docks race. Only the winner's own client actually credits the Gold
  // (claimWordOnTheDocksReward), since Gold is this captain's own local
  // truth; everyone else in the room just hears about it, the same split
  // every other cross player event in this file already follows.
  useEffect(() => {
    if (!socket) return;
    const onDocksWon = (data: {
      roomId: string;
      winnerId: string;
      winnerName: string;
      reward: number;
    }) => {
      if (data.roomId !== room.id) return;
      if (data.winnerId === me.id) {
        act((g, l) => claimWordOnTheDocksReward(g, l));
        toast.success("📣 Word on the Docks!", {
          description: `First to complete ${WORD_ON_THE_DOCKS_THRESHOLD} trade orders this voyage. +${data.reward} Gold.`,
        });
      } else {
        toast("📣 Word on the Docks", {
          description: `${data.winnerName} was first to complete ${WORD_ON_THE_DOCKS_THRESHOLD} trade orders this voyage.`,
        });
      }
    };
    socket.on("docks:won", onDocksWon);
    return () => {
      socket.off("docks:won", onDocksWon);
    };
  }, [socket, room.id, me.id, act]);

  // [MANIFEST 03: Tidewatch Alerts] The server has decided the room's
  // combined Reputation cleared the threshold (see the game:status handler
  // in src/server/realtime.ts). Unlike Word on the Docks there is no winner
  // here, every captain in the room applies the same flip and sees the same
  // toast; the room:system chat message is the room wide announcement,
  // this toast is just each captain's own client noticing the same thing.
  useEffect(() => {
    if (!socket) return;
    const onSurge = (data: { roomId: string }) => {
      if (data.roomId !== room.id) return;
      act((g, l) => applyTidewatchSurge(g, l));
      toast("🌊 Tidewatch Alert", {
        description:
          "The harbor takes notice of a bustling crew. One more cargo lot joins the Port Purchase board for the rest of this voyage.",
      });
    };
    socket.on("tidewatch:surge", onSurge);
    return () => {
      socket.off("tidewatch:surge", onSurge);
    };
  }, [socket, room.id, act]);

  const handleRepayLoan = useCallback(
    (debtId: string) => {
      const debt = state.game.debts.find((d) => d.id === debtId);
      if (!debt) return;
      act((g, l) => repayLoan(g, debtId, l));
      aid.repay(debt.counterpartyId, debt.amount, debtId);
    },
    [act, aid.repay, state.game.debts],
  );

  const notifications = useNotificationCenter();
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  // [MANIFEST 16: Colorblind Safe Palette] colorFor threads down to every
  // panel that colors a good's name; see useColorPreference for why this
  // stays client only.
  const { colorblindSafe, setColorblindSafe, colorFor } = useColorPreference();

  const myDetail = useCallback(
    (): PlayerDetailData => ({
      money: state.game.money,
      score: state.game.score,
      shipLevel: state.game.shipLevel,
      round: state.game.currentRound,
      phase: state.game.phase,
      inventory: state.game.inventory,
      workers: state.game.workers,
      equippedModules: state.game.equippedModules,
      logs: state.logs.slice(-30),
    }),
    [state.game, state.logs],
  );
  const playerDetail = usePlayerDetail(socket, room.id, myDetail);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);

  const [guideOpen, setGuideOpen] = useState(false);
  const [tipsOpen, setTipsOpen] = useState(false);
  const [rumorOpen, setRumorOpen] = useState(false);
  const [tutOpen, setTutOpen] = useState(false);
  const [restartConfirmOpen, setRestartConfirmOpen] = useState(false);

  const [roomMessages, setRoomMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<
    Array<PublicUser & { joinedAt?: string }>
  >(room.members);

  // The host can change (the original one left before the voyage even
  // started, say), so this is kept live from the room:members broadcast
  // rather than frozen at whatever it was when this component mounted.
  // The member list is also kept live here so the DM candidate list and
  // player detail modal always see the current roster, not just the
  // snapshot that arrived via REST on mount.
  const [hostId, setHostId] = useState<string>(room.host.id);
  // [MANIFEST 14: Harbor Watch] Rides the same room:members broadcast
  // hostId already reads live from; whether I'm muted only ever matters to
  // my own client, which is why this derives amIMuted below rather than
  // exposing the whole list past what MembersPanel needs to render it.
  const [mutedUserIds, setMutedUserIds] = useState<string[]>([]);
  useEffect(() => {
    if (!socket) return;
    const onMembers = (data: {
      roomId: string;
      members?: Array<PublicUser & { joinedAt?: string }>;
      hostId: string | null;
      mutedUserIds?: string[];
    }) => {
      if (data.roomId !== room.id) return;
      if (data.hostId) setHostId(data.hostId);
      if (data.members) setMembers(data.members);
      if (data.mutedUserIds) setMutedUserIds(data.mutedUserIds);
    };
    socket.on("room:members", onMembers);
    return () => {
      socket.off("room:members", onMembers);
    };
  }, [socket, room.id]);
  const isHost = hostId === me.id;
  const amIMuted = mutedUserIds.includes(me.id);

  // DM state
  const [dmTarget, setDmTarget] = useState<PublicUser | null>(null);
  const [dmHistory, setDmHistory] = useState<ChatMessage[]>([]);

  // Which chat tab is showing, lifted out of the Tabs component itself so
  // a notification click can jump the user straight to the right one.
  const [chatTab, setChatTab] = useState<"room" | "dm">("room");

  // Load room detail (members + chat history) on mount.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { room: detail, messages } = await api.getRoom(room.id);
        if (!alive) return;
        setRoomMessages(messages);
        setMembers(detail.members);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      alive = false;
    };
  }, [room.id]);

  // Pop up a fifteen second notification for every action's worth of new ledger
  // entries, grouped together. A single action like ending a round can
  // write out half a dozen lines at once, and that should read as one
  // event, not a flood of separate popups. It mirrors into the ledger
  // itself at the same time since state.logs already holds the full
  // history. Rendered as separate stacked lines (not one string joined
  // with "\n") since a toast's default CSS collapses literal newlines.
  //
  // Driven by state.newLines (the lines the reducer's own APPLY case just
  // added) rather than diffing state.logs.length against a remembered
  // count. The length diff used to be how this worked, and it quietly broke
  // for good the moment a voyage's ledger reached its cap of 500 entries: once
  // logs.length pins at 500, trimming one entry off the front for every one
  // pushed onto the back, the length never grows again, so every action
  // from then on read as "nothing new" and stopped popping a toast at all
  // (the permanent ledger panel kept recording them the whole time, since
  // it just renders state.logs directly). newLines already knows exactly
  // what a given action added, independent of how the array is trimmed.
  useEffect(() => {
    if (!state.loaded) return;
    const lines = state.newLines.filter((l) => l.trim().length > 0);
    if (lines.length === 0) return;
    notifications.push({
      icon: "📜",
      title: "Captain's Ledger",
      lines,
    });
  }, [state.newLines, state.loaded, notifications.push]);

  // Every room/DM message pops up as its own fifteen second notification too,
  // regardless of which chat tab is currently open, so it's never missed.
  // Clicking it jumps straight to the conversation it came from.
  useEffect(() => {
    if (!socket) return;
    const onRoomMsg = (data: { roomId: string; message: ChatMessage }) => {
      if (data.roomId !== room.id || data.message.sender.id === me.id) return;
      notifications.push({
        icon: "⚓",
        title: `${data.message.sender.displayName} · Harbor`,
        lines: [data.message.content],
        onActivate: () => setChatTab("room"),
      });
    };
    const onDm = (message: ChatMessage) => {
      if (message.sender.id === me.id) return;
      notifications.push({
        icon: "✉️",
        title: `${message.sender.displayName} · Direct`,
        lines: [message.content],
        onActivate: () => {
          setChatTab("dm");
          openDm(message.sender);
        },
      });
    };
    socket.on("chat:room", onRoomMsg);
    socket.on("chat:dm", onDm);
    return () => {
      socket.off("chat:room", onRoomMsg);
      socket.off("chat:dm", onDm);
    };
  }, [socket, room.id, me.id, notifications.push]);

  // First time tutorial hint.
  //
  // This flag was read but never written anywhere in the app, so the guard was
  // always false and the guide reopened every time the room returned to phase
  // 0. A restart does exactly that (restartGame calls showWelcome, which sets
  // phase 0), which is why the guide replayed mid session. Recording the flag
  // the moment the guide is dismissed is what actually makes it "first time".
  // The ref is a second guard so it can fire at most once per mount even
  // before the write lands.
  const autoTutorialFired = useRef(false);
  useEffect(() => {
    if (autoTutorialFired.current) return;
    const seen =
      typeof window !== "undefined"
        ? localStorage.getItem(TUTORIAL_SEEN_KEY)
        : null;
    if (!seen && state.loaded && state.game.phase === 0) {
      autoTutorialFired.current = true;
      const t = setTimeout(() => setTutOpen(true), 600);
      return () => clearTimeout(t);
    }
  }, [state.loaded, state.game.phase]);

  // Dismissing the guide, however it was opened, is what marks it seen.
  // Wrapped in try/catch because localStorage throws outright in private
  // browsing on some engines, and a storage failure must not break the modal.
  const handleTutorialOpenChange = useCallback((open: boolean) => {
    setTutOpen(open);
    if (!open && typeof window !== "undefined") {
      try {
        localStorage.setItem(TUTORIAL_SEEN_KEY, "1");
      } catch {
        /* storage unavailable; the guide simply offers itself again */
      }
    }
  }, []);

  const handleSave = useCallback(async () => {
    try {
      await api.saveGameState(room.id, state.game);
      toast.success("Progress saved", {
        description: "Your voyage is recorded on the server.",
      });
    } catch {
      toast.error("Save failed", {
        description: "Could not reach the harbor master.",
      });
    }
  }, [room.id, state.game]);

  const handleNext = useCallback(() => {
    phaseSync.markReady((g, l) =>
      nextPhase(
        g,
        ctx,
        l,
        g.phase === "barter" ? barter.takeMyOpenRefunds() : [],
      ),
    );
  }, [phaseSync, ctx, barter.takeMyOpenRefunds]);

  const handleSetSail = useCallback(() => {
    phaseSync.startGame();
  }, [phaseSync]);

  const handleRestart = useCallback(() => {
    if (!isHost) {
      toast.error("Only the host can restart the voyage");
      return;
    }
    setRestartConfirmOpen(true);
  }, [isHost]);

  const confirmRestart = useCallback(() => {
    phaseSync.restartVoyage();
  }, [phaseSync]);

  // Keyboard shortcuts (preserved from original).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.ctrlKey && e.key === "s") {
        e.preventDefault();
        handleSave();
      } else if (e.ctrlKey && e.key === "n") {
        e.preventDefault();
        handleNext();
      } else if (e.ctrlKey && e.key === "r") {
        e.preventDefault();
        handleRestart();
      } else if (e.key === "F1") {
        e.preventDefault();
        setGuideOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleSave, handleNext, handleRestart]);

  async function handleLeave() {
    try {
      await flush();
    } catch {
      /* ignore */
    }
    try {
      await api.leaveRoom(room.id);
      // Only once membership is genuinely gone. The REST route above runs in a
      // Next request and cannot reach the socket server, so this is what tells
      // the harbor to drop this captain from the live roster and clear their
      // open barter offers and aid request; without it they linger on everyone
      // else's roster until their socket happens to drop.
      //
      // Deliberately inside the try, after the await: if the leave failed, the
      // captain is still a member and the room's ready check still counts them,
      // so announcing a departure that did not happen would be worse than
      // staying quiet.
      socket?.emit("room:leave", { roomId: room.id });
    } catch {
      /* ignore */
    }
    onLeave();
  }

  // Renown (Captain's Legacy) is server side, account wide data, unlike
  // the rest of the detail popup (cargo, workers, log), which is relayed
  // peer to peer and only available while that captain's own client is
  // connected and responsive. Fetched fresh on every click rather than
  // cached indefinitely, same as playerDetail.requestDetail below, so a
  // captain who just finished another voyage elsewhere shows their
  // current standing.
  const [otherLegacy, setOtherLegacy] = useState<
    Record<string, CaptainLegacySummary>
  >({});
  const handleSelectPlayer = useCallback(
    (userId: string) => {
      setSelectedPlayerId(userId);
      playerDetail.requestDetail(userId);
      api
        .getLegacyFor(userId)
        .then(({ legacy }) =>
          setOtherLegacy((prev) => ({ ...prev, [userId]: legacy })),
        )
        .catch(() => {});
    },
    [playerDetail],
  );

  async function openDm(user: PublicUser) {
    if (user.id === me.id) return;
    setDmTarget(user);
    try {
      const { messages } = await api.getDmHistory(user.id);
      setDmHistory(messages);
    } catch {
      setDmHistory([]);
    }
  }

  function copyCode() {
    navigator.clipboard?.writeText(room.code).then(
      () => toast.success("Room code copied", { description: room.code }),
      () => {},
    );
  }

  const onlineInLobby = onlineUsers.filter((u) => u.id !== me.id);

  if (!state.loaded) {
    return (
      <div className="pm-canvas flex min-h-[100dvh] items-center justify-center">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Ship className="h-5 w-5 animate-pulse text-teal-500" /> Weighing
          anchor…
        </div>
      </div>
    );
  }

  return (
    <div className="pm-canvas flex min-h-[100dvh] w-full flex-col lg:h-[100dvh] lg:min-h-0 lg:overflow-hidden">
      {/* Top bar */}
      <header className="sticky top-0 z-30 shrink-0 px-3 py-3 sm:px-5 lg:static">
        <div className="pm-glass mx-auto flex h-[60px] w-full max-w-[1600px] items-center justify-between gap-3 rounded-2xl px-4">
          <div className="flex min-w-0 items-center gap-3">
            <HarborCrest className="h-9 w-9" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate font-bold leading-tight">
                  {normalizeRoomName(room.name)}
                </h1>
                <Pill tone="sea" className="shrink-0">
                  <Users className="h-3 w-3" /> {members.length}
                </Pill>
              </div>
              <button
                onClick={copyCode}
                title="Copy room code"
                className="pm-pressable flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
              >
                <span className="font-mono tracking-widest">{room.code}</span>
                <Copy className="h-3 w-3" />
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Pill tone="emerald" className="hidden sm:inline-flex">
              <OnlineDot online={connected && authed} size={8} />{" "}
              {connected && authed ? "Live" : "Linking…"}
            </Pill>
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "rounded-lg",
                colorblindSafe && "text-teal-600 dark:text-teal-400",
              )}
              onClick={() => setColorblindSafe(!colorblindSafe)}
              title={
                colorblindSafe
                  ? "Colorblind safe palette on, click to use the default colors"
                  : "Use a colorblind safe palette for goods"
              }
            >
              <Palette className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="relative rounded-lg"
              onClick={() => {
                setNotificationsOpen((v) => !v);
                notifications.markAllRead();
              }}
              title="Notifications"
            >
              <Bell className="h-4 w-4" />
              {notifications.unreadCount > 0 && (
                <Pill
                  tone="rose"
                  className="absolute -top-1 -right-1 h-4 min-w-[16px] justify-center !px-1 !py-0 text-[10px]"
                >
                  {notifications.unreadCount > 9
                    ? "9+"
                    : notifications.unreadCount}
                </Pill>
              )}
            </Button>
            <div className="flex items-center gap-2 border-l border-black/5 pl-2 dark:border-white/10">
              <Avatar hue={me.avatarHue} name={me.displayName} size={30} ring />
              <Button
                variant="ghost"
                size="sm"
                className="rounded-lg"
                onClick={handleLeave}
              >
                <DoorOpen className="mr-1.5 h-4 w-4" /> Leave
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Main layout */}
      <main className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col gap-2.5 px-3 pb-3 sm:px-5">
        {/* [MANIFEST 18: Fleet Ticker] Full width on every screen size, so
            the whole harbor's headline numbers are visible without scrolling
            past the phase panel first, which the roster below already
            requires on anything under the lg breakpoint. It always renders,
            even for a lone captain, so a second arrival never shoves the
            entire workspace downward. */}
        <FleetTicker
          socket={socket}
          roomId={room.id}
          me={me}
          initialMembers={members}
        />
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[clamp(232px,21vw,292px)_minmax(0,1fr)_clamp(272px,24vw,348px)] lg:overflow-hidden">
          {/* Left: the captain's own rail. On desktop it is exactly the
              height of the workspace and GameStatusPanel scrolls its own
              contents, so a growing hold, loan list, or ledger can never
              push the page or move the center column. On smaller screens it
              is just another stacked block with its natural height. */}
          <div className="order-2 min-h-0 lg:order-1 lg:h-full">
            <div className="pm-glass h-full rounded-2xl p-2.5 lg:overflow-hidden">
              <GameStatusPanel
                game={state.game}
                logs={state.logs}
                onRepayLoan={handleRepayLoan}
                convoy={convoy}
                myUserId={me.id}
                colorFor={colorFor}
              />
            </div>
          </div>

          {/* Center: phase + controls. The phase stage owns the height and
              scrolls internally on desktop; the command bar and shortcut
              hint stay put below it. */}
          <section className="order-1 flex min-h-0 min-w-0 flex-col gap-2.5 lg:order-2 lg:h-full">
            <div className="min-h-0 lg:flex-1">
              <GamePhasePanel
                game={state.game}
                ctx={ctx}
                act={act}
                members={members}
                myUserId={me.id}
                isHost={isHost}
                phaseSync={phaseSync}
                barter={barter}
                aid={aid}
                backing={backing}
                voyageResult={voyageResult}
                myLegacy={myLegacy}
                onRestart={handleRestart}
                onShowRumors={() => setRumorOpen(true)}
                onShowTutorial={() => setTutOpen(true)}
                colorFor={colorFor}
              />
            </div>
            <div className="shrink-0 space-y-2">
              <GameControlPanel
                game={state.game}
                saving={state.saving}
                saveFailed={state.saveFailed}
                isHost={isHost}
                onSetSail={handleSetSail}
                onNextPhase={handleNext}
                onGuide={() => setGuideOpen(true)}
                onSave={handleSave}
                onRestart={handleRestart}
                waiting={phaseSync.waiting}
                readyCount={phaseSync.readyCount}
                requiredCount={phaseSync.requiredCount}
                onCancelReady={phaseSync.cancelReady}
              />
              <div className="hidden flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground/70 md:flex">
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">
                    Ctrl+S
                  </kbd>{" "}
                  Save
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">
                    Ctrl+N
                  </kbd>{" "}
                  Next Phase
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">
                    Ctrl+R
                  </kbd>{" "}
                  Restart
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="rounded bg-black/5 px-1.5 py-0.5 dark:bg-white/10">
                    F1
                  </kbd>{" "}
                  Guide
                </span>
              </div>
            </div>
          </section>

          {/* Right: roster + chat. Both are fixed shares of the rail on
              desktop, so scrolling a long roster or a long conversation
              never moves the other panel or the page. */}
          <aside className="order-3 flex min-h-0 flex-col gap-3 lg:h-full">
            <div className="h-[320px] shrink-0 lg:h-[31%] lg:min-h-[220px] lg:max-h-[320px]">
              <MembersPanel
                socket={socket}
                roomId={room.id}
                me={me}
                initialMembers={members}
                hostId={hostId}
                onSelectPlayer={handleSelectPlayer}
              />
            </div>
            <div className="pm-glass flex h-[400px] shrink-0 flex-col overflow-hidden rounded-2xl lg:h-auto lg:min-h-0 lg:flex-1">
              <Tabs
                value={chatTab}
                onValueChange={(v) => setChatTab(v as "room" | "dm")}
                className="flex h-full min-h-0 flex-col"
              >
                <TabsList className="m-2 mb-0 grid grid-cols-2">
                  <TabsTrigger value="room">
                    <MessageCircle className="mr-1.5 h-3.5 w-3.5" /> Harbor
                  </TabsTrigger>
                  <TabsTrigger value="dm">
                    <MessageCircle className="mr-1.5 h-3.5 w-3.5" /> Direct
                  </TabsTrigger>
                </TabsList>
                <TabsContent
                  value="room"
                  className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
                >
                  <ChatPanel
                    socket={socket}
                    me={me}
                    mode="room"
                    roomId={room.id}
                    initialMessages={roomMessages}
                    disabled={amIMuted}
                    className="flex-1"
                  />
                </TabsContent>
                <TabsContent
                  value="dm"
                  className="mt-0 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
                >
                  <DmTab
                    socket={socket}
                    me={me}
                    target={dmTarget}
                    history={dmHistory}
                    candidates={[
                      ...members.map((m) => ({ ...m, roomId: room.id })),
                      ...onlineInLobby,
                    ]}
                    onPick={openDm}
                    onClear={() => setDmTarget(null)}
                  />
                </TabsContent>
              </Tabs>
            </div>
          </aside>
        </div>
      </main>

      <GuideModal
        open={guideOpen}
        onOpenChange={setGuideOpen}
        title="Navigation Guide"
        description={`${APP_NAME} rules and shortcuts`}
        icon={<BookOpen className="h-5 w-5 text-teal-600 dark:text-teal-400" />}
        guide={guideSections(state.game.difficulty)}
      />
      <GuideModal
        open={tipsOpen}
        onOpenChange={setTipsOpen}
        title="Trade Strategy Advice"
        description="Bankruptcy avoidance strategies"
        icon={
          <Lightbulb className="h-5 w-5 text-amber-600 dark:text-amber-400" />
        }
        guide={tipsSections(state.game.difficulty)}
      />
      <RumorBoardModal
        open={rumorOpen}
        onOpenChange={setRumorOpen}
        game={state.game}
        onBuy={() => act((g, l) => purchaseIntel(g, l))}
      />
      <TutorialModal
        open={tutOpen}
        onOpenChange={handleTutorialOpenChange}
        difficulty={state.game.difficulty}
      />
      <RestartConfirmModal
        open={restartConfirmOpen}
        onOpenChange={setRestartConfirmOpen}
        onConfirm={confirmRestart}
      />
      <NotificationHistoryModal
        open={notificationsOpen}
        onOpenChange={setNotificationsOpen}
        items={notifications.items}
      />
      <NotificationCenter
        current={notifications.current}
        dismiss={notifications.dismissCurrent}
      />
      <PlayerDetailModal
        open={selectedPlayerId !== null}
        onOpenChange={(v) => {
          if (!v) setSelectedPlayerId(null);
        }}
        player={
          selectedPlayerId
            ? (members.find((m) => m.id === selectedPlayerId) ?? null)
            : null
        }
        isMe={selectedPlayerId === me.id}
        difficulty={state.game.difficulty}
        colorFor={colorFor}
        detail={
          selectedPlayerId ? playerDetail.detail[selectedPlayerId] : undefined
        }
        loading={
          selectedPlayerId
            ? Boolean(playerDetail.loading[selectedPlayerId])
            : false
        }
        legacy={selectedPlayerId ? otherLegacy[selectedPlayerId] : undefined}
      />

      {/* Floating help when bankrupt / endgame */}
      {(state.game.phase === "bankruptcy" ||
        state.game.phase === "endgame") && (
        <motion.button
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          onClick={() => setTipsOpen(true)}
          className="fixed bottom-5 right-5 pm-grad-amber text-white rounded-full h-12 w-12 flex items-center justify-center shadow-lg z-40"
          title="Strategy tips"
        >
          <LifeBuoy className="h-5 w-5" />
        </motion.button>
      )}
    </div>
  );
}

function DmTab({
  socket,
  me,
  target,
  history,
  candidates,
  onPick,
  onClear,
}: {
  socket: Socket | null;
  me: PublicUser;
  target: PublicUser | null;
  history: ChatMessage[];
  candidates: Array<PublicUser & { roomId?: string | null }>;
  onPick: (u: PublicUser) => void;
  onClear: () => void;
}) {
  // Deduplicate candidates by id, exclude self.
  const seen = new Map<string, PublicUser & { roomId?: string | null }>();
  for (const c of candidates)
    if (c.id !== me.id && !seen.has(c.id)) seen.set(c.id, c);
  const list = Array.from(seen.values());

  if (target) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-black/5 px-3 py-2 dark:border-white/10">
          <Avatar hue={target.avatarHue} name={target.displayName} size={24} />
          <span className="truncate text-xs font-medium">
            {target.displayName}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-7 px-2 text-[11px]"
            onClick={onClear}
          >
            Switch
          </Button>
        </div>
        <div className="min-h-0 flex-1">
          <ChatPanel
            socket={socket}
            me={me}
            mode="dm"
            other={target}
            initialMessages={history}
            className="flex-1"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b border-black/5 px-3 py-2 text-[11px] text-muted-foreground dark:border-white/10">
        Pick a captain to message privately
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-1 p-2">
          {list.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-muted-foreground">
              No other captains available right now. They&apos;ll appear here
              once they&apos;re online.
            </p>
          ) : (
            list.map((u) => (
              <button
                key={u.id}
                onClick={() => onPick(u)}
                className="pm-pressable flex w-full items-center gap-2.5 rounded-lg p-2 text-left hover:bg-black/5 dark:hover:bg-white/5"
              >
                <Avatar hue={u.avatarHue} name={u.displayName} size={28} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">
                    {u.displayName}
                  </div>
                  <div className="truncate text-[10px] text-muted-foreground">
                    @{u.username}
                  </div>
                </div>
                <MessageCircle className="h-4 w-4 text-muted-foreground/60" />
              </button>
            ))
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
