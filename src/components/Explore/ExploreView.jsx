import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useUI } from '../../context/UIContext';
import { usePlayer } from '../../context/PlayerContext';
import { useLibrary, userApiFetch } from '../../context/LibraryContext';
import { useAuth } from '../../context/AuthContext';
import { isTrackPlayingMatch } from '../../utils/trackMatch';
import { useCollectionPageSize } from '../../hooks/useCollectionPageSize';

export default function ExploreView() {
  const [activeCategory, setActiveCategory] = useState('All');
  const [popularSongs, setPopularSongs] = useState([]);
  const [recentSongs, setRecentSongs] = useState([]);
  const [bhojpuriSongs, setBhojpuriSongs] = useState([]);
  const [bengaliSongs, setBengaliSongs] = useState([]);
  const [reelsSongs, setReelsSongs] = useState([]);
  const [ostSongs, setOstSongs] = useState([]);
  const [radioStations, setRadioStations] = useState([]);
  const [allPlaylists, setAllPlaylists] = useState([]);
  const [allAlbums, setAllAlbums] = useState([]);
  const [spotlights, setSpotlights] = useState([]);
  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [spotlightHoverPaused, setSpotlightHoverPaused] = useState(false);
  const spotlightTouchStartXRef = useRef(null);
  const [forYou, setForYou] = useState({ topPlayed: [], favoriteArtists: [] });

  const [visiblePopularCount, setVisiblePopularCount] = useState(8);
  const [visibleRecentCount, setVisibleRecentCount] = useState(8);
  const [visibleBhojpuriCount, setVisibleBhojpuriCount] = useState(8);
  const [visibleBengaliCount, setVisibleBengaliCount] = useState(8);
  const [visibleReelsCount, setVisibleReelsCount] = useState(8);
  const [visibleOstCount, setVisibleOstCount] = useState(8);
  const [playlistPages, setPlaylistPages] = useState(1);
  const [albumPages, setAlbumPages] = useState(1);
  const { initialCount: collectionPageSize } = useCollectionPageSize();
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const { openModal, showToast, setCurrentView, setPendingArtistSearch } = useUI();
  const {
    playMusic,
    playRadioStation,
    addToQueue,
    currentTrack,
    isPlaying,
    isLoading: isPlayerLoading,
    isShuffle,
    setShuffleEnabled,
    playbackSource,
    activeQueueContext,
    pauseMusic,
    resumeMusic,
    prefetchTracks,
    recentlyPlayed,
    clearRecentlyPlayed,
  } = usePlayer();
  const { library, isTrackLiked, toggleTrackLike } = useLibrary();
  const { user, accessToken, authReady } = useAuth();

  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    userApiFetch('/api/user/for-you', {}, accessToken)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.success) {
          setForYou({
            topPlayed: data.topPlayed || [],
            favoriteArtists: data.favoriteArtists || [],
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.id, accessToken, recentlyPlayed.length, library.likedTracks?.length]);

  const categories = [
    { label: 'All', text: 'All', icon: 'fa-globe' },
    { label: 'Trending', text: 'Trending', icon: 'fa-fire' },
    { label: 'Instagram Trending', text: 'Instagram Trending', icon: 'fa-hashtag' },
    { label: 'Drama OSTs', text: 'Drama OSTs', icon: 'fa-theater-masks' },
    { label: 'Bhojpuri', text: 'Bhojpuri', icon: 'fa-music' },
    { label: 'Bengali', text: 'Bengali', icon: 'fa-music' },
    { label: 'Romance', text: 'Romance', icon: 'fa-heart' },
    { label: 'Punjabi', text: 'Punjabi', icon: 'fa-drum' },
    { label: 'Lo-Fi', text: 'Lo-Fi Chill', icon: 'fa-moon' },
    { label: '90s & 2000s', text: '90s & 2000s Hits', icon: 'fa-record-vinyl' },
    { label: 'Party', text: 'Party & Dance', icon: 'fa-bolt' },
    { label: 'Sad Hits', text: 'Sad & Soul', icon: 'fa-cloud-rain' },
    { label: 'Devotional & Sufi', text: 'Devotional & Sufi', icon: 'fa-om' },
  ];

  const loadExploreFeed = async (isRefresh = false) => {
    if (isRefresh) setIsRefreshing(true);
    else setIsLoading(true);
    try {
      const featuredUrl = isRefresh ? `/api/saavn/featured?refresh=1&shuffle=1&_t=${Date.now()}` : '/api/saavn/featured';
      const [res, radioRes] = await Promise.all([
        fetch(featuredUrl),
        isRefresh ? Promise.resolve(null) : fetch('/api/radio/stations').catch(() => null),
      ]);
      const data = await res.json();
      if (data.success) {
        setPopularSongs(data.popularSongs || []);
        setRecentSongs(data.recentSongs || []);
        setBhojpuriSongs(data.bhojpuriSongs || []);
        setBengaliSongs(data.bengaliSongs || []);
        setReelsSongs(data.reelsSongs || []);
        setOstSongs(data.ostSongs || []);
        setAllPlaylists(data.playlists || []);
        setAllAlbums(data.albums || []);
        const nextSpotlights = Array.isArray(data.spotlights) && data.spotlights.length > 0
          ? data.spotlights
          : data.spotlight
          ? [data.spotlight]
          : [];
        setSpotlights(nextSpotlights);
        setSpotlightIndex(0);
        prefetchTracks?.([
          ...(nextSpotlights[0]?.songs || []).slice(0, 3),
          ...(nextSpotlights[1]?.songs || []).slice(0, 2),
          ...(data.popularSongs || []).slice(0, 4),
          ...(data.recentSongs || []).slice(0, 4),
          ...(data.reelsSongs || []).slice(0, 3),
          ...(data.ostSongs || []).slice(0, 2),
        ], 13);
        if (isRefresh) {
          showToast?.('Fresh Feed Loaded!', 'Rotated new trending tracks to the top', 'success');
        }
      }
      if (radioRes) {
        const rData = await radioRes.json().catch(() => ({}));
        if (rData.success && Array.isArray(rData.stations)) {
          setRadioStations(rData.stations);
        }
      }
    } catch (err) {
      console.warn('Failed to load explore:', err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadExploreFeed(false);
  }, []);

  const smartMix = useMemo(() => {
    const now = new Date();
    const hr = now.getHours();
    const daySeed = now.getDate() * 31 + hr;

    const toTrack = (s) =>
      s && (s.title || s.track)
        ? {
            id: s.id || '',
            title: s.title || s.track,
            artist: s.artist || '',
            image: s.image || '',
            duration: s.duration || '',
          }
        : null;

    const normKey = (s) =>
      String(s.title || '')
        .toLowerCase()
        .replace(/\(.*?\)|\[.*?\]/g, '')
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 28);

    const popularTracks = popularSongs.map(toTrack).filter(Boolean);
    const popularKeys = new Set(popularTracks.map(normKey));

    const buildCuratedMix = (buckets, moodPattern) => {
      const sortByMood = (arr) => {
        const mapped = (arr || []).map(toTrack).filter(Boolean);
        if (!moodPattern || mapped.length <= 1) return mapped;
        const moodMatches = [];
        const rest = [];
        for (const item of mapped) {
          if (moodPattern.test(`${item.title} ${item.artist}`)) moodMatches.push(item);
          else rest.push(item);
        }
        return [...moodMatches, ...rest];
      };

      // Pick 1-2 mood-matched Popular songs (never Popular #1/#2/#3 line-wise at the top)
      const moodPopular = sortByMood(popularTracks.slice(1)).concat(popularTracks.slice(0, 1));
      const pickedPopular = [];
      const pickedPopularKeys = new Set();
      for (let idx = 0; idx < moodPopular.length && pickedPopular.length < 2; idx++) {
        const offsetIdx = (idx * 2 + (daySeed % Math.max(1, moodPopular.length))) % moodPopular.length;
        const cand = moodPopular[offsetIdx];
        const k = cand ? normKey(cand) : '';
        if (k && !pickedPopularKeys.has(k)) {
          pickedPopularKeys.add(k);
          pickedPopular.push(cand);
        }
      }

      const normalizedBuckets = buckets.map(sortByMood);
      const nonPopular = [];
      const seen = new Set(pickedPopularKeys);
      const maxLen = Math.max(0, ...normalizedBuckets.map((b) => b.length));

      for (let i = 0; i < maxLen && nonPopular.length < 16; i++) {
        for (let b = 0; b < normalizedBuckets.length; b++) {
          const bucket = normalizedBuckets[(b + (daySeed % Math.max(1, normalizedBuckets.length))) % normalizedBuckets.length];
          const item = bucket[i];
          if (!item) continue;
          const k = normKey(item);
          if (!k || seen.has(k) || popularKeys.has(k)) continue;
          seen.add(k);
          nonPopular.push(item);
          if (nonPopular.length >= 16) break;
        }
      }

      // Weave the 1-2 mood-matched Popular songs into slots #4 and #10 instead of Popular 1..8 order
      const finalMix = [...nonPopular.slice(0, 14)];
      if (pickedPopular[0]) {
        finalMix.splice(Math.min(3, finalMix.length), 0, pickedPopular[0]);
      }
      if (pickedPopular[1]) {
        finalMix.splice(Math.min(9, finalMix.length), 0, pickedPopular[1]);
      }

      // Backfill only if total pool was small
      if (finalMix.length < 16) {
        for (const cand of moodPopular) {
          const k = normKey(cand);
          if (k && !seen.has(k) && !pickedPopularKeys.has(k)) {
            seen.add(k);
            finalMix.push(cand);
            if (finalMix.length >= 16) break;
          }
        }
      }

      return finalMix.slice(0, 16);
    };

    const liked = library.likedTracks || [];
    const topRepeats = forYou.topPlayed || [];

    if (hr >= 5 && hr < 12) {
      return {
        title: 'Morning Fresh Mix',
        subtitle: 'Acoustic, romantic & uplifting hits to start your day',
        icon: 'fa-sun',
        gradient: 'linear-gradient(135deg, rgba(251, 191, 36, 0.22), rgba(0, 242, 254, 0.14))',
        pool: buildCuratedMix(
          [recentSongs.slice(2), ostSongs, liked, reelsSongs, bengaliSongs],
          /acoustic|love|ishq|dil|subah|morning|lofi|unplugged|raataan|arijit|pritam|jubin/i
        ),
      };
    }
    if (hr >= 12 && hr < 17) {
      return {
        title: 'Afternoon Energy Mix',
        subtitle: 'Upbeat Bollywood, Punjabi, Reels & Bhojpuri power anthems',
        icon: 'fa-bolt',
        gradient: 'linear-gradient(135deg, rgba(0, 242, 254, 0.2), rgba(59, 130, 246, 0.16))',
        pool: buildCuratedMix(
          [reelsSongs, bhojpuriSongs, topRepeats, recentSongs.slice(2)],
          /dance|party|tauba|aayi|stree|punjabi|badshah|diljit|bhojpuri|rebel|energy/i
        ),
      };
    }
    if (hr >= 17 && hr < 21) {
      return {
        title: 'Evening Drive Mix',
        subtitle: 'Sunset melodies & highway favorites curated for right now',
        icon: 'fa-car-side',
        gradient: 'linear-gradient(135deg, rgba(255, 8, 68, 0.2), rgba(249, 115, 22, 0.16))',
        pool: buildCuratedMix(
          [ostSongs, recentSongs.slice(1), reelsSongs, liked, bengaliSongs],
          /drive|shaam|ishq|humsafar|sajni|khuda|musht|tere|arijit|mithoon|sachet/i
        ),
      };
    }
    return {
      title: 'Late Night Chill Mix',
      subtitle: 'Soulful, slow & midnight favorites for calm listening',
      icon: 'fa-moon',
      gradient: 'linear-gradient(135deg, rgba(139, 92, 246, 0.24), rgba(0, 242, 254, 0.14))',
      pool: buildCuratedMix(
        [ostSongs, bengaliSongs, liked, topRepeats, recentSongs.slice(2)],
        /lofi|chill|night|sad|dard|soul|sufi|acoustic|unplugged|ost|ishq|khuda/i
      ),
    };
  }, [
    popularSongs,
    recentSongs,
    bhojpuriSongs,
    bengaliSongs,
    reelsSongs,
    ostSongs,
    forYou.topPlayed,
    library.likedTracks,
  ]);

  const smartMixPool = smartMix.pool.filter((s) => s && s.title);
  const isSmartMixTrackActive = activeQueueContext === 'smartMix' && Boolean(currentTrack);
  const isSmartMixPlaying = isSmartMixTrackActive && isPlaying;
  const isSmartMixLoading = isSmartMixTrackActive && isPlayerLoading;

  const smartMixCovers = [];
  const seenMixCover = new Set();
  for (const s of smartMixPool) {
    if (s.image && !seenMixCover.has(s.image)) {
      seenMixCover.add(s.image);
      smartMixCovers.push(s.image);
      if (smartMixCovers.length === 4) break;
    }
  }

  const handlePlaySmartMix = (shuffleFirst = false) => {
    if (smartMixPool.length === 0) return;
    if (!shuffleFirst) {
      if (isSmartMixPlaying || isSmartMixLoading) {
        pauseMusic();
        return;
      }
      if (isSmartMixTrackActive) {
        resumeMusic();
        return;
      }
    }
    const shouldShuffle = shuffleFirst || isShuffle;
    const list = shouldShuffle ? [...smartMixPool].sort(() => Math.random() - 0.5) : smartMixPool;
    const queue = list.map((s) => ({ track: s.title, artist: s.artist, image: s.image || '', id: s.id || '' }));
    playMusic(queue[0].track, queue[0].artist, queue[0].image, queue, 0, 'smartMix');
  };

  const handleSmartMixShuffleToggle = () => {
    if (smartMixPool.length === 0) return;
    if (!isShuffle) {
      setShuffleEnabled(true);
      if (!isSmartMixTrackActive) {
        handlePlaySmartMix(true);
        showToast?.('Shuffle ON • Playing Mix', '', 'info');
      } else {
        showToast?.('Shuffle ON', 'Next mix tracks will play randomly', 'info');
      }
    } else {
      setShuffleEnabled(false);
      showToast?.('Shuffle OFF', 'Mix will play in order', 'info');
    }
  };

  const handleCategoryChange = (cat) => {
    setActiveCategory(cat);
    setVisiblePopularCount(8);
    setVisibleRecentCount(8);
    setVisibleBhojpuriCount(8);
    setVisibleBengaliCount(8);
    setVisibleReelsCount(8);
    setVisibleOstCount(8);
    setPlaylistPages(1);
    setAlbumPages(1);
  };

  const filterSongs = (songs) => {
    if (activeCategory === 'All') return songs;
    const cat = activeCategory.toLowerCase();
    if (cat === 'bhojpuri' && bhojpuriSongs.length > 0) return bhojpuriSongs;
    if (cat === 'bengali' && bengaliSongs.length > 0) return bengaliSongs;
    if (cat === 'instagram trending' && reelsSongs.length > 0) return reelsSongs;
    if (cat === 'drama osts' && ostSongs.length > 0) return ostSongs;
    const matched = songs.filter((s) => {
      const str = `${s.title} ${s.artist}`.toLowerCase();
      if (cat === 'trending') return true;
      if (cat === 'drama osts' && /ost|original score|khuda aur|humsafar|musht|tere bin|ishq murshid|yashal/i.test(str)) return true;
      if (cat === 'bhojpuri' && /bhojpuri|pawan singh|khesari|shilpi raj|neelkamal|ritesh pandey|kallu|lahanga/i.test(str)) return true;
      if (cat === 'bengali' && /bengali|bangla|lal shari|bulbuli|anupam roy|iman chakraborty|lagnajita|bojhena|boba tunnel|preme pora/i.test(str)) return true;
      if (cat === 'romance' && /love|ishq|pyaar|dil|arijit|mithoon|sachet|jaan|romantic/i.test(str)) return true;
      if (cat === 'punjabi' && /punjabi|sidhu|karan|diljit|ap dhillon|shubh|jass/i.test(str)) return true;
      if (cat === 'lo-fi' && /lofi|lo-fi|chill|acoustic|unplugged|midnight/i.test(str)) return true;
      if (cat === '90s & 2000s' && /90s|2000s|retro|kumar|udit|alka|sonu/i.test(str)) return true;
      if (cat === 'party' && /party|dance|badshah|honey|tauba|aayi nai|jhoome|stree/i.test(str)) return true;
      if (cat === 'sad hits' && /sad|dard|juda|bewafa|tujhe/i.test(str)) return true;
      if (cat === 'devotional & sufi' && /sufi|bhakti|shiva|ram|krishna|ali/i.test(str)) return true;
      return str.includes(cat);
    });
    return matched.length > 0 ? matched : songs;
  };

  const bhojpuriQueue = bhojpuriSongs.map((s) => ({
    track: s.title,
    artist: s.artist,
    image: s.image || '',
    id: s.id || '',
  }));
  const visibleBhojpuriSongs = bhojpuriSongs.slice(0, visibleBhojpuriCount);
  const bengaliQueue = bengaliSongs.map((s) => ({
    track: s.title,
    artist: s.artist,
    image: s.image || '',
    id: s.id || '',
  }));
  const visibleBengaliSongs = bengaliSongs.slice(0, visibleBengaliCount);

  const ostQueue = ostSongs.map((s) => ({
    track: s.title,
    artist: s.artist,
    image: s.image || '',
    id: s.id || '',
  }));
  const visibleOstSongs = ostSongs.slice(0, visibleOstCount);

  const reelsQueue = reelsSongs.map((s) => ({
    track: s.title,
    artist: s.artist,
    image: s.image || '',
    id: s.id || '',
  }));
  const visibleReelsSongs = reelsSongs.slice(0, visibleReelsCount);

  const renderCuratedTrackHub = ({ id, gridId, title, icon, iconColor, songs, visibleSongs, queue, visibleCount, onLoadMore, onExplore, exploreLabel, loadMoreLabel }) => {
    if (!songs || songs.length === 0) return null;
    return (
      <div className="music-section" id={id} style={{ marginTop: '40px' }}>
        <div className="section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div className="section-title">
            <i className={`fas ${icon}`} style={{ color: iconColor }}></i> {title}
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              className="mini-action-btn"
              onClick={() => playMusic(queue[0].track, queue[0].artist, queue[0].image, queue, 0)}
              title={`Play All ${title}`}
            >
              <i className="fas fa-play"></i> Play All
            </button>
            <button
              className="mini-action-btn"
              onClick={onExplore}
              title={`View All ${title}`}
            >
              <i className="fas fa-compass"></i> {exploreLabel}
            </button>
          </div>
        </div>
        <div className="track-results-grid" id={gridId}>
          {visibleSongs.map((song, idx) => renderSongItem(song, idx, queue))}
        </div>
        {songs.length > visibleCount && (
          <div className="load-more-wrap" style={{ display: 'flex', marginTop: '20px' }}>
            <button className="load-more-btn" onClick={onLoadMore}>
              <span>{loadMoreLabel}</span>
              <i className="fas fa-chevron-down"></i>
            </button>
            <span className="load-more-counter">
              Showing {visibleSongs.length} of {songs.length} Songs
            </span>
          </div>
        )}
      </div>
    );
  };

  const filteredPopular = filterSongs(popularSongs);
  const filteredRecent = filterSongs(recentSongs);

  const filteredPlaylists =
    activeCategory === 'All'
      ? allPlaylists
      : allPlaylists.filter(
          (p) => (p.category || '').toLowerCase() === activeCategory.toLowerCase()
        );

  const filteredAlbums =
    activeCategory === 'All'
      ? allAlbums
      : allAlbums.filter(
          (a) => (a.category || '').toLowerCase() === activeCategory.toLowerCase()
        );

  const visiblePopularSongs = filteredPopular.slice(0, visiblePopularCount);
  const visibleRecentSongs = filteredRecent.slice(0, visibleRecentCount);
  const visiblePlaylistsCount = playlistPages * collectionPageSize;
  const visibleAlbumsCount = albumPages * collectionPageSize;
  const visiblePlaylists = filteredPlaylists.slice(0, visiblePlaylistsCount);
  const visibleAlbums = filteredAlbums.slice(0, visibleAlbumsCount);

  const popularQueue = filteredPopular.map((s) => ({
    track: s.title,
    artist: s.artist,
    image: s.image || '',
    id: s.id || '',
  }));

  const recentQueue = filteredRecent.map((s) => ({
    track: s.title,
    artist: s.artist,
    image: s.image || '',
    id: s.id || '',
  }));

  const isTrackMatch = (title, artist = '', id = '') =>
    isTrackPlayingMatch(currentTrack, { id, track: title, artist });

  const activeSpotlights = useMemo(() => {
    if (activeCategory === 'All') {
      return spotlights.filter((s) => s && s.title);
    }
    const catSlides = [];
    const catUpper = activeCategory.toUpperCase();
    if (filteredPopular.length > 0) {
      const topCatSong = filteredPopular[0];
      catSlides.push({
        type: 'song',
        badge: `${catUpper} #1 HIT SONG`,
        tagText: 'TOP HIT',
        id: topCatSong.id || '',
        title: topCatSong.title,
        artist: topCatSong.artist || activeCategory,
        year: '2026',
        image: topCatSong.image || '',
        category: activeCategory,
        songs: filteredPopular.slice(0, 8),
      });
    }
    if (filteredPlaylists.length > 0) {
      const topCatPl = filteredPlaylists[0];
      catSlides.push({
        type: 'playlist',
        badge: `${catUpper} PLAYLIST`,
        tagText: 'PLAYLIST',
        id: topCatPl.id,
        title: topCatPl.title,
        artist: `${topCatPl.count ? `${topCatPl.count} Tracks` : activeCategory}`,
        year: '2026',
        image: topCatPl.image || '',
        category: activeCategory,
        songs: [],
      });
    }
    if (filteredAlbums.length > 0) {
      const topCatAlb = filteredAlbums[0];
      catSlides.push({
        type: 'album',
        badge: `${catUpper} ALBUM`,
        tagText: 'ALBUM',
        id: topCatAlb.id,
        title: topCatAlb.title,
        artist: topCatAlb.artist || activeCategory,
        year: topCatAlb.year || '',
        image: topCatAlb.image || '',
        category: activeCategory,
        songs: [],
      });
    }
    return catSlides;
  }, [activeCategory, spotlights, filteredPopular, filteredPlaylists, filteredAlbums]);

  const safeSpotlightIdx = activeSpotlights.length > 0 ? spotlightIndex % activeSpotlights.length : 0;
  const currentSpotlight = activeSpotlights[safeSpotlightIdx] || null;

  useEffect(() => {
    setSpotlightIndex(0);
  }, [activeCategory]);

  useEffect(() => {
    if (isLoading || activeSpotlights.length <= 1 || spotlightHoverPaused) return;
    const timer = setInterval(() => {
      setSpotlightIndex((prev) => (prev + 1) % activeSpotlights.length);
    }, 5500);
    return () => clearInterval(timer);
  }, [isLoading, activeSpotlights.length, spotlightHoverPaused]);

  const spotlightContext = currentSpotlight?.id
    ? `spotlight:${currentSpotlight.type}:${currentSpotlight.id}`
    : `spotlight:${currentSpotlight?.type || 'all'}`;
  const isSpotlightTrackActive =
    Boolean(currentSpotlight && currentTrack) &&
    (activeQueueContext === spotlightContext ||
      (currentSpotlight.type === 'song' &&
        isTrackMatch(currentSpotlight.title, currentSpotlight.artist, currentSpotlight.id)) ||
      (Array.isArray(currentSpotlight.songs) &&
        currentSpotlight.songs.length > 0 &&
        currentSpotlight.songs.some((s) => isTrackMatch(s.title, s.artist, s.id))));
  const isSpotlightPlaying = isSpotlightTrackActive && isPlaying;
  const isSpotlightLoading = isSpotlightTrackActive && isPlayerLoading;

  const handlePlaySpotlight = async () => {
    if (!currentSpotlight) return;
    if (isSpotlightPlaying || isSpotlightLoading) {
      pauseMusic();
      return;
    }
    if (isSpotlightTrackActive) {
      resumeMusic();
      return;
    }
    let tracks = Array.isArray(currentSpotlight.songs) ? currentSpotlight.songs : [];
    if (tracks.length === 0 && (currentSpotlight.type === 'album' || currentSpotlight.type === 'playlist')) {
      try {
        const apiUrl =
          currentSpotlight.type === 'album'
            ? `/api/saavn/album?id=${encodeURIComponent(currentSpotlight.id || '')}&title=${encodeURIComponent(currentSpotlight.title || '')}&artist=${encodeURIComponent(currentSpotlight.artist || '')}`
            : `/api/saavn/playlist?id=${encodeURIComponent(currentSpotlight.id || '')}&title=${encodeURIComponent(currentSpotlight.title || '')}`;
        const res = await fetch(apiUrl);
        const data = await res.json();
        if (data.success && Array.isArray(data.songs) && data.songs.length > 0) {
          tracks = data.songs;
        }
      } catch (e) {}
    }
    if (tracks.length === 0) {
      handleOpenSpotlight();
      return;
    }
    const queue = tracks.map((s) => ({
      track: s.title,
      artist: s.artist || currentSpotlight.artist || 'Various Artists',
      image: s.image || currentSpotlight.image || '',
      id: s.id || '',
    }));
    playMusic(queue[0].track, queue[0].artist, queue[0].image, queue, 0, spotlightContext);
  };

  const handleOpenSpotlight = () => {
    if (!currentSpotlight) return;
    if (currentSpotlight.type === 'album' || currentSpotlight.type === 'playlist') {
      openModal('collection', {
        type: currentSpotlight.type,
        id: currentSpotlight.id,
        title: currentSpotlight.title,
        artist: currentSpotlight.artist,
        image: currentSpotlight.image,
      });
    } else if (Array.isArray(currentSpotlight.songs) && currentSpotlight.songs.length > 0) {
      openModal('collection', {
        type: 'smartMix',
        title: currentSpotlight.badge || 'New Drops',
        subtitle: `${currentSpotlight.songs.length} Trending Tracks`,
        image: currentSpotlight.image,
        tracks: currentSpotlight.songs,
      });
    }
  };

  const handleSpotlightPrev = () => {
    if (activeSpotlights.length <= 1) return;
    setSpotlightIndex((prev) => (prev - 1 + activeSpotlights.length) % activeSpotlights.length);
  };

  const handleSpotlightNext = () => {
    if (activeSpotlights.length <= 1) return;
    setSpotlightIndex((prev) => (prev + 1) % activeSpotlights.length);
  };

  const handlePlaySong = (song, queue, idx) => {
    const isCurrent = isTrackMatch(song.title || song.track, song.artist, song.id);
    if (isCurrent) {
      if (isPlaying || isPlayerLoading) {
        pauseMusic();
      } else {
        resumeMusic();
      }
    } else {
      playMusic(song.title, song.artist, song.image, queue, idx);
    }
  };

  const formatDuration = (d) => {
    if (!d) return '';
    const sec = parseInt(d, 10);
    if (isNaN(sec)) return d;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const renderSongItem = (song, idx, queue) => {
    const isThis = isTrackMatch(song.title, song.artist, song.id);
    const liked = isTrackLiked(song.title, song.artist);
    const songImg =
      song.image ||
      'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';

    return (
      <div
        key={song.id || `${song.title}-${idx}`}
        className={`track-item ${isThis ? 'track-item-playing' : ''}`}
      >
        <div
          className="track-thumbnail-wrap"
          onClick={() => handlePlaySong(song, queue, idx)}
        >
          <img
            src={songImg}
            className="track-thumbnail-img"
            alt={song.title}
            onError={(e) => {
              e.target.onerror = null;
              e.target.src =
                'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
            }}
          />
        </div>
        <div
          className="track-info"
          onClick={() => handlePlaySong(song, queue, idx)}
        >
          <div className="track-name">
            <span>
              {idx + 1}. {song.title}
            </span>
            {isThis && isPlaying && (
              <div
                className="equalizer-waves"
                style={{ display: 'inline-flex', marginLeft: '6px', height: '13px' }}
              >
                <span></span>
                <span></span>
                <span></span>
                <span></span>
              </div>
            )}
          </div>
          <div className="track-stats">
            <i className="fas fa-microphone"></i> {song.artist}
            {song.duration && (
              <>
                {' '}• <i className="fas fa-clock"></i> {formatDuration(song.duration)}
              </>
            )}
          </div>
        </div>
        <div className="track-actions">
          <i
            className={`${liked ? 'fas' : 'far'} fa-heart`}
            onClick={(e) => {
              e.stopPropagation();
              toggleTrackLike(song.title, song.artist, songImg);
            }}
            style={{
              color: liked ? 'var(--neon-pink)' : 'var(--text-muted)',
              cursor: 'pointer',
              fontSize: '17px',
            }}
            title={liked ? 'Unlike' : 'Like Song'}
          ></i>
          <i
            className="fas fa-plus"
            onClick={(e) => {
              e.stopPropagation();
              openModal('addToPl', { track: song.title, artist: song.artist, image: songImg });
            }}
            style={{ color: 'var(--text-muted)', cursor: 'pointer', fontSize: '15px' }}
            title="Add to Playlist"
          ></i>
          <i
            className="fas fa-list-ol"
            onClick={(e) => {
              e.stopPropagation();
              addToQueue({ track: song.title, artist: song.artist, image: songImg, id: song.id || '' });
            }}
            style={{ color: 'var(--text-muted)', cursor: 'pointer', fontSize: '14px' }}
            title="Add to Queue"
          ></i>
          <a
            href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${song.title} ${song.artist || ''}`)}`}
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
            onClick={() => handlePlaySong(song, queue, idx)}
            title={isThis && isPlaying ? 'Pause' : isThis && isPlayerLoading ? 'Loading... (tap to cancel)' : 'Play'}
          >
            <i className={isThis && isPlayerLoading ? 'fas fa-spinner fa-spin' : isThis && isPlaying ? 'fas fa-pause' : 'fas fa-play'}></i>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div id="exploreView">
      {/* New Release & Trending Spotlight Carousel at Top of Explore */}
      {!isLoading && currentSpotlight && (
        <div
          id="newReleaseSpotlight"
          className={`spotlight-banner ${isSpotlightTrackActive ? 'spotlight-banner-active' : ''}`}
          onMouseEnter={() => setSpotlightHoverPaused(true)}
          onMouseLeave={() => setSpotlightHoverPaused(false)}
          onTouchStart={(e) => {
            spotlightTouchStartXRef.current = e.touches?.[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            const startX = spotlightTouchStartXRef.current;
            const endX = e.changedTouches?.[0]?.clientX ?? null;
            spotlightTouchStartXRef.current = null;
            if (startX === null || endX === null) return;
            const dx = endX - startX;
            if (Math.abs(dx) > 45) {
              if (dx < 0) handleSpotlightNext();
              else handleSpotlightPrev();
            }
          }}
        >
          {currentSpotlight.image && (
            <div
              className="spotlight-backdrop"
              style={{ backgroundImage: `url("${currentSpotlight.image}")` }}
              aria-hidden="true"
            />
          )}
          <div className="spotlight-inner spotlight-slide-animate" key={`${activeCategory}-${safeSpotlightIdx}-${currentSpotlight.id || currentSpotlight.title}`}>
            <div className="spotlight-left">
              <div
                className="spotlight-cover-wrap"
                onClick={handleOpenSpotlight}
                title={`Open ${currentSpotlight.title}`}
              >
                <img
                  src={currentSpotlight.image || '/icon-192.png'}
                  alt={currentSpotlight.title}
                  className="spotlight-cover-img"
                />
                <span className="spotlight-cover-pill">
                  <i className="fas fa-fire"></i> {currentSpotlight.tagText || 'NEW'}
                </span>
              </div>
              <div className="spotlight-meta">
                <div className="spotlight-badge">
                  <i
                    className={`fas ${
                      currentSpotlight.type === 'playlist'
                        ? 'fa-list-ul'
                        : currentSpotlight.type === 'song'
                        ? 'fa-music'
                        : 'fa-fire'
                    }`}
                  ></i>{' '}
                  {currentSpotlight.badge || 'NEW RELEASE SPOTLIGHT'}
                  {currentSpotlight.year ? ` • ${currentSpotlight.year}` : ''}
                </div>
                <h2 className="spotlight-title" onClick={handleOpenSpotlight}>
                  {currentSpotlight.title}
                </h2>
                <p className="spotlight-artist">
                  {currentSpotlight.artist}
                  {currentSpotlight.songs?.length > 0 && currentSpotlight.type === 'album'
                    ? ` • ${currentSpotlight.songs.length} Tracks`
                    : ''}
                </p>
                {Array.isArray(currentSpotlight.songs) && currentSpotlight.songs.length > 0 && (
                  <div className="spotlight-tracks-preview">
                    {currentSpotlight.songs.slice(0, 3).map((s, idx) => (
                      <span key={s.id || idx} className="spotlight-track-chip">
                        {idx + 1}. {s.title}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="spotlight-actions">
              <button
                type="button"
                id="spotlightPlayBtn"
                className={`spotlight-play-btn ${isSpotlightPlaying ? 'is-playing' : ''}`}
                onClick={handlePlaySpotlight}
              >
                <i className={`fas ${isSpotlightLoading ? 'fa-spinner fa-spin' : isSpotlightPlaying ? 'fa-pause' : 'fa-play'}`}></i>{' '}
                {isSpotlightLoading
                  ? 'Loading...'
                  : isSpotlightPlaying
                  ? 'Pause'
                  : isSpotlightTrackActive
                  ? 'Resume'
                  : currentSpotlight.type === 'playlist'
                  ? 'Play Playlist'
                  : currentSpotlight.type === 'song'
                  ? 'Play Song'
                  : 'Play Now'}
              </button>
              <button
                type="button"
                id="spotlightOpenBtn"
                className="mini-action-btn spotlight-open-btn"
                onClick={handleOpenSpotlight}
                title="View tracks"
              >
                <i
                  className={`fas ${
                    currentSpotlight.type === 'playlist'
                      ? 'fa-list-ul'
                      : currentSpotlight.type === 'song'
                      ? 'fa-bolt'
                      : 'fa-compact-disc'
                  }`}
                ></i>{' '}
                {currentSpotlight.type === 'playlist'
                  ? 'View Playlist'
                  : currentSpotlight.type === 'song'
                  ? 'View Drops'
                  : 'View Album'}
              </button>
            </div>
          </div>

          {activeSpotlights.length > 1 && (
            <div className="spotlight-carousel-bar">
              <div className="spotlight-dots" role="tablist" aria-label="Spotlight slides">
                {activeSpotlights.map((sl, idx) => (
                  <button
                    key={`${sl.type}-${sl.id || idx}`}
                    type="button"
                    role="tab"
                    aria-selected={idx === safeSpotlightIdx}
                    aria-label={sl.badge || `Slide ${idx + 1}`}
                    className={`spotlight-dot ${idx === safeSpotlightIdx ? 'active' : ''}`}
                    onClick={() => setSpotlightIndex(idx)}
                  />
                ))}
                <span className="spotlight-slide-counter">
                  {safeSpotlightIdx + 1}/{activeSpotlights.length} •{' '}
                  {currentSpotlight.type === 'album'
                    ? 'Album'
                    : currentSpotlight.type === 'playlist'
                    ? 'Playlist'
                    : 'Song'}
                </span>
              </div>
              <div className="spotlight-nav-arrows">
                <button
                  type="button"
                  id="spotlightPrevBtn"
                  className="spotlight-nav-btn"
                  onClick={handleSpotlightPrev}
                  aria-label="Previous spotlight"
                  title="Previous"
                >
                  <i className="fas fa-chevron-left"></i>
                </button>
                <button
                  type="button"
                  id="spotlightNextBtn"
                  className="spotlight-nav-btn"
                  onClick={handleSpotlightNext}
                  aria-label="Next spotlight"
                  title="Next"
                >
                  <i className="fas fa-chevron-right"></i>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Category Quick Filters */}
      <div className="explore-category-bar" id="exploreCategoryBar">
        {categories.map((c) => (
          <button
            key={c.label}
            className={`explore-chip ${activeCategory === c.label ? 'active' : ''}`}
            onClick={() => handleCategoryChange(c.label)}
          >
            <i className={`fas ${c.icon}`}></i> {c.text}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="music-section" style={{ paddingTop: '10px' }}>
          <div className="section-header">
            <div className="section-title">
              <i className="fas fa-fire" style={{ color: 'var(--neon-pink)' }}></i> Popular Songs &amp; Smart Mixes
            </div>
          </div>
          <div className="explore-skeleton-grid" aria-busy="true">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="explore-skeleton-card">
                <div className="explore-skeleton-thumb"></div>
                <div className="explore-skeleton-lines">
                  <span></span>
                  <span></span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* Time-of-Day Smart Mix Hero Card */}
          {activeCategory === 'All' && smartMixPool.length > 0 && (
            <div className="smart-mix-banner" style={{ background: smartMix.gradient }}>
              <div className="smart-mix-hero-left">
                <div
                  className="smart-mix-cover-stack"
                  onClick={() =>
                    openModal('collection', {
                      type: 'smartMix',
                      title: smartMix.title,
                      subtitle: smartMix.subtitle,
                      gradient: smartMix.gradient,
                      icon: smartMix.icon,
                      image: smartMixCovers[0] || '',
                      covers: smartMixCovers,
                      tracks: smartMixPool,
                    })
                  }
                  title={`Open ${smartMix.title} Playlist`}
                >
                  {isSmartMixTrackActive && currentTrack?.image ? (
                    <img src={currentTrack.image} alt={smartMix.title} className="smart-mix-cover-single" />
                  ) : smartMixCovers.length >= 4 ? (
                    <div className="smart-mix-cover-grid">
                      {smartMixCovers.slice(0, 4).map((imgUrl, i) => (
                        <img key={i} src={imgUrl} alt="" />
                      ))}
                    </div>
                  ) : (
                    <img
                      src={smartMixCovers[0] || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60'}
                      alt={smartMix.title}
                      className="smart-mix-cover-single"
                    />
                  )}
                  <span className="smart-mix-cover-tag">
                    <i className="fas fa-layer-group"></i> Mix
                  </span>
                </div>
                <div className="smart-mix-left">
                  <div className="smart-mix-badge">
                    <i className={`fas ${smartMix.icon}`}></i> SMART MIX FOR NOW
                  </div>
                  <h3 className="smart-mix-title">{smartMix.title}</h3>
                  <p className="smart-mix-sub">{smartMix.subtitle}</p>
                </div>
              </div>
              <div className="smart-mix-actions">
                <button
                  type="button"
                  className={`smart-mix-play-btn ${isSmartMixPlaying ? 'is-playing' : ''}`}
                  onClick={() => handlePlaySmartMix(false)}
                >
                  <i className={`fas ${isSmartMixLoading ? 'fa-spinner fa-spin' : isSmartMixPlaying ? 'fa-pause' : 'fa-play'}`}></i>{' '}
                  {isSmartMixLoading ? 'Loading...' : isSmartMixPlaying ? 'Pause Mix' : isSmartMixTrackActive ? 'Resume Mix' : 'Play Mix'}
                </button>
                <button
                  type="button"
                  className={`mini-action-btn smart-mix-shuffle-btn ${isShuffle ? 'active' : ''}`}
                  aria-pressed={isShuffle}
                  onClick={handleSmartMixShuffleToggle}
                  title={isShuffle ? 'Shuffle is ON (click to turn OFF)' : 'Shuffle Mix (click to turn ON)'}
                >
                  <i className="fas fa-random"></i> {isShuffle ? 'Shuffle On' : 'Shuffle'}
                  {isShuffle && <span className="mix-shuffle-dot" aria-hidden="true"></span>}
                </button>
              </div>
            </div>
          )}

          {/* 0. Recently Played / Jump Back In */}
          {activeCategory === 'All' && recentlyPlayed && recentlyPlayed.length > 0 && (
            <div className="music-section" id="exploreRecentPlayedSection" style={{ marginBottom: '26px' }}>
              <div className="section-header">
                <div className="section-title">
                  <i className="fas fa-history" style={{ color: 'var(--neon-cyan)' }}></i> Recently Played
                </div>
                <button
                  type="button"
                  className="queue-mini-btn"
                  onClick={clearRecentlyPlayed}
                  title="Clear history"
                >
                  <i className="fas fa-times"></i> Clear
                </button>
              </div>
              <div className="recent-played-strip">
                {recentlyPlayed.map((item, idx) => {
                  const isThis = isTrackMatch(item.track, item.artist, item.id);
                  const img =
                    item.image ||
                    'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
                  return (
                    <div
                      key={`${item.track}-${idx}`}
                      className={`recent-played-card ${isThis ? 'active' : ''}`}
                      onClick={() => {
                        if (isThis) {
                          if (isPlaying || isPlayerLoading) pauseMusic();
                          else resumeMusic();
                        } else {
                          playMusic(item.track, item.artist, img, recentlyPlayed, idx);
                        }
                      }}
                    >
                      <div className="recent-played-img-wrap">
                        <img
                          src={img}
                          alt={item.track}
                          onError={(e) => {
                            e.target.onerror = null;
                            e.target.src =
                              'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
                          }}
                        />
                        <div className="recent-played-play-badge">
                          <i className={`fas ${isThis && isPlayerLoading ? 'fa-spinner fa-spin' : isThis && isPlaying ? 'fa-pause' : 'fa-play'}`}></i>
                        </div>
                      </div>
                      <div className="recent-played-title">{item.track}</div>
                      <div className="recent-played-artist">{item.artist || 'Unknown'}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 0.5 Made For You & Top Played (Driven by Supabase history + likes) */}
          {activeCategory === 'All' && (forYou.topPlayed.length > 0 || (library.likedTracks || []).length > 0) && (
            <div className="music-section" id="exploreForYouSection" style={{ marginBottom: '26px' }}>
              <div className="section-header">
                <div className="section-title">
                  <i className="fas fa-magic" style={{ color: 'var(--neon-cyan)' }}></i> Made For You &amp; Top Played
                </div>
              </div>

              <div className="for-you-mix-grid">
                {forYou.topPlayed.length > 0 && (
                  <div
                    className="for-you-mix-card mix-repeats"
                    onClick={() => {
                      const first = forYou.topPlayed[0];
                      playMusic(first.track, first.artist, first.image, forYou.topPlayed, 0);
                    }}
                  >
                    <div className="for-you-mix-icon"><i className="fas fa-redo-alt"></i></div>
                    <div>
                      <div className="for-you-mix-title">Your Top Repeats</div>
                      <div className="for-you-mix-sub">{forYou.topPlayed.length} most-played tracks</div>
                    </div>
                    <div className="for-you-mix-play"><i className="fas fa-play"></i></div>
                  </div>
                )}

                {(library.likedTracks || []).length > 0 && (
                  <div
                    className="for-you-mix-card mix-liked"
                    onClick={() => {
                      const liked = library.likedTracks;
                      playMusic(liked[0].track, liked[0].artist, liked[0].image, liked, 0);
                    }}
                  >
                    <div className="for-you-mix-icon"><i className="fas fa-heart"></i></div>
                    <div>
                      <div className="for-you-mix-title">Liked Favorites Mix</div>
                      <div className="for-you-mix-sub">{library.likedTracks.length} saved songs</div>
                    </div>
                    <div className="for-you-mix-play"><i className="fas fa-play"></i></div>
                  </div>
                )}

                {forYou.favoriteArtists[0]?.name && (
                  <div
                    className="for-you-mix-card mix-artist"
                    onClick={() => {
                      setPendingArtistSearch(forYou.favoriteArtists[0].name);
                      setCurrentView('search');
                    }}
                  >
                    <div className="for-you-mix-icon"><i className="fas fa-star"></i></div>
                    <div>
                      <div className="for-you-mix-title">{forYou.favoriteArtists[0].name} Mix</div>
                      <div className="for-you-mix-sub">Your #1 top artist</div>
                    </div>
                    <div className="for-you-mix-play"><i className="fas fa-arrow-right"></i></div>
                  </div>
                )}
              </div>

              {forYou.topPlayed.length > 0 && (
                <div className="top-played-chips-row">
                  {forYou.topPlayed.slice(0, 6).map((item, idx) => (
                    <button
                      key={`${item.track}-${idx}`}
                      type="button"
                      className="top-played-chip"
                      onClick={() => playMusic(item.track, item.artist, item.image, forYou.topPlayed, idx)}
                    >
                      <span className="top-played-count">{item.playCount}×</span>
                      <span className="top-played-name">{item.track}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 1. Popular Songs Section */}
          <div className="music-section" id="explorePopularSection">
            <div className="section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div className="section-title">
                <i className={`fas ${activeCategory === 'Drama OSTs' ? 'fa-theater-masks' : 'fa-fire'}`} style={{ color: 'var(--neon-pink)' }}></i>{' '}
                {activeCategory === 'Drama OSTs' ? 'Popular Drama OSTs' : 'Popular Songs'}
              </div>
              <button
                type="button"
                id="exploreRefreshBtn"
                className="mini-action-btn"
                onClick={() => loadExploreFeed(true)}
                disabled={isRefreshing}
                title="Rotate and load fresh trending songs"
              >
                <i className={`fas fa-sync-alt ${isRefreshing ? 'fa-spin' : ''}`}></i>{' '}
                {isRefreshing ? 'Refreshing...' : 'Refresh Feed'}
              </button>
            </div>

            <div className="track-results-grid" id="explorePopularGrid">
              {visiblePopularSongs.length === 0 ? (
                <div
                  style={{
                    gridColumn: '1/-1',
                    textAlign: 'center',
                    padding: '30px',
                    color: 'var(--text-muted)',
                    fontSize: '14px',
                  }}
                >
                  <i className="fas fa-music"></i> Popular tracks for "{activeCategory}" are updating — tap Refresh Feed anytime.
                </div>
              ) : (
                visiblePopularSongs.map((song, idx) => renderSongItem(song, idx, popularQueue))
              )}
            </div>

            {filteredPopular.length > visiblePopularCount && (
              <div
                className="load-more-wrap"
                id="loadMorePopularWrap"
                style={{ display: 'flex', marginTop: '20px' }}
              >
                <button
                  className="load-more-btn"
                  onClick={() => setVisiblePopularCount((prev) => prev + 8)}
                >
                  <span>Load More Popular Songs</span>
                  <i className="fas fa-chevron-down"></i>
                </button>
                <span className="load-more-counter" id="popularCounter">
                  Showing {visiblePopularSongs.length} of {filteredPopular.length} Songs
                </span>
              </div>
            )}
          </div>

          {/* 2. Recent Songs Section */}
          {activeCategory !== 'Drama OSTs' && (
          <div className="music-section" id="exploreRecentSection" style={{ marginTop: '40px' }}>
            <div className="section-header">
              <div className="section-title">
                <i className="fas fa-bolt" style={{ color: 'var(--neon-cyan)' }}></i> Recent Songs
              </div>
            </div>

            <div className="track-results-grid" id="exploreRecentGrid">
              {visibleRecentSongs.length === 0 ? (
                <div
                  style={{
                    gridColumn: '1/-1',
                    textAlign: 'center',
                    padding: '30px',
                    color: 'var(--text-muted)',
                    fontSize: '14px',
                  }}
                >
                  <i className="fas fa-bolt"></i> Fresh releases for "{activeCategory}" are updating — tap Refresh Feed anytime.
                </div>
              ) : (
                visibleRecentSongs.map((song, idx) => renderSongItem(song, idx, recentQueue))
              )}
            </div>

            {filteredRecent.length > visibleRecentCount && (
              <div
                className="load-more-wrap"
                id="loadMoreRecentWrap"
                style={{ display: 'flex', marginTop: '20px' }}
              >
                <button
                  className="load-more-btn"
                  onClick={() => setVisibleRecentCount((prev) => prev + 8)}
                >
                  <span>Load More Recent Songs</span>
                  <i className="fas fa-chevron-down"></i>
                </button>
                <span className="load-more-counter" id="recentCounter">
                  Showing {visibleRecentSongs.length} of {filteredRecent.length} Songs
                </span>
              </div>
            )}
          </div>
          )}

          {/* Instagram & Reels Trending Section */}
          {activeCategory === 'All' &&
            renderCuratedTrackHub({
              id: 'exploreReelsSection',
              gridId: 'exploreReelsGrid',
              title: 'Instagram Trending Songs (Live Reels)',
              icon: 'fa-hashtag',
              iconColor: 'var(--neon-pink)',
              songs: reelsSongs,
              visibleSongs: visibleReelsSongs,
              queue: reelsQueue,
              visibleCount: visibleReelsCount,
              onLoadMore: () => setVisibleReelsCount((prev) => prev + 8),
              onExplore: () => handleCategoryChange('Instagram Trending'),
              exploreLabel: 'Explore Reels Hits',
              loadMoreLabel: 'Load More Instagram Hits',
            })}

          {/* Popular Drama OSTs Section */}
          {activeCategory === 'All' &&
            renderCuratedTrackHub({
              id: 'exploreOstSection',
              gridId: 'exploreOstGrid',
              title: 'Popular Drama OSTs',
              icon: 'fa-theater-masks',
              iconColor: 'var(--neon-cyan)',
              songs: ostSongs,
              visibleSongs: visibleOstSongs,
              queue: ostQueue,
              visibleCount: visibleOstCount,
              onLoadMore: () => setVisibleOstCount((prev) => prev + 8),
              onExplore: () => handleCategoryChange('Drama OSTs'),
              exploreLabel: 'Explore OSTs',
              loadMoreLabel: 'Load More Drama OSTs',
            })}

          {/* Bhojpuri Viral Hits Section */}
          {activeCategory === 'All' &&
            renderCuratedTrackHub({
              id: 'exploreBhojpuriSection',
              gridId: 'exploreBhojpuriGrid',
              title: 'Bhojpuri Viral Hits',
              icon: 'fa-fire',
              iconColor: 'var(--neon-pink)',
              songs: bhojpuriSongs,
              visibleSongs: visibleBhojpuriSongs,
              queue: bhojpuriQueue,
              visibleCount: visibleBhojpuriCount,
              onLoadMore: () => setVisibleBhojpuriCount((prev) => prev + 8),
              onExplore: () => handleCategoryChange('Bhojpuri'),
              exploreLabel: 'Explore Bhojpuri',
              loadMoreLabel: 'Load More Bhojpuri Songs',
            })}

          {/* Bengali Viral & Classic Hits Section */}
          {activeCategory === 'All' &&
            renderCuratedTrackHub({
              id: 'exploreBengaliSection',
              gridId: 'exploreBengaliGrid',
              title: 'Bengali Viral & Classic Hits',
              icon: 'fa-music',
              iconColor: 'var(--neon-cyan)',
              songs: bengaliSongs,
              visibleSongs: visibleBengaliSongs,
              queue: bengaliQueue,
              visibleCount: visibleBengaliCount,
              onLoadMore: () => setVisibleBengaliCount((prev) => prev + 8),
              onExplore: () => handleCategoryChange('Bengali'),
              exploreLabel: 'Explore Bengali',
              loadMoreLabel: 'Load More Bengali Songs',
            })}

          {/* 24/7 Live Desi & Lo-Fi Radio Stations */}
          {activeCategory === 'All' && radioStations.length > 0 && (
            <div className="music-section" id="exploreRadioSection" style={{ marginTop: '40px' }}>
              <div className="section-header">
                <div className="section-title">
                  <i className="fas fa-broadcast-tower" style={{ color: 'var(--neon-cyan)' }}></i> 24/7 Live FM &amp; Desi Radio
                </div>
              </div>
              <div className="live-radio-strip">
                {radioStations.map((st, idx) => {
                  const isThisStation =
                    playbackSource === 'radio' &&
                    currentTrack?.isLiveRadio &&
                    currentTrack?.track === st.name;
                  return (
                    <div
                      key={st.id || idx}
                      className={`live-radio-card ${isThisStation && isPlaying ? 'active' : ''}`}
                      onClick={() => {
                        if (isThisStation) {
                          if (isPlaying) pauseMusic();
                          else resumeMusic();
                        } else {
                          playRadioStation(st);
                        }
                      }}
                    >
                      <div className="live-radio-cover">
                        <img
                          src={st.image}
                          alt={st.name}
                          onError={(e) => {
                            e.target.onerror = null;
                            e.target.src = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
                          }}
                        />
                        <span className="live-radio-pill">
                          <span className="live-radio-dot"></span> LIVE
                        </span>
                      </div>
                      <div className="live-radio-name">{st.name}</div>
                      <div className="live-radio-tags">{st.tags || st.codec}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. Featured Playlists Section */}
          {(activeCategory !== 'Drama OSTs' || visiblePlaylists.length > 0) && (
          <div className="music-section" id="explorePlaylistsSection" style={{ marginTop: '40px' }}>
            <div className="section-header">
              <div className="section-title">
                <i className="fas fa-compact-disc" style={{ color: 'var(--neon-pink)' }}></i> Featured & Trending Playlists
              </div>
            </div>

            <div className="collection-grid" id="explorePlaylistsGrid">
              {visiblePlaylists.length === 0 ? (
                <div
                  style={{
                    gridColumn: '1/-1',
                    textAlign: 'center',
                    padding: '30px',
                    color: 'var(--text-muted)',
                    fontSize: '14px',
                  }}
                >
                  <i className="fas fa-compact-disc"></i> Playlists for "{activeCategory}" are loading — try "All" to browse all mixes.
                </div>
              ) : (
                visiblePlaylists.map((pl, idx) => (
                  <div
                    key={pl.id || idx}
                    className="collection-card"
                    onClick={() =>
                      openModal('collection', {
                        type: 'playlist',
                        id: pl.id,
                        title: pl.title,
                        image: pl.image,
                      })
                    }
                  >
                    <div className="collection-cover-wrap">
                      <img
                        src={
                          pl.image ||
                          'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60'
                        }
                        className="collection-cover-img"
                        alt={pl.title}
                        onError={(e) => {
                          e.target.src =
                            'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
                        }}
                      />
                      <span
                        className="collection-type-badge"
                        style={{ color: 'var(--neon-pink)', borderColor: 'rgba(255,8,68,0.3)' }}
                      >
                        {pl.category || 'Playlist'}
                      </span>
                      <div className="collection-hover-play">
                        <i className="fas fa-play"></i>
                      </div>
                    </div>
                    <div className="collection-card-title">{pl.title}</div>
                    <div className="collection-card-subtitle">{pl.count || 30} Tracks • Curated</div>
                    <div className="collection-card-footer">
                      <span>Curated Mix</span>
                      <span style={{ color: 'var(--neon-pink)' }}>
                        <i className="fas fa-play"></i> Play
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {filteredPlaylists.length > visiblePlaylistsCount && (
              <div className="load-more-wrap" id="loadMorePlaylistsWrap" style={{ display: 'flex' }}>
                <button
                  className="load-more-btn"
                  onClick={() => setPlaylistPages((prev) => prev + 1)}
                >
                  <span>Load More Playlists</span>
                  <i className="fas fa-chevron-down"></i>
                </button>
                <span className="load-more-counter" id="playlistsCounter">
                  Showing {visiblePlaylists.length} of {filteredPlaylists.length} Playlists
                </span>
              </div>
            )}
          </div>
          )}

          {/* 4. Iconic & Trending Albums Section */}
          {(activeCategory !== 'Drama OSTs' || visibleAlbums.length > 0) && (
          <div className="music-section" id="exploreAlbumsSection" style={{ marginTop: '40px' }}>
            <div className="section-header">
              <div className="section-title">
                <i className="fas fa-music" style={{ color: 'var(--neon-cyan)' }}></i> Iconic & Trending Albums
              </div>
            </div>

            <div className="collection-grid" id="exploreAlbumsGrid">
              {visibleAlbums.length === 0 ? (
                <div
                  style={{
                    gridColumn: '1/-1',
                    textAlign: 'center',
                    padding: '30px',
                    color: 'var(--text-muted)',
                    fontSize: '14px',
                  }}
                >
                  <i className="fas fa-compact-disc"></i> Albums for "{activeCategory}" are loading — try "All" to browse all albums.
                </div>
              ) : (
                visibleAlbums.map((alb, idx) => (
                  <div
                    key={alb.id || idx}
                    className="collection-card"
                    onClick={() =>
                      openModal('collection', {
                        type: 'album',
                        id: alb.id,
                        title: alb.title,
                        artist: alb.artist,
                        image: alb.image,
                      })
                    }
                  >
                    <div className="collection-cover-wrap">
                      <img
                        src={
                          alb.image ||
                          'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500&auto=format&fit=crop&q=60'
                        }
                        className="collection-cover-img"
                        alt={alb.title}
                        onError={(e) => {
                          e.target.src =
                            'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500&auto=format&fit=crop&q=60';
                        }}
                      />
                      <span className="collection-type-badge">{alb.category || 'Album'}</span>
                      <div className="collection-hover-play">
                        <i className="fas fa-play"></i>
                      </div>
                    </div>
                    <div className="collection-card-title">{alb.title}</div>
                    <div className="collection-card-subtitle">{alb.artist}</div>
                    <div className="collection-card-footer">
                      <span>{alb.year || 'Hit Album'}</span>
                      <span style={{ color: 'var(--neon-cyan)' }}>
                        <i className="fas fa-compact-disc"></i> View
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {filteredAlbums.length > visibleAlbumsCount && (
              <div className="load-more-wrap" id="loadMoreAlbumsWrap" style={{ display: 'flex' }}>
                <button
                  className="load-more-btn"
                  onClick={() => setAlbumPages((prev) => prev + 1)}
                >
                  <span>Load More Albums</span>
                  <i className="fas fa-chevron-down"></i>
                </button>
                <span className="load-more-counter" id="albumsCounter">
                  Showing {visibleAlbums.length} of {filteredAlbums.length} Albums
                </span>
              </div>
            )}
          </div>
          )}
        </>
      )}
    </div>
  );
}

