// Text sections for commercial bids (licenses, handover deliverables, required
// price breakdowns, assumptions): things a request for proposals asks for
// that are not priced line items.
//
// SHARED FILE: an identical copy lives in shield-estimate-page at
// app/proposal/[token]/InfoSections.tsx (like FrontMatter.tsx). Change both.
import type { ReactNode } from "react";

export type InfoSection = {
  id: string;
  title: string;
  /** Paragraphs separated by blank lines; "- " lines are bullets; "### " a
   *  sub-heading; **bold** is bold. */
  body: string;
  /** Optional table under the body. The first row is the header. */
  rows?: string[][];
  /** Before the priced sections (default) or after the pricing summary. */
  place?: "before" | "after";
};

/** A proposal's mode. Anything but "commercial" is the residential layout. */
export const isCommercialMode = (meta: { mode?: string } | null | undefined) => meta?.mode === "commercial";

/** "a | b" lines to table rows, and back, for the editor's plain textarea. */
export const rowsFromText = (text: string): string[][] =>
  text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => l.split("|").map((c) => c.trim()));
export const rowsToText = (rows: string[][] | undefined): string => (rows ?? []).map((r) => r.join(" | ")).join("\n");

/** A cell or line may open with a colour dot: "{#2456c8} O-13". */
function inline(text: string): ReactNode[] {
  const dot = text.match(/^\{(#[0-9a-fA-F]{6})\}\s*/);
  if (dot) {
    return [
      <span key="dot" style={{ display: "inline-block", width: ".7em", height: ".7em", borderRadius: "50%", background: dot[1], marginRight: ".45em", verticalAlign: "baseline" }} />,
      ...inlineText(text.slice(dot[0].length)),
    ];
  }
  return inlineText(text);
}

/** Bold (**text**) and web links ([text](https://…)); anything else is plain text. */
function inlineText(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g).filter(Boolean).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) return <b key={i}>{part.slice(2, -2)}</b>;
    const link = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (link) return <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer" style={{ color: "#1244d3", fontWeight: 600, textDecoration: "underline" }}>{link[1]}</a>;
    return <span key={i}>{part}</span>;
  });
}

export function infoBlocks(body: string): { kind: "p" | "ul" | "h"; lines: string[] }[] {
  const out: { kind: "p" | "ul" | "h"; lines: string[] }[] = [];
  for (const chunk of body.split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (lines.every((l) => l.startsWith("- "))) out.push({ kind: "ul", lines: lines.map((l) => l.slice(2)) });
    else if (lines.length === 1 && lines[0].startsWith("### ")) out.push({ kind: "h", lines: [lines[0].slice(4)] });
    else out.push({ kind: "p", lines: [lines.join(" ")] });
  }
  return out;
}

const cell: React.CSSProperties = { padding: ".5rem .7rem", borderBottom: "1px solid #e3e8f0", textAlign: "left", verticalAlign: "top", fontSize: ".9rem" };

export function InfoSectionView({ section }: { section: InfoSection }) {
  const rows = section.rows ?? [];
  return (
    <section className="info-section">
      <h2 style={{ fontSize: "1.25rem", margin: "1.4rem 0 .5rem", color: "#16233c" }}>{section.title}</h2>
      {infoBlocks(section.body).map((b, i) =>
        b.kind === "ul"
          ? <ul key={i} style={{ margin: ".3rem 0 .7rem 1.1rem", padding: 0, lineHeight: 1.5, fontSize: ".92rem" }}>{b.lines.map((l, j) => <li key={j} style={{ marginBottom: ".2rem" }}>{inline(l)}</li>)}</ul>
          : b.kind === "h"
          ? <h3 key={i} style={{ fontSize: "1rem", margin: ".9rem 0 .3rem", color: "#16233c" }}>{b.lines[0]}</h3>
          : <p key={i} style={{ margin: ".3rem 0 .6rem", lineHeight: 1.55, fontSize: ".92rem" }}>{inline(b.lines[0])}</p>)}
      {rows.length > 1 && (
        <table style={{ width: "100%", borderCollapse: "collapse", margin: ".4rem 0 .8rem", border: "1px solid #e3e8f0", borderRadius: 8 }}>
          <thead><tr>{rows[0].map((h, i) => <th key={i} style={{ ...cell, background: "#f3f6fb", fontSize: ".78rem", letterSpacing: ".04em", textTransform: "uppercase", color: "#4a5568" }}>{h}</th>)}</tr></thead>
          <tbody>{rows.slice(1).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={{ ...cell, fontWeight: j === 0 ? 600 : 400, textAlign: /^[−-]?\$[\d,]/.test(c) && j > 0 ? "right" : "left" }}>{inline(c)}</td>)}</tr>)}</tbody>
        </table>
      )}
    </section>
  );
}
