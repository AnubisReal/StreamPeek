import { classifyRequest } from "../core/classifier";
import type { StreamCandidate } from "../core/models";
import { shortId, signedUrlInfo, stableUrlKey } from "../core/url";
import type { ActiveTabResponse, ExtensionMessage, MediaPlaybackEvent, OffscreenMessage } from "../shared/messages";
import { analyzeManifest } from "./analyzer";
import { applySavedIcon, updateAction } from "./icon";
import { clearTab, getSnapshot, mutateSnapshot, upsertStream } from "./store";
import { cancelHlsDownload, getDownloads, getDownloadSettings, handleOffscreenMessage, pauseDownload, removeDownload, resumeDownload, setDownloadSettings, startDirectDownload, startHlsDownload } from "./downloads";

interface PendingRequestContext {
  initiator?: string;
  referrer?: string;
  origin?: string;
}

const requestContexts = new Map<string, PendingRequestContext>();

chrome.runtime.onStartup.addListener(() => { void applySavedIcon(); });
chrome.runtime.onInstalled.addListener(() => { void applySavedIcon(); });

chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0) return undefined;
    const header = (name: string) => details.requestHeaders?.find((item) => item.name.toLowerCase() === name)?.value;
    const referrer = header("referer");
    const origin = header("origin");
    requestContexts.set(details.requestId, {
      ...(details.initiator ? { initiator: details.initiator } : {}),
      ...(referrer ? { referrer } : {}),
      ...(origin ? { origin } : {})
    });
    return undefined;
  },
  { urls: ["http://*/*", "https://*/*"] },
  ["requestHeaders", "extraHeaders"]
);

chrome.webRequest.onHeadersReceived.addListener(
  (details) => { void handleResponse(details); return undefined; },
  { urls: ["http://*/*", "https://*/*"] },
  ["responseHeaders"]
);

chrome.tabs.onRemoved.addListener((tabId) => { void clearTab(tabId); });
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") void clearTab(tabId).then(() => updateAction(tabId, null));
});

chrome.runtime.onMessage.addListener((rawMessage: unknown, sender, sendResponse) => {
  if (handleOffscreenMessage(rawMessage as OffscreenMessage)) return false;
  const message = rawMessage as ExtensionMessage;
  if (message.type === "media-event" && sender.tab?.id !== undefined) {
    void handlePlayback(sender.tab.id, message.payload);
    return false;
  }
  if (message.type === "get-active-tab") {
    void activeTabSnapshot().then((snapshot) => sendResponse({ snapshot } satisfies ActiveTabResponse));
    return true;
  }
  if (message.type === "clear-active-tab") {
    void activeTabId().then(async (tabId) => {
      if (tabId !== null) {
        await clearTab(tabId);
        await updateAction(tabId, null);
      }
      sendResponse({ snapshot: null } satisfies ActiveTabResponse);
    });
    return true;
  }
  if (message.type === "download-direct") {
    void startDirectDownload(message.job, message.filename).then((record) => sendResponse({ ok: true, record }))
      .catch((error: unknown) => sendResponse({ ok: false, error: error instanceof Error ? error.message : "No se pudo descargar" }));
    return true;
  }
  if (message.type === "start-hls-download" && __BROWSER_TARGET__ === "safari") {
    sendResponse({ ok: false, error: "La descarga HLS todavía requiere Chrome; Safari admite detección y fuentes directas en esta versión." });
    return false;
  }
  if (message.type === "start-hls-download") {
    void startHlsDownload(message.job).then((record) => sendResponse({ ok: true, record }))
      .catch((error: unknown) => sendResponse({ ok: false, error: error instanceof Error ? error.message : "No se pudo iniciar" }));
    return true;
  }
  if (message.type === "cancel-download") {
    void cancelHlsDownload(message.jobId).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message.type === "pause-download") {
    void pauseDownload(message.jobId).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message.type === "resume-download") {
    void resumeDownload(message.jobId).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message.type === "remove-download") {
    void removeDownload(message.jobId).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message.type === "get-downloads") {
    void getDownloads().then((records) => sendResponse({ records }));
    return true;
  }
  if (message.type === "get-download-settings") {
    void getDownloadSettings().then((settings) => sendResponse({ settings }));
    return true;
  }
  if (message.type === "set-download-settings") {
    void setDownloadSettings(message.settings)
      .then(() => applySavedIcon().catch(() => undefined))
      .then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

async function handleResponse(details: chrome.webRequest.OnHeadersReceivedDetails): Promise<void> {
  if (details.tabId < 0 || details.statusCode >= 400) return;
  const pendingContext = requestContexts.get(details.requestId);
  requestContexts.delete(details.requestId);
  const classification = classifyRequest(details.url, details.responseHeaders);
  if (classification.confidence < 0.7) return;
  const tab = await chrome.tabs.get(details.tabId).catch(() => null);
  const now = Date.now();
  const signed = signedUrlInfo(details.url);
  const candidate: StreamCandidate = {
    id: shortId(stableUrlKey(details.url)),
    tabId: details.tabId,
    pageUrl: tab?.url ?? details.initiator ?? "",
    pageTitle: tab?.title ?? "Vídeo detectado",
    url: details.url,
    kind: classification.kind,
    confidence: classification.confidence,
    ...(classification.mimeType ? { mimeType: classification.mimeType } : {}),
    statusCode: details.statusCode,
    detectedAt: now,
    lastSeenAt: now,
    occurrences: 1,
    protection: "unknown",
    variants: [],
    analyzing: classification.kind === "hls" || classification.kind === "dash",
    access: {
      ...(pendingContext?.initiator ? { initiator: pendingContext.initiator } : {}),
      ...(pendingContext?.referrer ? { referrer: pendingContext.referrer } : {}),
      ...(pendingContext?.origin ? { origin: pendingContext.origin } : {}),
      signed: signed.signed,
      ...(signed.expiresAt ? { expiresAt: signed.expiresAt } : {})
    }
  };
  const snapshot = await upsertStream(candidate);
  await updateAction(details.tabId, snapshot);
  if (candidate.analyzing) void analyzeManifest(candidate);
}

async function handlePlayback(tabId: number, event: MediaPlaybackEvent): Promise<void> {
  const snapshot = await mutateSnapshot(tabId, (current) => {
    const normalizedSrc = stableUrlKey(event.currentSrc);
    const match = current.streams.find((stream) => stableUrlKey(stream.url) === normalizedSrc)
      ?? current.streams.find((stream) => stream.kind === "hls" || stream.kind === "dash" || stream.kind === "direct");
    if (!match) return;
    match.pageTitle = event.title || match.pageTitle;
    match.playback = {
      active: event.event === "play" ? true : event.event === "pause" || event.event === "ended" ? false : match.playback?.active ?? false,
      duration: event.duration,
      width: event.width,
      height: event.height
    };
    if (event.event === "play") match.confidence = Math.max(match.confidence, 0.99);
  });
  await updateAction(tabId, snapshot);
}

async function activeTabId(): Promise<number | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? null;
}

async function activeTabSnapshot() {
  const tabId = await activeTabId();
  return tabId === null ? null : getSnapshot(tabId);
}
