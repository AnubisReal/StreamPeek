import type { BinarySink } from "./hls-download";
import { createLibAv, type LibAVInstance } from "./libav-runtime";

const INPUT_NAME = "streampeek-live-input";
const OUTPUT_NAME = "streampeek-live-output.mp4";

export interface ProgressiveMp4Muxer {
  sink: BinarySink;
  finish(): Promise<void>;
  abort(error?: Error): void;
}

export async function createProgressiveMp4Muxer(output: FileSystemFileHandle, signal: AbortSignal): Promise<ProgressiveMp4Muxer> {
  const libav = await createLibAv();
  const queue = new ByteQueue(64 * 1024 * 1024);
  await libav.mkreaderdev(INPUT_NAME);
  await libav.mkfsfhfile(OUTPUT_NAME, output);
  libav.onread = async (name, _position, length) => {
    if (name !== INPUT_NAME) return;
    try { await libav.ff_reader_dev_send(name, await queue.read(length)); }
    catch { await libav.ff_reader_dev_send(name, null); }
  };
  const abort = () => queue.fail(new DOMException("Cancelada", "AbortError"));
  signal.addEventListener("abort", abort, { once: true });
  let processingError: Error | null = null;
  const processing = runMux(libav).catch((error: unknown) => {
    const failure = error instanceof Error ? error : new Error("El muxer MP4 se detuvo.");
    processingError = failure;
    queue.fail(failure);
  }).finally(async () => {
    signal.removeEventListener("abort", abort);
    await libav.unlink(INPUT_NAME).catch(() => undefined);
    await libav.unlinkfsfhfile(OUTPUT_NAME).catch(() => undefined);
    libav.terminate();
  });
  return {
    sink: { write: (data) => queue.write(data) },
    finish: async () => { queue.close(); await processing; if (processingError) throw processingError; },
    abort: (error = new Error("Descarga cancelada")) => { queue.fail(error); void processing; }
  };
}

async function runMux(libav: LibAVInstance): Promise<void> {
  let inputContext = 0;
  let outputContext = 0;
  let outputIo = 0;
  let packet = 0;
  try {
    const [demuxer, allStreams] = await libav.ff_init_demuxer_file(INPUT_NAME);
    inputContext = demuxer;
    const streams = allStreams.filter((stream) => stream.codec_type === libav.AVMEDIA_TYPE_VIDEO || stream.codec_type === libav.AVMEDIA_TYPE_AUDIO);
    if (!streams.length) throw new Error("LibAV no encontró pistas de audio o vídeo.");
    const [muxer, , io] = await libav.ff_init_muxer(
      { format_name: "mp4", filename: OUTPUT_NAME, open: true, codecpars: true },
      streams.map((stream) => [stream.codecpar, stream.time_base_num, stream.time_base_den])
    );
    outputContext = muxer;
    outputIo = io;
    const header = await libav.avformat_write_header(outputContext, 0);
    if (header < 0) throw new Error(`No se pudo abrir el MP4: ${await libav.ff_error(header)}`);
    packet = await libav.av_packet_alloc();
    const indexes = new Map(streams.map((stream, outputIndex) => [stream.index, outputIndex]));
    while (true) {
      const read = await libav.ff_read_frame_multi(inputContext, packet, { limit: 8 * 1024 * 1024, unify: true });
      const result = read[0];
      const packets = (read[1][0] ?? []).filter((item) => indexes.has(item.stream_index ?? -1));
      for (const item of packets) item.stream_index = indexes.get(item.stream_index ?? -1)!;
      if (packets.length) await libav.ff_write_multi(outputContext, packet, packets, false);
      if (result === libav.AVERROR_EOF) break;
      if (result < 0 && result !== -libav.EAGAIN) throw new Error(`Error procesando el stream: ${await libav.ff_error(result)}`);
    }
    const trailer = await libav.av_write_trailer(outputContext);
    if (trailer < 0) throw new Error(`No se pudo cerrar el MP4: ${await libav.ff_error(trailer)}`);
  } finally {
    if (packet) await libav.av_packet_free_js(packet).catch(() => undefined);
    if (inputContext) await libav.avformat_close_input_js(inputContext).catch(() => undefined);
    if (outputContext) await libav.ff_free_muxer(outputContext, outputIo).catch(() => undefined);
  }
}

class ByteQueue {
  private chunks: Uint8Array[] = [];
  private offset = 0;
  private bytes = 0;
  private ended = false;
  private error: Error | null = null;
  private readers: Array<() => void> = [];
  private writers: Array<() => void> = [];
  constructor(private readonly highWaterMark: number) {}
  async write(data: Uint8Array): Promise<void> {
    while (this.bytes >= this.highWaterMark && !this.error) await new Promise<void>((resolve) => this.writers.push(resolve));
    if (this.error) throw this.error;
    this.chunks.push(data.slice());
    this.bytes += data.byteLength;
    this.readers.splice(0).forEach((resolve) => resolve());
  }
  async read(length: number): Promise<Uint8Array | null> {
    while (!this.chunks.length && !this.ended && !this.error) await new Promise<void>((resolve) => this.readers.push(resolve));
    if (this.error) throw this.error;
    const chunk = this.chunks[0];
    if (!chunk) return null;
    const available = chunk.byteLength - this.offset;
    const count = Math.min(length, available);
    const result = chunk.slice(this.offset, this.offset + count);
    this.offset += count;
    this.bytes -= count;
    if (this.offset === chunk.byteLength) { this.chunks.shift(); this.offset = 0; }
    this.writers.splice(0).forEach((resolve) => resolve());
    return result;
  }
  close(): void { this.ended = true; this.readers.splice(0).forEach((resolve) => resolve()); }
  fail(error: Error): void { this.error = error; this.readers.splice(0).forEach((resolve) => resolve()); this.writers.splice(0).forEach((resolve) => resolve()); }
}
