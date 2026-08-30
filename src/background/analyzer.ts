import { parseDash } from "../core/parsers/dash";
import { parseHls } from "../core/parsers/hls";
import type { StreamCandidate } from "../core/models";
import { mutateSnapshot } from "./store";
import { updateAction } from "./icon";

const MAX_MANIFEST_BYTES = 2_000_000;

export async function analyzeManifest(candidate: StreamCandidate): Promise<void> {
  try {
    const response = await fetch(candidate.url, { credentials: "include", cache: "default" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const length = Number(response.headers.get("content-length"));
    if (length && length > MAX_MANIFEST_BYTES) throw new Error("Manifiesto demasiado grande");
    const text = (await response.text()).slice(0, MAX_MANIFEST_BYTES);
    const analysis = candidate.kind === "hls" ? parseHls(text, candidate.url) : parseDash(text, candidate.url);
    const snapshot = await mutateSnapshot(candidate.tabId, (current) => {
      const stream = current.streams.find((item) => item.id === candidate.id);
      if (!stream) return;
      stream.variants = analysis.variants;
      stream.protection = analysis.protection;
      stream.analyzing = false;
      delete stream.analysisError;
    });
    await updateAction(candidate.tabId, snapshot);
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo analizar";
    const snapshot = await mutateSnapshot(candidate.tabId, (current) => {
      const stream = current.streams.find((item) => item.id === candidate.id);
      if (!stream) return;
      stream.analyzing = false;
      stream.analysisError = message;
    });
    await updateAction(candidate.tabId, snapshot);
  }
}
