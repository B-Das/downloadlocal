import { tracks, type Pair } from "./tracks";
type Row = Record<string, any>;
type Item = {
  photoId?: string;
  pair?: Pair;
  url: string;
  kind: "photo" | "video";
  width?: number;
  height?: number;
};
const fb = "https://www.facebook.com";
export function target(raw: string) {
  if (typeof raw !== "string" || raw.length > 2048) throw Error();
  const u = new URL(raw);
  if (u.protocol !== "https:" || u.username || u.password || u.port)
    throw Error();
  const path = u.pathname;
  if (/^(www\.|m\.)?instagram\.com$/.test(u.hostname)) {
    const m = /^\/(?:[\w.]+\/)?(p|reels?)\/([\w-]{1,64})\/?$/.exec(path);
    if (m)
      return (
        "https://www.instagram.com/" +
        (m[1] === "p" ? "p" : "reel") +
        "/" +
        m[2] +
        "/"
      );
  }
  if (!/^(www\.|m\.|web\.)?facebook\.com$/.test(u.hostname)) throw Error();
  const id = (key: string) => {
    const v = u.searchParams.get(key) || "";
    if (!/^\d{1,32}$/.test(v) || u.searchParams.getAll(key).length !== 1)
      throw Error();
    return v;
  };
  if (/^\/photo(?:\.php)?\/?$/.test(path))
    return (
      fb +
      "/photo/?fbid=" +
      id("fbid") +
      "&set=" +
      (u.searchParams.get("set")?.match(/^(?:a|pcb)[.]\d{1,32}$/)?.[0] || "")
    );
  if (/^\/watch\/?$/.test(path)) return fb + "/watch/?v=" + id("v");
  if (/^\/(?:permalink|story)\.php$/.test(path)) {
    const story = u.searchParams.get("story_fbid") || "";
    if (/^(?:pfbid[\w-]{1,180}|\d{1,32})$/.test(story))
      return fb + "/permalink.php?story_fbid=" + story + "&id=" + id("id");
  }
  if (
    /^\/(?:share\/(?:[prv]\/)?[\w-]+|reel\/\d+|(?:[\w.-]+\/)?videos\/(?:[\w.-]+\/)?\d+|[\w.-]+\/posts\/[\w-]+)\/?$/.test(
      path,
    )
  )
    return fb + path;
  throw Error();
}
export function allowed(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 4096) return false;
  try {
    const u = new URL(raw);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      /\.(?:fbcdn\.net|cdninstagram\.com|fbsbx\.com)$/.test(u.hostname)
    );
  } catch {
    return false;
  }
}
function* rows(html: string, needle: string): Generator<Row> {
  let pos = 0;
  while ((pos = html.indexOf('<script type="application/json"', pos)) >= 0) {
    const start = html.indexOf(">", pos) + 1;
    const end = html.indexOf("</script>", start);
    if (!start || end < 0) return;
    pos = end + 9;
    if (end - start > 450000) continue;
    const block = html.slice(start, end);
    if (!block.includes(needle)) continue;
    let queue: Row[];
    try {
      queue = [JSON.parse(block)];
    } catch {
      continue;
    }
    while (queue.length) {
      const x = queue.pop();
      if (!x || typeof x !== "object") continue;
      if (!Array.isArray(x)) yield x;
      for (const k in x)
        if ((x as Row)[k] && typeof (x as Row)[k] === "object")
          queue.push((x as Row)[k]);
    }
  }
}
function best(list: Row[], ratio?: number): Item | undefined {
  let result: Item | undefined,
    area = 0;
  for (const a of list) {
    const url = a?.uri || a?.url;
    if (!a?.width || !a.height || a.width * a.height <= area || !allowed(url))
      continue;
    if (ratio && Math.abs(a.width / a.height / ratio - 1) > 0.015) continue;
    area = a.width * a.height;
    result = { kind: "photo", url, width: a.width, height: a.height };
  }
  return result;
}
export class InstagramRestriction extends Error {}

