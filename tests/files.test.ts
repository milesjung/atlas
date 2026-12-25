import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import sharp from "sharp";
import { fileAction, evidence } from "../src/server/files";
import { db, deleteProject, saveProject } from "../src/server/store";
import type { Resource } from "../src/contracts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atlas-files-"));
  vi.stubEnv("ATLAS_DATA_DIR", dir);
  saveProject({
    id: "other",
    name: "Other",
    instructions: "",
    archived: false,
  });
});
afterEach(() => {
  db().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

function action(op: string, options: Record<string, string> = {}) {
  return fileAction({ projectId: "personal", op, ...options });
}
async function add(
  name: string,
  data: string | Uint8Array,
  extra: Record<string, string> = {},
) {
  const files = (await action("upload", {
    name,
    base64: Buffer.from(data).toString("base64"),
    ...extra,
  })) as Resource[];
  return files.find((f) => f.name === name)!;
}
test("retains version previews, shares immutable bytes, deletes only unreferenced blobs", async () => {
  const { id } = await add("one.txt", "first", { source: "Original" });
  const duplicate = await add("copy.txt", "first");
  expect(readdirSync(join(dir, "blobs"))).toHaveLength(1);
  const newer = await add("two.csv", "second,version", {
    id,
    source: "Revision",
  });
  expect(newer.version).toBe(2);
  db().close();
  expect(await action("preview", { id, version: "1" })).toMatchObject({
    text: "first",
    mime: "text/plain",
  });
  expect(await action("preview", { id })).toMatchObject({
    text: "second,version",
    mime: "text/csv",
  });
  await action("delete", { id });
  expect(readdirSync(join(dir, "blobs"))).toHaveLength(1);
  expect(await action("preview", { id: duplicate.id })).toMatchObject({
    text: "first",
  });
  deleteProject("personal");
  expect(db().prepare("SELECT * FROM file_index").all()).toHaveLength(0);
});

test("retrieves required and matching latest versions only, rejecting stale or foreign selections", async () => {
  const a = await add("required.txt", "Always");
  const b = await add("reference.txt", "Borealis");
  const c = await add("manual.txt", "Manual");
  const d = await add("excluded.txt", "Borealis");
  await action("edit", { id: a.id, mode: "always" });
  await action("edit", { id: b.id, mode: "auto" });
  await action("edit", { id: d.id, mode: "excluded" });
  expect(evidence("personal", "other", []).map((x) => x.id)).toEqual([a.id]);
  expect(
    evidence("personal", "Borealis", [c.id, c.id])
      .map((x) => x.id)
      .sort(),
  ).toEqual([a.id, b.id, c.id].sort());
  await add("next.txt", "Unrelated", { id: b.id });
  expect(evidence("personal", "Borealis", []).map((x) => x.id)).toEqual([a.id]);
  expect(evidence("personal", "Unrelated", [])[1]).toMatchObject({
    id: b.id,
    version: 2,
  });
  expect(() => evidence("personal", "", [d.id])).toThrow(/excluded/);
  expect(() => evidence("other", "", [a.id])).toThrow(/unavailable/);
  for (const op of ["preview", "edit", "delete", "upload"]) {
    await expect(action(op, { id: a.id, projectId: "other" })).rejects.toThrow(
      /unavailable/,
    );
  }
});

test("rejects traversal, oversized text, fake raster and malformed data", async () => {
  for (const [name, data] of [
    ["../notes.txt", "hi"],
    ["fake.png", "<svg/>"],
    ["bad.txt", "a\0b"],
    ["huge.txt", "x".repeat(1000001)],
  ]) {
    await expect(add(name, data)).rejects.toThrow();
  }
  await expect(
    action("upload", { name: "a.txt", base64: "!bad" }),
  ).rejects.toThrow();
  expect(await action("list")).toEqual([]);
});

test("previews a raster image and supplies only its manual description", async () => {
  const png = await sharp({
    create: { width: 4, height: 4, channels: 3, background: "blue" },
  })
    .png()
    .toBuffer();
  const { id } = await add("image.png", png);
  expect(await action("preview", { id })).toMatchObject({
    mime: "image/png",
    base64: png.toString("base64"),
  });
  expect(() => evidence("personal", "", [id])).toThrow(/description/);
  await action("edit", { id, source: "A blue square" });
  expect(evidence("personal", "", [id])[0].excerpt).toEqual("A blue square");
});

test("extracts DOCX paragraphs and XLSX shared, inline and numeric values, blocking DTDs", async () => {
  const doc = zipSync({
    "word/document.xml": strToU8(
      '<w:document xmlns:w="urn:w"><w:p><w:r><w:t>Alpha &amp; Beta</w:t></w:r></w:p></w:document>',
    ),
  });
  const sheet = zipSync({
    "xl/sharedStrings.xml": strToU8("<sst><si><t>Total</t></si></sst>"),
    "xl/worksheets/sheet1.xml": strToU8(
      '<worksheet><row><c t="s"><v>0</v></c><c><v>45</v></c><c t="inlineStr"><is><t>USD</t></is></c></row></worksheet>',
    ),
  });
  const a = await add("doc.docx", doc);
  const b = await add("sheet.xlsx", sheet);
  expect(await action("preview", { id: a.id })).toMatchObject({
    text: "Alpha & Beta",
  });
  expect(await action("preview", { id: b.id })).toMatchObject({
    text: "Total\t45\tUSD",
  });
  const hostile = zipSync({ "word/document.xml": strToU8("<!DOCTYPE x><x/>") });
  await expect(add("bad.docx", hostile)).rejects.toThrow();
}, 30000);

function pdf(scan?: Buffer) {
  const content = scan
    ? "q 440 0 0 105 0 0 cm /Scan Do Q"
    : "BT /F1 12 Tf 30 80 Td (Atlas text) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    scan
      ? "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 440 105] /Resources << /XObject << /Scan 4 0 R >> >> /Contents 5 0 R >>"
      : "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    scan
      ? `<< /Type /XObject /Subtype /Image /Width 880 /Height 210 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${scan.length} >>\nstream\n${scan.toString("latin1")}\nendstream`
      : "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let data = "%PDF-1.4\n";
  let table = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((obj, i) => {
    table += String(data.length).padStart(10, "0") + " 00000 n \n";
    data += i + 1 + " 0 obj\n" + obj + "\nendobj\n";
  });
  return (
    data +
    table +
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
    data.length +
    "\n%%EOF"
  );
}

test("extracts embedded PDF text offline", async () => {
  const { id } = await add("sample.pdf", pdf());
  expect(await action("preview", { id })).toMatchObject({ text: "Atlas text" });
}, 40000);
test("recognizes English locally from an explicitly selected image", async () => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const canvas = createCanvas(880, 210);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 880, 210);
  ctx.font = "64px Arial";
  ctx.fillStyle = "black";
  ctx.fillText("ATLAS LIBRARY", 40, 120);
  const f = await add("scan.png", canvas.toBuffer("image/png"), { ocr: "yes" });
  expect(evidence("personal", "", [f.id])[0].excerpt).toMatch(/ATLAS LIBRARY/i);
  const jpeg = await sharp(canvas.toBuffer("image/png")).jpeg().toBuffer();
  const scanned = await add("scan.pdf", Buffer.from(pdf(jpeg), "latin1"));
  expect(evidence("personal", "", [scanned.id])[0].excerpt).toMatch(
    /OCR page 1.*ATLAS LIBRARY/is,
  );
});
