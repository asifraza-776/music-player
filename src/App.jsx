import React, { useEffect } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { UIProvider, useUI } from './context/UIContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LibraryProvider, userApiFetch } from './context/LibraryContext';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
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
import ShareModal from './components/Modals/ShareModal';
import { CreatePlaylistModal, AddToPlaylistModal } from './components/Modals/PlaylistModals';
import ToastContainer from './components/ToastContainer';

function MainContent() {
  const { currentView, openModal, showToast } = useUI();
  const { passwordRecoveryPending, authReady, accessToken } = useAuth();
  const { playMusic } = usePlayer();

  useEffect(() => {
    if (passwordRecoveryPending) {
      openModal('auth');
    }
  }, [passwordRecoveryPending, openModal]);

  // Track app/website visits & active time spent per user
  useEffect(() => {
    if (!authReady) return;
    let lastTick = Date.now();

    const sendActivity = (payload, useKeepalive = false) => {
      userApiFetch(
        '/api/user/activity',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          keepalive: useKeepalive,
        },
        accessToken
      ).catch(() => {});
    };

    try {
      const visitKey = 'melodysphere_visit_logged';
      if (!sessionStorage.getItem(visitKey)) {
        sessionStorage.setItem(visitKey, '1');
        sendActivity({ isVisit: true });
      }
    } catch (e) {
      sendActivity({ isVisit: true });
    }

    const flushElapsed = (useKeepalive = false) => {
      const now = Date.now();
      const delta = Math.floor((now - lastTick) / 1000);
      lastTick = now;
      if (delta >= 5) {
        sendActivity({ deltaSeconds: Math.min(300, delta) }, useKeepalive);
      }
    };

    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        flushElapsed(false);
      } else {
        lastTick = Date.now();
      }
    }, 30000);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushElapsed(true);
      } else {
        lastTick = Date.now();
      }
    };

    const handlePageHide = () => flushElapsed(true);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [authReady, accessToken]);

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
    } else if (params.get('notify_type')) {
      const nType = params.get('notify_type');
      const nId = params.get('notify_id') || '';
      const nTitle = params.get('notify_title') || '';
      const nArtist = params.get('notify_artist') || '';
      const nImg = params.get('notify_img') || '';

      if (nType === 'album' || nType === 'playlist') {
        openModal('collection', {
          type: nType,
          id: nId,
          title: nTitle,
          artist: nArtist || (nType === 'album' ? 'Various Artists' : 'Curated Playlist'),
          image: nImg,
        });
      } else if (nType === 'song' && nTitle) {
        playMusic(nTitle, nArtist || 'Trending Artist', nImg, [{ id: nId, track: nTitle, artist: nArtist || 'Trending Artist', image: nImg }], 0);
      }
      window.history.replaceState({}, document.title, window.location.pathname + (window.location.hash || '#explore'));
    } else if (window.location.hash === '#privacy' || params.get('privacy') === '1') {
      openModal('privacy');
    }
  }, [openModal, showToast, playMusic]);

  // Listen for Service Worker Web Push notification clicks when tab is already open
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event) => {
      const msg = event?.data;
      if (!msg || msg.type !== 'MELODYSPHERE_NOTIFY_OPEN' || !msg.payload) return;
      const p = msg.payload;
      if (p.targetType === 'album' || p.targetType === 'playlist') {
        openModal('collection', {
          type: p.targetType,
          id: p.targetId || '',
          title: p.targetTitle || '',
          artist: p.targetArtist || (p.targetType === 'album' ? 'Various Artists' : 'Curated Playlist'),
          image: p.image || '',
        });
      } else if (p.targetType === 'song' && p.targetTitle) {
        playMusic(
          p.targetTitle,
          p.targetArtist || 'Trending Artist',
          p.image || '',
          [{ id: p.targetId || '', track: p.targetTitle, artist: p.targetArtist || 'Trending Artist', image: p.image || '' }],
          0
        );
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [openModal, playMusic]);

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

        <section className="about-features-strip" aria-label="MelodySphere Features">
          <div className="about-feature-card">
            <h3><i className="fas fa-bolt"></i> Smart Time-of-Day Mixes</h3>
            <p>Fresh curated mixes across Bollywood, Punjabi, Bhojpuri, Bengali, Drama OSTs, and Instagram trending tracks.</p>
          </div>
          <div className="about-feature-card">
            <h3><i className="fas fa-sliders-h"></i> Slowed + Reverb Equalizer</h3>
            <p>Built-in 5-band equalizer with Bass Boost, Slowed + Reverb, Playback Speed, and live audio visualizer.</p>
          </div>
          <div className="about-feature-card">
            <h3><i className="fas fa-broadcast-tower"></i> 24/7 Live Radio &amp; Lyrics</h3>
            <p>Listen to nonstop FM radio stations, follow synced time-coded lyrics, and use the Sleep Timer.</p>
          </div>
          <div className="about-feature-card">
            <h3><i className="fas fa-cloud-download-alt"></i> Offline Save &amp; Cloud Sync</h3>
            <p>Save playlists and liked tracks in your cloud library and sync effortlessly across mobile and desktop.</p>
          </div>
          <div className="about-feature-card">
            <h3><i className="fas fa-bolt"></i> One-Tap Offline Cache</h3>
            <p>Cache your favorite tracks locally inside the app for smooth offline listening even on slow networks.</p>
          </div>
        </section>

        <section className="faq-seo-strip" aria-label="Frequently Asked Questions about MelodySphere">
          <h2 className="faq-seo-heading"><i className="fas fa-question-circle"></i> About MelodySphere — Quick FAQ</h2>
          <div className="faq-seo-grid">
            <details className="faq-seo-item">
              <summary>What is MelodySphere (melodysphere.online)?</summary>
              <p>MelodySphere is a free, ad-free music streaming web app and PWA where you can stream Bollywood, Punjabi, Bhojpuri, Bengali, and Drama OST songs, explore curated Smart Mixes, and listen to 24/7 live FM radio.</p>
            </details>
            <details className="faq-seo-item">
              <summary>Does MelodySphere include an equalizer, 8D audio, and synced lyrics?</summary>
              <p>Yes. MelodySphere includes a 5-band equalizer with Slowed + Reverb and Bass Boost presets, 360-degree 8D Spatial Audio, time-synced karaoke lyrics, fullscreen Party Mode visuals, and shareable 1080x1350 Lyric Quote Cards.</p>
            </details>
            <details className="faq-seo-item">
              <summary>Can I save songs offline and sync playlists across devices?</summary>
              <p>Yes. You can cache songs inside the app for offline playback on slow networks and sync your liked tracks and custom playlists across mobile and desktop.</p>
            </details>
            <details className="faq-seo-item">
              <summary>Is MelodySphere free on phone and laptop?</summary>
              <p>Yes. MelodySphere works completely free with zero audio ads on desktop browsers, mobile browsers, installable PWAs, and Android.</p>
            </details>
          </div>
        </section>
      </div>

      <div className="footer">
        <p>
          <i className="fas fa-heart" style={{ color: 'var(--neon-pink)' }}></i> MelodySphere | Pure Ad-Free Music Discovery | Offline Cache &amp; Themes
        </p>
        <div className="footer-links">
          <button type="button" id="footerPrivacyBtn" className="footer-link-btn" onClick={() => openModal('privacy')}>
            <i className="fas fa-shield-alt"></i> Privacy Policy & Terms
          </button>
          <button type="button" id="footerReportBtn" className="footer-link-btn" onClick={() => openModal('report')}>
            <i className="fas fa-flag"></i> Report a Problem
          </button>
        </div>
        <div className="footer-ph-wrap">
          <a
            id="footerProductHuntBadge"
            href="https://www.producthunt.com/products/melodysphere?launch=melodysphere"
            target="_blank"
            rel="noopener noreferrer"
            className="ph-footer-badge"
            title="MelodySphere on Product Hunt"
          >
            <span className="ph-badge-p">P</span>
            <span className="ph-badge-text">
              <small>FEATURED ON</small>
              <strong>Product Hunt</strong>
            </span>
          </a>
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
      <ShareModal />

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
