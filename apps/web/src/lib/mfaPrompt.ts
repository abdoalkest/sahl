/**
 * Asking the desk for its code, from wherever it was needed.
 *
 * A sensitive action is a normal button on a normal panel. When the API answers
 * "this needs a code", the panel does not have to know about it: the request
 * layer asks whatever component registered itself here, waits for the six
 * digits, and sends the same request once more with them attached.
 */
type Asker = () => Promise<string | null>;

let asker: Asker | null = null;

export function setMfaAsker(next: Asker | null): void {
  asker = next;
}

export const hasMfaAsker = (): boolean => asker !== null;

export async function askMfaCode(): Promise<string | null> {
  if (!asker) return null;
  return asker();
}
