import type { ReactNode } from "react";

// A pipeline's README as React elements, never as HTML: headings, paragraphs, lists, quotes, code
// blocks and tables, with inline code, emphasis and links. Raw HTML is dropped (a line that is a
// tag) or shown as its text (a tag inside a line); images are left out, so a README loads nothing
// from elsewhere; a link is kept only for http(s) and mailto.

export type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "quote"; text: string }
  | { kind: "code"; text: string }
  | { kind: "table"; rows: string[][] };

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HTML_LINE = /^\s*<\/?[A-Za-z!][^>]*>?\s*$|^\s*<!--/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

/** The README's blocks, in order. */
export function parseMarkdown(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  const paragraph: string[] = [];
  const flush = () => {
    const joined = paragraph.join(" ").trim();
    if (joined) blocks.push({ kind: "paragraph", text: joined });
    paragraph.length = 0;
  };
  let inComment = false;
  while (i < lines.length) {
    const line = lines[i];
    if (inComment) {
      if (line.includes("-->")) inComment = false;
      i++;
      continue;
    }
    if (line.trim().startsWith("<!--") && !line.includes("-->")) {
      flush();
      inComment = true;
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      blocks.push({ kind: "code", text: body.join("\n") });
      i++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({ kind: "heading", level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }
    if (!line.trim() || HTML_LINE.test(line) || RULE.test(line)) {
      flush();
      i++;
      continue;
    }
    if (line.trim().startsWith("|") && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])) {
      flush();
      const rows: string[][] = [];
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      rows.push(cells(line));
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(cells(lines[i++]));
      blocks.push({ kind: "table", rows });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    if (bullet || numbered) {
      flush();
      const ordered = !bullet;
      const items: string[] = [];
      while (i < lines.length) {
        const m = (ordered ? NUMBERED : BULLET).exec(lines[i]);
        if (m) items.push(m[1]);
        else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) items[items.length - 1] += ` ${lines[i].trim()}`;
        else break;
        i++;
      }
      blocks.push({ kind: "list", ordered, items });
      continue;
    }
    if (line.trim().startsWith(">")) {
      flush();
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) quote.push(lines[i++].trim().replace(/^>\s?/, ""));
      blocks.push({ kind: "quote", text: quote.join(" ") });
      continue;
    }
    paragraph.push(line.trim());
    i++;
  }
  flush();
  return blocks.filter((b) => b.kind !== "paragraph" || inlineText(b.text).trim() !== "");
}

const SAFE_URL = /^(https?:|mailto:)/i;
// images are dropped before; then links, code, bold, italic; a tag inside a line keeps only its text
const IMAGE = /!\[[^\]]*\]\([^)]*\)/g;
const INLINE = /\[([^\]]*)\]\(([^)\s]*)(?:\s+"[^"]*")?\)|`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|(?<![\w])_([^_\s][^_]*)_(?![\w])|<\/?[A-Za-z][^>]*>/g;

/** A line's text with no markup, to tell an empty paragraph (a row of badges) from a real one. */
const inlineText = (text: string): string => renderInline(text).map((n) => (typeof n === "string" ? n : "x")).join("");

/** A line's inline markup as React nodes. */
export function renderInline(source: string): ReactNode[] {
  const text = source.replace(IMAGE, "");
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    last = m.index + m[0].length;
    const [all, linkText, href, code, bold, bold2, em, em2] = m;
    if (all.startsWith("<")) continue;
    if (linkText !== undefined) {
      const inner = renderInline(linkText);
      if (!inner.length) continue;
      out.push(
        SAFE_URL.test(href ?? "") ? (
          <a key={key++} href={href} target="_blank" rel="noopener noreferrer">
            {inner}
          </a>
        ) : (
          <span key={key++}>{inner}</span>
        ),
      );
    } else if (code !== undefined) out.push(<code key={key++}>{code}</code>);
    else if ((bold ?? bold2) !== undefined) out.push(<strong key={key++}>{renderInline(bold ?? bold2)}</strong>);
    else if ((em ?? em2) !== undefined) out.push(<em key={key++}>{renderInline(em ?? em2)}</em>);
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** The README's blocks; its highest heading becomes an h`top` (the card's own title is an h3). */
export function Markdown({ blocks, top = 4 }: { blocks: Block[]; top?: number }) {
  const highest = Math.min(6, ...blocks.map((b) => (b.kind === "heading" ? b.level : 6)));
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "heading": {
            const H = `h${Math.min(6, top + b.level - highest)}` as "h4";
            return <H key={i}>{renderInline(b.text)}</H>;
          }
          case "paragraph":
            return <p key={i}>{renderInline(b.text)}</p>;
          case "quote":
            return <blockquote key={i}>{renderInline(b.text)}</blockquote>;
          case "code":
            return (
              <pre key={i}>
                <code>{b.text}</code>
              </pre>
            );
          case "list": {
            const L = b.ordered ? "ol" : "ul";
            return (
              <L key={i}>
                {b.items.map((item, j) => (
                  <li key={j}>{renderInline(item)}</li>
                ))}
              </L>
            );
          }
          case "table":
            return (
              <div key={i} className="sp-md-table">
                <table>
                  <thead>
                    <tr>
                      {b.rows[0].map((c, j) => (
                        <th key={j} scope="col">
                          {renderInline(c)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.slice(1).map((row, r) => (
                      <tr key={r}>
                        {row.map((c, j) => (
                          <td key={j}>{renderInline(c)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </>
  );
}
