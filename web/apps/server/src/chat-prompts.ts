// Reads one question or approval as Hermes publishes it (gateway/session_pending_controls.py) into what
// the Chat page may show. Hermes has already redacted the text. Its ids stay here.
import { approvalChoiceSchema, chatPromptTextLimit } from '@kitbox/shared';
import type { ChatPrompt } from '@kitbox/shared';
import { clip } from './conversations.js';

export interface HeldPrompt { promptId: string; generation: unknown; prompt: ChatPrompt; sending?: boolean }

const string = (value: unknown) => typeof value === 'string' ? value : '';

// Undefined when there is nothing that could be answered from here.
export function promptOf(payload: Record<string, unknown>, kind: unknown, key: string, now: number): HeldPrompt | undefined {
  const { prompt_id: promptId, execution_generation: generation } = payload;
  if (typeof promptId !== 'string' || !promptId || generation === undefined) return;
  const seconds = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value * 1000 : undefined;
  // A snapshot says how long is left; an event says when it ends.
  const left = seconds(payload.remaining_s);
  const end = left !== undefined ? now + left : seconds(payload.deadline_at);
  const deadline = end === undefined ? {} : { deadlineAt: Math.round(end) };
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  if (kind === 'approval') {
    const offered = approvalChoiceSchema.options.filter(choice => choices.includes(choice));
    if (!offered.length) return;
    const command = string(payload.command);
    return { promptId, generation, prompt: { kind, key, command: clip(command, chatPromptTextLimit), description: clip(string(payload.description), chatPromptTextLimit),
      ...(command.length > chatPromptTextLimit ? { clipped: true as const } : {}), choices: offered, ...deadline } };
  }
  const question = string(payload.question);
  if (!question) return;
  // A choice is sent back word for word, so one too long to carry is left to the text field.
  const listed = choices.filter((choice): choice is string => typeof choice === 'string' && choice.length > 0 && choice.length <= 2000).slice(0, 20);
  return { promptId, generation, prompt: { kind: 'clarify', key, question: clip(question, chatPromptTextLimit), choices: listed,
    multi: payload.multi_select === true && listed.length > 0, ...deadline } };
}
