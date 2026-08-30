import type { StreamCandidate, TabSnapshot } from "../core/models";
import { isMediaSegment } from "../core/classifier";
import { stableUrlKey } from "../core/url";

const STORAGE_PREFIX = "tab:";
const memory = new Map<number, TabSnapshot>();

export async function getSnapshot(tabId: number): Promise<TabSnapshot | null> {
  const cached = memory.get(tabId);
  if (cached) return cached;
  const key = `${STORAGE_PREFIX}${tabId}`;
  const stored = await chrome.storage.local.get(key);
  const snapshot = stored[key] as TabSnapshot | undefined;
  if (snapshot) {
    snapshot.streams = snapshot.streams.filter((stream) => !isMediaSegment(stream.url, stream.mimeType));
    memory.set(tabId, snapshot);
  }
  return snapshot ?? null;
}

export async function upsertStream(candidate: StreamCandidate): Promise<TabSnapshot> {
  const current = await getSnapshot(candidate.tabId) ?? {
    tabId: candidate.tabId,
    pageUrl: candidate.pageUrl,
    pageTitle: candidate.pageTitle,
    updatedAt: Date.now(),
    streams: []
  };
  const key = stableUrlKey(candidate.url);
  const existingIndex = current.streams.findIndex((stream) => stableUrlKey(stream.url) === key);
  if (existingIndex >= 0) {
    const existing = current.streams[existingIndex]!;
    current.streams[existingIndex] = {
      ...existing,
      ...candidate,
      detectedAt: existing.detectedAt,
      occurrences: existing.occurrences + 1,
      variants: candidate.variants.length ? candidate.variants : existing.variants
    };
  } else {
    current.streams.push(candidate);
  }
  current.pageUrl = candidate.pageUrl || current.pageUrl;
  current.pageTitle = candidate.pageTitle || current.pageTitle;
  current.updatedAt = Date.now();
  current.streams.sort((a, b) => b.confidence - a.confidence || b.lastSeenAt - a.lastSeenAt);
  await save(current);
  return current;
}

export async function mutateSnapshot(tabId: number, mutate: (snapshot: TabSnapshot) => void): Promise<TabSnapshot | null> {
  const snapshot = await getSnapshot(tabId);
  if (!snapshot) return null;
  mutate(snapshot);
  snapshot.updatedAt = Date.now();
  await save(snapshot);
  return snapshot;
}

export async function clearTab(tabId: number): Promise<void> {
  memory.delete(tabId);
  await chrome.storage.local.remove(`${STORAGE_PREFIX}${tabId}`);
}

async function save(snapshot: TabSnapshot): Promise<void> {
  memory.set(snapshot.tabId, snapshot);
  await chrome.storage.local.set({ [`${STORAGE_PREFIX}${snapshot.tabId}`]: snapshot });
}
