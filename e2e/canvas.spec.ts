import { test, expect, type Page, type Locator } from "@playwright/test";
import type { Saved } from "../src/ui/canvas/history";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true });
const panel = (p: Page) => p.locator(".ac-panel");
const card = (p: Page, name: string) =>
  p.locator(".ac-card").filter({
    has: p.locator("strong", { hasText: new RegExp("^" + name + "$") }),
  });
const close = (p: Page) => button(p, "Close panel").click();
async function open(p: Page) {
  await button(p, "Settings").click();
  await p.getByText("Developer tools").click();
  await p.getByLabel("Use offline mock for testing").check();
  await p.keyboard.press("Escape");
  await button(p, "Agents").click();
  await expect(p.locator(".ac-toolbar")).toBeVisible();
}
async function add(p: Page, name: string, objective: string) {
  await button(p, "Agent").click();
  await expect(field(p, "Name")).toBeFocused();
  await field(p, "Name").fill(name);
  await field(p, "Role").fill(name + " role");
  await field(p, "Objective").fill(objective);
}
async function command(p: Page, label: string) {
  await p.getByTitle("Commands", { exact: true }).click();
  await field(p, "Search commands").fill(label);
  await p.keyboard.press("Enter");
}
async function saved(p: Page): Promise<Saved> {
  return p.evaluate(() =>
    JSON.parse(
      localStorage.getItem(
        "atlas:canvas:" + JSON.stringify(["personal", "mock"]),
      )!,
    ),
  );
}
async function shot(p: Page, name: string) {
  if (!process.env.ATLAS_SHOTS) return;
  await p.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(1))),
      ),
  );
  await p.screenshot({
    path: process.env.ATLAS_SHOTS + "/" + name + ".png",
    animations: "disabled",
  });
}
async function move(p: Page, item: Locator, dx: number, dy: number) {
  const b = (await item.boundingBox())!,
    x = b.x + b.width / 2,
    y = b.y + b.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + dx, y + dy, { steps: 12 });
  await p.mouse.up();
}
test.beforeEach(async ({ page: p }) => {
  await p.route("**/api/auth", (r) =>
    r.fulfill({ json: { connected: false, models: [] } }),
  );
  await p.setViewportSize({ width: 1440, height: 910 });
  await p.goto("/");
  await open(p);
});
test("reverse creation, frame projection, library and project restore", async ({
  page: p,
}) => {
  test.setTimeout(150000);
  await expect(p.locator(".ac-card")).toHaveCount(0);
  await expect(button(p, "Review workflow")).toBeDisabled();
  await p.getByTitle("Toggle sidebar").click();
  await shot(p, "01-blank-canvas");
  await p.locator(".ac-title").click();
  p.once("dialog", (dlg) => dlg.accept("Market brief"));
  await button(p, "Rename canvas").click();
  await add(p, "Editor", "Check claims");
  await field(p, "Token budget").fill("3000");
  await add(p, "Writer", "Draft the brief");
  await field(p, "Role").fill("Brief author");
  await field(p, "Instructions").fill("Flag uncertainty and cite each claim.");
  await add(p, "Scout", "Find sources");
  await add(p, "Analyst", "Estimate size");
  await close(p);
  await card(p, "Writer").click();
  await panel(p).locator("[data-field=inputs] summary").click();
  for (const name of ["Scout", "Analyst"])
    await panel(p).getByRole("checkbox", { name }).check();
  await panel(p).locator("[data-field=outputs] summary").click();
  await panel(p)
    .locator("[data-field=outputs]")
    .getByRole("checkbox", { name: "Editor" })
    .check();
  await close(p);
  await command(p, "Tidy layout");
  await expect(p.locator(".react-flow__edge")).toHaveCount(3);
  await card(p, "Scout").click({ modifiers: ["Shift"] });
  await card(p, "Analyst").click({ modifiers: ["Shift"] });
  await p.getByTitle("Group in frame").click();
  await field(p, "Frame name").fill("Research");
  await close(p);
  await button(p, "Fit view").click();
  const first = (await saved(p)).draft;
  const [editor, writer, scout, analyst] = first.spec.agents;
  expect(editor.depends).toEqual([writer.id]);
  expect(writer.depends).toEqual([scout.id, analyst.id]);
  expect(first.frames[0].members.sort()).toEqual([scout.id, analyst.id].sort());
  await p
    .locator('.react-flow__edge[aria-label="Writer to Editor"] .ac-insert')
    .hover();
  await shot(p, "02-connected-team");
  for (const name of ["Scout", "Analyst"]) {
    await card(p, name).click();
    await button(p, "Save to library").click();
    await button(p, "Dismiss").click();
    await close(p);
  }
  await p.getByTitle("Agent library").click();
  await shot(p, "03-agent-library");
  await close(p);
  await button(p, "Commands for Editor").click();
  await shot(p, "04-commands");
  await p.keyboard.press("Escape");
  await card(p, "Writer").click();
  await field(p, "Role").fill("Brief author and reviewer");
  expect((await saved(p)).draft.positions).toEqual(first.positions);
  await shot(p, "05-agent-inspector");
  await close(p);
  await p
    .locator('.react-flow__edge[aria-label="Writer to Editor"]')
    .press("Enter");
  await expect(field(p, "From · output")).toHaveValue(writer.id);
  await shot(p, "06-cable-inspector");
  await button(p, "Run settings").click();
  await field(p, "Workflow objective").fill(
    "Prepare a market brief with cited estimates and an editorial check.",
  );
  await shot(p, "07-run-settings");
  await close(p);
  await button(p, "Collapse Research").click();
  await expect(p.locator(".ac-bundle")).toHaveText(/2/);
  await shot(p, "08-collapsed-frame");
  await move(p, p.locator(".ac-grab strong"), 35, 50);
  const moved = (await saved(p)).draft;
  expect(moved.positions[scout.id]).not.toEqual(first.positions[scout.id]);
  await p.reload();
  await open(p);
  await button(p, "Expand Research").click();
  const expanded = (await saved(p)).draft;
  expect(expanded.positions).toEqual(moved.positions);
  expect(expanded.spec.agents).toEqual(moved.spec.agents);
  await p.locator(".ac-grab strong").click();
  await button(p, "Duplicate frame").click();
  await expect(p.locator(".ac-card")).toHaveCount(6);
  await expect(p.locator(".react-flow__edge")).toHaveCount(3);
  await p.getByTitle("Undo", { exact: true }).click();
  await expect(p.locator(".ac-card")).toHaveCount(4);
  await p.getByTitle("Redo", { exact: true }).click();
  await expect(p.locator(".ac-card")).toHaveCount(6);
  await p.getByTitle("New project").click();
  await field(p, "Name").fill("Canvas isolation");
  await button(p, "Save project").click();
  await button(p, "Agents").click();
  await expect(p.locator(".ac-empty")).toBeVisible();
  await button(p, "Personal").click();
  await button(p, "Agents").click();
  await expect(p.locator(".ac-card")).toHaveCount(6);
  await p.getByTitle("Change theme").click();
  await button(p, "Fit view").click();
  await shot(p, "09-dark");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.getByTitle("Toggle sidebar").click();
  await button(p, "Zoom in").click();
  await shot(p, "10-narrow");
  await button(p, "Fit view").click();
  await shot(p, "12-narrow-fit");
  await button(p, "Run settings").click();
  await expect(field(p, "Workflow objective")).toBeInViewport();
  await shot(p, "11-narrow-settings");
});
test("keyboard editing, insertion, failed rewiring and draft undo", async ({
  page: p,
}) => {
  await p.keyboard.press("/");
  await field(p, "Search commands").fill("Add agent");
  await p.keyboard.press("Enter");
  await field(p, "Name").fill("A");
  await field(p, "Instructions").fill("do ");
  await p.keyboard.press("/");
  await p.keyboard.press("Delete");
  await expect(field(p, "Instructions")).toHaveValue("do /");
  await button(p, "Close panel").press("Enter");
  await add(p, "B", "Report");
  await panel(p).locator("[data-field=inputs] summary").press("Enter");
  await panel(p).getByRole("checkbox", { name: "A" }).press("Space");
  await close(p);
  await p.locator(".react-flow__edge").press("Enter");
  await button(p, "Insert agent").click();
  await field(p, "Name").fill("C");
  await close(p);
  await expect(p.locator(".react-flow__edge")).toHaveCount(2);
  await p.locator('[aria-label="C to B"]').press("Enter");
  await field(p, "From · output").selectOption({ label: "A" });
  await expect(p.locator('[aria-label="A to B"]')).toHaveCount(1);
  await field(p, "From · output").selectOption({ label: "C" });
  await field(p, "To · input").selectOption({ label: "A" });
  await expect(p.locator(".ac-info")).toContainText("cycle");
  await expect(p.locator('[aria-label="C to B"]')).toHaveCount(1);
  await close(p);
  await p.locator('.react-flow__node[aria-label="C"]').press("Enter");
  await button(p, "Delete agent").press("Enter");
  await expect(p.locator(".react-flow__edge")).toHaveCount(0);
  await p.keyboard.press("ControlOrMeta+z");
  await expect(p.locator(".react-flow__edge")).toHaveCount(2);
});
test("revoked files block dispatch and never follow library copies", async ({
  page: p,
}) => {
  await button(p, "Files").click();
  await p.getByLabel("Choose local file").setInputFiles({
    name: "access.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Offline fixture"),
  });
  await button(p, "Save to project").click();
  await expect(button(p, "Attach access.txt")).toBeVisible();
  await button(p, "Agents").click();
  await add(p, "Reader", "Read selected text");
  await panel(p).locator("[data-field=files]").click();
  await p.getByRole("checkbox", { name: /access.txt/ }).check();
  await button(p, "Save to library").click();
  await p.getByTitle("Agent library").click();
  await button(p, "Reader").click();
  await expect(panel(p).locator("[data-field=files]")).toContainText("None");
  await button(p, "Run settings").click();
  await field(p, "Workflow objective").fill("Summarize");
  await button(p, "Files").click();
  await p.locator(".bank-name").filter({ hasText: "access.txt" }).click();
  await p.locator("select[name=mode]").selectOption("excluded");
  await button(p, "Save changes").click();
  await expect(button(p, "Attach access.txt")).toHaveCount(0);
  await button(p, "Agents").click();
  await button(p, "Review workflow").click();
  await expect(button(p, "Remove unavailable file")).toBeVisible();
  await expect(button(p, "Run local mock")).toHaveCount(0);
});
test("pointer connections, drag placement, empty frame and narrow controls", async ({
  page: p,
}) => {
  await p
    .locator(".react-flow__pane")
    .dblclick({ position: { x: 150, y: 140 } });
  await field(p, "Name").fill("One");
  await close(p);
  await p.getByTitle("Agent library").click();
  await button(p, "Blank agent").dragTo(p.locator(".react-flow__pane"), {
    targetPosition: { x: 710, y: 240 },
  });
  await field(p, "Name").fill("Two");
  await close(p);
  await button(p, "Fit view").click();
  const source = card(p, "One").locator(".source");
  const target = card(p, "Two").locator(".target");
  await source.dragTo(target, { steps: 18 });
  await expect(p.locator(".react-flow__edge")).toHaveCount(1);
  await p.locator(".react-flow__pane").click({ position: { x: 8, y: 8 } });
  await p.getByTitle("Draw frame").click();
  const box = await p.locator(".ac-draw").boundingBox();
  await p.mouse.move(box!.x + 60, box!.y + 20);
  await p.mouse.down();
  await p.mouse.move(box!.x + 370, box!.y + 190, { steps: 10 });
  await p.mouse.up();
  await expect(field(p, "Frame name")).toBeFocused();
  await field(p, "Frame name").fill("Optional");
  await button(p, "Ungroup").click();
  await expect(p.locator(".ac-frame")).toHaveCount(0);
  await expect(p.locator(".react-flow__edge")).toHaveCount(1);
});

