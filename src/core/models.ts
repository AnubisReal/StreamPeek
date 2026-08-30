export type StreamKind = "hls" | "dash" | "direct" | "audio" | "subtitle" | "unknown";
export type Protection = "none" | "encrypted" | "drm" | "unknown";

export interface StreamVariant {
  id: string;
  url: string;
  label: string;
  width?: number;
  height?: number;
  bandwidth?: number;
  frameRate?: number;
  codecs?: string;
  language?: string;
  audioGroup?: string;
}

export interface StreamCandidate {
  id: string;
  tabId: number;
  pageUrl: string;
  pageTitle: string;
  url: string;
  kind: StreamKind;
  confidence: number;
  mimeType?: string;
  statusCode?: number;
  detectedAt: number;
  lastSeenAt: number;
  occurrences: number;
  protection: Protection;
  variants: StreamVariant[];
  analyzing: boolean;
  analysisError?: string;
  access?: StreamAccessContext;
  playback?: {
    active: boolean;
    duration: number | null;
    width: number | null;
    height: number | null;
  };
}

export interface StreamAccessContext {
  initiator?: string;
  documentUrl?: string;
  referrer?: string;
  origin?: string;
  signed: boolean;
  expiresAt?: number;
}

export interface TabSnapshot {
  tabId: number;
  pageUrl: string;
  pageTitle: string;
  updatedAt: number;
  streams: StreamCandidate[];
}
