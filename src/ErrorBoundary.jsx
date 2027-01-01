import React from 'react';

// A screen's code is downloaded the first time it opens. Without a connection that download fails,
// which is not the same thing as a screen that broke.
const NOT_DOWNLOADED = /dynamically imported module|importing a module script failed|unable to preload/i;

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.reload = () => { if (navigator.onLine !== false) window.location.reload(); };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Application render error:', error, info.componentStack);
    if (NOT_DOWNLOADED.test(error?.message || '')) window.addEventListener('online', this.reload);
  }

  componentWillUnmount() {
    window.removeEventListener('online', this.reload);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const offline = NOT_DOWNLOADED.test(error.message || '');
    return (
      <div role="alert" className="flex min-h-full flex-1 items-center justify-center bg-cp-bg px-6 py-12">
        <div className="w-full max-w-sm text-center">
          <h2 className="m-0 text-lg font-bold text-cp-ink">{offline ? 'This screen did not load' : 'Something went wrong'}</h2>
          <p className="m-0 mt-2 text-sm leading-relaxed text-cp-sub">
            {offline ? 'Check your internet connection. It reloads by itself when you are back online.' : 'Reload Caspian to continue.'}
          </p>
          <button type="button" onClick={this.reload} className="mt-5 h-11 rounded-full bg-[#2563EB] px-6 text-sm font-bold text-white">
            {offline ? 'Try again' : 'Reload'}
          </button>
        </div>
      </div>
    );
  }
}
