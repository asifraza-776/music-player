import React, { useState, useEffect, useRef } from 'react';
import { useUI } from '../../context/UIContext';
import { usePlayer, EQ_PRESETS } from '../../context/PlayerContext';
import { useLibrary } from '../../context/LibraryContext';
import { isTrackOffline, saveTrackOffline, removeOfflineTrack } from '../../utils/offlineCache';
import { shareTrackLink } from '../../utils/shareUtils';

function formatTime(seconds) {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export default function NowPlayingModal() {
  const { activeModal, closeModal, openModal, openShareModal, showToast } = useUI();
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
    is8DAudio,
    toggle8DAudio,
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
  const [artDragX, setArtDragX] = useState(0);
  const [artIsDragging, setArtIsDragging] = useState(false);
  const [artSlideAnim, setArtSlideAnim] = useState(''); // '', 'exit-left', 'exit-right', 'enter-from-right', 'enter-from-left'
  const [heartBurstKey, setHeartBurstKey] = useState(0);
  const [modalDragY, setModalDragY] = useState(0);
  const [modalIsDragging, setModalIsDragging] = useState(false);
  const [modalClosing, setModalClosing] = useState(false);
  const draggingRef = useRef(false);
  const canvasRef = useRef(null);
  const modalCardRef = useRef(null);
  const modalBodyRef = useRef(null);
  const gestureRef = useRef(null);
  const lastTapAtRef = useRef(0);
  const slideTimersRef = useRef([]);
  const heartTimerRef = useRef(null);
  const closeTimerRef = useRef(null);

  const clearSlideTimers = () => {
    slideTimersRef.current.forEach((id) => clearTimeout(id));
    slideTimersRef.current = [];
  };

  useEffect(() => {
    setImgError(false);
  }, [currentTrack?.image, currentTrack?.track]);

  useEffect(() => {
    if (activeModal !== 'nowPlaying') {
      clearSlideTimers();
      setArtDragX(0);
      setArtIsDragging(false);
      setArtSlideAnim('');
      setModalDragY(0);
      setModalIsDragging(false);
      setModalClosing(false);
      gestureRef.current = null;
    }
  }, [activeModal]);

  useEffect(() => {
    return () => {
      clearSlideTimers();
      if (heartTimerRef.current) clearTimeout(heartTimerRef.current);
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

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

  const handleShare = () => shareTrackLink(currentTrack, openShareModal, showToast);

  const triggerHeartBurst = () => {
    setHeartBurstKey((k) => k + 1);
    if (heartTimerRef.current) clearTimeout(heartTimerRef.current);
    heartTimerRef.current = setTimeout(() => {
      setHeartBurstKey(0);
    }, 900);
  };

  const handleArtTap = () => {
    const now = Date.now();
    if (now - lastTapAtRef.current < 380) {
      lastTapAtRef.current = 0;
      triggerHeartBurst();
      if (!liked) {
        toggleTrackLike(currentTrack.track, currentTrack.artist, currentTrack.image);
        showToast?.('Added to Liked Songs', currentTrack.track, 'success');
      }
    } else {
      lastTapAtRef.current = now;
    }
  };

  const triggerSmoothMinimize = () => {
    if (modalClosing) return;
    setModalIsDragging(false);
    setModalClosing(true);
    setModalDragY(typeof window !== 'undefined' ? window.innerHeight : 720);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setModalClosing(false);
      setModalDragY(0);
      closeModal();
    }, 220);
  };

  const triggerCoverTrackChange = (direction) => {
    clearSlideTimers();
    setArtIsDragging(false);
    setArtSlideAnim(direction === 'next' ? 'exit-left' : 'exit-right');
    const t1 = setTimeout(() => {
      if (direction === 'next') playNext(false);
      else playPrevious();
      setArtDragX(0);
      setArtSlideAnim(direction === 'next' ? 'enter-from-right' : 'enter-from-left');
      const t2 = setTimeout(() => {
        setArtSlideAnim('');
      }, 260);
      slideTimersRef.current.push(t2);
    }, 170);
    slideTimersRef.current.push(t1);
  };

  const handleGestureStart = (e) => {
    if (!e.isPrimary || modalClosing) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const interactiveTarget = e.target?.closest?.(
      'input, button, a, .custom-slider, .ctrl-btn, .ctrl-sub-btn, .repeat-wrapper, .audio-eq-chip'
    );
    if (interactiveTarget) return;

    const fromArt = Boolean(e.target?.closest?.('.now-playing-art-wrap'));
    const fromHeader = Boolean(e.target?.closest?.('.now-playing-modal-header, .now-playing-drag-handle'));
    if (e.pointerType === 'mouse' && !fromArt && !fromHeader) return;

    const bodyScrollTop = modalBodyRef.current?.scrollTop || 0;
    const canSwipeMinimize = fromArt || fromHeader || bodyScrollTop <= 2;

    gestureRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      time: Date.now(),
      fromArt,
      canSwipeMinimize,
      axis: null,
      moved: false,
    };
  };

  const handleGestureMove = (e) => {
    const g = gestureRef.current;
    if (!g || e.pointerId !== g.pointerId || modalClosing) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (absX > 8 || absY > 8) {
      g.moved = true;
    }

    if (!g.axis && (absX > 10 || absY > 10)) {
      if (g.fromArt && absX > absY * 1.15) {
        g.axis = 'x';
        try {
          modalCardRef.current?.setPointerCapture?.(e.pointerId);
        } catch (err) {}
      } else if (dy > 0 && g.canSwipeMinimize && absY > absX * 1.15) {
        g.axis = 'y';
        try {
          modalCardRef.current?.setPointerCapture?.(e.pointerId);
        } catch (err) {}
      } else if (dy < 0 && g.fromArt && absY > absX * 1.15) {
        g.axis = 'ignore';
      }
    }

    if (g.axis === 'x' && g.fromArt) {
      if (e.cancelable) e.preventDefault();
      const clampedX = Math.max(-150, Math.min(150, dx));
      setArtIsDragging(true);
      setArtDragX(clampedX);
    } else if (g.axis === 'y' && g.canSwipeMinimize) {
      if (dy > 0) {
        if (e.cancelable) e.preventDefault();
        setModalIsDragging(true);
        setModalDragY(Math.min(460, dy));
      } else {
        setModalDragY(0);
      }
    }
  };

  const handleGestureEnd = (e) => {
    const g = gestureRef.current;
    if (!g || e.pointerId !== g.pointerId) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    const elapsed = Date.now() - g.time;
    gestureRef.current = null;
    try {
      if (modalCardRef.current?.hasPointerCapture?.(e.pointerId)) {
        modalCardRef.current.releasePointerCapture(e.pointerId);
      }
    } catch (err) {}

    if (g.axis === 'x' && g.fromArt) {
      setArtIsDragging(false);
      if (Math.abs(dx) > 55 || (Math.abs(dx) > 32 && elapsed < 220)) {
        triggerCoverTrackChange(dx < 0 ? 'next' : 'prev');
      } else {
        setArtDragX(0);
      }
      return;
    }

    if (g.axis === 'y' && g.canSwipeMinimize) {
      setModalIsDragging(false);
      if (dy > 90 || (dy > 45 && elapsed < 240)) {
        triggerSmoothMinimize();
      } else {
        setModalDragY(0);
      }
      return;
    }

    if (g.fromArt && !g.moved) {
      handleArtTap();
    }
  };

  const handleGestureCancel = (e) => {
    const g = gestureRef.current;
    if (g && e?.pointerId !== undefined && e.pointerId !== g.pointerId) return;
    gestureRef.current = null;
    setArtIsDragging(false);
    setArtDragX(0);
    setModalIsDragging(false);
    if (!modalClosing) setModalDragY(0);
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
    (typeof currentTrack.id === 'string' && currentTrack.id.startsWith('yt_') ? currentTrack.id.slice(3) : null);

  const youtubeRedirectUrl = activeVideoId
    ? `https://www.youtube.com/watch?v=${activeVideoId}`
    : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${currentTrack.track} ${currentTrack.artist || ''}`.trim())}`;

  const sourceBadgeLabel =
    playbackSource === 'offline'
      ? 'MelodySphere Offline HD'
      : playbackSource === 'radio' || currentTrack.isLiveRadio
      ? 'MelodySphere Live FM'
      : playbackSource === 'youtube'
      ? 'MelodySphere YouTube HD'
      : 'MelodySphere HD 320kbps';

  const speeds = [0.75, 0.85, 1, 1.25, 1.5];

  const isEnteringArt = artSlideAnim === 'enter-from-right' || artSlideAnim === 'enter-from-left';
  let artTransform = isEnteringArt ? undefined : 'translateX(0px) rotate(0deg) scale(1)';
  let artOpacity = isEnteringArt ? undefined : 1;
  let artTransition = isEnteringArt
    ? undefined
    : 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease, box-shadow 0.25s ease';

  if (artIsDragging) {
    const rot = (artDragX * 0.065).toFixed(2);
    const scale = Math.max(0.92, 1 - Math.abs(artDragX) / 950).toFixed(3);
    artTransform = `translateX(${artDragX}px) rotate(${rot}deg) scale(${scale})`;
    artOpacity = Math.max(0.45, 1 - Math.abs(artDragX) / 240);
    artTransition = 'none';
  } else if (artSlideAnim === 'exit-left') {
    artTransform = 'translateX(-165px) rotate(-10deg) scale(0.88)';
    artOpacity = 0;
    artTransition = 'transform 0.17s ease-in, opacity 0.17s ease-in';
  } else if (artSlideAnim === 'exit-right') {
    artTransform = 'translateX(165px) rotate(10deg) scale(0.88)';
    artOpacity = 0;
    artTransition = 'transform 0.17s ease-in, opacity 0.17s ease-in';
  }

  const overlayBgOpacity = modalDragY > 0 ? Math.max(0.18, 1 - modalDragY / 420) : 1;

  return (
    <div
      id="nowPlayingModal"
      className="modal-overlay"
      style={{
        display: 'flex',
        opacity: modalClosing ? 0 : overlayBgOpacity,
        transition: modalIsDragging ? 'none' : 'opacity 0.22s ease',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div
        ref={modalCardRef}
        className="modal-card now-playing-modal-card"
        onPointerDown={handleGestureStart}
        onPointerMove={handleGestureMove}
        onPointerUp={handleGestureEnd}
        onPointerCancel={handleGestureCancel}
        style={{
          '--np-glow': ambientGlow || 'rgba(0, 242, 254, 0.38)',
          transform: modalDragY > 0 ? `translateY(${modalDragY}px)` : 'translateY(0px)',
          transition: modalIsDragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {currentTrack.image && !imgError && (
          <div
            className="now-playing-ambient-bg"
            style={{ backgroundImage: `url(${currentTrack.image})` }}
            aria-hidden="true"
          />
        )}
        <div className="now-playing-drag-handle" aria-hidden="true">
          <span></span>
        </div>
        <div className="modal-header now-playing-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fas fa-compact-disc fa-spin" style={{ color: 'var(--neon-cyan)', animationDuration: isPlaying ? '4s' : '0s' }}></i>
            <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#fff' }}>Now Playing</h3>
            {playbackSource === 'offline' && (
              <span className="offline-ready-pill">OFFLINE</span>
            )}
            {is8DAudio && (
              <span className="spatial-8d-pill">8D AUDIO</span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              id="nowPlayingEqBtn"
              className={`queue-mini-btn ${showAudioPanel || is8DAudio ? 'active' : ''}`}
              onClick={() => setShowAudioPanel((p) => !p)}
              title="Equalizer, 8D Audio & Speed"
            >
              <i className="fas fa-sliders-h"></i> EQ{is8DAudio ? ' • 8D' : ''}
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

        <div ref={modalBodyRef} className="modal-body now-playing-modal-body">
          <div className="now-playing-hero-grid">
            <div className="now-playing-hero-media">
              <div
                className={`now-playing-art-wrap ${artSlideAnim === 'enter-from-right' ? 'np-enter-right' : ''} ${artSlideAnim === 'enter-from-left' ? 'np-enter-left' : ''}`}
                title="Swipe left/right for Next/Prev • Double-tap to Like"
                style={{
                  transform: artTransform,
                  opacity: artOpacity,
                  transition: artTransition,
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
                    draggable={false}
                    onError={() => setImgError(true)}
                  />
                ) : (
                  <div className="now-playing-art-fallback">
                    <i className="fas fa-music"></i>
                  </div>
                )}
                {heartBurstKey > 0 && (
                  <div key={heartBurstKey} className="now-playing-heart-burst" aria-hidden="true">
                    <i className="fas fa-heart"></i>
                  </div>
                )}
              </div>
            </div>

            <div className="now-playing-hero-info">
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
              <div className="audio-eq-row">
                <span className="audio-eq-label">
                  <i className="fas fa-headphones-alt"></i> Spatial
                </span>
                <div className="audio-eq-chips">
                  <button
                    type="button"
                    id="audio8DBtn"
                    aria-pressed={is8DAudio}
                    className={`audio-eq-chip spatial-8d-chip ${is8DAudio ? 'active' : ''}`}
                    onClick={() => {
                      toggle8DAudio();
                      showToast?.(
                        !is8DAudio ? '8D Spatial Audio ON' : '8D Spatial Audio OFF',
                        !is8DAudio ? 'Put on earphones for 360° surround feel' : 'Back to stereo center',
                        'info'
                      );
                    }}
                  >
                    <i className="fas fa-globe"></i> {is8DAudio ? '8D Audio ON' : '8D Audio (360°)'}
                  </button>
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
              aria-pressed={isShuffle}
              style={{ cursor: 'pointer', fontSize: '18px' }}
              title={isShuffle ? 'Shuffle On' : 'Shuffle Off'}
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
              className={`repeat-wrapper ${repeatMode !== 'off' ? 'active' : ''} ${repeatMode === 'one' ? 'repeat-one' : ''}`}
              onClick={() => {
                toggleRepeat();
                showToast?.(
                  repeatMode === 'off' ? 'Repeat: All tracks' : repeatMode === 'all' ? 'Repeat: Current song' : 'Repeat OFF',
                  '',
                  'info'
                );
              }}
              aria-pressed={repeatMode !== 'off'}
              style={{ cursor: 'pointer' }}
              title={repeatMode === 'off' ? 'Repeat Off' : repeatMode === 'all' ? 'Repeat: All' : 'Repeat: One'}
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
              className={`player-action-btn np-action-btn np-btn-like ${liked ? 'liked-active' : ''}`}
              onClick={() => toggleTrackLike(currentTrack.track, currentTrack.artist, currentTrack.image)}
              title={liked ? 'Unlike Song' : 'Like Song'}
            >
              <i className={liked ? 'fas fa-heart' : 'far fa-heart'}></i>
            </button>
            <button
              type="button"
              className="player-action-btn np-action-btn np-btn-playlist"
              onClick={() => openModal('addToPl', currentTrack)}
              title="Add to Playlist"
            >
              <i className="fas fa-plus"></i>
            </button>
            <button
              type="button"
              className="player-action-btn np-action-btn np-btn-queue"
              onClick={() => openModal('queue')}
              title="Play Queue"
            >
              <i className="fas fa-list-ol"></i>
            </button>
            <button
              type="button"
              className="player-action-btn np-action-btn np-btn-radio"
              onClick={() => startRadio(currentTrack.track, currentTrack.artist, currentTrack.image, currentTrack.id)}
              title="Start Song Radio"
            >
              <i className="fas fa-broadcast-tower"></i>
            </button>
            <button
              type="button"
              className="player-action-btn np-action-btn np-btn-lyrics lyrics-glow-btn"
              onClick={() => openModal('lyrics', currentTrack)}
              title="Lyrics • Party Mode & Quote Card"
              aria-label="Lyrics, Party Mode and Quote Card"
            >
              <svg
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
            </button>
            <button
              type="button"
              className={`player-action-btn np-action-btn np-btn-sleep sleep-glow-btn ${sleepTimer ? 'active' : ''}`}
              onClick={() => openModal('sleep')}
              title="Sleep Timer"
            >
              <i className="fas fa-moon"></i>
              {sleepTimer && <span className="sleep-active-dot" style={{ display: 'block' }}></span>}
            </button>
            <button
              type="button"
              id="nowPlayingOfflineBtn"
              className={`player-action-btn np-action-btn np-btn-offline ${offlineSaved ? 'offline-saved' : ''}`}
              onClick={handleToggleOffline}
              disabled={savingOffline}
              title={offlineSaved ? 'Saved Offline (Tap to remove)' : 'Save for Offline Play'}
            >
              <i className={`fas ${savingOffline ? 'fa-spinner fa-spin' : offlineSaved ? 'fa-check-circle' : 'fa-cloud-download-alt'}`}></i>
            </button>
            <button
              type="button"
              className="player-action-btn np-action-btn np-btn-share"
              onClick={handleShare}
              title="Share Song"
            >
              <i className="fas fa-share-alt"></i>
            </button>
            <a
              href={downloadUrl}
              download={`${currentTrack.track}.mp3`}
              className="player-action-btn np-action-btn download-glow-btn"
              title="Download Song (.mp3)"
              onClick={() => showToast?.('Downloading song...', currentTrack.track, 'info')}
            >
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" color="currentColor" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2.99969 17.0002C2.99969 17.9302 2.99969 18.3952 3.10192 18.7767C3.37932 19.8119 4.18796 20.6206 5.22324 20.898C5.60474 21.0002 6.06972 21.0002 6.99969 21.0002L16.9997 21.0002C17.9297 21.0002 18.3947 21.0002 18.7762 20.898C19.8114 20.6206 20.6201 19.8119 20.8975 18.7767C20.9997 18.3952 20.9997 17.9302 20.9997 17.0002" />
                <path d="M16.4998 11.5002C16.4998 11.5002 13.1856 16.0002 11.9997 16.0002C10.8139 16.0002 7.49976 11.5002 7.49976 11.5002M11.9997 15.0002V3.00016" />
              </svg>
            </a>
            {!currentTrack.isLiveRadio && (
              <a
                href={youtubeRedirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="player-action-btn np-action-btn now-playing-yt-btn"
                onClick={() => {
                  if (isPlaying) pauseMusic?.();
                }}
                title="Watch on YouTube"
                aria-label="Watch song on YouTube"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path
                    fill="#FF0033"
                    d="M23.5 6.2a3.02 3.02 0 0 0-2.12-2.14C19.52 3.5 12 3.5 12 3.5s-7.52 0-9.38.56A3.02 3.02 0 0 0 .5 6.2 31.6 31.6 0 0 0 0 12a31.6 31.6 0 0 0 .5 5.8 3.02 3.02 0 0 0 2.12 2.14c1.86.56 9.38.56 9.38.56s7.52 0 9.38-.56a3.02 3.02 0 0 0 2.12-2.14A31.6 31.6 0 0 0 24 12a31.6 31.6 0 0 0-.5-5.8z"
                  />
                  <path fill="#FFFFFF" d="M9.6 15.6V8.4L15.9 12z" />
                </svg>
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
