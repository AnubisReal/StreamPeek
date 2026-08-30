import { resolveStreamUrl } from "../url";

export interface ByteRange {
  length: number;
  offset: number;
}

export interface HlsKey {
  method: "AES-128";
  url: string;
  iv?: Uint8Array;
}

export interface HlsMap {
  url: string;
  byteRange?: ByteRange;
}

export interface HlsSegment {
  url: string;
  duration: number;
  sequence: number;
  byteRange?: ByteRange;
  map?: HlsMap;
  key?: HlsKey;
}

export interface HlsMediaPlaylist {
  segments: HlsSegment[];
  isLive: boolean;
  totalDuration: number;
  mediaSequence: number;
  container: "ts" | "fmp4";
}

export function parseHlsMedia(text: string, playlistUrl: string): HlsMediaPlaylist {
  if (!text.trimStart().startsWith("#EXTM3U")) throw new Error("La respuesta no es una playlist HLS válida.");
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const mediaSequenceLine = lines.find((line) => line.startsWith("#EXT-X-MEDIA-SEQUENCE:"));
  const mediaSequence = Number(mediaSequenceLine?.split(":", 2)[1]) || 0;
  let nextSequence = mediaSequence;
  let duration = 0;
  let currentMap: HlsMap | undefined;
  let currentKey: HlsKey | undefined;
  let pendingRange: ByteRange | undefined;
  let nextRangeOffset = 0;
  const segments: HlsSegment[] = [];

  for (const line of lines) {
    if (line.startsWith("#EXTINF:")) {
      duration = Number(line.slice(8).split(",", 1)[0]) || 0;
      continue;
    }
    if (line.startsWith("#EXT-X-BYTERANGE:")) {
      pendingRange = parseByteRange(line.slice(17), nextRangeOffset);
      nextRangeOffset = pendingRange.offset + pendingRange.length;
      continue;
    }
    if (line.startsWith("#EXT-X-MAP:")) {
      const info = parseAttributes(line);
      if (!info.URI) throw new Error("EXT-X-MAP no contiene URI.");
      currentMap = {
        url: resolveStreamUrl(info.URI, playlistUrl),
        ...(info.BYTERANGE ? { byteRange: parseByteRange(info.BYTERANGE, 0) } : {})
      };
      continue;
    }
    if (line.startsWith("#EXT-X-KEY:")) {
      const info = parseAttributes(line);
      if (!info.METHOD || info.METHOD === "NONE") {
        currentKey = undefined;
        continue;
      }
      if (info.METHOD !== "AES-128" || !info.URI) {
        throw new Error(`Cifrado no compatible o protegido: ${info.METHOD}`);
      }
      if (info.KEYFORMAT && info.KEYFORMAT !== "identity") throw new Error("Contenido protegido con DRM.");
      currentKey = {
        method: "AES-128",
        url: resolveStreamUrl(info.URI, playlistUrl),
        ...(info.IV ? { iv: parseIv(info.IV) } : {})
      };
      continue;
    }
    if (line.startsWith("#")) continue;

    const segment: HlsSegment = {
      url: resolveStreamUrl(line, playlistUrl),
      duration,
      sequence: nextSequence,
      ...(pendingRange ? { byteRange: pendingRange } : {}),
      ...(currentMap ? { map: currentMap } : {}),
      ...(currentKey ? { key: currentKey } : {})
    };
    segments.push(segment);
    nextSequence += 1;
    duration = 0;
    pendingRange = undefined;
    if (!line.includes(".m4s") && !currentMap) nextRangeOffset = 0;
  }

  if (!segments.length) throw new Error("La playlist no contiene segmentos descargables.");
  return {
    segments,
    isLive: !lines.includes("#EXT-X-ENDLIST"),
    totalDuration: segments.reduce((sum, segment) => sum + segment.duration, 0),
    mediaSequence,
    container: segments.some((segment) => segment.map || /\.m4s(?:$|[?#])/i.test(segment.url)) ? "fmp4" : "ts"
  };
}

function parseAttributes(line: string): Record<string, string> {
  const result: Record<string, string> = {};
  const value = line.slice(line.indexOf(":") + 1);
  for (const match of value.matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) {
    const key = match[1];
    const raw = match[2];
    if (key && raw !== undefined) result[key] = raw.replace(/^"|"$/g, "");
  }
  return result;
}

function parseByteRange(value: string, fallbackOffset: number): ByteRange {
  const [lengthRaw, offsetRaw] = value.replace(/^"|"$/g, "").split("@", 2);
  const length = Number(lengthRaw);
  const offset = offsetRaw === undefined ? fallbackOffset : Number(offsetRaw);
  if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(offset) || offset < 0) throw new Error("Rango HLS no válido.");
  return { length, offset };
}

function parseIv(value: string): Uint8Array {
  const hex = value.replace(/^0x/i, "").padStart(32, "0");
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error("IV AES-128 no válido.");
  return Uint8Array.from(hex.match(/.{2}/g)!.map((byte) => Number.parseInt(byte, 16)));
}
