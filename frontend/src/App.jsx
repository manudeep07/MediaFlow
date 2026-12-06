import React, { useState, useEffect } from 'react';
import { Navbar } from './components/layout/Navbar';
import { StatusBanner } from './components/layout/StatusBanner';
import { UrlInput } from './components/inspect/UrlInput';
import { MediaPreview, MediaPreviewSkeleton } from './components/inspect/MediaPreview';
import { DownloadOptions } from './components/inspect/DownloadOptions';
import { ActiveJobs } from './components/downloads/ActiveJobs';
import { useMediaInspection } from './hooks/useMediaInspection';
import { useDownloadJobs } from './hooks/useDownloadJobs';
import { getHealth } from './services/api';
import { getFriendlyErrorMessage } from './utils/errorMessages';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export default function App() {
  const [health, setHealth] = useState(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState(null);
  const [actionNotice, setActionNotice] = useState(null);

  const {
    url,
    setUrl,
    loading: inspecting,
    error: inspectError,
    setError: setInspectError,
    mediaData,
    mode,
    setMode,
    scope,
    setScope,
    format,
    setFormat,
    quality,
    setQuality,
    inspect,
  } = useMediaInspection();

  const {
    jobs,
    loading: jobLoading,
    refreshJobs,
    createJob,
    removeJob,
    cancelJob,
    retryJob,
  } = useDownloadJobs();

  useEffect(() => {
    let cancelled = false;
    setHealthLoading(true);
    setHealthError(null);
    getHealth()
      .then((data) => {
        if (!cancelled) setHealth(data);
      })
      .catch((err) => {
        if (!cancelled) setHealthError(err.message || 'Unavailable');
      })
      .finally(() => {
        if (!cancelled) setHealthLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleStartDownload = async () => {
    if (!mediaData) return;

    try {
      const created = await createJob({
        url: mediaData.webpageUrl || url,
        type: mode,
        scope,
        format,
        quality,
        title: mediaData.title,
        thumbnail: mediaData.thumbnail,
        duration: mediaData.duration,
      });

      setActionNotice({
        type: 'success',
        message: `Added "${created.title || 'download'}" to your downloads.`,
      });
    } catch (err) {
      setActionNotice({
        type: 'error',
        message: getFriendlyErrorMessage(err),
      });
    }
  };

  useEffect(() => {
    if (!actionNotice || actionNotice.type !== 'success') return undefined;
    const t = setTimeout(() => setActionNotice(null), 5000);
    return () => clearTimeout(t);
  }, [actionNotice]);

  const allowedDomains = health?.configuration?.allowedDomains || [];
  const hasServiceNotice =
    !healthLoading && (Boolean(healthError) || (health && health.status !== 'healthy'));

  return (
    <div className="min-h-screen bg-bg text-text flex flex-col">
      <Navbar showNoticeDot={hasServiceNotice} />

      <main className="flex-1 max-w-[920px] w-full mx-auto px-5 sm:px-8 py-12 space-y-12">
        <StatusBanner health={health} error={healthError} loading={healthLoading} />

        {/* Hero & URL Input */}
        <section className="space-y-8 text-center">
          <div className="space-y-3">
            <h1 className="font-serif font-medium tracking-[-0.02em] text-[1.75rem] sm:text-[clamp(2rem,4vw,2.75rem)] leading-[1.15] text-text">
              Save audio and video from a link.
            </h1>
            <p className="text-base text-text-muted">
              Paste a link, choose a format, then download.
            </p>
          </div>

          <UrlInput
            url={url}
            setUrl={setUrl}
            onInspect={inspect}
            loading={inspecting}
            allowedDomains={allowedDomains}
          />
        </section>

        {/* Inspection Error */}
        {inspectError && (
          <div
            role="alert"
            className="border-l-2 border-danger bg-surface px-4 py-3 flex items-center justify-between gap-3 text-sm text-text"
          >
            <div className="flex items-center gap-3 min-w-0">
              <AlertCircle className="w-4 h-4 text-danger shrink-0" />
              <span>{inspectError}</span>
            </div>
            <button
              type="button"
              onClick={() => setInspectError(null)}
              aria-label="Dismiss error"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-[4px] text-text-muted hover:text-text transition-colors duration-150 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Action Notice */}
        {actionNotice && (
          <div
            role={actionNotice.type === 'error' ? 'alert' : 'status'}
            className={`border-l-2 bg-surface px-4 py-3 flex items-center justify-between gap-3 text-sm text-text ${
              actionNotice.type === 'error' ? 'border-danger' : 'border-accent'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              {actionNotice.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-danger shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-accent shrink-0" />
              )}
              <span>{actionNotice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              aria-label="Dismiss notice"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-[4px] text-text-muted hover:text-text transition-colors duration-150 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Skeleton while inspecting */}
        {inspecting && <MediaPreviewSkeleton />}

        {/* Preview & Options */}
        {!inspecting && mediaData && (
          <div className="space-y-12">
            <MediaPreview mediaData={mediaData} />

            <DownloadOptions
              mediaData={mediaData}
              mode={mode}
              setMode={setMode}
              scope={scope}
              setScope={setScope}
              format={format}
              setFormat={setFormat}
              quality={quality}
              setQuality={setQuality}
              onStartDownload={handleStartDownload}
              downloadDisabled={jobLoading}
            />
          </div>
        )}

        {/* Downloads List */}
        <ActiveJobs
          jobs={jobs}
          onRemoveJob={removeJob}
          onCancelJob={cancelJob}
          onRetryJob={retryJob}
          onRefresh={refreshJobs}
          loading={jobLoading}
        />
      </main>

      <footer className="border-t border-border py-6">
        <div className="max-w-[920px] mx-auto px-5 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-text-faint">
          <span>&copy; {new Date().getFullYear()} MediaFlow</span>
          <span>Only download media you have the right to save.</span>
        </div>
      </footer>
    </div>
  );
}
