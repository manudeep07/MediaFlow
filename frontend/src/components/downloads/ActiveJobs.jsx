import React, { useEffect, useRef, useState } from 'react';
import { JobCard, JOB_STATE_META } from './JobCard';
import { Download, RefreshCw } from 'lucide-react';

export function ActiveJobs({
  jobs = [],
  onRemoveJob,
  onCancelJob,
  onRetryJob,
  onRefresh,
  loading,
}) {
  const prevStatesRef = useRef(new Map());
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    const prev = prevStatesRef.current;
    for (const job of jobs) {
      const oldState = prev.get(job.id);
      if (oldState && oldState !== job.state) {
        const label = JOB_STATE_META[job.state]?.label || job.state;
        const title = job.title || job.output_filename || 'Download';
        setAnnouncement(`${title}: ${label}`);
      }
      prev.set(job.id, job.state);
    }
  }, [jobs]);

  return (
    <section className="space-y-4">
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      <div className="flex items-center gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">
          Your downloads
        </h3>
        <div className="flex-1 h-px bg-border" />
        <span className="text-xs text-text-faint tabular-nums">{jobs.length}</span>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh downloads"
          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-[6px] text-text-muted hover:text-text hover:bg-surface transition-colors duration-150 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {jobs.length === 0 ? (
        <div className="border-t border-b border-border py-12 text-center flex flex-col items-center justify-center gap-2.5 text-text-muted">
          <Download className="w-6 h-6 text-text-faint" />
          <p className="text-sm">Your downloads will appear here.</p>
        </div>
      ) : (
        <div className="border-t border-b border-border divide-y divide-border">
          {jobs.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              onRemove={onRemoveJob}
              onCancel={onCancelJob}
              onRetry={onRetryJob}
            />
          ))}
        </div>
      )}
    </section>
  );
}
