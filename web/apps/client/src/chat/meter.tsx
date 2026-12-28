// How full Kit's context is for this chat, to help decide when to start a new one.
import type { ChatContext } from '@kitbox/shared';

const short = (tokens: number) => tokens < 1000 ? `${tokens}` : `${Math.round(tokens / 1000)}k`;
// Hermes summarizes older messages well before the window is full, so the colour changes early.
export const contextLevel = (percent: number) => percent >= 75 ? 'full' : percent >= 45 ? 'filling' : 'room';

export function ContextMeter({ context: { used, max, compressions = 0, estimated } }: { context: ChatContext }) {
  const percent = Math.round(used / max * 100);
  const said = `Context ${estimated ? 'about ' : ''}${percent}% full: ${used.toLocaleString()} of ${max.toLocaleString()} tokens` +
    (compressions ? `. Older messages have been summarized ${compressions === 1 ? 'once' : `${compressions} times`}` : '');
  return <span className="context num" data-level={contextLevel(percent)} role="meter" aria-label="Context used" aria-valuemin={0} aria-valuemax={100}
    aria-valuenow={percent} aria-valuetext={said} title={said}>
    <span className="context-bar" aria-hidden="true"><i style={{ width: `${percent}%` }} /></span>
    <span aria-hidden="true"><span className="wide">{estimated ? '~' : ''}{short(used)} / {short(max)} · </span><b>{percent}%</b>
      {compressions > 0 && <em> · <span className="wide">summarized </span>{compressions}×</em>}</span>
  </span>;
}
