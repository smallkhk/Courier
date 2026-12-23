import { redirect } from "next/navigation";
import Link from "next/link";
import { AuthForm } from "@/components/AuthForm";
import { LogoMark, SparkIcon } from "@/components/Icons";
import { Orb } from "@/components/Orb";
import { currentUser } from "@/lib/auth.ts";
import { config } from "@/lib/config.ts";

const FEATURES = [
  { title: "Calls with context", body: "Prepare who you are calling, how you relate, and what you want to discuss." },
  { title: "A voice studio", body: "Create downloadable voice notes, tune a live voice, and choose from available voices." },
  { title: "Your voice, your controls", body: "Use built-in voices or your own consent-verified voice profile." },
  { title: "Keep the thread", body: "Call summaries help you pick up where an earlier conversation ended." },
];

export default async function Landing() {
  if (await currentUser()) redirect("/home");
  return (
    <main>
      <div className="brand" style={{ marginBottom: 10 }}>
        <LogoMark />
        {config.platformName}
      </div>
      <section className="landing">
        <div>
          <span className="eyebrow">
            <SparkIcon size={14} /> CALLMATE VOICE STUDIO
          </span>
          <h1 className="hero">
            Make every voice <span className="grad-text">feel considered.</span>
          </h1>
          <p className="lead">
            Prepare voice practice calls, create expressive audio notes, and shape live voice tools from one calm workspace.
          </p>
          <div className="hero-visual">
            <Orb />
          </div>
        </div>
        <AuthForm />
      </section>
      <div className="landing-note-cta">
        <div><span className="eyebrow">TEXT TO AUDIO</span><h2>Write it. Hear it. Keep it.</h2><p className="muted small">Make a natural voice note with a voice, model and delivery you choose.</p></div>
        <Link href="#account" className="button secondary">Explore the studio</Link>
      </div>
      <section className="features">
        {FEATURES.map((f, i) => (
          <div key={f.title} className="feature">
            <span className="num">0{i + 1}</span>
            <h3>{f.title}</h3>
            <p className="muted small">{f.body}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
