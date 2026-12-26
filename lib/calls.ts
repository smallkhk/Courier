import { HttpError } from "./errors.ts";
import { buildCallPrompt, localTimeLabel, timeGreeting } from "./call-prompt.ts";
import { getExpression, type ExpressionId } from "./expression.ts";
import { config } from "./config.ts";
import { now } from "./db.ts";
import {
  createAgent,
  ElevenLabsError,
  getConversation,
  getSignedUrl,
  listConversations,
  updateAgent,
  type AgentSettings,
} from "./elevenlabs.ts";
import {
  abandonStaleCalls,
  clearAgentId,
  getAgentId,
  getCaller,
  getCallSettings,
  listKnowledge,
  getCredit,
  getProfile,
  hasRecentStart,
  insertCall,
  isConversationRecorded,
  recentSummaries,
  recordConversation,
  setAgentId,
  type Call,
} from "./repo.ts";
import { isVoiceAllowed } from "./voices.ts";

// The action items ElevenLabs extracted after the call (see agentBody).
export function actionItemsFrom(detail: { analysis?: { data_collection_results?: Record<string, { value?: unknown }> | null } | null }): string {
  const value = detail.analysis?.data_collection_results?.action_items?.value;
  return typeof value === "string" ? value.trim().slice(0, 2000) : "";
}

export function callChargeMicros(durationSecs: number): number {
  return Math.ceil((Math.max(0, durationSecs) * config.pricePerMinuteMicros) / 60);
}

// How long a call may run on the current balance, capped by MAX_CALL_SECONDS.
export function allowedSeconds(creditMicros: number): number {
  const affordable = Math.floor((Math.max(0, creditMicros) * 60) / config.pricePerMinuteMicros);
  // ElevenLabs rejects agent configurations over 7,200 seconds even when a
  // high account balance would otherwise allow a much longer call.
  return Math.min(7_200, config.maxCallSeconds, affordable);
}

const HELLO_BY_LANGUAGE: Record<string, string> = {
  fr: "Bonjour", es: "Hola", pt: "Olá", de: "Hallo", it: "Ciao", nl: "Hallo", ar: "مرحبًا", hi: "नमस्ते",
  zh: "你好", ja: "こんにちは", ko: "안녕하세요", tr: "Merhaba", ru: "Привет", pl: "Cześć", sv: "Hej", id: "Halo",
  ms: "Hai", fil: "Kumusta", vi: "Xin chào", uk: "Привіт", ro: "Salut", el: "Γειά σου", cs: "Ahoj", da: "Hej",
  fi: "Hei", no: "Hei", hu: "Szia", bg: "Здравей", hr: "Bok", sk: "Ahoj", ta: "வணக்கம்",
};

function isMissingAgent(error: unknown): error is ElevenLabsError {
  return error instanceof ElevenLabsError && error.status === 404 && /document_not_found|agent.*not found/i.test(error.message);
}

// Bills every finished conversation on the account's agent that hasn't been
// billed yet. ElevenLabs is the source of truth for which calls happened and
// how long they ran, so closing the tab early can't skip billing.
export async function settleAccount(accountId: string): Promise<{ settled: number; live: number; processing: number }> {
  const agentId = getAgentId(accountId);
  if (!agentId) return { settled: 0, live: 0, processing: 0 };
  let settled = 0;
  let live = 0;
  let processing = 0;
  let conversations;
  try {
    conversations = await listConversations(agentId);
  } catch (error) {
    if (!isMissingAgent(error)) throw error;
    // The account's saved ElevenLabs agent was deleted or belongs to a
    // different workspace/API key. Clear only this stale reference; the next
    // call creates a new agent using the current account settings.
    clearAgentId(accountId, agentId);
    return { settled: 0, live: 0, processing: 0 };
  }
  for (const summary of conversations) {
    if (summary.status === "initiated" || summary.status === "in-progress") {
      live++;
      continue;
    }
    if (summary.status === "processing") {
      processing++;
      continue;
    }
    if (isConversationRecorded(summary.conversation_id)) continue;
    const detail = await getConversation(summary.conversation_id);
    if (detail.agent_id !== agentId) continue;
    const durationSecs = detail.metadata.call_duration_secs ?? summary.call_duration_secs ?? 0;
    const recorded = recordConversation(accountId, {
      conversationId: summary.conversation_id,
      status: summary.status === "failed" ? "failed" : "done",
      startedAt: detail.metadata.start_time_unix_secs ?? summary.start_time_unix_secs,
      durationSecs,
      chargedMicros: callChargeMicros(durationSecs),
      transcript: detail.transcript
        .filter((line) => line.message)
        .map((line) => ({ role: line.role, message: line.message! })),
      summary: detail.analysis?.transcript_summary ?? "",
      actionItems: actionItemsFrom(detail),
    });
    if (recorded) settled++;
  }
  return { settled, live, processing };
}

