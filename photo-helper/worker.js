async function lookup(photoId) {
  const response = await fetch(
    "https://www.facebook.com/photo/?fbid=" + photoId + "&set=",
    {
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: AbortSignal.timeout(14000),
      headers: {
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-us,en;q=0.5",
      },
    },
  );
  if (!response.ok || !response.body) return null;
  const decoder = new TextDecoder(),
    reader = response.body.getReader();
  let html = "",
    left = 2500000;
  while (left > 0) {
    const { done, value } = await reader.read();
    if (done) break;
    html += decoder.decode(value.subarray(0, left), { stream: true });
    left -= value.length;
  }
  if (left <= 0) await reader.cancel();
  const candidates = [];
  for (const m of html.matchAll(
    /<script type="application\/json"[^>]*>(.*?)<\/script>/gs,
  )) {
    if (!m[1].includes(photoId)) continue;
    try {
      JSON.parse(m[1], (_, x) => {
        if (x?.id === photoId)
          for (const k of [
            "image",
            "viewer_image",
            "photo_image",
            "large_image",
            "original_image",
            "full_image",
          ]) {
            const a = x[k];
            if (
              !a?.uri ||
              !Number.isInteger(a.width) ||
              !Number.isInteger(a.height) ||
              a.width < 1 ||
              a.height < 1
            )
              continue;
            const u = new URL(a.uri);
            if (
              u.protocol === "https:" &&
              !u.username &&
              !u.password &&
              !u.port &&
              /\.(fbcdn\.net|fbsbx\.com)$/.test(u.hostname)
            )
              candidates.push({
                photoId,
                url: u.href,
                width: a.width,
                height: a.height,
              });
          }
        return x;
      });
    } catch {}
  }
  return (
    candidates.sort((a, b) => b.width * b.height - a.width * a.height)[0] ||
    null
  );
}
let active = 0;
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.origin !==
      "https://downloadlocal.pages.dev" ||
    sender.frameId !== 0 ||
    typeof msg?.photoId !== "string" ||
    !/^\d{1,32}$/.test(msg.photoId) ||
    active >= 2
  )
    return false;
  active++;
  lookup(msg.photoId)
    .catch(() => null)
    .then(reply)
    .finally(() => active--);
  return true;
});
