import React from 'react';
import { useUI } from '../../context/UIContext';

export default function PrivacyModal() {
  const { activeModal, closeModal } = useUI();

  if (activeModal !== 'privacy') return null;

  return (
    <div
      id="privacyModal"
      className="modal-overlay"
      style={{ display: 'flex' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div className="modal-card privacy-modal-card" style={{ maxWidth: '620px' }}>
        <div className="modal-header">
          <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fas fa-shield-alt" style={{ color: 'var(--neon-cyan)' }}></i>
            Privacy Policy & Terms
          </h3>
          <i className="fas fa-times close-modal" onClick={closeModal} title="Close"></i>
        </div>

        <div className="modal-body privacy-modal-body" style={{ maxHeight: '72vh', overflowY: 'auto', padding: '20px' }}>
          <div className="privacy-section">
            <h4><i className="fas fa-music"></i> About MelodySphere</h4>
            <p>
              MelodySphere is a free, ad-free music discovery and streaming companion built for searching songs,
              exploring charts, viewing synced lyrics, and organizing personal playlists across devices.
            </p>
          </div>

          <div className="privacy-section">
            <h4><i className="fas fa-user-lock"></i> Account, Google Sign-In & Data Stored</h4>
            <p>
              You can use MelodySphere anytime in <strong>Guest Mode</strong> without signing up. If you choose to sign in
              via Email or <strong>Continue with Google</strong> (powered by Supabase Auth):
            </p>
            <ul>
              <li>We receive only your basic profile information (email address, display name, and profile avatar).</li>
              <li>Your liked tracks, albums, custom playlists, listening history, equalizer preset, and recent searches are stored securely in our Supabase database solely to sync your library across your phone and laptop.</li>
              <li>We never sell, rent, or share your personal data with third-party advertisers.</li>
            </ul>
          </div>

          <div className="privacy-section">
            <h4><i className="fas fa-microphone"></i> Microphone & Offline Storage</h4>
            <ul>
              <li><strong>Microphone Access:</strong> Used only when you tap the mic button for voice search or song identification. Audio snippets are processed transiently and are never permanently stored on our servers.</li>
              <li><strong>Local & Offline Storage:</strong> When you use Guest Mode or tap &ldquo;Save Offline&rdquo;, audio files and preferences stay stored locally inside your browser&rsquo;s <code>CacheStorage</code> and <code>localStorage</code>.</li>
            </ul>
          </div>

          <div className="privacy-section">
            <h4><i className="fas fa-file-contract"></i> Terms of Use</h4>
            <p>
              Music metadata, artwork, lyrics, and audio previews/streams are retrieved dynamically from public third-party
              endpoints for personal, non-commercial listening. You may sign out or clear your history and offline tracks
              at any time from within the app.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
