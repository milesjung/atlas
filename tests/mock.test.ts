import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { mock } from "../src/server/mock";
import Markdown from "../src/ui/Markdown";

function render(text: string) {
  return renderToStaticMarkup(createElement(Markdown, { text }));
}

it("streams a rich local example when the latest user asks for formatting", async () => {
  const fetchSpy = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("offline"));
  try {
    const stream = mock(
      [
        { role: "developer", content: "private context" },
        { role: "user", content: "show formatting" },
      ],
      new AbortController().signal,
    );
    const chunks = await Array.fromAsync(stream);
    expect(chunks.length).toBeGreaterThan(10);
    const html = render(chunks.join(""));
    for (const marker of [
      "<table",
      "katex",
      "hljs-keyword",
      "Copy code",
      "12",
    ]) {
      expect(html).toContain(marker);
    }
    expect(html).not.toContain("private context");
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    fetchSpy.mockRestore();
  }
});

it("uses the latest user input and aborts while waiting for another chunk", async () => {
  const controller = new AbortController();
  const stream = mock(
    [
      { role: "user", content: "show formatting" },
      { role: "user", content: "Hello there" },
    ],
    controller.signal,
  );
  let prefix = "";
  for (let i = 0; i < 4; i++) prefix += (await stream.next()).value;
  expect(prefix).toContain("**2 words**");
  const waiting = stream.next();
  controller.abort();
  await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
  expect((await stream.next()).done).toBe(true);
});

it("aborts before producing output", async () => {
  await expect(mock([], AbortSignal.abort()).next()).rejects.toMatchObject({
    name: "AbortError",
  });
});

it("blocks raw HTML, images, unsafe links and trusted-only math commands", () => {
  const html = render(`<img src="https://example.org">

![alt](https://example.org) [unsafe](javascript:alert) [valid](https://example.com)

$\\includegraphics{https://example.org}$`);
  expect(html).not.toMatch(/<img|javascript:|src=/);
  expect(html).toContain('href="https://example.com"');
  expect(html).toContain('rel="noopener noreferrer"');
});
