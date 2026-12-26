import { z } from "zod";
import { HttpError, requireUser } from "@/lib/auth.ts";
import { json, readJson, route } from "@/lib/http.ts";
import { getSetting } from "@/lib/settings.ts";

const Body = z.object({ notes: z.string().trim().min(1).max(4000) });

const EDITOR_INSTRUCTIONS = `You are CallMate Rebuild, a careful editor for consensual AI voice-call practice. Rewrite the caller's rough notes into a useful, natural discussion outline for this specific call.

Preserve every distinct topic, name, date, amount, request, and boundary from the supplied notes. Group repeated points and put them in a sensible order. Turn fragments into clear intentions and, when the notes support it, add a short open question that helps the caller discuss that same point. Keep the caller's original meaning and language. Make the result more specific and useful than the source without adding facts, assumptions, promises, decisions, or new subjects. Do not add a generic greeting or closing. Do not turn it into a word-for-word script. Return only the improved outline, with compact headings or bullets as useful.`;

export const POST = route(async (request: Request) => {
  await requireUser(request);
  const { notes } = await readJson(request, Body);
  const apiKey = getSetting("callFocusApiKey");
  if (!apiKey) throw new HttpError(503, "CallMate Rebuild needs a text AI provider key. Ask the admin to configure it once in Admin → Settings → AI and voice.");
  const endpoint = getSetting("callFocusApiUrl");
  const model = getSetting("callFocusModel");
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new HttpError(503, "The CallMate Rebuild text AI endpoint is not a valid URL. Ask the admin to check Admin → Settings → AI and voice.");
  }
  if (url.protocol !== "https:") throw new HttpError(503, "The CallMate Rebuild text AI endpoint must use HTTPS.");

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
  if (!response.ok) throw new HttpError(502, `CallMate Rebuild could not reach its configured text AI provider (HTTP ${response.status}). Check Admin → Settings → AI and voice.`);
  const result = (await response.json()) as { choices?: { message?: { content?: string | null } }[] };
  const outline = result.choices?.[0]?.message?.content?.trim();
  if (!outline) throw new HttpError(502, "CallMate Rebuild received an empty outline from its configured provider. Try again.");
  return json({ outline: outline.slice(0, 6000) });
});
