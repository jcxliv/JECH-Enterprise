import { Fragment, type ReactNode } from "react";

// Agents write much of this text, so it only ever becomes React elements:
// no HTML gets through, and links can only go to ordinary web addresses.

type OpenFile = (path: string) => (() => void) | null;
/** What a number in brackets, such as [3], leads to in a report. */
type Cite = (n: string) => ReactNode;
// Lengths are capped so that odd text cannot make matching slow.
const inlineRule = /(`{1,3})([^]{0,400}?[^`])\1(?!`)|!\[([^\]]{0,300})\]\([^)]{0,600}\)|\[((?:!\[[^\]]{0,300}\]\([^)]{0,600}\)|[^\]]){1,300})\]\(([^)\s]{1,600})[^)]{0,300}\)|\*\*([^\s*](?:[^]{0,400}?[^\s*])?)\*\*|(?<![\w*])[*_]([^\s*_](?:[^*_]{0,400}[^\s*_])?)[*_](?![\w*])|(https?:\/\/[^\s<>)\]]{1,600}[^\s<>)\].,;:!?'"])/g;

/** Bold, code and links inside a sentence. */
export function Inline({ text, open, cite }: { text: string; open?: OpenFile; cite?: Cite }): ReactNode {
  const out: ReactNode[] = [], plain = (t: string) => { if (cite) t.split(/\[(\d{1,3})\]/).forEach((x, i, all) => out.push(i % 2 ? <Fragment key={`c${out.length}`}>{cite(x)}</Fragment> : i < all.length - 1 ? x.replace(/ $/, "\u00a0") : x)); else out.push(t); };
  let at = 0;
  for (const m of text.matchAll(inlineRule)) {
    const [all, , code, alt, label, href, bold, italic, bare] = m, key = m.index;
    if (key > at) plain(text.slice(at, key));
    at = key + all.length;
    if (code !== undefined) out.push(<code key={key}>{code}</code>);
    else if (alt !== undefined) out.push(alt);
    else if (bold !== undefined) out.push(<strong key={key}><Inline text={bold} open={open} cite={cite} /></strong>);
    else if (italic !== undefined) out.push(<em key={key}><Inline text={italic} open={open} cite={cite} /></em>);
    else {
      const to = bare ?? href!, words = bare ?? <Inline text={label!} open={open} />, go = /^[a-z][a-z0-9+.-]*:|^\/\//i.test(to) ? null : open?.(to);
      out.push(/^https?:\/\//i.test(to) ? <a key={key} href={to} target="_blank" rel="noopener noreferrer">{words}</a> : go ? <button key={key} type="button" className="pr-link" onClick={go}>{words}</button> : <span key={key}>{words}</span>);
    }
  }
  plain(text.slice(at));
  return out;
}

const bullet = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/;

/** Enough Markdown for a README: headings, lists, code, quotes and tables. */
export function Markdown({ text, open, cite }: { text: string; open?: OpenFile; cite?: Cite }) {
  const lines = text.replace(/\r/g, "").replace(/<!--[^]*?-->/g, "").split("\n"), out: ReactNode[] = [];
  const inline = (t: string) => <Inline text={t} open={open} cite={cite} />;
  for (let i = 0; i < lines.length;) {
    const line = lines[i]!, key = i;
    const take = (test: (l: string) => boolean) => { const from = i; while (i < lines.length && test(lines[i]!)) i++; return lines.slice(from, i); };
    const fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1], heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (!line.trim() || /^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) i++;
    else if (fence) { i++; const body = take((l) => !l.trim().startsWith(fence)); i++; out.push(<pre key={key}>{body.join("\n")}</pre>); }
    else if (heading) {
      // The page already has its own top headings, so these start lower.
      const Tag = `h${Math.min(6, heading[1]!.length + 2)}` as "h3";
      i++; out.push(<Tag key={key} className={`pr-h${Math.min(3, heading[1]!.length)}`}>{inline(heading[2]!)}</Tag>);
    } else if (bullet.test(line)) {
      const items = take((l) => bullet.test(l) || /^\s+\S/.test(l)).reduce<string[]>((list, l) => { const m = bullet.exec(l); if (m) list.push(m[2]!); else list[list.length - 1] += ` ${l.trim()}`; return list; }, []);
      const List = /^\s*\d/.test(line) ? "ol" : "ul";
      out.push(<List key={key}>{items.map((t, n) => <li key={n}>{inline(t.replace(/^\[( |x)\]\s/i, (_, x) => (x === " " ? "☐ " : "☑ ")))}</li>)}</List>);
    } else if (line.trimStart().startsWith(">")) out.push(<blockquote key={key}>{inline(take((l) => l.trimStart().startsWith(">")).map((l) => l.replace(/^\s*>\s?/, "")).join(" "))}</blockquote>);
    else if (line.includes("|") && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1] ?? "")) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()), [head, , ...body] = take((l) => l.includes("|"));
      out.push(<div key={key} className="pr-wide"><table><thead><tr>{cells(head!).map((c, n) => <th key={n}>{inline(c)}</th>)}</tr></thead><tbody>{body.map((r, n) => <tr key={n}>{cells(r).map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody></table></div>);
    } else { i++; const rest = take((l) => !!l.trim() && !/^(#{1,6}\s|\s*(`{3}|~{3}|>))/.test(l) && !bullet.test(l)); const p = [line, ...rest].join("\n").replace(/<\/?[a-z][^>]*>/gi, ""); if (p.trim()) out.push(<p key={key}>{inline(p)}</p>); }
  }
  return <div className="pr-doc">{out}</div>;
}
