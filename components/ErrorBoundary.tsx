'use client';

import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('App ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-light-surface-container border-2 border-light-outline rounded-3xl p-7 shadow-lg flex flex-col gap-4">
            <div className="w-11 h-11 rounded-2xl bg-error-soft text-on-error-soft grid place-items-center">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <h1 className="font-display text-2xl font-bold text-light-on-surface">
              Something went sideways
            </h1>
            <p className="text-sm text-light-on-surface-variant break-words">
              {this.state.message.startsWith('{')
                ? 'Permission or data synchronization check failed. Please sign in or reload to retry.'
                : this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                if (typeof window !== 'undefined') window.location.reload();
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm hover:bg-brand-purple-deep transition-colors"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Reload OUTS11</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
