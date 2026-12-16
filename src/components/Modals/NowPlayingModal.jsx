import React, { useState, useEffect, useRef } from 'react';
import { useUI } from '../../context/UIContext';
import { usePlayer, EQ_PRESETS } from '../../context/PlayerContext';
import { useLibrary } from '../../context/LibraryContext';
import { isTrackOffline, saveTrackOffline, removeOfflineTrack } from '../../utils/offlineCache';

function formatTime(seconds) {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export default function NowPlayingModal() {
  const { activeModal, closeModal, openModal, showToast } = useUI();
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    isShuffle,
    repeatMode,
    ambientGlow,
    sleepTimer,
    eqPreset,
    setEqPreset,
    playbackRate,
    setPlaybackRate,
    playbackSource,
    togglePlay,
    pauseMusic,
    resumeMusic,
    playNext,
    playPrevious,
    seek,
    toggleShuffle,
    toggleRepeat,
    startRadio,
    getVisualizerData,
  } = usePlayer();
  const { isTrackLiked, toggleTrackLike } = useLibrary();

  const [imgError, setImgError] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragProgress, setDragProgress] = useState(0);
  const [showAudioPanel, setShowAudioPanel] = useState(false);
  const [savingOffline, setSavingOffline] = useState(false);
  const [offlineSaved, setOfflineSaved] = useState(false);
  const [mediaMode, setMediaMode] = useState('audio'); // 'audio' | 'video'
  const [resolvedYtId, setResolvedYtId] = useState(null);
  const [loadingVideo, setLoadingVideo] = useState(false);
  const draggingRef = useRef(false);
  const canvasRef = useRef(null);
  const artTouchRef = useRef(null);

  useEffect(() => {
    setImgError(false);
    setMediaMode('audio');
    setResolvedYtId(null);
  }, [currentTrack?.image, currentTrack?.track]);

  useEffect(() => {
    if (activeModal !== 'nowPlaying') {
      setMediaMode('audio');
    }
  }, [activeModal]);

  useEffect(() => {
    const syncOfflineFlag = () => {
      setOfflineSaved(currentTrack?.track ? isTrackOffline(currentTrack.track, currentTrack.artist || '') : false);
    };
    syncOfflineFlag();
    window.addEventListener('melodysphere-offline-updated', syncOfflineFlag);
    return () => window.removeEventListener('melodysphere-offline-updated', syncOfflineFlag);
  }, [currentTrack?.track, currentTrack?.artist]);

  // Live Neon Beat Visualizer
  useEffect(() => {
    if (activeModal !== 'nowPlaying' || !currentTrack) return;
    let rafId = null;

    const drawFrame = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        const bars = 26;
        const levels = getVisualizerData ? getVisualizerData(bars) : new Array(bars).fill(0.12);
        const gap = 4;
        const barW = Math.max(3, Math.floor((w - gap * (bars - 1)) / bars));
        const totalW = bars * barW + (bars - 1) * gap;
        const startX = Math.max(0, Math.floor((w - totalW) / 2));

        const cs = getComputedStyle(document.documentElement);
        const c1 = cs.getPropertyValue('--neon-cyan').trim() || '#00f2fe';
        const c2 = cs.getPropertyValue('--neon-pink').trim() || '#ff0844';
        const grad = ctx.createLinearGradient(0, h, 0, 0);
        grad.addColorStop(0, c1);
        grad.addColorStop(1, c2);
        ctx.fillStyle = grad;

        for (let i = 0; i < bars; i++) {
          const val = isPlaying ? (levels[i] || 0.12) : 0.09;
          const bh = Math.max(3, Math.round(val * (h - 4)));
          const x = startX + i * (barW + gap);
          const y = h - bh;
          ctx.beginPath();
          if (ctx.roundRect) {
            ctx.roundRect(x, y, barW, bh, 3);
          } else {
            ctx.rect(x, y, barW, bh);
          }
          ctx.fill();
        }
      }
      if (isPlaying) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [activeModal, currentTrack, isPlaying, getVisualizerData]);

  if (activeModal !== 'nowPlaying' || !currentTrack) return null;

  const liked = isTrackLiked(currentTrack.track, currentTrack.artist || '');
  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const displayProgress = isDragging ? dragProgress : progressPercent;

  const commitSeek = (val) => {
    draggingRef.current = false;
    setIsDragging(false);
    seek(val);
  };

  const downloadUrl = `/api/saavn/download?title=${encodeURIComponent(currentTrack.track)}&artist=${encodeURIComponent(currentTrack.artist || '')}${currentTrack?.streamUrl ? `&url=${encodeURIComponent(currentTrack.streamUrl)}` : ''}`;

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/?q=${encodeURIComponent(currentTrack.track)}&type=track#search`;
    const shareText = `Listen to "${currentTrack.track}" by ${currentTrack.artist || 'Unknown Artist'} on MelodySphere`;
    try {
      if (navigator.share) {
        await navigator.share({ title: currentTrack.track, text: shareText, url: shareUrl });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareText} - ${shareUrl}`);
        showToast?.('Link copied!', 'Share this song with friends', 'success');
        return;
      }
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
    showToast?.('Share Ready', shareUrl, 'info');
  };

  const handleToggleOffline = async () => {
    if (!currentTrack?.track || savingOffline) return;
    if (offlineSaved) {
      await removeOfflineTrack(currentTrack.track, currentTrack.artist || '');
      showToast?.('Removed from Offline', currentTrack.track, 'info');
      return;
    }
    setSavingOffline(true);
    try {
      const res = await saveTrackOffline(currentTrack);
      if (res.success) {
        showToast?.('Saved for Offline Play!', `${currentTrack.track} cached in device`, 'success');
      } else {
        showToast?.('Offline Save Failed', res.error || 'Could not cache stream', 'error');
      }
    } catch (e) {
      showToast?.('Offline Save Failed', e.message || 'Could not cache stream', 'error');
    } finally {
      setSavingOffline(false);
    }
  };

  const activeVideoId =
    currentTrack.youtubeId ||
    (typeof currentTrack.id === 'string' && currentTrack.id.startsWith('yt_') ? currentTrack.id.slice(3) : null) ||
    resolvedYtId;

  const handleMediaModeSwitch = async (nextMode) => {
    if (nextMode === mediaMode) return;
    if (nextMode === 'audio') {
      setMediaMode('audio');
      resumeMusic?.();
      return;
    }
    if (currentTrack?.isLiveRadio) return;

    let vid = activeVideoId;
    if (!vid) {
      setLoadingVideo(true);
      try {
        const res = await fetch(`/api/yt/search?q=${encodeURIComponent(`${currentTrack.track} ${currentTrack.artist || ''}`)}`);
        const data = await res.json();
        if (data.success && data.videoId) {
          vid = data.videoId;
          setResolvedYtId(vid);
        }
      } catch (e) {}
      setLoadingVideo(false);
    }

    if (!vid) {
      showToast?.('Video unavailable', 'No music video match found for this track', 'warning');
      return;
    }
    pauseMusic?.();
    setMediaMode('video');
  };

  const sourceBadgeLabel =
    playbackSource === 'offline'
      ? 'MelodySphere Offline HD'
      : playbackSource === 'radio' || currentTrack.isLiveRadio
      ? 'MelodySphere Live FM'
      : playbackSource === 'youtube' || mediaMode === 'video'
      ? 'MelodySphere YouTube HD'
      : 'MelodySphere HD 320kbps';

  const speeds = [0.75, 1, 1.25, 1.5];

  return (
    <div
      id="nowPlayingModal"
      className="modal-overlay"
      style={{ display: 'flex' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div
        className="modal-card now-playing-modal-card"
        style={{ '--np-glow': ambientGlow || 'rgba(0, 242, 254, 0.38)' }}
      >
        {currentTrack.image && !imgError && (
          <div
            className="now-playing-ambient-bg"
            style={{ backgroundImage: `url(${currentTrack.image})` }}
            aria-hidden="true"
          />
        )}
        <div className="modal-header now-playing-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fas fa-compact-disc fa-spin" style={{ color: 'var(--neon-cyan)', animationDuration: isPlaying ? '4s' : '0s' }}></i>
            <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#fff' }}>Now Playing</h3>
            {playbackSource === 'offline' && (
              <span className="offline-ready-pill">OFFLINE</span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              className={`queue-mini-btn ${showAudioPanel ? 'active' : ''}`}
              onClick={() => setShowAudioPanel((p) => !p)}
              title="Equalizer & Speed"
            >
              <i className="fas fa-sliders-h"></i> EQ
            </button>
            <button
              type="button"
              className="now-playing-minimize-btn"
              onClick={closeModal}
              title="Minimize Player"
              aria-label="Minimize Now Playing"
            >
              <i className="fas fa-chevron-down"></i>
            </button>
          </div>
        </div>

        <div className="modal-body now-playing-modal-body">
          <div className="now-playing-hero-grid">
            <div className="now-playing-hero-media">
              {mediaMode === 'video' && activeVideoId ? (
                <div className="now-playing-video-wrap">
                  <iframe
                    src={`https://www.youtube-nocookie.com/embed/${activeVideoId}?autoplay=1&start=${Math.max(0, Math.floor(currentTime || 0))}&rel=0`}
                    title={currentTrack.track}
                    allow="autoplay; encrypted-media; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              ) : (
                <div
                  className="now-playing-art-wrap"
                  onTouchStart={(e) => {
                    if (e.touches.length === 1) {
                      artTouchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
                    }
                  }}
                  onTouchEnd={(e) => {
                    if (!artTouchRef.current || !e.changedTouches.length) return;
                    const dx = e.changedTouches[0].clientX - artTouchRef.current.x;
                    const dy = e.changedTouches[0].clientY - artTouchRef.current.y;
                    artTouchRef.current = null;
                    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                      if (dx < 0) playNext(false);
                      else playPrevious();
                    }
                  }}
                  style={{
                    boxShadow: ambientGlow
                      ? `0 18px 45px rgba(0, 0, 0, 0.7), 0 0 36px ${ambientGlow}`
                      : '0 18px 45px rgba(0, 0, 0, 0.7)',
                  }}
                >
                  {currentTrack.image && !imgError ? (
                    <img
                      src={currentTrack.image}
                      alt={currentTrack.track}
                      className="now-playing-art-img"
                      onError={() => setImgError(true)}
                    />
                  ) : (
                    <div className="now-playing-art-fallback">
                      <i className="fas fa-music"></i>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="now-playing-hero-info">
              {!currentTrack.isLiveRadio && (
                <div className="now-playing-mode-toggle">
                  <button
                    type="button"
                    className={`mode-pill-btn ${mediaMode === 'audio' ? 'active' : ''}`}
                    onClick={() => handleMediaModeSwitch('audio')}
                  >
                    <i className="fas fa-headphones"></i> Audio
                  </button>
                  <button
                    type="button"
                    className={`mode-pill-btn ${mediaMode === 'video' ? 'active' : ''}`}
                    onClick={() => handleMediaModeSwitch('video')}
                    disabled={loadingVideo}
                  >
                    <i className={`fas ${loadingVideo ? 'fa-spinner fa-spin' : 'fa-video'}`}></i>{' '}
                    {loadingVideo ? 'Loading...' : 'Watch Video'}
                  </button>
                </div>
              )}

              <div className="now-playing-modal-meta">
                <div className="now-playing-modal-title">
                  <span>{currentTrack.track}</span>
                  <div className={`equalizer-waves ${isPlaying ? '' : 'paused'}`} style={{ display: 'inline-flex', marginLeft: '8px' }}>
                    <span></span>
                    <span></span>
                    <span></span>
                    <span></span>
                  </div>
                </div>
                <div className="now-playing-modal-artist">{currentTrack.artist || 'Unknown Artist'}</div>
                <div className="now-playing-source-pill">
                  <i className="fas fa-signal"></i> {sourceBadgeLabel}
                </div>
              </div>

              <canvas ref={canvasRef} id="nowPlayingVisualizer" className="now-playing-visualizer" width={340} height={38} />
            </div>
          </div>

          {showAudioPanel && (
            <div className="audio-eq-panel">
              <div className="audio-eq-row">
                <span className="audio-eq-label">
                  <i className="fas fa-sliders-h"></i> Equalizer {playbackSource === 'youtube' ? '(Stream Only)' : ''}
                </span>
                <div className="audio-eq-chips">
                  {Object.entries(EQ_PRESETS).map(([key, preset]) => (
                    <button
                      key={key}
                      type="button"
                      className={`audio-eq-chip ${eqPreset === key ? 'active' : ''}`}
                      onClick={() => {
                        setEqPreset(key);
                        showToast?.(`EQ: ${preset.label}`, '', 'info');
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="audio-eq-row">
                <span className="audio-eq-label">
                  <i className="fas fa-tachometer-alt"></i> Speed
                </span>
                <div className="audio-eq-chips">
                  {speeds.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      className={`audio-eq-chip ${playbackRate === spd ? 'active' : ''}`}
                      onClick={() => setPlaybackRate(spd)}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Progress Bar */}
          <div className="now-playing-modal-progress">
            <span>{formatTime(isDragging ? (dragProgress / 100) * (duration || 0) : currentTime)}</span>
            <input
              type="range"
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
                if (!draggingRef.current) seek(val);
              }}
              onMouseUp={(e) => commitSeek(parseFloat(e.target.value))}
              onTouchEnd={(e) => commitSeek(parseFloat(e.target.value))}
              onBlur={() => {
                if (draggingRef.current) commitSeek(dragProgress);
              }}
            />
            <span>{formatTime(duration)}</span>
          </div>

          {/* Controls */}
          <div className="now-playing-modal-controls">
            <i
              className={`fas fa-random ctrl-sub-btn ${isShuffle ? 'active' : ''}`}
              onClick={() => {
                toggleShuffle();
                showToast?.(!isShuffle ? 'Shuffle ON' : 'Shuffle OFF', '', 'info');
              }}
              style={{ color: isShuffle ? 'var(--neon-cyan)' : 'var(--text-muted)', cursor: 'pointer', fontSize: '18px' }}
              title="Shuffle"
            ></i>
            <i
              className="fas fa-step-backward ctrl-btn"
              onClick={playPrevious}
              style={{ cursor: 'pointer', fontSize: '22px' }}
              title="Previous"
            ></i>
            <button
              type="button"
              className="now-playing-modal-play-btn"
              onClick={togglePlay}
              title={isPlaying ? 'Pause' : 'Play'}
            >
              <i className={`fas ${isPlaying ? 'fa-pause' : 'fa-play'}`}></i>
            </button>
            <i
              className="fas fa-step-forward ctrl-btn"
              onClick={() => playNext(false)}
              style={{ cursor: 'pointer', fontSize: '22px' }}
              title="Next"
            ></i>
            <div
              className="repeat-wrapper"
              onClick={() => {
                toggleRepeat();
                showToast?.(
                  repeatMode === 'off' ? 'Repeat: All tracks' : repeatMode === 'all' ? 'Repeat: Current song' : 'Repeat OFF',
                  '',
                  'info'
                );
              }}
              style={{ color: repeatMode !== 'off' ? 'var(--neon-cyan)' : 'var(--text-muted)', cursor: 'pointer' }}
              title="Repeat"
            >
              <i className={`fas fa-redo ctrl-sub-btn ${repeatMode !== 'off' ? 'active' : ''}`} style={{ fontSize: '18px' }}></i>
              {repeatMode === 'one' && (
                <span className="repeat-badge" style={{ display: 'flex' }}>
                  1
                </span>
              )}
            </div>
          </div>

          {/* Quick Actions */}
          <div className="now-playing-modal-actions">
            <button
              type="button"
              className="player-action-btn"
              onClick={() => toggleTrackLike(currentTrack.track, currentTrack.artist, currentTrack.image)}
              style={{ color: liked ? 'var(--neon-pink)' : undefined, width: '36px', height: '36px', fontSize: '14px' }}
              title={liked ? 'Unlike Song' : 'Like Song'}
            >
              <i className={liked ? 'fas fa-heart' : 'far fa-heart'}></i>
            </button>
            <button
              type="button"
              className="player-action-btn"
              onClick={() => openModal('addToPl', currentTrack)}
              style={{ width: '36px', height: '36px', fontSize: '13px' }}
              title="Add to Playlist"
            >
              <i className="fas fa-plus"></i>
            </button>
            <button
              type="button"
              className="player-action-btn"
              onClick={() => openModal('queue')}
              style={{ width: '36px', height: '36px', fontSize: '13px' }}
              title="Play Queue"
            >
              <i className="fas fa-list-ol"></i>
            </button>
            <button
              type="button"
              className="player-action-btn"
              onClick={() => startRadio(currentTrack.track, currentTrack.artist, currentTrack.image, currentTrack.id)}
              style={{ width: '36px', height: '36px', fontSize: '13px' }}
              title="Start Song Radio"
            >
              <i className="fas fa-broadcast-tower"></i>
            </button>
            <button
              type="button"
              className="player-action-btn lyrics-glow-btn"
              onClick={() => openModal('lyrics', currentTrack)}
              style={{ width: '36px', height: '36px', fontSize: '13px' }}
              title="View Lyrics"
            >
              <i className="fas fa-quote-right"></i>
            </button>
            <button
              type="button"
              className={`player-action-btn sleep-glow-btn ${sleepTimer ? 'active' : ''}`}
              onClick={() => openModal('sleep')}
              style={{ width: '36px', height: '36px', fontSize: '13px' }}
              title="Sleep Timer"
            >
              <i className="fas fa-moon"></i>
              {sleepTimer && <span className="sleep-active-dot" style={{ display: 'block' }}></span>}
            </button>
            <button
              type="button"
              id="nowPlayingOfflineBtn"
              className={`player-action-btn ${offlineSaved ? 'offline-saved' : ''}`}
              onClick={handleToggleOffline}
              disabled={savingOffline}
              style={{ width: '36px', height: '36px', fontSize: '13px' }}
              title={offlineSaved ? 'Saved Offline (Tap to remove)' : 'Save for Offline Play'}
            >
              <i className={`fas ${savingOffline ? 'fa-spinner fa-spin' : offlineSaved ? 'fa-check-circle' : 'fa-cloud-download-alt'}`}></i>
            </button>
            <button
              type="button"
              className="player-action-btn"
              onClick={handleShare}
              style={{ width: '36px', height: '36px', fontSize: '13px' }}
              title="Share Song"
            >
              <i className="fas fa-share-alt"></i>
            </button>
            <a
              href={downloadUrl}
              download={`${currentTrack.track}.mp3`}
              className="player-action-btn download-glow-btn"
              style={{ width: '36px', height: '36px', fontSize: '13px' }}
              title="Download Song (.mp3)"
              onClick={() => showToast?.('Downloading song...', currentTrack.track, 'info')}
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" color="currentColor" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2.99969 17.0002C2.99969 17.9302 2.99969 18.3952 3.10192 18.7767C3.37932 19.8119 4.18796 20.6206 5.22324 20.898C5.60474 21.0002 6.06972 21.0002 6.99969 21.0002L16.9997 21.0002C17.9297 21.0002 18.3947 21.0002 18.7762 20.898C19.8114 20.6206 20.6201 19.8119 20.8975 18.7767C20.9997 18.3952 20.9997 17.9302 20.9997 17.0002" />
                <path d="M16.4998 11.5002C16.4998 11.5002 13.1856 16.0002 11.9997 16.0002C10.8139 16.0002 7.49976 11.5002 7.49976 11.5002M11.9997 15.0002V3.00016" />
              </svg>
            </a>
            {!currentTrack.isLiveRadio && (
              <button
                type="button"
                className={`player-action-btn now-playing-yt-btn ${mediaMode === 'video' ? 'active' : ''}`}
                onClick={() => handleMediaModeSwitch(mediaMode === 'video' ? 'audio' : 'video')}
                disabled={loadingVideo}
                style={{ width: '36px', height: '36px', fontSize: '14px' }}
                title={mediaMode === 'video' ? 'Switch back to Audio' : 'Play on YouTube'}
                aria-label="Play song on YouTube"
              >
                {loadingVideo ? (
                  <i className="fas fa-spinner fa-spin"></i>
                ) : (
                  <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
                    <path
                      fill="#FF0033"
                      d="M23.5 6.2a3.02 3.02 0 0 0-2.12-2.14C19.52 3.5 12 3.5 12 3.5s-7.52 0-9.38.56A3.02 3.02 0 0 0 .5 6.2 31.6 31.6 0 0 0 0 12a31.6 31.6 0 0 0 .5 5.8 3.02 3.02 0 0 0 2.12 2.14c1.86.56 9.38.56 9.38.56s7.52 0 9.38-.56a3.02 3.02 0 0 0 2.12-2.14A31.6 31.6 0 0 0 24 12a31.6 31.6 0 0 0-.5-5.8z"
                    />
                    <path fill="#FFFFFF" d="M9.6 15.6V8.4L15.9 12z" />
                  </svg>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
