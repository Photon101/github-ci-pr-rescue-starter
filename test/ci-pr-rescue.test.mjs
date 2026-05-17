import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildRescuePacket,
  classifyLine,
  redactSensitiveText,
  summarizeCiLog,
  summarizeReviewThreads,
} from "../src/ci-pr-rescue.mjs";

const log = readFileSync(new URL("../examples/github-actions-log.txt", import.meta.url), "utf8");
const review = readFileSync(new URL("../examples/pr-review-thread.json", import.meta.url), "utf8");

{
  const redacted = redactSensitiveText("Authorization: Bearer ghp_abcdefghijklmnopqrstuvwxyz123456 and user@example.com");
  assert.equal(redacted.includes("ghp_abcdefghijklmnopqrstuvwxyz123456"), false);
  assert.equal(redacted.includes("user@example.com"), false);
  assert.match(redacted, /Authorization: Bearer \[REDACTED\]/);
}

{
  assert.equal(classifyLine("npm ERR! code ERESOLVE")?.category, "dependency-resolution");
  assert.equal(classifyLine("42:7 error no-unused-vars")?.category, "lint");
  assert.equal(classifyLine("Expected value to equal received value")?.category, "test-failure");
}

{
  const summary = summarizeCiLog(log);
  assert.equal(summary.redacted, true);
  assert.ok(summary.finding_count >= 5);
  assert.ok(summary.categories.includes("dependency-resolution"));
  assert.ok(summary.categories.includes("lint"));
  assert.ok(summary.categories.includes("test-failure"));
  assert.ok(summary.categories.includes("missing-environment"));
  assert.ok(summary.first_fix.includes("Align package versions"));
}

{
  const reviewSummary = summarizeReviewThreads(review);
  assert.equal(reviewSummary.total_threads, 3);
  assert.equal(reviewSummary.unresolved_count, 2);
  assert.ok(reviewSummary.categories.includes("secrets-and-env"));
  assert.ok(reviewSummary.categories.includes("lint"));
}

{
  const packet = buildRescuePacket({
    repo: "example/acme",
    pr: "42",
    logText: log,
    reviewJson: review,
  });
  assert.equal(packet.repo, "example/acme");
  assert.equal(packet.pr, "42");
  assert.ok(packet.recommended_actions.length >= 4);
  assert.ok(packet.handoff_checklist.some((item) => item.includes("redacted")));
}

console.log("ci-pr-rescue tests passed");
