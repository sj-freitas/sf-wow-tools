import { Fragment, type ReactNode } from 'react';

/**
 * Markdown as Discord shows it in a message, enough to preview an assignment's notes: headings
 * (#, ##, ###), small print (-#), lists (- or *), quotes (>), **bold**, *italic* or _italic_,
 * __underline__, ~~strike~~, `code` and [links](https://…). Built from React elements, never HTML,
 * so nothing typed can run.
 */
export function DiscordMarkdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length === 0) return;
    blocks.push(
      <ul key={`list-${blocks.length}`} className="md-list">
        {list.map((item, i) => (
          <li key={i}>{inline(item)}</li>
        ))}
      </ul>,
    );
    list = [];
  };
  for (const line of text.split('\n')) {
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (item && !line.startsWith('-# ')) {
      list.push(item[1]);
      continue;
    }
    flush();
    const key = `b-${blocks.length}`;
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push(
        <div key={key} className={`md-h${heading[1].length}`}>
          {inline(heading[2])}
        </div>,
      );
    } else if (line.startsWith('-# ')) {
      blocks.push(
        <div key={key} className="md-small muted">
          {inline(line.slice(3))}
        </div>,
      );
    } else if (/^>\s?/.test(line)) {
      blocks.push(
        <blockquote key={key} className="md-quote">
          {inline(line.replace(/^>\s?/, ''))}
        </blockquote>,
      );
    } else if (line.trim() === '') {
      blocks.push(<div key={key} className="md-gap" />);
    } else {
      blocks.push(<div key={key}>{inline(line)}</div>);
    }
  }
  flush();
  return <div className="md">{blocks}</div>;
}

/** The inline marks, outermost first; each wraps what's inside it, which is read again. */
const MARKS: {
  pattern: RegExp;
  wrap: (inner: ReactNode, key: string, match: RegExpExecArray) => ReactNode;
}[] = [
  { pattern: /`([^`]+)`/, wrap: (_, key, m) => <code key={key}>{m[1]}</code> },
  {
    pattern: /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/,
    wrap: (inner, key, m) => (
      <a key={key} href={m[2]} target="_blank" rel="noreferrer">
        {inner}
      </a>
    ),
  },
  { pattern: /\*\*(.+?)\*\*/, wrap: (inner, key) => <strong key={key}>{inner}</strong> },
  { pattern: /__(.+?)__/, wrap: (inner, key) => <u key={key}>{inner}</u> },
  { pattern: /~~(.+?)~~/, wrap: (inner, key) => <s key={key}>{inner}</s> },
  { pattern: /\*(.+?)\*|\b_(.+?)_\b/, wrap: (inner, key) => <em key={key}>{inner}</em> },
];

/**
 * One line's inline marks: the earliest mark found wins, then the text either side of it (`depth`
 * counts marks inside marks, so a pathological line stops being read rather than recursing on).
 */
function inline(text: string, depth = 0): ReactNode {
  if (text === '' || depth > 8) return text;
  let first: {
    index: number;
    length: number;
    mark: (typeof MARKS)[number];
    match: RegExpExecArray;
  } | null = null;
  for (const mark of MARKS) {
    const match = mark.pattern.exec(text);
    if (match && (first === null || match.index < first.index)) {
      first = { index: match.index, length: match[0].length, mark, match };
    }
  }
  if (!first) return text;
  const inner = first.match.slice(1).find((group) => group !== undefined) ?? '';
  return (
    <Fragment>
      {text.slice(0, first.index)}
      {first.mark.wrap(inline(inner, depth + 1), `m-${depth}-${first.index}`, first.match)}
      {inline(text.slice(first.index + first.length), depth)}
    </Fragment>
  );
}
