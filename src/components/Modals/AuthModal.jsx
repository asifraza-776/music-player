import React, { useState } from 'react';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../context/AuthContext';

export default function AuthModal() {
  const { activeModal, closeModal, showToast } = useUI();
  const { authEnabled, cloudDbEnabled, googleEnabled, authCallbackError, user, signInWithEmail, signUpWithEmail, signInWithGoogle, signOut } = useAuth();

  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  if (activeModal !== 'auth') return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      showToast('Enter email & password', '', 'warning');
      return;
    }
    if (password.length < 6) {
      showToast('Password too short', 'Minimum 6 characters required', 'warning');
      return;
    }

    setLoading(true);
    const res =
      mode === 'login'
        ? await signInWithEmail(email.trim(), password)
        : await signUpWithEmail(email.trim(), password, name);
    setLoading(false);

    if (res.success) {
      if (res.needsConfirmation) {
        showToast('Check your email!', 'Verify your email link to finish sign up', 'info');
      } else {
        showToast(mode === 'login' ? 'Signed in!' : 'Account created!', 'Cloud library synced', 'success');
        closeModal();
      }
    } else {
      showToast('Auth Error', res.error || 'Authentication failed', 'error');
    }
  };

  const handleGoogle = async () => {
    setLoading(true);
    const res = await signInWithGoogle();
    setLoading(false);
    if (!res.success) {
      showToast('Google Sign-In failed', res.error || 'Try email login instead', 'error');
    }
  };

  const handleLogout = async () => {
    await signOut();
    showToast('Switched to Guest Mode', 'Signed out cleanly', 'info');
    closeModal();
  };

  const displayName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User';

  return (
    <div
      id="authModal"
      className="modal-overlay"
      style={{ display: 'flex' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div className="modal-card auth-modal-card" style={{ maxWidth: '420px' }}>
        <div className="modal-header">
          <h3 style={{ fontSize: '17px', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fas fa-cloud" style={{ color: 'var(--neon-cyan)' }}></i>
            {user ? 'Cloud Sync Account' : 'Cloud Sync & Login'}
          </h3>
          <i className="fas fa-times close-modal" onClick={closeModal} title="Close"></i>
        </div>

        <div className="modal-body" style={{ padding: '20px' }}>
          {user ? (
            <div className="auth-profile-box">
              <div className="auth-avatar">
                {user.user_metadata?.avatar_url ? (
                  <img src={user.user_metadata.avatar_url} alt={displayName} />
                ) : (
                  <span>{displayName.charAt(0).toUpperCase()}</span>
                )}
              </div>
              <div className="auth-user-name">{displayName}</div>
              <div className="auth-user-email">{user.email}</div>
              <div className="auth-sync-pill">
                <i className="fas fa-check-circle"></i> Phone & Laptop Cloud Sync Active
              </div>
              <button type="button" className="auth-logout-btn" onClick={handleLogout}>
                <i className="fas fa-sign-out-alt"></i> Sign Out (Use Guest Mode)
              </button>
            </div>
          ) : !authEnabled ? (
            <div className="auth-setup-notice">
              <i className="fas fa-user-shield" style={{ fontSize: '36px', color: 'var(--neon-cyan)', marginBottom: '12px' }}></i>
              <h4 style={{ color: '#fff', marginBottom: '8px' }}>Guest Mode Active</h4>
              <p style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
                You can play music, like songs, and create playlists without an account.
                {cloudDbEnabled
                  ? ' Cloud DB is connected for this device.'
                  : ' To enable cross-device Login & Cloud Sync, add SUPABASE_URL, SUPABASE_ANON_KEY & SUPABASE_SERVICE_ROLE_KEY in .env / Vercel.'}
              </p>
            </div>
          ) : (
            <>
              <p className="auth-guest-hint">
                Optional: Sign in to sync your Liked Songs & Playlists across Phone & Laptop (or continue as Guest).
              </p>

              {authCallbackError && (
                <div style={{
                  background: 'rgba(255, 75, 110, 0.14)',
                  border: '1px solid rgba(255, 75, 110, 0.4)',
                  color: '#ff9eb2',
                  fontSize: '12px',
                  borderRadius: '10px',
                  padding: '8px 12px',
                  marginBottom: '12px'
                }}>
                  <i className="fas fa-exclamation-triangle" style={{ marginRight: '6px' }}></i>
                  {authCallbackError}
                </div>
              )}

              <div className="auth-mode-tabs">
                <button
                  type="button"
                  className={`auth-mode-tab ${mode === 'login' ? 'active' : ''}`}
                  onClick={() => setMode('login')}
                >
                  Login
                </button>
                <button
                  type="button"
                  className={`auth-mode-tab ${mode === 'signup' ? 'active' : ''}`}
                  onClick={() => setMode('signup')}
                >
                  Create Account
                </button>
              </div>

              <button type="button" className="auth-google-btn" onClick={handleGoogle} disabled={loading}>
                <i className="fab fa-google"></i> {loading ? 'Connecting...' : 'Continue with Google'}
                {!googleEnabled && (
                  <span style={{ fontSize: '10px', opacity: 0.7, marginLeft: '6px', padding: '2px 6px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)' }}>
                    Setup needed
                  </span>
                )}
              </button>

              <div className="auth-divider">
                <span>OR</span>
              </div>

              <form onSubmit={handleSubmit}>
                {mode === 'signup' && (
                  <div className="modal-input-group">
                    <label className="modal-label">Name (Optional)</label>
                    <input
                      type="text"
                      className="modal-input"
                      placeholder="Your name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                )}
                <div className="modal-input-group">
                  <label className="modal-label">Email</label>
                  <input
                    type="email"
                    className="modal-input"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="modal-input-group">
                  <label className="modal-label">Password</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      className="modal-input"
                      placeholder="Minimum 6 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      style={{ paddingRight: '42px' }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      title={showPassword ? 'Hide password' : 'Show password'}
                      style={{
                        position: 'absolute',
                        right: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'transparent',
                        border: 'none',
                        color: showPassword ? 'var(--neon-cyan)' : 'var(--text-muted)',
                        cursor: 'pointer',
                        padding: '4px 6px',
                        fontSize: '15px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <i className={`fas ${showPassword ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                    </button>
                  </div>
                </div>
                <button type="submit" className="modal-submit-btn" disabled={loading}>
                  <i className={`fas ${loading ? 'fa-spinner fa-spin' : mode === 'login' ? 'fa-sign-in-alt' : 'fa-user-plus'}`}></i>{' '}
                  {loading ? 'Please wait...' : mode === 'login' ? 'Login & Sync' : 'Sign Up & Sync'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
