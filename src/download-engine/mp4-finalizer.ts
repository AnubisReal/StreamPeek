import { createLibAv } from "./libav-runtime";

const INPUT_NAME = "streampeek-input.mp4";
const OUTPUT_NAME = "streampeek-output.mp4";

export async function finalizeMp4(input: File, output: FileSystemFileHandle): Promise<void> {
  const libav = await createLibAv();
  let inputContext = 0;
  let outputContext = 0;
  let outputIo = 0;
  let packet = 0;
  try {
    await libav.mkreadaheadfile(INPUT_NAME, input);
    await libav.mkfsfhfile(OUTPUT_NAME, output);
    const demuxed = await libav.ff_init_demuxer_file(INPUT_NAME);
    inputContext = demuxed[0];
    const streams = demuxed[1].filter((stream) => stream.codec_type === libav.AVMEDIA_TYPE_VIDEO || stream.codec_type === libav.AVMEDIA_TYPE_AUDIO);
    if (!streams.length) throw new Error("El archivo temporal no contiene pistas de audio o vídeo.");

    const muxed = await libav.ff_init_muxer(
      { format_name: "mp4", filename: OUTPUT_NAME, open: true, codecpars: true },
      streams.map((stream) => [stream.codecpar, stream.time_base_num, stream.time_base_den])
    );
    outputContext = muxed[0];
    outputIo = muxed[2];
    const headerResult = await libav.avformat_write_header(outputContext, 0);
    if (headerResult < 0) throw new Error(`No se pudo crear la cabecera MP4: ${await libav.ff_error(headerResult)}`);

    packet = await libav.av_packet_alloc();
    if (!packet) throw new Error("No se pudo reservar memoria para finalizar el MP4.");
    const streamIndexes = new Map(streams.map((stream, outputIndex) => [stream.index, outputIndex]));
    while (true) {
      const read = await libav.ff_read_frame_multi(inputContext, packet, { limit: 16 * 1024 * 1024, unify: true });
      const result = read[0];
      const packets = (read[1][0] ?? []).filter((item) => streamIndexes.has(item.stream_index ?? -1));
      for (const item of packets) item.stream_index = streamIndexes.get(item.stream_index ?? -1)!;
      if (packets.length) await libav.ff_write_multi(outputContext, packet, packets, false);
      if (result === libav.AVERROR_EOF) break;
      if (result < 0 && result !== -libav.EAGAIN) throw new Error(`Error leyendo el MP4 temporal: ${await libav.ff_error(result)}`);
    }
    const trailerResult = await libav.av_write_trailer(outputContext);
    if (trailerResult < 0) throw new Error(`No se pudo cerrar el índice MP4: ${await libav.ff_error(trailerResult)}`);
  } finally {
    if (packet) await libav.av_packet_free_js(packet).catch(() => undefined);
    if (inputContext) await libav.avformat_close_input_js(inputContext).catch(() => undefined);
    if (outputContext) await libav.ff_free_muxer(outputContext, outputIo).catch(() => undefined);
    await libav.unlinkreadaheadfile(INPUT_NAME).catch(() => undefined);
    await libav.unlinkfsfhfile(OUTPUT_NAME).catch(() => undefined);
    libav.terminate();
  }
}
