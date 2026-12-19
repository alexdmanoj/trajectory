/**
 * Sign-in stays off until this is filled in. Paste the values Firebase shows under
 * Project settings, Your apps (the steps are in docs/SIGN-IN.md). They name your project
 * and are meant to be public; they are not passwords.
 */
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBbjwIiXvflhn18y7zHJ_be1IJ0Sjq_6zM',
  authDomain: 'trajectory-63aed.firebaseapp.com',
  projectId: 'trajectory-63aed',
  appId: '1:384643511043:web:67912a9132a074c111af36',
};

import { DESKTOP } from '../desktop';

/** Which ways to sign in are offered. Switch one off if you have not turned it on in Firebase. */
export const SIGN_IN_WITH = { google: true, github: true, password: true };

/** Tests run against Firebase's local emulators, which need no real project. */
export const EMULATOR = import.meta.env.VITE_FIREBASE_EMULATOR === '1';

export const config = EMULATOR
  ? { apiKey: 'demo-key', authDomain: 'demo-trajectory.firebaseapp.com', projectId: 'demo-trajectory', appId: 'demo-app' }
  : FIREBASE_CONFIG;

/** True once there is a project to sign in to. The Windows app has none: sign-in only works from the website. */
export const authConfigured = !DESKTOP && (EMULATOR || Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId));

/** The published site shows sign-in only when it works. While developing it also shows, with a note, so it can be seen. */
export const authShown = !DESKTOP && (authConfigured || Boolean(import.meta.env.DEV));
