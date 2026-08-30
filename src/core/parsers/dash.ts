import type { Protection, StreamVariant } from "../models";
import { resolveStreamUrl, shortId } from "../url";

export interface DashAnalysis {
  variants: StreamVariant[];
  protection: Protection;
}

export function parseDash(text: string, manifestUrl: string): DashAnalysis {
  const documentNode = new DOMParser().parseFromString(text, "application/xml");
  if (documentNode.querySelector("parsererror") || !documentNode.documentElement.localName.endsWith("MPD")) {
    throw new Error("El recurso no es un manifiesto DASH válido.");
  }

  const protection: Protection = documentNode.querySelector("ContentProtection") ? "drm" : "none";
  const variants: StreamVariant[] = [];
  const representations = [...documentNode.querySelectorAll("Representation")];

  for (const representation of representations) {
    const adaptation = representation.parentElement;
    const mimeType = representation.getAttribute("mimeType") ?? adaptation?.getAttribute("mimeType") ?? "";
    if (mimeType.startsWith("audio/")) continue;
    const baseUrl = representation.querySelector(":scope > BaseURL")?.textContent
      ?? adaptation?.querySelector(":scope > BaseURL")?.textContent
      ?? documentNode.querySelector("MPD > BaseURL")?.textContent
      ?? manifestUrl;
    const url = resolveStreamUrl(baseUrl.trim(), manifestUrl);
    const width = Number(representation.getAttribute("width")) || undefined;
    const height = Number(representation.getAttribute("height")) || undefined;
    const bandwidth = Number(representation.getAttribute("bandwidth")) || undefined;
    const frameRateRaw = representation.getAttribute("frameRate") ?? adaptation?.getAttribute("frameRate");
    const frameRate = frameRateRaw?.includes("/")
      ? Number(frameRateRaw.split("/")[0]) / Number(frameRateRaw.split("/")[1])
      : Number(frameRateRaw) || undefined;
    const codecs = representation.getAttribute("codecs") ?? adaptation?.getAttribute("codecs") ?? undefined;
    const label = height ? `${height}p` : bandwidth ? `${(bandwidth / 1_000_000).toFixed(1)} Mbps` : representation.id || `Representación ${variants.length + 1}`;
    variants.push({
      id: representation.id || shortId(`${url}:${bandwidth ?? variants.length}`), url, label,
      ...(width ? { width } : {}), ...(height ? { height } : {}), ...(bandwidth ? { bandwidth } : {}),
      ...(frameRate ? { frameRate } : {}),
      ...(codecs ? { codecs } : {})
    });
  }

  return { variants, protection };
}
