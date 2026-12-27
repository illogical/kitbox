// Kit's replies as formatted text. Raw HTML is dropped, images are never loaded, and links open in a new tab.
import { memo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, X } from 'lucide-react';

export function CopyButton({ text, label, className }: { text: () => string; label: string; className?: string }) {
  const [state, setState] = useState<'copied' | 'failed'>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  function show(next: 'copied' | 'failed') {
    setState(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState(undefined), 2000);
  }
  return <button type="button" className={`copy ${className ?? ''}`} data-state={state}
    aria-label={state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : label}
    onClick={() => { try { navigator.clipboard.writeText(text()).then(() => show('copied'), () => show('failed')); } catch { show('failed'); } }}>
    {state === 'copied' ? <Check size={15} aria-hidden="true" /> : state === 'failed' ? <X size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
  </button>;
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const block = useRef<HTMLPreElement>(null);
  return <div className="code-block">
    <pre ref={block} tabIndex={0}>{children}</pre>
    <CopyButton label="Copy code" text={() => block.current?.textContent ?? ''} />
  </div>;
}

export const Reply = memo(function Reply({ text }: { text: string }) {
  return <div className="md"><Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
    a: ({ href, children }) => href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
    img: ({ alt, src }) => typeof src === 'string' && src ? <a href={src} target="_blank" rel="noopener noreferrer">Image: {alt || 'untitled'}</a> : <span>{alt}</span>,
    pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
    table: ({ children }) => <div className="table-scroll" tabIndex={0} role="region" aria-label="Table"><table>{children}</table></div>,
  }}>{text}</Markdown></div>;
});
