// The Talk | Chat | Status switch. A route change would unmount a live call, so the other pages are blocked
// while a call is open. Opening one in a new tab or window is still fine: modified and middle clicks pass.
export const inCallHint = (page: 'Chat' | 'Status') => `End the call to open ${page}`;
export type CallPhaseName = 'idle' | 'permission' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'interrupted';

export const leavingBlocked = (phase: CallPhaseName) => phase !== 'idle';

export interface ClickLike { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }
// Whether a click would navigate this tab (and so must be stopped during a call).
export const sameTabClick = (event: ClickLike) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
export const blocksNavigation = (event: ClickLike, phase: CallPhaseName) => leavingBlocked(phase) && sameTabClick(event);
