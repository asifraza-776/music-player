import React, { useState, useEffect } from 'react';
import { usePlayer } from '../../context/PlayerContext';
import { useLibrary } from '../../context/LibraryContext';
import { useUI } from '../../context/UIContext';

function formatTime(seconds) {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export default function MusicPlayer() {
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    volume,
    isMuted,
    isShuffle,
    repeatMode,
    isPlayerVisible,
    isLoading,
    ambientGlow,
    sleepTimer,
    is8DAudio,
    togglePlay,
    playNext,
    playPrevious,
    seek,
    changeVolume,
    toggleMute,
    toggleShuffle,
    toggleRepeat,
    closePlayer,
  } = usePlayer();

  const { isTrackLiked, toggleTrackLike } = useLibrary();
  const { openModal, showToast } = useUI();

  const [isDragging, setIsDragging] = useState(false);
  const [dragProgress, setDragProgress] = useState(0);
  const [imgError, setImgError] = useState(false);
  const [showExpandHint, setShowExpandHint] = useState(false);
  const draggingRef = React.useRef(false);
  const touchSwipeRef = React.useRef(null);
  const touchMovedRef = React.useRef(false);
  const lastWindowScrollAtRef = React.useRef(0);

  useEffect(() => {
    const onScroll = () => {
      lastWindowScrollAtRef.current = Date.now();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setImgError(false);
  }, [currentTrack?.image]);

  useEffect(() => {
    if (!isPlayerVisible || !currentTrack) return;
    try {
      if (localStorage.getItem('ms_player_expand_hint_seen') === '1') return;
    } catch {
      return;
    }
    setShowExpandHint(true);
    const timer = setTimeout(() => {
      setShowExpandHint(false);
      try {
        localStorage.setItem('ms_player_expand_hint_seen', '1');
      } catch {}
    }, 6000);
    return () => clearTimeout(timer);
  }, [isPlayerVisible, currentTrack?.track]);

  const openNowPlayingWithDismiss = (fromTouchClick = false) => {
    if (!currentTrack) return;
    if (touchMovedRef.current || Date.now() - lastWindowScrollAtRef.current < 320) {
      touchMovedRef.current = false;
      return;
    }
    if (showExpandHint) {
      setShowExpandHint(false);
      try {
        localStorage.setItem('ms_player_expand_hint_seen', '1');
      } catch {}
    }
    openModal('nowPlaying');
  };

  const liked = currentTrack?.track ? isTrackLiked(currentTrack.track, currentTrack.artist || '') : false;
  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const displayProgress = isDragging ? dragProgress : progressPercent;

  const commitSeek = (val) => {
    draggingRef.current = false;
    setIsDragging(false);
    seek(val);
  };

  const downloadUrl = currentTrack?.track
    ? `/api/saavn/download?title=${encodeURIComponent(currentTrack.track)}&artist=${encodeURIComponent(currentTrack.artist || '')}${currentTrack?.streamUrl ? `&url=${encodeURIComponent(currentTrack.streamUrl)}` : ''}`
    : '#';

  const handleShuffleToggle = () => {
    toggleShuffle();
    if (showToast) {
      if (!isShuffle) showToast('Shuffle ON', '', 'info');
      else showToast('Shuffle OFF', '', 'info');
    }
  };

  const handleRepeatToggle = () => {
    toggleRepeat();
    if (showToast) {
      if (repeatMode === 'off') showToast('Repeat: All tracks', '', 'info');
      else if (repeatMode === 'all') showToast('Repeat: Current song', '', 'info');
      else showToast('Repeat OFF', '', 'info');
    }
  };

  const handlePlayerTouchStart = (e) => {
    const tag = (e.target?.tagName || '').toLowerCase();
    touchMovedRef.current = false;
    if (tag === 'input' || e.touches.length !== 1) {
      touchSwipeRef.current = null;
      return;
    }
    // Ignore touch starts that happen right as the user was scrolling the main page
    if (Date.now() - lastWindowScrollAtRef.current < 260) {
      touchSwipeRef.current = null;
      touchMovedRef.current = true;
      return;
    }
    touchSwipeRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      startedOnAction: Boolean(e.target?.closest?.('.player-quick-actions, .player-actions-cluster, button, a, input')),
    };
  };

  const handlePlayerTouchMove = (e) => {
    if (!touchSwipeRef.current || e.touches.length !== 1) return;
    const dx = Math.abs(e.touches[0].clientX - touchSwipeRef.current.x);
    const dy = Math.abs(e.touches[0].clientY - touchSwipeRef.current.y);
    if (dx > 8 || dy > 8) {
      touchMovedRef.current = true;
    }
  };

  const handlePlayerTouchEnd = (e) => {
    if (!touchSwipeRef.current || !e.changedTouches.length) return;
    const startMeta = touchSwipeRef.current;
    const dx = e.changedTouches[0].clientX - startMeta.x;
    const dy = e.changedTouches[0].clientY - startMeta.y;
    touchSwipeRef.current = null;
    if (startMeta.startedOnAction || Date.now() - lastWindowScrollAtRef.current < 260) return;

    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      if (dx < 0) {
        playNext(false);
      } else {
        playPrevious();
      }
    } else if (dy < -95 && Math.abs(dy) > Math.abs(dx) * 1.8 && currentTrack) {
      touchMovedRef.current = false;
      openNowPlayingWithDismiss();
    }
  };

  return (
    <div
      id="playerContainer"
      onTouchStart={handlePlayerTouchStart}
      onTouchMove={handlePlayerTouchMove}
      onTouchEnd={handlePlayerTouchEnd}
      style={{
        display: isPlayerVisible ? 'block' : 'none',
        boxShadow: isPlayerVisible
          ? (ambientGlow ? `0 -10px 45px ${ambientGlow}` : '0 -8px 40px rgba(0, 0, 0, 0.8), 0 -1px 0 rgba(0, 242, 254, 0.06)')
          : 'none',
      }}
    >
      {showExpandHint && currentTrack && (
        <button
          type="button"
          className="player-expand-hint-bubble"
          onClick={openNowPlayingWithDismiss}
        >
          <i className="fas fa-arrow-up"></i>
          <span>Tap cover or swipe up for Full Player</span>
        </button>
      )}
      <div className="player-content">
        {/* Full Width Progress Bar Row */}
        <div className="player-progress-wrap" id="mobileProgressRow">
          <span id="currentTime">
            {formatTime(isDragging ? (dragProgress / 100) * (duration || 0) : currentTime)}
          </span>
          <input
            type="range"
            id="progressBar"
            className="custom-slider"
            value={displayProgress || 0}
            min="0"
            max="100"
            step="0.1"
            style={{
              background: `linear-gradient(to right, var(--neon-cyan) 0%, var(--neon-cyan) ${displayProgress}%, rgba(255, 255, 255, 0.2) ${displayProgress}%, rgba(255, 255, 255, 0.2) 100%)`,
            }}
            onMouseDown={() => {
              draggingRef.current = true;
              setIsDragging(true);
            }}
            onTouchStart={() => {
              draggingRef.current = true;
              setIsDragging(true);
            }}
            onChange={(e) => {
              const val = parseFloat(e.target.value);
              setDragProgress(val);
              if (!draggingRef.current) {
                seek(val);
              }
            }}
            onMouseUp={(e) => commitSeek(parseFloat(e.target.value))}
            onTouchEnd={(e) => commitSeek(parseFloat(e.target.value))}
            onBlur={() => {
              if (draggingRef.current) {
                commitSeek(dragProgress);
              }
            }}
          />
          <span id="totalTime">{formatTime(duration)}</span>
        </div>

        {/* Single Line Controls Row */}
        <div className="player-main-row">
          <div className="now-playing">
            <div
              className="now-playing-icon"
              id="nowPlayingIconWrap"
              onClick={openNowPlayingWithDismiss}
              title="Tap to open Full Player & Artwork"
              style={{ cursor: currentTrack ? 'pointer' : 'default' }}
            >
              <img
                id="playerThumbnail"
                src={currentTrack?.image || ''}
                alt={currentTrack?.track || 'Now Playing'}
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: '8px',
                  objectFit: 'cover',
                  display: currentTrack?.image && !imgError ? 'block' : 'none',
                }}
                onError={() => setImgError(true)}
              />
              <i
                className="fas fa-music"
                id="playerDefaultIcon"
                style={{ display: currentTrack?.image && !imgError ? 'none' : 'block' }}
              ></i>
              {currentTrack && (
                <>
                  <span className="now-playing-expand-badge" aria-hidden="true">
                    <i className="fas fa-chevron-up"></i>
                  </span>
                  <span className="now-playing-hover-scrim" aria-hidden="true">
                    <i className="fas fa-expand-alt"></i>
                  </span>
                </>
              )}
            </div>
            <div
              className="now-playing-info"
              onClick={openNowPlayingWithDismiss}
              title="Tap to open Full Player"
              style={{ cursor: currentTrack ? 'pointer' : 'default' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <div id="playerTitle" className="now-playing-title" title={currentTrack?.track || 'Song Title'}>
                  {currentTrack?.track || 'Song Title'}
                </div>
                {is8DAudio && <span className="player-8d-mini-tag">8D</span>}
                <div className={`equalizer-waves ${isPlaying ? '' : 'paused'}`} id="equalizerWave">
                  <span></span>
                  <span></span>
                  <span></span>
                  <span></span>
                </div>
              </div>
              <div id="playerArtist" className="now-playing-artist" title={currentTrack?.artist || 'Artist Name'}>
                {currentTrack?.artist || 'Artist Name'}
              </div>
            </div>
            <div className="player-quick-actions" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: '4px', flexShrink: 0 }}>
              <i
                className={liked ? 'fas fa-heart' : 'far fa-heart'}
                id="playerLikeBtn"
                onClick={() => currentTrack && toggleTrackLike(currentTrack.track, currentTrack.artist, currentTrack.image)}
                style={{
                  cursor: 'pointer',
                  color: liked ? 'var(--neon-pink)' : 'var(--text-muted)',
                  fontSize: '16px',
                  transition: 'all 0.2s',
                }}
                title={liked ? 'Unlike Song' : 'Like Song'}
              ></i>
              <i
                className="fas fa-plus"
                id="playerAddToPlBtn"
                onClick={() => currentTrack && openModal('addToPl', currentTrack)}
                style={{ cursor: 'pointer', color: 'var(--text-muted)', fontSize: '14px', transition: 'all 0.2s' }}
                title="Add to Playlist"
              ></i>
              <i
                className="fas fa-times close-player close-player-mobile"
                id="closePlayerMobile"
                onClick={closePlayer}
                title="Close Player"
              ></i>
            </div>
          </div>

          <div className="player-actions-cluster">
            <div className="player-left-tools">
              <button
                className="player-action-btn"
                id="queueBtn"
                onClick={() => openModal('queue')}
                title="Play Queue"
              >
                <i className="fas fa-list-ol"></i>
              </button>
              <a
                id="downloadBtn"
                href={downloadUrl}
                download={currentTrack?.track ? `${currentTrack.track}.mp3` : ''}
                className="player-action-btn download-glow-btn"
                title="Download Song (.mp3)"
                style={{ display: currentTrack ? 'inline-flex' : 'none' }}
                onClick={() => {
                  if (currentTrack?.track && showToast) {
                    showToast('Downloading song...', currentTrack.track, 'info');
                  }
                }}
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" color="currentColor" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M2.99969 17.0002C2.99969 17.9302 2.99969 18.3952 3.10192 18.7767C3.37932 19.8119 4.18796 20.6206 5.22324 20.898C5.60474 21.0002 6.06972 21.0002 6.99969 21.0002L16.9997 21.0002C17.9297 21.0002 18.3947 21.0002 18.7762 20.898C19.8114 20.6206 20.6201 19.8119 20.8975 18.7767C20.9997 18.3952 20.9997 17.9302 20.9997 17.0002" />
                  <path d="M16.4998 11.5002C16.4998 11.5002 13.1856 16.0002 11.9997 16.0002C10.8139 16.0002 7.49976 11.5002 7.49976 11.5002M11.9997 15.0002V3.00016" />
                </svg>
              </a>
            </div>

            <div className="player-buttons">
              <i
                className={`fas fa-random ctrl-sub-btn ${isShuffle ? 'active' : ''}`}
                id="shuffleBtn"
                onClick={handleShuffleToggle}
                aria-pressed={isShuffle}
                title={isShuffle ? 'Shuffle On (S)' : 'Shuffle Off (S)'}
              ></i>
              <i
                className="fas fa-step-backward ctrl-btn"
                id="prevBtn"
                onClick={playPrevious}
                title="Previous (Shift+Left)"
              ></i>
              <i
                className={`fas ${isLoading ? 'fa-spinner fa-spin' : isPlaying ? 'fa-pause' : 'fa-play'} main-play-btn`}
                id="playPauseBtn"
                onClick={togglePlay}
                title={isLoading ? 'Loading... (tap to cancel)' : 'Play/Pause (Space)'}
              ></i>
              <i
                className="fas fa-step-forward ctrl-btn"
                id="nextBtn"
                onClick={() => playNext(false)}
                title="Next (Shift+Right)"
              ></i>
              <div
                className={`repeat-wrapper ${repeatMode !== 'off' ? 'active' : ''} ${repeatMode === 'one' ? 'repeat-one' : ''}`}
                id="repeatWrap"
                onClick={handleRepeatToggle}
                aria-pressed={repeatMode !== 'off'}
                title={repeatMode === 'off' ? 'Repeat Off (R)' : repeatMode === 'all' ? 'Repeat: All (R)' : 'Repeat: One (R)'}
              >
                <i className={`fas fa-redo ctrl-sub-btn ${repeatMode !== 'off' ? 'active' : ''}`} id="repeatBtn"></i>
                <span className="repeat-badge" id="repeatBadge" style={{ display: repeatMode === 'one' ? 'flex' : 'none' }}>
                  1
                </span>
              </div>
            </div>

            <div className="player-right">
              <button
                className="player-action-btn lyrics-glow-btn player-lyrics-pill-btn"
                id="lyricsBtn"
                onClick={() => currentTrack && openModal('lyrics', currentTrack)}
                title="Lyrics • Party Mode & Quote Card"
                aria-label="Lyrics, Party Mode and Quote Card"
              >
                <svg
                  className="lyrics-mic-svg"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="6" y="2.5" width="5.5" height="10" rx="2.75" />
                  <path d="M3.5 9.5a5.25 5.25 0 0 0 10.5 0" />
                  <path d="M8.75 14.75V20.5" />
                  <path d="M5.75 20.5h6" />
                  <path d="M16.5 5.5h4.5" />
                  <path d="M16.5 10h3.5" />
                  <path d="M16.5 14.5h4.5" />
                </svg>
                <span className="lyrics-btn-label">Lyrics</span>
                {currentTrack && <span className="lyrics-sparkle-dot" aria-hidden="true"></span>}
              </button>
              <button
                className={`player-action-btn sleep-glow-btn ${sleepTimer ? 'active' : ''}`}
                id="sleepTimerBtn"
                onClick={() => openModal('sleep')}
                title="Sleep Timer"
              >
                <i className="fas fa-moon"></i>
                <span className="sleep-active-dot" id="sleepActiveDot" style={{ display: sleepTimer ? 'block' : 'none' }}></span>
              </button>
              <div className="volume-control-wrap">
                <i
                  className={`fas ${isMuted || volume === 0 ? 'fa-volume-mute' : volume < 50 ? 'fa-volume-down' : 'fa-volume-up'}`}
                  id="volumeIcon"
                  onClick={toggleMute}
                  title="Mute/Unmute (M)"
                ></i>
                <input
                  type="range"
                  id="volumeBar"
                  className="custom-slider"
                  min="0"
                  max="100"
                  value={isMuted ? 0 : volume}
                  onChange={(e) => changeVolume(parseFloat(e.target.value))}
                  style={{
                    background: `linear-gradient(to right, var(--neon-cyan) 0%, var(--neon-cyan) ${isMuted ? 0 : volume}%, rgba(255, 255, 255, 0.2) ${isMuted ? 0 : volume}%, rgba(255, 255, 255, 0.2) 100%)`,
                  }}
                />
              </div>
              <div
                className="close-player close-player-desktop"
                id="closePlayerDesktop"
                onClick={closePlayer}
                title="Close Player"
              >
                <i className="fas fa-times"></i>
              </div>
            </div>
          </div>
        </div>

        {/* In-viewport 2x2 YouTube Player iframe container (avoids offscreen iframe throttling in Chrome) */}
        <div id="yt-player-wrapper" style={{ position: 'fixed', bottom: '0px', right: '0px', width: '2px', height: '2px', opacity: 0.01, overflow: 'hidden', pointerEvents: 'none', zIndex: -1 }}>
          <div id="youtubePlayer"></div>
        </div>
      </div>
    </div>
  );
}
