import { describe, expect, it } from "vitest";
import { resolveStreamUrl, signedUrlInfo, stableUrlKey } from "../src/core/url";

describe("URL access helpers", () => {
  it("detecta y conserva información de enlaces firmados", () => {
    expect(signedUrlInfo("https://cdn.example/video.m3u8?token=abc&exp=2000000000")).toEqual({
      signed: true,
      expiresAt: 2_000_000_000_000
    });
  });

  it("reconoce la firma y caducidad usada por MediaStream", () => {
    expect(signedUrlInfo("https://cdn.example/index.m3u8?access_token=abc&ot=signature&ote=1788137498153")).toEqual({
      signed: true,
      expiresAt: 1_788_137_498_153
    });
  });

  it("solo normaliza parámetros de ruido al deduplicar", () => {
    expect(stableUrlKey("https://cdn.example/video.m3u8?token=secret&timestamp=3")).toContain("token=secret");
  });

  it("nunca filtra tokens hacia otro origen", () => {
    const resolved = new URL(resolveStreamUrl("https://other.example/720.m3u8", "https://cdn.example/master.m3u8?access_token=secret"));
    expect(resolved.searchParams.has("access_token")).toBe(false);
  });
});
