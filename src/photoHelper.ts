export const installed = () =>
  document.documentElement.dataset.stillPhotos === "1";
export function directId(raw: string) {
  try {
    const u = new URL(raw);
    if (
      !/^https:\/\/(?:(?:www|m|web)\.)?facebook\.com$/.test(u.origin) ||
      u.username ||
      u.password ||
      !/^\/photo(?:\.php)?\/?$/.test(u.pathname) ||
      u.searchParams.getAll("fbid").length !== 1
    )
      return;
    const id = u.searchParams.get("fbid")!;
    if (/^\d{1,32}$/.test(id)) return id;
  } catch {}
}
export function readPhoto(photoId: string, signal: AbortSignal) {
  type Photo = {
    id: string;
    photoId: string;
    kind: "photo";
    download: string;
    preview: string;
    width: number;
    height: number;
  };
  return new Promise<Photo | null>((resolve) => {
    if (!installed() || signal.aborted || !/^\d{1,32}$/.test(photoId))
      return resolve(null);
    const id = crypto.randomUUID();
    const timer = setTimeout(stop, 16000);
    function stop() {
      finish(null);
    }
    function finish(photo: Photo | null) {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      window.removeEventListener("message", receive);
      resolve(photo);
    }
    function receive(e: MessageEvent) {
      if (
        e.origin !== location.origin ||
        e.source !== window ||
        e.data?.type !== "still-photo-result" ||
        e.data.id !== id
      )
        return;
      const data = e.data.photo;
      if (
        !data ||
        data.photoId !== photoId ||
        !/^https:\/\/[\w.-]+\.(?:fbcdn\.net|fbsbx\.com)\//i.test(data.url)
      )
        return stop();
      finish({
        id,
        photoId,
        kind: "photo",
        download: data.url,
        preview: data.url,
        width: data.width,
        height: data.height,
      });
    }
    signal.addEventListener("abort", stop, { once: true });
    window.addEventListener("message", receive);
    window.postMessage({ type: "still-photo", id, photoId }, location.origin);
  });
}
