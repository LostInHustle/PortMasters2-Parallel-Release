// =====================================================================
// Quick Start Match end to end test: exercises queueing two solo captains
// from the Lobby into a shared harbor, cancelling the queue, and matching a
// solo captain straight into an existing single captain public room.
// =====================================================================
import { suite, test, assert } from "../harness";
import { TestClient, uniqueUsername } from "../api";
import { openAuthedPage } from "../browser";

export async function run(baseUrl: string): Promise<void> {
  suite("E2E: Quick Start Match pairs solo captains");

  const capA = new TestClient(baseUrl);
  const capB = new TestClient(baseUrl);
  await capA.register(uniqueUsername("qmA"), "testpass123", "Captain Quick A");
  await capB.register(uniqueUsername("qmB"), "testpass123", "Captain Quick B");

  const { context: ctxA, page: pageA } = await openAuthedPage(baseUrl, capA);
  const { context: ctxB, page: pageB } = await openAuthedPage(baseUrl, capB);

  try {
    await test("cancelling Quick Start returns cleanly to idle Lobby", async () => {
      await pageA.getByRole("button", { name: "Quick Start" }).click();
      const cancelBtn = pageA.getByRole("button", { name: /Searching/i });
      await cancelBtn.waitFor({ state: "visible", timeout: 8000 });
      await pageB.getByText("1 captain waiting").waitFor({ timeout: 8000 });
      await cancelBtn.click();
      await pageA
        .getByRole("button", { name: "Quick Start" })
        .waitFor({ state: "visible", timeout: 8000 });
    });

    await test("two solo captains using Quick Start match into one shared room", async () => {
      await pageA.getByRole("button", { name: "Quick Start" }).click();
      await pageB.getByText("1 captain waiting").waitFor({ timeout: 8000 });
      await pageB.getByRole("button", { name: "Quick Start" }).click();

      const startBtn = pageA
        .getByRole("button", { name: /Start the Voyage/i })
        .first();
      await startBtn.waitFor({ state: "visible", timeout: 10_000 });
      assert(
        await startBtn.isEnabled(),
        "host should have Start the Voyage armed immediately",
      );
      await pageB
        .getByRole("button", { name: /Waiting for host/i })
        .waitFor({ state: "visible", timeout: 10_000 });
    });
  } finally {
    await ctxA.close();
    await ctxB.close();
  }

  // Also verify matching into a preexisting single captain open public room.
  const hostC = new TestClient(baseUrl);
  const soloD = new TestClient(baseUrl);
  await hostC.register(uniqueUsername("qmC"), "testpass123", "Host Waiting");
  await soloD.register(uniqueUsername("qmD"), "testpass123", "Solo Joiner");
  const { room } = await hostC.createRoom({
    name: "Waiting Public Harbor",
    isPublic: true,
    difficulty: "open_waters",
  });

  const { context: ctxD, page: pageD } = await openAuthedPage(baseUrl, soloD);
  try {
    await test("Quick Start drops a solo captain straight into an existing open public room", async () => {
      await pageD
        .getByLabel("Quick Start waters preference")
        .selectOption("open_waters");
      await pageD.getByRole("button", { name: "Quick Start" }).click();
      await pageD.getByText(room.code).waitFor({ timeout: 10_000 });
    });
  } finally {
    await ctxD.close();
  }
}
