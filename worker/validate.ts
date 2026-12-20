import type { Reference } from "../shared/contract";
export function parseLink(value: unknown): Reference | null {
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    !/^https:\/\/(?:www\.)?(?:instagram|facebook)\.com(?::443)?\/[a-zA-Z0-9_/?=.-]+$/i.test(
      value,
    ) ||
    value.includes("/.")
  )
    return null;
  const url = new URL(value);
  const path = value.slice(value.indexOf("/", 8));
  if (url.hostname.endsWith("instagram.com")) {
    const m = /^\/(p|reel)\/([\w-]{1,64})\/?$/.exec(path);
    return m
      ? {
          platform: "instagram",
          kind: m[1] === "p" ? "post" : "reel",
          id: m[2],
        }
      : null;
  }
  const platform = "facebook";
  const post = /^\/(\d{1,32})\/posts\/(\d{1,32})\/?$/.exec(path);
  if (post) return { platform, kind: "post", owner: post[1], id: post[2] };
  for (const [kind, pattern] of Object.entries({
    photo: /^\/photo\/?\?fbid=(\d{1,32})$/,
    video: /^\/watch\/?\?v=(\d{1,32})$/,
    album: /^\/media\/set\/?\?set=a\.(\d{1,32})$/,
    reel: /^\/reel\/(\d{1,32})\/?$/,
  })) {
    const m = pattern.exec(path);
    if (m) return { platform, kind: kind as Reference["kind"], id: m[1] };
  }
  return null;
}
export async function readBody(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    body = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return body + decoder.decode();
    size += value.length;
    if (size > 4096) {
      void reader.cancel().catch(() => {});
      return null;
    }
    body += decoder.decode(value, { stream: true });
  }
}
