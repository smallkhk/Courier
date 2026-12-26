import { z } from "zod";
import { HttpError, requireUser } from "@/lib/auth.ts";
import { json, readJson, route } from "@/lib/http.ts";
import { getSetting } from "@/lib/settings.ts";

const Body = z.object({ notes: z.string().trim().min(1).max(4000) });

const EDITOR_INSTRUCTIONS = `You are Callmate Review, a careful editor for consensual AI voice-call practice. Rewrite the caller's rough notes into a useful, natural discussion outline for this specific call.

Preserve every distinct topic, name, date, amount, request, and boundary from the supplied notes. Group repeated points and put them in a sensible order. Turn fragments into clear intentions and, when the notes support it, add a short open question that helps the caller discuss that same point. Keep the caller's original meaning and language. Make the result more specific and useful than the source without adding facts, assumptions, promises, decisions, or new subjects. Do not add a generic greeting or closing. Do not turn it into a word-for-word script. Return only the improved outline, with compact headings or bullets as useful.`;

export const POST = route(async (request: Request) => {
  await requireUser(request);
  const { notes } = await readJson(request, Body);
  const apiKey = getSetting("callFocusApiKey");
  if (!apiKey) throw new HttpError(503, "Callmate Review needs a text AI API key. Ask the admin to configure it in Admin → Settings.");
  const endpoint = getSetting("callFocusApiUrl");
  const model = getSetting("callFocusModel");
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new HttpError(503, "The Callmate Review text AI endpoint is not a valid URL. Ask the admin to check Admin → Settings.");
  }
  if (url.protocol !== "https:") throw new HttpError(503, "The Callmate Review text AI endpoint must use HTTPS.");

  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.35,
      messages: [
        { role: "system", content: EDITOR_INSTRUCTIONS },
        { role: "user", content: notes },
      ],
    }),
    cache: "no-store",
  });
  if (!response.ok) throw new HttpError(502, `Callmate Review could not reach its text AI service (HTTP ${response.status}). Check the API settings and key.`);
  const result = (await response.json()) as { choices?: { message?: { content?: string | null } }[] };
  const outline = result.choices?.[0]?.message?.content?.trim();
  if (!outline) throw new HttpError(502, "The Callmate Review text AI returned an empty outline. Try again.");
  return json({ outline: outline.slice(0, 6000) });
});
