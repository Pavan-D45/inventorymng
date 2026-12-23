/**
 * The key that makes a save happen only once (BR-14).
 *
 * The same content always gets the same key, so a double click, or a second try
 * after the connection dropped, is recognised by the server. Changing the
 * content, or finishing a save (call `reset`), starts a new key.
 */
import { useCallback, useRef } from 'react';

function randomKey(): string {
  // randomUUID exists only on https and localhost; getRandomValues everywhere.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function useSaveKey() {
  const last = useRef<{ content: string; key: string } | null>(null);
  const keyFor = useCallback((body: unknown) => {
    const content = JSON.stringify(body);
    if (last.current?.content !== content) last.current = { content, key: randomKey() };
    return last.current.key;
  }, []);
  const reset = useCallback(() => {
    last.current = null;
  }, []);
  return { keyFor, reset };
}
