import { ArrowLeft, MessageSquareText } from 'lucide-react';
import { chatRefSchema, compactActivityTime, conversationViewSchema } from '@kitbox/shared';
import { useState } from 'react';
import type { ConversationRow, ConversationView } from '@kitbox/shared';

// One prior chat, read on demand and kept only in memory. The handle is opaque and short-lived;
// nothing here is cached, stored or put in the address bar.
export async function fetchConversation(handle: string, signal: AbortSignal) {
  const response = await fetch(`/api/conversations/${encodeURIComponent(handle)}`, { cache: 'no-store', signal });
  if (!response.ok) throw new Error(response.status === 410 ? 'expired' : response.status === 409 ? 'busy' : 'failed');
  return conversationViewSchema.parse(await response.json());
}

// The same chat, as the Chat page refers to it.
export async function fetchChatRef(handle: string) {
  const response = await fetch(`/api/chat/ref/${encodeURIComponent(handle)}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('expired');
  return chatRefSchema.parse((await response.json() as { ref: unknown }).ref);
}

export type ChatStatus = 'loading' | 'ready' | 'busy' | 'expired' | 'failed';
// The chat open in the panel. continued: its continue handle has started a call and is spent.
export interface OpenChat { row: ConversationRow; status: ChatStatus; view?: ConversationView; continued?: boolean }
export const canContinue = (chat?: OpenChat) => chat?.status === 'ready' && !!chat.view && !chat.continued;

const problems: Record<Exclude<ChatStatus, 'loading' | 'ready'>, string> = {
  busy: 'This chat is in use. Open it in Hermes Web, or try again when it is idle.',
  expired: 'This list has expired. Go back to load it again.',
  failed: 'This chat could not be read right now.',
};

export function ConversationReader({ chat, onBack, onRetry, onChat }: {
  chat: OpenChat; onBack: () => void; onRetry: () => void; onChat?: (handle: string) => Promise<void>;
}) {
  const messages = chat.view?.messages ?? [];
  const [failed, setFailed] = useState(false);
  return <section id="conversation-view" className="panel-section" aria-labelledby="chat-title">
    <div className="reader-head">
      <button className="back" aria-label="Back to conversations" onClick={onBack}><ArrowLeft aria-hidden="true" /></button>
      <div>
        <h2 id="chat-title" className="reader-title">{chat.row.title}</h2>
        <p className="picker-meta"><time dateTime={new Date(chat.row.lastActiveAt).toISOString()}>{compactActivityTime(chat.row.lastActiveAt)}</time></p>
      </div>
      {onChat && <button className="log-clear open-chat" onClick={() => { setFailed(false); onChat(chat.view?.handle ?? chat.row.handle).catch(() => setFailed(true)); }}>
        <MessageSquareText size={15} aria-hidden="true" />Open in Chat</button>}
    </div>
    {failed && <p className="log-note" role="alert">This chat could not be opened. Go back to load the list again.</p>}
    <p className="log-note">{canContinue(chat)
      ? 'Recent text from Hermes. Press the button to continue this chat by voice; Kit reads these messages for context. Go back to start a new conversation instead.'
      : 'Recent text from Hermes. Work steps are not kept, so only the conversation text is shown.'}</p>
    <div className="log-scroll" role="region" aria-label="Chat text" tabIndex={0} aria-busy={chat.status === 'loading'}>
      {chat.status === 'loading' && <p className="log-note" role="status">Loading chat…</p>}
      {chat.status !== 'loading' && chat.status !== 'ready' && <p className="log-note" role="alert">{problems[chat.status]}</p>}
      {chat.status === 'failed' && <button className="log-latest" onClick={onRetry}>Try again</button>}
      {chat.status === 'ready' && !messages.length && <p className="log-note">No text messages in this chat.</p>}
      {messages.length > 0 && <ol>{messages.map((message, index) => <li key={index} data-source={message.role === 'kit' ? 'kit' : 'you'} data-earlier="">
        <h3>{message.role === 'kit' ? 'Kit' : 'You'}</h3>
        {/* Plain text only: Hermes text is never markup, a link or a control. */}
        <p>{message.text}</p>
      </li>)}</ol>}
      {chat.status !== 'loading' && <button className="log-latest" onClick={onBack}>Back to conversations</button>}
    </div>
  </section>;
}
