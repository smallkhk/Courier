"use client";

import { ConversationProvider, useConversation } from "@elevenlabs/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { LANGUAGES } from "@/lib/languages.ts";
import type { Call } from "@/lib/repo.ts";
import type { Voice } from "@/lib/voices.ts";
import { api, usd } from "./api";
import { prepareCallMedia } from "./call-media";
import { HangUpIcon, MicIcon, MicOffIcon, PhoneIcon, WaveHandIcon } from "./Icons";
import { Orb } from "./Orb";
import { EXPRESSIONS, type ExpressionId } from "@/lib/expression.ts";

type Line = { key: string; role: "user" | "agent"; message: string };
type SettleResult = { live: number; processing: number; settled: number; creditMicros: number; calls: Call[] };

type Props = {
  callerId: string;
  callerName: string;
  defaultTitle: string;
  defaultVoiceId: string;
  defaultLanguage: string;
  voices: Voice[];
  initialCalls: Call[];
  initialCredit: number;
  mediaPrepFeeMicros: number;
};

export function CallPanel(props: Props) {
  return (
    <ConversationProvider>
      <Panel {...props} />
    </ConversationProvider>
  );
}

const WRAP_UP =
  "Time to end the call. Finish the point you're on, then say a warm, natural goodbye in your usual style. Keep it short.";

function rebuildOutline(notes: string): string {
  const items = notes.split(/\n|[.!?](?:\s+|$)/).map((item) => item.trim().replace(/^[-*\d.)\s]+/, "")).filter(Boolean);
  if (!items.length) return notes;
  return [
    "Open with a warm, natural check-in.",
    "Bring up these points one at a time and respond to what they say:",
    ...items.map((item, index) => `${index + 1}. ${item}`),
    "Close warmly and ask if there is anything they would like to add.",
  ].join("\n\n");
}

