import type { ExtensionMessage, MediaPlaybackEvent } from "../shared/messages";

const events = ["play", "pause", "ended", "loadedmetadata"] as const;
let contextActive = true;

for (const eventName of events) {
  document.addEventListener(eventName, handleMediaEvent, true);
}

function handleMediaEvent(event: Event): void {
  if (!contextActive) return;
  const media = event.target;
  if (!(media instanceof HTMLMediaElement)) return;
  const video = media instanceof HTMLVideoElement ? media : null;
  const eventName = event.type;
  const payload: MediaPlaybackEvent = {
    event: eventName === "loadedmetadata" ? "metadata" : eventName as MediaPlaybackEvent["event"],
    currentSrc: media.currentSrc || media.src,
    duration: Number.isFinite(media.duration) ? media.duration : null,
    width: video?.videoWidth || null,
    height: video?.videoHeight || null,
    title: document.title
  };

  // Al recargar una extensión, Chrome deja el script antiguo en la página pero
  // invalida chrome.runtime. En ese estado sendMessage puede lanzar antes de
  // devolver una Promise, así que necesitamos tanto try/catch como catch async.
  try {
    if (!chrome.runtime?.id) {
      deactivateStaleContext();
      return;
    }
    const pending = chrome.runtime.sendMessage({ type: "media-event", payload } satisfies ExtensionMessage);
    void Promise.resolve(pending).catch(deactivateStaleContext);
  } catch {
    deactivateStaleContext();
  }
}

function deactivateStaleContext(): void {
  if (!contextActive) return;
  contextActive = false;
  for (const eventName of events) document.removeEventListener(eventName, handleMediaEvent, true);
}
