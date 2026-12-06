import React, { useState, useEffect } from 'react';
import {
  Music,
  Video,
  Download,
  Archive,
  Trash2,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Ban,
} from 'lucide-react';
import { formatBytes } from '../../utils/formatters';
import { getDownloadFileUrl, getArchiveUrl, getPlaylistItemsApi } from '../../services/api';
import { getSafeJobErrorMessage } from '../../utils/errorMessages';

const ACTIVE_STATES = new Set(['queued', 'inspecting', 'downloading', 'processing', 'zipping']);

export const JOB_STATE_META = {
  queued: { label: 'Waiting', dot: 'bg-warn', bar: 'bg-warn' },
  inspecting: { label: 'Preparing', dot: 'bg-warn', bar: 'bg-warn' },
  downloading: { label: 'Downloading', dot: 'bg-info', bar: 'bg-info' },
  processing: { label: 'Converting', dot: 'bg-warn', bar: 'bg-warn' },
  zipping: { label: 'Packing', dot: 'bg-warn', bar: 'bg-warn' },
  completed: { label: 'Ready', dot: 'bg-accent', bar: 'bg-accent' },
  completed_with_errors: { label: 'Ready (some failed)', dot: 'bg-warn', bar: 'bg-warn' },
  failed: { label: 'Failed', dot: 'bg-danger', bar: 'bg-danger' },
  cancelled: { label: 'Cancelled', dot: 'bg-text-faint', bar: 'bg-text-faint' },
  expired: { label: 'Expired', dot: 'bg-text-faint', bar: 'bg-text-faint' },
};

