import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth", (route) =>
    route.fulfill({ json: { connected: false, models: [] } }),
  );
});

async function scan(page: Page, surface: string) {
  await test.step("Check " + surface, async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags([
        "wcag2a",
        "wcag2aa",
        "wcag21a",
        "wcag21aa",
        "wcag22a",
        "wcag22aa",
      ])
      .analyze();
    const failures = violations.flatMap((rule) =>
      rule.nodes
        .filter((node) =>
          ["critical", "serious"].includes(node.impact ?? rule.impact ?? ""),
        )
        .map((node) =>
          [
            rule.id,
            rule.help,
            node.target.join(" > "),
            node.failureSummary,
            rule.helpUrl,
          ].join("\n"),
        ),
    );
    expect
      .soft(failures, surface + " serious or critical WCAG violations")
      .toEqual([]);
  });
}

for (const theme of ["light", "dark"]) {
  test(`WCAG A and AA in ${theme} mode`, async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("main > header strong")).toHaveText("Personal");
    await expect(page.getByLabel("Message", { exact: true })).toBeVisible();
    if (theme === "dark") await page.getByTitle("Change theme").click();
    await expect(page.locator(".shell")).toHaveAttribute("data-theme", theme);
    await scan(page, "Chat");

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Settings" });
    await expect(dialog).toBeVisible();
    await scan(page, "Settings");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await page.getByRole("button", { name: "Files", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Back to chat" }),
    ).toBeVisible();
    await scan(page, "File bank");

    await page.getByRole("button", { name: "Agents", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Review workflow" }),
    ).toBeVisible();
    await scan(page, "Agents");
  });
}

test("keyboard navigation at mobile width preserves an unsent draft", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("main > header strong")).toHaveText("Personal");
  const message = page.getByLabel("Message", { exact: true });
  await message.fill("Keep this draft");
  await page.keyboard.press("Tab");
  await expect(page.getByTitle("Attach project files")).toBeFocused();
  await page.keyboard.press("Enter");
  const back = page.getByRole("button", { name: "Back to chat" });
  await expect(back).toBeInViewport();
  await scan(page, "Mobile file bank");
  await back.press("Enter");
  await expect(message).toHaveValue("Keep this draft");
  await expect(message).toBeInViewport();
  await scan(page, "Mobile chat");
});
