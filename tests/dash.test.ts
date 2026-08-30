import { describe, expect, it } from "vitest";
import { parseDash } from "../src/core/parsers/dash";

describe("parseDash", () => {
  it("normaliza representaciones de vídeo", () => {
    const result = parseDash(`<?xml version="1.0"?>
      <MPD xmlns="urn:mpeg:dash:schema:mpd:2011">
        <Period><AdaptationSet mimeType="video/mp4" codecs="avc1.640028">
          <Representation id="1080" width="1920" height="1080" bandwidth="8000000" frameRate="30000/1001">
            <BaseURL>video/1080.mp4</BaseURL>
          </Representation>
        </AdaptationSet></Period>
      </MPD>`, "https://media.example/manifest.mpd");
    expect(result.variants[0]).toMatchObject({ label: "1080p", width: 1920, height: 1080, bandwidth: 8_000_000 });
  });

  it("detecta ContentProtection", () => {
    const result = parseDash(`<MPD><Period><AdaptationSet><ContentProtection/><Representation id="v"/></AdaptationSet></Period></MPD>`, "https://media.example/manifest.mpd");
    expect(result.protection).toBe("drm");
  });
});
