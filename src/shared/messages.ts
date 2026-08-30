import type { TabSnapshot } from "../core/models";
import type { DownloadJob, DownloadRecord, DownloadSettings } from "./downloads";

export type ExtensionMessage =
  | { type: "media-event"; payload: MediaPlaybackEvent }
  | { type: "get-active-tab" }
  | { type: "clear-active-tab" }
  | { type: "download-direct"; job: DownloadJob; filename?: string }
  | { type: "start-hls-download"; job: DownloadJob }
  | { type: "cancel-download"; jobId: string }
  | { type: "pause-download"; jobId: string }
  | { type: "resume-download"; jobId: string }
  | { type: "remove-download"; jobId: string }
  | { type: "get-downloads" }
  | { type: "get-download-settings" }
  | { type: "set-download-settings"; settings: DownloadSettings };

export type OffscreenMessage =
  | { target: "background"; type: "download-progress"; jobId: string; patch: Partial<DownloadRecord> }
  | { target: "background"; type: "download-ready"; jobId: string; objectUrl: string; filename: string };

export interface MediaPlaybackEvent {
  event: "play" | "pause" | "ended" | "metadata";
  currentSrc: string;
  duration: number | null;
  width: number | null;
  height: number | null;
  title: string;
}

export interface ActiveTabResponse {
  snapshot: TabSnapshot | null;
}
