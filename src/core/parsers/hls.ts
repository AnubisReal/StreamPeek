import type { Protection, StreamVariant } from "../models";
import { resolveStreamUrl, shortId } from "../url";

export interface HlsAnalysis {
  variants: StreamVariant[];
  protection: Protection;
  isMaster: boolean;
}

function attributes(line: string): Record<string, string> {
  const result: Record<string, string> = {};
  const value = line.slice(line.indexOf(":") + 1);
  for (const match of value.matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) {
    const key = match[1];
    const raw = match[2];
    if (key && raw !== undefined) result[key] = raw.replace(/^"|"$/g, "");
  }
  return result;
}

export function parseHls(text: string, manifestUrl: string): HlsAnalysis {
  if (!text.trimStart().startsWith("#EXTM3U")) throw new Error("El recurso no es una playlist HLS válida.");

  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const variants: StreamVariant[] = [];
  let protection: Protection = "none";

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (line.startsWith("#EXT-X-KEY")) {
      const key = attributes(line);
      if (key.METHOD && key.METHOD !== "NONE") protection = key.KEYFORMAT && key.KEYFORMAT !== "identity" ? "drm" : "encrypted";
    }
    if (!line.startsWith("#EXT-X-STREAM-INF")) continue;

    const info = attributes(line);
    const relativeUrl = lines.slice(index + 1).find((candidate) => !candidate.startsWith("#"));
    if (!relativeUrl) continue;
    const url = resolveStreamUrl(relativeUrl, manifestUrl);
    const resolution = info.RESOLUTION?.match(/^(\d+)x(\d+)$/);
    const width = resolution?.[1] ? Number(resolution[1]) : undefined;
    const height = resolution?.[2] ? Number(resolution[2]) : undefined;
    const bandwidth = Number(info["AVERAGE-BANDWIDTH"] ?? info.BANDWIDTH) || undefined;
    const label = height ? `${height}p` : bandwidth ? `${(bandwidth / 1_000_000).toFixed(1)} Mbps` : `Variante ${variants.length + 1}`;
    variants.push({
      id: shortId(url), url, label,
      ...(width ? { width } : {}), ...(height ? { height } : {}), ...(bandwidth ? { bandwidth } : {}),
      ...(info["FRAME-RATE"] ? { frameRate: Number(info["FRAME-RATE"]) } : {}),
      ...(info.CODECS ? { codecs: info.CODECS } : {}),
      ...(info.AUDIO ? { audioGroup: info.AUDIO } : {})
    });
  }

  return { variants, protection, isMaster: variants.length > 0 };
}
