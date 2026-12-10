import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error('Application render error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="flex min-h-full flex-1 items-center justify-center bg-[#0B0E14] px-6 py-12 text-white">
          <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-[#141720] p-6 text-center shadow-xl">
            <h2 className="text-lg font-bold">Something went wrong</h2>
            <p className="mt-2 text-sm text-zinc-400">Reload Caspian Pal to continue.</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-black"
            >
              Something went wrong — Tap to Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