function StateChip({ state }) {
  const meta = JOB_STATE_META[state] || JOB_STATE_META.queued;
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-text-muted shrink-0">
      <span className={`w-2 h-2 rounded-full ${meta.dot}`} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

function PlaylistItemRow({ item, idx }) {
  const itemMeta =
    item.state === 'completed'
      ? { dot: 'bg-accent', label: 'Ready' }
      : item.state === 'failed'
      ? { dot: 'bg-danger', label: 'Failed' }
      : item.state === 'downloading'
      ? { dot: 'bg-info', label: 'Downloading' }
      : item.state === 'processing'
      ? { dot: 'bg-warn', label: 'Converting' }
      : { dot: 'bg-text-faint', label: 'Waiting' };

  return (
    <div className="flex items-center justify-between gap-3 py-2 text-xs">
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span className="text-text-faint tabular-nums w-5 text-right shrink-0">{idx + 1}</span>
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${itemMeta.dot}`} aria-hidden="true" />
        <span className="text-text truncate" title={item.title}>
          {item.title}
        </span>
      </div>
      <div className="flex items-center gap-3 shrink-0 text-text-faint tabular-nums">
        {item.progress_percent > 0 && !['completed', 'failed'].includes(item.state) && (
          <span>{Math.round(item.progress_percent)}%</span>
        )}
        <span className="text-[11px] uppercase tracking-wider">{itemMeta.label}</span>
      </div>
    </div>
  );
}

export function JobCard({ job, onRemove, onCancel, onRetry }) {
  const [expanded, setExpanded] = useState(false);
  const [playlistItems, setPlaylistItems] = useState([]);
  const [itemsLoading, setItemsLoading] = useState(false);

  const isPlaylist = job.scope === 'playlist';
  const isActive = ACTIVE_STATES.has(job.state);
  const isCompleted = job.state === 'completed';
  const isPartial = job.state === 'completed_with_errors';
  const isFailed = job.state === 'failed';
  const isExpired = job.state === 'expired';
  const isDone = isCompleted || isPartial;
  const meta = JOB_STATE_META[job.state] || JOB_STATE_META.queued;

  useEffect(() => {
    if (!expanded || !isPlaylist) return;
    setItemsLoading(true);
    getPlaylistItemsApi(job.id)
      .then(setPlaylistItems)
      .catch(() => {})
      .finally(() => setItemsLoading(false));
  }, [expanded, job.id, isPlaylist, job.completed_item_count]);

  const titleText = job.title || job.output_filename || 'Untitled download';
  const formatLabel = job.type === 'video' ? 'MP4' : (job.format || 'mp3').toUpperCase();
  const qualityLabel =
    job.quality === 'best'
      ? 'Best'
      : job.type === 'audio'
      ? `${job.quality} kbps`
      : job.quality;

  const metaParts = [
    formatLabel,
    qualityLabel,
    job.total_bytes > 0 ? formatBytes(job.total_bytes) : null,
    isPlaylist
      ? isDone
        ? `${job.completed_item_count || 0}/${job.item_count || 0} items`
        : `${job.item_count || 0} items`
      : null,
  ].filter(Boolean);

  const progressValue = Math.max(0, Math.min(100, Math.round(job.progress_percent || 0)));
  const progressStats = [
    `${progressValue}%`,
    job.speed || null,
    job.eta || null,
  ]
    .filter(Boolean)
    .join(' · ');

  const safeError = getSafeJobErrorMessage(job);

  const ghostBtnCls =
    'inline-flex items-center gap-1.5 min-h-[40px] px-2.5 rounded-[6px] text-xs font-medium text-text-muted hover:text-text hover:bg-surface-2 transition-colors duration-150 cursor-pointer';

  return (
    <div className={`py-4 px-2 sm:px-3 transition-colors duration-150 hover:bg-surface ${isExpired ? 'opacity-75' : ''}`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Left: thumbnail + serif title + meta */}
        <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
          <div className="w-20 aspect-video rounded-[4px] bg-surface-2 ring-1 ring-white/10 overflow-hidden shrink-0 flex items-center justify-center">
            {job.thumbnail ? (
              <img
                src={job.thumbnail}
                alt=""
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : job.type === 'audio' ? (
              <Music className="w-4 h-4 text-text-faint" />
            ) : (
              <Video className="w-4 h-4 text-text-faint" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h4
              className={`font-serif font-medium text-base truncate ${
                isExpired ? 'text-text-muted' : 'text-text'
              }`}
              title={titleText}
            >
              {titleText}
            </h4>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
              <span className="text-xs text-text-muted tabular-nums">
                {metaParts.join(' · ')}
              </span>
              <StateChip state={job.state} />
            </div>
          </div>
        </div>

        {/* Right: action buttons */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {!isExpired && isCompleted && !isPlaylist && (
            <a
              href={getDownloadFileUrl(job.id)}
              download={job.output_filename}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-[6px] bg-accent text-accent-ink text-xs font-semibold transition duration-150 hover:brightness-[1.08] cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download</span>
            </a>
          )}

          {!isExpired && isDone && isPlaylist && (job.completed_item_count || 0) > 0 && (
            <a
              href={getArchiveUrl(job.id)}
              download
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-[6px] bg-accent text-accent-ink text-xs font-semibold transition duration-150 hover:brightness-[1.08] cursor-pointer"
            >
              <Archive className="w-4 h-4" />
              <span>Download ZIP</span>
            </a>
          )}

          {isActive && onCancel && (
            <button
              type="button"
              onClick={() => onCancel(job.id)}
              className={ghostBtnCls}
            >
              <Ban className="w-4 h-4" />
              <span>Cancel</span>
            </button>
          )}

          {(isFailed || job.state === 'cancelled') && onRetry && (
            <button
              type="button"
              onClick={() => onRetry(job.id)}
              className={ghostBtnCls}
            >
              <RotateCcw className="w-4 h-4" />
              <span>Retry</span>
            </button>
          )}

          {isPlaylist && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'Hide playlist items' : 'Show playlist items'}
              className={ghostBtnCls}
            >
              {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              <span>Items</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onRemove(job.id)}
            className={`${ghostBtnCls} hover:text-danger`}
          >
            <Trash2 className="w-4 h-4" />
            <span>Remove</span>
          </button>
        </div>
      </div>

      {/* Progress row */}
      {isActive && (
        <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
          <div
            role="progressbar"
            aria-valuenow={progressValue}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${titleText} progress`}
            className="flex-1 h-[3px] bg-surface-2 rounded-full overflow-hidden"
          >
            <div
              className={`h-full ${meta.bar} transition-[width] duration-300`}
              style={{ width: `${Math.max(2, progressValue)}%` }}
            />
          </div>

          <div className="text-xs text-text-muted tabular-nums shrink-0">
            {job.state === 'queued'
              ? 'Queued — waiting for a free slot'
              : progressStats}
          </div>
        </div>
      )}

      {/* Expired / Error notices */}
      {isExpired && (
        <p className="mt-2 text-xs text-text-faint">This file has expired.</p>
      )}

      {(isFailed || isPartial) && safeError && (
        <p className="mt-2 text-xs text-danger">{safeError}</p>
      )}

      {/* Expandable playlist item list */}
      {isPlaylist && expanded && (
        <div className="mt-3 pt-2 border-t border-border divide-y divide-border max-h-56 overflow-y-auto">
          {itemsLoading ? (
            <p className="text-xs text-text-faint py-2">Loading items...</p>
          ) : playlistItems.length === 0 ? (
            <p className="text-xs text-text-faint py-2">Items will appear once preparation finishes.</p>
          ) : (
            playlistItems.map((item, idx) => (
              <PlaylistItemRow key={item.id} item={item} idx={idx} />
            ))
          )}
        </div>
      )}
    </div>
  );
}
