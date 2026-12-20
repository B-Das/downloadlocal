import { stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
export async function serveFile(req, res, entry, download) {
  const { size } = await stat(entry.file);
  const headers = {
    "Content-Type": entry.mime,
    "Cache-Control": "private, no-store",
    "Accept-Ranges": "bytes",
  };
  if (download)
    headers["Content-Disposition"] =
      'attachment; filename="saved-' + entry.id + "." + entry.ext + '"';
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
  if (start > end)
    return res.writeHead(416, { "Content-Range": "bytes */" + size }).end();
  if (range)
    headers["Content-Range"] = "bytes " + start + "-" + end + "/" + size;
  res.writeHead(range ? 206 : 200, {
    ...headers,
    "Content-Length": end - start + 1,
  });
  await pipeline(createReadStream(entry.file, { start, end }), res);
}
