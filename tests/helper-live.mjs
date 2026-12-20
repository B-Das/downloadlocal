import { chromium } from "playwright";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import assert from "node:assert/strict";
const origin =
  "https://downloadlocal.pages.dev";
const response = await fetch(origin + "/still-photos.zip");
assert.equal(response.status, 200);
const zip = unzipSync(new Uint8Array(await response.arrayBuffer()));
await mkdir(".local-media", { recursive: true });
const root = await mkdtemp(resolve(".local-media", "check-"));
const dir = join(root, "extension");
let ctx;
try {
  await mkdir(dir);
  for (const f of ["manifest.json", "worker.js", "bridge.js"]) {
    assert.deepEqual(Buffer.from(zip[f]), await readFile("photo-helper/" + f));
    await writeFile(join(dir, f), zip[f]);
  }
  ctx = await chromium.launchPersistentContext(join(root, "profile"), {
    executablePath: process.env.CHROME_TEST_BIN || chromium.executablePath(),
    headless: true,
    args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
  });
  const page = await ctx.newPage();
  await page.goto(origin);
  await page
    .getByText(/Facebook photo helper.*Connected/)
    .waitFor({ state: "attached", timeout: 10000 });
  const reference = await readFile(process.argv[2]);
  for (const input of process.argv.slice(3)) {
    await page.getByLabel("Post link").fill(input);
    await page.getByText("Get downloads").click();
    await page.locator("article").first().waitFor({ timeout: 60000 });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("article a[download]").first().click(),
    ]);
    const path = join(root, download.suggestedFilename());
    await download.saveAs(path);
    const file = await readFile(path);
    await ctx.setOffline(true);
    const offline = await ctx.newPage();
    await offline.goto(pathToFileURL(path).href);
    const dims = await offline.evaluate(async () => {
      const img = document.images[0];
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    });
    console.log(
      new URL(input).pathname.split("/")[1],
      dims,
      file.length,
      "byte match",
      file.equals(reference),
    );
    await offline.close();
    await ctx.setOffline(false);
    if (!file.equals(reference)) process.exitCode = 1;
  }
} finally {
  await ctx?.close();
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
}
