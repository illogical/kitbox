import type { ButtonHTMLAttributes } from 'react';

// Locally owned shadcn-style primitive with native button semantics.
export function Button({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 disabled:opacity-45 disabled:cursor-not-allowed ${className}`} {...props} />;
}
