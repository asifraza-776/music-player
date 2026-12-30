import React, { useState, useEffect } from 'react';
import { useUI } from '../../context/UIContext';
import { usePlayer } from '../../context/PlayerContext';
import { useLibrary } from '../../context/LibraryContext';
import { useAuth } from '../../context/AuthContext';

export default function CollectionModal() {
  const { activeModal, modalData, closeModal, openModal, showToast } = useUI();
  const { playMusic, pauseMusic, resumeMusic, togglePlay, currentTrack, isPlaying, isLoading: isPlayerLoading, activeQueueContext } = usePlayer();
  const { user } = useAuth();
  const {
    isTrackLiked,
    toggleTrackLike,
    isAlbumLiked,
    toggleAlbumLike,
    isPlaylistLiked,
    togglePlaylistLike,
    removeTrackFromPlaylist,
    sharePlaylist,
    saveSharedPlaylistCopy,
  } = useLibrary();

  const [loading, setLoading] = useState(false);
  const [collection, setCollection] = useState(null);
  const [savingShared, setSavingShared] = useState(false);
  const [sharingCollection, setSharingCollection] = useState(false);

  useEffect(() => {
    if (activeModal !== 'collection' || !modalData) {
      setCollection(null);
      return;
    }

    const { type, id, shareId, title, artist, description, ownerName, image, covers, gradient, tracks } = modalData;

    if (type === 'custom' || type === 'shared' || type === 'smartMix') {
      setCollection({
        type,
        id,
        shareId,
        title: title || (type === 'smartMix' ? 'Smart Mix' : 'My Playlist'),
        subtitle:
          type === 'shared'
            ? `Shared by ${ownerName || 'MelodySphere Listener'}`
            : type === 'smartMix'
            ? description || modalData.subtitle || 'Curated Smart Mix'
            : description || 'Personal Playlist',
        image: image || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60',
        covers: Array.isArray(covers) ? covers : [],
        gradient: gradient || '',
        meta: `${(tracks || []).length} Songs${type === 'smartMix' ? ' • Smart Mix' : ''}`,
        songs: (tracks || []).map((t) => ({
          id: t.id || '',
          title: t.track || t.title,
          artist: t.artist || '',
          image: t.image || '',
          duration: t.duration || '',
        })),
        rawTracks: tracks || [],
        description: description || '',
      });
      setLoading(false);
      return;
    }

    setLoading(true);
    setCollection({
      type,
      id,
      title,
      subtitle: artist || (type === 'album' ? 'Various Artists' : 'Curated Playlist'),
      image: image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500&auto=format&fit=crop&q=60',
      meta: 'Loading tracks...',
      songs: [],
    });

    const apiUrl =
      type === 'album'
        ? `/api/saavn/album?id=${encodeURIComponent(id || '')}&title=${encodeURIComponent(title || '')}&artist=${encodeURIComponent(artist || '')}`
        : `/api/saavn/playlist?id=${encodeURIComponent(id || '')}&title=${encodeURIComponent(title || '')}`;

    fetch(apiUrl)
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.songs && data.songs.length > 0) {
          setCollection({
            type,
            id: data.id || id,
            title: data.title || title,
            subtitle: data.artist || artist || (type === 'album' ? 'Various Artists' : 'Curated Playlist'),
            image: data.image || image,
            meta: `${data.songs.length} Tracks ${data.year ? `• ${data.year}` : ''}`,
            songs: data.songs,
          });
        } else {
          setCollection((prev) => prev ? { ...prev, meta: '0 Tracks' } : prev);
        }
      })
      .catch((err) => {
        console.error('Error fetching collection:', err);
        setCollection((prev) => prev ? { ...prev, meta: 'Failed to load tracks' } : prev);
      })
      .finally(() => setLoading(false));
  }, [activeModal, modalData]);

  if (activeModal !== 'collection' || !collection) return null;

  const songs = collection.songs || [];
  const queue = songs.map((s) => ({
    track: s.title || s.song,
    artist: s.artist || s.singers || '',
    image: s.image || collection.image,
    id: s.id || '',
  }));

  const isMatch = (trackTitle, trackArtist) => {
    if (!currentTrack || !trackTitle) return false;
    const currentT = (currentTrack.track || '').toLowerCase().trim();
    const sourceT = (currentTrack.sourceTitle || '').toLowerCase().trim();
    const itemT = (trackTitle || '').toLowerCase().trim();
    if (currentT !== itemT && sourceT !== itemT) return false;
    if (!trackArtist || !currentTrack.artist) return true;
    const a1 = (currentTrack.artist || '').toLowerCase().trim();
    const a2 = (trackArtist || '').toLowerCase().trim();
    return a1 === a2 || a1.includes(a2) || a2.includes(a1);
  };

  const collectionQueueContext = collection.type === 'smartMix' ? 'smartMix' : null;
  const currentTrackInCollection = collection.type === 'smartMix'
    ? activeQueueContext === 'smartMix' && Boolean(currentTrack)
    : queue.some((s) => isMatch(s.track, s.artist));
  const isCollectionPlaying = currentTrackInCollection && isPlaying;

  const handlePlayAll = (shuffle = false) => {
    if (queue.length === 0) {
      showToast('No songs in this collection yet', 'Add songs first to play', 'info');
      return;
    }
    if (shuffle) {
      const randIdx = Math.floor(Math.random() * queue.length);
      playMusic(queue[randIdx].track, queue[randIdx].artist, queue[randIdx].image, queue, randIdx, collectionQueueContext);
      return;
    }
    if (isCollectionPlaying || (currentTrackInCollection && isPlayerLoading)) {
      pauseMusic();
      return;
    }
    if (currentTrackInCollection && !isPlaying) {
      resumeMusic();
      return;
    }
    playMusic(queue[0].track, queue[0].artist, queue[0].image, queue, 0, collectionQueueContext);
  };

  const handleTrackClick = (songTitle, songArtist, songImg, songIdx) => {
    if (isMatch(songTitle, songArtist)) {
      if (isPlaying || isPlayerLoading) {
        pauseMusic();
      } else {
        resumeMusic();
      }
    } else {
      playMusic(songTitle, songArtist, songImg, queue, songIdx, collectionQueueContext);
    }
  };

  const isSaved =
    collection.type === 'album'
      ? isAlbumLiked(collection.id, collection.title)
      : collection.type === 'playlist'
      ? isPlaylistLiked(collection.id, collection.title)
      : false;

  const handleToggleSave = () => {
    if (collection.type === 'album') {
      toggleAlbumLike({ id: collection.id, title: collection.title, artist: collection.subtitle, image: collection.image });
    } else if (collection.type === 'playlist') {
      togglePlaylistLike({ id: collection.id, title: collection.title, image: collection.image, count: songs.length });
    }
  };

  return (
    <div
      id="collectionModal"
      className="modal-overlay"
      style={{ display: 'flex' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div className="modal-card collection-modal-card">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              id="collectionBadge"
              className="tag"
              style={
                collection.type === 'album'
                  ? { background: 'rgba(0,242,254,0.15)', color: 'var(--neon-cyan)', borderColor: 'var(--neon-cyan)' }
                  : { background: 'rgba(255,8,68,0.15)', color: 'var(--neon-pink)', borderColor: 'var(--neon-pink)' }
              }
            >
              {collection.type === 'smartMix' ? 'SMART MIX' : collection.type.toUpperCase()}
            </span>
            <h3 id="collectionModalHeading" style={{ fontSize: '18px', fontWeight: 700, color: '#fff' }}>
              {collection.type === 'album'
                ? 'Album Details'
                : collection.type === 'playlist'
                ? 'Playlist Details'
                : collection.type === 'shared'
                ? 'Shared Playlist'
                : collection.type === 'smartMix'
                ? 'Smart Mix Playlist'
                : 'My Playlist'}
            </h3>
          </div>
          <i className="fas fa-times close-modal" onClick={closeModal}></i>
        </div>

        <div className="modal-body" id="collectionModalBody">
          <div
            className="collection-hero"
            id="collectionHero"
            style={collection.gradient ? { background: collection.gradient, borderRadius: '18px', padding: '16px' } : undefined}
          >
            {collection.type === 'smartMix' && collection.covers?.length >= 4 ? (
              <div className="collection-hero-img" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr', overflow: 'hidden', padding: 0 }}>
                {collection.covers.slice(0, 4).map((cUrl, idx) => (
                  <img key={idx} src={cUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                ))}
              </div>
            ) : (
              <img
                id="collectionImg"
                src={collection.image}
                alt={collection.title}
                className="collection-hero-img"
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.src = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
                }}
              />
            )}
            <div className="collection-hero-info">
              <div id="collectionTitle" className="collection-title">
                {collection.title}
              </div>
              <div id="collectionSubtitle" className="collection-subtitle">
                {collection.subtitle}
              </div>
              <div id="collectionMeta" className="collection-meta">
                {collection.meta}
              </div>
              <div className="collection-actions">
                <button
                  className="search-btn"
                  id="collectionPlayAllBtn"
                  onClick={() => handlePlayAll(false)}
                  style={{
                    padding: '10px 24px',
                    borderRadius: '25px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <i className={`fas ${isCollectionPlaying ? 'fa-pause' : 'fa-play'}`}></i>{' '}
                  {isCollectionPlaying ? 'Pause' : currentTrackInCollection ? 'Resume' : 'Play All'}
                </button>
                <button
                  className="tab-btn"
                  id="collectionShuffleBtn"
                  onClick={() => handlePlayAll(true)}
                  style={{ padding: '10px 20px', borderRadius: '25px' }}
                >
                  <i className="fas fa-random"></i> Shuffle
                </button>
                {collection.type !== 'custom' && collection.type !== 'shared' && (
                  <button
                    className="tab-btn"
                    id="collectionLikeBtn"
                    onClick={handleToggleSave}
                    style={{ padding: '10px 18px', borderRadius: '25px' }}
                  >
                    <i className={isSaved ? 'fas fa-bookmark' : 'far fa-bookmark'}></i>{' '}
                    {isSaved ? 'Saved to Library' : 'Save to Library'}
                  </button>
                )}
                <button
                  type="button"
                  className="tab-btn"
                  id="collectionShareBtn"
                  disabled={sharingCollection || loading || queue.length === 0}
                  style={{ padding: '10px 18px', borderRadius: '25px' }}
                  onClick={async () => {
                    if (sharingCollection || queue.length === 0) return;
                    setSharingCollection(true);
                    try {
                      let shareUrl = '';
                      if (collection.type === 'shared' && collection.shareId) {
                        shareUrl = `${window.location.origin}/?share=${encodeURIComponent(collection.shareId)}`;
                      } else {
                        const ownerName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || '';
                        const fallbackId = `${collection.type || 'mix'}_${String(collection.title || 'melodysphere')
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '_')
                          .slice(0, 32)}`;
                        const res = await sharePlaylist(
                          {
                            id: collection.id || fallbackId,
                            name: collection.title,
                            description: collection.description || collection.subtitle || '',
                            image: collection.image,
                            tracks: collection.rawTracks || queue,
                          },
                          ownerName
                        );
                        if (res.success && res.shareUrl) {
                          shareUrl = res.shareUrl;
                        } else {
                          showToast('Share failed', res.error || 'Could not generate link', 'error');
                          return;
                        }
                      }

                      if (navigator.share) {
                        try {
                          await navigator.share({
                            title: collection.title,
                            text: `Listen to "${collection.title}" on MelodySphere!`,
                            url: shareUrl,
                          });
                          return;
                        } catch (shareErr) {
                          if (shareErr?.name === 'AbortError') return;
                        }
                      }

                      if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(shareUrl);
                        showToast('Share link copied!', `Send "${collection.title}" to friends`, 'success');
                      } else {
                        showToast('Share Link Ready', shareUrl, 'info');
                      }
                    } finally {
                      setSharingCollection(false);
                    }
                  }}
                >
                  <i className={`fas ${sharingCollection ? 'fa-spinner fa-spin' : 'fa-share-alt'}`}></i>{' '}
                  {sharingCollection ? 'Sharing...' : 'Share'}
                </button>
                {collection.type === 'shared' && (
                  <button
                    type="button"
                    className="tab-btn"
                    id="collectionSaveCopyBtn"
                    disabled={savingShared}
                    style={{ padding: '10px 18px', borderRadius: '25px', borderColor: 'var(--neon-cyan)', color: 'var(--neon-cyan)' }}
                    onClick={async () => {
                      setSavingShared(true);
                      const res = await saveSharedPlaylistCopy({
                        title: collection.title,
                        description: collection.description,
                        tracks: collection.rawTracks || [],
                      });
                      setSavingShared(false);
                      if (res.success) {
                        showToast('Saved to My Playlists!', collection.title, 'success');
                      } else {
                        showToast('Save failed', res.error || 'Try again', 'error');
                      }
                    }}
                  >
                    <i className={`fas ${savingShared ? 'fa-spinner fa-spin' : 'fa-plus-circle'}`}></i>{' '}
                    {savingShared ? 'Saving...' : 'Save Copy to Library'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="collection-tracklist" id="collectionTracklist">
            {loading ? (
              <div className="loading" style={{ display: 'block', padding: '30px' }}>
                <div className="spinner" style={{ width: '40px', height: '40px' }}></div>
                <p style={{ marginTop: '10px' }}>Loading tracks...</p>
              </div>
            ) : songs.length === 0 ? (
              <p style={{ padding: '20px', color: 'var(--text-muted)', textAlign: 'center' }}>
                No tracks found in this collection.
              </p>
            ) : (
              songs.map((s, idx) => {
                const title = s.title || s.song;
                const artist = s.artist || s.singers || '';
                const songImg = s.image || collection.image;
                const isThis = isMatch(title, artist);
                const liked = isTrackLiked(title, artist);

                return (
                  <div
                    key={`${title}-${idx}`}
                    className={`track-item ${isThis ? 'track-item-playing' : ''}`}
                    style={{ padding: '10px 15px' }}
                  >
                    <div
                      className="track-thumbnail-wrap"
                      onClick={() => handleTrackClick(title, artist, songImg, idx)}
                    >
                      <img
                        src={songImg}
                        className="track-thumbnail-img"
                        alt={title}
                        onError={(e) => {
                          e.target.onerror = null;
                          e.target.src = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
                        }}
                      />
                    </div>
                    <div
                      className="track-info"
                      onClick={() => handleTrackClick(title, artist, songImg, idx)}
                    >
                      <div
                        className="track-name"
                        style={{
                          fontSize: '14px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          color: isThis ? 'var(--neon-cyan)' : 'inherit',
                          fontWeight: isThis ? 700 : 'normal',
                        }}
                      >
                        <span>
                          {idx + 1}. {title}
                        </span>
                        {isThis && isPlaying && (
                          <div className="equalizer-waves" style={{ display: 'inline-flex', marginLeft: '6px', height: '13px' }}>
                            <span></span>
                            <span></span>
                            <span></span>
                            <span></span>
                          </div>
                        )}
                      </div>
                      <div className="track-stats" style={{ fontSize: '12px' }}>
                        <i className="fas fa-microphone"></i> {artist}
                      </div>
                    </div>
                    <div className="track-actions" style={{ gap: '10px' }}>
                      <i
                        className={liked ? 'fas fa-heart' : 'far fa-heart'}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleTrackLike(title, artist, songImg);
                        }}
                        style={{ color: liked ? 'var(--neon-pink)' : 'var(--text-muted)', cursor: 'pointer', fontSize: '16px' }}
                        title={liked ? 'Unlike' : 'Like'}
                      ></i>
                      {collection.type === 'custom' ? (
                        <i
                          className="fas fa-trash"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeTrackFromPlaylist(collection.id, idx);
                            setCollection((prev) => {
                              const nextSongs = prev.songs.filter((_, i) => i !== idx);
                              return {
                                ...prev,
                                songs: nextSongs,
                                meta: `${nextSongs.length} Songs`,
                              };
                            });
                          }}
                          style={{ color: 'var(--text-muted)', cursor: 'pointer', fontSize: '14px' }}
                          title="Remove from Playlist"
                        ></i>
                      ) : (
                        <i
                          className="fas fa-plus"
                          onClick={(e) => {
                            e.stopPropagation();
                            openModal('addToPl', { track: title, artist, image: songImg });
                          }}
                          style={{ color: 'var(--text-muted)', cursor: 'pointer', fontSize: '14px' }}
                          title="Add to Playlist"
                        ></i>
                      )}
                      <a
                        href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${title} ${artist || ''}`)}`}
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
                          handleTrackClick(title, artist, songImg, idx);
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
        </div>
      </div>
    </div>
  );
}
