const CATEGORY_RULES = [
  {
    category: "dependency-resolution",
    severity: "high",
    pattern: /\b(eresolve|could not resolve dependency|peer .* from|npm ci failed)\b/i,
    action: "Align package versions or add a targeted override, then rerun dependency installation in a clean checkout.",
  },
  {
    category: "lint",
    severity: "medium",
    pattern: /\b(eslint|no-unused-vars|prettier|lint)\b/i,
    action: "Fix lint violations before deeper debugging so later CI output is not masked by style/static-analysis failures.",
  },
  {
    category: "typecheck",
    severity: "high",
    pattern: /\b(ts\d{4}|type error|typescript|mypy|pyright|cannot find name)\b/i,
    action: "Reproduce the type-check command locally and patch the narrowest type or import mismatch.",
  },
  {
    category: "test-failure",
    severity: "high",
    pattern: /\b(fail|failed|expected .* received|assertionerror|pytest|jest|vitest|mocha)\b/i,
    action: "Run the smallest failing test locally, inspect the expectation, and patch behavior or fixture setup before the full suite.",
  },
  {
    category: "missing-environment",
    severity: "high",
    pattern: /\b(missing required env|secret_key|api[_-]?key|environment variable|process\.env)\b/i,
    action: "Move env reads behind runtime boundaries, add test-safe defaults or mocks, and document required CI secrets.",
  },
  {
    category: "permissions",
    severity: "medium",
    pattern: /\b(permission denied|eacces|403|forbidden|not authorized)\b/i,
    action: "Check file modes, GitHub token permissions, repository settings, and workflow permissions blocks.",
  },
  {
    category: "network-or-flake",
    severity: "medium",
    pattern: /\b(timeout|timed out|econnreset|rate limit|429|temporary failure)\b/i,
    action: "Add bounded retries, isolate network calls behind fixtures, and separate flaky integration tests from deterministic unit tests.",
  },
  {
    category: "build",
    severity: "high",
    pattern: /\b(build failed|exit code 1|compilation failed|webpack|vite|rollup|next build)\b/i,
    action: "Reproduce the exact build command locally after earlier dependency, lint, type, and test failures are handled.",
  },
];

const SECRET_PATTERNS = [
  /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\b(xox[baprs]-[A-Za-z0-9-]{20,})\b/g,
  /\b(Authorization:\s*Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi,
  /\b([A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY)[A-Z0-9_]*\s*[=:]\s*)[^\s"'`]+/gi,
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
];

export function redactSensitiveText(input) {
  let output = String(input ?? "");
  for (const pattern of SECRET_PATTERNS) {
    output = output.replace(pattern, (match, prefix) => {
      if (typeof prefix === "string" && match.startsWith(prefix)) {
        return `${prefix}[REDACTED]`;
      }
      return "[REDACTED]";
    });
  }
  return output;
}

export function classifyLine(line) {
  const redacted = redactSensitiveText(line).trim();
  if (!redacted) return null;

  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(redacted)) {
      return {
        category: rule.category,
        severity: rule.severity,
        line: redacted,
        action: rule.action,
      };
    }
  }

  return null;
}

export function extractAnnotations(logText) {
  const annotations = [];
  const annotationPattern = /::(?<level>error|warning)\s+file=(?<file>[^,\n]+),line=(?<line>\d+)(?:,col=(?<col>\d+))?::(?<message>[^\n]+)/gi;
  for (const match of String(logText ?? "").matchAll(annotationPattern)) {
    annotations.push({
      level: match.groups.level,
      file: match.groups.file,
      line: Number(match.groups.line),
      col: match.groups.col ? Number(match.groups.col) : null,
      message: redactSensitiveText(match.groups.message),
    });
  }
  return annotations;
}

