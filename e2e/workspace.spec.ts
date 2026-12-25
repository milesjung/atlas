import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page: p }) => {
  await p.goto("/");
  await p.getByRole("button", { name: "Settings" }).click();
  await p.getByText("Developer tools").click();
  await p.getByRole("checkbox").check();
  await p.keyboard.press("Escape");
});
test("local evidence, context inspection, checkpoint restore, analytics", async ({
  page: p,
}) => {
  await p.getByRole("button", { name: "Files", exact: true }).click();
  await p
    .getByLabel("Choose local file")
    .setInputFiles({
      name: "review.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("the glacier is green"),
    });
  await p.getByRole("button", { name: "Save to project" }).click();
  await p.getByRole("button", { name: "Attach review.txt" }).click();
  await p.getByText("Back to chat", { exact: false }).click();
  const box = p.getByLabel("Message", { exact: true });
  await box.fill(
    "a relatively long question about the research study. ".repeat(18),
  );
  await p.getByTitle("Inspect context").click();
  await expect(p.getByRole("dialog")).toContainText("review.txt");
  await p.keyboard.press("Escape");
  await box.press("Enter");
  await expect(p.locator("article.assistant")).toContainText("local mock");
  await expect(p.getByTitle("Stop generation")).toHaveCount(0);
  await box.fill("the second prompt");
  await box.press("Enter");
  await expect(p.locator("article.assistant")).toHaveCount(2);
  await expect(p.getByTitle("Stop generation")).toHaveCount(0);
  await p.getByTitle("Context health").click();
  await p.getByRole("button", { name: "Refresh now" }).click();
  await p.getByRole("button", { name: "Restore full history" }).click();
  await expect(
    p.getByRole("button", { name: "Restore full history" }),
  ).toHaveCount(0);
  await p.keyboard.press("Escape");
  await expect(p.locator("article")).toHaveCount(4);
  await p.getByRole("button", { name: "Analytics" }).click();
  await expect(p.getByRole("dialog")).toContainText("Offline requests");
});
test("workflow history and replay do not rerun tasks", async ({ page: p }) => {
  let runs = 0;
  p.on("request", (r) => {
    if (
      r.method() === "POST" &&
      r.url().endsWith("/api") &&
      r.postDataJSON().op === "run"
    )
      runs++;
  });
  await p.getByRole("button", { name: "Agents", exact: true }).click();
  await p
    .getByPlaceholder("What should the team deliver?")
    .fill("Summarize the research");
  await p.getByRole("button", { name: "Review workflow" }).click();
  await p.getByRole("button", { name: "Run local mock" }).click();
  await expect(
    p.locator(".ag-wrap > p").filter({ hasText: "completed" }).first(),
  ).toBeVisible({ timeout: 30000 });
  await expect(p.locator(".react-flow__node")).toHaveCount(7);
  await p.getByRole("button", { name: "Start", exact: true }).click();
  await expect(p.locator(".react-flow__node")).toHaveCount(4);
  await p.getByRole("button", { name: "Latest" }).click();
  await expect(p.locator(".react-flow__node")).toHaveCount(7);
  expect(runs).toBe(1);
});
