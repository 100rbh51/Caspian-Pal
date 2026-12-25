// A person in a list whose account is deactivated or waiting for deletion: no name, photo or link.
import React from 'react';
import { UserX } from 'lucide-react';
import { placeholderFor } from './accountLifecycle';

export default function HiddenAccountRow({ state = '', size = 'h-11 w-11', className = '', trailing = null }) {
  return (
    <div data-hidden-account={state || 'unknown'} className={`flex items-center gap-3 ${className}`}>
      <span aria-hidden className={`flex ${size} shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-cp-faint`}><UserX size={18} /></span>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-cp-sub">{placeholderFor(state) || 'Account unavailable'}</span>
      {trailing}
    </div>
  );
}
