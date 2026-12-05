/** Firebase error codes, said plainly. An empty string means there is nothing worth saying (the person closed the window). */
const SIGN_IN: Record<string, string> = {
  'auth/popup-closed-by-user': '',
  'auth/cancelled-popup-request': '',
  'auth/user-cancelled': '',
  'auth/popup-blocked': 'Your browser blocked the sign-in window. Allow pop-ups for this site, then try again.',
  'auth/unauthorized-domain': 'This web address isn’t on the sign-in list yet. Add it in Firebase under Authentication, Settings, Authorized domains.',
  'auth/operation-not-allowed': 'That way of signing in isn’t switched on for this site yet.',
  'auth/account-exists-with-different-credential': 'There’s already an account with this email. Sign in the way you did the first time.',
  'auth/email-already-in-use': 'There’s already an account with this email. Sign in instead, or reset the password.',
  'auth/invalid-email': 'That doesn’t look like an email address.',
  'auth/weak-password': 'Use a longer password: at least 8 characters.',
  'auth/password-does-not-meet-requirements': 'That password is too simple. Use a longer one with letters and numbers.',
  'auth/missing-password': 'Type your password.',
  'auth/invalid-credential': 'The email or password is wrong.',
  'auth/wrong-password': 'The email or password is wrong.',
  'auth/user-not-found': 'The email or password is wrong.',
  'auth/user-mismatch': 'That’s a different account. Choose the one you’re signed in with.',
  'auth/user-disabled': 'This account has been switched off.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/web-storage-unsupported': 'This browser is blocking storage, so it can’t keep you signed in.',
  'auth/requires-recent-login': 'Sign out, sign in again, then retry.',
};

const codeOf = (e: unknown): string => (e && typeof e === 'object' && 'code' in e ? String((e as { code: unknown }).code) : '');

export function signInMessage(e: unknown): string {
  const code = codeOf(e);
  return code in SIGN_IN ? SIGN_IN[code]! : 'Something went wrong. Try again.';
}

/** Why the "is it really you?" step before deleting an account did not go through. `company` runs the window, if there is one. */
export function confirmMessage(e: unknown, company: string | null): string {
  if (company && SIGN_IN[codeOf(e)] === '') return `Nothing was deleted. The ${company} window closed before you confirmed it’s you.`;
  return `Nothing was deleted. ${signInMessage(e)}`.trim();
}

export function removeMessage(e: unknown): string {
  return codeOf(e).replace('firestore/', '') === 'permission-denied'
    ? 'The database refused to delete your account’s data. Its rules may need to be published again.'
    : 'Deleting didn’t finish. Check your internet and try again.';
}

export function pictureMessage(e: unknown): string {
  const code = codeOf(e).replace('firestore/', '');
  if (code === 'permission-denied') return 'The database refused the picture. Its rules may need to be published again.';
  if (code === 'not-found' || code === 'failed-precondition') return 'The database for accounts isn’t set up yet.';
  return 'Couldn’t save your picture. Check your internet and try again.';
}

export function syncMessage(e: unknown): string {
  const code = codeOf(e).replace('firestore/', '');
  if (code === 'permission-denied') return 'The database refused the request. Its rules may not be published yet.';
  if (code === 'not-found' || code === 'failed-precondition') return 'The database for accounts isn’t set up yet.';
  if (code === 'resource-exhausted') return 'The free daily limit has been reached. Try again tomorrow.';
  return 'Couldn’t reach your account. Your rockets are still saved in this browser.';
}
