import type { StreamAccessContext, StreamKind } from "../core/models";

export interface DownloadJob {
  id: string;
  title: string;
  label: string;
  url: string;
  kind: StreamKind;
  createdAt: number;
  access?: StreamAccessContext;
}

export type DownloadStatus = "queued" | "preparing" | "downloading" | "paused" | "finalizing" | "saving" | "completed" | "error" | "cancelled";

export interface DownloadRecord extends DownloadJob {
  status: DownloadStatus;
  progress: number;
  completedSegments: number;
  totalSegments: number;
  writtenBytes: number;
  error?: string;
  outputFilename?: string;
  browserDownloadId?: number;
  updatedAt: number;
}

export interface DownloadSettings {
  askWhereToSave: boolean;
  subfolder: string;
  iconStyle: "glass" | "graphite";
}

export const DOWNLOADS_STORAGE_KEY = "downloads:records";
export const DOWNLOAD_SETTINGS_KEY = "downloads:settings";
export const DEFAULT_DOWNLOAD_SETTINGS: DownloadSettings = { askWhereToSave: false, subfolder: "", iconStyle: "glass" };

export const downloadJobKey = (id: string): string => `download-job:${id}`;
