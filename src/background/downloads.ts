import type { DownloadJob, DownloadRecord, DownloadSettings } from "../shared/downloads";
import { DEFAULT_DOWNLOAD_SETTINGS, DOWNLOADS_STORAGE_KEY, DOWNLOAD_SETTINGS_KEY } from "../shared/downloads";
import type { OffscreenMessage } from "../shared/messages";

const OFFSCREEN_PATH = "offscreen/index.html";
let creatingOffscreen: Promise<void> | null = null;
let mutationQueue: Promise<unknown> = Promise.resolve();

export async function startHlsDownload(job: DownloadJob): Promise<DownloadRecord> {
  const record: DownloadRecord = {
    ...job, status: "queued", progress: 0, completedSegments: 0, totalSegments: 0,
    writtenBytes: 0, updatedAt: Date.now()
  };
  await mutateRecords((records) => [record, ...records.filter((item) => item.id !== job.id)].slice(0, 30));
  await installAccessRule(job);
  await ensureOffscreen();
  try {
    await chrome.runtime.sendMessage({ target: "offscreen", type: "start-download", job });
  } catch (error) {
    await removeAccessRule(job.id);
    throw error;
  }
  return record;
}

export async function startDirectDownload(job: DownloadJob, filename?: string): Promise<DownloadRecord> {
  const record: DownloadRecord = {
    ...job, status: "queued", progress: 0, completedSegments: 0, totalSegments: 0,
    writtenBytes: 0, updatedAt: Date.now(), ...(filename ? { outputFilename: filename } : {})
  };
  await mutateRecords((records) => [record, ...records.filter((item) => item.id !== job.id)].slice(0, 30));
  await installAccessRule(job);
  try {
    const settings = await getDownloadSettings();
    const targetFilename = filename ? withDownloadSubfolder(filename, settings.subfolder) : undefined;
    const downloadId = await chrome.downloads.download({
      url: job.url, ...(targetFilename ? { filename: targetFilename } : {}), saveAs: settings.askWhereToSave, conflictAction: "uniquify"
    });
    await chrome.storage.local.set({ [`browser-download:${downloadId}`]: job.id });
    await patchRecord(job.id, { status: "downloading", browserDownloadId: downloadId });
    return { ...record, status: "downloading", browserDownloadId: downloadId };
  } catch (error) {
    await removeAccessRule(job.id);
    await patchRecord(job.id, { status: "error", error: error instanceof Error ? error.message : "Chrome rechazó la descarga" });
    throw error;
  }
}

export async function cancelHlsDownload(jobId: string): Promise<void> {
  const record = (await getDownloads()).find((item) => item.id === jobId);
  if (record?.browserDownloadId !== undefined) {
    await chrome.downloads.cancel(record.browserDownloadId);
    await removeAccessRule(jobId);
    return;
  }
  await ensureOffscreen();
  await chrome.runtime.sendMessage({ target: "offscreen", type: "cancel-download", jobId });
  await removeAccessRule(jobId);
}

export async function pauseDownload(jobId: string): Promise<void> {
  const record = (await getDownloads()).find((item) => item.id === jobId);
  if (!record) return;
  if (record.browserDownloadId !== undefined) await chrome.downloads.pause(record.browserDownloadId);
  else { await ensureOffscreen(); await chrome.runtime.sendMessage({ target: "offscreen", type: "pause-download", jobId }); }
  await patchRecord(jobId, { status: "paused" });
}

export async function resumeDownload(jobId: string): Promise<void> {
  const record = (await getDownloads()).find((item) => item.id === jobId);
  if (!record) return;
  if (record.browserDownloadId !== undefined) await chrome.downloads.resume(record.browserDownloadId);
  else { await ensureOffscreen(); await chrome.runtime.sendMessage({ target: "offscreen", type: "resume-download", jobId }); }
  await patchRecord(jobId, { status: "downloading" });
}

export async function removeDownload(jobId: string): Promise<void> {
  const record = (await getDownloads()).find((item) => item.id === jobId);
  if (record && ["queued", "preparing", "downloading", "paused", "finalizing", "saving"].includes(record.status)) await cancelHlsDownload(jobId).catch(() => undefined);
  await removeAccessRule(jobId);
  await chrome.runtime.sendMessage({ target: "offscreen", type: "release-download", jobId }).catch(() => undefined);
  await mutateRecords((records) => records.filter((item) => item.id !== jobId));
}

export async function getDownloads(): Promise<DownloadRecord[]> {
  const stored = await chrome.storage.local.get(DOWNLOADS_STORAGE_KEY);
  return (stored[DOWNLOADS_STORAGE_KEY] as DownloadRecord[] | undefined) ?? [];
}

export async function getDownloadSettings(): Promise<DownloadSettings> {
  const stored = await chrome.storage.local.get(DOWNLOAD_SETTINGS_KEY);
  return { ...DEFAULT_DOWNLOAD_SETTINGS, ...(stored[DOWNLOAD_SETTINGS_KEY] as Partial<DownloadSettings> | undefined) };
}

export async function setDownloadSettings(settings: DownloadSettings): Promise<void> {
  await chrome.storage.local.set({
    [DOWNLOAD_SETTINGS_KEY]: {
      askWhereToSave: Boolean(settings.askWhereToSave),
      subfolder: sanitizeSubfolder(settings.subfolder),
      iconStyle: settings.iconStyle === "graphite" ? "graphite" : "glass"
    } satisfies DownloadSettings
  });
}

