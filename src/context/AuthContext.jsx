import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { createClient } from '@supabase/supabase-js';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [authEnabled, setAuthEnabled] = useState(false);
  const [cloudDbEnabled, setCloudDbEnabled] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);

  const supabaseRef = useRef(null);

  useEffect(() => {
    let subscription = null;
    let mounted = true;

    async function initAuth() {
      try {
        const res = await fetch('/api/auth/config');
        const cfg = await res.json();
        if (!mounted) return;
        setCloudDbEnabled(Boolean(cfg.cloudDb));

        if (cfg.success && cfg.enabled && cfg.url && cfg.anonKey) {
          const client = createClient(cfg.url, cfg.anonKey);
          supabaseRef.current = client;
          setAuthEnabled(true);

          const { data: sessionData } = await client.auth.getSession();
          if (!mounted) return;
          setSession(sessionData?.session || null);
          setUser(sessionData?.session?.user || null);

          const { data: subData } = client.auth.onAuthStateChange((_event, nextSession) => {
            setSession(nextSession || null);
            setUser(nextSession?.user || null);
          });
          subscription = subData?.subscription || null;
        }
      } catch (err) {
        console.warn('Auth config check skipped:', err.message);
      } finally {
        if (mounted) setAuthReady(true);
      }
    }

    initAuth();

    return () => {
      mounted = false;
      if (subscription) subscription.unsubscribe();
    };
  }, []);

  const signInWithEmail = useCallback(async (email, password) => {
    if (!supabaseRef.current) {
      return { success: false, error: 'Supabase login is not configured yet.' };
    }
    const { data, error } = await supabaseRef.current.auth.signInWithPassword({ email, password });
    if (error) return { success: false, error: error.message };
    return { success: true, user: data.user, session: data.session };
  }, []);

  const signUpWithEmail = useCallback(async (email, password, fullName = '') => {
    if (!supabaseRef.current) {
      return { success: false, error: 'Supabase login is not configured yet.' };
    }
    const { data, error } = await supabaseRef.current.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName.trim() || email.split('@')[0] },
      },
    });
    if (error) return { success: false, error: error.message };
    return {
      success: true,
      user: data.user,
      session: data.session,
      needsConfirmation: !data.session,
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!supabaseRef.current) {
      return { success: false, error: 'Supabase login is not configured yet.' };
    }
    const { error } = await supabaseRef.current.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    });
    if (error) return { success: false, error: error.message };
    return { success: true };
  }, []);

  const signOut = useCallback(async () => {
    if (supabaseRef.current) {
      await supabaseRef.current.auth.signOut();
    }
    setUser(null);
    setSession(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        authEnabled,
        cloudDbEnabled,
        authReady,
        user,
        session,
        accessToken: session?.access_token || '',
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
