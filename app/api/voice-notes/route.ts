import { z } from "zod";
import { requireUser } from "@/lib/auth.ts";
import { config } from "@/lib/config.ts";
import { HttpError } from "@/lib/errors.ts";
import { route, readJson } from "@/lib/http.ts";
import { textToSpeech } from "@/lib/elevenlabs.ts";
import { chargeVoiceNote, getCredit } from "@/lib/repo.ts";
import { isVoiceAllowed } from "@/lib/voices.ts";

const Body = z.object({
  text: z.string().trim().min(1, "Write some text first").max(4000),
  voiceId: z.string().min(1),
  model: z.enum(["eleven_flash_v2_5", "eleven_multilingual_v2", "eleven_v3"]),
  emotion: z.enum(["neutral", "happy", "sad", "excited", "calm", "whispers", "curious", "confident", "reassuring"]),
});

export const POST = route(async (request: Request) => {
  const user = await requireUser(request);
  const input = await readJson(request, Body);
  if (!isVoiceAllowed(user.accountId, input.voiceId)) throw new HttpError(400, "Choose one of your available voices");
  if (input.model !== "eleven_v3" && input.emotion !== "neutral") {
    throw new HttpError(400, "Emotion controls are available with the expressive Eleven v3 model");
  }
  const spokenText = input.model === "eleven_v3" && input.emotion !== "neutral" ? `[${input.emotion}] ${input.text}` : input.text;
  const seconds = Math.max(2, Math.ceil(input.text.length / 15));
  const charge = Math.ceil((seconds * config.pricePerMinuteMicros) / 60);
  if (getCredit(user.accountId) < charge) throw new HttpError(402, "Your balance is too low for this voice note. Top up and try again.");
  const audio = await textToSpeech(input.voiceId, spokenText, input.model);
  if (!chargeVoiceNote(user.accountId, charge, seconds)) throw new HttpError(402, "Your balance changed while generating. Please top up and try again.");
  return new Response(audio, {
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Disposition": 'attachment; filename="callmate-voice-note.mp3"',
      "Cache-Control": "no-store",
      "X-Voice-Note-Seconds": String(seconds),
      "X-Voice-Note-Charge-Micros": String(charge),
    },
  });
});
