# GitHub CI and PR Rescue

Use this workflow when a buyer asks for help with a failing GitHub Actions job, blocked pull request, broken tests, or unresolved review feedback.

1. Collect the failing job log and unresolved review comments.
2. Run `npm test` to verify the local packet builder.
3. Run `npm run demo` or adapt `tools/demo.mjs` to the client's exported logs.
4. Produce a redacted packet with failure categories, likely root causes, recommended fix order, and verification commands.
5. Never paste secrets, private client code, cookies, tokens, or unredacted logs into public comments.
