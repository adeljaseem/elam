export function Intro({ eyebrow, title, body }: { eyebrow: string; title: React.ReactNode; body?: string }) {
  return (
    <header className="page-intro">
      <p className="eyebrow">
        <span className="hairline" />
        {eyebrow}
      </p>
      <h1>{title}</h1>
      {body && <p>{body}</p>}
    </header>
  );
}
export function FaqList({ items }: { items: [string, string][] }) {
  return (
    <div className="faq-list">
      {items.map(([q, a]) => (
        <details key={q}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  );
}
