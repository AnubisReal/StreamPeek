import type LibAVImport from "@libav.js/variant-webcodecs";

export type LibAVModule = typeof LibAVImport;
export type LibAVInstance = Awaited<ReturnType<LibAVModule["LibAV"]>>;

let libAvScript: Promise<LibAVModule> | null = null;

export async function createLibAv(): Promise<LibAVInstance> {
  const LibAV = await loadLibAv();
  const libav = await LibAV.LibAV({ noworker: true, base: chrome.runtime.getURL("libav") });
  await libav.av_log_set_level(libav.AV_LOG_ERROR);
  return libav;
}

function loadLibAv(): Promise<LibAVModule> {
  if (libAvScript) return libAvScript;
  libAvScript = new Promise((resolve, reject) => {
    const existing = (globalThis as typeof globalThis & { LibAV?: LibAVModule }).LibAV;
    if (existing) { resolve(existing); return; }
    const script = document.createElement("script");
    script.src = chrome.runtime.getURL("libav/libav-webcodecs.js");
    script.onload = () => {
      const loaded = (globalThis as typeof globalThis & { LibAV?: LibAVModule }).LibAV;
      if (loaded) resolve(loaded);
      else reject(new Error("LibAV no se inicializó correctamente."));
    };
    script.onerror = () => reject(new Error("No se pudo cargar el motor MP4."));
    document.head.append(script);
  });
  return libAvScript;
}
