import type { StreamCandidate, StreamVariant, TabSnapshot } from "../core/models";
import { isMediaSegment } from "../core/classifier";
import { signedUrlInfo, stableUrlKey } from "../core/url";
import type { ActiveTabResponse, ExtensionMessage } from "../shared/messages";
import type { DownloadJob } from "../shared/downloads";
import type { DownloadRecord, DownloadSettings } from "../shared/downloads";
import { DEFAULT_DOWNLOAD_SETTINGS, DOWNLOADS_STORAGE_KEY } from "../shared/downloads";

const emptyState = element<HTMLElement>("empty-state");
const results = element<HTMLElement>("results");
const streamList = element<HTMLElement>("stream-list");
const streamCount = element<HTMLElement>("stream-count");
const statusCopy = element<HTMLElement>("status-copy");
const pageTitle = element<HTMLElement>("page-title");
const liveIndicator = element<HTMLElement>("live-indicator");
const template = element<HTMLTemplateElement>("stream-template");
const secondarySources = element<HTMLElement>("secondary-sources");
const secondaryList = element<HTMLElement>("secondary-list");
const secondaryCount = element<HTMLElement>("secondary-count");
const secondaryToggle = element<HTMLButtonElement>("secondary-toggle");
const downloadsPanel = element<HTMLElement>("downloads-panel");
const downloadList = element<HTMLElement>("download-list");
const activeDownloadCount = element<HTMLElement>("active-download-count");
const downloadTemplate = element<HTMLTemplateElement>("download-template");
const settingsView = element<HTMLElement>("settings-view");
const askLocation = element<HTMLInputElement>("ask-location");
const downloadSubfolder = element<HTMLInputElement>("download-subfolder");
const folderStatus = element<HTMLElement>("folder-status");
const brandLogo = element<HTMLImageElement>("brand-logo");
const iconGlass = element<HTMLButtonElement>("icon-glass");
const iconGraphite = element<HTMLButtonElement>("icon-graphite");
let downloadSettings: DownloadSettings = { ...DEFAULT_DOWNLOAD_SETTINGS };

secondaryToggle.addEventListener("click", () => {
  secondaryList.hidden = !secondaryList.hidden;
  query<HTMLElement>(secondaryToggle, "b").textContent = secondaryList.hidden ? "Mostrar" : "Ocultar";
});

void refresh();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[DOWNLOADS_STORAGE_KEY]?.newValue) renderDownloads(changes[DOWNLOADS_STORAGE_KEY].newValue as DownloadRecord[]);
});

element<HTMLButtonElement>("settings-button").addEventListener("click", () => setSettingsOpen(true));
element<HTMLButtonElement>("settings-back").addEventListener("click", () => setSettingsOpen(false));
askLocation.addEventListener("change", () => {
  downloadSettings.askWhereToSave = askLocation.checked;
  void saveDownloadSettings();
});
element<HTMLButtonElement>("folder-save").addEventListener("click", () => {
  downloadSettings.subfolder = cleanSubfolder(downloadSubfolder.value);
  downloadSubfolder.value = downloadSettings.subfolder;
  void saveDownloadSettings();
});
element<HTMLButtonElement>("folder-reset").addEventListener("click", () => {
  downloadSettings.subfolder = "";
  downloadSubfolder.value = "";
  void saveDownloadSettings();
});
downloadSubfolder.addEventListener("keydown", (event) => {
  if (event.key === "Enter") element<HTMLButtonElement>("folder-save").click();
});
iconGlass.addEventListener("click", () => { downloadSettings.iconStyle = "glass"; void saveDownloadSettings(); });
iconGraphite.addEventListener("click", () => { downloadSettings.iconStyle = "graphite"; void saveDownloadSettings(); });
element<HTMLButtonElement>("clear-button").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "clear-active-tab" } satisfies ExtensionMessage);
  render(null);
});

async function refresh(): Promise<void> {
  try {
    const [response, downloads, settings] = await Promise.all([
      chrome.runtime.sendMessage({ type: "get-active-tab" } satisfies ExtensionMessage) as Promise<ActiveTabResponse>,
      chrome.runtime.sendMessage({ type: "get-downloads" } satisfies ExtensionMessage) as Promise<{ records: DownloadRecord[] }>,
      chrome.runtime.sendMessage({ type: "get-download-settings" } satisfies ExtensionMessage) as Promise<{ settings: DownloadSettings }>
    ]);
    render(response.snapshot);
    renderDownloads(downloads.records);
    downloadSettings = { ...DEFAULT_DOWNLOAD_SETTINGS, ...settings.settings };
    renderDownloadSettings();
  } catch {
    statusCopy.textContent = "No se pudo conectar con el detector";
    render(null);
  }
}

