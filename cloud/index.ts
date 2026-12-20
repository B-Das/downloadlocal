import { Hono } from "hono";
import { preview, previewLink } from "./preview";

import { readBody } from "../worker/validate";
import { target, resolveMedia, InstagramRestriction } from "./source";
type Env = {
  DEPLOY_COMMIT?: string;
  RESOLVE_LIMIT: {
    limit(options: { key: string }): Promise<{ success: boolean }>;
  };
  ASSETS: { fetch: (req: Request) => Promise<Response> };
};
const app = new Hono<{ Bindings: Env }>();
app.get("/api/preview/:id", (c) => preview(c.req.raw, c.req.param("id")));
app.post("/api/resolve", async (c) => {
  const r = c.req.raw;
  c.header("Cache-Control", "private, no-store");
  if (c.env.DEPLOY_COMMIT) c.header("X-Deploy-Commit", c.env.DEPLOY_COMMIT);
  if (
    r.headers.get("origin") !== new URL(r.url).origin ||
    r.headers.get("content-type") !== "application/json"
  )
    return c.json({ error: true }, 403);
  const client = r.headers.get("cf-connecting-ip") || "local";
  const key = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(client + "|" + Math.floor(Date.now() / 3600000)),
  );
  if (
    !(
      await c.env.RESOLVE_LIMIT.limit({
        key: Array.from(new Uint8Array(key)).join("-"),
      })
    ).success
  ) {
    c.header("Retry-After", "60");
    return c.json({ error: true }, 429);
  }
  let url;
  try {
    url = target(JSON.parse((await readBody(r)) || "").url);
  } catch {
    return c.json({ error: true }, 400);
  }
  try {
    const media = await resolveMedia(url);
    if (media.length)
      return c.json({
        items: await Promise.all(
          media.map(async ({ url, ...rest }) => ({
            ...rest,
            id: crypto.randomUUID().slice(0, 8),
            preview:
              rest.kind === "video"
                ? await previewLink(new URL(r.url).origin, url).catch(() => url)
                : url,
            download: url,
          })),
        ),
      });
  } catch (error) {
    if (error instanceof InstagramRestriction)
      return c.json({ error: true, code: error.message, source: url }, 403);
  }
  return c.json(
    { error: true, photo: url.startsWith("https://www.facebook.com/photo/") },
    422,
  );
});
app.get("*", (c) => c.env.ASSETS.fetch(c.req.raw));
export default app;
