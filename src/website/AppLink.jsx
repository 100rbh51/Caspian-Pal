// A link into the web app: a real address for crawlers and new tabs, an instant switch on a plain click.
import React from 'react';
import { APP_PATH, inPlace, navigate } from './siteRoute.js';

export default function AppLink({ to = APP_PATH, onNavigate, children, ...props }) {
  return (
    <a href={to} {...props} onClick={(event) => inPlace(event, () => { onNavigate?.(); navigate(to); })}>
      {children}
    </a>
  );
}
