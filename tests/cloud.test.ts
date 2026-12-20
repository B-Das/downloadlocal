import { test, expect, vi, afterEach } from "vitest";
import app from "../cloud";
import { allowed, target, resolveMedia } from "../cloud/source";
afterEach(() => vi.unstubAllGlobals());
test("public assets and local throttling without credentials", async () => {
  const env = {
    ASSETS: { fetch: async () => new Response("OK") },
    RESOLVE_LIMIT: { limit: async () => ({ success: false }) },
  };
  expect((await app.request("https://test/", {}, env)).status).toBe(200);
  const post = (origin: string) =>
    app.request(
      "https://test/api/resolve",
      {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: "{}",
      },
      env,
    );
  expect((await post("https://other")).status).toBe(403);
  expect((await post("https://test")).status).toBe(429);
});
test("confines source and delivery hosts", () => {
  expect(allowed("https://x.fbcdn.net/media")).toBe(true);
  for (const url of [
    "https://x.fbcdn.net.evil.com/",
    "https://facebook.com.evil.com/share/p/a",
    "https://user@www.instagram.com/p/a",
    "http://www.instagram.com/p/a",
    "https://www.facebook.com/login",
  ]) {
    expect(allowed(url)).toBe(false);
    expect(() => target(url)).toThrow();
  }
});
test("rejects redirects outside Facebook", async () => {
  const mock = vi.fn(async () => Response.redirect("https://example.org"));
  vi.stubGlobal("fetch", mock);
  await expect(
    resolveMedia(target("https://facebook.com/share/p/a/")),
  ).rejects.toThrow();
  expect(mock).toHaveBeenCalledTimes(1);
});
test("Instagram skips unrelated rows and cropped variants", async () => {
  const script = [
    { code: "wrong", media_type: 1 },
    {
      code: "actual",
      media_type: 1,
      image_versions2: {
        candidates: [
          { url: "https://x.fbcdn.net/crop?stp=c0.120" },
          { url: "https://x.fbcdn.net/full" },
        ],
      },
    },
  ];
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        '<script type="application/json">' +
          JSON.stringify(script) +
          "</script>",
      ),
  );
  expect(await resolveMedia(target("https://instagram.com/p/actual/"))).toEqual(
    [{ url: "https://x.fbcdn.net/full", kind: "photo" }],
  );
});
test("Facebook keeps only canonical attachments and honors node order", async () => {
  const nodes = ["5", "2", "5"].map((id) => ({
    media: {
      id,
      __typename: "Photo",
      image: { uri: "https://x.fbcdn.net/" + id, width: 800, height: 900 },
    },
  }));
  const script = [
    { post_id: "123", attachments: [{ all_subattachments: { nodes } }] },
    {
      post_id: "234",
      attachments: [{ media: { id: "9", __typename: "Photo" } }],
    },
  ];
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        '<meta property="og:url" content="https://www.facebook.com/12/posts/123/"><script type="application/json">' +
          JSON.stringify(script) +
          "</script>",
      ),
  );
  expect(
    (await resolveMedia(target("https://facebook.com/12/posts/123/"))).map(
      (i) => i.url,
    ),
  ).toEqual(["https://x.fbcdn.net/5", "https://x.fbcdn.net/2"]);
});

