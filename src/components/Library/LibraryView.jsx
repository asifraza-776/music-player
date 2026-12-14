import React, { useState, useEffect } from 'react';
import { useLibrary } from '../../context/LibraryContext';
import { usePlayer } from '../../context/PlayerContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../context/AuthContext';
import { listOfflineTracks, removeOfflineTrack } from '../../utils/offlineCache';

export default function LibraryView() {
  const [activeTab, setActiveTab] = useState('songs');
  const [offlineTracks, setOfflineTracks] = useState(listOfflineTracks);
  const [starterSongs, setStarterSongs] = useState([]);
  const { library, toggleTrackLike, isTrackLiked, toggleAlbumLike, togglePlaylistLike, deletePlaylist, sharePlaylist } = useLibrary();
  const { playMusic, pauseMusic, resumeMusic, currentTrack, isPlaying, recentlyPlayed } = usePlayer();
  const { openModal, showToast, setCurrentView } = useUI();
  const { user } = useAuth();

  useEffect(() => {
    const refresh = () => setOfflineTracks(listOfflineTracks());
    window.addEventListener('melodysphere-offline-updated', refresh);
    return () => window.removeEventListener('melodysphere-offline-updated', refresh);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/saavn/featured')
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled && d.success && Array.isArray(d.popularSongs)) {
          setStarterSongs(d.popularSongs.slice(0, 4));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const likedTracks = library.likedTracks || [];
  const likedAlbums = library.likedAlbums || [];
  const likedPlaylists = library.likedPlaylists || [];
  const customPlaylists = library.customPlaylists || [];

  const totalOfflineBytes = offlineTracks.reduce((acc, item) => acc + (Number(item.sizeBytes) || 0), 0);
  const totalOfflineMb = totalOfflineBytes > 0 ? `${(totalOfflineBytes / (1024 * 1024)).toFixed(1)} MB` : `${offlineTracks.length} Cached`;
  const lastPlayedLabel = recentlyPlayed?.[0]?.track ? `${recentlyPlayed[0].track}` : 'Ready to Discover';

  const defaultImg = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
  const defaultAlbumImg = 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500&auto=format&fit=crop&q=60';

  const starterQueue = starterSongs.map((s) => ({
    track: s.title,
    artist: s.artist,
    image: s.image || defaultImg,
    id: s.id || '',
  }));

  const renderEmptyStarter = (iconClass, accentColor, heading, description) => (
    <div className="library-empty-starter" style={{ gridColumn: '1/-1' }}>
      <i className={iconClass} style={{ fontSize: '40px', marginBottom: '10px', opacity: 0.85, color: accentColor }}></i>
      <h4 className="library-empty-title">{heading}</h4>
      <p className="library-empty-desc">{description}</p>
      <div className="library-empty-cta-row">
        <button type="button" className="mini-action-btn" onClick={() => setCurrentView('explore')}>
          <i className="fas fa-compass"></i> Explore Trending
        </button>
        <button type="button" className="mini-action-btn" onClick={() => setCurrentView('search')}>
          <i className="fas fa-search"></i> Search Songs
        </button>
      </div>
      {starterSongs.length > 0 && (
        <div className="library-starter-wrap">
          <div className="library-starter-label">
            <i className="fas fa-bolt"></i> Quick Starter Picks (Tap to Play or Save)
          </div>
          <div className="library-starter-grid">
            {starterSongs.map((song, sIdx) => {
              const img = song.image || defaultImg;
              const isLikedNow = isTrackLiked(song.title, song.artist);
              return (
                <div
                  key={song.id || sIdx}
                  className="library-starter-card"
                  onClick={() => playMusic(song.title, song.artist, img, starterQueue, sIdx)}
                >
                  <img
                    src={img}
                    alt={song.title}
                    onError={(e) => { e.target.onerror = null; e.target.src = defaultImg; }}
                  />
                  <div className="library-starter-meta">
                    <div className="library-starter-song">{song.title}</div>
                    <div className="library-starter-artist">{song.artist}</div>
                  </div>
                  <i
                    className={`${isLikedNow ? 'fas' : 'far'} fa-heart`}
                    style={{ color: isLikedNow ? 'var(--neon-pink)' : 'var(--text-muted)', fontSize: '15px', cursor: 'pointer', flexShrink: 0 }}
                    title={isLikedNow ? 'Unlike' : 'Like Song'}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleTrackLike(song.title, song.artist, img);
                    }}
                  ></i>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div id="libraryView">
      <div className="music-section library-music-section">
        <div className="library-header-row">
          <div className="section-title">
            <i className="fas fa-heart" style={{ color: 'var(--neon-pink)' }}></i> Your Music Library
          </div>
          <div className="library-header-actions">
            <button
              type="button"
              className="smart-mix-play-btn library-wrapped-btn"
              onClick={() => openModal('wrapped')}
              title="Generate Shareable 2026 Wrapped Story Card"
            >
              <i className="fas fa-trophy"></i> My Wrapped
            </button>
            <button className="search-btn create-playlist-btn" onClick={() => openModal('createPl')}>
              <i className="fas fa-plus"></i> Create Playlist
            </button>
          </div>
        </div>

        {/* Listening Summary Bar */}
        <div className="library-summary-bar">
          <div className="library-summary-stat">
            <span className="library-summary-val">{likedTracks.length}</span>
            <span className="library-summary-lbl">Liked Songs</span>
          </div>
          <div className="library-summary-stat">
            <span className="library-summary-val">{likedAlbums.length + likedPlaylists.length + customPlaylists.length}</span>
            <span className="library-summary-lbl">Collections</span>
          </div>
          <div className="library-summary-stat">
            <span className="library-summary-val">{offlineTracks.length > 0 ? totalOfflineMb : '0'}</span>
            <span className="library-summary-lbl">Offline Ready</span>
          </div>
          <div className="library-summary-stat library-summary-vibe">
            <span className="library-summary-val">{lastPlayedLabel}</span>
            <span className="library-summary-lbl">Last Vibe</span>
          </div>
        </div>

        {/* Library Tabs */}
        <div className="search-tabs library-tabs">
          <button
            className={`tab-btn ${activeTab === 'songs' ? 'active' : ''}`}
            onClick={() => setActiveTab('songs')}
          >
            <i className="fas fa-heart"></i> Liked Songs (<span>{likedTracks.length}</span>)
          </button>
          <button
            className={`tab-btn ${activeTab === 'albums' ? 'active' : ''}`}
            onClick={() => setActiveTab('albums')}
          >
            <i className="fas fa-compact-disc"></i> Saved Albums (<span>{likedAlbums.length}</span>)
          </button>
          <button
            className={`tab-btn ${activeTab === 'playlists' ? 'active' : ''}`}
            onClick={() => setActiveTab('playlists')}
          >
            <i className="fas fa-bookmark"></i> Saved Playlists (<span>{likedPlaylists.length}</span>)
          </button>
          <button
            className={`tab-btn ${activeTab === 'custom' ? 'active' : ''}`}
            onClick={() => setActiveTab('custom')}
          >
            <i className="fas fa-folder-plus"></i> My Playlists (<span>{customPlaylists.length}</span>)
          </button>
          <button
            className={`tab-btn ${activeTab === 'offline' ? 'active' : ''}`}
            id="libraryOfflineTabBtn"
            onClick={() => setActiveTab('offline')}
          >
            <i className="fas fa-cloud-download-alt"></i> Offline (<span>{offlineTracks.length}</span>)
          </button>
        </div>

        {/* Liked Songs Tab */}
        {activeTab === 'songs' && (
          <div className="track-results-grid">
            {likedTracks.length === 0 ? (
              renderEmptyStarter(
                'fas fa-heart-broken',
                'var(--neon-pink)',
                'No Liked Songs Yet',
                'Tap the heart icon on any song or try these trending starter tracks right below!'
              )
            ) : (
              likedTracks.map((item, index) => {
                const query = `${item.track} ${item.artist}`;
                const songImg = item.image || defaultImg;
                const tLower = (item.track || '').toLowerCase().trim();
                const isThis =
                  currentTrack &&
                  ((currentTrack.track || '').toLowerCase().trim() === tLower ||
                    (currentTrack.sourceTitle || '').toLowerCase().trim() === tLower);

                const handleTrackClick = () => {
                  if (isThis) {
                    if (isPlaying) {
                      pauseMusic();
                    } else {
                      resumeMusic();
                    }
                  } else {
                    playMusic(item.track, item.artist, songImg, likedTracks, index);
                  }
                };

                return (
                  <div key={`${item.track}-${item.artist}-${index}`} className={`track-item ${isThis ? 'track-item-playing' : ''}`}>
                    <div
                      className="track-thumbnail-wrap"
                      onClick={handleTrackClick}
                    >
                      <img
                        src={songImg}
                        className="track-thumbnail-img"
                        alt={item.track}
                        onError={(e) => { e.target.onerror = null; e.target.src = defaultImg; }}
                      />
                    </div>
                    <div
                      className="track-info"
                      onClick={handleTrackClick}
                    >
                      <div className="track-name" style={{ color: isThis ? 'var(--neon-cyan)' : 'inherit', fontWeight: isThis ? 700 : 'normal' }}>
                        {index + 1}. {item.track}
                        {isThis && isPlaying && (
                          <div className="equalizer-waves" style={{ display: 'inline-flex', marginLeft: '6px', height: '13px' }}>
                            <span></span>
                            <span></span>
                            <span></span>
                            <span></span>
                          </div>
                        )}
                      </div>
                      <div className="track-stats">
                        <i className="fas fa-microphone"></i> {item.artist}
                      </div>
                    </div>
                    <div className="track-actions">
                      <i
                        className="fas fa-heart"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleTrackLike(item.track, item.artist, item.image);
                        }}
                        style={{ color: 'var(--neon-pink)', cursor: 'pointer', fontSize: '18px' }}
                        title="Remove from Liked"
                      ></i>
                      <i
                        className="fas fa-plus"
                        onClick={(e) => {
                          e.stopPropagation();
                          openModal('addToPl', { track: item.track, artist: item.artist, image: item.image });
                        }}
                        style={{ color: 'var(--text-muted)', cursor: 'pointer', fontSize: '15px' }}
                        title="Add to Playlist"
                      ></i>
                      <a
                        href={`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="yt-link"
                        title="Watch on YouTube"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <i className="fab fa-youtube"></i>
                      </a>
                      <div
                        className="track-play"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTrackClick();
                        }}
                        style={isThis && isPlaying ? { background: 'var(--neon-cyan)', color: '#000' } : {}}
                        title={isThis && isPlaying ? 'Pause' : 'Play'}
                      >
                        <i className={`fas ${isThis && isPlaying ? 'fa-pause' : 'fa-play'}`}></i>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Saved Albums Tab */}
        {activeTab === 'albums' && (
          <div className="collection-grid">
            {likedAlbums.length === 0 ? (
              renderEmptyStarter(
                'fas fa-compact-disc',
                'var(--neon-cyan)',
                'No Saved Albums Yet',
                'Save full albums from Explore or Search, or start listening with these picks.'
              )
            ) : (
              likedAlbums.map((alb, index) => {
                const img = alb.image || defaultAlbumImg;
                return (
                  <div
                    key={alb.id || index}
                    className="collection-card"
                    onClick={() => openModal('collection', { type: 'album', id: alb.id, title: alb.title, artist: alb.artist, image: img })}
                  >
                    <div className="collection-cover-wrap">
                      <img
                        src={img}
                        className="collection-cover-img"
                        alt={alb.title}
                        onError={(e) => { e.target.onerror = null; e.target.src = defaultAlbumImg; }}
                      />
                      <span className="collection-type-badge">Album</span>
                      <div className="collection-hover-play">
                        <i className="fas fa-play"></i>
                      </div>
                    </div>
                    <div className="collection-card-title">{alb.title}</div>
                    <div className="collection-card-subtitle">{alb.artist || 'Artist'}</div>
                    <div className="collection-card-footer">
                      <span style={{ color: 'var(--neon-cyan)' }}>
                        <i className="fas fa-bookmark"></i> Saved
                      </span>
                      <button
                        type="button"
                        className="card-delete-btn"
                        aria-label="Remove saved album"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          toggleAlbumLike({ id: alb.id, title: alb.title });
                          showToast('Removed from Saved Albums', alb.title, 'info');
                        }}
                        title="Remove"
                      >
                        <i className="fas fa-trash"></i>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Saved Playlists Tab */}
        {activeTab === 'playlists' && (
          <div className="collection-grid">
            {likedPlaylists.length === 0 ? (
              renderEmptyStarter(
                'fas fa-list',
                'var(--neon-pink)',
                'No Saved Playlists Yet',
                'Bookmark curated Bollywood, Bhojpuri, or Punjabi playlists from Explore to keep them handy.'
              )
            ) : (
              likedPlaylists.map((pl, index) => {
                const img = pl.image || defaultImg;
                return (
                  <div
                    key={pl.id || index}
                    className="collection-card"
                    onClick={() => openModal('collection', { type: 'playlist', id: pl.id, title: pl.title, image: img })}
                  >
                    <div className="collection-cover-wrap">
                      <img
                        src={img}
                        className="collection-cover-img"
                        alt={pl.title}
                        onError={(e) => { e.target.onerror = null; e.target.src = defaultImg; }}
                      />
                      <span className="collection-type-badge" style={{ color: 'var(--neon-pink)', borderColor: 'rgba(255,8,68,0.3)' }}>
                        Playlist
                      </span>
                      <div className="collection-hover-play">
                        <i className="fas fa-play"></i>
                      </div>
                    </div>
                    <div className="collection-card-title">{pl.title}</div>
                    <div className="collection-card-subtitle">{pl.count ? `${pl.count} Songs` : 'Curated'}</div>
                    <div className="collection-card-footer">
                      <span style={{ color: 'var(--neon-cyan)' }}>
                        <i className="fas fa-bookmark"></i> Saved
                      </span>
                      <button
                        type="button"
                        className="card-delete-btn"
                        aria-label="Remove saved playlist"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          togglePlaylistLike({ id: pl.id, title: pl.title });
                          showToast('Removed from Saved Playlists', pl.title, 'info');
                        }}
                        title="Remove"
                      >
                        <i className="fas fa-trash"></i>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* My Playlists (Custom) Tab */}
        {activeTab === 'custom' && (
          <div className="collection-grid">
            {customPlaylists.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '50px', gridColumn: '1/-1', color: 'var(--text-muted)' }}>
                <i className="fas fa-folder-plus" style={{ fontSize: '45px', marginBottom: '15px', opacity: 0.5, color: 'var(--neon-cyan)' }}></i>
                <p>You haven't created any playlists yet.</p>
                <button
                  className="search-btn"
                  onClick={() => openModal('createPl')}
                  style={{ marginTop: '15px', borderRadius: '20px', padding: '10px 24px' }}
                >
                  <i className="fas fa-plus"></i> Create Your First Playlist
                </button>
              </div>
            ) : (
              customPlaylists.map((pl) => {
                const count = (pl.tracks || []).length;
                const img = pl.image || defaultImg;
                return (
                  <div
                    key={pl.id}
                    className="collection-card"
                    onClick={() => openModal('collection', { type: 'custom', id: pl.id, title: pl.name, description: pl.description, image: img, tracks: pl.tracks })}
                  >
                    <div className="collection-cover-wrap">
                      <img
                        src={img}
                        className="collection-cover-img"
                        alt={pl.name}
                        onError={(e) => { e.target.onerror = null; e.target.src = defaultImg; }}
                      />
                      <span className="collection-type-badge">Personal</span>
                      <div className="collection-hover-play">
                        <i className="fas fa-play"></i>
                      </div>
                    </div>
                    <div className="collection-card-title">{pl.name}</div>
                    <div className="collection-card-subtitle">{count} Tracks</div>
                    <div className="collection-card-footer">
                      <span>{pl.description || 'Custom Playlist'}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <button
                          type="button"
                          className="card-delete-btn"
                          style={{ color: 'var(--neon-cyan)', background: 'rgba(0, 242, 254, 0.1)', borderColor: 'rgba(0, 242, 254, 0.25)' }}
                          aria-label="Share playlist"
                          onClick={async (e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const ownerName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || '';
                            const res = await sharePlaylist(pl, ownerName);
                            if (res.success && res.shareUrl) {
                              try {
                                if (navigator.share) {
                                  await navigator.share({ title: pl.name, text: `Listen to my "${pl.name}" playlist on MelodySphere!`, url: res.shareUrl });
                                  return;
                                }
                                if (navigator.clipboard?.writeText) {
                                  await navigator.clipboard.writeText(res.shareUrl);
                                  showToast('Playlist link copied!', 'Share it with friends', 'success');
                                  return;
                                }
                              } catch (err) {
                                if (err?.name === 'AbortError') return;
                              }
                              showToast('Share Link Ready', res.shareUrl, 'info');
                            } else {
                              showToast('Share failed', res.error || 'Try again', 'error');
                            }
                          }}
                          title="Share Playlist Link"
                        >
                          <i className="fas fa-share-alt"></i>
                        </button>
                        <button
                          type="button"
                          className="card-delete-btn"
                          aria-label="Delete playlist"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            deletePlaylist(pl.id);
                            showToast('Playlist deleted', pl.name, 'info');
                          }}
                          title="Delete Playlist"
                        >
                          <i className="fas fa-trash"></i>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Offline Saved Songs Tab */}
        {activeTab === 'offline' && (
          <div className="track-results-grid" id="libraryOfflineGrid">
            {offlineTracks.length === 0 ? (
              renderEmptyStarter(
                'fas fa-cloud-download-alt',
                'var(--neon-cyan)',
                'No Offline Songs Saved Yet',
                'Play any song, open Now Playing, and tap Offline Download to listen anytime without internet.'
              )
            ) : (
              offlineTracks.map((item, index) => {
                const songImg = item.image || defaultImg;
                const tLower = (item.track || '').toLowerCase().trim();
                const isThis =
                  currentTrack &&
                  ((currentTrack.track || '').toLowerCase().trim() === tLower ||
                    (currentTrack.sourceTitle || '').toLowerCase().trim() === tLower);
                const sizeMb = item.sizeBytes ? `${(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : 'Cached';

                const handleOfflineClick = () => {
                  if (isThis) {
                    if (isPlaying) pauseMusic();
                    else resumeMusic();
                  } else {
                    playMusic(item.track, item.artist, songImg, offlineTracks, index);
                  }
                };

                return (
                  <div key={item.key || index} className={`track-item ${isThis ? 'track-item-playing' : ''}`}>
                    <div className="track-thumbnail-wrap" onClick={handleOfflineClick}>
                      <img
                        src={songImg}
                        className="track-thumbnail-img"
                        alt={item.track}
                        onError={(e) => { e.target.onerror = null; e.target.src = defaultImg; }}
                      />
                    </div>
                    <div className="track-info" onClick={handleOfflineClick}>
                      <div className="track-name" style={{ color: isThis ? 'var(--neon-cyan)' : 'inherit', fontWeight: isThis ? 700 : 'normal' }}>
                        {index + 1}. {item.track}
                        <span className="offline-ready-pill" style={{ marginLeft: '8px' }}>OFFLINE • {sizeMb}</span>
                      </div>
                      <div className="track-stats">
                        <i className="fas fa-microphone"></i> {item.artist}
                      </div>
                    </div>
                    <div className="track-actions">
                      <a
                        href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${item.track} ${item.artist || ''}`)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="yt-link"
                        title="Watch on YouTube"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <i className="fab fa-youtube"></i>
                      </a>
                      <button
                        type="button"
                        className="card-delete-btn"
                        title="Remove from Offline"
                        onClick={async (e) => {
                          e.stopPropagation();
                          await removeOfflineTrack(item.track, item.artist);
                          showToast('Removed from Offline', item.track, 'info');
                        }}
                      >
                        <i className="fas fa-trash"></i>
                      </button>
                      <div
                        className="track-play"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOfflineClick();
                        }}
                        style={isThis && isPlaying ? { background: 'var(--neon-cyan)', color: '#000' } : {}}
                        title={isThis && isPlaying ? 'Pause' : 'Play Offline'}
                      >
                        <i className={`fas ${isThis && isPlaying ? 'fa-pause' : 'fa-play'}`}></i>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
