import { allowed } from "./source";

function cache() {
  return (caches as CacheStorage & { default: Cache }).default;
}
function key(origin: string, id: string) {
  return new Request(origin + "/internal/preview/" + id);
}

export async function previewLink(origin: string, url: string) {
  const id = crypto.randomUUID();
  await cache().put(
    key(origin, id),
    new Response(url, { headers: { "Cache-Control": "max-age=600" } }),
  );
  return "/api/preview/" + id;
}

export async function preview(req: Request, id: string) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
  });
  const fail = (status: number) => new Response(null, { status, headers });
  if (
    !/^[a-f0-9-]{36}$/.test(id) ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return fail(403);
  const range = req.headers.get("range");
  if (range !== null && !/^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range))
    return fail(416);
  try {
    const stored = await cache().match(key(new URL(req.url).origin, id));
    const url = await stored?.text();
    if (!allowed(url)) return fail(410);
    const response = await fetch(url, {
      redirect: "manual",
      headers: range ? { Range: range } : {},
      signal: req.signal,
    });
    if (
      ![200, 206].includes(response.status) ||
      response.headers.get("content-type")?.split(";")[0] !== "video/mp4"
    ) {
      await response.body?.cancel();
      return fail(response.status === 416 ? 416 : 502);
    }
    headers.set("Content-Type", "video/mp4");
    for (const name of ["content-range", "accept-ranges", "content-length"]) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return fail(502);
  }
}
