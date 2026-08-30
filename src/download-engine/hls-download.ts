import muxjs, { type Mp4Segment, type Transmuxer } from "mux.js";
import { parseHls } from "../core/parsers/hls";
import { parseHlsMedia, type ByteRange, type HlsKey, type HlsMediaPlaylist, type HlsSegment } from "../core/parsers/hls-media";

export interface DownloadProgress {
  completedSegments: number;
  totalSegments: number;
  writtenBytes: number;
  progress: number;
}

export interface BinarySink {
  write(data: Uint8Array): Promise<void>;
}

export async function prepareHls(url: string, signal: AbortSignal): Promise<HlsMediaPlaylist> {
  let currentUrl = url;
  for (let depth = 0; depth < 3; depth += 1) {
    const text = await fetchText(currentUrl, signal);
    const master = parseHls(text, currentUrl);
    if (master.protection === "drm") throw new Error("Este manifiesto utiliza DRM.");
    if (!master.variants.length) {
      const media = parseHlsMedia(text, currentUrl);
      if (media.isLive) throw new Error("Las emisiones en directo todavía no son compatibles.");
      return media;
    }
    const best = [...master.variants].sort((a, b) => (b.bandwidth ?? 0) - (a.bandwidth ?? 0) || (b.height ?? 0) - (a.height ?? 0))[0];
    if (!best) throw new Error("No se encontró una calidad descargable.");
    currentUrl = best.url;
  }
  throw new Error("El manifiesto contiene demasiados niveles.");
}

export async function downloadHls(
  playlist: HlsMediaPlaylist,
  sink: BinarySink,
  signal: AbortSignal,
  report: (progress: DownloadProgress) => void,
  waitIfPaused: () => Promise<void> = async () => undefined,
  preserveSource = false
): Promise<void> {
  const concurrency = 4;
  const mapCache = new Map<string, Promise<Uint8Array>>();
  const keyCache = new Map<string, Promise<CryptoKey>>();
  const writtenMaps = new Set<string>();
  const transmuxer = playlist.container === "ts" && !preserveSource ? new TsToMp4Transmuxer() : null;
  let completed = 0;
  let writtenBytes = 0;

  for (let index = 0; index < playlist.segments.length; index += concurrency) {
    await waitIfPaused();
    if (signal.aborted) throw new DOMException("Cancelada", "AbortError");
    const batch = playlist.segments.slice(index, index + concurrency);
    const payloads = await Promise.all(batch.map((segment) => fetchSegment(segment, signal, keyCache)));
    for (let offset = 0; offset < batch.length; offset += 1) {
      await waitIfPaused();
      const segment = batch[offset]!;
      if (segment.map) {
        const id = resourceId(segment.map.url, segment.map.byteRange);
        if (!writtenMaps.has(id)) {
          if (segment.key && !segment.key.iv) throw new Error("Un mapa cifrado necesita un IV explícito.");
          const mapPromise = mapCache.get(id) ?? fetchBinary(segment.map.url, segment.map.byteRange, signal)
            .then((bytes) => segment.key ? decrypt(bytes, segment.key!, segment.sequence, keyCache, signal) : bytes);
          mapCache.set(id, mapPromise);
          const bytes = await mapPromise;
          await sink.write(bytes);
          writtenBytes += bytes.byteLength;
          writtenMaps.add(id);
        }
      }
      const chunks = transmuxer ? transmuxer.transform(payloads[offset]!) : [payloads[offset]!];
      for (const chunk of chunks) {
        await sink.write(chunk);
        writtenBytes += chunk.byteLength;
      }
      completed += 1;
      report({ completedSegments: completed, totalSegments: playlist.segments.length, writtenBytes, progress: completed / playlist.segments.length });
    }
  }
  transmuxer?.dispose();
}

async function fetchSegment(segment: HlsSegment, signal: AbortSignal, keys: Map<string, Promise<CryptoKey>>): Promise<Uint8Array> {
  const bytes = await fetchBinary(segment.url, segment.byteRange, signal);
  return segment.key ? decrypt(bytes, segment.key, segment.sequence, keys, signal) : bytes;
}

