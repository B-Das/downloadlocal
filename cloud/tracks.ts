export type Pair = {
  video: string;
  audio: string;
  width: number;
  height: number;
};
export function tracks(
  xml: unknown,
  allowed: (url: unknown) => boolean,
): Pair | undefined {
  if (
    typeof xml !== "string" ||
    xml.length > 300000 ||
    xml.includes("ContentProtection")
  )
    return;
  const list = [];
  for (const [, attrs, body] of xml.matchAll(
    /<Representation\b([^>]+)>([\s\S]*?)<\/Representation>/g,
  )) {
    const url = body
      .match(/<BaseURL[^>]*>([^<]+)</)?.[1]
      ?.replaceAll("&amp;", "&");
    if (!url || !allowed(url)) continue;
    const a = Object.fromEntries(
      [...attrs.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]),
    );
    list.push({
      url,
      width: +a.width,
      height: +a.height,
      rate: +a.bandwidth,
      codec: a.codecs,
    });
  }
  const audio = list
    .filter((x) => /^mp4a/.test(x.codec))
    .sort((a, b) => b.rate - a.rate)[0];
  const v = list
    .filter(
      (x) => x.width > 0 && x.height > 0 && /^(vp09|av01|avc1)/.test(x.codec),
    )
    .sort(
      (a, b) => b.width * b.height - a.width * a.height || b.rate - a.rate,
    )[0];
  if (audio && v && Math.min(v.width, v.height) > 720)
    return { video: v.url, audio: audio.url, width: v.width, height: v.height };
}