test("preset isolation, explicit reset and route-specific restore", async ({
  page: p,
}) => {
  await add(p, "Proofreader", "Check facts");
  await button(p, "Save to library").click();
  await button(p, "Dismiss").click();
  await p.getByTitle("Agent library").click();
  p.once("dialog", (d) => d.accept("Copy editor"));
  await button(p, "Rename Proofreader").click();
  await button(p, "Copy editor").click();
  await expect(card(p, "Proofreader")).toHaveCount(1);
  await expect(card(p, "Copy editor")).toHaveCount(1);
  await p.getByTitle("Agent library").click();
  p.once("dialog", (d) => d.accept());
  await button(p, "Delete Copy editor").click();
  await expect(card(p, "Copy editor")).toHaveCount(1);
  await close(p);
  await p.locator(".ac-title").click();
  p.once("dialog", (d) => d.dismiss());
  await button(p, "New canvas").click();
  await expect(p.locator(".ac-card")).toHaveCount(2);
  p.once("dialog", (d) => d.accept());
  await button(p, "New canvas").click();
  await expect(p.locator(".ac-empty")).toBeVisible();
  await p.getByTitle("Undo", { exact: true }).click();
  await expect(p.locator(".ac-card")).toHaveCount(2);
  await p.reload();
  await button(p, "Agents").click();
  await expect(p.locator(".ac-empty")).toBeVisible();
  await open(p);
  await expect(p.locator(".ac-card")).toHaveCount(2);
});

