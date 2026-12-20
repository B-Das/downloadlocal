import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { imageSize } from "image-size";
import { canonical, instagramAccessDenied, prepare } from "./source.mjs";
import { serveFile } from "./range.mjs";
const entries = new Map();
const host = "127.0.0.1:8788";
let active = 0;
async function remote(item, req, res, download, signal) {
  for (const source of item.sources) {
    try {
      const u = new URL(source);
      if (
        u.protocol !== "https:" ||
        u.port ||
        u.username ||
        u.password ||
        !/\.(fbcdn\.net|cdninstagram\.com|fbsbx\.com)$/.test(u.hostname)
      )
        continue;
      const video = item.kind === "video";
      const range = video && req.headers.range;
      const r = await fetch(u, {
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
        headers: range ? { Range: range } : {},
      });
      const mime = r.headers.get("content-type")?.split(";")[0];
      const ext = video
        ? mime === "video/mp4"
          ? "mp4"
          : null
        : {
            "image/jpeg": "jpg",
            "image/png": "png",
            "image/webp": "webp",
            "image/avif": "avif",
          }[mime];
      if (!r.ok || !ext) {
        await r.body?.cancel();
        continue;
      }
      let bytes;
      if (!video) {
        const parts = [];
        let total = 0;
        for await (const chunk of r.body) {
          total += chunk.length;
          if (total > 32000000) throw Error();
          parts.push(chunk);
        }
        bytes = Buffer.concat(parts);
        const info = imageSize(bytes);
        if (info.width !== item.width || info.height !== item.height) continue;
      }
      res.setHeader("Content-Type", mime);
      if (download)
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="Still-' + item.id + "." + ext + '"',
        );
      if (bytes) return res.end(bytes);
      for (const key of ["content-range", "accept-ranges", "content-length"])
        if (r.headers.has(key)) res.setHeader(key, r.headers.get(key));
      res.writeHead(r.status);
      return await pipeline(r.body, res);
    } catch {
      if (res.headersSent || signal.aborted) break;
    }
  }
  throw Error();
}
createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  const fail = (status, details = {}) => {
    if (res.headersSent) return res.destroy();
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: true, ...details }));
  };
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  try {
    if (
      req.headers.host !== host ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      return fail(403);
    if (req.url === "/api/resolve" && req.method === "POST") {
      if (
        req.headers.origin !== "http://" + host ||
        req.headers["content-type"] !== "application/json"
      )
        return fail(403);
      if (active >= 2) return fail(429);
      let raw = "";
      for await (const part of req.setEncoding("utf8")) {
        raw += part;
        if (raw.length > 4096) return fail(413);
      }
      let url;
      try {
        url = canonical(JSON.parse(raw).url);
      } catch {
        return fail(400);
      }
      active++;
      try {
        const items = await prepare(url, controller.signal);
        const result = items.map((item) => {
          const key = randomUUID();
          item.id = key.slice(0, 8);
          entries.set(key, item);
          setTimeout(() => entries.delete(key), 600000).unref();
          return {
            id: item.id,
            kind: item.kind,
            width: item.width,
            height: item.height,
            preview: "/media/" + key,
            download: "/download/" + key,
          };
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ items: result }));
      } catch (error) {
        if (instagramAccessDenied(url, error))
          return fail(403, { code: "ACCESS_REQUIRED", source: url.href });
        throw error;
      } finally {
        active--;
      }
      return;
    }
    if (req.method !== "GET") return fail(405);
    const m = /^\/(media|download)\/([\da-f-]+)$/.exec(req.url);
    if (m) {
      const item = entries.get(m[2]);
      if (!item) return fail(410);
      const save = m[1] === "download";
      return item.file
        ? await serveFile(req, res, item, save)
        : await remote(item, req, res, save, controller.signal);
    }
    if (req.url !== "/" && !/^\/assets\/[\w.-]+\.(js|css)$/.test(req.url))
      return fail(404);
    const data = await readFile(
      req.url === "/" ? "dist/index.html" : "dist" + req.url,
    );
    res.setHeader(
      "Content-Type",
      req.url === "/"
        ? "text/html"
        : req.url.endsWith(".js")
          ? "text/javascript"
          : "text/css",
    );
    res.end(data);
  } catch {
    fail(422);
  }
}).listen(8788, "127.0.0.1", () => console.log("Still local · http://" + host));
