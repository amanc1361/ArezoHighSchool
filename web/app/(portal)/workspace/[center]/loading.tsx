export default function WorkspaceLoading() {
  return (
    <div className="perf-skeleton" role="status" aria-label="در حال دریافت اطلاعات صفحه">
      <div className="perf-skeleton-head" aria-hidden="true">
        <div className="perf-skeleton-bar perf-skeleton-title" />
        <div className="perf-skeleton-bar perf-skeleton-sub" />
      </div>
      <div className="perf-skeleton-cards" aria-hidden="true">
        <div className="perf-skeleton-card" />
        <div className="perf-skeleton-card" />
        <div className="perf-skeleton-card" />
        <div className="perf-skeleton-card" />
      </div>
      <div className="perf-skeleton-rows" aria-hidden="true">
        <div className="perf-skeleton-row" />
        <div className="perf-skeleton-row" />
        <div className="perf-skeleton-row" />
        <div className="perf-skeleton-row" />
        <div className="perf-skeleton-row" />
      </div>
    </div>
  );
}