async function decrypt(bytes: Uint8Array, key: HlsKey, sequence: number, keys: Map<string, Promise<CryptoKey>>, signal: AbortSignal): Promise<Uint8Array> {
  let pending = keys.get(key.url);
  if (!pending) {
    pending = fetchBinary(key.url, undefined, signal)
      .then((raw) => crypto.subtle.importKey("raw", raw as BufferSource, { name: "AES-CBC" }, false, ["decrypt"]))
      .catch((error) => { keys.delete(key.url); throw error; });
    keys.set(key.url, pending);
  }
  const cryptoKey = await pending;
  const decrypted = await crypto.subtle.decrypt({ name: "AES-CBC", iv: (key.iv ?? sequenceIv(sequence)) as BufferSource }, cryptoKey, bytes as BufferSource);
  return new Uint8Array(decrypted);
}

async function fetchBinary(url: string, range: ByteRange | undefined, signal: AbortSignal): Promise<Uint8Array> {
  const headers = range ? { Range: `bytes=${range.offset}-${range.offset + range.length - 1}` } : undefined;
  return fetchWithRetry(url, headers ? { headers } : {}, signal, async (response) => {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.byteLength) throw new TypeError("El servidor devolvió un segmento vacío.");
    return range && response.status === 200 && bytes.byteLength !== range.length ? bytes.slice(range.offset, range.offset + range.length) : bytes;
  });
}

async function fetchText(url: string, signal: AbortSignal): Promise<string> {
  return fetchWithRetry(url, {}, signal, async (response) => {
    const text = await response.text();
    if (!text.trim()) throw new TypeError("El servidor devolvió un manifiesto vacío.");
    return text;
  });
}

async function fetchWithRetry<T>(url: string, init: RequestInit, signal: AbortSignal, consume: (response: Response) => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 7; attempt += 1) {
    try {
      // Keep Chrome's normal HTTP cache available. Media players frequently fetched
      // these exact manifests/segments already, and signed URLs may stop working
      // after the network changes even though their cached response is still valid.
      const response = await fetch(url, { ...init, credentials: "include", cache: "default", signal });
      // Receiving headers does not mean the segment was downloaded. Reading the
      // body can still fail with ERR_NETWORK_CHANGED when a VPN is disconnected,
      // so the complete operation must live inside the retry boundary.
      if (response.ok) return await consume(response);
      if (response.status < 500 && response.status !== 408 && response.status !== 429) throw new NonRetryableResponseError(`El servidor respondió HTTP ${response.status}.`);
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      if (signal.aborted) throw error;
      if (error instanceof NonRetryableResponseError) throw error;
      lastError = error;
    }
    if (attempt < 6) await delay(Math.min(500 * 2 ** attempt, 5_000) + Math.floor(Math.random() * 250), signal);
  }
  if (lastError instanceof TypeError) {
    throw new Error("El recurso no está disponible desde la red actual y Chrome no conserva una copia utilizable en caché.");
  }
  throw lastError instanceof Error ? lastError : new Error("La red no respondió después de varios intentos.");
}

class NonRetryableResponseError extends Error {}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new DOMException("Cancelada", "AbortError")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

function sequenceIv(sequence: number): Uint8Array {
  const iv = new Uint8Array(16);
  new DataView(iv.buffer).setUint32(12, sequence, false);
  return iv;
}

function resourceId(url: string, range?: ByteRange): string {
  return `${url}:${range?.offset ?? 0}:${range?.length ?? "all"}`;
}

class TsToMp4Transmuxer {
  private readonly instance: Transmuxer;
  private pending: Mp4Segment[] = [];
  private wroteInit = false;
  constructor() {
    this.instance = new muxjs.mp4.Transmuxer({ remux: true, keepOriginalTimestamps: false });
    this.instance.on("data", (segment) => { this.pending.push(segment); });
  }
  transform(ts: Uint8Array): Uint8Array[] {
    this.pending = [];
    this.instance.push(ts);
    this.instance.flush();
    if (!this.pending.length) throw new Error("El stream no contiene H.264/AAC compatible con MP4.");
    return this.pending.map((segment) => {
      if (this.wroteInit) return new Uint8Array(segment.data);
      this.wroteInit = true;
      const combined = new Uint8Array(segment.initSegment.byteLength + segment.data.byteLength);
      combined.set(segment.initSegment);
      combined.set(segment.data, segment.initSegment.byteLength);
      return combined;
    });
  }
  dispose(): void { this.instance.dispose?.(); }
}
