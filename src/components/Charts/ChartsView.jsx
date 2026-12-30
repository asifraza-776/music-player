import React, { useState, useEffect, useRef } from 'react';
import { useUI } from '../../context/UIContext';
import { usePlayer } from '../../context/PlayerContext';
import { useLibrary } from '../../context/LibraryContext';
import { isTrackPlayingMatch } from '../../utils/trackMatch';

function formatNumber(num) {
  if (!num || num === 0) return '0';
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return num.toString();
}

export default function ChartsView() {
  const [songRegion, setSongRegion] = useState('india'); // 'india' | 'global' | 'bhojpuri' | 'punjabi'
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'india' | 'pakistan' | 'bhojpuri'
  const [showAllArtists, setShowAllArtists] = useState(false);
  const [topSongs, setTopSongs] = useState([]);
  const [topArtists, setTopArtists] = useState([]);
  const [loadingArtists, setLoadingArtists] = useState(true);
  const [loadingSongs, setLoadingSongs] = useState(true);
  const [isRefreshingSongs, setIsRefreshingSongs] = useState(false);
  const songsSectionRef = useRef(null);

  const { setPendingArtistSearch, setCurrentView, openModal, showToast } = useUI();
  const { playMusic, addToQueue, pauseMusic, resumeMusic, prefetchTracks, currentTrack, isPlaying, isLoading: isPlayerLoading } = usePlayer();
  const { isTrackLiked, toggleTrackLike } = useLibrary();

  useEffect(() => {
    let cancelled = false;
    async function loadArtists() {
      setLoadingArtists(true);
      try {
        const url = activeTab === 'all' ? '/api/charts' : `/api/charts?country=${activeTab}`;
        const res = await fetch(url);
        const data = await res.json();
        if (!cancelled && data.artists && data.artists.artist) {
          setTopArtists(data.artists.artist);
        }
      } catch (err) {
        console.warn('Failed to load charts artists:', err);
      } finally {
        if (!cancelled) setLoadingArtists(false);
      }
    }
    loadArtists();
    return () => { cancelled = true; };
  }, [activeTab]);

  const loadSongCharts = async (isRefresh = false) => {
    if (isRefresh) setIsRefreshingSongs(true);
    else setLoadingSongs(true);
    try {
      const url = `/api/charts/songs?region=${songRegion}${isRefresh ? `&refresh=1&_t=${Date.now()}` : ''}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.success && Array.isArray(data.songs)) {
        setTopSongs(data.songs);
        prefetchTracks?.(data.songs, 6);
        if (isRefresh) {
          showToast?.('Charts Refreshed!', `Loaded latest ${songRegion.toUpperCase()} Top 25`, 'success');
        }
      }
    } catch (err) {
      console.warn('Failed to load charts songs:', err);
    } finally {
      setLoadingSongs(false);
      setIsRefreshingSongs(false);
    }
  };

  useEffect(() => {
    loadSongCharts(false);
  }, [songRegion]);

  const handleSelectArtist = (name) => {
    if (setPendingArtistSearch) {
      setPendingArtistSearch(name);
    }
    setCurrentView('search');
  };

  const songsQueue = topSongs.map((s) => ({
    track: s.name,
    artist: s.artist || 'Unknown Artist',
    image: s.image || '',
    id: s.id || '',
  }));

  const defaultImg = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
  const visibleArtists = showAllArtists ? topArtists : topArtists.slice(0, 12);

  return (
    <div id="chartsView">
      {/* 1. Top Artists Section (Always shown at top) */}
      <div className="charts-section" id="chartsArtistsSection">
        <div className="section-header charts-top-header" style={{ flexWrap: 'wrap', gap: '14px' }}>
          <div className="section-title">
            <i className="fas fa-chart-line"></i> Top Artists (India, Pakistan, Bhojpuri &amp; Bengali)
          </div>
          <button
            type="button"
            className="mini-action-btn"
            onClick={() => songsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            <i className="fas fa-fire"></i> Top 25 Viral Songs <i className="fas fa-arrow-down"></i>
          </button>
        </div>

        <div className="explore-category-bar charts-subfilter-bar" style={{ marginBottom: '20px', paddingBottom: '6px' }}>
          {[
            { id: 'all', icon: 'fa-fire', label: `All Artists (${activeTab === 'all' ? topArtists.length : '42'})` },
            { id: 'india', icon: 'fa-flag', label: 'India' },
            { id: 'pakistan', icon: 'fa-star-and-crescent', label: 'Pakistan' },
            { id: 'bhojpuri', icon: 'fa-music', label: 'Bhojpuri' },
            { id: 'bengali', icon: 'fa-music', label: 'Bengali' },
          ].map((tab) => (
            <button
              key={tab.id}
              className={`explore-chip ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => {
                setActiveTab(tab.id);
                setShowAllArtists(false);
              }}
            >
              <i className={`fas ${tab.icon}`}></i> {tab.label}
            </button>
          ))}
        </div>

        {loadingArtists ? (
          <div className="charts-grid" id="chartsGrid">
            <div className="loading" style={{ display: 'block', gridColumn: '1/-1' }}>
              <div className="spinner"></div>
              <p style={{ marginTop: '10px' }}>Loading top artists...</p>
            </div>
          </div>
        ) : (
          <>
            <div className="charts-grid" id="chartsGrid">
              {visibleArtists.map((artist, index) => {
                const imgUrl = artist.image || 'https://via.placeholder.com/150?text=Artist';
                const countryFlag =
                  artist.country === 'pakistan'
                    ? 'Pakistan'
                    : /bhojpuri/i.test(artist.tag || '')
                    ? 'Bhojpuri'
                    : /bengali/i.test(artist.tag || '')
                    ? 'Bengali'
                    : 'India';
                return (
                  <div
                    key={artist.name || index}
                    className="chart-item"
                    onClick={() => handleSelectArtist(artist.name)}
                  >
                    <div className="chart-rank">#{index + 1}</div>
                    <img
                      src={imgUrl}
                      className="chart-img"
                      alt={artist.name}
                      onError={(e) => {
                        e.target.src = 'https://via.placeholder.com/150?text=Artist';
                      }}
                    />
                    <div className="chart-name">{artist.name}</div>
                    {artist.tag && (
                      <div style={{ fontSize: '11px', color: 'var(--neon-cyan)', marginTop: '4px', fontWeight: '500' }}>
                        {countryFlag} • {artist.tag}
                      </div>
                    )}
                    <div style={{ fontSize: '12px', color: '#a0a0b0', marginTop: '3px' }}>
                      {formatNumber(artist.listeners || artist.playcount)} listeners
                    </div>
                  </div>
                );
              })}
            </div>

            {topArtists.length > 12 && (
              <div className="load-more-wrap" style={{ display: 'flex', marginTop: '20px' }}>
                <button
                  type="button"
                  className="load-more-btn"
                  onClick={() => setShowAllArtists((prev) => !prev)}
                >
                  <span>{showAllArtists ? 'Show Fewer Artists' : `View All ${topArtists.length} Artists`}</span>
                  <i className={`fas ${showAllArtists ? 'fa-chevron-up' : 'fa-chevron-down'}`}></i>
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* 2. Top 25 Viral Songs Charts Section (Directly below Top Artists) */}
      <div className="charts-section" id="chartsSongsSection" ref={songsSectionRef} style={{ marginTop: '32px' }}>
        <div className="section-header charts-top-header" style={{ flexWrap: 'wrap', gap: '14px' }}>
          <div className="section-title">
            <i className="fas fa-fire" style={{ color: 'var(--neon-pink)' }}></i> Top 25 Viral Songs Charts
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="mini-action-btn"
              onClick={() => loadSongCharts(true)}
              disabled={isRefreshingSongs}
              title="Fetch latest live charts"
            >
              <i className={`fas fa-sync-alt ${isRefreshingSongs ? 'fa-spin' : ''}`}></i>{' '}
              {isRefreshingSongs ? 'Refreshing...' : 'Refresh'}
            </button>
            {topSongs.length > 0 && (
              <button
                type="button"
                className="smart-mix-play-btn"
                onClick={() => playMusic(songsQueue[0].track, songsQueue[0].artist, songsQueue[0].image, songsQueue, 0)}
              >
                <i className="fas fa-play"></i> Play Top 25
              </button>
            )}
          </div>
        </div>

        <div className="explore-category-bar charts-subfilter-bar" style={{ marginBottom: '20px', paddingBottom: '6px' }}>
          {[
            { id: 'india', icon: 'fa-fire', label: 'India Top 25' },
            { id: 'global', icon: 'fa-globe', label: 'Global Top 25' },
            { id: 'reels', icon: 'fa-hashtag', label: 'Instagram Trending' },
            { id: 'ost', icon: 'fa-theater-masks', label: 'Drama OSTs' },
            { id: 'bhojpuri', icon: 'fa-music', label: 'Bhojpuri Top 25' },
            { id: 'bengali', icon: 'fa-music', label: 'Bengali Top 25' },
            { id: 'punjabi', icon: 'fa-drum', label: 'Punjabi Hits' },
          ].map((reg) => (
            <button
              key={reg.id}
              className={`explore-chip ${songRegion === reg.id ? 'active' : ''}`}
              onClick={() => setSongRegion(reg.id)}
            >
              <i className={`fas ${reg.icon}`}></i> {reg.label}
            </button>
          ))}
        </div>

        {loadingSongs ? (
          <div className="loading" style={{ display: 'block', padding: '30px' }}>
            <div className="spinner"></div>
            <p style={{ marginTop: '10px' }}>Loading live Top 25 chart...</p>
          </div>
        ) : (
          <div className="track-results-grid" id="chartsSongsGrid">
            {topSongs.map((song, idx) => {
              const songImg = song.image || defaultImg;
              const artistName = song.artist || 'Unknown Artist';
              const liked = isTrackLiked(song.name, artistName);
              const isThis = isTrackPlayingMatch(currentTrack, {
                id: song.id,
                track: song.name,
                artist: artistName,
              });

              const handleChartPlay = () => {
                if (isThis) {
                  if (isPlaying || isPlayerLoading) pauseMusic();
                  else resumeMusic();
                } else {
                  playMusic(song.name, artistName, songImg, songsQueue, idx);
                }
              };

              return (
                <div key={song.id || `${song.name}-${idx}`} className={`track-item ${isThis ? 'track-item-playing' : ''}`}>
                  <span className={`chart-song-rank ${idx < 3 ? 'chart-song-rank-top' : ''}`}>
                    #{song.rank || idx + 1}
                  </span>
                  <div className="track-thumbnail-wrap" onClick={handleChartPlay}>
                    <img
                      src={songImg}
                      className="track-thumbnail-img"
                      alt={song.name}
                      onError={(e) => { e.target.onerror = null; e.target.src = defaultImg; }}
                    />
                  </div>
                  <div className="track-info" onClick={handleChartPlay}>
                    <div className="track-name">
                      <span>{song.name}</span>
                    </div>
                    <div className="track-stats">
                      <i className="fas fa-microphone"></i> {artistName}
                      {song.album && ` • ${song.album}`}
                    </div>
                  </div>
                  <div className="track-actions">
                    <i
                      className={`${liked ? 'fas' : 'far'} fa-heart`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleTrackLike(song.name, artistName, songImg);
                      }}
                      style={{ color: liked ? 'var(--neon-pink)' : 'var(--text-muted)', cursor: 'pointer', fontSize: '17px' }}
                      title={liked ? 'Unlike' : 'Like Song'}
                    ></i>
                    <i
                      className="fas fa-plus"
                      onClick={(e) => {
                        e.stopPropagation();
                        openModal('addToPl', { track: song.name, artist: artistName, image: songImg });
                      }}
                      style={{ color: 'var(--text-muted)', cursor: 'pointer', fontSize: '15px' }}
                      title="Add to Playlist"
                    ></i>
                    <i
                      className="fas fa-list-ol"
                      onClick={(e) => {
                        e.stopPropagation();
                        addToQueue({ track: song.name, artist: artistName, image: songImg, id: song.id || '' });
                      }}
                      style={{ color: 'var(--text-muted)', cursor: 'pointer', fontSize: '14px' }}
                      title="Add to Queue"
                    ></i>
                    <a
                      href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${song.name} ${artistName}`)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="yt-link"
                      title="Watch on YouTube"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <i className="fab fa-youtube"></i>
                    </a>
                    <div className="track-play" onClick={handleChartPlay} title={isThis && isPlaying ? 'Pause' : isThis && isPlayerLoading ? 'Loading...' : 'Play'}>
                      <i className={`fas ${isThis && isPlayerLoading ? 'fa-spinner fa-spin' : isThis && isPlaying ? 'fa-pause' : 'fa-play'}`}></i>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