export function handleOffscreenMessage(rawMessage: unknown): boolean {
  if (!rawMessage || typeof rawMessage !== "object" || !("target" in rawMessage)) return false;
  const message = rawMessage as OffscreenMessage;
  if (message.target !== "background") return false;
  if (message.type === "download-progress") {
    void patchRecord(message.jobId, message.patch);
    if (message.patch.status === "error" || message.patch.status === "cancelled") void removeAccessRule(message.jobId);
    return true;
  }
  if (message.type === "download-ready") {
    void removeAccessRule(message.jobId);
    void saveCompletedFile(message.jobId, message.objectUrl, message.filename);
    return true;
  }
  return false;
}

chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state?.current === "complete" || delta.state?.current === "interrupted") {
    void finishBrowserDownload(delta.id, delta.state.current);
    return;
  }
});

async function saveCompletedFile(jobId: string, objectUrl: string, filename: string): Promise<void> {
  try {
    const settings = await getDownloadSettings();
    const downloadId = await chrome.downloads.download({
      url: objectUrl, filename: withDownloadSubfolder(filename, settings.subfolder), saveAs: settings.askWhereToSave, conflictAction: "uniquify"
    });
    await chrome.storage.local.set({ [`browser-download:${downloadId}`]: jobId });
    await patchRecord(jobId, { status: "saving", progress: 1, outputFilename: filename, browserDownloadId: downloadId });
  } catch (error) {
    await patchRecord(jobId, { status: "error", error: error instanceof Error ? error.message : "No se pudo guardar el MP4" });
    await chrome.runtime.sendMessage({ target: "offscreen", type: "release-download", jobId }).catch(() => undefined);
  }
}

function withDownloadSubfolder(filename: string, subfolder: string): string {
  const folder = sanitizeSubfolder(subfolder);
  return folder ? `${folder}/${filename.replace(/^[/\\]+/, "")}` : filename;
}

function sanitizeSubfolder(value: string | undefined): string {
  return (value ?? "")
    .replace(/\\/g, "/")
    .split("/")
    .map((part) => part.trim().replace(/[<>:"|?*\u0000-\u001f]/g, ""))
    .filter((part) => part && part !== "." && part !== "..")
    .join("/");
}

async function finishBrowserDownload(downloadId: number, state: "complete" | "interrupted"): Promise<void> {
  const key = `browser-download:${downloadId}`;
  const stored = await chrome.storage.local.get(key);
  const jobId = stored[key] as string | undefined;
  if (!jobId) return;
  await removeAccessRule(jobId);
  await chrome.storage.local.remove(key);
  if (state === "complete") await mutateRecords((records) => records.filter((record) => record.id !== jobId));
  else await patchRecord(jobId, { status: "error", error: "Chrome interrumpió el guardado del archivo" });
  await chrome.runtime.sendMessage({ target: "offscreen", type: "release-download", jobId }).catch(() => undefined);
}

async function installAccessRule(job: DownloadJob): Promise<void> {
  if (!chrome.declarativeNetRequest) return;
  const headers: chrome.declarativeNetRequest.ModifyHeaderInfo[] = [];
  if (job.access?.referrer) headers.push({ header: "referer", operation: chrome.declarativeNetRequest.HeaderOperation.SET, value: job.access.referrer });
  if (job.access?.origin) headers.push({ header: "origin", operation: chrome.declarativeNetRequest.HeaderOperation.SET, value: job.access.origin });
  if (!headers.length) return;
  const origin = new URL(job.url).origin;
  const id = accessRuleId(job.id);
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [id],
    addRules: [{
      id,
      priority: 10,
      action: { type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS, requestHeaders: headers },
      condition: {
        urlFilter: `|${origin}/`,
        resourceTypes: [
          chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
          chrome.declarativeNetRequest.ResourceType.MEDIA,
          chrome.declarativeNetRequest.ResourceType.OTHER
        ]
      }
    }]
  });
}

async function removeAccessRule(jobId: string): Promise<void> {
  if (!chrome.declarativeNetRequest) return;
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [accessRuleId(jobId)] }).catch(() => undefined);
}

function accessRuleId(jobId: string): number {
  let hash = 2166136261;
  for (const character of jobId) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return 100_000 + ((hash >>> 0) % 900_000_000);
}

async function patchRecord(jobId: string, patch: Partial<DownloadRecord>): Promise<void> {
  await mutateRecords((records) => records.map((record) => record.id === jobId ? { ...record, ...patch, updatedAt: Date.now() } : record));
}

async function mutateRecords(mutate: (records: DownloadRecord[]) => DownloadRecord[]): Promise<void> {
  mutationQueue = mutationQueue.then(async () => {
    const records = await getDownloads();
    await chrome.storage.local.set({ [DOWNLOADS_STORAGE_KEY]: mutate(records) });
  });
  await mutationQueue;
}

async function ensureOffscreen(): Promise<void> {
  const url = chrome.runtime.getURL(OFFSCREEN_PATH);
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [url] });
  if (!contexts.length && !creatingOffscreen) {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: OFFSCREEN_PATH,
      reasons: ["BLOBS"],
      justification: "Descargar, convertir y preparar vídeos HLS sin abrir pestañas visibles."
    }).finally(() => { creatingOffscreen = null; });
  }
  if (creatingOffscreen) await creatingOffscreen;
  await waitForOffscreen();
}

async function waitForOffscreen(): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await chrome.runtime.sendMessage({ target: "offscreen", type: "ping" }).catch(() => null) as { ready?: boolean } | null;
    if (response?.ready) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("El motor de descargas no pudo conectarse. Recarga la extensión e inténtalo de nuevo.");
}
