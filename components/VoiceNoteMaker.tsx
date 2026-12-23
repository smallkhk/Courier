"use client";

import { useEffect, useState } from "react";
import type { Voice } from "@/lib/voices.ts";

const MODELS = [
  { id: "eleven_flash_v2_5", name: "Flash · Natural", note: "Fast generation, expressive speech" },
  { id: "eleven_multilingual_v2", name: "Multilingual · Studio", note: "Clear, steady speech across languages" },
  { id: "eleven_v3", name: "v3 · Expressive", note: "Rich delivery with emotion controls" },
] as const;
const EMOTIONS = ["neutral", "happy", "sad", "excited", "calm", "whispers", "curious", "confident", "reassuring"] as const;

export function VoiceNoteMaker({ voices }: { voices: Voice[] }) {
  const [text, setText] = useState("");
  const [voiceId, setVoiceId] = useState(voices[0]?.id ?? "");
  const [model, setModel] = useState<(typeof MODELS)[number]["id"]>("eleven_v3");
  const [emotion, setEmotion] = useState<(typeof EMOTIONS)[number]>("neutral");
  const [audioUrl, setAudioUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [charge, setCharge] = useState(0);

  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);

  async function generate(event: React.FormEvent) {
    event.preventDefault();
    if (!text.trim() || !voiceId) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/voice-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, voiceId, model, emotion }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Could not make the voice note");
      }
      const nextUrl = URL.createObjectURL(await response.blob());
      setAudioUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return nextUrl; });
      setSeconds(Number(response.headers.get("X-Voice-Note-Seconds")) || 0);
      setCharge(Number(response.headers.get("X-Voice-Note-Charge-Micros")) || 0);
      setMessage("Your voice note is ready.");
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="voice-note-layout">
      <form className="card stack voice-note-form" onSubmit={generate}>
        <div>
          <label htmlFor="note-text">Your text</label>
          <textarea id="note-text" rows={9} maxLength={4000} value={text} onChange={(event) => setText(event.target.value)} placeholder="Write the message you want to hear…" />
          <div className="small muted" style={{ textAlign: "right", marginTop: 5 }}>{text.length} / 4000</div>
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="note-voice">Voice</label>
            <select id="note-voice" value={voiceId} onChange={(event) => setVoiceId(event.target.value)}>
              {voices.map((voice) => <option key={voice.id} value={voice.id}>{voice.name} · {voice.description}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="note-model">Speech model</label>
            <select id="note-model" value={model} onChange={(event) => setModel(event.target.value as typeof model)}>
              {MODELS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <div className="small muted" style={{ marginTop: 5 }}>{MODELS.find((item) => item.id === model)?.note}</div>
          </div>
        </div>
        <div>
          <label htmlFor="note-emotion">Emotion</label>
          <select id="note-emotion" value={emotion} onChange={(event) => setEmotion(event.target.value as typeof emotion)} disabled={model !== "eleven_v3"}>
            {EMOTIONS.map((item) => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}
          </select>
          <div className="small muted" style={{ marginTop: 5 }}>{model === "eleven_v3" ? "Shapes the delivery of the generated voice note." : "Choose the expressive v3 model to use emotion controls."}</div>
        </div>
        {message && <p className={audioUrl ? "ok" : "error"}>{message}</p>}
        <div className="row spread">
          <span className="small muted">Estimated charge uses your current per-minute call rate.</span>
          <button className="big-btn" type="submit" disabled={busy || !text.trim() || !voiceId}>{busy ? "Making your note…" : "Create voice note"}</button>
        </div>
      </form>
      <aside className="card voice-note-result">
        <div className="eyebrow">YOUR AUDIO</div>
        <h2>{audioUrl ? "Ready to listen" : "Your note will appear here"}</h2>
        {audioUrl ? <>
          <audio controls src={audioUrl} />
          <a className="button" href={audioUrl} download="callmate-voice-note.mp3">Download MP3</a>
          <p className="small muted">About {seconds} seconds · charged ${ (charge / 1_000_000).toFixed(4) }</p>
        </> : <p className="muted small">Choose a voice, select a model, and create an audio note you can save.</p>}
      </aside>
    </div>
  );
}
