import { expect, test, vi } from "vitest";
import app from "../worker";
import { parseLink } from "../worker/validate";
const origin = "https://local.test";
const send = (body: BodyInit, site = origin, type = "application/json") =>
  app.request(origin + "/api/resolve", {
    method: "POST",
    headers: { origin: site, "content-type": type },
    body,
    duplex: "half",
  } as RequestInit);
test("recognizes all route patterns without upstream traffic", async () => {
  const spy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error());
  try {
    for (const path of [
      "instagram.com/p/abc_1/",
      "www.instagram.com/reel/a",
      "facebook.com/photo/?fbid=123",
      "facebook.com/reel/2",
      "facebook.com/watch?v=1",
      "facebook.com/12/posts/34",
      "facebook.com/media/set/?set=a.1",
    ]) {
      const response = await send(JSON.stringify({ url: "https://" + path }));
      expect(response.status).toBe(503);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({
        error: { code: "DISABLED", retryable: false },
      });
    }
    expect(spy).not.toHaveBeenCalled();
  } finally {
    spy.mockRestore();
  }
});
test("rejects ambiguous references", () => {
  for (const path of [
    "instagram.com.evil/p/a",
    "instagram.com:8443/p/a",
    "user@instagram.com/p/a",
    "instagram.com/p/a#",
    "instagram.com/p/a%2Fb",
    "instagram.com/x/../p/a",
    "facebook.com/watch?v=1&v=2",
    "facebook.com/reel/x",
    "instagram.com/p/a?utm=1",
  ])
    expect(parseLink("https://" + path)).toBeNull();
});
test("enforces request boundary", async () => {
  expect((await app.request(origin + "/api/resolve")).status).toBe(405);
  expect((await send("{}", "https://other.test")).status).toBe(403);
  expect((await send("{}", origin, "text/plain")).status).toBe(415);
  for (const body of [
    "{",
    "{}",
    '{"url":"x","url":"https://instagram.com/p/a"}',
    '{"url":"https://instagram.com/p/a","extra":1}',
  ])
    expect((await send(body)).status).toBe(400);
  expect(
    (
      await send(
        new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(4096));
            c.enqueue(new Uint8Array(1));
            c.close();
          },
        }),
      )
    ).status,
  ).toBe(413);
});
