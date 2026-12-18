import React, { useEffect } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { UIProvider, useUI } from './context/UIContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LibraryProvider } from './context/LibraryContext';
import { PlayerProvider } from './context/PlayerContext';
import Header from './components/Header';
import SearchView from './components/Search/SearchView';
import ExploreView from './components/Explore/ExploreView';
import ChartsView from './components/Charts/ChartsView';
import LibraryView from './components/Library/LibraryView';
import MusicPlayer from './components/Player/MusicPlayer';
import CollectionModal from './components/Modals/CollectionModal';
import LyricsModal from './components/Modals/LyricsModal';
import SleepTimerModal from './components/Modals/SleepTimerModal';
import NowPlayingModal from './components/Modals/NowPlayingModal';
import QueueModal from './components/Modals/QueueModal';
import AuthModal from './components/Modals/AuthModal';
import PrivacyModal from './components/Modals/PrivacyModal';
import ReportModal from './components/Modals/ReportModal';
import InstallModal from './components/Modals/InstallModal';
import WrappedModal from './components/Modals/WrappedModal';
import { CreatePlaylistModal, AddToPlaylistModal } from './components/Modals/PlaylistModals';
import ToastContainer from './components/ToastContainer';

function MainContent() {
  const { currentView, openModal, showToast } = useUI();
  const { passwordRecoveryPending } = useAuth();

  useEffect(() => {
    if (passwordRecoveryPending) {
      openModal('auth');
    }
  }, [passwordRecoveryPending, openModal]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shareId = params.get('share');
    if (shareId) {
      fetch(`/api/playlists/share/${encodeURIComponent(shareId)}`)
        .then((r) => r.json())
        .then((data) => {
          if (data.success && data.playlist) {
            const pl = data.playlist;
            openModal('collection', {
              type: 'shared',
              id: pl.id,
              shareId: pl.shareId,
              title: pl.name,
              description: pl.description,
              ownerName: pl.ownerName,
              image: pl.image,
              tracks: pl.tracks || [],
            });
          } else {
            showToast('Shared playlist unavailable', data.error || 'Link may have expired', 'warning');
          }
        })
        .catch(() => {})
        .finally(() => {
          window.history.replaceState({}, document.title, window.location.pathname + (window.location.hash || '#explore'));
        });
    } else if (window.location.hash === '#privacy' || params.get('privacy') === '1') {
      openModal('privacy');
    }
  }, [openModal, showToast]);

  return (
    <>
      <Header />
      <div className="container">
        <div className="hero">
          <h1>
            <i className="fas fa-headphones"></i> Discover Amazing Music
          </h1>
          <p>Search for artists, explore top tracks, albums, playlists, and enjoy ad-free music</p>
        </div>

        {currentView === 'search' && <SearchView />}
        {currentView === 'explore' && <ExploreView />}
        {currentView === 'charts' && <ChartsView />}
        {currentView === 'library' && <LibraryView />}
      </div>

      <div className="footer">
        <p>
          <i className="fas fa-heart" style={{ color: 'var(--neon-pink)' }}></i> MelodySphere | Pure Ad-Free Music Discovery | Free Song Download
        </p>
        <div className="footer-links">
          <button type="button" id="footerPrivacyBtn" className="footer-link-btn" onClick={() => openModal('privacy')}>
            <i className="fas fa-shield-alt"></i> Privacy Policy & Terms
          </button>
          <button type="button" id="footerReportBtn" className="footer-link-btn" onClick={() => openModal('report')}>
            <i className="fas fa-flag"></i> Report a Problem
          </button>
        </div>
      </div>

      {/* Global Modals */}
      <CollectionModal />
      <LyricsModal />
      <SleepTimerModal />
      <NowPlayingModal />
      <QueueModal />
      <AuthModal />
      <PrivacyModal />
      <ReportModal />
      <InstallModal />
      <WrappedModal />
      <CreatePlaylistModal />
      <AddToPlaylistModal />

      {/* Toast Notifications */}
      <ToastContainer />

      {/* Sticky Bottom Audio Player */}
      <MusicPlayer />
    </>
  );
}

export default function App() {
  const isRemoteHost =
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';

  return (
    <UIProvider>
      <AuthProvider>
        <LibraryProvider>
          <PlayerProvider>
            <MainContent />
            {isRemoteHost && <Analytics />}
          </PlayerProvider>
        </LibraryProvider>
      </AuthProvider>
    </UIProvider>
  );
}
