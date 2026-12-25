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
  await p.getByLabel("Choose local file").setInputFiles({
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
  for (const role of ["Evidence", "Challenge", "Synthesis"]) {
    await p.getByTitle("Agent library").click();
    await p.getByRole("button", { name: role, exact: true }).click();
  }
  await p.locator("[data-field=inputs] summary").click();
  for (const name of ["Evidence", "Challenge"])
    await p.getByRole("checkbox", { name }).check();
  await p.getByRole("button", { name: "Run settings" }).click();
  await p.getByLabel("Workflow objective").fill("Summarize the research");
  await p.getByRole("button", { name: "Close panel" }).click();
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
  await p
    .getByLabel("Inspect", { exact: true })
    .selectOption({ label: "Evidence" });
  await p.getByRole("button", { name: "Collapse group" }).click();
  await expect(p.locator(".react-flow__node")).toHaveCount(6);
  await p.getByRole("button", { name: "Expand all" }).click();
  await expect(p.locator(".react-flow__node")).toHaveCount(7);
  await p.getByRole("button", { name: "History", exact: true }).click();
  await expect(p.locator(".ag-history")).toHaveCount(1);
  await p.locator(".ag-history").click();
  p.once("dialog", (d) => d.accept());
  await p.getByRole("button", { name: "Prepare rerun" }).click();
  await expect(p.locator(".ac-card")).toHaveCount(3);
  expect(runs).toBe(1);
});
test("offline planner produces an editable plan without execution", async ({
  page: p,
}) => {
  let dispatched = false;
  p.on("request", (r) => {
    if (
      r.method() === "POST" &&
      r.url().endsWith("/api") &&
      r.postDataJSON().action === "agents" &&
      r.postDataJSON().op === "run"
    )
      dispatched = true;
  });
  await p.getByRole("button", { name: "Agents", exact: true }).click();
  await p.getByRole("button", { name: "Run settings" }).click();
  await p.getByLabel("Workflow objective").fill("Summarize research");
  await p.locator(".ac-panel summary").filter({ hasText: "Planner" }).click();
  p.once("dialog", (d) => d.accept());
  await p.getByRole("button", { name: "Draft sample plan" }).click();
  await expect(p.getByText(/Offline sample · No model request/)).toBeVisible();
  await p.getByRole("button", { name: "Review workflow" }).click();
  await expect(p.getByRole("button", { name: "Run local mock" })).toBeVisible();
  expect(dispatched).toBe(false);
});
