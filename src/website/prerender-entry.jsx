// Build time only (scripts/prerender.mjs): the website as HTML, from the same tree main.jsx hydrates.
import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import ErrorBoundary from '../ErrorBoundary.jsx';
import Root from '../Root.jsx';

export const render = () => renderToString(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>
);
