import { describe, expect, it } from "vitest";
import { parseHlsMedia } from "../src/core/parsers/hls-media";

describe("parseHlsMedia", () => {
  it("extrae un VOD TS con secuencia y firma heredada", () => {
    const playlist = parseHlsMedia(`#EXTM3U
#EXT-X-MEDIA-SEQUENCE:42
#EXTINF:6.0,
segment-42.ts
#EXTINF:4.0,
segment-43.ts
#EXT-X-ENDLIST`, "https://cdn.example/720/index.m3u8?access_token=secret&pid=abc");
    expect(playlist).toMatchObject({ isLive: false, totalDuration: 10, mediaSequence: 42, container: "ts" });
    expect(playlist.segments[0]).toMatchObject({ sequence: 42, duration: 6 });
    expect(new URL(playlist.segments[0]!.url).searchParams.get("access_token")).toBe("secret");
  });

  it("admite EXT-X-MAP, BYTERANGE y AES-128", () => {
    const playlist = parseHlsMedia(`#EXTM3U
#EXT-X-MAP:URI="init.mp4",BYTERANGE="1000@0"
#EXT-X-KEY:METHOD=AES-128,URI="key.bin",IV=0x0000000000000000000000000000002A
#EXTINF:5,
#EXT-X-BYTERANGE:2000@1000
media.mp4
#EXT-X-ENDLIST`, "https://cdn.example/video/index.m3u8?token=x");
    expect(playlist.container).toBe("fmp4");
    expect(playlist.segments[0]!.map?.byteRange).toEqual({ length: 1000, offset: 0 });
    expect(playlist.segments[0]!.byteRange).toEqual({ length: 2000, offset: 1000 });
    expect(playlist.segments[0]!.key?.iv).toHaveLength(16);
  });

  it("rechaza DRM y playlists en directo se identifican", () => {
    expect(() => parseHlsMedia(`#EXTM3U
#EXT-X-KEY:METHOD=SAMPLE-AES,URI="key"
#EXTINF:5,
segment.ts`, "https://cdn.example/live.m3u8")).toThrow(/no compatible|protegido/i);
    expect(parseHlsMedia(`#EXTM3U
#EXTINF:5,
segment.ts`, "https://cdn.example/live.m3u8").isLive).toBe(true);
  });
});