// Prepares the account's agent for a call with this caller and returns a
// signed URL for the browser to connect with.
export async function startCall(
  accountId: string,
  input: { callerId: string; topics: string; sessionContext?: string; mediaCount?: number; title?: string; voiceId: string; language: string; expression?: ExpressionId },
): Promise<{ signedUrl: string; call: Call; maxSeconds: number }> {
  if (!config.callsEnabled) throw new HttpError(503, "Calls are paused for maintenance. Please try again soon.");
  const caller = getCaller(accountId, input.callerId);
  if (!caller) throw new HttpError(404, "Caller not found");
  const profile = getProfile(accountId);
  if (!profile.full_name.trim()) throw new HttpError(409, "Add your name on the My Profile page first.");
  if (!isVoiceAllowed(accountId, input.voiceId)) throw new HttpError(400, "Pick one of your voices");

  // One call at a time per account: the agent is reconfigured for each call.
  const { live } = await settleAccount(accountId);
  if (live > 0) throw new HttpError(409, "You already have a call running. End it first.");
  abandonStaleCalls(accountId, now() - 60);
  if (hasRecentStart(accountId, now() - 30)) {
    throw new HttpError(409, "A call is already connecting. Give it a few seconds.");
  }

  const mediaFeeMicros = input.mediaCount ? config.callMediaPrepFeeMicros : 0;
  const maxSeconds = allowedSeconds(getCredit(accountId) - mediaFeeMicros);
  if (maxSeconds < 60) {
    throw new HttpError(402, mediaFeeMicros
      ? `You need enough credit for the $${(mediaFeeMicros / 1_000_000).toFixed(2)} media prep fee and at least one minute of call time.`
      : "You need at least one minute of credit. Top up on the Wallet page.");
  }

  const memory = recentSummaries(accountId, caller.id).map((m) => ({
    when: new Date(m.when * 1000).toISOString().slice(0, 10),
    summary: m.summary,
  }));
  const timezone = caller.caller_timezone || caller.timezone;
  const timeGreetingMessage = `${timeGreeting(timezone)}, ${caller.name}!`;
  const naturalGreeting = input.language === "en" ? timeGreetingMessage : `${HELLO_BY_LANGUAGE[input.language] ?? "Hello"}, ${caller.name}!`;
  const firstMessage = caller.opening === "custom"
    ? caller.custom_opening
    : caller.opening === "wait"
      ? ""
      : caller.opening === "hey"
        ? `Hey, ${caller.name}!`
        : caller.opening === "time"
          ? timeGreetingMessage
          : naturalGreeting;
  const callTopics = [input.topics.trim(), input.sessionContext?.trim() && `Per-call uploaded reference text:\n${input.sessionContext.trim()}`]
    .filter(Boolean)
    .join("\n\n");
  const callSettings = getCallSettings(accountId);
  const expression = getExpression(input.expression);
  const knowledge = listKnowledge(accountId);
  const documents = knowledge
    .filter((k) => k.kind !== "text" && k.el_doc_id)
    .map((k) => ({ type: k.kind as "url" | "file", id: k.el_doc_id!, name: k.name }));
  const settings: AgentSettings = {
    prompt: buildCallPrompt({
      profile,
      caller,
      topics: callTopics,
      languageCode: input.language,
      expression: input.expression,
      localTime: localTimeLabel(caller.caller_timezone || caller.timezone),
      memory,
      knowledge: knowledge.filter((k) => k.kind === "text").map((k) => ({ name: k.name, content: k.content })),
      hasDocuments: documents.length > 0,
      autoHangup: Boolean(callSettings.auto_hangup),
    }),
    firstMessage,
    language: input.language,
    voiceId: input.voiceId,
    maxDurationSeconds: maxSeconds,
    voice: {
      speed: callSettings.voice_speed,
      stability: callSettings.voice_stability,
      similarity: callSettings.voice_similarity,
      style: expression.style,
    },
    turn: { eagerness: callSettings.turn_eagerness, timeoutSeconds: callSettings.turn_timeout },
    autoHangup: Boolean(callSettings.auto_hangup),
    knowledge: documents,
  };

  const name = `${config.platformName} ${accountId}`;
  let agentId = getAgentId(accountId);
  if (agentId) {
    try {
      await updateAgent(agentId, name, settings);
    } catch (error) {
      if (!isMissingAgent(error)) throw error;
      clearAgentId(accountId, agentId);
      agentId = null;
    }
  }
  if (!agentId) {
    agentId = await createAgent(name, settings);
    setAgentId(accountId, agentId);
  }

  const call = insertCall(accountId, caller.id, callTopics, input.title?.trim() || caller.name, input.language, mediaFeeMicros);
  if (!call) throw new HttpError(402, "Your balance changed while preparing this call. Top up and try again.");
  return { signedUrl: await getSignedUrl(agentId), call, maxSeconds };
}
