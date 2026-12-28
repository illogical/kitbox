// A question or approval Kit is waiting on, above the status line. Nothing here claims success: the card
// stays until Hermes confirms. Hermes still decides and enforces every approval.
import { useState } from 'react';
import type { ApprovalChoice, ChatPrompt } from '@kitbox/shared';
import { elapsed } from '../status/model';
import type { ChatClient, ChatView } from './client';

const choiceNames: Record<ApprovalChoice, string> = { once: 'Allow once', session: 'This chat', always: 'Always', deny: 'Deny' };
const problems = { failed: 'Your answer did not go through. Try again.', gone: 'That request was already answered or had run out of time.' };

export function PromptCard({ chat, view, connected, now }: { chat: ChatClient; view: ChatView; connected: boolean; now: number }) {
  const prompt = view.prompts[0];
  if (!prompt) return view.answerProblem === 'gone' ? <p className="prompt-note" data-problem role="status">{problems.gone}</p> : null;
  return <Card key={prompt.key} chat={chat} view={view} prompt={prompt} connected={connected} now={now} />;
}

function Card({ chat, view, prompt, connected, now }: { chat: ChatClient; view: ChatView; prompt: ChatPrompt; connected: boolean; now: number }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const out = prompt.deadlineAt !== undefined && now >= prompt.deadlineAt;
  const sending = view.answering === prompt.key;
  const off = out || sending || !connected || !view.linked || view.readOnly;
  const answers = [...picked, ...(text.trim() ? [text.trim()] : [])];
  const reply = (list: string[]) => chat.answer(prompt.key, { answers: list });
  const more = view.prompts.length - 1;
  return <section className="prompt" aria-labelledby="prompt-title">
    <div className="prompt-head">
      <h2 id="prompt-title">{prompt.kind === 'approval' ? 'Allow this?' : 'Kit asks'}</h2>
      {more > 0 && <span className="prompt-note">{more} more waiting</span>}
      {prompt.deadlineAt !== undefined && !out && <span className="num" role="timer" aria-label="Time left">{elapsed(now, prompt.deadlineAt)} left</span>}
    </div>
    <div className="prompt-body" tabIndex={0}>
      {prompt.kind === 'approval' ? <>
        {prompt.description && <p>{prompt.description}</p>}
        {prompt.command && <pre>{prompt.command}</pre>}
      </> : <>
        <p>{prompt.question}</p>
        {prompt.multi && <div className="prompt-checks">{prompt.choices.map((choice, index) => <label key={index}>
          <input type="checkbox" checked={picked.includes(choice)} disabled={off}
            onChange={event => setPicked(event.target.checked ? [...picked, choice] : picked.filter(item => item !== choice))} />{choice}</label>)}</div>}
        {!prompt.multi && prompt.choices.length > 0 && <div className="prompt-choices">
          {prompt.choices.map((choice, index) => <button key={index} type="button" disabled={off} onClick={() => reply([choice])}>{choice}</button>)}
        </div>}
      </>}
    </div>
    {prompt.kind === 'approval' ? <>
      {prompt.clipped && <p className="prompt-note">This command is too long to show whole. Allow it in Hermes Web.</p>}
      <div className="prompt-actions">
        {prompt.choices.map(choice => <button key={choice} type="button" className={choice === 'once' ? 'go' : choice === 'deny' ? 'deny' : undefined}
          disabled={off || (prompt.clipped && choice !== 'deny')} data-confirm={(choice === 'always' && confirming) || undefined}
          onClick={() => {
            if (choice === 'always' && !confirming) return setConfirming(true);
            setConfirming(false);
            chat.answer(prompt.key, { choice });
          }}>{choice === 'always' && confirming ? 'Tap again to always allow' : choiceNames[choice]}</button>)}
      </div>
    </> : <>
      <form className="prompt-reply" onSubmit={event => { event.preventDefault(); if (!off && answers.length) reply(answers); }}>
        <input value={text} onChange={event => setText(event.target.value)} maxLength={4000} disabled={off} enterKeyHint="send"
          aria-label="Your answer" placeholder={prompt.choices.length ? 'Or type an answer' : 'Type an answer'} />
        <button type="submit" className="go" disabled={off || !answers.length}>Answer</button>
        <button type="button" disabled={off} onClick={() => reply([])}>Skip</button>
      </form>
    </>}
    {(sending || out || view.answerProblem) && <p className="prompt-note" data-problem={(!sending && view.answerProblem) || undefined} role="status">
      {sending ? 'Sending your answer…' : out ? 'Time ran out.' : problems[view.answerProblem!]}</p>}
  </section>;
}
