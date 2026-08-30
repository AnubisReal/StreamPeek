import { describe, expect, it } from "vitest";
import { parseHls } from "../src/core/parsers/hls";

describe("parseHls", () => {
  it("extrae variantes y resuelve URLs relativas", () => {
    const result = parseHls(`#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=5200000,AVERAGE-BANDWIDTH=4800000,RESOLUTION=1280x720,FRAME-RATE=50,CODECS="avc1.640020,mp4a.40.2"
video/720.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=8200000,RESOLUTION=1920x1080
video/1080.m3u8`, "https://media.example/master.m3u8");
    expect(result.variants).toHaveLength(2);
    expect(result.variants[0]).toMatchObject({ label: "720p", bandwidth: 4_800_000, url: "https://media.example/video/720.m3u8" });
  });

  it("marca formatos de clave DRM conocidos", () => {
    const result = parseHls(`#EXTM3U
#EXT-X-KEY:METHOD=SAMPLE-AES,KEYFORMAT="com.apple.streamingkeydelivery"
#EXTINF:10,
segment.ts`, "https://media.example/index.m3u8");
    expect(result.protection).toBe("drm");
  });

  it("propaga la firma del master a calidades relativas del mismo CDN", () => {
    const result = parseHls(`#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1600000,RESOLUTION=1280x720
index-v1-a1.m3u8`, "https://cdn.example/video/master.m3u8?access_token=secret&ot=signature&ote=1788137498153&pid=abc");
    const variant = new URL(result.variants[0]!.url);
    expect(variant.pathname).toBe("/video/index-v1-a1.m3u8");
    expect(variant.searchParams.get("access_token")).toBe("secret");
    expect(variant.searchParams.get("ot")).toBe("signature");
    expect(variant.searchParams.get("pid")).toBe("abc");
  });
});
