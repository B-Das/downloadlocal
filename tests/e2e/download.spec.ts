import { test, expect } from "@playwright/test";
for (const width of [360, 768, 1440])
  test("probe at " + width, async ({ page, context }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    expect(
      await page.evaluate(() => document.body.scrollWidth),
    ).toBeLessThanOrEqual(width);
    const input = page.getByLabel("Post link");
    await input.fill("https://www.instagram.com/p/sample/");
    await input.press("Enter");
    await expect(page.getByRole("status")).toContainText("disabled");
    await input.fill("bad");
    await input.press("Enter");
    await expect(page.getByRole("status")).toContainText("direct");
    const pending = page.waitForEvent("download");
    await page.getByText("Save sample").click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe("landscape.png");
    const path = info.outputPath("landscape.png");
    await file.saveAs(path);
    await context.setOffline(true);
    await page.goto("file:///" + path.replaceAll("\\", "/"));
    expect(
      await page.evaluate(() => [
        document.images[0].naturalWidth,
        document.images[0].naturalHeight,
      ]),
    ).toEqual([1200, 800]);
  });
