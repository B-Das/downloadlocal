import { Hono } from "hono";
import { parseLink, readBody } from "./validate";
import { routeStatus } from "./adapters";
const app = new Hono();
app.all("/api/resolve", async (c) => {
  const req = c.req.raw;
  c.header("Cache-Control", "no-store");
  const fail = (status: 400 | 403 | 405 | 413 | 415 | 503, code: string) =>
    c.json({ error: { code, retryable: false } }, status);
  if (req.method !== "POST") {
    c.header("Allow", "POST");
    return fail(405, "METHOD_NOT_ALLOWED");
  }
  if (req.headers.get("origin") !== new URL(req.url).origin)
    return fail(403, "ACCESS_REQUIRED");
  if (
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
      req.headers.get("content-type") ?? "",
    )
  )
    return fail(415, "INVALID_TYPE");
  try {
    const raw = await readBody(req);
    if (raw === null) return fail(413, "TOO_LARGE");
    const body = JSON.parse(raw);
    if (!/^\s*\{\s*"url"\s*:\s*"(?:[^"\\]|\\.)*"\s*\}\s*$/.test(raw))
      return fail(400, "INVALID_LINK");
    const ref = parseLink(body.url);
    if (ref) return fail(503, routeStatus(ref));
  } catch {}
  return fail(400, "INVALID_LINK");
});
export default app;
