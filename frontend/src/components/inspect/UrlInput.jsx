import React from 'react';
import { X, Loader2 } from 'lucide-react';

export function UrlInput({ url, setUrl, onInspect, loading, allowedDomains = [] }) {
  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !loading && url.trim()) {
      onInspect();
    }
  };

  return (
    <div className="max-w-[720px] mx-auto w-full">
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <label htmlFor="media-url-input" className="sr-only">
            Media link
          </label>
          <input
            id="media-url-input"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Paste a link"
            disabled={loading}
            className="w-full h-[52px] bg-surface-2 border border-border-strong rounded-[6px] px-4 pr-11 text-sm text-text placeholder:text-text-faint transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent"
          />

          {url && (
            <button
              type="button"
              onClick={() => setUrl('')}
              disabled={loading}
              aria-label="Clear link"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-[4px] text-text-muted hover:text-text transition-colors duration-150 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onInspect()}
          disabled={loading || !url.trim()}
          className="h-[52px] min-h-[40px] px-6 rounded-[6px] bg-accent text-accent-ink font-semibold text-sm transition duration-150 hover:brightness-[1.08] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0 flex items-center justify-center gap-2 w-full sm:w-auto"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Checking</span>
            </>
          ) : (
            <span>Continue</span>
          )}
        </button>
      </div>

      {allowedDomains.length > 0 && (
        <p className="mt-3 text-center text-xs text-text-faint truncate">
          Supported sites: {allowedDomains.join(', ')}
        </p>
      )}
    </div>
  );
}
