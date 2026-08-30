import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadHls, prepareHls } from "../src/download-engine/hls-download";
import { parseHlsMedia } from "../src/core/parsers/hls-media";

describe("HLS network recovery", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("reintenta si falla la lectura del cuerpo del manifiesto", async () => {
    vi.useFakeTimers();
    const playlist = "#EXTM3U\n#EXTINF:1,\nsegment.ts\n#EXT-X-ENDLIST";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, text: () => Promise.reject(new TypeError("network changed")) })
      .mockResolvedValueOnce({ ok: true, status: 200, text: () => Promise.resolve(playlist) });
    vi.stubGlobal("fetch", fetchMock);

    const pending = prepareHls("https://cdn.example/video.m3u8", new AbortController().signal);
    await vi.advanceTimersByTimeAsync(800);

    await expect(pending).resolves.toMatchObject({ isLive: false, segments: [{ url: "https://cdn.example/segment.ts" }] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reintenta el segmento si arrayBuffer falla tras recibir las cabeceras", async () => {
    vi.useFakeTimers();
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, arrayBuffer: () => Promise.reject(new TypeError("Failed to fetch")) })
      .mockResolvedValueOnce({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(bytes.buffer) });
    vi.stubGlobal("fetch", fetchMock);
    const playlist = parseHlsMedia("#EXTM3U\n#EXTINF:1,\nsegment.ts\n#EXT-X-ENDLIST", "https://cdn.example/video.m3u8");
    const written: Uint8Array[] = [];

    const pending = downloadHls(playlist, { write: async (chunk) => { written.push(chunk); } }, new AbortController().signal, () => undefined, undefined, true);
    await vi.advanceTimersByTimeAsync(800);

    await expect(pending).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect([...written[0]!]).toEqual([...bytes]);
  });
});
