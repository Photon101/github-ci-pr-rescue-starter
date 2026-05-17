import { readFileSync } from "node:fs";
import { buildRescuePacket } from "../src/ci-pr-rescue.mjs";

const logText = readFileSync(new URL("../examples/github-actions-log.txt", import.meta.url), "utf8");
const reviewJson = readFileSync(new URL("../examples/pr-review-thread.json", import.meta.url), "utf8");

const packet = buildRescuePacket({
  repo: "example/acme",
  pr: "42",
  logText,
  reviewJson,
});

console.log(JSON.stringify(packet, null, 2));
