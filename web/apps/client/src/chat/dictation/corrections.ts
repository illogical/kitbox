// Names speech models tend to split or recase. Only spellings that cannot be ordinary words are changed,
// every change is listed, and Undo puts the original back.
const names: [string, RegExp][] = [
  ['AgentVault', /\bagent[ -]?vault\b/gi],
  ['VaultKeeper', /\bvault[ -]?keeper\b/gi],
  ['VaultView', /\bvault[ -]?view\b/gi],
  ['MemoryAPI', /\bmemory[ -]?a\.?p\.?i\b\.?(?=\W|$)/gi],
  ['LMApi', /\bl\.? ?m\.?[ -]?a\.?p\.?i\b/gi],
  ['LMEval', /\bl\.? ?m\.?[ -]?eval\b/gi],
  ['OpenViking', /\bopen[ -]?viking\b/gi],
  ['KitBox', /\bkit[ -]?box\b/gi],
  ['Omarchy', /\bomarchy\b/gi],
  ['Resn8', /\bres(?:in|en|n)[ -]?(?:eight|8)\b/gi],
  ['Plaud', /\bplaud\b/gi],
];

export function correctNames(text: string): { text: string; changed: string[] } {
  const changed = new Set<string>();
  let result = text;
  for (const [name, pattern] of names) {
    result = result.replace(pattern, found => {
      // A sentence's full stop is not part of the name.
      const stop = name === 'MemoryAPI' && found.endsWith('.') && !/a\.p\./i.test(found) ? '.' : '';
      if (found !== name + stop) changed.add(name);
      return name + stop;
    });
  }
  return { text: result, changed: [...changed] };
}

// Added at the cursor, never over anything, with just enough space around it.
export function insertText(draft: string, text: string, at = draft.length): { draft: string; inserted: string } {
  const before = draft.slice(0, at), after = draft.slice(at);
  const inserted = (before && !/\s$/.test(before) ? ' ' : '') + text + (after && !/^\s/.test(after) ? ' ' : '');
  return { draft: before + inserted + after, inserted };
}
