import { describe, expect, it } from "vitest";
import { classifyRequest } from "../src/core/classifier";

describe("classifyRequest", () => {
  it("detecta HLS aunque la URL no tenga extensión", () => {
    expect(classifyRequest("https://cdn.example/manifest", [{ name: "Content-Type", value: "application/vnd.apple.mpegurl" }])).toMatchObject({ kind: "hls", confidence: 1 });
  });

  it("detecta vídeo directo por la URL", () => {
    expect(classifyRequest("https://cdn.example/movie.mp4?token=abc")).toMatchObject({ kind: "direct", confidence: 0.94 });
  });

  it("descarta tráfico sin señales multimedia", () => {
    expect(classifyRequest("https://cdn.example/app.js").confidence).toBe(0);
  });

  it("no convierte segmentos HLS en vídeos independientes", () => {
    expect(classifyRequest("https://cdn.example/chunk-1042.ts", [{ name: "Content-Type", value: "video/mp2t" }])).toMatchObject({ kind: "unknown", confidence: 0 });
    expect(classifyRequest("https://cdn.example/segment-88.m4s", [{ name: "Content-Type", value: "video/mp4" }])).toMatchObject({ kind: "unknown", confidence: 0 });
  });
});
