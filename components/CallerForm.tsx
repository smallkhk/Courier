"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { CallerFields } from "@/lib/repo.ts";
import type { Voice } from "@/lib/voices.ts";
import { LANGUAGES } from "@/lib/languages.ts";
import { api } from "./api";
import { CallFocusButton } from "./CallFocusButton";

export function CallerForm({
  callerId,
  initial,
  voices,
  normalVoiceRate,
  showTopics = false,
}: {
  callerId?: string;
  initial: CallerFields;
  voices: Voice[];
  normalVoiceRate: string;
  showTopics?: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState({ ...initial, opening: initial.opening === "greet" ? "smart" : initial.opening });
  const [status, setStatus] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const [todayTopics, setTodayTopics] = useState("");
  const [refreshMessage, setRefreshMessage] = useState("");
  const [dynamicPreset, setDynamicPreset] = useState(() => ({ Romantic: "Romantic Call", Friendship: "Friendship Call", Business: "Business Call" }[initial.dynamic ?? ""] ?? initial.dynamic ?? ""));
  const timezones = useMemo(() => {
    const zones = Intl.supportedValuesOf("timeZone");
    return [...new Set([values.timezone, values.caller_timezone, values.owner_timezone, ...zones])];
  }, [values.timezone, values.caller_timezone, values.owner_timezone]);
  const standardVoices = voices.filter((voice) => voice.source === "default");
  const maleVoices = standardVoices.filter((voice) => /\bmale\b/i.test(voice.description));
  const femaleVoices = standardVoices.filter((voice) => /\bfemale\b/i.test(voice.description));
  const savedVoices = voices.filter((voice) => voice.source !== "default");
  const customVoices = savedVoices.filter((voice) => voice.source === "clone");
  const activeGroup = maleVoices.some((voice) => voice.id === values.voice_id)
    ? "male"
    : femaleVoices.some((voice) => voice.id === values.voice_id)
      ? "female"
      : "saved";
  const selectionValue = activeGroup === "saved" ? values.voice_id : "normal";
  const set =
    (key: keyof CallerFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setValues({ ...values, [key]: e.target.value });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setStatus({});
    try {
      if (callerId) {
        await api(`/api/callers/${callerId}`, { method: "PUT", body: JSON.stringify(values) });
        setStatus({ ok: "Saved." });
        router.refresh();
      } else {
        const { caller } = await api<{ caller: { id: string } }>("/api/callers", {
          method: "POST",
          body: JSON.stringify(values),
        });
        if (todayTopics.trim()) localStorage.setItem(`callmate:topics:${caller.id}`, todayTopics.trim());
        router.push(`/callers/${caller.id}`);
      }
    } catch (err) {
      setStatus({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!callerId || !confirm(`Delete ${values.name}? Their call history stays in your usage.`)) return;
    await api(`/api/callers/${callerId}`, { method: "DELETE" });
    router.push("/home");
    router.refresh();
  }

  return (
    <form className="stack" onSubmit={submit}>
      <div>
        <label htmlFor="title">1. Call title</label>
        <input id="title" value={values.title} onChange={set("title")} maxLength={120} placeholder="e.g. Sunday evening check-in" />
        <p className="small muted">This title appears in Recent Calls. You can change it for each call.</p>
      </div>
      <div className="grid2">
        <div>
          <label htmlFor="name">2. Name of the person being called</label>
          <input id="name" value={values.name} onChange={set("name")} required maxLength={80} />
        </div>
        <div>
          <label htmlFor="relationship">Relationship (optional)</label>
          <input id="relationship" value={values.relationship} onChange={set("relationship")} maxLength={80} placeholder="e.g. brother, mum, client" />
        </div>
      </div>
      <div>
        <label>Conversation context</label>
        <div className="net-toggle">
          <button type="button" className={values.kind === "personal" ? "active" : ""} onClick={() => setValues({ ...values, kind: "personal" })}>
            👪 Personal
            <small>family, friends</small>
          </button>
          <button type="button" className={values.kind === "client" ? "active" : ""} onClick={() => setValues({ ...values, kind: "client" })}>
            💼 Client
            <small>business, projects</small>
          </button>
        </div>
      </div>
      {values.kind === "client" && (
        <>
          <div className="grid2">
            <div>
              <label htmlFor="company">Company</label>
              <input id="company" value={values.company} onChange={set("company")} maxLength={120} placeholder="e.g. Tunde Foods Ltd" />
            </div>
            <div>
              <label htmlFor="budget">Budget discussed</label>
              <input id="budget" value={values.budget} onChange={set("budget")} maxLength={120} placeholder="e.g. ₦400k" />
            </div>
          </div>
          <div>
            <label htmlFor="project">Project</label>
            <textarea
              id="project"
              rows={3}
              value={values.project}
              onChange={set("project")}
              maxLength={2000}
              placeholder="e.g. Restaurant website with menu, online ordering and Paystack payments."
            />
          </div>
          <div>
            <label htmlFor="stage">Where you are with them</label>
            <select id="stage" value={values.stage} onChange={set("stage")}>
              <option value="">Not set</option>
              <option value="New lead">New lead</option>
              <option value="Discussing requirements">Discussing requirements</option>
              <option value="Quote sent">Quote sent</option>
              <option value="Deposit paid, building">Deposit paid, building</option>
              <option value="Reviewing with client">Reviewing with client</option>
              <option value="Delivered">Delivered</option>
            </select>
          </div>
        </>
      )}
      <h2>3. About both callers</h2>
      <p className="small muted">These notes are saved with this caller and can be edited later.</p>
      <div>
        <label htmlFor="about_you">3. About you</label>
        <textarea id="about_you" rows={3} value={values.about_you} onChange={set("about_you")} maxLength={4000} placeholder="Reusable notes for this practice thread." />
      </div>
      <div>
        <label htmlFor="about">3. About them</label>
        <textarea
          id="about"
          rows={4}
          value={values.about}
          onChange={set("about")}
          maxLength={4000}
          placeholder="What they do, family, what's going on with them, things to remember."
        />
      </div>
      <div>
        <label htmlFor="how_we_talk">4. Conversation dynamics</label>
        <select id="dynamic" value={dynamicPreset} onChange={(e) => {
          const preset = e.target.value;
          setDynamicPreset(preset);
          setValues({ ...values, dynamic: preset });
        }} aria-label="Conversation dynamics preset">
          <option value="">Upload my own dynamics (Recommended)</option>
          <option value="Romantic Call">Romantic Call</option>
          <option value="Dating / Getting to Know Each Other">Dating / Getting to Know Each Other</option>
          <option value="Friendship Call">Friendship Call</option>
          <option value="Business Call">Business Call</option>
          <option value="Professional / Client Call">Professional / Client Call</option>
          <option value="Family Call">Family Call</option>
          <option value="Supportive / Check-in Call">Supportive / Check-in Call</option>
          <option value="Reconnecting Call">Reconnecting Call</option>
          <option value="Casual Call">Casual Call</option>
          <option value="Formal Call">Formal Call</option>
        </select>
        <textarea rows={3} value={values.how_we_talk} onChange={set("how_we_talk")} maxLength={2000} placeholder="Describe your dynamic, boundaries and usual tone." aria-label="Conversation dynamics description" />
      </div>
      {showTopics && (
        <div>
          <label htmlFor="setup-topics">5. What&apos;s today&apos;s call about?</label>
          <textarea id="setup-topics" rows={4} value={todayTopics} onChange={(e) => setTodayTopics(e.target.value)} maxLength={4000} placeholder="What do you want to discuss on this specific call? Add rough notes here." />
          <div style={{ marginTop: 12 }}>
            <CallFocusButton notes={todayTopics} onRebuilt={setTodayTopics} />
          </div>
        </div>
      )}
      <div className="grid2">
        <div>
          <label htmlFor="owner_location">6. Caller A location</label>
          <input id="owner_location" value={values.owner_location} onChange={set("owner_location")} maxLength={120} placeholder="Your call location" />
        </div>
        <div>
          <label htmlFor="owner_timezone">Caller A time zone</label>
          <select id="owner_timezone" value={values.owner_timezone} onChange={set("owner_timezone")}>
            {timezones.map((tz) => <option key={tz}>{tz}</option>)}
          </select>
        </div>
      </div>
      <div className="grid2">
        <div><label htmlFor="caller_location">Caller B location</label><input id="caller_location" value={values.caller_location} onChange={set("caller_location")} maxLength={120} placeholder="Their location for this call" /></div>
        <div><label htmlFor="caller_timezone">Caller B time zone</label><select id="caller_timezone" value={values.caller_timezone} onChange={set("caller_timezone")}>{timezones.map((tz) => <option key={tz}>{tz}</option>)}</select></div>
      </div>
      <div>
        <label htmlFor="language">7. Call language</label>
        <select id="language" value={values.language} onChange={set("language")}>
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
      </div>
      <section className="setup-voice-section">
        <div>
          <h2 className="setup-voice-title">8. Use your own saved voice</h2>
          <p className="small muted">Choose one of your saved voice profiles for this call, or keep using a normal Male/Female voice.</p>
        </div>
        <div className="row setup-voice-actions">
          <Link className="button secondary" href="/voices#my-voices">Manage my voice slots</Link>
          <button type="button" className="secondary" onClick={() => { router.refresh(); setRefreshMessage("Saved voices refreshed."); }}>Refresh saved voices</button>
        </div>
        {refreshMessage && <p className="small ok" role="status">{refreshMessage}</p>}
        <div>
          <label htmlFor="voice_id">Voice selection</label>
          <select
            id="voice_id"
            value={selectionValue}
            onChange={(event) => {
              const selected = event.target.value;
              if (selected === "normal") {
                const fallback = maleVoices[0]?.id ?? femaleVoices[0]?.id ?? voices[0]?.id ?? "";
                setValues({ ...values, voice_id: standardVoices.some((voice) => voice.id === values.voice_id) ? values.voice_id : fallback });
              } else {
                setValues({ ...values, voice_id: selected });
              }
            }}
          >
            <option value="normal">Use normal Male / Female voice</option>
            {savedVoices.length > 0 && <optgroup label="Your saved voice profiles">{savedVoices.map((voice) => <option key={voice.id} value={voice.id}>{voice.name}{voice.source === "clone" ? " · Your voice" : ""}</option>)}</optgroup>}
          </select>
          <p className="small muted" style={{ marginTop: 6 }}>Normal voice rate: {normalVoiceRate} per minute, charged by the second. Your standard Male/Female voices remain available.</p>
        </div>
        <div className="setup-voice-grid">
          {([
            { key: "male", label: "Male", choices: maleVoices },
            { key: "female", label: "Female", choices: femaleVoices },
          ] as const).map(({ key, label, choices }) => {
            const selected = choices.find((voice) => voice.id === values.voice_id) ?? choices[0];
            if (!selected) return null;
            return (
              <button
                type="button"
                key={key}
                className={`setup-voice-card ${activeGroup === key ? "active" : ""}`}
                aria-pressed={activeGroup === key}
                onClick={() => setValues({ ...values, voice_id: selected.id })}
              >
                <span className="setup-voice-gender">{label}</span>
                <strong>{selected.name}</strong>
                <small>{selected.description}</small>
              </button>
            );
          })}
        </div>
        {savedVoices.length > 0 && (
          <div className="setup-saved-voices">
            <div className="small muted">YOUR SAVED VOICES</div>
            <div className="setup-saved-grid">
              {savedVoices.map((voice) => (
                <button
                  type="button"
                  key={voice.id}
                  className={`setup-saved-card ${values.voice_id === voice.id ? "active" : ""}`}
                  aria-pressed={values.voice_id === voice.id}
                  onClick={() => setValues({ ...values, voice_id: voice.id })}
                >
                  <strong>{voice.name}</strong>
                  <small>{voice.description || "Saved voice profile"}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="setup-create-voice">
          <div>
            <h3>Create your own AI voice</h3>
            {customVoices.length === 0 ? (
              <p className="small muted">No custom AI voice profiles yet. Your normal Male and Female choices still work.</p>
            ) : (
              <p className="small muted">You have {customVoices.length} consent-verified personal voice profile{customVoices.length === 1 ? "" : "s"} saved.</p>
            )}
            <p className="small muted">Create a profile from your own voice with the existing consent check.</p>
          </div>
          <Link className="button secondary" href="/voices#voice-creator">+ Create voice</Link>
        </div>
      </section>
      <div>
        <label htmlFor="opening">Optional opening style</label>
        <select id="opening" value={values.opening} onChange={set("opening")}>
          <option value="smart">Smart natural greeting (Recommended)</option>
          <option value="hey">Hey + caller name</option>
          <option value="time">Time-based greeting + caller name</option>
          <option value="custom">Custom opening</option>
          <option value="wait">Let the other person speak first</option>
        </select>
      </div>
      {values.opening === "custom" && (
        <div>
          <label htmlFor="custom_opening">Opening line</label>
          <input id="custom_opening" value={values.custom_opening} onChange={set("custom_opening")} maxLength={300} placeholder="e.g. Bros! How far, you dey?" />
        </div>
      )}
      {status.error && <p className="error">{status.error}</p>}
      {status.ok && <p className="ok">{status.ok}</p>}
      <div className="row spread">
        <button type="submit" disabled={busy}>
          {callerId ? "Save changes" : "Save setup"}
        </button>
        {callerId && (
          <button type="button" className="danger" onClick={remove}>
            Delete caller
          </button>
        )}
      </div>
    </form>
  );
}