function instagram(html: string, code: string) {
  for (const post of rows(html, code)) {
    if (post.code !== code) continue;
    if (post.if_not_gated_logged_out === null && post.gating_ruling) {
      const age = /age[- ]restricted/i.test(post.gating_ruling.title || "");
      throw new InstagramRestriction(age ? "AGE_RESTRICTED" : "ACCESS_REQUIRED");
    }
    if (!post.media_type) continue;
    const items: Item[] = [];
    for (const node of (post.carousel_media || [post]).slice(0, 30)) {
      if (node.media_type === 2 || node.video_versions?.length) {
        const v = node.video_versions?.find((a: Row) => allowed(a.url));
        if (v)
          items.push({
            kind: "video",
            url: v.url,
            pair: tracks(node.video_dash_manifest, allowed),
          });
      } else {
        const item = best(
          node.image_versions2?.candidates || [],
          node.original_width / node.original_height,
        );
        if (item) items.push(item);
        else {
          const a = node.image_versions2?.candidates?.find(
            (x: Row) =>
              allowed(x.url) &&
              !/(^|_)c\d+\./.test(new URL(x.url).searchParams.get("stp") || ""),
          );
          if (a) items.push({ kind: "photo", url: a.url });
        }
      }
    }
    if (items.length) return items;
  }
  return [];
}
function facebook(
  html: string,
  u: URL,
  only?: { post: string; photo: string },
) {
  const photo = u.searchParams.get("fbid");
  const video =
    u.searchParams.get("v") ||
    u.pathname.match(/\/(?:reel|videos)\/(?:[^/]+\/)?(\d+)\/?$/)?.[1];
  const canonical = html.match(/<meta property="og:url" content="([^"]+)/)?.[1];
  const post = canonical?.match(/\/posts\/(?:[^/]+\/)?(\d+)\/?$/)?.[1];
  if (only && post !== only.post) return { ids: [], items: [] };
  const requested =
    u.pathname.match(/\/posts\/(\d+)\/?$/)?.[1] ||
    u.searchParams.get("story_fbid");
  if (
    !photo &&
    !video &&
    (!post || (requested && /^\d+$/.test(requested) && requested !== post))
  )
    return { ids: [], items: [] };
  const ids = new Set<string>(photo ? [photo] : []);
  const images = new Map<string, Row[]>();
  for (const x of rows(html, photo || video || post!)) {
    if (video) {
      if (String(x.id) === video)
        for (const url of [x.browser_native_hd_url, x.browser_native_sd_url])
          if (allowed(url))
            return {
              ids: [],
              items: [
                {
                  kind: "video" as const,
                  url,
                  pair: tracks(x.dash_manifest_xml_string, allowed),
                },
              ],
            };
      continue;
    }
    if (!photo && String(x.post_id) === post && Array.isArray(x.attachments)) {
      for (const a of x.attachments)
        for (const n of a?.all_subattachments?.nodes || [a]) {
          const m = n?.media;
          if (m?.__typename === "Photo" && /^\d+$/.test(m.id) && ids.size < 30)
            ids.add(String(m.id));
        }
    }
    if (x.id)
      for (const k of [
        "image",
        "photo_image",
        "viewer_image",
        "large_image",
        "original_image",
        "full_image",
      ]) {
        if (!(x as Row)[k]?.uri) continue;
        const key = String(x.id);
        if (!images.has(key)) images.set(key, []);
        images.get(key)!.push((x as Row)[k]);
      }
  }
  return {
    ids: [...ids],
    items: [...ids]
      .filter((id) => !only || only.photo === id)
      .map((id) => {
        const item = best(images.get(id) || []);
        if (item) item.photoId = id;
        return item;
      })
      .filter((x): x is Item => !!x),
  };
}
class LoginRequired extends Error {}
export async function resolveMedia(link: string, desktop = true) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 19000);
  async function page(
    url: string,
    redirect = true,
    browser = false,
  ): Promise<{ html: string; u: URL }> {
    const r = await fetch(url, {
      redirect: "manual",
      signal: ctrl.signal,
      headers:
        browser && desktop
          ? {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36",
              Accept:
                "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
              "Accept-Language": "en-us,en;q=0.5",
              "Sec-Fetch-Mode": "navigate",
            }
          : {
              "User-Agent": "Still/1.0 (Cloudflare Workers)",
              Accept: "text/html",
              "Accept-Language": "en-US,en;q=0.9",
            },
    });

    if (
      redirect &&
      url.startsWith(fb + "/") &&
      r.status >= 300 &&
      r.status < 400
    ) {
      await r.body?.cancel();
      const dest = new URL(r.headers.get("location") || "", url);
      if (dest.pathname.startsWith("/login")) throw new LoginRequired();
      const next = target(dest.href);
      if (next.startsWith(fb + "/") && !next.startsWith(fb + "/share/"))
        return page(next, false, browser);
    }

    if (!r.ok || !r.body) throw Error();
    const reader = r.body.getReader(),
      decoder = new TextDecoder();
    let html = "",
      remaining = 1050000;
    while (remaining > 0) {
      const { value, done } = await reader.read();
      if (done) break;
      html += decoder.decode(value.subarray(0, remaining), { stream: true });
      remaining -= value.length;
    }
    if (remaining <= 0) void reader.cancel().catch(() => {});

    return { html, u: new URL(url) };
  }
  try {
    const initial = new URL(link);
    if (initial.hostname === "www.instagram.com") {
      const code = initial.pathname.split("/")[2];
      if (desktop) {
        try {
          const pageData = await page(
            "https://www.instagram.com/p/" + code + "/",
            false,
            true,
          );
          const items = instagram(pageData.html, code);
          if (items.length) return items;
        } catch (error) {
          if (error instanceof InstagramRestriction) throw error;
        }
      }
      return instagram((await page(link)).html, code);
    }
    let u = initial;
    if (u.pathname.startsWith("/share/")) {
      const r = await fetch(link, {
        redirect: "manual",
        signal: ctrl.signal,
        headers: { "User-Agent": "Still/1.0 (Cloudflare Workers)" },
      });
      await r.body?.cancel();
      if (!r.headers.has("location")) throw Error();
      u = new URL(target(new URL(r.headers.get("location")!, link).href));
      if (u.origin !== fb || u.pathname.startsWith("/share/")) throw Error();
    }
    const video =
      u.searchParams.get("v") ||
      u.pathname.match(/\/(?:reel|videos)\/(?:[^/]+\/)?(\d+)\/?$/)?.[1];
    if (video && desktop) {
      try {
        const p = await page(fb + "/watch/?v=" + video, true, true);
        const hd = facebook(p.html, new URL(fb + "/watch/?v=" + video)).items;
        if (hd[0]?.pair) return hd;
      } catch (e) {}
    }
    let photoLogin = false;
    let only: { post: string; photo: string } | undefined;
    let numeric: URL | undefined;
    async function read(url: URL, browser: boolean) {
      try {
        const p = await page(url.href, true, browser);
        const match = p.html.match(
          /<meta property="og:url" content="https:\/\/www\.facebook\.com\/([\w.]+)\/posts\/(?:[^/"]+\/)?(\d+)\/?"/,
        );
        if (match && !numeric && !video && !url.searchParams.has("fbid")) {
          const requested =
            u.pathname.match(/\/posts\/(\d+)\/?$/)?.[1] ||
            u.searchParams.get("story_fbid");
          if (!requested || !/^\d+$/.test(requested) || requested === match[2])
            numeric = new URL(fb + "/" + match[1] + "/posts/" + match[2] + "/");
        }
        return facebook(p.html, url, only);
      } catch (err) {
        if (err instanceof LoginRequired && url.searchParams.has("fbid"))
          photoLogin = true;
        return { ids: [] as string[], items: [] as Item[] };
      }
    }
    async function lookupPhoto(url: URL) {
      const key = url.searchParams.get("fbid")!;
      // Facebook's public object permalink can supply the album context
      // omitted from a bare fbid. Only follow a same-photo canonical link.
      if (!url.searchParams.get("set")?.startsWith("a.")) {
        try {
          const canonical = await fetch(fb + "/" + key, {
            redirect: "manual",
            signal: ctrl.signal,
            headers: { "User-Agent": "Still/1.0 (Cloudflare Workers)" },
          });
          await canonical.body?.cancel();
          if (
            canonical.status >= 300 &&
            canonical.status < 400 &&
            canonical.headers.has("location")
          ) {
            const next = new URL(
              target(new URL(canonical.headers.get("location")!, fb).href),
            );
            if (
              next.origin === fb &&
              next.searchParams.get("fbid") === key &&
              next.searchParams.get("set")?.startsWith("a.")
            )
              url = next;
          }
        } catch {}
      }
      let found = await read(url, true);
      if (!photoLogin && !found.items.length && desktop)
        found = await read(url, false);
      if (!photoLogin && !found.items.length) {
        const id = url.searchParams.get("fbid");
        found = await read(new URL(fb + "/photo.php?fbid=" + id), true);
        if (!photoLogin && !found.items.length)
          found = await read(new URL(fb + "/photo/?fbid=" + id), false);
      }
      return found.items;
    }
    const photo = u.searchParams.get("fbid");
    if (photo) {
      const direct = await lookupPhoto(u);
      const parent = u.searchParams
        .get("set")
        ?.match(/^pcb[.](\d{1,32})$/)?.[1];
      if (direct.length || !parent) return direct;
      // Only use a public parent post if its canonical ID and attachment both match.
      only = { photo, post: parent };
      u = new URL(fb + "/" + parent);
    }
    let result = await read(u, false);
    if (!result.items.length && desktop) result = await read(u, true);
    if (!result.items.length && !video && !photo) {
      const story = u.searchParams.get("story_fbid"),
        owner = u.searchParams.get("id");
      if (story && owner)
        result = await read(
          new URL(fb + "/" + owner + "/posts/" + story + "/"),
          false,
        );
      else if (u.pathname.includes("/posts/"))
        result = await read(
          new URL(fb + u.pathname.replace(/\/?$/, "/")),
          false,
        );
    }
    if (!result.items.length && numeric && numeric.href !== u.href)
      result = await read(numeric, false);
    if (!video && !only && !result.items.length && numeric) {
      const id = numeric.pathname.split("/").filter(Boolean).at(-1);
      if (id && /^\d+$/.test(id))
        result = await read(new URL(fb + "/" + id), false);
    }
    const { ids, items } = result;
    if (ids.length === 1 && !photo) {
      const detail = new URL(fb + "/photo/?fbid=" + ids[0] + "&set=");
      const large = (await lookupPhoto(detail))[0];

      if (large && (large.width || 0) > (items[0]?.width || 0)) return [large];
    }
    return items;
  } finally {
    clearTimeout(timer);
  }
}
