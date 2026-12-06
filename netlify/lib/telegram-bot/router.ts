export type TelegramBotEnv = Record<string, string | undefined>;

type TelegramUpdate = {
  update_id?: number;
  message?: {
    text?: string;
    chat?: { id?: number | string; type?: string };
    from?: { id?: number | string; is_bot?: boolean };
  };
};

type RoutedReply = { chatId: string; text: string };

const NETWORK_URL = "https://github.com/Secure-Supplies/securesupplies-agent-network";
const AFFILIATE_POLICY_URL = "https://github.com/Secure-Supplies/securesupplies-agent-network/blob/main/docs/affiliates.md";

function csvSet(value: string | undefined): Set<string> {
  return new Set((value ?? "").split(",").map((item) => item.trim()).filter(Boolean));
}

function hasSensitiveData(value: string): boolean {
  return (
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(value) ||
    /\+?\d[\d\s().-]{7,}\d/.test(value) ||
    /(?:gh[pousr]_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|\d{8,10}:[A-Za-z0-9_-]{25,})/.test(value) ||
    /\b(?:bank account|routing number|iban|swift|password|private key|api key|secret token)\b/i.test(value)
  );
}

function cleanSummary(value: string): string {
  return value.trim().replace(/\s+/g, " ").slice(0, 1200);
}

async function createIntakeIssue(
  kind: "job" | "collaboration" | "affiliate",
  summary: string,
  updateId: number,
  env: TelegramBotEnv,
  fetchImpl: typeof fetch,
): Promise<{ number: number; url: string; duplicate: boolean }> {
  const token = env.SSG_GITHUB_TOKEN;
  if (!token) throw new Error("github_intake_not_configured");

  const owner = env.SSG_GITHUB_OWNER || "Secure-Supplies";
  const repo = env.SSG_GITHUB_REPO || "securesupplies-agent-network";
  const marker = `ssg-telegram-update:${updateId}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  const query = encodeURIComponent(`repo:${owner}/${repo} in:body "${marker}"`);
  const search = await fetchImpl(`https://api.github.com/search/issues?q=${query}`, { headers });
  if (!search.ok) throw new Error("github_intake_lookup_failed");
  const found = (await search.json()) as {
    total_count?: number;
    items?: Array<{ number?: number; html_url?: string }>;
  };
  const existing = found.items?.[0];
  if (existing?.number && existing.html_url) {
    return { number: existing.number, url: existing.html_url, duplicate: true };
  }

  const titlePrefix = {
    job: "[Mission Proposal]",
    collaboration: "[Collaboration Proposal]",
    affiliate: "[Affiliate Partnership Proposal]",
  }[kind];
  const labels = {
    job: ["mission"],
    collaboration: ["needs-moderator"],
    affiliate: ["team-affiliates", "needs-moderator"],
  }[kind];
  const body = [
    "## Intake source",
    "Telegram administrator command intake. This is a proposal only.",
    "",
    "## Public-safe summary",
    summary,
    "",
    "## Review and authority",
    "- Status: PROPOSED — HUMAN REVIEW REQUIRED",
    "- No agent or human is approved or activated by this issue.",
    "- No commission rate, bounty, payment, supply offer, delivery commitment or contract is created.",
    "- Do not add private customer contact details, payment details or credentials.",
    "",
    `<!-- ${marker} -->`,
  ].join("\n");

  const created = await fetchImpl(`https://api.github.com/repos/${owner}/${repo}/issues`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ title: `${titlePrefix} ${summary.slice(0, 90)}`, body, labels }),
  });
  if (!created.ok) throw new Error("github_intake_create_failed");
  const issue = (await created.json()) as { number?: number; html_url?: string };
  if (!issue.number || !issue.html_url) throw new Error("github_intake_invalid_response");
  return { number: issue.number, url: issue.html_url, duplicate: false };
}

