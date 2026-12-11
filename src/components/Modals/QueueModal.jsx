import React from 'react';
import { useUI } from '../../context/UIContext';
import { usePlayer } from '../../context/PlayerContext';

export default function QueueModal() {
  const { activeModal, closeModal } = useUI();
  const {
    currentTrack,
    isPlaying,
    playlistQueue,
    currentTrackIndex,
    playTrackByIndex,
    removeFromQueue,
    clearQueue,
    startRadio,
  } = usePlayer();

  if (activeModal !== 'queue') return null;

  const defaultImg = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
  const upNextItems = (playlistQueue || [])
    .map((item, idx) => ({ item, idx }))
    .filter(({ idx }) => idx > currentTrackIndex);

  return (
    <div
      id="queueModal"
      className="modal-overlay"
      style={{ display: 'flex' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div className="modal-card queue-modal-card">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <i className="fas fa-list-ol" style={{ color: 'var(--neon-cyan)', fontSize: '17px' }}></i>
            <div>
              <h3 style={{ fontSize: '17px', fontWeight: 700, color: '#fff' }}>Play Queue</h3>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                {upNextItems.length} {upNextItems.length === 1 ? 'track' : 'tracks'} up next
              </p>
            </div>
          </div>
          <i className="fas fa-times close-modal" onClick={closeModal} title="Close"></i>
        </div>

        <div className="modal-body queue-modal-body">
          {currentTrack && (
            <div className="queue-section">
              <div className="queue-section-header">
                <span>NOW PLAYING</span>
                <button
                  type="button"
                  className="queue-mini-btn"
                  onClick={() => startRadio(currentTrack.track, currentTrack.artist, currentTrack.image, currentTrack.id)}
                  title="Load similar songs"
                >
                  <i className="fas fa-broadcast-tower"></i> Start Radio
                </button>
              </div>
              <div className="track-item track-item-playing" style={{ padding: '10px 12px' }}>
                <div className="track-thumbnail-wrap">
                  <img
                    src={currentTrack.image || defaultImg}
                    className="track-thumbnail-img"
                    alt={currentTrack.track}
                    onError={(e) => {
                      e.target.onerror = null;
                      e.target.src = defaultImg;
                    }}
                  />
                </div>
                <div className="track-info">
                  <div className="track-name" style={{ color: 'var(--neon-cyan)', fontWeight: 700, fontSize: '14px' }}>
                    {currentTrack.track}
                    {isPlaying && (
                      <div className="equalizer-waves" style={{ display: 'inline-flex', marginLeft: '6px', height: '12px' }}>
                        <span></span>
                        <span></span>
                        <span></span>
                        <span></span>
                      </div>
                    )}
                  </div>
                  <div className="track-stats" style={{ fontSize: '12px' }}>
                    {currentTrack.artist || 'Unknown Artist'}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="queue-section" style={{ marginTop: '14px' }}>
            <div className="queue-section-header">
              <span>UP NEXT</span>
              {upNextItems.length > 0 && (
                <button type="button" className="queue-mini-btn danger" onClick={clearQueue}>
                  <i className="fas fa-trash-alt"></i> Clear
                </button>
              )}
            </div>

            {upNextItems.length === 0 ? (
              <div className="queue-empty">
                <i className="fas fa-music" style={{ fontSize: '28px', opacity: 0.45, marginBottom: '8px', color: 'var(--neon-cyan)' }}></i>
                <p>No tracks queued next.</p>
                {currentTrack && (
                  <button
                    type="button"
                    className="search-btn"
                    onClick={() => startRadio(currentTrack.track, currentTrack.artist, currentTrack.image, currentTrack.id)}
                    style={{ marginTop: '12px', padding: '9px 18px', borderRadius: '22px', fontSize: '13px' }}
                  >
                    <i className="fas fa-broadcast-tower"></i> Auto-Fill Similar Songs
                  </button>
                )}
              </div>
            ) : (
              <div className="queue-list">
                {upNextItems.map(({ item, idx }, pos) => (
                  <div
                    key={`${item.track}-${idx}`}
                    className="track-item queue-track-row"
                    style={{ padding: '9px 12px', cursor: 'pointer' }}
                    onClick={() => playTrackByIndex(idx)}
                  >
                    <span className="queue-pos">{pos + 1}</span>
                    <div className="track-thumbnail-wrap">
                      <img
                        src={item.image || defaultImg}
                        className="track-thumbnail-img"
                        alt={item.track}
                        onError={(e) => {
                          e.target.onerror = null;
                          e.target.src = defaultImg;
                        }}
                      />
                    </div>
                    <div className="track-info">
                      <div className="track-name" style={{ fontSize: '13.5px' }}>
                        {item.track}
                      </div>
                      <div className="track-stats" style={{ fontSize: '11.5px' }}>
                        {item.artist || 'Unknown Artist'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="card-delete-btn"
                      title="Remove from queue"
                      aria-label="Remove from queue"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFromQueue(idx);
                      }}
                    >
                      <i className="fas fa-times"></i>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
