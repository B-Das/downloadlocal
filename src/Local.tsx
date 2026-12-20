import { directId, installed, readPhoto } from "./photoHelper";
import { useState, useRef } from "react";
const cloud = import.meta.env.MODE === "cloud";
type Item = {
  pair?: import("../cloud/tracks").Pair;
  id: string;
  kind: "photo" | "video";
  width?: number;
  height?: number;
  preview: string;
  download: string;
};
function Card({ item, index }: { item: Item; index: number }) {
  const [size, measure] = useState("");
  const [error, setError] = useState(false);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  async function save() {
    if (saving) return;
    if (!cloud && item.kind === "video") {
      setMessage("Download requested");
      return;
    }
    setSaving(true);
    let fallback = false;
    if (cloud && item.pair) {
      setMessage("Preparing full-quality video with audio…");
      try {
        const blob = await (await import("./mux")).combine(item.pair);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "Still-" + item.id + ".mp4";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        setMessage(
          "Download requested · " + item.pair.width + " × " + item.pair.height,
        );
        setSaving(false);
        return;
      } catch {
        fallback = true;
      }
    }
    setMessage(
      fallback
        ? "Full quality unavailable. Fetching standard video…"
        : "Fetching file…",
    );
    try {
      const response = await fetch(item.download, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
      });
      if (!response.ok) throw Error();
      const mime = response.headers.get("content-type")?.split(";")[0] || "";
      const ext = (
        {
          "image/jpeg": "jpg",
          "image/webp": "webp",
          "image/png": "png",
          "image/avif": "avif",
          "video/mp4": "mp4",
        } as Record<string, string>
      )[mime];
      if (cloud && (!ext || !response.body)) throw Error();
      const link = document.createElement("a");
      if (cloud) {
        const reader = response.body!.getReader();
        const parts: BlobPart[] = [];
        let total = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.length;
          if (total > 96000000) {
            await reader.cancel();
            throw Error();
          }
          parts.push(value.slice().buffer);
        }
        link.href = URL.createObjectURL(new Blob(parts, { type: mime }));
      } else link.href = URL.createObjectURL(await response.blob());
      link.download =
        response.headers.get("content-disposition")?.split('"')[1] ||
        "Still-" + item.id + (cloud ? "." + ext : "");
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      setMessage(
        fallback
          ? "Standard video requested · Full quality unavailable"
          : "Download requested",
      );
    } catch {
      setMessage("Download failed. Get the files again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <article className="rounded-3xl border border-stone-200 bg-white p-4">
      {error ? (
        <p className="p-6">Preview unavailable</p>
      ) : item.kind === "video" ? (
        <video
          className="w-full max-h-[55vh] rounded-xl bg-stone-950"
          controls
          playsInline
          preload="metadata"
          src={item.preview}
          onError={() => setError(true)}
        />
      ) : (
        <img
          className="w-full max-h-[55vh] object-contain rounded-xl bg-stone-100"
          loading="lazy"
          onLoad={(e) =>
            measure(
              e.currentTarget.naturalWidth +
                " × " +
                e.currentTarget.naturalHeight,
            )
          }
          alt={"Photo " + index}
          src={item.preview}
          onError={() => setError(true)}
        />
      )}
      <div className="flex items-center justify-between gap-2 mt-4">
        <div>
          <strong className="capitalize">
            {item.kind} {index}
          </strong>
          <p className="text-sm text-stone-600">
            {item.pair
              ? item.pair.width + " × " + item.pair.height + " with audio"
              : item.width
                ? item.width + " × " + item.height
                : item.kind === "video"
                  ? "Audio unverified"
                  : size || "Size unknown"}
          </p>
        </div>
        <a
          className="rounded-xl bg-orange-100 px-4 py-3 font-semibold hover:bg-orange-200"
          href={item.download}
          download
          onClick={(e) => {
            if (cloud || item.kind === "photo") e.preventDefault();
            void save();
          }}
        >
          {saving ? "Preparing…" : "Download ↓"}
        </a>
      </div>
      <p role="status" className="text-sm mt-2">
        {message}{" "}
        {cloud && message.startsWith("Download failed") && (
          <a
            href={item.download}
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            Open source file to save manually
          </a>
        )}
      </p>
    </article>
  );
}
export default function Local() {
  const [input, edit] = useState("");
  const [items, show] = useState<Item[]>([]);
  const [status, say] = useState("");
  const [instagramLink, setInstagramLink] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  function clear() {
    pending.current?.abort();
    setInstagramLink("");
    show([]);
    say("");
    setBusy(false);
  }
  async function resolve() {
    clear();
    const controller = (pending.current = new AbortController());
    setBusy(true);
    say("Looking for public media. Videos may take a few minutes.");
    try {
      const photoId = cloud && directId(input.trim());
      if (photoId && installed()) {
        say("Checking the full-size public photo…");
        const image = await readPhoto(photoId, controller.signal);
        if (controller.signal.aborted) return;
        if (image) {
          show([image]);
          say("1 photo found · Best available public size");
          return;
        }
      }
      const request = () =>
        fetch("/api/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: input.trim() }),
          signal: controller.signal,
        });
      let response = await request();
      let data = await response.json();
      if (
        cloud &&
        response.status === 422 &&
        !data.photo &&
        /^https:\/\/(?:www\.|m\.|web\.)?facebook\.com\/(?:share\/p\/|permalink|story|[\w.-]+\/posts\/)/i.test(
          input.trim(),
        ) &&
        !controller.signal.aborted
      ) {
        say("Facebook returned no photos. Checking the post once more…");
        await new Promise((done) => setTimeout(done, 1200));
        if (controller.signal.aborted) return;
        response = await request();
        data = await response.json();
      }
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (
          response.status === 403 &&
          /^https:\/\/www\.instagram\.com\/(?:p|reel)\/[\w-]+\/$/.test(
            data.source,
          )
        ) {
          setInstagramLink(data.source);
          say(
            data.code === "AGE_RESTRICTED"
              ? "Instagram marks this post as age-restricted. It’s unavailable to this public downloader."
              : "Instagram limits who can see this post. It’s unavailable to this public downloader.",
          );
          return;
        }
        say(
          data.photo
            ? "Facebook did not return a public photo. Try the public post Share link or the desktop photo helper below."
            : response.status === 400
              ? "Use an Instagram post or Reel, or a Facebook photo, post, share or video link."
              : response.status === 429
                ? "Too many requests. Try again in a minute."
                : "Could not retrieve public media. Try the direct post link or retry later.",
        );
        return;
      }
      if (
        cloud &&
        installed() &&
        !photoId &&
        data.items.length === 1 &&
        data.items[0].photoId
      ) {
        const current = data.items[0];
        say("Checking for a larger public photo…");
        const image = await readPhoto(current.photoId, controller.signal);
        if (controller.signal.aborted) return;
        if (
          image &&
          image.width * image.height > current.width * current.height
        )
          data.items[0] = image;
      }
      show(data.items);
      say(
        data.items.length +
          " found · Links are temporary. Some attachments may be unavailable.",
      );
    } catch {
      if (!controller.signal.aborted) say("Cannot reach the downloader.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-4xl px-5 py-10 sm:py-16">
      <header className="flex items-center justify-between">
        <strong className="text-3xl tracking-tighter">
          Still<span className="text-orange-600">.</span>
        </strong>
        <span className="text-sm font-semibold text-teal-900 bg-teal-100 px-3 py-1 rounded-full">
          {cloud ? "Cloud" : "Local mode"}
        </span>
      </header>
      <h1 className="mt-14 text-4xl sm:text-5xl font-semibold tracking-tight">
        Save photos and videos
      </h1>
      <p className="mt-4 text-stone-600">
        Paste a public Instagram or Facebook link. Only save media you have
        permission to use.
      </p>
      <form
        className="mt-7 flex flex-col sm:flex-row gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void resolve();
        }}
      >
        <input
          required
          aria-label="Post link"
          autoComplete="off"
          className="min-w-0 grow rounded-xl border border-stone-300 bg-white px-4 py-4"
          placeholder="Paste a post, photo or Reel link"
          value={input}
          onChange={(e) => {
            clear();
            edit(e.target.value);
          }}
        />
        <button
          disabled={busy}
          className="rounded-xl bg-stone-900 text-white px-6 py-4 font-semibold hover:bg-stone-700 disabled:opacity-60"
        >
          {busy ? "Preparing…" : "Get downloads"}
        </button>
        {busy && (
          <button type="button" className="p-3" onClick={clear}>
            Cancel
          </button>
        )}
      </form>
      <p role="status" className="my-5 text-sm">
        {status}
        {instagramLink && (
          <a
            href={instagramLink}
            target="_blank"
            rel="noreferrer"
            className="ml-2 font-semibold underline"
          >
            Open in Instagram
          </a>
        )}
      </p>
      <section
        className={
          "grid gap-5 " +
          (items.length > 1 ? "sm:grid-cols-2" : "max-w-lg mx-auto")
        }
      >
        {items.map((item, i) => (
          <Card key={item.id} item={item} index={i + 1} />
        ))}
      </section>
      {cloud && (
        <details className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 text-sm">
          <summary className="cursor-pointer font-semibold">
            Facebook photo helper ·{" "}
            {installed() ? "Connected" : "Optional for desktop Chrome and Edge"}
          </summary>
          <p className="mt-3">
            For direct photo links and larger single photos, the helper checks
            Facebook from this browser. It reads public photo metadata without
            sending account cookies. It only responds to this site.
          </p>
          {!installed() && (
            <ol className="mt-3 list-decimal pl-5 space-y-2">
              <li>
                <a href="/still-photos.zip" download className="underline">
                  Download the helper
                </a>{" "}
                and extract the ZIP to a folder you will keep.
              </li>
              <li>
                Open <code>chrome://extensions</code> or{" "}
                <code>edge://extensions</code>. Enable Developer mode, choose
                Load unpacked and select the extracted folder.
              </li>
              <li>
                Refresh this page and check for Connected. Keep the folder in
                place while using the helper.
              </li>
            </ol>
          )}
        </details>
      )}
    </main>
  );
}
