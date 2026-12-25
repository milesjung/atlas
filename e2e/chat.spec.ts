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

test("new chat button and shortcut stay in the selected project through reload and archive", async ({
  page: p,
}) => {
  await p.route("**/api/auth", (r) =>
    r.fulfill({ json: { connected: false, models: [] } }),
  );
  await p.goto("/");
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  const box = p.getByLabel("Message", { exact: true });
  const bucket = p.getByRole("group", { name: "Research bucket", exact: true });
  await p.getByTitle("New project").click();
  await p.getByLabel("Name", { exact: true }).fill("Research bucket");
  await button("Save project").click();
  await expect(
    bucket.getByRole("button", { name: "New chat in Research bucket" }),
  ).toBeVisible();
  await button("Settings").click();
  await p.getByText("Developer tools").click();
  await p.getByLabel("Use offline mock for testing").check();
  await p.keyboard.press("Escape");
  const [projectId] = await p.evaluate(() => JSON.parse(localStorage.last));
  for (const title of ["First bucket message", "Second bucket message"]) {
    await box.fill(title);
    await box.press("Enter");
    await expect(bucket.getByTitle(title)).toBeVisible();
    await expect(p.locator("article.assistant")).toContainText("local mock");
    await expect(p.getByTitle("Stop generation")).toHaveCount(0);
    await button("New chat in Research bucket").click();
    await expect(box).toBeFocused();
  }
  await bucket.getByTitle("First bucket message").click();
  await p.keyboard.press("ControlOrMeta+Shift+o");
  await expect(box).toBeFocused();
  expect(await p.evaluate(() => JSON.parse(localStorage.last))).toEqual([
    projectId,
    "",
  ]);
  await p.reload();
  await expect(
    p.getByRole("heading", { name: "New chat in Research bucket" }),
  ).toBeVisible();
  await button("Personal").click();
  await expect(p.locator(".project-tree")).not.toContainText(
    "First bucket message",
  );
  await button("Research bucket").click();
  await expect(bucket.getByTitle("Second bucket message")).toBeVisible();
  await box.fill("Private unsent text");
  await bucket.getByTitle("Edit project").click();
  await button("Archive").click();
  await expect(
    p.getByRole("heading", { name: "Choose a project" }),
  ).toBeVisible();
  await expect(box).toHaveCount(0);
  await p.reload();
  await expect(
    p.getByRole("heading", { name: "Choose a project" }),
  ).toBeVisible();
  await p
    .locator(".project-picker")
    .getByRole("button", { name: "Personal", exact: true })
    .click();
  await expect(box).toHaveValue("");
  await expect(p.locator(".project-tree")).not.toContainText(
    "Second bucket message",
  );
});

test("stale project selection cannot use a different bucket", async ({
  page: p,
}) => {
  await p.goto("/");
  await expect(p.getByTitle("New project")).toBeEnabled();
  await p.evaluate(() =>
    localStorage.setItem("last", JSON.stringify(["gone", ""])),
  );
  await p.reload();
  await expect(
    p.getByRole("heading", { name: "Choose a project" }),
  ).toBeVisible();
  await p.keyboard.press("ControlOrMeta+Shift+o");
  await expect(p.getByLabel("Message", { exact: true })).toHaveCount(0);
  await p.getByRole("button", { name: /^Search/ }).click();
  await expect(p.getByLabel("Search scope")).toHaveValue("all");
  await expect(p.getByText("Import conversations")).toHaveCount(0);
});
