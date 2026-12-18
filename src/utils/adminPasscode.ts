const PASSCODE_DOMAIN_SALT = 'kessler-dispatch-terminal-v1';
const LOCAL_HASH_STORAGE_KEY = 'kessler_terminal_passcode_hash';

// SHA-256 hex digest of `${PASSCODE_DOMAIN_SALT}:55555`
export const DEFAULT_ADMIN_PASSCODE_HASH =
  'cc36aed045d55f3b3125ec1521251d819373ce8168df346293ddb968c1cad667';

export async function hashTerminalPasscode(passcode: string): Promise<string> {
  const input = `${PASSCODE_DOMAIN_SALT}:${passcode.trim()}`;
  const bytes = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getLocalPasscodeHash(): string | null {
  try {
    const val = window.localStorage.getItem(LOCAL_HASH_STORAGE_KEY);
    return val && /^[a-f0-9]{64}$/.test(val) ? val : null;
  } catch {
    return null;
  }
}

export function setLocalPasscodeHash(hash: string): void {
  try {
    window.localStorage.setItem(LOCAL_HASH_STORAGE_KEY, hash);
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function clearLocalPasscodeHash(): void {
  try {
    window.localStorage.removeItem(LOCAL_HASH_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
