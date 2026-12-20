import { createRoot } from "react-dom/client";
import { useState, useRef } from "react";
import { parseLink } from "../worker/validate";
import "./style.css";
function landscape() {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 800;
  const ctx = canvas.getContext("2d")!;
  const sky = ctx.createLinearGradient(0, 0, 0, 800);
  sky.addColorStop(0, "#ffa48b");
  sky.addColorStop(0.6, "#ffe7ad");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1200, 800);
  ctx.fillStyle = "#fff6d4";
  ctx.beginPath();
  ctx.arc(780, 315, 155, 0, 7);
  ctx.fill();
  for (const [i, color] of [
    "#da7664",
    "#994957",
    "#562e50",
    "#281f3d",
  ].entries()) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 800);
    for (let x = 0; x <= 1200; x++)
      ctx.lineTo(
        x,
        385 +
          i * 100 +
          95 * Math.sin(x / 230 + i * 2) +
          20 * Math.cos(x / 71 + i) +
          5 * Math.sin(x / 13),
      );
    ctx.lineTo(1200, 800);
    ctx.fill();
  }
  return canvas.toDataURL("image/png");
}
const sample = landscape();
function Probe() {
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("");
  const [saved, save] = useState(false);
  const current = useRef<AbortController | null>(null);
  const ref = parseLink(url.trim());
  async function check() {
    current.current?.abort();
    const controller = (current.current = new AbortController());
    if (!ref)
      return setStatus(
        "Use a direct Instagram or Facebook link without tracking parameters.",
      );
    setStatus("Checking link…");
    try {
      const response = await fetch("/api/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (!controller.signal.aborted)
        setStatus(
          data.error?.code === "DISABLED"
            ? "Link recognized. Live downloads are disabled pending source approval."
            : "Resolver unavailable.",
        );
    } catch {
      if (!controller.signal.aborted)
        setStatus("Resolver unavailable. Check your connection.");
    }
  }
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 sm:py-20">
      <header className="flex justify-between items-center">
        <strong className="text-3xl tracking-tighter">
          Still<span className="text-orange-600">.</span>
        </strong>
        <span className="rounded-full bg-orange-100 px-3 py-1 text-sm text-orange-900">
          Local test
        </span>
      </header>
      <h1 className="mt-14 text-4xl sm:text-5xl font-semibold tracking-tight">
        Check a post link
      </h1>
      <p className="mt-3 text-stone-600">
        Instagram and Facebook links can be checked. Live downloads are off.
      </p>
      <form
        className="mt-7 flex flex-col sm:flex-row gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void check();
        }}
      >
        <input
          aria-label="Post link"
          autoComplete="off"
          className="min-w-0 grow rounded-xl border border-stone-300 bg-white px-4 py-4"
          placeholder="Paste a direct post link"
          value={url}
          onChange={(e) => {
            current.current?.abort();
            setUrl(e.target.value);
            setStatus("");
          }}
        />
        <button className="rounded-xl bg-stone-900 text-white px-6 py-4 font-semibold hover:bg-stone-700">
          Check link
        </button>
      </form>
      <p role="status" className="mt-3 min-h-10 text-sm">
        {status ||
          (ref?.platform === "instagram" ? "Instagram" : ref ? "Facebook" : "")}
      </p>
      <section className="mt-6 grid sm:grid-cols-2 gap-6 rounded-3xl bg-white border border-stone-200 p-5 items-center">
        <img
          className="rounded-2xl w-full"
          src={sample}
          alt="Illustrated sunset above layered mountain ridges"
        />
        <div>
          <h2 className="font-semibold text-xl">Test a download</h2>
          <p className="text-stone-600 text-sm mt-2">
            Locally generated sample · PNG
            <br />
            1200 × 800 pixels
          </p>
          <a
            className="inline-block mt-5 rounded-xl bg-orange-100 px-5 py-3 font-semibold text-orange-950 hover:bg-orange-200"
            href={sample}
            download="landscape.png"
            onClick={() => save(true)}
          >
            Save sample ↓
          </a>
          <p aria-live="polite" className="text-sm mt-2">
            {saved ? "Download requested" : ""}
          </p>
        </div>
      </section>
    </main>
  );
}
const root = createRoot(document.getElementById("root")!);
if (import.meta.env.MODE === "desktop" || import.meta.env.MODE === "cloud") {
  void import("./Local").then(({ default: Local }) => root.render(<Local />));
} else root.render(<Probe />);