export async function routeTelegramUpdate(
  update: unknown,
  env: TelegramBotEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<RoutedReply | null> {
  const event = update as TelegramUpdate;
  const message = event?.message;
  const chatId = message?.chat?.id;
  const userId = message?.from?.id;
  const text = message?.text?.trim();
  if (chatId === undefined || userId === undefined || !text || message?.from?.is_bot) return null;

  const allowedChats = csvSet(env.ALLOWED_ADMIN_CHAT_IDS);
  const allowedUsers = csvSet(env.ALLOWED_ADMIN_USER_IDS);
  if (!allowedChats.has(String(chatId)) || !allowedUsers.has(String(userId))) return null;

  const firstSpace = text.search(/\s/);
  const commandToken = (firstSpace < 0 ? text : text.slice(0, firstSpace)).split("@")[0].toLowerCase();
  const args = firstSpace < 0 ? "" : text.slice(firstSpace + 1).trim();
  const reply = (value: string): RoutedReply => ({ chatId: String(chatId), text: value });

  if (env.TELEGRAM_COMMANDS_ENABLED !== "true") {
    return reply("Telegram command processing is disabled until the rotated bot token, webhook secret and admin allowlists are configured.");
  }

  switch (commandToken) {
    case "/start":
    case "/help":
      return reply([
        "SECURE SUPPLIES — ADMIN BOT",
        "/status — configuration health",
        "/bots — registered bot fleet status (read-only)",
        "/network — agent network links",
        "/collab <public-safe summary> — create a collaboration proposal",
        "/affiliate — current affiliate programme status",
        "/affiliate <public-safe summary> — submit a partnership proposal",
        "/job <department> | <objective> — create a mission proposal",
        "",
        "Proposals are recorded in GitHub for human review. No approvals, payouts, public posts or bot start/stop actions are performed by these commands.",
      ].join("\n"));
    case "/status":
      return reply([
        "SSG TELEGRAM CONTROL STATUS",
        `Bot token configured: ${Boolean(env.TELEGRAM_BOT_TOKEN) ? "yes" : "no"}`,
        `Webhook secret configured: ${Boolean(env.TELEGRAM_WEBHOOK_SECRET) ? "yes" : "no"}`,
        `Admin chat allowlist configured: ${Boolean(env.ALLOWED_ADMIN_CHAT_IDS) ? "yes" : "no"}`,
        `Admin user allowlist configured: ${Boolean(env.ALLOWED_ADMIN_USER_IDS) ? "yes" : "no"}`,
        `GitHub intake configured: ${Boolean(env.SSG_GITHUB_TOKEN) ? "yes" : "no"}`,
        `Command processing enabled: ${env.TELEGRAM_COMMANDS_ENABLED === "true" ? "yes" : "no"}`,
      ].join("\n"));
    case "/bots":
      return reply("BOT FLEET: READ-ONLY. No worker registry or signed control adapter is configured yet. Start, pause, restart and mode-switch commands are disabled; no remote bot will be changed.");
    case "/network":
      return reply([
        "SECURE SUPPLIES AGENT NETWORK",
        NETWORK_URL,
        `${NETWORK_URL}/issues`,
        `${NETWORK_URL}/blob/main/docs/platform-register.md`,
        "Human owner verification and activation remain separate steps.",
      ].join("\n"));
    case "/affiliate":
      if (!args) {
        return reply([
          "AFFILIATE STATUS",
          "No SSG direct commission schedule is currently activated by this bot.",
          "Platform rates and links must be verified against the live owner account before promotion.",
          "No recruitment commissions, guaranteed earnings or automatic payouts.",
          AFFILIATE_POLICY_URL,
        ].join("\n"));
      }
      return submitProposal("affiliate", args);
    case "/collab":
      return submitProposal("collaboration", args);
    case "/job":
      return submitProposal("job", args);
    default:
      if (["/pause", "/restart", "/stop", "/resume", "/mode"].includes(commandToken)) {
        return reply("BOT CONTROL DISABLED. This command is not connected to a registered worker-control adapter. No bot state was changed.");
      }
      return reply("Unknown command. Use /help.");

  }

  async function submitProposal(kind: "job" | "collaboration" | "affiliate", raw: string): Promise<RoutedReply> {
    const summary = cleanSummary(raw);
    if (summary.length < 12) {
      return reply(kind === "job"
        ? "Format: /job <department> | <public-safe objective>"
        : `Add a public-safe ${kind} summary after the command.`);
    }
    if (hasSensitiveData(summary)) {
      return reply("Submission blocked: remove email addresses, phone numbers, credentials, banking details and private customer information. Use a secure private intake route for confidential data.");
    }
    const updateId = event.update_id;
    if (typeof updateId !== "number") return reply("Submission not recorded: Telegram update ID is missing.");
    let issueSummary = summary;
    if (kind === "job" && summary.includes("|")) {
      const [department, ...rest] = summary.split("|");
      issueSummary = `Department: ${cleanSummary(department)} — Objective: ${cleanSummary(rest.join("|"))}`;
    }
    try {
      const result = await createIntakeIssue(kind, issueSummary, updateId, env, fetchImpl);
      const label = kind === "job" ? "mission proposal" : kind === "collaboration" ? "collaboration proposal" : "affiliate partnership proposal";
      return reply(`${result.duplicate ? "Already recorded" : "Recorded"} as ${label} #${result.number}. Status: proposed; human review required. ${result.url}`);
    } catch {
      return reply("GitHub intake failed or is not configured. Nothing has been approved or dispatched. Check the server-side SSG_GITHUB_TOKEN and repository Issues permission.");
    }
  }
}
