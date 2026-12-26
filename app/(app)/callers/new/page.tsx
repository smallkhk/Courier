import { CallerForm } from "@/components/CallerForm";
import { config, formatUsd } from "@/lib/config.ts";
import { pageUser } from "@/lib/page-auth.ts";
import { voicesFor } from "@/lib/voices.ts";

export default async function NewCaller() {
  const user = await pageUser();
  const voices = voicesFor(user.accountId);
  return (
    <>
      <h1>Call setup</h1>
      <p className="muted">Set up a practice thread once. Edit reusable notes any time, then tailor today’s call before you start.</p>
      <section className="card">
        <CallerForm
          voices={voices}
          normalVoiceRate={formatUsd(config.pricePerMinuteMicros)}
          showTopics
          initial={{
            name: "",
            relationship: "",
            about: "",
            how_we_talk: "",
            location: "",
            timezone: "Africa/Lagos",
            language: "en",
            voice_id: voices[0].id,
            opening: "smart",
            custom_opening: "",
            kind: "personal",
            company: "",
            project: "",
            budget: "",
            stage: "",
            title: "",
            about_you: "",
            dynamic: "",
            caller_location: "",
            caller_timezone: "Africa/Lagos",
            owner_location: "",
            owner_timezone: "Africa/Lagos",
          }}
        />
      </section>
    </>
  );
}
