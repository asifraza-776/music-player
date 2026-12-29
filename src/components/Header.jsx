import React, { useState, useEffect, useRef } from 'react';
import { useUI, APP_THEMES } from '../context/UIContext';
import { useAuth } from '../context/AuthContext';
import NetworkMeter from './NetworkMeter';

export default function Header() {
  const { currentView, setCurrentView, openModal, theme, setTheme, showToast } = useUI();
  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      window.navigator?.standalone === true ||
      Boolean(window.Capacitor?.isNativePlatform?.()));
  const { user, authEnabled } = useAuth();
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeWrapRef = useRef(null);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const closeOnOutside = (e) => {
      if (themeWrapRef.current && !themeWrapRef.current.contains(e.target)) {
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', closeOnOutside);
    return () => document.removeEventListener('mousedown', closeOnOutside);
  }, [themeMenuOpen]);

  const userName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || '';

  return (
    <div className="navbar">
      <div className="container navbar-container">
        <div className="header-content">
          <div className="logo-row">
            <div className="logo" onClick={() => setCurrentView('explore')} style={{ cursor: 'pointer' }}>
              <i className="fas fa-music"></i> Melody
              <span style={{ background: 'linear-gradient(135deg, #ffe6f0, #ffb6c1)', WebkitBackgroundClip: 'text' }}>
                Sphere
              </span>
            </div>
            <div className="header-actions-group">
              <NetworkMeter />
              {!isStandalone && (
                <button
                  id="pwaInstallBtn"
                  type="button"
                  className="pwa-header-btn"
                  onClick={() => openModal('install')}
                  title="Install App (APK / PWA)"
                >
                  <i className="fas fa-download"></i> <span className="pwa-btn-text pwa-install-label">Install</span>
                </button>
              )}
              <div className="theme-picker-wrap" ref={themeWrapRef}>
                <button
                  id="headerThemeBtn"
                  type="button"
                  className="pwa-header-btn header-theme-btn"
                  onClick={() => setThemeMenuOpen((p) => !p)}
                  title="Change App Theme"
                >
                  <i className="fas fa-palette"></i>
                  <span className="pwa-btn-text pwa-theme-label">Theme</span>
                </button>
                {themeMenuOpen && (
                  <div className="theme-popover" id="themePopover">
                    {APP_THEMES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className={`theme-option-btn ${theme === t.id ? 'active' : ''}`}
                        onClick={() => {
                          setTheme(t.id);
                          setThemeMenuOpen(false);
                          showToast?.(`Theme: ${t.label}`, '', 'info');
                        }}
                      >
                        <span
                          className="theme-swatch-dot"
                          style={{ background: `linear-gradient(135deg, ${t.swatch}, ${t.secondary})` }}
                        ></span>
                        <span>{t.label}</span>
                        {theme === t.id && <i className="fas fa-check" style={{ marginLeft: 'auto', color: 'var(--neon-cyan)' }}></i>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                id="headerAuthBtn"
                className={`pwa-header-btn header-auth-btn ${user ? 'signed-in' : ''}`}
                onClick={() => openModal('auth')}
                title={user ? `Synced as ${user.email}` : authEnabled ? 'Login to sync across devices' : 'Guest Mode / Cloud Sync'}
              >
                <i className={`fas ${user ? 'fa-user-check' : 'fa-cloud'}`}></i>
                <span className="pwa-btn-text header-auth-name">{user ? userName : 'Sync'}</span>
              </button>
            </div>
          </div>
          <div className="nav-links">
            <button
              className={`nav-btn ${currentView === 'explore' ? 'active' : ''}`}
              data-view="explore"
              onClick={() => setCurrentView('explore')}
            >
              <i className="fas fa-compass"></i> <span>Explore</span>
            </button>
            <button
              className={`nav-btn ${currentView === 'search' ? 'active' : ''}`}
              data-view="search"
              onClick={() => setCurrentView('search')}
            >
              <i className="fas fa-search"></i> <span>Search</span>
            </button>
            <button
              className={`nav-btn ${currentView === 'charts' ? 'active' : ''}`}
              data-view="charts"
              onClick={() => setCurrentView('charts')}
            >
              <i className="fas fa-chart-line"></i> <span>Charts</span>
            </button>
            <button
              className={`nav-btn ${currentView === 'library' ? 'active' : ''}`}
              data-view="library"
              onClick={() => setCurrentView('library')}
            >
              <i className="fas fa-heart nav-heart-icon" style={{ color: '#ff2e63' }}></i>{' '}
              <span className="nav-text-desktop">Liked &amp; Library</span>
              <span className="nav-text-mobile">Library</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
