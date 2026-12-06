"use client";

import type { ReactNode } from "react";

// ── Inline parser ───────────────────────────────────────────────────────────
// Handles **bold**, `code`, [text](https://url) links, and bare https:// URLs.
// Everything is built as React nodes from matched text — there is no
// dangerouslySetInnerHTML anywhere, so HTML in the source can never be
// injected: it is rendered as inert plain text. Only http(s) URLs are ever
// linked, so javascript: / data: hrefs are impossible by construction.

const INLINE_RE =
  /(\*\*[^*]+\*\*)|(`[^`]+`)|(\[[^\]]+\]\((https?:\/\/[^)\s]+)\))|(https?:\/\/[^\s<)*]+)/g;

function parseInline(text: string): ReactNode {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  let key = 0;

  // Fresh regex state per call (INLINE_RE is module-level with /g).
  INLINE_RE.lastIndex = 0;
  while ((m = INLINE_RE.exec(text)) !== null) {
    if (m.index > lastIndex) nodes.push(text.slice(lastIndex, m.index));

    if (m[1]) {
      // **bold**
      nodes.push(
        <strong key={key++} style={{ color: "var(--parchment)", fontWeight: 600 }}>
          {m[1].slice(2, -2)}
        </strong>
      );
    } else if (m[2]) {
      // `code`
      nodes.push(
        <code
          key={key++}
          style={{
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            fontSize: "0.8em",
            background: "rgba(200,162,74,0.12)",
            border: "1px solid rgba(200,162,74,0.25)",
            borderRadius: 4,
            padding: "1px 5px",
            color: "var(--brass)",
          }}
        >
          {m[2].slice(1, -1)}
        </code>
      );
    } else if (m[3]) {
      // [text](url) — m[4] is the href, already constrained to http(s) by the regex.
      nodes.push(
        <a
          key={key++}
          href={m[4]}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: "var(--brass)", textDecoration: "underline", textUnderlineOffset: 2 }}
        >
          {m[3].slice(1, m[3].indexOf("]("))}
        </a>
      );
    } else if (m[5]) {
      // Bare URL — strip trailing punctuation that is sentence punctuation,
      // not part of the URL, and render it as plain text after the link.
      const raw = m[5];
      const stripped = raw.replace(/[.,;:!?]+$/, "");
      const trail = raw.slice(stripped.length);
      nodes.push(
        <a
          key={key++}
          href={stripped}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: "var(--brass)", textDecoration: "underline", textUnderlineOffset: 2 }}
        >
          {stripped}
        </a>
      );
      if (trail) nodes.push(trail);
    }

    lastIndex = m.index + m[0].length;
  }

  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

// ── Block-level parser ────────────────────────────────────────────────────────

interface Block {
  type: "h2" | "h3" | "ol" | "ul" | "p" | "blank";
  items?: string[];  // for ol / ul
  text?: string;     // for h2 / h3 / p
}

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.startsWith("### ")) {
      blocks.push({ type: "h3", text: line.slice(4) });
      i++;
    } else if (line.startsWith("## ")) {
      blocks.push({ type: "h2", text: line.slice(3) });
      i++;
    } else if (/^\d+\.\s/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s/.test(lines[i])) {
        items.push(lines[i].replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push({ type: "ol", items });
    } else if (/^[-*]\s/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s/.test(lines[i])) {
        items.push(lines[i].replace(/^[-*]\s+/, ""));
        i++;
      }
      blocks.push({ type: "ul", items });
    } else if (line.trim() === "") {
      blocks.push({ type: "blank" });
      i++;
    } else {
      blocks.push({ type: "p", text: line });
      i++;
    }
  }

  return blocks;
}

// ── Renderer ─────────────────────────────────────────────────────────────────

interface Props {
  text: string;
  className?: string;
}

export default function Markdown({ text, className }: Props) {
  const blocks = parseBlocks(text);

  return (
    <div className={className} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {blocks.map((block, bi) => {
        if (block.type === "blank") return null;

        if (block.type === "h2") {
          return (
            <h3
              key={bi}
              style={{
                fontFamily: "var(--font-display)",
                fontSize: "0.82rem",
                fontWeight: 600,
                letterSpacing: "0.1em",
                textTransform: "uppercase",
                color: "var(--brass)",
                margin: "6px 0 0",
              }}
            >
              {parseInline(block.text ?? "")}
            </h3>
          );
        }

        if (block.type === "h3") {
          return (
            <h4
              key={bi}
              style={{
                fontFamily: "var(--font-display)",
                fontSize: "0.78rem",
                fontWeight: 600,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "var(--muted)",
                margin: "4px 0 0",
              }}
            >
              {parseInline(block.text ?? "")}
            </h4>
          );
        }

        if (block.type === "ol") {
          return (
            <ol key={bi} style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 7 }}>
              {block.items?.map((item, ii) => (
                <li key={ii} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <span
                    style={{
                      flexShrink: 0,
                      width: 20, height: 20,
                      borderRadius: "50%",
                      background: "rgba(200,162,74,0.15)",
                      border: "1px solid rgba(200,162,74,0.35)",
                      color: "var(--brass)",
                      fontSize: "0.68rem",
                      fontWeight: 700,
                      display: "flex", alignItems: "center", justifyContent: "center",
                    }}
                  >
                    {ii + 1}
                  </span>
                  <span style={{ fontSize: "0.85rem", lineHeight: 1.6, color: "var(--parchment)" }}>
                    {parseInline(item)}
                  </span>
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === "ul") {
          return (
            <ul key={bi} style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
              {block.items?.map((item, ii) => (
                <li key={ii} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <span style={{ color: "var(--brass)", flexShrink: 0, marginTop: 2 }}>✦</span>
                  <span style={{ fontSize: "0.85rem", lineHeight: 1.6, color: "var(--parchment)" }}>
                    {parseInline(item)}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        // paragraph
        return (
          <p key={bi} style={{ fontSize: "0.875rem", lineHeight: 1.7, color: "var(--parchment)", margin: 0 }}>
            {parseInline(block.text ?? "")}
          </p>
        );
      })}
    </div>
  );
}
