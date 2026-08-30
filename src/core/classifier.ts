import type { StreamKind } from "./models";

export interface Classification {
  kind: StreamKind;
  confidence: number;
  mimeType?: string;
}

const segmentExtension = /\.(?:ts|m4s|cmfv|cmfa)(?:$|[?#])/i;

export function isMediaSegment(url: string, mimeType?: string): boolean {
  return segmentExtension.test(url) || mimeType?.toLowerCase().startsWith("video/mp2t") === true;
}

const extensionRules: Array<[RegExp, StreamKind, number]> = [
  [/\.m3u8?(?:$|[?#])/i, "hls", 1],
  [/\.mpd(?:$|[?#])/i, "dash", 1],
  [/\.(?:mp4|webm|m4v|mov)(?:$|[?#])/i, "direct", 0.94],
  [/\.(?:mp3|m4a|aac|flac|ogg|opus)(?:$|[?#])/i, "audio", 0.9],
  [/\.(?:vtt|srt|ttml)(?:$|[?#])/i, "subtitle", 0.88]
];

export function classifyRequest(url: string, responseHeaders?: chrome.webRequest.HttpHeader[]): Classification {
  const contentType = responseHeaders
    ?.find((header) => header.name.toLowerCase() === "content-type")
    ?.value?.split(";", 1)[0]
    ?.trim()
    .toLowerCase();

  // Los fragmentos prueban que existe un stream, pero nunca deben presentarse
  // como vídeos independientes: un HLS/DASH puede solicitar miles de ellos.
  if (isMediaSegment(url, contentType)) return { kind: "unknown", confidence: 0, ...(contentType ? { mimeType: contentType } : {}) };

  if (contentType) {
    if (/mpegurl|vnd\.apple\.mpegurl/.test(contentType)) return { kind: "hls", confidence: 1, mimeType: contentType };
    if (/dash\+xml/.test(contentType)) return { kind: "dash", confidence: 1, mimeType: contentType };
    if (contentType.startsWith("video/")) return { kind: "direct", confidence: 0.98, mimeType: contentType };
    if (contentType.startsWith("audio/")) return { kind: "audio", confidence: 0.96, mimeType: contentType };
    if (/vtt|ttml|subrip/.test(contentType)) return { kind: "subtitle", confidence: 0.93, mimeType: contentType };
  }

  for (const [pattern, kind, confidence] of extensionRules) {
    if (pattern.test(url)) return { kind, confidence, ...(contentType ? { mimeType: contentType } : {}) };
  }

  if (/\/(?:manifest|playlist|master)(?:[/?#]|$)/i.test(url)) return { kind: "unknown", confidence: 0.48 };
  return { kind: "unknown", confidence: 0 };
}
