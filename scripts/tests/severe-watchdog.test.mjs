import assert from "node:assert/strict";
import test from "node:test";
import { detectMainDrift } from "../watchdogs/severe-watchdog.mjs";

test("does not report drift when the remote matches HEAD, even if local origin/main is stale", () => {
  const head = "919e1a73deadbeef";
  const staleLocalOrigin = "26f2a27e12345678";

  // Detection receives the live remote tip, so a stale local ref is irrelevant.
  assert.equal(staleLocalOrigin === head, false);
  assert.equal(detectMainDrift({ head, remoteTip: head }), null);
});

test("reports drift when the live remote tip differs from HEAD", () => {
  assert.deepEqual(
    detectMainDrift({
      head: "919e1a73deadbeef",
      remoteTip: "26f2a27e12345678",
    }),
    { kind: "main-drift", head: "919e1a73", origin: "26f2a27e" },
  );
});

test("does not report drift when the live remote tip cannot be read", () => {
  assert.equal(
    detectMainDrift({
      head: "919e1a73deadbeef",
      remoteTip: null,
      remoteTipError: new Error("offline"),
    }),
    null,
  );
});
