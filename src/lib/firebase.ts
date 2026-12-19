import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Keep credential session tokens strictly in JS memory (never localStorage/sessionStorage).
let sessionToken: string | null = null;
type SessionListener = (token: string | null) => void;
const listeners = new Set<SessionListener>();

function emitSession(token: string | null) {
  sessionToken = token;
  for (const listener of listeners) {
    listener(token);
  }
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export function onSessionTokenChange(listener: SessionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAuthErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Authentication failed. Please try again.';
}

async function parseAuthResponse(res: Response): Promise<Record<string, unknown>> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' && data.error
        ? data.error
        : 'Authentication failed. Please try again.',
    );
  }
  return data;
}

export async function signInWithEmail(email: string, password: string) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password }),
  });
  const data = await parseAuthResponse(res);
  if (typeof data.token !== 'string' || !data.token) {
    throw new Error('Could not start session. Please try again.');
  }
  emitSession(data.token);
  return data.profile;
}

export async function registerWithEmail(fullName: string, email: string, password: string) {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: fullName.trim(),
      email: email.trim(),
      password,
    }),
  });
  const data = await parseAuthResponse(res);
  if (typeof data.token !== 'string' || !data.token) {
    throw new Error('Could not start session. Please try again.');
  }
  emitSession(data.token);
  return data.profile;
}

export async function requestPasswordReset(email: string) {
  const res = await fetch('/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim() }),
  });
  await parseAuthResponse(res);
}

export async function changeAccountPassword(currentPassword: string, newPassword: string) {
  const res = await authFetch('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  await parseAuthResponse(res);
}

export async function logOut() {
  emitSession(null);
  await signOut(auth).catch(() => {});
}

export async function authFetch(
  input: string,
  init: RequestInit = {},
): Promise<Response> {
  let token = sessionToken;
  if (!token) {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (user) {
      token = await user.getIdToken();
    }
  }
  if (!token) {
    throw new Error('Please sign in to continue.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
