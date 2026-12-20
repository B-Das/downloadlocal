document.documentElement.dataset.stillPhotos = "1";
window.addEventListener("message", async (e) => {
  if (
    e.origin !== location.origin ||
    e.source !== window ||
    e.data?.type !== "still-photo"
  )
    return;
  const { id, photoId } = e.data;
  if (
    typeof id !== "string" ||
    id.length !== 36 ||
    typeof photoId !== "string" ||
    !/^\d{1,32}$/.test(photoId)
  )
    return;
  let photo = null;
  try {
    photo = await chrome.runtime.sendMessage({ photoId });
  } catch {}
  window.postMessage(
    { type: "still-photo-result", id, photo },
    location.origin,
  );
});