function setSettingsOpen(open: boolean): void {
  settingsView.hidden = !open;
  emptyState.hidden = open || emptyState.hidden;
  results.hidden = open || results.hidden;
  if (!open) void refresh();
  document.querySelector("main")?.scrollTo({ top: 0 });
}

async function saveDownloadSettings(): Promise<void> {
  renderDownloadSettings();
  await chrome.runtime.sendMessage({ type: "set-download-settings", settings: downloadSettings } satisfies ExtensionMessage);
}

function renderDownloadSettings(): void {
  askLocation.checked = downloadSettings.askWhereToSave;
  downloadSubfolder.value = downloadSettings.subfolder;
  folderStatus.textContent = downloadSettings.subfolder ? `Descargas/${downloadSettings.subfolder}` : "Descargas";
  const graphite = downloadSettings.iconStyle === "graphite";
  iconGlass.classList.toggle("is-selected", !graphite);
  iconGraphite.classList.toggle("is-selected", graphite);
  iconGlass.setAttribute("aria-checked", String(!graphite));
  iconGraphite.setAttribute("aria-checked", String(graphite));
  brandLogo.src = graphite ? "../assets/brand/logo-graphite.png" : "../assets/brand/logo-glass.png";
}

function cleanSubfolder(value: string): string {
  return value.replace(/\\/g, "/").split("/").map((part) => part.trim().replace(/[<>:"|?*\u0000-\u001f]/g, "")).filter((part) => part && part !== "." && part !== "..").join("/");
}

function render(snapshot: TabSnapshot | null): void {
  const detected = snapshot?.streams.filter((stream) => stream.confidence >= 0.7 && !isMediaSegment(stream.url, stream.mimeType)) ?? [];
  const childPlaylistUrls = new Set(
    detected.flatMap((stream) => stream.variants.map((variant) => stableUrlKey(variant.url)))
  );
  const streams = detected.filter((stream) => {
    // Si una playlist ya aparece como calidad de un master HLS/DASH, pertenece
    // a ese vídeo y no necesita una tarjeta separada.
    return stream.variants.length > 0 || !childPlaylistUrls.has(stableUrlKey(stream.url));
  });
  const videos = streams
    .filter((stream) => stream.kind === "hls" || stream.kind === "dash" || stream.kind === "direct")
    .sort((a, b) => videoPriority(b) - videoPriority(a));
  const auxiliary = streams.filter((stream) => !videos.includes(stream));
  const hasStreams = videos.length > 0 || auxiliary.length > 0;
  emptyState.hidden = hasStreams;
  results.hidden = !hasStreams;
  streamCount.textContent = String(videos.length);
  liveIndicator.classList.toggle("is-active", hasStreams);
  statusCopy.textContent = videos.length ? `${videos.length} vídeo${videos.length === 1 ? "" : "s"} en esta pestaña` : hasStreams ? "Solo encontramos fuentes auxiliares" : "Observando esta pestaña";
  pageTitle.textContent = snapshot?.pageTitle || "Vídeo detectado";
  streamList.replaceChildren(...videos.map(renderStream));
  secondarySources.hidden = auxiliary.length === 0;
  secondaryCount.textContent = String(auxiliary.length);
  secondaryList.replaceChildren(...auxiliary.map(renderStream));
}

function renderStream(stream: StreamCandidate): HTMLElement {
  const card = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
  query<HTMLElement>(card, "h3").textContent = titleFor(stream);
  query<HTMLElement>(card, ".format-tag").textContent = stream.kind.toUpperCase();
  query<HTMLElement>(card, ".stream-url").textContent = displayUrl(stream.url);

  const qualities = query<HTMLElement>(card, ".quality-list");
  const parsedVariants = (stream.variants.length ? [...stream.variants] : [fallbackVariant(stream)])
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.bandwidth ?? 0) - (a.bandwidth ?? 0));
  const variants = stream.variants.length && (stream.kind === "hls" || stream.kind === "dash")
    ? [{ id: `${stream.id}:auto`, url: stream.url, label: "Auto" }, ...parsedVariants]
    : parsedVariants;
  let selected = variants[0]!;
  const qualityButtons = variants.slice(0, 9).map((variant, index) => qualityChip(variant, stream, () => {
    selected = variant;
    for (const button of qualityButtons) button.classList.toggle("is-selected", button.dataset.variantId === variant.id);
    query<HTMLElement>(card, ".stream-url").textContent = displayUrl(variant.url);
  }, index === 0));
  qualities.replaceChildren(...qualityButtons);
  query<HTMLElement>(card, ".stream-url").textContent = displayUrl(selected.url);

  const copyButton = query<HTMLButtonElement>(card, ".copy-button");
  copyButton.addEventListener("click", async () => {
    await navigator.clipboard.writeText(selected.url);
    copyButton.classList.add("is-copied");
    query<HTMLElement>(copyButton, "span").textContent = "URL copiada";
    window.setTimeout(() => {
      copyButton.classList.remove("is-copied");
      query<HTMLElement>(copyButton, "span").textContent = "Copiar";
    }, 1600);
  });

  query<HTMLButtonElement>(card, ".open-button").addEventListener("click", () => {
    void chrome.tabs.create({ url: selected.url });
  });

  const downloadButton = query<HTMLButtonElement>(card, ".download-button");
  downloadButton.addEventListener("click", async () => {
    const label = query<HTMLElement>(downloadButton, "span");
    if (stream.kind === "dash") {
      downloadButton.classList.add("is-pending");
      label.textContent = "Descarga DASH en preparación";
      window.setTimeout(() => { downloadButton.classList.remove("is-pending"); label.textContent = "Descargar"; }, 2200);
      return;
    }
    if (stream.kind === "hls") {
      label.textContent = "Abriendo gestor…";
      const id = crypto.randomUUID();
      const job: DownloadJob = {
        id,
        title: titleFor(stream),
        label: selected.label,
        url: selected.url,
        kind: stream.kind,
        createdAt: Date.now(),
        ...(stream.access ? { access: stream.access } : {})
      };
      const response = await chrome.runtime.sendMessage({ type: "start-hls-download", job } satisfies ExtensionMessage) as { ok: boolean; error?: string };
      label.textContent = response.ok ? "Descarga iniciada" : response.error || "No se pudo iniciar";
      const downloads = await chrome.runtime.sendMessage({ type: "get-downloads" } satisfies ExtensionMessage) as { records: DownloadRecord[] };
      renderDownloads(downloads.records);
      return;
    }
    label.textContent = "Preparando…";
    const directJob: DownloadJob = {
      id: crypto.randomUUID(), title: titleFor(stream), label: selected.label, url: selected.url,
      kind: stream.kind, createdAt: Date.now(), ...(stream.access ? { access: stream.access } : {})
    };
    const response = await chrome.runtime.sendMessage({
      type: "download-direct",
      job: directJob,
      filename: downloadFilename(stream, selected)
    } satisfies ExtensionMessage) as { ok: boolean };
    label.textContent = response.ok ? "Descarga iniciada" : "No se pudo descargar";
    window.setTimeout(() => { label.textContent = "Descargar"; }, 2000);
  });

  const details = query<HTMLElement>(card, ".technical-details");
  details.textContent = technicalCopy(stream);
  query<HTMLButtonElement>(card, ".details-button").addEventListener("click", () => { details.hidden = !details.hidden; });
  return card;
}

function renderDownloads(records: DownloadRecord[]): void {
  const visible = records.filter((record) => record.status !== "cancelled" && record.status !== "completed").slice(0, 5);
  downloadsPanel.hidden = visible.length === 0;
  const active = visible.filter((record) => record.status !== "completed" && record.status !== "error").length;
  activeDownloadCount.textContent = active ? `${active} activa${active === 1 ? "" : "s"}` : "Recientes";
  downloadList.replaceChildren(...visible.map(renderDownload));
}

function renderDownload(record: DownloadRecord): HTMLElement {
  const item = downloadTemplate.content.firstElementChild!.cloneNode(true) as HTMLElement;
  query<HTMLElement>(item, "h3").textContent = record.title;
  query<HTMLElement>(item, "p").textContent = record.label;
  const percent = Math.round(record.progress * 100);
  query<HTMLElement>(item, ".download-percent").textContent = record.status === "completed" ? "Listo" : `${percent}%`;
  query<HTMLElement>(item, ".download-progress i").style.width = `${percent}%`;
  query<HTMLElement>(item, ".download-status").textContent = record.error || downloadStatus(record);
  const pause = query<HTMLButtonElement>(item, ".download-pause");
  const pauseable = record.status === "downloading" || record.status === "paused";
  pause.hidden = !pauseable;
  pause.textContent = record.status === "paused" ? "Reanudar" : "Pausar";
  pause.addEventListener("click", () => {
    const type = record.status === "paused" ? "resume-download" : "pause-download";
    void chrome.runtime.sendMessage({ type, jobId: record.id } satisfies ExtensionMessage);
  });
  query<HTMLButtonElement>(item, ".download-remove").addEventListener("click", () => { void chrome.runtime.sendMessage({ type: "remove-download", jobId: record.id } satisfies ExtensionMessage); });
  item.classList.toggle("is-error", record.status === "error");
  item.classList.toggle("is-complete", record.status === "completed");
  return item;
}

function downloadStatus(record: DownloadRecord): string {
  if (record.status === "queued") return "En cola";
  if (record.status === "preparing") return "Analizando manifiesto";
  if (record.status === "downloading") return `${record.completedSegments} de ${record.totalSegments} segmentos · ${formatBytes(record.writtenBytes)}`;
  if (record.status === "paused") return `Pausada · ${record.completedSegments} de ${record.totalSegments} segmentos`;
  if (record.status === "finalizing") return "Finalizando MP4 compatible…";
  if (record.status === "saving") return "Guardando MP4…";
  if (record.status === "completed") return record.outputFilename || "Guardado en Descargas";
  return record.status;
}

function formatBytes(value: number): string {
  return value >= 1_000_000_000 ? `${(value / 1_000_000_000).toFixed(2)} GB` : `${(value / 1_000_000).toFixed(1)} MB`;
}

function qualityChip(variant: StreamVariant, stream: StreamCandidate, select: () => void, selected: boolean): HTMLButtonElement {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "quality-chip";
  chip.dataset.variantId = variant.id;
  chip.classList.toggle("is-selected", selected);
  if (stream.protection === "drm" || stream.protection === "encrypted") chip.classList.add("is-protected");
  const bitrate = variant.bandwidth ? ` · ${formatBitrate(variant.bandwidth)}` : "";
  chip.innerHTML = `<strong>${escapeHtml(variant.label)}</strong>${escapeHtml(bitrate)}`;
  chip.addEventListener("click", select);
  return chip;
}

function fallbackVariant(stream: StreamCandidate): StreamVariant {
  if (stream.analyzing) return { id: "analyzing", url: stream.url, label: "Analizando…" };
  if (stream.analysisError) return { id: "error", url: stream.url, label: "Fuente detectada" };
  const height = stream.playback?.height;
  return { id: stream.id, url: stream.url, label: height ? `${height}p` : stream.mimeType?.replace(/^video\//, "").toUpperCase() || "Recurso directo" };
}

function technicalCopy(stream: StreamCandidate): string {
  const lines = [
    `Tipo: ${stream.kind.toUpperCase()}`,
    stream.mimeType ? `Content-Type: ${stream.mimeType}` : "",
    `Confianza: ${Math.round(stream.confidence * 100)}%`,
    `Solicitudes observadas: ${stream.occurrences}`,
    stream.protection !== "none" && stream.protection !== "unknown" ? `Protección: ${stream.protection}` : "",
    stream.analysisError ? `Análisis: ${stream.analysisError}` : "",
    stream.access?.signed ? `Acceso: URL firmada${stream.access.expiresAt ? ` hasta ${new Date(stream.access.expiresAt).toLocaleString()}` : ""}` : "",
    stream.access?.referrer ? `Referer conservado: ${stream.access.referrer}` : "",
    `URL: ${stream.url}`
  ];
  return lines.filter(Boolean).join(" · ");
}

function videoPriority(stream: StreamCandidate): number {
  const maxHeight = Math.max(stream.playback?.height ?? 0, ...stream.variants.map((variant) => variant.height ?? 0));
  return (stream.playback?.active ? 1_000_000 : 0) + (stream.variants.length ? 100_000 : 0) + maxHeight * 10 + stream.confidence * 100;
}

function downloadFilename(stream: StreamCandidate, variant: StreamVariant): string {
  const rawTitle = titleFor(stream).replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "video";
  const extension = (() => { try { return new URL(variant.url).pathname.match(/\.[a-z0-9]{2,5}$/i)?.[0] ?? ".mp4"; } catch { return ".mp4"; } })();
  return `${rawTitle}${variant.label ? ` - ${variant.label}` : ""}${extension}`;
}

function titleFor(stream: StreamCandidate): string {
  if (stream.pageTitle && stream.pageTitle !== "Vídeo detectado") return stream.pageTitle;
  try { return decodeURIComponent(new URL(stream.url).pathname.split("/").filter(Boolean).at(-1) || "Vídeo detectado"); }
  catch { return "Vídeo detectado"; }
}

function displayUrl(value: string): string {
  try { const url = new URL(value); return `${url.hostname}${url.pathname}`; }
  catch { return value; }
}

function formatBitrate(value: number): string {
  return value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)} Mbps` : `${Math.round(value / 1000)} Kbps`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]!);
}

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Elemento #${id} no encontrado`);
  return node as T;
}

function query<T extends Element>(root: ParentNode, selector: string): T {
  const node = root.querySelector(selector);
  if (!node) throw new Error(`Elemento ${selector} no encontrado`);
  return node as T;
}
