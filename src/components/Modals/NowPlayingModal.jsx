import React, { useState, useEffect, useRef } from 'react';
import { useUI } from '../../context/UIContext';
import { usePlayer, EQ_PRESETS } from '../../context/PlayerContext';
import { useLibrary } from '../../context/LibraryContext';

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
    playNext,
    playPrevious,
    seek,
    toggleShuffle,
    toggleRepeat,
    startRadio,
  } = usePlayer();
  const { isTrackLiked, toggleTrackLike } = useLibrary();

  const [imgError, setImgError] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragProgress, setDragProgress] = useState(0);
  const [showAudioPanel, setShowAudioPanel] = useState(false);
  const draggingRef = useRef(false);

  useEffect(() => {
    setImgError(false);
  }, [currentTrack?.image]);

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
      <div className="modal-card now-playing-modal-card">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fas fa-compact-disc fa-spin" style={{ color: 'var(--neon-cyan)', animationDuration: isPlaying ? '4s' : '0s' }}></i>
            <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#fff' }}>Now Playing</h3>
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
            <i className="fas fa-times close-modal" onClick={closeModal} title="Close"></i>
          </div>
        </div>

        <div className="modal-body now-playing-modal-body">
          <div
            className="now-playing-art-wrap"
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
          </div>
        </div>
      </div>
    </div>
  );
}
