import { VoiceNoteMaker } from "@/components/VoiceNoteMaker";
import { pageUser } from "@/lib/page-auth.ts";
import { voicesFor } from "@/lib/voices.ts";

export default async function VoiceNotesPage() {
  const user = await pageUser();
  return (
    <>
      <span className="eyebrow">VOICE STUDIO · CREATE</span>
      <h1>Make a voice note</h1>
      <p className="muted">Turn written words into a natural, downloadable audio note.</p>
      <VoiceNoteMaker voices={voicesFor(user.accountId)} />
    </>
  );
}
