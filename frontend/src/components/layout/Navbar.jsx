import React from 'react';

export function Navbar({ showNoticeDot = false }) {
  return (
    <header className="h-16 border-b border-border bg-bg">
      <div className="max-w-[920px] mx-auto px-5 sm:px-8 h-full flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-accent shrink-0"
            aria-hidden="true"
          >
            <rect x="3" y="3" width="18" height="18" rx="4" />
            <path d="M12 7v8" />
            <path d="m8.5 12.5 3.5 3.5 3.5-3.5" />
          </svg>
          <span className="font-serif text-[20px] font-medium tracking-tight text-text">
            MediaFlow
          </span>
        </div>

        {showNoticeDot && (
          <span
            className="w-2 h-2 rounded-full bg-warn"
            title="Service status notice"
            aria-label="Service status notice"
          />
        )}
      </div>
    </header>
  );
}
