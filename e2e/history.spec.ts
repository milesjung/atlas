import { expect, test } from "@playwright/test";
test("branch retry keeps originals and pins navigable", async ({ page: p }) => {
  await p.goto("/");
  await p.getByRole("button", { name: "Settings" }).click();
  await p.getByText("Developer tools").click();
  await p.getByRole("checkbox").check();
  await p.keyboard.press("Escape");
  const box = p.getByLabel("Message", { exact: true });
  await box.fill("first prompt");
  await box.press("Enter");
  await p.locator("article").last().getByTitle("Pin", { exact: true }).click();
  await expect(
    p.locator("article").last().getByTitle("Pin", { exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await p.locator("article").last().getByTitle("Retry").click();
  await expect(p.locator("main header")).toContainText("Regeneration");
  await expect(p.locator("article.assistant")).toContainText("local mock");
  await expect(p.getByTitle("Stop generation")).toHaveCount(0);
  await expect(p.locator("article.user")).toHaveCount(1);
  await p.getByText("Branches", { exact: true }).click();
  await p.getByText("Main", { exact: true }).click();
  await expect(p.locator("main header")).toContainText("Main");
  await expect(
    p.locator("article").last().getByTitle("Pin", { exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});
