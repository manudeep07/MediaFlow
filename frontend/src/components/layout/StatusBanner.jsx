import React from 'react';
import { AlertTriangle } from 'lucide-react';

export function StatusBanner({ health, error, loading }) {
  if (loading) return null;

  const isHealthy = !error && health?.status === 'healthy';
  if (isHealthy) return null;

  if (!error && !health) return null;

  return (
    <div
      role="status"
      className="border-l-2 border-warn bg-surface px-4 py-3 flex items-center gap-3 text-sm text-text"
    >
      <AlertTriangle className="w-4 h-4 text-warn shrink-0" />
      <span>Some features may be temporarily unavailable.</span>
    </div>
  );
}
