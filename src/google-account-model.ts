export type PreviewAccount = Readonly<{ email: string }>;
export type SignInOutcome =
  | { state: 'signed-in'; account: PreviewAccount }
  | { state: 'cancelled' | 'unavailable' | 'unconfigured' | 'failed' };

// The SDK returns fields including a token and profile. Keep neither in UI state.
export function selectPreviewAccount(result: unknown): SignInOutcome {
  if (!result || typeof result !== 'object' || !('type' in result)) return { state: 'failed' };
  if (result.type === 'cancelled') return { state: 'cancelled' };
  if (result.type !== 'success' || !('data' in result)) return { state: 'failed' };
  const d = result.data;
  if (!d || typeof d !== 'object' || !('user' in d) || !('idToken' in d) ||
      typeof d.idToken !== 'string' || d.idToken.length === 0) return { state: 'failed' };
  const u = d.user;
  if (!u || typeof u !== 'object' || !('email' in u) ||
      typeof u.email !== 'string' || !u.email.includes('@')) return { state: 'failed' };
  return { state: 'signed-in', account: { email: u.email } };
}
