import { requireUser } from "@/lib/auth.ts";
import { HttpError } from "@/lib/errors.ts";
import { json, route } from "@/lib/http.ts";
import { transcribe } from "@/lib/elevenlabs.ts";

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

export const POST = route(async (request: Request) => {
  await requireUser(request);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new HttpError(400, "Choose a screen recording to transcribe");
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new HttpError(400, "Choose a screen recording to transcribe");
  if (file.size > MAX_VIDEO_BYTES) throw new HttpError(413, "Screen recordings must be 50 MB or smaller");
  if (!file.type.startsWith("video/") && !/\.(mp4|mov|webm|m4v)$/i.test(file.name)) {
    throw new HttpError(400, "Choose an MP4, MOV, or WebM screen recording");
  }
  const text = await transcribe(file, file.name.slice(0, 160));
  return json({ text: text.slice(0, 12_000) });
});
