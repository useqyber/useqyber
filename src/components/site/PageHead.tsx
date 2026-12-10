/* Page heading in the recon's style: mono kicker, 400-weight heading with a grey second clause, lead paragraph. */
export function PageHead({ kicker, title, grey, lead, children }: { kicker: string; title: string; grey?: string; lead?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="frame pb-10 pt-16 md:pt-24" data-reveal>
      <p className="kicker">{kicker}</p>
      <h1 className="h1 mt-4 max-w-[980px]">
        {title} {grey ? <span className="grey">{grey}</span> : null}
      </h1>
      {lead ? <div className="lead mt-6 max-w-[760px]">{lead}</div> : null}
      {children}
    </header>
  );
}
