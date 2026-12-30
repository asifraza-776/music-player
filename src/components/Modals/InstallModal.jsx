import React from 'react';
import { useUI } from '../../context/UIContext';

const APK_DOWNLOAD_URL = 'https://github.com/asifraza-776/music-player/releases/download/apk-latest/MelodySphere.apk';

export default function InstallModal() {
  const { activeModal, closeModal, canInstallPWA, installPWA, showToast, hideInstallPrompt } = useUI();

  if (activeModal !== 'install') return null;

  const isIOS =
    typeof navigator !== 'undefined' &&
    /iPad|iPhone|iPod/.test(navigator.userAgent) &&
    !window.MSStream;

  const handlePwaClick = async () => {
    if (canInstallPWA) {
      await installPWA();
      closeModal();
      return;
    }
    showToast(
      isIOS ? 'iPhone / iPad Install' : 'Browser Menu Install',
      isIOS
        ? 'Tap Share (↑) at bottom -> "Add to Home Screen"'
        : 'Open browser 3-dots menu (⋮) -> Tap "Install app"',
      'info'
    );
  };

  return (
    <div
      id="installModal"
      className="modal-overlay"
      style={{ display: 'flex' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div className="modal-card" style={{ maxWidth: '480px' }}>
        <div className="modal-header">
          <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fas fa-download" style={{ color: 'var(--neon-cyan)' }}></i>
            Install MelodySphere
          </h3>
          <i className="fas fa-times close-modal" onClick={closeModal} title="Close"></i>
        </div>

        <div className="modal-body" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0 }}>
            Choose how you want to install MelodySphere on your device:
          </p>

          {/* Option 1: Android APK */}
          <a
            href={APK_DOWNLOAD_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              showToast('Downloading MelodySphere.apk...', 'Open the file after download to install', 'success');
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              padding: '14px 16px',
              borderRadius: '16px',
              background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.14), rgba(0, 242, 254, 0.1))',
              border: '1.5px solid rgba(16, 185, 129, 0.55)',
              textDecoration: 'none',
              color: '#fff',
              cursor: 'pointer',
              transition: 'transform 0.2s ease',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: 'rgba(16, 185, 129, 0.2)',
                color: '#34d399',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '22px',
                flexShrink: 0,
              }}
            >
              <i className="fab fa-android"></i>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                Download Android App (.apk)
                <span
                  style={{
                    fontSize: '10px',
                    padding: '2px 7px',
                    borderRadius: '999px',
                    background: 'rgba(52, 211, 153, 0.22)',
                    color: '#34d399',
                    fontWeight: 700,
                  }}
                >
                  APK
                </span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' }}>
                Standalone Android APK with MelodySphere icon &amp; auto-synced updates
              </div>
            </div>
            <i className="fas fa-arrow-down" style={{ color: '#34d399', fontSize: '15px' }}></i>
          </a>

          {/* Option 2: Web App (PWA) */}
          <button
            type="button"
            onClick={handlePwaClick}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              padding: '14px 16px',
              borderRadius: '16px',
              background: 'linear-gradient(135deg, rgba(0, 242, 254, 0.12), rgba(168, 85, 247, 0.12))',
              border: '1.5px solid rgba(0, 242, 254, 0.45)',
              color: '#fff',
              textAlign: 'left',
              width: '100%',
              cursor: 'pointer',
              transition: 'transform 0.2s ease',
            }}
          >
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: 'rgba(0, 242, 254, 0.18)',
                color: 'var(--neon-cyan)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0,
              }}
            >
              <i className="fas fa-globe"></i>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                Install Web App (PWA)
                <span
                  style={{
                    fontSize: '10px',
                    padding: '2px 7px',
                    borderRadius: '999px',
                    background: 'rgba(0, 242, 254, 0.18)',
                    color: 'var(--neon-cyan)',
                    fontWeight: 700,
                  }}
                >
                  INSTANT
                </span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' }}>
                {canInstallPWA
                  ? '1-tap instant install on Android, Desktop & Chrome'
                  : isIOS
                  ? 'Tap Share (↑) -> Add to Home Screen on iPhone/iPad'
                  : 'Install via browser menu (⋮ -> Install app) — zero storage'}
              </div>
            </div>
            <i className="fas fa-chevron-right" style={{ color: 'var(--neon-cyan)', fontSize: '14px' }}></i>
          </button>

          <button
            type="button"
            id="hideInstallBtn"
            onClick={hideInstallPrompt}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              fontSize: '12px',
              padding: '6px 4px 2px',
              cursor: 'pointer',
              textAlign: 'center',
              textDecoration: 'underline',
              textUnderlineOffset: '3px',
            }}
          >
            Already installed the app? Hide Install button
          </button>
        </div>
      </div>
    </div>
  );
}
