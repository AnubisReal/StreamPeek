import type { TabSnapshot } from "../core/models";
import { isMediaSegment } from "../core/classifier";
import { DEFAULT_DOWNLOAD_SETTINGS, DOWNLOAD_SETTINGS_KEY, type DownloadSettings } from "../shared/downloads";

export async function updateAction(tabId: number, snapshot: TabSnapshot | null): Promise<void> {
  const relevant = snapshot?.streams.filter((stream) => stream.confidence >= 0.7 && !isMediaSegment(stream.url, stream.mimeType)) ?? [];
  const analyzing = relevant.some((stream) => stream.analyzing);
  const protectedContent = relevant.some((stream) => stream.protection === "drm");
  const badge = relevant.length ? String(Math.min(relevant.length, 99)) : "";

  const action = actionApi();
  await Promise.allSettled([
    applySavedIcon(tabId),
    action.setBadgeText({ tabId, text: badge }),
    action.setBadgeBackgroundColor({ tabId, color: protectedContent ? "#F5A524" : analyzing ? "#8B5CF6" : "#147D92" }),
    action.setTitle({ tabId, title: relevant.length ? `StreamPeek · ${relevant.length} detectado${relevant.length === 1 ? "" : "s"}` : "StreamPeek · Sin vídeo detectado" })
  ]);
}

export async function applySavedIcon(tabId?: number): Promise<void> {
  const stored = await chrome.storage.local.get(DOWNLOAD_SETTINGS_KEY);
  const settings = { ...DEFAULT_DOWNLOAD_SETTINGS, ...(stored[DOWNLOAD_SETTINGS_KEY] as Partial<DownloadSettings> | undefined) };
  const prefix = settings.iconStyle === "graphite" ? "graphite" : "glass";
  const path = {
    16: `/assets/brand/icons/${prefix}-16.png`,
    32: `/assets/brand/icons/${prefix}-32.png`,
    48: `/assets/brand/icons/${prefix}-48.png`,
    128: `/assets/brand/icons/${prefix}-128.png`
  };
  await actionApi().setIcon({ ...(tabId === undefined ? {} : { tabId }), path });
}

function actionApi(): typeof chrome.action {
  const browserChrome = chrome as typeof chrome & { browserAction?: typeof chrome.action };
  return browserChrome.action ?? browserChrome.browserAction!;
}
