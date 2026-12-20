import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve, join } from "node:path";
import { mkdir, mkdtemp, rm, readdir } from "node:fs/promises";
const run = promisify(execFile);
export function instagramAccessDenied(url, error) {
  return (
    url.hostname === "www.instagram.com" &&
    /ERROR: \[Instagram\] [\w-]+: This content isn't available to everyone/i.test(
      error?.stderr || "",
    )
  );
}
export function canonical(value) {
  if (typeof value !== "string" || value.length > 2048) throw Error();
  const u = new URL(value);
  if (u.protocol !== "https:" || u.port || u.username || u.password)
    throw Error();
  const p = u.pathname;
  if (/^(?:www\.|m\.)?instagram\.com$/.test(u.hostname)) {
    const m = /^\/(?:[\w.]+\/)?(p|reels?)\/([\w-]{1,64})\/?$/.exec(p);
    if (m)
      return new URL(
        "https://www.instagram.com/" +
          (m[1] === "p" ? "p" : "reel") +
          "/" +
          m[2] +
          "/",
      );
  }
  if (!/^(?:www\.|m\.|web\.)?facebook\.com$/.test(u.hostname)) throw Error();
  const base = "https://www.facebook.com";
  const param = (k) => {
    const v = u.searchParams.get(k);
    if (
      !(
        k === "story_fbid" ? /^(?:pfbid[\w-]{1,180}|\d{1,32})$/ : /^\d{1,32}$/
      ).test(v || "") ||
      u.searchParams.getAll(k).length !== 1
    )
      throw Error();
    return v;
  };
  if (/^\/photo(?:\.php)?\/?$/.test(p))
    return new URL(base + "/photo/?fbid=" + param("fbid"));
  if (/^\/watch\/?$/.test(p)) return new URL(base + "/watch/?v=" + param("v"));
  if (/^\/(?:permalink|story)\.php$/.test(p))
    return new URL(
      base +
        "/permalink.php?story_fbid=" +
        param("story_fbid") +
        "&id=" +
        param("id"),
    );
  if (
    /^\/(?:share\/(?:[prv]\/)?[\w-]+|reel\/\d+|(?:[\w.-]+\/)?videos\/(?:[\w.-]+\/)?\d+|[\w.-]+\/posts\/[\w-]+|groups\/[\w.-]+\/(?:permalink|posts)\/\d+)\/?$/.test(
      p,
    )
  )
    return new URL(base + p);
  throw Error();
}
const mime = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  png: "image/png",
  mp4: "video/mp4",
  webm: "video/webm",
  mkv: "video/x-matroska",
};
export async function prepare(u, signal) {
  for (let i = 0; i < 4 && u.pathname.startsWith("/share/"); i++) {
    const r = await fetch(u, {
      redirect: "manual",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
    await r.body?.cancel();
    if (!r.headers.get("location")) throw Error();
    const next = canonical(new URL(r.headers.get("location"), u).href);
    if (next.hostname !== u.hostname) throw Error();
    u = next;
  }
  if (u.pathname.startsWith("/share/")) throw Error();
  const ig = u.hostname === "www.instagram.com";
  const photo = ig
    ? u.pathname.startsWith("/p/")
    : /\/(photo\/|posts\/|permalink)/.test(u.pathname);
  await mkdir(".local-media", { recursive: true });
  const dir = await mkdtemp(resolve(".local-media", "job-"));
  const clear = () =>
    rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  const python = async (args) =>
    (
      await run("python", ["-B", ...args], {
        signal,
        cwd: dir,
        windowsHide: true,
        timeout: 300000,
        maxBuffer: 8388608,
        env: { ...process.env, PYTHONPATH: resolve(".vendor") },
      })
    ).stdout;
  try {
    let items;
    if (photo) {
      try {
        const metadata = await python(
          ig
            ? [resolve("local/public_photo.py"), "embed", u.href]
            : [
                resolve("local/facebook_post.py"),
                "--config-ignore",
                "--retries",
                "1",
                "--range",
                "1-30",
                "-D",
                ".",
                "--",
                u.href,
              ],
        );
        items = JSON.parse(metadata)
          .slice(0, 30)
          .map((x) => ({
            kind: x.type,
            width: x.width,
            height: x.height,
            sources: [x.url, ...x.alternatives],
          }));
      } catch (e) {
        if (!ig || signal.aborted) throw e;
      }
    }
    if (!items) {
      await python([
        "-m",
        "yt_dlp",
        "--ignore-config",
        "--no-cache-dir",
        "--no-playlist",
        "--playlist-end",
        "30",
        "--use-extractors",
        ig ? "(?i)^instagram.*$" : "(?i)^facebook.*$",
        "--socket-timeout",
        "15",
        "--retries",
        "1",
        "--no-progress",
        "--match-filter",
        "!is_live",
        "-S",
        "res,fps,br",
        "-f",
        "bv*+ba/b",
        "--merge-output-format",
        "mp4",
        "-o",
        "%(autonumber)03d.%(ext)s",
        "--",
        u.href,
      ]);
      items = (await readdir(dir))
        .sort()
        .filter((n) => /^\d+\.(mp4|webm|mkv)$/.test(n))
        .map((n) => {
          const ext = n.split(".").pop();
          return { kind: "video", file: join(dir, n), ext, mime: mime[ext] };
        });
    }
    if (!items.length) throw Error();
    setTimeout(clear, 601000).unref();
    return items;
  } catch (e) {
    await clear();
    throw e;
  }
}
