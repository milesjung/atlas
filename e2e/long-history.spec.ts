import { expect, test } from "@playwright/test";

test("navigate and search 10,000 imported messages with bounded rendering", async ({
  page,
}, info) => {
  const count = 10_000;
  const marker = (n: number) => "atlasbenchmark" + String(n).padStart(5, "0");
  const mapping = Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      String(i),
      {
        parent: i ? String(i - 1) : null,
        message: {
          author: { role: i % 2 ? "assistant" : "user" },
          content: { content_type: "text", parts: [marker(i)] },
        },
      },
    ]),
  );
  const file = JSON.stringify([
    {
      id: "long-history",
      title: "Long history",
      mapping,
      current_node: String(count - 1),
    },
  ]);
  const search = page.getByRole("button", { name: /^Search/ });
  const points = page.locator(".tl-point");
  const articles = page.locator(".feed article");
  async function bounded() {
    expect(await articles.count()).toBeLessThanOrEqual(80);
    expect(await points.count()).toBeGreaterThan(0);
    expect(await points.count()).toBeLessThan(60);
  }
  const ms: Record<string, number> = {};
  await page.goto("/");
  await expect(page.getByTitle("New project")).toBeEnabled();
  await search.click();
  await page
    .locator("summary")
    .filter({ hasText: /Import .*conversations/ })
    .click();
  await page
    .getByRole("dialog")
    .locator('input[type="file"]')
    .setInputFiles({
      name: "conversations.json",
      mimeType: "application/json",
      buffer: Buffer.from(file),
    });
  await expect(page.getByRole("dialog")).toContainText("10000 messages");
  let start = performance.now();
  await page.getByRole("button", { name: "Import into this project" }).click();
  await expect(articles.last()).toContainText(marker(count - 1));
  await expect(points.locator('[aria-current="location"]')).toHaveText(
    /atlasbenchmark099\d\d/,
  );
  ms.importAndRender = Math.round(performance.now() - start);
  await bounded();

  start = performance.now();
  await page
    .getByRole("region", { name: "Message timeline" })
    .evaluate((el) => {
      el.scrollTop = el.scrollHeight / 2;
    });
  const middle = page.getByRole("button", { name: marker(5001), exact: true });
  await expect(middle).toBeInViewport();
  ms.scroll = Math.round(performance.now() - start);
  start = performance.now();
  await middle.click();
  await expect(articles.filter({ hasText: marker(5001) })).toBeInViewport();
  ms.jump = Math.round(performance.now() - start);
  await bounded();
  await middle.press("Home");
  const first = page.getByRole("button", { name: marker(0), exact: true });
  await expect(first).toBeFocused();
  await first.press("Enter");
  await expect(articles.first()).toBeInViewport();
  await expect(articles.first()).toContainText(marker(0));

  await search.click();
  start = performance.now();
  await page.getByLabel("Search conversations").fill(marker(8765));
  const result = page
    .getByRole("dialog")
    .getByRole("button", { name: /atlasbenchmark08765/ });
  await expect(result).toBeVisible();
  ms.searchIncludingDebounce = Math.round(performance.now() - start);
  start = performance.now();
  await result.click();
  await expect(articles.filter({ hasText: marker(8765) })).toBeInViewport();
  ms.searchJump = Math.round(performance.now() - start);
  await bounded();
  console.log("Long history timings in ms", ms);
  await info.attach("timings-ms", {
    body: JSON.stringify(ms),
    contentType: "application/json",
  });
});
