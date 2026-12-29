/**
 * Authentication — Supabase Auth (step 3 of the hardening plan).
 *
 * Identity now comes from Supabase Auth, and the user's display name and role
 * come from the `profiles` table (set by a signup trigger; role is never
 * editable by the client — the database trigger rejects it).
 *
 * There are no stored passwords and no demo accounts in the app any more.
 */
import { useSyncExternalStore } from 'react';
import { supabase } from './cloud';
import type { AccountStatus, Role, Session, User } from '@/types';

interface ProfileRow {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  active: boolean;
  account_status: AccountStatus;
  customer_group_id: string | null;
  company_name: string;
  avatar_color: string;
  created_at: string;
}

function rowToUser(r: ProfileRow): User {
  return {
    id: r.id,
    name: r.name || '',
    email: r.email || '',
    role: r.role,
    active: r.active,
    createdAt: r.created_at,
    avatarColor: r.avatar_color || '#c9953f',
    customerGroupId: r.customer_group_id,
    accountStatus: r.account_status,
    companyName: r.company_name || '',
  };
}

export interface AuthState {
  /** True once the initial session check has finished. */
  ready: boolean;
  user: User | null;
}

let state: AuthState = { ready: false, user: null };
// Cached Session view so useSyncExternalStore gets a stable snapshot object.
let sessionCache: Session | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const setState = (next: AuthState) => {
  state = next;
  const nextSession: Session | null = next.user
    ? { userId: next.user.id, role: next.user.role, name: next.user.name }
    : null;
  const changed = (nextSession?.userId !== sessionCache?.userId)
    || (nextSession?.role !== sessionCache?.role)
    || (nextSession?.name !== sessionCache?.name);
  sessionCache = nextSession;
  emit();
  if (changed) sessionListeners.forEach((l) => l());
  authListeners.forEach((cb) => cb(next.ready, next.user));
};

const sessionListeners = new Set<() => void>();
const authListeners = new Set<(ready: boolean, user: User | null) => void>();
/** Subscribe to auth state changes (sign in/out, profile refresh). */
export function subscribeAuth(cb: (ready: boolean, user: User | null) => void): () => void {
  authListeners.add(cb);
  return () => { authListeners.delete(cb); };
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => state;
const subscribeSession = (l: () => void) => { sessionListeners.add(l); return () => { sessionListeners.delete(l); }; };
const sessionSnapshot = () => sessionCache;

/** The signed-in user's profile (from the profiles table), or null. */
export function useAuth(): AuthState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Session view ({ userId, role, name }) derived from the auth user. */
export function useSessionState(): Session | null {
  return useSyncExternalStore(subscribeSession, sessionSnapshot, sessionSnapshot);
}
export const getSessionSnapshot = sessionSnapshot;

/** Load the signed-in user's profile row from the database. */
async function loadProfile(userId: string): Promise<User | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, email, role, active, account_status, customer_group_id, company_name, avatar_color, created_at')
    .eq('id', userId)
    .maybeSingle();
  if (error || !data) return null;
  return rowToUser(data as unknown as ProfileRow);
}

/** Refresh the profile (call after the account page edits it). */
export async function refreshProfile(): Promise<void> {
  if (!supabase) return;
  const { data } = await supabase.auth.getUser();
  if (!data.user) { setState({ ready: true, user: null }); return; }
  const user = await loadProfile(data.user.id);
  setState({ ready: true, user });
}

let started = false;
/** Begin watching auth state. Called once from the store on startup. */
export async function initAuth(): Promise<void> {
  if (started || !supabase) { if (!supabase) setState({ ready: true, user: null }); return; }
  started = true;
  supabase.auth.onAuthStateChange((_event, session) => {
    // IMPORTANT: the callback runs while Supabase holds the auth lock. Never
    // await database calls inside it — that deadlocks. Defer with a microtask,
    // then fetch the profile outside the lock.
    if (!session?.user) { setTimeout(() => setState({ ready: true, user: null }), 0); return; }
    const userId = session.user.id;
    setTimeout(async () => {
      const user = await loadProfile(userId);
      setState({ ready: true, user });
    }, 0);
  });
  const { data } = await supabase.auth.getSession();
  if (data.session?.user) {
    const user = await loadProfile(data.session.user.id);
    setState({ ready: true, user });
  } else {
    setState({ ready: true, user: null });
  }
}