import { tracks } from "../cloud/tracks";
test("chooses highest video with a separate audio track and rejects silent or protected input", () => {
  const video = (width: number, rate: number) =>
    `<Representation width="${width}" height="2560" bandwidth="${rate}" codecs="vp09.00"><BaseURL>https://x.fbcdn.net/${rate}?a=1&amp;b=2</BaseURL></Representation>`;
  const all = video(720, 5000) + video(1440, 2000) + video(1440, 3800);
  const audio =
    '<Representation codecs="mp4a.40.5" bandwidth="64000"><BaseURL>https://x.fbcdn.net/audio</BaseURL></Representation>';
  expect(tracks(all + audio, allowed)).toEqual({
    video: "https://x.fbcdn.net/3800?a=1&b=2",
    audio: "https://x.fbcdn.net/audio",
    width: 1440,
    height: 2560,
  });
  expect(tracks(all, allowed)).toBeUndefined();
  expect(
    tracks(all + audio.replace("x.fbcdn.net", "example.org"), allowed),
  ).toBeUndefined();
  expect(tracks("<ContentProtection/>" + all + audio, allowed)).toBeUndefined();
});
test("direct Facebook photo falls back to the same ID and ignores other images", async () => {
  const data = [
    {
      id: "456",
      image: { uri: "https://x.fbcdn.net/wrong", width: 6000, height: 8000 },
    },
    {
      id: "123",
      image: { uri: "https://x.fbcdn.net/right", width: 1000, height: 1500 },
    },
  ];
  vi.stubGlobal(
    "fetch",
    async (url: string) =>
      new Response(
        url.includes("photo.php")
          ? '<script type="application/json">' +
              JSON.stringify(data) +
              "</script>"
          : "",
      ),
  );
  const result = await resolveMedia(
    target("https://facebook.com/photo/?fbid=123"),
    true,
  );
  expect(result.map((i) => i.url)).toEqual(["https://x.fbcdn.net/right"]);
});
test("a public parent must contain the exact requested photo", async () => {
  const nodes = ["8", "9"].map((id) => ({
    media: {
      id,
      __typename: "Photo",
      image: { uri: "https://x.fbcdn.net/" + id, width: 1200, height: 1400 },
    },
  }));
  const script = [
    { post_id: "12", attachments: [{ all_subattachments: { nodes } }] },
  ];
  vi.stubGlobal("fetch", async (url: string) =>
    url.includes("/photo/")
      ? Response.redirect("https://www.facebook.com/login")
      : new Response(
          '<meta property="og:url" content="https://www.facebook.com/owner/posts/12/"><script type="application/json">' +
            JSON.stringify(script) +
            "</script>",
        ),
  );
  const resolve = (id: number, parent: number) =>
    resolveMedia(
      target(
        "https://facebook.com/photo.php?fbid=" + id + "&set=pcb." + parent,
      ),
    );
  expect((await resolve(9, 12)).map((i) => i.url)).toEqual([
    "https://x.fbcdn.net/9",
  ]);
  expect(await resolve(1, 12)).toEqual([]);
  expect(await resolve(9, 13)).toEqual([]);
});
test("resolves a bare photo ID using Facebook's own album context", async () => {
  const photo = "https://www.facebook.com/photo/?fbid=123&set=a.222";
  expect(target(photo)).toBe(photo);
  const mock = vi.fn(async (url: string) => {
    if (url.endsWith("/123")) return Response.redirect(photo, 301);
    if (url === photo)
      return new Response(
        '<script type="application/json">{"id":"123","image":{"uri":"https://x.fbcdn.net/large","width":1038,"height":1505}}</script>',
      );
    return new Response("", { status: 404 });
  });
  vi.stubGlobal("fetch", mock);
  const items = await resolveMedia(
    target("https://facebook.com/photo.php?fbid=123"),
  );
  expect(items[0]).toMatchObject({ width: 1038, height: 1505 });
  expect(mock).toHaveBeenCalledTimes(2);
});

test("Instagram restrictions match the requested post and strip tracking parameters", async () => {
  const rows = [
    {
      code: "other",
      if_not_gated_logged_out: null,
      gating_ruling: { title: "Other" },
    },
    {
      code: "Example1",
      if_not_gated_logged_out: null,
      gating_ruling: { title: "Age-restricted content" },
    },
  ];
  const mock = vi.fn(
    async () =>
      new Response(
        '<script type="application/json">' + JSON.stringify(rows) + "</script>",
      ),
  );
  vi.stubGlobal("fetch", mock);
  const origin = "https://app.example";
  const response = await app.request(
    origin + "/api/resolve",
    {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({
        url: "https://www.instagram.com/reel/Example1/?utm_source=share&bqrl=test==",
      }),
    },
    { RESOLVE_LIMIT: { limit: async () => ({ success: true }) } },
  );
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({
    error: true,
    code: "AGE_RESTRICTED",
    source: "https://www.instagram.com/reel/Example1/",
  });
  expect(mock).toHaveBeenCalledTimes(1);
});

test("preview streams only resolved video ranges and rejects expired links", async () => {
  const entries = new Map<string, string>();
  vi.stubGlobal("caches", {
    default: {
      put: async (key: Request, value: Response) =>
        entries.set(key.url, await value.text()),
      match: async (key: Request) =>
        entries.has(key.url) ? new Response(entries.get(key.url)) : undefined,
    },
  });
  const url = "https://media.cdninstagram.com/video.mp4";
  const mock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        '<script type="application/json">' +
          JSON.stringify({
            code: "sample",
            media_type: 2,
            video_versions: [{ url }],
          }) +
          "</script>",
      ),
    )
    .mockResolvedValueOnce(
      new Response("ab", {
        status: 206,
        headers: {
          "Content-Type": "video/mp4",
          "Content-Range": "bytes 0-1/10",
        },
      }),
    )
    .mockResolvedValueOnce(Response.redirect("https://example.org/"));
  vi.stubGlobal("fetch", mock);
  const origin = "https://test";
  const r = await app.request(
    origin + "/api/resolve",
    {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ url: "https://instagram.com/reel/sample/" }),
    },
    { RESOLVE_LIMIT: { limit: async () => ({ success: true }) } },
  );
  const { items } = await r.json();
  expect(items[0].preview).toMatch(/^\/api\/preview\//);
  const path = origin + items[0].preview;
  const part = await app.request(path, { headers: { range: "bytes=0-1" } });
  expect(part.status).toBe(206);
  expect(part.headers.get("content-range")).toBe("bytes 0-1/10");
  expect(await part.text()).toBe("ab");
  expect(mock).toHaveBeenLastCalledWith(
    url,
    expect.objectContaining({
      headers: { Range: "bytes=0-1" },
      redirect: "manual",
    }),
  );
  expect(
    (await app.request(path, { headers: { range: "bytes=0-1,4-5" } })).status,
  ).toBe(416);
  expect((await app.request(path)).status).toBe(502);
  entries.clear();
  expect((await app.request(path)).status).toBe(410);
  expect(mock).toHaveBeenCalledTimes(3);
});
