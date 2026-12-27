// What voice calls and text chats both need to follow one Hermes request: whose event it is, and whether
// Hermes confirmed the request that was sent.
type Frame = Record<string, unknown>;

export function admissionOf(frame: Frame, payload: Frame): string | undefined {
  const value = frame.admission_id ?? payload.admission_id;
  return typeof value === 'string' ? value : undefined;
}

export function confirmAdmission(receipt: Frame, sessionId: string | undefined, profileHome: string): string {
  const ref = receipt.ref as Frame | undefined;
  if (ref?.session_id !== sessionId || ref?.profile_id !== profileHome ||
      typeof receipt.admission_id !== 'string' || !['started', 'queued', 'terminal'].includes(String(receipt.status))) {
    throw new Error('Unconfirmed admission');
  }
  return receipt.admission_id;
}

export function outcomeOf(payload: Frame): 'done' | 'stopped' | 'failed' {
  if (payload.outcome === 'cancelled' || payload.status === 'interrupted') return 'stopped';
  return payload.outcome === 'completed' || payload.status === 'complete' ? 'done' : 'failed';
}