export function summarizeCiLog(logText) {
  const redactedLog = redactSensitiveText(logText);
  const findings = [];
  const seen = new Set();

  for (const [index, line] of redactedLog.split(/\r?\n/).entries()) {
    const classified = classifyLine(line);
    if (!classified) continue;
    const key = `${classified.category}:${classified.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({ ...classified, logLine: index + 1 });
  }

  const annotations = extractAnnotations(redactedLog);
  for (const annotation of annotations) {
    const classified = classifyLine(annotation.message) ?? {
      category: "github-annotation",
      severity: annotation.level === "error" ? "high" : "medium",
      line: annotation.message,
      action: "Inspect the annotated file and line, then add a focused regression check for the fix.",
    };
    findings.push({
      ...classified,
      annotation,
      line: `${annotation.file}:${annotation.line}${annotation.col ? `:${annotation.col}` : ""} ${annotation.message}`,
    });
  }

  const categories = [...new Set(findings.map((finding) => finding.category))];
  return {
    redacted: redactedLog !== String(logText ?? ""),
    finding_count: findings.length,
    categories,
    findings,
    first_fix: chooseFirstFix(findings),
  };
}

function chooseFirstFix(findings) {
  const priority = [
    "dependency-resolution",
    "missing-environment",
    "typecheck",
    "lint",
    "test-failure",
    "build",
    "permissions",
    "network-or-flake",
    "github-annotation",
  ];
  for (const category of priority) {
    const match = findings.find((finding) => finding.category === category);
    if (match) return match.action;
  }
  return "Reproduce the failing command locally, capture the shortest failing case, and patch one failure class at a time.";
}

export function summarizeReviewThreads(reviewJson) {
  const parsed = typeof reviewJson === "string" ? JSON.parse(reviewJson) : reviewJson;
  const rawThreads = Array.isArray(parsed) ? parsed : parsed.threads ?? parsed.comments ?? [];
  const unresolved = rawThreads
    .filter((thread) => thread.resolved !== true && thread.isResolved !== true)
    .map((thread) => ({
      path: thread.path ?? thread.file ?? null,
      line: thread.line ?? thread.position ?? null,
      author: thread.author ?? thread.user ?? null,
      body: redactSensitiveText(thread.body ?? thread.comment ?? ""),
      category: classifyReviewBody(thread.body ?? thread.comment ?? ""),
    }));

  return {
    total_threads: rawThreads.length,
    unresolved_count: unresolved.length,
    unresolved,
    categories: [...new Set(unresolved.map((thread) => thread.category))],
  };
}

function classifyReviewBody(body) {
  const text = String(body ?? "").toLowerCase();
  if (/\b(secret|credential|env|api key|api_key|token)\b|secret[_-]?key|process\.env/.test(text)) return "secrets-and-env";
  if (/test|coverage|fixture|regression/.test(text)) return "tests";
  if (/lint|unused|format|prettier/.test(text)) return "lint";
  if (/type|interface|schema/.test(text)) return "types";
  if (/doc|readme|comment/.test(text)) return "documentation";
  return "code-review";
}

export function buildRescuePacket({ logText, reviewJson, repo = "unknown", pr = "unknown" }) {
  const ci = summarizeCiLog(logText);
  const review = reviewJson ? summarizeReviewThreads(reviewJson) : null;
  const recommendedActions = [
    ci.first_fix,
    ...ci.findings.map((finding) => finding.action),
    ...(review
      ? review.unresolved.map((thread) =>
          thread.path
            ? `Resolve review item in ${thread.path}${thread.line ? `:${thread.line}` : ""} (${thread.category}).`
            : `Resolve unresolved review item (${thread.category}).`,
        )
      : []),
  ];

  return {
    repo,
    pr,
    ci,
    review,
    recommended_actions: [...new Set(recommendedActions)].slice(0, 12),
    handoff_checklist: [
      "Run the smallest failing command locally and paste the command plus result into the handoff.",
      "Patch dependency/env/static failures before broad test failures.",
      "Add or update one regression test when behavior changes.",
      "Rerun the full failing GitHub Actions job or the closest local equivalent.",
      "Reply to each unresolved review thread with the commit or evidence that addresses it.",
      "Keep logs redacted before sharing with clients or maintainers.",
    ],
  };
}
