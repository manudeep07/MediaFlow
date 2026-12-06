import React, { useState } from 'react';
import { formatDuration } from '../../utils/formatters';
import { PlayCircle, ListMusic, ChevronDown, ChevronUp } from 'lucide-react';

export function MediaPreviewSkeleton() {
  return (
    <div className="border-t border-b border-border py-5 animate-pulse" aria-busy="true">
      <div className="flex flex-col sm:flex-row gap-5">
        <div className="w-full sm:w-64 aspect-video rounded-[4px] bg-surface-2 ring-1 ring-white/10 shrink-0" />
        <div className="flex-1 space-y-3 py-1">
          <div className="h-6 bg-surface-2 rounded w-3/4" />
          <div className="h-4 bg-surface-2 rounded w-1/3" />
          <div className="h-4 bg-surface-2 rounded w-1/2" />
        </div>
      </div>
    </div>
  );
}

export function MediaPreview({ mediaData }) {
  const [showEntries, setShowEntries] = useState(false);

  if (!mediaData) return null;

  const {
    isPlaylist,
    title,
    thumbnail,
    duration,
    uploader,
    itemCount,
    entries = [],
    description,
  } = mediaData;

  const formattedDuration = formatDuration(duration);
  const metaParts = [uploader, !isPlaylist && formattedDuration].filter(Boolean);

  return (
    <div className="border-t border-b border-border py-5">
      <div className="flex flex-col sm:flex-row gap-5">
        <div className="w-full sm:w-64 aspect-video bg-surface rounded-[4px] overflow-hidden ring-1 ring-white/10 shrink-0 flex items-center justify-center">
          {thumbnail ? (
            <img
              src={thumbnail}
              alt={title}
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex flex-col items-center gap-1.5 text-text-faint">
              {isPlaylist ? (
                <ListMusic className="w-8 h-8" />
              ) : (
                <PlayCircle className="w-8 h-8" />
              )}
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <div>
            <h2 className="font-serif text-[22px] font-medium leading-snug tracking-[-0.01em] text-text line-clamp-2">
              {title}
            </h2>

            <div className="flex flex-wrap items-center gap-2 mt-2 text-sm text-text-muted tabular-nums">
              {metaParts.length > 0 && <span>{metaParts.join(' · ')}</span>}
              {isPlaylist && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] border border-border text-xs text-text-muted">
                  <ListMusic className="w-3.5 h-3.5" />
                  <span>
                    Playlist · {itemCount} item{itemCount !== 1 ? 's' : ''}
                  </span>
                </span>
              )}
            </div>

            {description && (
              <p className="mt-2.5 text-sm text-text-faint line-clamp-2 leading-relaxed">
                {description}
              </p>
            )}
          </div>

          {isPlaylist && entries.length > 0 && (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => setShowEntries(!showEntries)}
                className="inline-flex items-center gap-1.5 min-h-[40px] text-xs font-medium text-text-muted hover:text-text transition-colors duration-150 cursor-pointer"
              >
                <span>
                  {showEntries ? 'Hide items' : `Show all ${entries.length} items`}
                </span>
                {showEntries ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {isPlaylist && showEntries && (
        <div className="mt-4 pt-3 border-t border-border max-h-60 overflow-y-auto divide-y divide-border">
          {entries.map((item) => (
            <div
              key={`${item.id}-${item.index}`}
              className="flex items-center justify-between py-2 text-xs"
            >
              <div className="flex items-center gap-3 min-w-0 pr-3">
                <span className="text-text-faint tabular-nums w-6 text-right shrink-0">
                  {item.index}
                </span>
                <span className="text-text truncate">{item.title}</span>
              </div>
              {item.duration && (
                <span className="text-text-faint tabular-nums shrink-0">
                  {formatDuration(item.duration)}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
