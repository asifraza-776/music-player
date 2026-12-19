import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { createClient } from '@supabase/supabase-js';

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [authEnabled, setAuthEnabled] = useState(false);
  const [cloudDbEnabled, setCloudDbEnabled] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [authCallbackError, setAuthCallbackError] = useState('');
  const [passwordRecoveryPending, setPasswordRecoveryPending] = useState(false);

  const supabaseRef = useRef(null);
  const configRef = useRef({ url: '', anonKey: '' });

  useEffect(() => {
    let subscription = null;
    let mounted = true;

    async function initAuth() {
      try {
        // Read any OAuth redirect errors from URL before Supabase strips/reloads
        try {
          const searchParams = new URLSearchParams(window.location.search);
          const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
          const errDesc = searchParams.get('error_description') || hashParams.get('error_description');
          if (errDesc) {
            setAuthCallbackError(errDesc.replace(/\+/g, ' '));
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        } catch (e) {}

        const res = await fetch('/api/auth/config');
        const cfg = await res.json();
        if (!mounted) return;
        setCloudDbEnabled(Boolean(cfg.cloudDb));

        if (cfg.success && cfg.enabled && cfg.url && cfg.anonKey) {
          configRef.current = { url: cfg.url, anonKey: cfg.anonKey };
          const client = createClient(cfg.url, cfg.anonKey, {
            auth: {
              detectSessionInUrl: true,
              persistSession: true,
              autoRefreshToken: true,
              flowType: 'pkce',
            },
          });
          supabaseRef.current = client;
          setAuthEnabled(true);

          // Check whether Google OAuth provider is enabled in Supabase project settings
          fetch(`${cfg.url}/auth/v1/settings`, {
            headers: { apikey: cfg.anonKey },
          })
            .then((r) => r.json())
            .then((settings) => {
              if (mounted && settings?.external) {
                setGoogleEnabled(Boolean(settings.external.google));
              }
            })
            .catch(() => {});

          const handleNativeAuthUrl = async (rawUrl) => {
            if (!rawUrl || !supabaseRef.current) return;
            try {
              const parsed = new URL(rawUrl);
              const hashP = new URLSearchParams((parsed.hash || '').replace(/^#/, ''));
              const errDesc = parsed.searchParams.get('error_description') || hashP.get('error_description');
              if (errDesc) {
                setAuthCallbackError(errDesc.replace(/\+/g, ' '));
                return;
              }
              const code = parsed.searchParams.get('code');
              if (code) {
                const { error: exErr } = await supabaseRef.current.auth.exchangeCodeForSession(code);
                if (exErr) setAuthCallbackError(exErr.message);
                return;
              }
              const accessToken = hashP.get('access_token');
              const refreshToken = hashP.get('refresh_token');
              if (accessToken && refreshToken) {
                await supabaseRef.current.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
              }
            } catch (err) {
              console.warn('Native auth callback error:', err.message);
            }
          };

          window.__melodyHandleNativeAuthCallback = handleNativeAuthUrl;
          try {
            const pendingUrl = window.MelodyAndroidMedia?.consumePendingAuthCallback?.();
            if (pendingUrl) {
              await handleNativeAuthUrl(pendingUrl);
            }
          } catch (e) {}

          const { data: sessionData } = await client.auth.getSession();
          if (!mounted) return;
          setSession(sessionData?.session || null);
          setUser(sessionData?.session?.user || null);

          // Clean PKCE ?code=... or #access_token=... after session is restored
          if (
            window.location.search.includes('code=') ||
            window.location.hash.includes('access_token=')
          ) {
            window.history.replaceState({}, document.title, window.location.pathname);
          }

          const { data: subData } = client.auth.onAuthStateChange((event, nextSession) => {
            setSession(nextSession || null);
            setUser(nextSession?.user || null);
            if (event === 'PASSWORD_RECOVERY') {
              setPasswordRecoveryPending(true);
              setAuthCallbackError('');
            }
            if (event === 'SIGNED_IN') {
              setAuthCallbackError('');
              if (
                window.location.search.includes('code=') ||
                window.location.hash.includes('access_token=')
              ) {
                window.history.replaceState({}, document.title, window.location.pathname);
              }
            }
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
    if (!supabaseRef.current || !configRef.current.url) {
      return { success: false, error: 'Supabase login is not configured yet.' };
    }

    // Preflight check so users are never redirected to a raw JSON "Unsupported provider" error page
    try {
      const settingsRes = await fetch(`${configRef.current.url}/auth/v1/settings`, {
        headers: { apikey: configRef.current.anonKey },
      });
      const settings = await settingsRes.json();
      const isGoogleOn = Boolean(settings?.external?.google);
      setGoogleEnabled(isGoogleOn);
      if (!isGoogleOn) {
        return {
          success: false,
          error: 'Google Login is disabled in Supabase. Enable it in Authentication -> Providers -> Google (or use Email Login).',
        };
      }
    } catch (e) {}

    const isNativeAndroid = Boolean(window.MelodyAndroidMedia?.openExternalAuth);
    const { data, error } = await supabaseRef.current.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: isNativeAndroid ? 'com.melodysphere.app://auth-callback' : window.location.origin,
        skipBrowserRedirect: isNativeAndroid,
        queryParams: {
          access_type: 'offline',
          prompt: 'select_account',
        },
      },
    });
    if (error) return { success: false, error: error.message };
    if (isNativeAndroid && data?.url) {
      window.MelodyAndroidMedia.openExternalAuth(data.url);
    }
    return { success: true };
  }, []);

  const signOut = useCallback(async () => {
    if (supabaseRef.current) {
      await supabaseRef.current.auth.signOut();
    }
    setUser(null);
    setSession(null);
    setPasswordRecoveryPending(false);
  }, []);

  const sendPasswordReset = useCallback(async (email) => {
    if (!supabaseRef.current) {
      return { success: false, error: 'Supabase login is not configured yet.' };
    }
    const { error } = await supabaseRef.current.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin,
    });
    if (error) return { success: false, error: error.message };
    return { success: true };
  }, []);

  const updateUserPassword = useCallback(async (newPassword) => {
    if (!supabaseRef.current) {
      return { success: false, error: 'Supabase login is not configured yet.' };
    }
    const { data, error } = await supabaseRef.current.auth.updateUser({ password: newPassword });
    if (error) return { success: false, error: error.message };
    setPasswordRecoveryPending(false);
    return { success: true, user: data?.user };
  }, []);

  const clearPasswordRecovery = useCallback(() => {
    setPasswordRecoveryPending(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        authEnabled,
        cloudDbEnabled,
        googleEnabled,
        authReady,
        authCallbackError,
        passwordRecoveryPending,
        user,
        session,
        accessToken: session?.access_token || '',
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        signOut,
        sendPasswordReset,
        updateUserPassword,
        clearPasswordRecovery,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
