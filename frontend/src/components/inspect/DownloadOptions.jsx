import React from 'react';
import { Download } from 'lucide-react';
import { formatBytes } from '../../utils/formatters';

const AUDIO_FORMATS = ['mp3', 'm4a', 'webm'];
const AUDIO_QUALITIES = [
  { value: 'best', label: 'Best available' },
  { value: '320', label: '320 kbps' },
  { value: '256', label: '256 kbps' },
  { value: '192', label: '192 kbps' },
  { value: '128', label: '128 kbps' },
];

export function DownloadOptions({
  mediaData,
  mode,
  setMode,
  scope,
  setScope,
  format,
  setFormat,
  quality,
  setQuality,
  onStartDownload,
  downloadDisabled = false,
}) {
  if (!mediaData) return null;

  const isPlaylist = !!mediaData.isPlaylist;
  const resolutions = mediaData.availableResolutions || [];

  const handleModeChange = (newMode) => {
    setMode(newMode);
    if (newMode === 'audio') {
      setFormat('mp3');
      setQuality('best');
    } else {
      setFormat('mp4');
      setQuality('best');
    }
  };

  const chipClass = (selected) =>
    `min-h-[40px] px-3.5 py-2 rounded-[6px] border text-xs font-medium transition-colors duration-150 cursor-pointer ${
      selected
        ? 'border-accent text-accent bg-accent/10'
        : 'border-border-strong text-text-muted hover:text-text bg-surface-2/40'
    }`;

  return (
    <section className="space-y-6">
      <div className="flex items-center gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">
          Options
        </h3>
        <div className="flex-1 h-px bg-border" />
      </div>

      {/* Audio / Video underline tabs */}
      <div className="flex items-center gap-6 border-b border-border" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'audio'}
          onClick={() => handleModeChange('audio')}
          className={`min-h-[44px] pb-2.5 text-sm font-medium border-b-2 -mb-px transition-colors duration-150 cursor-pointer ${
            mode === 'audio'
              ? 'border-accent text-text'
              : 'border-transparent text-text-muted hover:text-text'
          }`}
        >
          Audio
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'video'}
          onClick={() => handleModeChange('video')}
          className={`min-h-[44px] pb-2.5 text-sm font-medium border-b-2 -mb-px transition-colors duration-150 cursor-pointer ${
            mode === 'video'
              ? 'border-accent text-text'
              : 'border-transparent text-text-muted hover:text-text'
          }`}
        >
          Video
        </button>
      </div>

      <div className="space-y-5">
        {/* Scope when playlist */}
        {isPlaylist && (
          <div>
            <div className="text-xs text-text-muted mb-2">Selection</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setScope('single')}
                className={chipClass(scope === 'single')}
              >
                First item only
              </button>
              <button
                type="button"
                onClick={() => setScope('playlist')}
                className={chipClass(scope === 'playlist')}
              >
                Full playlist
              </button>
            </div>
          </div>
        )}

        {/* Format chips */}
        <div>
          <div className="text-xs text-text-muted mb-2">Format</div>
          <div className="flex flex-wrap gap-2">
            {mode === 'audio' ? (
              AUDIO_FORMATS.map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`${chipClass(format === fmt)} uppercase`}
                >
                  {fmt}
                </button>
              ))
            ) : (
              <button
                type="button"
                onClick={() => setFormat('mp4')}
                className={`${chipClass(format === 'mp4')} uppercase`}
              >
                MP4
              </button>
            )}
          </div>
        </div>

        {/* Quality chips */}
        <div>
          <div className="text-xs text-text-muted mb-2">Quality</div>
          <div className="flex flex-wrap gap-2">
            {mode === 'audio' ? (
              AUDIO_QUALITIES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setQuality(opt.value)}
                  className={`${chipClass(quality === opt.value)} tabular-nums`}
                >
                  {opt.label}
                </button>
              ))
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setQuality('best')}
                  className={chipClass(quality === 'best')}
                >
                  Best available
                </button>
                {resolutions.map((r) => (
                  <button
                    key={r.resolution}
                    type="button"
                    onClick={() => setQuality(r.resolution)}
                    className={`${chipClass(quality === r.resolution)} tabular-nums`}
                  >
                    {r.resolution}
                    {r.filesize ? ` · ${formatBytes(r.filesize)}` : ''}
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      </div>

      <div className="pt-2">
        <button
          type="button"
          onClick={onStartDownload}
          disabled={downloadDisabled || !format || !quality}
          className="h-12 min-h-[40px] px-7 rounded-[6px] bg-accent text-accent-ink font-semibold text-sm transition duration-150 hover:brightness-[1.08] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer inline-flex items-center justify-center gap-2 w-full sm:w-auto"
        >
          <Download className="w-4 h-4" />
          <span>Download</span>
        </button>
      </div>
    </section>
  );
}