test("drop on empty space offers a cancellable connection and review focuses missing values", async ({
  page: p,
}) => {
  await add(p, "Origin", "Collect");
  await close(p);
  const source = card(p, "Origin").locator(".source");
  const pane = p.locator(".react-flow__pane");
  const offer = button(p, "Add connected agent");
  await source.dragTo(pane, { targetPosition: { x: 970, y: 380 }, steps: 16 });
  await expect(offer).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(offer).toHaveCount(0);
  await expect(p.locator(".ac-card")).toHaveCount(1);
  await source.dragTo(pane, { targetPosition: { x: 970, y: 380 }, steps: 16 });
  await offer.click();
  await expect(field(p, "Name")).toBeFocused();
  await expect(p.locator(".react-flow__edge")).toHaveCount(1);
  await button(p, "Review workflow").click();
  await expect(field(p, "Workflow objective")).toBeFocused();
  await field(p, "Workflow objective").fill("Prepare summary");
  await panel(p).getByRole("button", { name: "Review workflow" }).click();
  await expect(field(p, "Name")).toBeFocused();
});

test("resize after checking and unchecking a distant member", async ({
  page: p,
}) => {
  await add(p, "Observer", "Read");
  await close(p);
  await p.locator(".react-flow__pane").click({ position: { x: 10, y: 10 } });
  await p.getByTitle("Draw frame").click();
  const area = (await p.locator(".ac-draw").boundingBox())!;
  await p.mouse.move(area.x + 45, area.y + 55);
  await p.mouse.down();
  await p.mouse.move(area.x + 300, area.y + 255, { steps: 10 });
  await p.mouse.up();
  await expect(field(p, "Frame name")).toBeVisible();
  const initial = (await saved(p)).draft;
  const member = panel(p).getByRole("checkbox", { name: "Observer" });
  await member.check();
  expect((await saved(p)).draft.frames[0].width).toBeGreaterThan(
    initial.frames[0].width,
  );
  await member.uncheck();
  const cleared = (await saved(p)).draft;
  expect(cleared.frames[0]).toMatchObject(initial.frames[0]);
  await expect(p.locator(".ac-resize")).toBeInViewport();
  await move(p, p.locator(".ac-resize"), 55, 40);
  const resized = (await saved(p)).draft.frames[0];
  expect(resized.width).toBeGreaterThan(initial.frames[0].width);
  expect(resized.height).toBeGreaterThan(initial.frames[0].height);
  await p.getByTitle("Undo", { exact: true }).click();
  expect((await saved(p)).draft.frames[0]).toMatchObject(initial.frames[0]);
  await p.locator(".ac-grab strong").click();
  await field(p, "Width").fill("320");
  await field(p, "Width").press("Enter");
  await field(p, "Height").fill("210");
  await field(p, "Height").press("Enter");
  await member.check();
  await p.reload();
  await open(p);
  await p.locator(".ac-grab strong").click();
  await member.uncheck();
  const restored = (await saved(p)).draft;
  expect(restored.frames[0]).toMatchObject({
    width: 320,
    height: 210,
    members: [],
  });
  expect(restored.positions).toEqual(initial.positions);
});

