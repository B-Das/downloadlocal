import { chromium } from "@playwright/test";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
const browser = await chromium.launch({ channel: "chrome" });
const cloud = process.env.STILL_CLOUD;
await mkdir(".local-media", { recursive: true });
const dir = await mkdtemp(resolve(".local-media", "test-"));
try {
  await Promise.all(
    process.argv.slice(2).map(async (url, i) => {
      const context = await browser.newContext({
        viewport: { width: 360, height: 800 },
      });
      const page = await context.newPage();
      try {
        await page.goto(cloud || "http://127.0.0.1:8788/");
        await page.getByLabel("Post link").fill(url);
        await page.getByText("Get downloads").click();
        await page
          .getByText("Preparing…")
          .waitFor({ state: "hidden", timeout: 320000 });
        console.log(i, await page.getByRole("status").first().textContent());
        const links = page.locator("article a[download]");
        const count = await links.count();
        if (!count) throw Error("No attachments");
        for (let j = 0; j < count; j++) {
          const link = links.nth(j);
          if (!(await link.count())) throw Error("No attachments");
          const [download] = await Promise.all([
            page.waitForEvent("download", { timeout: 120000 }),
            link.click(),
          ]);
          const file = join(dir, download.suggestedFilename());
          await download.saveAs(file);
          await page.context().setOffline(true);
          const offline = await page.context().newPage();
          await offline.goto(pathToFileURL(file).href);
          if (
            file.endsWith(".mp4") ||
            file.endsWith(".webm") ||
            file.endsWith(".mkv")
          ) {
            console.log(
              i,
              execFileSync(
                "ffprobe",
                [
                  "-v",
                  "error",
                  "-show_entries",
                  "stream=codec_type,codec_name,width,height,bit_rate:format=duration",
                  "-of",
                  "json",
                  file,
                ],
                { encoding: "utf8" },
              ),
            );
            await offline.locator("video").evaluate(async (v) => {
              v.muted = true;
              await v.play();
            });
            await offline.waitForFunction(
              () => document.querySelector("video").currentTime > 0.2,
            );
            execFileSync(
              "ffmpeg",
              [
                "-v",
                "error",
                "-xerror",
                "-i",
                file,
                "-map",
                "0:v:0",
                "-map",
                "0:a:0",
                "-f",
                "null",
                "-",
              ],
              { timeout: 90000 },
            );
            console.log(
              i,
              "offline playback started and full video + audio decoded",
            );
          } else
            console.log(
              i,
              await offline.evaluate(async () => {
                const img = document.images[0];
                await img.decode();
                return [img.naturalWidth, img.naturalHeight];
              }),
            );
          await offline.close();
          await page.context().setOffline(false);
        }
      } catch (e) {
        console.log(i, e.message.slice(0, 100));
        process.exitCode = 1;
      } finally {
        await context.close();
      }
    }),
  );
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
