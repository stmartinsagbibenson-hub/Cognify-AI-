import type { ReactNode } from "react";

interface BlockKey { current: number }

const superscript: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ",
};
const subscript: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎",
};
const mathSymbols: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", theta: "θ", lambda: "λ", mu: "μ", pi: "π",
  sigma: "σ", phi: "φ", omega: "ω", Delta: "Δ", Sigma: "Σ", Omega: "Ω", times: "×",
  cdot: "·", div: "÷", pm: "±", le: "≤", leq: "≤", ge: "≥", geq: "≥", neq: "≠",
  approx: "≈", infty: "∞", rightarrow: "→", to: "→", degree: "°",
};

function formatMath(value: string): string {
  const result = value.trim()
    .replace(/\\(?:left|right)\s*/g, "")
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "($1)/($2)")
    .replace(/\\sqrt\s*\{([^{}]+)\}/g, "√($1)")
    .replace(/\\([A-Za-z]+)/g, (_match, command: string) => mathSymbols[command] || "")
    .replace(/\^\{([^{}]+)\}/g, (_match, exponent: string) => [...exponent].map((char) => superscript[char] || char).join(""))
    .replace(/_\{([^{}]+)\}/g, (_match, sub: string) => [...sub].map((char) => subscript[char] || char).join(""))
    .replace(/\^([A-Za-z0-9])/g, (_match, exponent: string) => superscript[exponent] || exponent)
    .replace(/_([A-Za-z0-9])/g, (_match, sub: string) => subscript[sub] || sub)
    .replace(/[{}]/g, "");
  return result || value.trim();
}

function MathText({ source, display }: { source: string; display: boolean }) {
  const value = formatMath(source);
  return display
    ? <div className="tutor-equation" role="math" aria-label={"Equation: " + value}>{value}</div>
    : <span className="tutor-equation-inline" role="math" aria-label={"Equation: " + value}>{value}</span>;
}

function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch { return null; }
}

function inlineContent(text: string, keyRef: BlockKey): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = /(\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|_[^_\n]+_|[\x60][^\x60\n]+[\x60]|\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s<]+|\\\([^\n]+?\\\)|\$(?!\s)[^$\n]+?\$(?!\w))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
    const token = match[0];
    const key = keyRef.current++;
    if ((token.startsWith("**") && token.endsWith("**")) || (token.startsWith("__") && token.endsWith("__"))) {
      parts.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      parts.push(<del key={key}>{token.slice(2, -2)}</del>);
    } else if ((token.startsWith("*") && token.endsWith("*")) || (token.startsWith("_") && token.endsWith("_"))) {
      parts.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith(String.fromCharCode(96))) {
      parts.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("\\(")) {
      parts.push(<MathText key={key} source={token.slice(2, -2)} display={false} />);
    } else if (token.startsWith("$")) {
      parts.push(<MathText key={key} source={token.slice(1, -1)} display={false} />);
    } else if (token.startsWith("[")) {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const href = link ? safeHref(link[2]) : null;
      parts.push(href && link
        ? <a key={key} href={href} target="_blank" rel="noreferrer">{link[1]}</a>
        : link?.[1] || token);
    } else {
      const href = safeHref(token.replace(/[.,!?;:]+$/, ""));
      parts.push(href ? <a key={key} href={href} target="_blank" rel="noreferrer">{token}</a> : token);
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}

function isTableRow(line: string): boolean {
  return line.includes("|");
}

function tableCells(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
}

function isTableDivider(line: string): boolean {
  return isTableRow(line) && tableCells(line).every((cell) => /^:?-{3,}:?$/.test(cell));
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index].trim();
  return !line || /^([\x60]{3}|~~~)/.test(line) || /^\$\$\s*$/.test(line) || /^\\\[/.test(line)
    || /^#{1,3}\s/.test(line) || /^>\s?/.test(line) || /^([-*+]\s+|\d+[.)]\s+)/.test(line)
    || (isTableRow(line) && index + 1 < lines.length && isTableDivider(lines[index + 1]));
}

export function TutorMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const keyRef = { current: 0 };
  const blocks: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) { index += 1; continue; }
    const key = keyRef.current++;

    if (/^([\x60]{3}|~~~)/.test(line)) {
      const marker = line.startsWith("~~~") ? "~~~" : String.fromCharCode(96).repeat(3);
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith(marker)) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push(<pre key={key}><code>{code.join("\n")}</code></pre>);
      continue;
    }

    if (line === "$$" || line.startsWith("\\[")) {
      if (line.startsWith("\\[") && line.includes("\\]")) {
        blocks.push(<MathText key={key} source={line.replace(/^\\\[/, "").replace(/\\\]$/, "")} display />);
        index += 1;
        continue;
      }
      const equation: string[] = [];
      const closing = line === "$$" ? "$$" : "\\]";
      if (line !== "$$" && line !== "\\[") equation.push(line.replace(/^\\\[/, ""));
      index += 1;
      while (index < lines.length && lines[index].trim() !== closing) {
        equation.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push(<MathText key={key} source={equation.join(" ")} display />);
      continue;
    }

    if (isTableRow(line) && index + 1 < lines.length && isTableDivider(lines[index + 1])) {
      const headings = tableCells(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && isTableRow(lines[index])) {
        rows.push(tableCells(lines[index]));
        index += 1;
      }
      blocks.push(<div className="tutor-table-scroll" key={key}><table><thead><tr>
        {headings.map((heading, cellIndex) => <th key={cellIndex}>{inlineContent(heading, keyRef)}</th>)}
      </tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>
        {headings.map((_heading, cellIndex) => <td key={cellIndex}>{inlineContent(row[cellIndex] || "", keyRef)}</td>)}
      </tr>)}</tbody></table></div>);
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const children = inlineContent(heading[2], keyRef);
      const level = heading[1].length;
      if (level === 1) blocks.push(<h1 key={key}>{children}</h1>);
      else if (level === 2) blocks.push(<h2 key={key}>{children}</h2>);
      else blocks.push(<h3 key={key}>{children}</h3>);
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index].trim())) {
        quote.push(lines[index].trim().replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push(<blockquote key={key}>{inlineContent(quote.join(" "), keyRef)}</blockquote>);
      continue;
    }

    const listMatch = line.match(/^([-*+]\s+|\d+[.)]\s+)/);
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[0]);
      const items: ReactNode[] = [];
      while (index < lines.length) {
        const item = lines[index].trim().match(/^([-*+]\s+|\d+[.)]\s+)(.*)$/);
        if (!item || /^\d/.test(item[1]) !== ordered) break;
        items.push(<li key={keyRef.current++}>{inlineContent(item[2], keyRef)}</li>);
        index += 1;
      }
      blocks.push(ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>);
      continue;
    }

    if (/^\$\$/.test(line)) {
      const source = line.replace(/^\$\$|\$\$$/g, "");
      blocks.push(<MathText key={key} source={source} display />);
      index += 1;
      continue;
    }

    const paragraph = [line];
    index += 1;
    while (index < lines.length && !isBlockStart(lines, index)) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    blocks.push(<p key={key}>{inlineContent(paragraph.join(" "), keyRef)}</p>);
  }

  return <>{blocks}</>;
}
