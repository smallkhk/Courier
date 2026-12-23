"use client";

import { createWorker } from "tesseract.js";

const OCR_LANGUAGE: Record<string, string> = {
  en: "eng", fr: "fra", es: "spa", pt: "por", de: "deu", it: "ita", nl: "nld", ar: "ara",
  hi: "hin", zh: "chi_sim", ja: "jpn", ko: "kor", tr: "tur", ru: "rus", pl: "pol", sv: "swe",
  id: "ind", vi: "vie", uk: "ukr", ro: "ron", el: "ell", cs: "ces", da: "dan", fi: "fin",
  no: "nor", hu: "hun", bg: "bul", hr: "hrv", sk: "slk", ta: "tam",
};

const MAX_FRAMES = 8;
const MAX_CONTEXT_CHARS = 16_000;

function isVideo(file: File): boolean {
  return file.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(file.name);
}

function videoFrames(file: File): Promise<HTMLCanvasElement[]> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) {
        URL.revokeObjectURL(url);
        reject(new Error(`Could not read the screen recording ${file.name}.`));
        return;
      }
      const count = Math.min(MAX_FRAMES, Math.max(1, Math.ceil(video.duration / 8)));
      const times = Array.from({ length: count }, (_, i) => Math.min(video.duration - 0.05, (i + 0.5) * video.duration / count));
      const frames: HTMLCanvasElement[] = [];
      const capture = (index: number) => {
        if (index >= times.length) {
          URL.revokeObjectURL(url);
          video.removeAttribute("src");
          video.load();
          resolve(frames);
          return;
        }
        video.onseeked = () => {
          const scale = Math.min(1, 1400 / video.videoWidth);
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          const context = canvas.getContext("2d");
          if (context) {
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            frames.push(canvas);
          }
          capture(index + 1);
        };
        video.currentTime = Math.max(0, times[index]);
      };
      capture(0);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`This browser could not read ${file.name}. Try an MP4 or MOV screen recording.`));
    };
    video.src = url;
  });
}

export async function prepareCallMedia(
  files: File[],
  language: string,
  progress: (message: string) => void,
): Promise<string> {
  if (!files.length) return "";
  const screenshots = files.filter((file) => file.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(file.name));
  const recordings = files.filter(isVideo);
  const worker = await createWorker(OCR_LANGUAGE[language] ?? "eng");
  const sections: string[] = [];
  try {
    for (let i = 0; i < screenshots.length; i++) {
      progress(`Reading screenshot text (${i + 1}/${screenshots.length})…`);
      const result = await worker.recognize(screenshots[i]);
      const text = result.data.text.trim();
      if (text) sections.push(`Screenshot: ${screenshots[i].name}\n${text}`);
    }
    for (const file of recordings) {
      progress(`Reading screen recording ${file.name}…`);
      const frames = await videoFrames(file);
      const frameText: string[] = [];
      for (let i = 0; i < frames.length; i++) {
        progress(`Reading screen recording frames (${i + 1}/${frames.length})…`);
        const result = await worker.recognize(frames[i]);
        const text = result.data.text.trim();
        if (text) frameText.push(`Frame ${i + 1}: ${text}`);
      }
      if (frameText.length) sections.push(`Visible text in screen recording ${file.name}\n${frameText.join("\n")}`);

      progress(`Transcribing screen recording audio…`);
      const form = new FormData();
      form.set("file", file);
      const response = await fetch("/api/calls/media", { method: "POST", body: form });
      const data = await response.json().catch(() => ({})) as { text?: string; error?: string };
      if (!response.ok) throw new Error(data.error || `Could not transcribe ${file.name}.`);
      if (data.text?.trim()) sections.push(`Spoken audio in screen recording ${file.name}\n${data.text.trim()}`);
    }
  } finally {
    await worker.terminate();
  }
  return sections.join("\n\n").slice(0, MAX_CONTEXT_CHARS);
}
