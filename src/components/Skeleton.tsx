export function Skeleton() {
  return (
    <main className="shell" aria-busy="true" aria-label="Loading">
      <div className="topbar"><span className="sk sk-word" /></div>
      <div className="kpis">
        {Array.from({ length: 5 }, (_, i) => <span key={i} className="sk sk-kpi" />)}
      </div>
      <span className="sk sk-chart" />
      <span className="sk sk-dd" />
    </main>
  );
}
