// =====================================================================
// Orchestrates the E2E scenario suite: spins up one isolated instance of
// the app (see server.ts), runs every scenario against it with a real
// Chromium browser, then tears both down. Slower and heavier than the
// pure logic suites (unit/effects/integration/harbor/convoy/backing), so
// it's wired to its own `npm run test:e2e` rather than folded into the
// default `npm test`.
// =====================================================================
import { startTestServer } from "./server";
import { closeBrowser } from "./browser";
import { summary } from "./harness";
import { run as notificationCap } from "./scenarios/notificationCap";
import { run as multiplayerReadyGate } from "./scenarios/multiplayerReadyGate";
import { run as reloadMidVoyage } from "./scenarios/reloadMidVoyage";
import { run as rapidActions } from "./scenarios/rapidActions";
import { run as barterAndChat } from "./scenarios/barterAndChat";
import { run as adminConsole } from "./scenarios/adminConsole";
import { run as quickStartMatch } from "./scenarios/quickStartMatch";

// Runs a group of scenarios against one fresh app instance, so each group
// starts from an empty harbor and nothing it leaves behind reaches the next.
async function withFreshServer(
  run: (baseUrl: string) => Promise<void>,
  port?: number,
) {
  const server = await startTestServer(port);
  console.log(`Ready at ${server.baseUrl}`);
  try {
    await run(server.baseUrl);
  } finally {
    await server.stop();
  }
}

// Quick Start pairs a solo captain with any lone host already in the harbor,
// so it gets an instance of its own. On a shared one it would join a room that
// an earlier scenario left open instead of queueing. A separate port keeps it
// clear of the first instance while that one is still shutting down.
const QUICK_START_PORT = 2300;

async function main() {
  console.log("Starting an isolated app instance for the E2E suite...");
  try {
    await withFreshServer(async (baseUrl) => {
      await notificationCap(baseUrl);
      await multiplayerReadyGate(baseUrl);
      await reloadMidVoyage(baseUrl);
      await rapidActions(baseUrl);
      await barterAndChat(baseUrl);
      await adminConsole(baseUrl);
    });
    await withFreshServer(quickStartMatch, QUICK_START_PORT);
  } finally {
    await closeBrowser();
  }

  const ok = summary();
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error("E2E suite crashed:", err);
  process.exit(1);
});
