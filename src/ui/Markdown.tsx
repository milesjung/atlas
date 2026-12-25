"use client";

import {
  memo,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
} from "react";
import ReactMarkdown, {
  type Components,
  type ExtraProps,
} from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";
import "katex/dist/katex.min.css";
import "./markdown.css";

// Register the highlight.js grammars once across streamed updates.
const highlight = rehypeHighlight();

function CodeBlock({
  children,
  node,
}: ComponentPropsWithoutRef<"pre"> & ExtraProps) {
  const block = useRef<HTMLPreElement>(null);
  const [status, setStatus] = useState("Copy code");
  const code = node?.children[0];
  const classes = code?.type === "element" && code.properties.className;
  const language = Array.isArray(classes)
    ? classes
        .map(String)
        .find((name) => name.startsWith("language-"))
        ?.slice(9)
    : undefined;

  useEffect(() => {
    if (status === "Copy code") return;
    const timer = setTimeout(() => setStatus("Copy code"), 2000);
    return () => clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(block.current?.textContent ?? "");
      setStatus("Copied");
    } catch {
      setStatus("Copy failed");
    }
  }

  return (
    <div className="md-code">
      <div className="md-code-bar">
        <span>{language || "Code"}</span>
        <button type="button" onClick={copy} aria-live="polite">
          {status === "Copied" ? <Check size={13} /> : <Copy size={13} />}
          {status}
        </button>
      </div>
      <pre ref={block} tabIndex={0}>
        {children}
      </pre>
    </div>
  );
}

const components: Components = {
  pre: CodeBlock,
  table: ({ children }) => (
    <div className="md-table" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
  img: ({ alt }) => <span className="md-image">{alt || "Image omitted"}</span>,
  a: ({ href, children }) =>
    href && /^https?:\/\//i.test(href) ? (
      <a href={href} rel="noopener noreferrer" target="_blank">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
};

export default memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="atlas-markdown">
      <ReactMarkdown
        skipHtml
        components={components}
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[
          [rehypeKatex, { trust: false, maxSize: 20, maxExpand: 500 }],
          () => highlight,
        ]}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
