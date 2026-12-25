"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { CallerFields } from "@/lib/repo.ts";
import type { Voice } from "@/lib/voices.ts";
import { LANGUAGES } from "@/lib/languages.ts";
import { api } from "./api";

export function CallerForm({
  callerId,
  initial,
  voices,
  showTopics = false,
}: {
  callerId?: string;
  initial: CallerFields;
  voices: Voice[];
  showTopics?: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [status, setStatus] = useState<{ ok?: string; error?: string }>({});
  const [busy, setBusy] = useState(false);
  const [todayTopics, setTodayTopics] = useState("");
  const [dynamicPreset, setDynamicPreset] = useState(() => ({ Romantic: "Romantic Call", Friendship: "Friendship Call", Business: "Business Call" }[initial.dynamic ?? ""] ?? initial.dynamic ?? ""));
  const timezones = useMemo(() => {
    const zones = Intl.supportedValuesOf("timeZone");
    return [...new Set([values.timezone, values.caller_timezone, values.owner_timezone, ...zones])];
  }, [values.timezone, values.caller_timezone, values.owner_timezone]);
  const standardVoices = voices.filter((voice) => voice.source === "default");
  const maleVoices = standardVoices.filter((voice) => /\bmale\b/i.test(voice.description));
  const femaleVoices = standardVoices.filter((voice) => /\bfemale\b/i.test(voice.description));
  const savedVoices = voices.filter((voice) => voice.source !== "default");
  const activeGroup = maleVoices.some((voice) => voice.id === values.voice_id)
    ? "male"
    : femaleVoices.some((voice) => voice.id === values.voice_id)
      ? "female"
      : "saved";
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
          <p className="small muted">You can organize these notes with CallFocus Rebuild before the call starts.</p>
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
        <div className="row spread setup-voice-heading">
          <div>
            <label>8. Voice selection</label>
            <p className="small muted">Use a standard Male/Female voice or choose one of your saved voices below.</p>
          </div>
          <span className="small muted">Selected voice is used for this call thread.</span>
        </div>
        <div className="setup-voice-grid">
          {([
            { key: "male", label: "Male", choices: maleVoices },
            { key: "female", label: "Female", choices: femaleVoices },
          ] as const).map(({ key, label, choices }) => {
            const selected = choices.find((voice) => voice.id === values.voice_id) ?? choices[0];
            if (!selected) return null;
            return (
              <div key={key} className={`setup-voice-card ${activeGroup === key ? "active" : ""}`}>
                <button
                  type="button"
                  className="setup-voice-main"
                  aria-pressed={activeGroup === key}
                  onClick={() => setValues({ ...values, voice_id: selected.id })}
                >
                  <span className="setup-voice-gender">{label}</span>
                  <strong>{selected.name}</strong>
                  <small>{selected.description}</small>
                </button>
                <label className="small muted" htmlFor={`voice-${key}`}>Choose {label.toLowerCase()} voice</label>
                <select
                  id={`voice-${key}`}
                  value={selected.id}
                  onChange={(event) => setValues({ ...values, voice_id: event.target.value })}
                >
                  {choices.map((voice) => <option key={voice.id} value={voice.id}>{voice.name}</option>)}
                </select>
              </div>
            );
          })}
        </div>
        {savedVoices.length > 0 ? (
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
        ) : (
          <p className="small muted setup-saved-voices">Want to use your own voice profile? <Link href="/voices">Manage saved voices</Link>.</p>
        )}
      </section>
      <div>
        <label htmlFor="opening">Optional opening style</label>
        <select id="opening" value={values.opening} onChange={set("opening")}>
          <option value="wait">Wait for them to say hello, then greet back</option>
          <option value="greet">AI greets first (good morning / afternoon / evening)</option>
          <option value="custom">AI opens with my own line</option>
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
