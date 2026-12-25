import { z } from "zod";
import { requireUser } from "@/lib/auth.ts";
import { startCall } from "@/lib/calls.ts";
import { json, readJson, route } from "@/lib/http.ts";
import { isLanguage } from "@/lib/languages.ts";
import { isExpression } from "@/lib/expression.ts";

const Body = z.object({
  callerId: z.string().min(1),
  topics: z.string().trim().max(4000),
  sessionContext: z.string().trim().max(16_000).default(""),
  mediaCount: z.number().int().min(0).max(8).default(0),
  title: z.string().trim().max(120).default(""),
  voiceId: z.string().min(1),
  language: z.string().refine(isLanguage, "Pick a language from the list"),
  expression: z.string().refine(isExpression, "Pick a voice expression").default("natural"),
});

export const POST = route(async (request: Request) => {
  const user = await requireUser(request);
  const result = await startCall(user.accountId, await readJson(request, Body));
  return json({ signedUrl: result.signedUrl, callId: result.call.id, maxSeconds: result.maxSeconds });
});
