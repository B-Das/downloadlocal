import {
  Input,
  BufferSource,
  MP4,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  EncodedAudioPacketSource,
  Output,
  Mp4OutputFormat,
  BufferTarget,
} from "mediabunny";
import type { Pair } from "../cloud/tracks";
async function input(url: string, limit: number) {
  const r = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    redirect: "error",
  });
  if (!r.ok || !r.body) throw Error();
  const reader = r.body.getReader();
  const bytes: BlobPart[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    limit -= value.length;
    if (limit < 0) {
      await reader.cancel();
      throw Error();
    }
    bytes.push(value.slice().buffer);
  }
  return new Input({
    formats: [MP4],
    source: new BufferSource(await new Blob(bytes).arrayBuffer()),
  });
}
export async function combine(pair: Pair) {
  const [vi, ai] = await Promise.all([
    input(pair.video, 96000000),
    input(pair.audio, 12000000),
  ]);
  try {
    const v = await vi.getPrimaryVideoTrack(),
      a = await ai.getPrimaryAudioTrack();
    if (!v || !a) throw Error();
    const vc = await v.getDecoderConfig(),
      ac = await a.getDecoderConfig();
    const videoCodec = await v.getCodec(),
      audioCodec = await a.getCodec();
    if (!vc || !ac || !videoCodec || !audioCodec) throw Error();
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: "in-memory" }),
      target: new BufferTarget(),
    });
    const video = new EncodedVideoPacketSource(videoCodec),
      audio = new EncodedAudioPacketSource(audioCodec);
    output.addVideoTrack(video);
    output.addAudioTrack(audio);
    await output.start();
    await Promise.all([
      (async () => {
        let first = true;
        for await (const packet of new EncodedPacketSink(v).packets()) {
          await video.add(packet, first ? { decoderConfig: vc } : undefined);
          first = false;
        }
        if (first) throw Error();
        video.close();
      })(),
      (async () => {
        let first = true;
        for await (const packet of new EncodedPacketSink(a).packets()) {
          await audio.add(packet, first ? { decoderConfig: ac } : undefined);
          first = false;
        }
        if (first) throw Error();
        audio.close();
      })(),
    ]);
    await output.finalize();
    return new Blob([output.target.buffer!], { type: "video/mp4" });
  } finally {
    vi.dispose();
    ai.dispose();
  }
}