function clock(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function Transcript({ lines, callerName }: { lines: { role: "user" | "agent"; message: string; key: string | number }[]; callerName: string }) {
  return (
    <div className="chat">
      {lines.map((line, i) => {
        const me = line.role === "agent";
        const showLabel = i === 0 || lines[i - 1].role !== line.role;
        return (
          <div key={line.key} style={{ display: "contents" }}>
            {showLabel && <span className={`bubble-label ${me ? "me" : ""}`}>{me ? "Your AI" : callerName}</span>}
            <div className={`bubble ${me ? "me" : "them"}`}>{line.message}</div>
          </div>
        );
      })}
    </div>
  );
}

function Panel({ callerId, callerName, defaultTitle, defaultVoiceId, defaultLanguage, voices, initialCalls, initialCredit, mediaPrepFeeMicros }: Props) {
  const [topics, setTopics] = useState("");
  const [title, setTitle] = useState(defaultTitle);
  const [voiceId, setVoiceId] = useState(defaultVoiceId);
  const [language, setLanguage] = useState(defaultLanguage);
  const [expression, setExpression] = useState<ExpressionId>("natural");
  const [calls, setCalls] = useState(initialCalls);
  const [credit, setCredit] = useState(initialCredit);
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [starting, setStarting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [maxSeconds, setMaxSeconds] = useState(0);
  const [wrapping, setWrapping] = useState(false);
  const [referenceFiles, setReferenceFiles] = useState<File[]>([]);
  const [mediaProgress, setMediaProgress] = useState("");
  const connectedAt = useRef<number | null>(null);
  const wrapSent = useRef(false);
  const settling = useRef(false);

  useEffect(() => {
    const draftKey = `callmate:topics:${callerId}`;
    const draft = localStorage.getItem(draftKey);
    if (draft) {
      setTopics(draft);
      localStorage.removeItem(draftKey);
    }
  }, [callerId]);

  useEffect(() => {
    const saved = localStorage.getItem(`callmate:expression:${callerId}`);
    if (saved && EXPRESSIONS.some((item) => item.id === saved)) setExpression(saved as ExpressionId);
  }, [callerId]);

  async function settle() {
    if (settling.current) return;
    settling.current = true;
    setNote("Saving the call…");
    try {
      for (let attempt = 0; attempt < 25; attempt++) {
        const result = await api<SettleResult>("/api/calls/settle", {
          method: "POST",
          body: JSON.stringify({ callerId }),
        });
        setCalls(result.calls);
        setCredit(result.creditMicros);
        if (result.live === 0 && result.processing === 0 && (result.settled > 0 || attempt >= 3)) {
          setNote(`Call saved. Balance: ${usd(result.creditMicros)}.`);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
      setNote("The call is still being processed. It will show up below shortly.");
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      settling.current = false;
    }
  }

  const conversation = useConversation({
    micMuted: muted,
    onConnect: () => {
      connectedAt.current = Date.now();
    },
    onMessage: ({ message, role, response_id, event_id }) => {
      const key = response_id ?? `${role}-${event_id}`;
      setLines((current) => {
        const index = current.findIndex((line) => line.key === key);
        if (index === -1) return [...current, { key, role, message }];
        const next = current.slice();
        next[index] = { key, role, message };
        return next;
      });
    },
    onError: (message, context) => {
      const details = context && typeof context === "object" ? context as { closeCode?: unknown; closeReason?: unknown } : undefined;
      const closeCode = typeof details?.closeCode === "number" ? ` (WebSocket close code ${details.closeCode})` : "";
      const closeReason = typeof details?.closeReason === "string" && details.closeReason ? `: ${details.closeReason.slice(0, 160)}` : "";
      setError(`${message}${closeCode}${closeReason}`);
    },
    onDisconnect: () => {
      connectedAt.current = null;
      void settle();
    },
  });

  const live = conversation.status === "connected";
  const level = useCallback(() => {
    try {
      return Math.max(conversation.getOutputVolume(), conversation.getInputVolume() * 0.7);
    } catch {
      return 0;
    }
  }, [conversation]);

  function requestWrapUp() {
    if (wrapSent.current) return;
    wrapSent.current = true;
    setWrapping(true);
    conversation.sendContextualUpdate(WRAP_UP);
  }

  // Call timer, and an automatic wrap-up 30 seconds before credit runs out.
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => {
      if (!connectedAt.current) return;
      const secs = (Date.now() - connectedAt.current) / 1000;
      setElapsed(secs);
      if (maxSeconds && maxSeconds - secs <= 30) requestWrapUp();
    }, 500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, maxSeconds]);

  // After a wrap-up, hang up once the AI has finished its goodbye.
  const wasSpeaking = useRef(false);
  useEffect(() => {
    if (wrapping && wasSpeaking.current && !conversation.isSpeaking) {
      const t = setTimeout(() => conversation.endSession(), 1500);
      return () => clearTimeout(t);
    }
    wasSpeaking.current = conversation.isSpeaking;
  }, [conversation.isSpeaking, wrapping, conversation]);

  async function start() {
    setStarting(true);
    setError("");
    setNote("");
    setLines([]);
    setElapsed(0);
    setWrapping(false);
    setMediaProgress("");
    wrapSent.current = false;
    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
      const sessionContext = await prepareCallMedia(referenceFiles, language, setMediaProgress);
      const result = await api<{ signedUrl: string; maxSeconds: number }>("/api/calls/start", {
        method: "POST",
        body: JSON.stringify({ callerId, topics, sessionContext, mediaCount: referenceFiles.length, title, voiceId, language, expression }),
      });
      setMaxSeconds(result.maxSeconds);
      conversation.startSession({ signedUrl: result.signedUrl });
      setReferenceFiles([]);
    } catch (err) {
      const e = err as Error;
      setError(e.name === "NotAllowedError" ? "Allow microphone access so the AI can hear the call." : e.message);
    } finally {
      setStarting(false);
    }
  }

  const connecting = starting || conversation.status === "connecting";
  const lastDone = calls.find((c) => c.conversation_id && (c.summary || c.action_items));
  const pastCalls = calls.filter((c) => c.conversation_id);

  if (live || connecting) {
    return (
      <section className="card card-glow callscreen">
        <div className="call-status small">
          {live ? (
            <>
              <span className="live-dot" /> On call with {callerName}
            </>
          ) : (
            <>Connecting…</>
          )}
        </div>
        <Orb getLevel={live ? level : undefined} idle={!live} />
        <div className="timer">{clock(elapsed)}</div>
        <div className="small muted">
          {!live
            ? "Getting your AI ready"
            : wrapping
              ? "Wrapping up. The call ends after the goodbye."
              : conversation.isSpeaking
                ? "Your AI is speaking"
                : `Listening to ${callerName}`}
        </div>
        {live && maxSeconds > 0 && (
          <>
            <div className="progress">
              <span style={{ width: `${Math.min(100, (elapsed / maxSeconds) * 100)}%` }} />
            </div>
            <div className="small faint" style={{ marginTop: 6 }}>
              Balance covers {clock(maxSeconds)}
            </div>
          </>
        )}
        {live && (
          <div className="call-controls">
            <span className="control-label">
              <button className="round-btn secondary" onClick={() => setMuted(!muted)} aria-label={muted ? "Unmute" : "Mute"}>
                {muted ? <MicOffIcon /> : <MicIcon />}
              </button>
              {muted ? "Unmute" : "Mute"}
            </span>
            <span className="control-label">
              <button className="round-btn" onClick={requestWrapUp} disabled={wrapping} aria-label="Wrap up">
                <WaveHandIcon />
              </button>
              Wrap up
            </span>
            <span className="control-label">
              <button className="round-btn hangup" onClick={() => conversation.endSession()} aria-label="End call">
                <HangUpIcon />
              </button>
              End
            </span>
          </div>
        )}
        {live && <Whisper onSend={(text) => conversation.sendContextualUpdate(`PRIVATE NOTE: ${text}`)} />}
        {lines.length > 0 && (
          <div style={{ marginTop: 22 }}>
            <Transcript lines={lines} callerName={callerName} />
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </section>
    );
  }

  return (
    <>
      <section className="card stack">
        <h2>Today&apos;s call</h2>
        {lastDone && <Recap call={lastDone} callerName={callerName} />}
        <div>
          <label htmlFor="call-title">1. Call title</label>
          <input id="call-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={`e.g. Catch up with ${callerName}`} />
        </div>
        <div>
          <label htmlFor="topics">5. What&apos;s today&apos;s call about?</label>
          <textarea
            id="topics"
            rows={4}
            value={topics}
            onChange={(e) => setTopics(e.target.value)}
            maxLength={4000}
            placeholder={`What do you want to discuss on this specific call? Add rough notes for ${callerName}, such as asking about the new job or making plans for Dad's birthday.`}
          />
          <div style={{ marginTop: 12 }}>
            <button type="button" className="secondary" onClick={() => setTopics(rebuildOutline(topics))} disabled={!topics.trim()}>CallFocus Rebuild</button>
            <span className="small muted" style={{ marginLeft: 10 }}>Turn rough notes into a slower, natural call flow before the call starts.</span>
          </div>
        </div>
        <div>
          <label htmlFor="call-expression">Voice expression for this call</label>
          <select id="call-expression" value={expression} onChange={(event) => {
            const selected = event.target.value as ExpressionId;
            setExpression(selected);
            localStorage.setItem(`callmate:expression:${callerId}`, selected);
          }}>
            {EXPRESSIONS.map((item) => <option key={item.id} value={item.id}>{item.label} · {item.note}</option>)}
          </select>
          <p className="small muted" style={{ marginTop: 5 }}>Sets the delivery style for this call. Your choice is remembered for this caller.</p>
        </div>
        <div>
          <label htmlFor="call-media">Screenshots or screen recording for this call (optional)</label>
          <input
            id="call-media"
            type="file"
            accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm"
            multiple
            onChange={(event) => {
              const incoming = Array.from(event.target.files ?? []);
              const next = [...referenceFiles, ...incoming];
              const videos = next.filter((file) => file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(file.name));
              const images = next.filter((file) => file.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(file.name));
              const invalid = next.some((file) => !videos.includes(file) && !images.includes(file));
              const tooLarge = next.some((file) => file.size > (videos.includes(file) ? 50 : 10) * 1024 * 1024);
              if (invalid) setError("Choose image screenshots or an MP4, MOV, or WebM screen recording.");
              else if (next.length > 8) setError("Add up to eight reference files per call.");
              else if (videos.length > 1) setError("Add one screen recording per call, plus screenshots if needed.");
              else if (tooLarge) setError("Screenshots must be 10 MB or smaller; screen recordings must be 50 MB or smaller.");
              else {
                setError("");
                setReferenceFiles(next);
              }
              event.target.value = "";
            }}
          />
          <p className="small muted" style={{ marginTop: 6 }}>
            The AI receives extracted text from screenshots and sampled recording frames, not the images themselves. Recording audio is sent to ElevenLabs for transcription. Original files aren&apos;t saved; extracted text is kept with this call&apos;s history.
          </p>
          {referenceFiles.length > 0 && mediaPrepFeeMicros > 0 && (
            <p className="small" style={{ marginTop: 6 }}>
              Extra media prep fee: <strong>{usd(mediaPrepFeeMicros)}</strong> for this call, in addition to call time.
            </p>
          )}
          {referenceFiles.length > 0 && (
            <ul className="small" style={{ margin: "8px 0 0", paddingLeft: 20 }}>
              {referenceFiles.map((file, index) => (
                <li key={`${file.name}-${index}`} className="row spread" style={{ marginTop: 5 }}>
                  <span>{file.name} <span className="muted">({(file.size / (1024 * 1024)).toFixed(1)} MB)</span></span>
                  <button type="button" className="secondary" style={{ padding: "4px 10px", fontSize: ".8rem" }} onClick={() => setReferenceFiles(referenceFiles.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="voice">Voice</label>
            <select id="voice" value={voiceId} onChange={(e) => setVoiceId(e.target.value)}>
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {v.description}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="language">Language</label>
            <select id="language" value={language} onChange={(e) => setLanguage(e.target.value)}>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="tip">
          <span>💡</span>
          <span>
            Call {callerName} from your phone and put it on <strong>speaker</strong> next to this device. Use the
            device&apos;s speakers, not headphones. When they pick up, tap Start call.
          </span>
        </div>
        {error && <p className="error">{error}</p>}
        {mediaProgress && <p className="small muted">{mediaProgress}</p>}
        {note && <p className="small">{note}</p>}
        <div className="row spread">
          <span className="small muted">Balance {usd(credit)}</span>
          <button className="big-btn" onClick={start} disabled={starting}>
            <PhoneIcon size={18} /> {starting ? (mediaProgress || "Preparing call…") : "Start call"}
          </button>
        </div>
      </section>

      <div className="section-head">
        <h2>Call history</h2>
        <span className="small faint">{pastCalls.length} calls</span>
      </div>
      <section className="card" style={{ marginTop: 10 }}>
        {pastCalls.length === 0 ? (
          <div className="empty">
            <span className="emoji">🎙️</span>
            No calls with {callerName} yet.
          </div>
        ) : (
          <ul className="history">
            {pastCalls.map((c) => (
              <li key={c.id}>
                <details>
                  <summary className="row spread">
                    <span>
                      <span className="chev">›</span> <strong>{new Date(c.created_at * 1000).toLocaleDateString()}</strong>{" "}
                      <span className="small muted">{new Date(c.created_at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                    </span>
                    <span className="row" style={{ gap: 8 }}>
                      {c.status === "failed" && <span className="pill red">Failed</span>}
                      <span className="pill">{clock(c.duration_secs)}</span>
                      <span className="pill">{usd(c.charged_micros)}</span>
                    </span>
                  </summary>
                  <div className="stack" style={{ paddingBottom: 16 }}>
                    {c.topics && (
                      <p className="small">
                        <span className="faint">Topics · </span>
                        {c.title && <strong>{c.title} · </strong>}{c.topics}
                      </p>
                    )}
                    {c.summary && <div className="memory">{c.summary}</div>}
                    {c.action_items && (
                      <div className="tip" style={{ display: "block" }}>
                        <strong>To do</strong>
                        <pre style={{ whiteSpace: "pre-wrap", font: "inherit", margin: "4px 0 0" }}>{c.action_items}</pre>
                      </div>
                    )}
                    {c.transcript.length > 0 && (
                      <Transcript lines={c.transcript.map((l, i) => ({ ...l, key: i }))} callerName={callerName} />
                    )}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

const QUICK_NOTES = ["Ask how they're doing", "Change the topic", "Start wrapping up", "Don't agree to anything yet"];

// Private notes you type during the call. The AI acts on them in what it
// says next, without reading them out.
function Whisper({ onSend }: { onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  const [sent, setSent] = useState("");

  function send(note: string) {
    const clean = note.trim();
    if (!clean) return;
    onSend(clean);
    setSent(clean);
    setText("");
    setTimeout(() => setSent(""), 4000);
  }

  return (
    <div style={{ marginTop: 18 }}>
      <form
        className="whisper"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={300}
          placeholder="Whisper to your AI… e.g. tell him the price is ₦200k"
          aria-label="Private note to your AI"
        />
        <button type="submit" disabled={!text.trim()}>
          Send
        </button>
      </form>
      <div className="chips">
        {QUICK_NOTES.map((n) => (
          <button key={n} type="button" className="secondary" onClick={() => send(n)}>
            {n}
          </button>
        ))}
      </div>
      {sent && <p className="small ok" style={{ marginTop: 6 }}>✓ Your AI got it: “{sent}”</p>}
    </div>
  );
}

// The latest call's summary and to-dos, ready to copy or send on WhatsApp.
function Recap({ call, callerName }: { call: Call; callerName: string }) {
  const [copied, setCopied] = useState(false);
  const date = new Date(call.created_at * 1000).toLocaleDateString();
  const text = [`Call with ${callerName} (${date})`, call.summary, call.action_items && `To do:\n${call.action_items}`]
    .filter(Boolean)
    .join("\n\n");
  return (
    <div className="memory recap">
      <div className="row spread">
        <strong>Last call recap · {date}</strong>
        <span className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className="secondary"
            style={{ padding: "5px 12px", fontSize: "0.78rem" }}
            onClick={async () => {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
          <a
            className="button secondary"
            style={{ padding: "5px 12px", fontSize: "0.78rem" }}
            href={`https://wa.me/?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noreferrer"
          >
            WhatsApp
          </a>
        </span>
      </div>
      {call.summary && <p style={{ margin: "6px 0 0" }}>{call.summary}</p>}
      {call.action_items && (
        <>
          <strong style={{ display: "block", marginTop: 8 }}>To do</strong>
          <pre>{call.action_items}</pre>
        </>
      )}
    </div>
  );
}
