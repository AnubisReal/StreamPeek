declare module "mux.js" {
  export interface Mp4Segment {
    initSegment: Uint8Array;
    data: Uint8Array;
    type: string;
  }

  export interface Transmuxer {
    on(event: "data", listener: (segment: Mp4Segment) => void): void;
    on(event: "done", listener: () => void): void;
    off(event: "data" | "done"): void;
    push(data: Uint8Array): void;
    flush(): void;
    dispose?(): void;
  }

  const muxjs: {
    mp4: {
      Transmuxer: new (options?: { remux?: boolean; keepOriginalTimestamps?: boolean }) => Transmuxer;
    };
  };
  export default muxjs;
}
