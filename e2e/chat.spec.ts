import { test, expect } from "@playwright/test";
test("offline project, streaming, cancellation and reload", async ({
  page: p,
}) => {
  await p.goto("/");
  await p.getByTitle("New project").click();
  await p.getByLabel("Name", { exact: true }).fill("Reading");
  await p.getByRole("button", { name: "Save project" }).click();
  await p.getByText("Settings", { exact: true }).first().click();
  await p.getByText("Developer tools").click();
  await p.getByRole("checkbox").check();
  await p.keyboard.press("Escape");
  const box = p.getByLabel("Message", { exact: true });
  await box.fill("show formatting");
  await box.press("Enter");
  await expect(p.locator("article table")).toBeVisible();
  await expect(p.getByTitle("Stop generation")).toHaveCount(0);
  await box.fill("second message");
  await box.press("Enter");
  await p.getByTitle("Stop generation").click();
  await expect(p.getByText("cancelled", { exact: true })).toBeVisible();
  await p.reload();
  await expect(p.locator("article table")).toBeVisible();
  await expect(p.getByText("cancelled", { exact: true })).toBeVisible();
});
test("project defaults survive refresh and cannot silently substitute a missing model", async ({
  page: p,
}) => {
  let models = ["example-a", "example-b"];
  await p.route("**/api/auth", (r) =>
    r.fulfill({ json: { connected: true, models } }),
  );
  await p.goto("/");
  await expect(p.getByLabel("OpenAI model")).toHaveValue("example-a");
  await p.getByTitle("New project").click();
  await p.getByLabel("Name", { exact: true }).fill("Default model test");
  await p.getByLabel("Default ChatGPT model").selectOption("example-b");
  await p.getByRole("button", { name: "Save project" }).click();
  await expect(p.getByLabel("OpenAI model")).toHaveValue("example-b");
  await p.reload();
  await expect(p.getByLabel("OpenAI model")).toHaveValue("example-b");
  models = ["example-a"];
  await p.reload();
  await expect(p.getByLabel("OpenAI model")).toHaveValue("");
});
