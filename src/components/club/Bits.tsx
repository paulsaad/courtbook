/** Presentational pieces of the club workspace, usable from server and client components alike. */
export function Card({ title, children, className = "", aside }: { title?: string; children: React.ReactNode; className?: string; aside?: React.ReactNode }) {
  return (
    <section className={`rounded-2xl border border-grid bg-white p-4 sm:p-5 ${className}`}>
      {(title || aside) && <div className="mb-3 flex items-center gap-2">{title && <h2 className="text-base font-semibold">{title}</h2>}{aside && <div className="ml-auto text-sm">{aside}</div>}</div>}
      {children}
    </section>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-grid bg-white p-6 text-center">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Problem({ what }: { what: string }) {
  return <div role="alert" className="rounded-2xl border border-danger/30 bg-cedar-soft p-4 text-sm text-danger">Couldn&apos;t load {what}. Reload the page to try again.</div>;
}