const AUTH_ERRORS: Record<string, string> = {
  'Invalid login credentials': 'بيانات الدخول غير صحيحة',
  'Email not confirmed': 'يرجى تأكيد بريدك الإلكتروني أولاً',
  'User already registered': 'البريد الإلكتروني مستخدم بالفعل',
  'Password should be at least 6 characters.': 'كلمة المرور يجب أن تكون 6 أحرف على الأقل',
};

export async function signIn(email: string, password: string): Promise<{ ok: boolean; error?: string; role?: Role }> {
  if (!supabase) return { ok: false, error: 'خدمة تسجيل الدخول غير متاحة حالياً' };
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) return { ok: false, error: AUTH_ERRORS[error.message] || error.message };
  if (data.user) {
    const user = await loadProfile(data.user.id);
    if (!user || !user.active) {
      await supabase.auth.signOut();
      setState({ ready: true, user: null });
      return { ok: false, error: 'هذا الحساب معطّل' };
    }
    setState({ ready: true, user });
    return { ok: true, role: user.role };
  }
  return { ok: true };
}

export async function signUp(name: string, email: string, password: string): Promise<{ ok: boolean; error?: string; needsConfirm?: boolean }> {
  if (!supabase) return { ok: false, error: 'خدمة إنشاء الحساب غير متاحة حالياً' };
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: { data: { name: name.trim() } },
  });
  if (error) return { ok: false, error: AUTH_ERRORS[error.message] || error.message };
  // With email confirmation on, there is no session yet and the profile is
  // created only once the user confirms. Tell the user to check their inbox.
  if (!data.session) return { ok: true, needsConfirm: true };
  const user = data.user ? await loadProfile(data.user.id) : null;
  setState({ ready: true, user });
  return { ok: true };
}

export async function signOut(): Promise<void> {
  if (supabase) await supabase.auth.signOut();
  setState({ ready: true, user: null });
}

/** Edit the signed-in user's own profile. Role/status fields are ignored by
 *  the database trigger if a client ever tries to send them. */
export async function updateOwnProfile(patch: { name?: string; companyName?: string }): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'غير متاح' };
  const { data: authData } = await supabase.auth.getUser();
  if (!authData.user) return { ok: false, error: 'يجب تسجيل الدخول' };
  const update: Record<string, unknown> = {};
  if (patch.name !== undefined) update.name = patch.name.trim();
  if (patch.companyName !== undefined) update.company_name = patch.companyName.trim();
  const { error } = await supabase.from('profiles').update(update).eq('id', authData.user.id);
  if (error) return { ok: false, error: error.message };
  await refreshProfile();
  return { ok: true };
}

/** Staff only: every profile, for the admin users screen. */
export async function listProfiles(): Promise<User[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, email, role, active, account_status, customer_group_id, company_name, avatar_color, created_at')
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return (data as unknown as ProfileRow[]).map(rowToUser);
}

// ---- profile list store (admin users screen) ----
let profileList: User[] = [];
const profileListListeners = new Set<() => void>();
const setProfileList = (next: User[]) => { profileList = next; profileListListeners.forEach((l) => l()); };

export async function refreshProfiles(): Promise<void> {
  setProfileList(await listProfiles());
}

export function useProfiles(): User[] {
  return useSyncExternalStore(
    (l) => { profileListListeners.add(l); return () => { profileListListeners.delete(l); }; },
    () => profileList,
    () => profileList
  );
}

/** Staff only: approve/suspend/reject a customer or change their group. */
export async function updateCustomerProfile(
  id: string,
  patch: { accountStatus?: AccountStatus; customerGroupId?: string | null; active?: boolean }
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'غير متاح' };
  const update: Record<string, unknown> = {};
  if (patch.accountStatus !== undefined) update.account_status = patch.accountStatus;
  if (patch.customerGroupId !== undefined) update.customer_group_id = patch.customerGroupId;
  if (patch.active !== undefined) update.active = patch.active;
  const { error } = await supabase.from('profiles').update(update).eq('id', id);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
