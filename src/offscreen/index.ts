import { downloadHls, prepareHls } from "../download-engine/hls-download";
import { finalizeMp4 } from "../download-engine/mp4-finalizer";
import { createProgressiveMp4Muxer, type ProgressiveMp4Muxer } from "../download-engine/progressive-mp4";
import type { DownloadJob, DownloadRecord } from "../shared/downloads";

interface DownloadControl { controller: AbortController; paused: boolean; resume: (() => void) | undefined; }
const controls = new Map<string, DownloadControl>();
const objectUrls = new Map<string, string>();

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const command = message as { target?: string; type?: string; job?: DownloadJob; jobId?: string };
  if (command.target !== "offscreen") return false;
  if (command.type === "ping") { sendResponse({ ready: true }); return false; }
  if (command.type === "start-download" && command.job) void run(command.job);
  if (command.type === "cancel-download" && command.jobId) controls.get(command.jobId)?.controller.abort();
  if (command.type === "pause-download" && command.jobId) pause(command.jobId);
  if (command.type === "resume-download" && command.jobId) resume(command.jobId);
  if (command.type === "release-download" && command.jobId) void release(command.jobId);
  return false;
});

async function run(job: DownloadJob): Promise<void> {
  if (controls.has(job.id)) return;
  const controller = new AbortController();
  const control: DownloadControl = { controller, paused: false, resume: undefined };
  controls.set(job.id, control);
  let sourceHandle: FileSystemFileHandle | null = null;
  let writable: FileSystemWritableFileStream | null = null;
  let progressive: ProgressiveMp4Muxer | null = null;
  try {
    update(job.id, { status: "preparing" });
    const playlist = await prepareHls(job.url, controller.signal);
    const root = await navigator.storage.getDirectory();
    sourceHandle = await root.getFileHandle(`${job.id}-source.bin`, { create: true });
    writable = await sourceHandle.createWritable();
    const finalHandle = await root.getFileHandle(`${job.id}-final.mp4`, { create: true });
    const emptyFinal = await finalHandle.createWritable();
    await emptyFinal.truncate(0);
    await emptyFinal.close();
    progressive = await createProgressiveMp4Muxer(finalHandle, controller.signal);
    let progressiveFailure: Error | null = null;
    update(job.id, { status: "downloading", totalSegments: playlist.segments.length });
    let lastUpdate = 0;
    await downloadHls(playlist, { write: async (data) => {
      await writable!.write(toArrayBuffer(data));
      if (!progressiveFailure) {
        try { await progressive!.sink.write(data); }
        catch (error) { progressiveFailure = error instanceof Error ? error : new Error("Falló el muxer progresivo."); }
      }
    } }, controller.signal, (progress) => {
      const now = performance.now();
      if (now - lastUpdate > 180 || progress.completedSegments === progress.totalSegments) {
        lastUpdate = now;
        update(job.id, { status: "downloading", ...progress });
      }
    }, () => waitIfPaused(control));
    await writable.close();
    writable = null;
    update(job.id, { status: "finalizing", progress: 1 });
    if (!progressiveFailure) {
      try { await progressive.finish(); }
      catch (error) { progressiveFailure = error instanceof Error ? error : new Error("No se pudo cerrar el MP4 progresivo."); }
    } else progressive.abort(progressiveFailure);
    if (progressiveFailure) {
      const resetFinal = await finalHandle.createWritable();
      await resetFinal.truncate(0);
      await resetFinal.close();
      await finalizeMp4(await sourceHandle.getFile(), finalHandle);
    }
    await root.removeEntry(`${job.id}-source.bin`).catch(() => undefined);
    const file = await finalHandle.getFile();
    const objectUrl = URL.createObjectURL(file);
    objectUrls.set(job.id, objectUrl);
    update(job.id, { status: "saving", progress: 1 });
    await chrome.runtime.sendMessage({ target: "background", type: "download-ready", jobId: job.id, objectUrl, filename: outputFilename(job) });
  } catch (error) {
    progressive?.abort(error instanceof Error ? error : undefined);
    if (writable) await writable.abort().catch(() => undefined);
    update(job.id, {
      status: controller.signal.aborted ? "cancelled" : "error",
      error: controller.signal.aborted ? "Descarga cancelada" : error instanceof Error ? error.message : "No se pudo descargar"
    });
    if (sourceHandle) {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(`${job.id}-source.bin`).catch(() => undefined);
      await root.removeEntry(`${job.id}-final.mp4`).catch(() => undefined);
    }
  } finally {
    controls.delete(job.id);
  }
}

function pause(jobId: string): void {
  const control = controls.get(jobId);
  if (!control || control.paused) return;
  control.paused = true;
  update(jobId, { status: "paused" });
}

function resume(jobId: string): void {
  const control = controls.get(jobId);
  if (!control || !control.paused) return;
  control.paused = false;
  control.resume?.();
  control.resume = undefined;
  update(jobId, { status: "downloading" });
}

function waitIfPaused(control: DownloadControl): Promise<void> {
  if (!control.paused) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException("Cancelada", "AbortError"));
    control.controller.signal.addEventListener("abort", abort, { once: true });
    control.resume = () => { control.controller.signal.removeEventListener("abort", abort); resolve(); };
  });
}

function update(jobId: string, patch: Partial<DownloadRecord>): void {
  void chrome.runtime.sendMessage({ target: "background", type: "download-progress", jobId, patch });
}

async function release(jobId: string): Promise<void> {
  const objectUrl = objectUrls.get(jobId);
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrls.delete(jobId);
  const root = await navigator.storage.getDirectory();
  await root.removeEntry(`${jobId}.mp4`).catch(() => undefined);
  await root.removeEntry(`${jobId}-source.bin`).catch(() => undefined);
  await root.removeEntry(`${jobId}-final.mp4`).catch(() => undefined);
}

function outputFilename(job: DownloadJob): string {
  const title = safeFilename(job.title);
  const quality = job.label !== "Auto" ? ` - ${safeFilename(job.label)}` : "";
  return `${title}${quality}.mp4`;
}

function safeFilename(value: string): string {
  return value.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 140) || "video";
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer;
}