test("arrows remain mounted throughout agent and frame drags", async ({
  page: p,
}) => {
  await add(p, "Source", "Collect");
  await add(p, "Target", "Write");
  await panel(p).locator("[data-field=inputs] summary").click();
  await panel(p).getByRole("checkbox", { name: "Source" }).check();
  await close(p);
  await command(p, "Tidy layout");
  const path = p.locator(".ac-surface .react-flow__edge-path");
  async function dragContinuously(handle: Locator) {
    await handle.hover(); // Wait for Tidy or collapse to settle before grabbing the tile.
    await expect(path).toBeAttached();
    const trace = await path.evaluateHandle((el) => {
      const state = {
        removed: false,
        missing: 0,
        paths: new Set<string>(),
        stop: () => {},
      };
      const observer = new MutationObserver(() => {
        if (!el.isConnected) state.removed = true;
      });
      observer.observe(el.closest(".ac-surface")!, {
        childList: true,
        subtree: true,
      });
      let frame: number;
      function sample() {
        const d = el.getAttribute("d");
        const marker = el
          .getAttribute("marker-end")
          ?.match(/#(.+?)['"]?\)$/)?.[1];
        if (
          !el.isConnected ||
          !el.checkVisibility({
            visibilityProperty: true,
            opacityProperty: true,
          }) ||
          !marker ||
          !document.getElementById(marker) ||
          !d
        )
          state.missing++;
        else state.paths.add(d);
        frame = requestAnimationFrame(sample);
      }
      sample();
      state.stop = () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
      };
      return state;
    });
    const start = (await handle.boundingBox())!;
    await p.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await p.mouse.move(
        start.x + start.width / 2 + i * 5,
        start.y + start.height / 2 + i * 8,
      );
      await p.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          ),
      );
    }
    await p.mouse.up();
    const result = await trace.evaluate((state) => {
      state.stop();
      return {
        removed: state.removed,
        missing: state.missing,
        positions: state.paths.size,
      };
    });
    await trace.dispose();
    expect(result).toMatchObject({ removed: false, missing: 0 });
    expect(result.positions).toBeGreaterThan(1);
  }
  await dragContinuously(card(p, "Target").locator("strong"));
  await p.locator(".react-flow__pane").click({ position: { x: 10, y: 10 } });
  await button(p, "Commands for Source").click();
  await p.getByRole("option", { name: "Group in frame" }).click();
  await close(p);
  await dragContinuously(p.locator(".ac-grab strong"));
  await button(p, "Collapse Frame").click();
  await dragContinuously(p.locator(".ac-folded strong"));
});
