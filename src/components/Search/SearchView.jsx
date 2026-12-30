import React, { useState, useEffect, useRef } from 'react';
import { usePlayer } from '../../context/PlayerContext';
import { useLibrary, userApiFetch } from '../../context/LibraryContext';
import { useUI } from '../../context/UIContext';
import { useAuth } from '../../context/AuthContext';
import { isTrackPlayingMatch } from '../../utils/trackMatch';
import { useCollectionPageSize } from '../../hooks/useCollectionPageSize';

function formatNumber(num) {
  if (!num || num === 0) return '0';
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return num.toString();
}

// Convert recorded audio Blob into 16kHz 16-bit mono PCM (base64) in-browser so Shazam works without server ffmpeg
async function blobTo16kPcmBase64(blob) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!AudioCtx || !OfflineCtx) return null;

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(audioBuffer.duration * targetRate));
    const offline = new OfflineCtx(1, frameCount, targetRate);
    const source = offline.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const float32 = rendered.getChannelData(0);
    const int16 = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    const bytes = new Uint8Array(int16.buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  } finally {
    try {
      await ctx.close();
    } catch (e) {}
  }
}

const TRENDING_SEARCHES = [
  { term: 'Tum Hi Ho', type: 'track', icon: 'fa-fire' },
  { term: 'Khuda Aur Mohabbat', type: 'track', icon: 'fa-theater-masks' },
  { term: 'Aye Musht-e-Khaak', type: 'track', icon: 'fa-star' },
  { term: 'Pawan Singh', type: 'artist', icon: 'fa-microphone' },
  { term: 'Khesari Lal Yadav', type: 'artist', icon: 'fa-microphone' },
  { term: 'Arijit Singh', type: 'artist', icon: 'fa-microphone' },
  { term: 'Bhojpuri Viral Hits', type: 'playlist', icon: 'fa-music' },
  { term: 'Rahat Fateh Ali Khan', type: 'artist', icon: 'fa-microphone' },
];

const BROWSE_MOODS = [
  { label: 'Romantic Vibes', query: 'Romantic Hindi', type: 'playlist', icon: 'fa-heart', gradient: 'linear-gradient(135deg, #ff0844 0%, #ffb199 100%)' },
  { label: 'Bollywood Hits', query: 'Bollywood Top Hits', type: 'playlist', icon: 'fa-film', gradient: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)' },
  { label: 'Punjabi Beats', query: 'Punjabi Hits', type: 'playlist', icon: 'fa-drum', gradient: 'linear-gradient(135deg, #f59e0b 0%, #ef4444 100%)' },
  { label: 'Bhojpuri Dhamaka', query: 'Bhojpuri Viral Hits', type: 'playlist', icon: 'fa-fire', gradient: 'linear-gradient(135deg, #ff416c 0%, #ff4b2b 100%)' },
  { label: 'Lo-Fi & Sad', query: 'Lofi Sad Hindi', type: 'playlist', icon: 'fa-moon', gradient: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)' },
  { label: 'Sufi & Qawwali', query: 'Sufi Qawwali', type: 'playlist', icon: 'fa-mosque', gradient: 'linear-gradient(135deg, #10b981 0%, #059669 100%)' },
  { label: '90s Nostalgia', query: '90s Kumar Sanu Alka', type: 'playlist', icon: 'fa-record-vinyl', gradient: 'linear-gradient(135deg, #ec4899 0%, #8b5cf6 100%)' },
  { label: 'Party Anthems', query: 'Bollywood Party Dance', type: 'playlist', icon: 'fa-bolt', gradient: 'linear-gradient(135deg, #f97316 0%, #eab308 100%)' },
];

const CURATED_ARTIST_STYLES = [
  { name: 'KK', tag: 'Evergreen Soul', icon: 'fa-heart', accent: '#00f2fe' },
  { name: 'Atif Aslam', tag: 'Romantic & OST', icon: 'fa-music', accent: '#ff0844' },
  { name: 'Rahat Fateh Ali Khan', tag: 'Sufi & Qawwali', icon: 'fa-mosque', accent: '#10b981' },
  { name: 'Kishore Kumar', tag: 'Golden Classic', icon: 'fa-record-vinyl', accent: '#fbbf24' },
  { name: 'Lata Mangeshkar', tag: 'Timeless Legend', icon: 'fa-star', accent: '#ec4899' },
  { name: 'Diljit Dosanjh', tag: 'Punjabi Pop', icon: 'fa-drum', accent: '#f97316' },
  { name: 'Anuv Jain', tag: 'Indie Acoustic', icon: 'fa-guitar', accent: '#a855f7' },
  { name: 'Talwiinder', tag: 'Modern Vibe', icon: 'fa-bolt', accent: '#38bdf8' },
  { name: 'Pawan Singh', tag: 'Bhojpuri Star', icon: 'fa-fire', accent: '#ef4444' },
  { name: 'Khesari Lal Yadav', tag: 'Bhojpuri Viral', icon: 'fa-microphone', accent: '#f59e0b' },
  { name: 'Anupam Roy', tag: 'Bengali Indie', icon: 'fa-compact-disc', accent: '#22c55e' },
  { name: 'Alka Yagnik', tag: '90s Melody', icon: 'fa-headphones', accent: '#f472b6' },
];

export default function SearchView() {
  const [spotlightArtists, setSpotlightArtists] = useState([]);
  const [featuredPlaylists, setFeaturedPlaylists] = useState([]);
  const [trendingAlbums, setTrendingAlbums] = useState([]);
  const [popularTracks, setPopularTracks] = useState([]);
  const [visibleSearchTracks, setVisibleSearchTracks] = useState(8);
  const [searchAlbumPages, setSearchAlbumPages] = useState(1);
  const [searchPlaylistPages, setSearchPlaylistPages] = useState(1);
  const { initialCount: searchCollectionPageSize } = useCollectionPageSize();
  const [activeTab, setActiveTab] = useState('track'); // 'track' | 'artist' | 'album' | 'playlist'
  const [artistQuery, setArtistQuery] = useState('');
  const [trackQuery, setTrackQuery] = useState('');
  const [trackArtistQuery, setTrackArtistQuery] = useState('');
  const [albumQuery, setAlbumQuery] = useState('');
  const [playlistQuery, setPlaylistQuery] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [resultsData, setResultsData] = useState(null); // { type, data }
  const [bioCollapsed, setBioCollapsed] = useState(true);
  const [recentSearches, setRecentSearches] = useState(() => {
    try {
      const raw = localStorage.getItem('melodysphere_recent_searches');
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  });

  // Voice Search states
  const [listeningTab, setListeningTab] = useState(null);
  const [recognizingTab, setRecognizingTab] = useState(null);

  const { playMusic, addToQueue, startRadio, currentTrack, isPlaying, isLoading: isPlayerLoading, pauseMusic, resumeMusic } = usePlayer();
  const { isTrackLiked, toggleTrackLike } = useLibrary();
  const { openModal, showToast, pendingArtistSearch, setPendingArtistSearch } = useUI();
  const { user, accessToken, authReady } = useAuth();
  const accessTokenRef = useRef(accessToken);
  const recentSearchesRef = useRef(recentSearches);

  useEffect(() => {
    accessTokenRef.current = accessToken;
  }, [accessToken]);
  useEffect(() => {
    recentSearchesRef.current = recentSearches;
  }, [recentSearches]);

  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;

    async function syncSearches() {
      try {
        const res = await userApiFetch('/api/user/profile', {}, accessToken);
        const data = await res.json().catch(() => ({}));
        if (cancelled || !data.success || !data.profile) return;

        const serverSearches = Array.isArray(data.profile.recentSearches) ? data.profile.recentSearches : [];
        const localSearches = recentSearchesRef.current || [];

        if ((user?.id && localSearches.length > 0) || (!user?.id && serverSearches.length === 0 && localSearches.length > 0)) {
          const mergeRes = await userApiFetch(
            '/api/user/profile',
            {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ recentSearches: localSearches, merge: true }),
            },
            accessToken
          );
          const mergeData = await mergeRes.json().catch(() => ({}));
          if (!cancelled && mergeData.success && Array.isArray(mergeData.profile?.recentSearches)) {
            setRecentSearches(mergeData.profile.recentSearches);
            try {
              localStorage.setItem('melodysphere_recent_searches', JSON.stringify(mergeData.profile.recentSearches));
            } catch (e) {}
          }
        } else if (serverSearches.length > 0 || user?.id) {
          setRecentSearches(serverSearches);
          try {
            localStorage.setItem('melodysphere_recent_searches', JSON.stringify(serverSearches));
          } catch (e) {}
        }
      } catch (e) {}
    }

    syncSearches();
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.id, accessToken]);

  const saveRecentSearch = (term, type) => {
    const clean = (term || '').trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const filtered = (prev || []).filter(
        (item) => !(item.term.toLowerCase() === clean.toLowerCase() && item.type === type)
      );
      const next = [{ term: clean, type }, ...filtered].slice(0, 8);
      try {
        localStorage.setItem('melodysphere_recent_searches', JSON.stringify(next));
      } catch (e) {}
      userApiFetch(
        '/api/user/profile',
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recentSearches: next }),
        },
        accessTokenRef.current
      ).catch(() => {});
      return next;
    });
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem('melodysphere_recent_searches');
    } catch (e) {}
    userApiFetch(
      '/api/user/profile',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recentSearches: [] }),
      },
      accessTokenRef.current
    ).catch(() => {});
  };

  const activeMicStreamRef = useRef(null);
  const activeRecorderRef = useRef(null);
  const activeRecognitionRef = useRef(null);
  const micTimeoutRef = useRef(null);
  const micSessionRef = useRef(0);

  useEffect(() => {
    return () => {
      micSessionRef.current++;
      if (micTimeoutRef.current) clearTimeout(micTimeoutRef.current);
      if (activeRecognitionRef.current) {
        try {
          activeRecognitionRef.current.abort();
        } catch (e) {}
      }
      if (activeRecorderRef.current && activeRecorderRef.current.state === 'recording') {
        try {
          activeRecorderRef.current.stop();
        } catch (e) {}
      }
      if (activeMicStreamRef.current) {
        activeMicStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Handle pending artist search from Charts
  useEffect(() => {
    if (pendingArtistSearch) {
      setActiveTab('artist');
      setArtistQuery(pendingArtistSearch);
      handleSearchArtist(pendingArtistSearch);
      if (setPendingArtistSearch) {
        setPendingArtistSearch('');
      }
    }
  }, [pendingArtistSearch]);

  // Load spotlight artists + featured playlists/albums/tracks once for tab-specific discovery
  useEffect(() => {
    let cancelled = false;
    fetch('/api/charts')
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.success) {
          const list = Array.isArray(data.artists) ? data.artists : (data.artists?.artist || []);
          setSpotlightArtists(list.slice(0, 8));
        }
      })
      .catch(() => {});

    fetch('/api/saavn/featured')
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.success) {
          setFeaturedPlaylists(Array.isArray(data.playlists) ? data.playlists : []);
          setTrendingAlbums(Array.isArray(data.albums) ? data.albums : []);
          setPopularTracks(Array.isArray(data.popularSongs) ? data.popularSongs : []);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  // Handle shareable URL ?q=...&type=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedQ = (params.get('q') || '').trim();
    const sharedType = (params.get('type') || 'track').toLowerCase();
    if (!sharedQ) return;

    if (sharedType === 'artist') {
      setActiveTab('artist');
      setArtistQuery(sharedQ);
      handleSearchArtist(sharedQ);
    } else if (sharedType === 'album') {
      setActiveTab('album');
      setAlbumQuery(sharedQ);
      handleSearchAlbum(sharedQ);
    } else if (sharedType === 'playlist') {
      setActiveTab('playlist');
      setPlaylistQuery(sharedQ);
      handleSearchPlaylist(sharedQ);
    } else {
      setActiveTab('track');
      setTrackQuery(sharedQ);
      handleSearchTrack(sharedQ);
    }
    try {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}#search`);
    } catch (e) {}
  }, []);

  const triggerQuickSearch = (term, type = 'track') => {
    if (!term) return;
    setActiveTab(type);
    if (type === 'artist') {
      setArtistQuery(term);
      handleSearchArtist(term);
    } else if (type === 'album') {
      setAlbumQuery(term);
      handleSearchAlbum(term);
    } else if (type === 'playlist') {
      setPlaylistQuery(term);
      handleSearchPlaylist(term);
    } else {
      setTrackQuery(term);
      handleSearchTrack(term);
    }
  };

  // Search Artist
  const handleSearchArtist = async (query = null) => {
    const q = (typeof query === 'string' ? query : artistQuery).trim() || 'Arijit Singh';
    if (!q) return;
    saveRecentSearch(q, 'artist');
    setIsLoading(true);
    setResultsData(null);
    setBioCollapsed(true);

    try {
      const response = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
      const data = await response.json();
      if (data.success && data.artist) {
        setResultsData({ type: 'artist', data });
      } else {
        showToast('Artist not found', data.error || 'No artist found', 'error');
      }
    } catch (error) {
      console.error('Error:', error);
      showToast('Search Error', 'Failed to fetch artist. Please try again.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  // Search Track
  const handleSearchTrack = async (query = null) => {
    const track = (typeof query === 'string' ? query : trackQuery).trim();
    const artist = trackArtistQuery.trim();
    if (!track) {
      showToast('Enter a track name', 'Please type a song name to search', 'warning');
      return;
    }
    saveRecentSearch(track, 'track');
    setIsLoading(true);
    setResultsData(null);

    try {
      let url = `/api/track/search?q=${encodeURIComponent(track)}`;
      if (artist) url += `&artist=${encodeURIComponent(artist)}`;
      const response = await fetch(url);
      const data = await response.json();
      if (data.success && data.results && data.results.length > 0) {
        setResultsData({ type: 'track', data: data.results });
      } else {
        showToast('No tracks found', 'Try another song or artist name', 'error');
      }
    } catch (error) {
      console.error('Error:', error);
      showToast('Search Error', 'Failed to fetch tracks. Please try again.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  // Search Album
  const handleSearchAlbum = async (query = null) => {
    const q = (typeof query === 'string' ? query : albumQuery).trim();
    if (!q) {
      showToast('Enter an album name', 'Please type an album name to search', 'warning');
      return;
    }
    saveRecentSearch(q, 'album');
    setIsLoading(true);
    setResultsData(null);

    try {
      const res = await fetch(`/api/saavn/album/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (data.success && data.results && data.results.length > 0) {
        setResultsData({ type: 'album', data: data.results });
      } else {
        showToast('No albums found', 'No albums found with that name', 'error');
      }
    } catch (error) {
      console.error('Error:', error);
      showToast('Search Error', 'Failed to search albums. Please try again.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  // Search Playlist
  const handleSearchPlaylist = async (query = null) => {
    const q = (typeof query === 'string' ? query : playlistQuery).trim();
    if (!q) {
      showToast('Enter a playlist keyword', 'Please type a keyword to search playlists', 'warning');
      return;
    }
    saveRecentSearch(q, 'playlist');
    setIsLoading(true);
    setResultsData(null);

    try {
      const res = await fetch(`/api/saavn/playlist/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (data.success && data.results && data.results.length > 0) {
        setResultsData({ type: 'playlist', data: data.results });
      } else {
        showToast('No playlists found', 'No playlists found with that keyword', 'error');
      }
    } catch (error) {
      console.error('Error:', error);
      showToast('Search Error', 'Failed to search playlists. Please try again.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  // Voice Search / Shazam Recognition
  const startVoiceSearch = async (tabType) => {
    // Second tap while recording: finish recording early and identify right away
    if (listeningTab === tabType && activeRecorderRef.current && activeRecorderRef.current.state === 'recording') {
      if (micTimeoutRef.current) clearTimeout(micTimeoutRef.current);
      if (activeRecognitionRef.current) {
        try {
          activeRecognitionRef.current.stop();
        } catch (e) {}
      }
      try {
        activeRecorderRef.current.stop();
      } catch (e) {}
      return;
    }

    // Second tap while only SpeechRecognition is listening: cancel cleanly
    if (listeningTab === tabType && activeRecognitionRef.current) {
      micSessionRef.current++;
      if (micTimeoutRef.current) clearTimeout(micTimeoutRef.current);
      try {
        activeRecognitionRef.current.abort();
      } catch (e) {}
      activeRecognitionRef.current = null;
      setListeningTab(null);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const hasGetUserMedia = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

    if (!hasGetUserMedia && !SpeechRecognition) {
      const secureHint = window.isSecureContext
        ? 'Microphone access is not supported in this browser.'
        : 'Microphone requires HTTPS or localhost.';
      showToast('Microphone unavailable', secureHint, 'error');
      return;
    }

    const sessionId = ++micSessionRef.current;
    if (micTimeoutRef.current) clearTimeout(micTimeoutRef.current);
    if (activeRecognitionRef.current) {
      try {
        activeRecognitionRef.current.abort();
      } catch (e) {}
      activeRecognitionRef.current = null;
    }
    if (activeRecorderRef.current && activeRecorderRef.current.state === 'recording') {
      try {
        activeRecorderRef.current.stop();
      } catch (e) {}
      activeRecorderRef.current = null;
    }
    if (activeMicStreamRef.current) {
      activeMicStreamRef.current.getTracks().forEach((t) => t.stop());
      activeMicStreamRef.current = null;
    }

    setListeningTab(tabType);
    const isMobileDevice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    let speechDetected = false;

    const applyTranscript = (rawTranscript) => {
      const transcript = (rawTranscript || '').replace(/[.,!?]+$/g, '').trim();
      if (!transcript) return;
      if (tabType === 'artist') {
        setArtistQuery(transcript);
        handleSearchArtist(transcript);
      } else if (tabType === 'track') {
        setTrackQuery(transcript);
        handleSearchTrack(transcript);
      } else if (tabType === 'album') {
        setAlbumQuery(transcript);
        handleSearchAlbum(transcript);
      } else if (tabType === 'playlist') {
        setPlaylistQuery(transcript);
        handleSearchPlaylist(transcript);
      }
    };

    const startAudioRecording = async () => {
      if (micSessionRef.current !== sessionId || speechDetected) return;
      if (!hasGetUserMedia) {
        setListeningTab(null);
        showToast('Microphone unavailable', window.isSecureContext ? 'No audio input available.' : 'Audio recognition requires HTTPS or localhost.', 'warning');
        return;
      }

      let stream = null;
      let mediaRecorder = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (micSessionRef.current !== sessionId || speechDetected) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        activeMicStreamRef.current = stream;

        const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
        const supportedType = typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported
          ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t))
          : '';
        mediaRecorder = supportedType ? new MediaRecorder(stream, { mimeType: supportedType }) : new MediaRecorder(stream);
        activeRecorderRef.current = mediaRecorder;
        const audioChunks = [];

        mediaRecorder.addEventListener('dataavailable', (e) => {
          if (e.data && e.data.size > 0) audioChunks.push(e.data);
        });

        mediaRecorder.addEventListener('stop', async () => {
          if (activeRecorderRef.current === mediaRecorder) activeRecorderRef.current = null;
          if (speechDetected || micSessionRef.current !== sessionId) {
            stream.getTracks().forEach((track) => track.stop());
            if (activeMicStreamRef.current === stream) activeMicStreamRef.current = null;
            return;
          }

          setListeningTab(null);
          setRecognizingTab(tabType);

          const audioBlob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
          if (!audioBlob.size) {
            setRecognizingTab(null);
            stream.getTracks().forEach((track) => track.stop());
            if (activeMicStreamRef.current === stream) activeMicStreamRef.current = null;
            showToast('Audio Recognition', 'No audio captured. Please check mic permission.', 'warning');
            return;
          }

          try {
            let pcmData = null;
            try {
              pcmData = await blobTo16kPcmBase64(audioBlob);
            } catch (pcmErr) {
              console.warn('Browser PCM decode fallback:', pcmErr.message);
            }

            let audioData = '';
            if (!pcmData) {
              audioData = await new Promise((resolve) => {
                const reader = new FileReader();
                reader.onloadend = () => {
                  resolve(typeof reader.result === 'string' ? (reader.result.split(',')[1] || '') : '');
                };
                reader.onerror = () => resolve('');
                reader.readAsDataURL(audioBlob);
              });
            }

            if (micSessionRef.current !== sessionId) return;
            if (!pcmData && !audioData) {
              showToast('Audio Recognition', 'Empty audio recording. Please try again.', 'warning');
              return;
            }

            const response = await fetch('/api/recognize', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(pcmData ? { pcmData } : { audioData }),
            });
            const data = await response.json();
            if (micSessionRef.current !== sessionId) return;

            if (data.success && data.title) {
              setActiveTab('track');
              setTrackQuery(data.title);
              setTrackArtistQuery(data.artist || '');
              showToast('Song Identified!', `${data.title}${data.artist ? ` - ${data.artist}` : ''}`, 'success');

              let url = `/api/track/search?q=${encodeURIComponent(data.title)}`;
              if (data.artist) url += `&artist=${encodeURIComponent(data.artist)}`;
              const sRes = await fetch(url);
              const sData = await sRes.json();
              if (sData.success && sData.results) {
                setResultsData({ type: 'track', data: sData.results });
              }
            } else {
              showToast('Audio Recognition', data.error || 'Song not recognized. Play the original song clearly near the mic.', 'error');
            }
          } catch (err) {
            if (micSessionRef.current === sessionId) {
              showToast('Recognition Error', 'Error contacting recognition service.', 'error');
            }
          } finally {
            if (micSessionRef.current === sessionId) {
              setRecognizingTab(null);
            }
            stream.getTracks().forEach((track) => track.stop());
            if (activeMicStreamRef.current === stream) activeMicStreamRef.current = null;
          }
        });

        mediaRecorder.start(1000);
        showToast('Listening...', 'Speak song/artist name or play music near mic', 'info');

        micTimeoutRef.current = setTimeout(() => {
          if (micSessionRef.current === sessionId && !speechDetected && mediaRecorder.state === 'recording') {
            if (activeRecognitionRef.current) {
              try {
                activeRecognitionRef.current.stop();
              } catch (e) {}
            }
            mediaRecorder.stop();
          }
        }, 6000);
      } catch (err) {
        console.error('Mic error:', err);
        if (micSessionRef.current === sessionId) {
          setListeningTab(null);
          setRecognizingTab(null);
          showToast('Microphone access denied', 'Please allow microphone permission in browser settings.', 'error');
        }
      }
    };

    // On mobile (Android/iOS), hardware allows only 1 mic lock at a time:
    // run SpeechRecognition first for spoken queries, and fall back to Shazam recording if no speech is detected.
    if (isMobileDevice && SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-IN';
      activeRecognitionRef.current = recognition;
      let fallbackTriggered = false;

      const triggerAudioFallback = () => {
        if (fallbackTriggered || speechDetected || micSessionRef.current !== sessionId) return;
        fallbackTriggered = true;
        activeRecognitionRef.current = null;
        if (hasGetUserMedia) {
          startAudioRecording();
        } else {
          setListeningTab(null);
          showToast('Voice Search', 'Could not hear speech. Please try again.', 'warning');
        }
      };

      recognition.onresult = (event) => {
        if (micSessionRef.current !== sessionId) return;
        speechDetected = true;
        if (micTimeoutRef.current) clearTimeout(micTimeoutRef.current);
        activeRecognitionRef.current = null;
        setListeningTab(null);
        const transcript = event.results[0][0].transcript;
        applyTranscript(transcript);
      };

      recognition.onerror = (event) => {
        if (micSessionRef.current !== sessionId || speechDetected) return;
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          fallbackTriggered = true;
          activeRecognitionRef.current = null;
          setListeningTab(null);
          showToast('Microphone access denied', 'Please allow microphone permission in browser settings.', 'error');
          return;
        }
        triggerAudioFallback();
      };

      recognition.onend = () => {
        if (micSessionRef.current !== sessionId || speechDetected) return;
        triggerAudioFallback();
      };

      try {
        showToast('Listening...', 'Speak now (or play music to identify)', 'info');
        recognition.start();
      } catch (e) {
        triggerAudioFallback();
      }
      return;
    }

    // Desktop / non-SpeechRecognition browsers: run Shazam recording + SpeechRecognition together
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-IN';
      activeRecognitionRef.current = recognition;

      recognition.onresult = (event) => {
        if (micSessionRef.current !== sessionId) return;
        speechDetected = true;
        if (micTimeoutRef.current) clearTimeout(micTimeoutRef.current);
        activeRecognitionRef.current = null;
        if (activeRecorderRef.current && activeRecorderRef.current.state === 'recording') {
          try {
            activeRecorderRef.current.stop();
          } catch (e) {}
        }
        setListeningTab(null);
        const transcript = event.results[0][0].transcript;
        applyTranscript(transcript);
      };

      recognition.onerror = () => {};
      try {
        recognition.start();
      } catch (e) {}
    }

    if (hasGetUserMedia) {
      await startAudioRecording();
    } else if (SpeechRecognition) {
      showToast('Listening...', 'Speak now to search', 'info');
    }
  };

  const switchTab = (tab) => {
    setActiveTab(tab);
    setResultsData(null);
  };

  return (
    <div id="searchView">
      <div className="search-section">
        {/* Search Tabs */}
        <div className="search-tabs">
          <button
            className={`tab-btn ${activeTab === 'track' ? 'active' : ''}`}
            onClick={() => switchTab('track')}
          >
            <i className="fas fa-music"></i> Track
          </button>
          <button
            className={`tab-btn ${activeTab === 'artist' ? 'active' : ''}`}
            onClick={() => switchTab('artist')}
          >
            <i className="fas fa-microphone"></i> Artist
          </button>
          <button
            className={`tab-btn ${activeTab === 'album' ? 'active' : ''}`}
            onClick={() => switchTab('album')}
          >
            <i className="fas fa-compact-disc"></i> Album
          </button>
          <button
            className={`tab-btn ${activeTab === 'playlist' ? 'active' : ''}`}
            onClick={() => switchTab('playlist')}
          >
            <i className="fas fa-list-ul"></i> Playlist
          </button>
        </div>

        {/* 1. Artist Search */}
        <div id="artistSearch" style={{ display: activeTab === 'artist' ? 'block' : 'none' }}>
          <form
            className="search-container"
            onSubmit={(e) => {
              e.preventDefault();
              document.activeElement?.blur?.();
              handleSearchArtist();
            }}
          >
            <div className="search-box">
              <div className="search-input-wrap">
                <input
                  type="text"
                  id="artistInput"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Type artist name (e.g. Arijit Singh, Atif Aslam)..."
                  value={artistQuery}
                  onChange={(e) => setArtistQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.keyCode === 13) {
                      e.preventDefault();
                      e.currentTarget.blur();
                      handleSearchArtist();
                    }
                  }}
                />
                {artistQuery && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    onClick={() => setArtistQuery('')}
                    title="Clear"
                    aria-label="Clear search"
                  >
                    <i className="fas fa-times"></i>
                  </button>
                )}
                <button
                  type="button"
                  className={`mic-btn ${listeningTab === 'artist' ? 'listening' : ''}`}
                  onClick={() => startVoiceSearch('artist')}
                  title="Speak to Search"
                >
                  <i className={recognizingTab === 'artist' ? 'fas fa-spinner fa-spin' : 'fas fa-microphone'}></i>
                </button>
              </div>
              <button type="submit" className="search-btn">
                <i className="fas fa-search"></i> Search
              </button>
            </div>
          </form>
        </div>

        {/* 2. Track Search */}
        <div id="trackSearch" style={{ display: activeTab === 'track' ? 'block' : 'none' }}>
          <form
            className="search-container"
            onSubmit={(e) => {
              e.preventDefault();
              document.activeElement?.blur?.();
              handleSearchTrack();
            }}
          >
            <div className="search-box track-search-box">
              <div className="track-input-row">
                <input
                  type="text"
                  id="trackInput"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Enter track name..."
                  value={trackQuery}
                  onChange={(e) => setTrackQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.keyCode === 13) {
                      e.preventDefault();
                      e.currentTarget.blur();
                      handleSearchTrack();
                    }
                  }}
                />
                {trackQuery && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    onClick={() => setTrackQuery('')}
                    title="Clear"
                    aria-label="Clear search"
                  >
                    <i className="fas fa-times"></i>
                  </button>
                )}
                <button
                  type="button"
                  className={`mic-btn ${listeningTab === 'track' ? 'listening' : ''}`}
                  onClick={() => startVoiceSearch('track')}
                  title="Speak to Search"
                >
                  <i className={recognizingTab === 'track' ? 'fas fa-spinner fa-spin' : 'fas fa-microphone'}></i>
                </button>
              </div>
              <input
                type="text"
                id="trackArtistInput"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Artist name (optional)"
                value={trackArtistQuery}
                onChange={(e) => setTrackArtistQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.keyCode === 13) {
                    e.preventDefault();
                    e.currentTarget.blur();
                    handleSearchTrack();
                  }
                }}
              />
              <button type="submit" className="search-btn">
                <i className="fas fa-search"></i> Search Track
              </button>
            </div>
          </form>
        </div>

        {/* 3. Album Search */}
        <div id="albumSearch" style={{ display: activeTab === 'album' ? 'block' : 'none' }}>
          <form
            className="search-container"
            onSubmit={(e) => {
              e.preventDefault();
              document.activeElement?.blur?.();
              handleSearchAlbum();
            }}
          >
            <div className="search-box">
              <div className="search-input-wrap">
                <input
                  type="text"
                  id="albumInput"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Type album name (e.g. Aashiqui 2, Rockstar, Animal)..."
                  value={albumQuery}
                  onChange={(e) => setAlbumQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.keyCode === 13) {
                      e.preventDefault();
                      e.currentTarget.blur();
                      handleSearchAlbum();
                    }
                  }}
                />
                {albumQuery && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    onClick={() => setAlbumQuery('')}
                    title="Clear"
                    aria-label="Clear search"
                  >
                    <i className="fas fa-times"></i>
                  </button>
                )}
                <button
                  type="button"
                  className={`mic-btn ${listeningTab === 'album' ? 'listening' : ''}`}
                  onClick={() => startVoiceSearch('album')}
                  title="Speak to Search"
                >
                  <i className={recognizingTab === 'album' ? 'fas fa-spinner fa-spin' : 'fas fa-microphone'}></i>
                </button>
              </div>
              <button type="submit" className="search-btn">
                <i className="fas fa-search"></i> Search Album
              </button>
            </div>
          </form>
        </div>

        {/* 4. Playlist Search */}
        <div id="playlistSearch" style={{ display: activeTab === 'playlist' ? 'block' : 'none' }}>
          <form
            className="search-container"
            onSubmit={(e) => {
              e.preventDefault();
              document.activeElement?.blur?.();
              handleSearchPlaylist();
            }}
          >
            <div className="search-box">
              <div className="search-input-wrap">
                <input
                  type="text"
                  id="playlistInput"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Type playlist keyword (e.g. Romantic, Lo-Fi, Party)..."
                  value={playlistQuery}
                  onChange={(e) => setPlaylistQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.keyCode === 13) {
                      e.preventDefault();
                      e.currentTarget.blur();
                      handleSearchPlaylist();
                    }
                  }}
                />
                {playlistQuery && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    onClick={() => setPlaylistQuery('')}
                    title="Clear"
                    aria-label="Clear search"
                  >
                    <i className="fas fa-times"></i>
                  </button>
                )}
                <button
                  type="button"
                  className={`mic-btn ${listeningTab === 'playlist' ? 'listening' : ''}`}
                  onClick={() => startVoiceSearch('playlist')}
                  title="Speak to Search"
                >
                  <i className={recognizingTab === 'playlist' ? 'fas fa-spinner fa-spin' : 'fas fa-microphone'}></i>
                </button>
              </div>
              <button type="submit" className="search-btn">
                <i className="fas fa-search"></i> Search Playlist
              </button>
            </div>
          </form>
        </div>

        {/* Recent Search Chips */}
        {recentSearches.length > 0 && (
          <div className="recent-searches-bar">
            <span className="recent-searches-label">
              <i className="fas fa-clock"></i> Recent:
            </span>
            <div className="recent-searches-chips">
              {recentSearches.map((item, i) => (
                <button
                  key={`${item.type}-${item.term}-${i}`}
                  type="button"
                  className="recent-search-chip"
                  onClick={() => triggerQuickSearch(item.term, item.type)}
                >
                  <i
                    className={`fas ${
                      item.type === 'artist'
                        ? 'fa-microphone'
                        : item.type === 'album'
                        ? 'fa-compact-disc'
                        : item.type === 'playlist'
                        ? 'fa-list-ul'
                        : 'fa-music'
                    }`}
                  ></i>
                  <span>{item.term}</span>
                </button>
              ))}
              <button
                type="button"
                className="recent-search-clear-chip"
                onClick={clearRecentSearches}
                title="Clear recent searches"
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Empty-State Discovery Hub (Tailored per Search Tab) */}
      {!isLoading && !resultsData && (
        <div className="search-discovery-hub" id="searchDiscoverySection">
          {/* TRACK TAB: Popular Tracks */}
          {activeTab === 'track' && popularTracks.length > 0 && (() => {
            const visibleTracks = popularTracks.slice(0, visibleSearchTracks);
            const popularTrackQueue = popularTracks.map((s) => ({
              track: s.title,
              artist: s.artist || 'Unknown Artist',
              image: s.image || '',
              id: s.id || '',
            }));
            return (
              <div className="music-section search-discovery-block" id="searchPopularTracksSection">
                <div className="section-header" style={{ marginBottom: '14px', paddingBottom: '10px' }}>
                  <div className="section-title" style={{ fontSize: '17px' }}>
                    <i className="fas fa-fire" style={{ color: 'var(--neon-pink)' }}></i> Popular Tracks
                  </div>
                </div>
                <div className="track-results-grid" id="searchPopularTracksGrid">
                  {visibleTracks.map((song, idx) => {
                    const isThis = isTrackPlayingMatch(currentTrack, { id: song.id, track: song.title, artist: song.artist });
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
                          onClick={() => {
                            if (isThis) {
                              if (isPlaying || isPlayerLoading) pauseMusic();
                              else resumeMusic();
                            } else {
                              playMusic(song.title, song.artist, songImg, popularTrackQueue, idx);
                            }
                          }}
                        >
                          <img
                            src={songImg}
                            className="track-thumbnail-img"
                            alt={song.title}
                            onError={(e) => {
                              e.target.onerror = null;
                              e.target.src = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
                            }}
                          />
                        </div>
                        <div
                          className="track-info"
                          onClick={() => {
                            if (isThis) {
                              if (isPlaying || isPlayerLoading) pauseMusic();
                              else resumeMusic();
                            } else {
                              playMusic(song.title, song.artist, songImg, popularTrackQueue, idx);
                            }
                          }}
                        >
                          <div className="track-name">
                            <span>{idx + 1}. {song.title}</span>
                          </div>
                          <div className="track-stats">
                            <i className="fas fa-microphone"></i> {song.artist}
                          </div>
                        </div>
                        <div className="track-actions">
                          <i
                            className={`${liked ? 'fas' : 'far'} fa-heart`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleTrackLike(song.title, song.artist, songImg);
                            }}
                            style={{ color: liked ? 'var(--neon-pink)' : 'var(--text-muted)', cursor: 'pointer', fontSize: '17px' }}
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
                          <div
                            className="track-play"
                            onClick={() => {
                              if (isThis) {
                                if (isPlaying || isPlayerLoading) pauseMusic();
                                else resumeMusic();
                              } else {
                                playMusic(song.title, song.artist, songImg, popularTrackQueue, idx);
                              }
                            }}
                            title={isThis && isPlaying ? 'Pause' : isThis && isPlayerLoading ? 'Loading...' : 'Play'}
                          >
                            <i className={isThis && isPlayerLoading ? 'fas fa-spinner fa-spin' : isThis && isPlaying ? 'fas fa-pause' : 'fas fa-play'}></i>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {popularTracks.length > visibleSearchTracks && (
                  <div className="load-more-wrap" style={{ display: 'flex', marginTop: '18px' }}>
                    <button
                      type="button"
                      className="load-more-btn"
                      onClick={() => setVisibleSearchTracks((prev) => prev + 8)}
                    >
                      <span>Load More Popular Tracks</span>
                      <i className="fas fa-chevron-down"></i>
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* ALBUM TAB: Iconic & Trending Albums (replaces Popular Artists) */}
          {activeTab === 'album' && trendingAlbums.length > 0 && (() => {
            const visibleAlbumsLimit = searchAlbumPages * searchCollectionPageSize;
            return (
            <div className="music-section search-discovery-block" id="searchTrendingAlbumsSection">
              <div className="section-header" style={{ marginBottom: '14px', paddingBottom: '10px' }}>
                <div className="section-title" style={{ fontSize: '17px' }}>
                  <i className="fas fa-compact-disc" style={{ color: 'var(--neon-cyan)' }}></i> Iconic &amp; Trending Albums
                </div>
              </div>
              <div className="collection-grid" id="searchTrendingAlbumsGrid">
                {trendingAlbums.slice(0, visibleAlbumsLimit).map((alb, idx) => (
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
                        src={alb.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500&auto=format&fit=crop&q=60'}
                        className="collection-cover-img"
                        alt={alb.title}
                        onError={(e) => {
                          e.target.src = 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500&auto=format&fit=crop&q=60';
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
                ))}
              </div>
              {trendingAlbums.length > visibleAlbumsLimit && (
                <div className="load-more-wrap" style={{ display: 'flex', marginTop: '18px' }}>
                  <button
                    type="button"
                    className="load-more-btn"
                    onClick={() => setSearchAlbumPages((prev) => prev + 1)}
                  >
                    <span>Load More Albums</span>
                    <i className="fas fa-chevron-down"></i>
                  </button>
                </div>
              )}
            </div>
            );
          })()}

          {/* PLAYLIST TAB: Featured & Trending Playlists (replaces Popular Artists) */}
          {activeTab === 'playlist' && featuredPlaylists.length > 0 && (() => {
            const visiblePlaylistsLimit = searchPlaylistPages * searchCollectionPageSize;
            return (
            <div className="music-section search-discovery-block" id="searchFeaturedPlaylistsSection">
              <div className="section-header" style={{ marginBottom: '14px', paddingBottom: '10px' }}>
                <div className="section-title" style={{ fontSize: '17px' }}>
                  <i className="fas fa-list-ul" style={{ color: 'var(--neon-pink)' }}></i> Featured &amp; Trending Playlists
                </div>
              </div>
              <div className="collection-grid" id="searchFeaturedPlaylistsGrid">
                {featuredPlaylists.slice(0, visiblePlaylistsLimit).map((pl, idx) => (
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
                        src={pl.image || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60'}
                        className="collection-cover-img"
                        alt={pl.title}
                        onError={(e) => {
                          e.target.src = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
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
                ))}
              </div>
              {featuredPlaylists.length > visiblePlaylistsLimit && (
                <div className="load-more-wrap" style={{ display: 'flex', marginTop: '18px' }}>
                  <button
                    type="button"
                    className="load-more-btn"
                    onClick={() => setSearchPlaylistPages((prev) => prev + 1)}
                  >
                    <span>Load More Playlists</span>
                    <i className="fas fa-chevron-down"></i>
                  </button>
                </div>
              )}
            </div>
            );
          })()}

          {/* ARTIST TAB ONLY: Popular Artists + Iconic Legends & Regional Stars */}
          {activeTab === 'artist' && spotlightArtists.length > 0 && (
            <div className="music-section search-discovery-block" id="searchPopularArtistsSection">
              <div className="section-header" style={{ marginBottom: '14px', paddingBottom: '10px' }}>
                <div className="section-title" style={{ fontSize: '17px' }}>
                  <i className="fas fa-microphone-alt" style={{ color: 'var(--neon-cyan)' }}></i> Popular Artists
                </div>
              </div>
              <div className="search-artists-strip">
                {spotlightArtists.map((a) => (
                  <button
                    key={a.name}
                    type="button"
                    className="search-artist-pill"
                    onClick={() => triggerQuickSearch(a.name, 'artist')}
                  >
                    <img
                      src={a.image || 'https://via.placeholder.com/120?text=Artist'}
                      alt={a.name}
                      onError={(e) => {
                        e.target.onerror = null;
                        e.target.src = 'https://via.placeholder.com/120?text=Artist';
                      }}
                    />
                    <span className="search-artist-pill-name">{a.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'artist' && (
            <div className="music-section search-discovery-block" id="searchCuratedArtistsSection">
              <div className="section-header" style={{ marginBottom: '14px', paddingBottom: '10px' }}>
                <div className="section-title" style={{ fontSize: '17px' }}>
                  <i className="fas fa-star" style={{ color: 'var(--neon-pink)' }}></i> Legends, Indie &amp; Regional Stars
                </div>
              </div>
              <div className="curated-artists-grid">
                {CURATED_ARTIST_STYLES.filter(
                  (ca) => !spotlightArtists.some((sa) => (sa.name || '').toLowerCase() === ca.name.toLowerCase())
                ).map((ca) => (
                  <button
                    key={ca.name}
                    type="button"
                    className="curated-artist-card"
                    onClick={() => triggerQuickSearch(ca.name, 'artist')}
                  >
                    <span className="curated-artist-icon" style={{ color: ca.accent, borderColor: `${ca.accent}44` }}>
                      <i className={`fas ${ca.icon}`}></i>
                    </span>
                    <span className="curated-artist-meta">
                      <span className="curated-artist-name">{ca.name}</span>
                      <span className="curated-artist-tag">{ca.tag}</span>
                    </span>
                    <i className="fas fa-chevron-right curated-artist-arrow"></i>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Trending Quick Searches */}
          <div className="music-section search-discovery-block">
            <div className="section-header" style={{ marginBottom: '14px', paddingBottom: '10px' }}>
              <div className="section-title" style={{ fontSize: '17px' }}>
                <i className="fas fa-bolt" style={{ color: 'var(--neon-cyan)' }}></i> Trending Searches
              </div>
            </div>
            <div className="trending-chips-grid">
              {TRENDING_SEARCHES.map((item) => (
                <button
                  key={`${item.type}-${item.term}`}
                  type="button"
                  className="trending-search-chip"
                  onClick={() => triggerQuickSearch(item.term, item.type)}
                >
                  <i className={`fas ${item.icon}`}></i>
                  <span>{item.term}</span>
                  <span className="trending-chip-type">{item.type}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Browse Moods & Genres */}
          <div className="music-section search-discovery-block">
            <div className="section-header" style={{ marginBottom: '14px', paddingBottom: '10px' }}>
              <div className="section-title" style={{ fontSize: '17px' }}>
                <i className="fas fa-th-large" style={{ color: 'var(--neon-pink)' }}></i> Browse Moods &amp; Genres
              </div>
            </div>
            <div className="browse-moods-grid">
              {BROWSE_MOODS.map((mood) => (
                <button
                  key={mood.label}
                  type="button"
                  className="browse-mood-card"
                  style={{ background: mood.gradient }}
                  onClick={() => triggerQuickSearch(mood.query, mood.type)}
                >
                  <span className="browse-mood-title">{mood.label}</span>
                  <i className={`fas ${mood.icon} browse-mood-icon`}></i>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Loading */}
      {isLoading && (
        <div className="loading" style={{ display: 'block' }}>
          <div className="spinner"></div>
          <p style={{ marginTop: '20px' }}>Finding tunes for you...</p>
        </div>
      )}

      {/* Results */}
      {resultsData && (
        <div className="results" id="results" style={{ display: 'block' }}>
          {/* 1. Artist Results */}
          {resultsData.type === 'artist' && (
            <div>
              <div className="artist-card">
                <div className="artist-image">
                  {resultsData.data.artist.image ? (
                    <img
                      src={resultsData.data.artist.image}
                      alt={resultsData.data.artist.name}
                      onError={(e) => {
                        e.target.src = 'https://via.placeholder.com/300?text=Artist';
                      }}
                    />
                  ) : (
                    '🎤'
                  )}
                </div>
                <div className="artist-details">
                  <div className="artist-name">{resultsData.data.artist.name}</div>
                  <div className="artist-tags">
                    {resultsData.data.artist.tags &&
                      resultsData.data.artist.tags.map((tag, idx) => (
                        <span key={idx} className="tag">
                          #{tag}
                        </span>
                      ))}
                  </div>
                  <div className="artist-stats">
                    <div className="stat-card">
                      <div className="stat-number">{formatNumber(resultsData.data.artist.listeners)}</div>
                      <div className="stat-label">Listeners</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-number">{formatNumber(resultsData.data.artist.playcount)}</div>
                      <div className="stat-label">Plays</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-number">{resultsData.data.top_tracks ? resultsData.data.top_tracks.length : 0}</div>
                      <div className="stat-label">Top Tracks</div>
                    </div>
                  </div>
                  <div
                    className={`artist-bio ${bioCollapsed ? 'collapsed' : ''}`}
                    id="artistBio"
                  >
                    {resultsData.data.artist.bio || 'No bio available'}
                  </div>
                  <span className="read-more" id="readMoreBtn" onClick={() => setBioCollapsed(!bioCollapsed)}>
                    {bioCollapsed ? 'Read More' : 'Read Less'}
                  </span>
                  <div className="artist-action-bar">
                    {resultsData.data.top_tracks && resultsData.data.top_tracks.length > 0 && (
                      <button
                        type="button"
                        className="smart-mix-play-btn"
                        onClick={() => {
                          const first = resultsData.data.top_tracks[0];
                          startRadio(
                            first.name,
                            first.artist || resultsData.data.artist.name,
                            first.image || resultsData.data.artist.image || '',
                            first.id || ''
                          );
                        }}
                      >
                        <i className="fas fa-broadcast-tower"></i> Start Artist Radio
                      </button>
                    )}
                    {resultsData.data.artist.url && (
                      <a href={resultsData.data.artist.url} target="_blank" rel="noreferrer" className="artist-link">
                        <i className="fas fa-external-link-alt"></i> View Artist Profile
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* Top Tracks */}
              {resultsData.data.top_tracks && resultsData.data.top_tracks.length > 0 && (
                <div className="music-section">
                  <div className="section-header">
                    <div className="section-title">
                      <i className="fas fa-chart-simple"></i> Top Tracks
                    </div>
                  </div>
                  <div className="tracks-grid">
                    {resultsData.data.top_tracks.map((track, index) => {
                      const artistName = track.artist || resultsData.data.artist.name;
                      const trackImg = track.image || resultsData.data.artist.image || '';
                      const query = `${track.name} ${artistName}`;
                      const liked = isTrackLiked(track.name, artistName);
                      const isThis = isTrackPlayingMatch(currentTrack, {
                        id: track.id,
                        track: track.name,
                        artist: artistName,
                      });
                      const trackQueue = resultsData.data.top_tracks.map((t) => ({
                        track: t.name,
                        artist: t.artist || resultsData.data.artist.name,
                        image: t.image || resultsData.data.artist.image || '',
                        id: t.id || '',
                      }));

                      const handlePlayArtistTrack = () => {
                        if (isThis) {
                          if (isPlaying || isPlayerLoading) pauseMusic();
                          else resumeMusic();
                        } else {
                          playMusic(track.name, artistName, trackImg, trackQueue, index);
                        }
                      };

                      return (
                        <div key={track.id || index} className={`track-item ${isThis ? 'track-item-playing' : ''}`}>
                          {trackImg && (
                            <div className="track-thumbnail-wrap" onClick={handlePlayArtistTrack}>
                              <img
                                src={trackImg}
                                className="track-thumbnail-img"
                                alt={track.name}
                                onError={(e) => {
                                  e.target.onerror = null;
                                  e.target.src = 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
                                }}
                              />
                            </div>
                          )}
                          <div className="track-info" onClick={handlePlayArtistTrack}>
                            <div className="track-name">
                              {index + 1}. {track.name}
                            </div>
                            <div className="track-stats">
                              <i className="fas fa-microphone"></i> {artistName}
                              {Number(track.playcount) > 0 && (
                                <>
                                  {' '}• <i className="fas fa-play"></i> {formatNumber(track.playcount)} plays
                                </>
                              )}
                            </div>
                          </div>
                          <div className="track-actions">
                            <i
                              className={`${liked ? 'fas' : 'far'} fa-heart`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleTrackLike(track.name, artistName, trackImg);
                              }}
                              style={{
                                color: liked ? 'var(--neon-pink)' : 'var(--text-muted)',
                                cursor: 'pointer',
                                fontSize: '17px',
                              }}
                              title="Like Track"
                            ></i>
                            <i
                              className="fas fa-plus"
                              onClick={(e) => {
                                e.stopPropagation();
                                openModal('addToPl', { track: track.name, artist: artistName, image: trackImg });
                              }}
                              style={{ color: 'var(--text-muted)', cursor: 'pointer', fontSize: '15px' }}
                              title="Add to Playlist"
                            ></i>
                            <i
                              className="fas fa-list-ol"
                              onClick={(e) => {
                                e.stopPropagation();
                                addToQueue({ track: track.name, artist: artistName, image: trackImg, id: track.id || '' });
                              }}
                              style={{ color: 'var(--text-muted)', cursor: 'pointer', fontSize: '14px' }}
                              title="Add to Queue"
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
                            <div className="track-play" onClick={handlePlayArtistTrack}>
                              <i className={isThis && isPlayerLoading ? 'fas fa-spinner fa-spin' : isThis && isPlaying ? 'fas fa-pause' : 'fas fa-play'}></i>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Top Albums */}
              {resultsData.data.top_albums && resultsData.data.top_albums.length > 0 && (
                <div className="music-section">
                  <div className="section-header">
                    <div className="section-title">
                      <i className="fas fa-compact-disc"></i> Top Albums
                    </div>
                  </div>
                  <div className="albums-grid">
                    {resultsData.data.top_albums.map((album, idx) => {
                      const albumImg =
                        album.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500&auto=format&fit=crop&q=60';
                      return (
                        <div
                          key={idx}
                          className="album-card"
                          onClick={() =>
                            openModal('collection', {
                              type: 'album',
                              id: album.id || '',
                              title: album.name,
                              artist: album.artist || resultsData.data.artist.name,
                              image: albumImg,
                            })
                          }
                        >
                          <div className="album-cover">
                            <img
                              src={albumImg}
                              alt={album.name}
                              onError={(e) => {
                                e.target.src = 'https://via.placeholder.com/300?text=Album';
                              }}
                            />
                          </div>
                          <div className="album-name">{album.name}</div>
                          <div style={{ fontSize: '12px', color: 'var(--neon-cyan)', marginTop: '4px' }}>
                            <i className="fas fa-play"></i> Open Album
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Similar Artists ("Fans Also Like") */}
              {resultsData.data.similar_artists && resultsData.data.similar_artists.length > 0 && (
                <div className="music-section" style={{ marginTop: '34px' }}>
                  <div className="section-header">
                    <div className="section-title">
                      <i className="fas fa-users"></i> Fans Also Like
                    </div>
                  </div>
                  <div className="similar-artists-strip">
                    {resultsData.data.similar_artists.map((sim, idx) => (
                      <div
                        key={sim.name || idx}
                        className="search-artist-pill similar-artist-card"
                        onClick={() => searchArtist(sim.name)}
                      >
                        <img
                          src={sim.image || 'https://via.placeholder.com/150?text=Artist'}
                          alt={sim.name}
                          onError={(e) => {
                            e.target.onerror = null;
                            e.target.src = 'https://via.placeholder.com/150?text=Artist';
                          }}
                        />
                        <div className="search-artist-name">{sim.name}</div>
                        <div className="search-artist-tag">{sim.tag || 'Similar Artist'}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. Track Results */}
          {resultsData.type === 'track' && (() => {
            const exactMatches = resultsData.data.filter((t) => !t.isRelated);
            const relatedMatches = resultsData.data.filter((t) => t.isRelated);
            const trackQueue = resultsData.data.map((t) => ({
              track: t.name,
              artist: t.artist || 'Unknown Artist',
              image: t.image || '',
              id: t.id || '',
            }));

            return (
              <div className="music-section">
                <div className="section-header">
                  <div className="section-title">
                    <i className="fas fa-music"></i>{' '}
                    {relatedMatches.length > 0 && exactMatches.length > 0
                      ? `Track Results (${exactMatches.length} exact • ${relatedMatches.length} related)`
                      : `Track Results (${resultsData.data.length} found)`}
                  </div>
                </div>
                <div className="track-results-grid">
                  {resultsData.data.map((track, index) => {
                    const prevTrack = index > 0 ? resultsData.data[index - 1] : null;
                    const showRelatedDivider = !!track.isRelated && (!prevTrack || !prevTrack.isRelated);
                    const trackName = track.name;
                    const artistName = track.artist || 'Unknown Artist';
                    const query = `${trackName} ${artistName}`;
                    const liked = isTrackLiked(trackName, artistName);
                    const trackImg =
                      track.image || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
                    const isThis = isTrackPlayingMatch(currentTrack, {
                      id: track.id,
                      track: trackName,
                      artist: artistName,
                    });
                    const handlePlayTrackResult = () => {
                      if (isThis) {
                        if (isPlaying || isPlayerLoading) pauseMusic();
                        else resumeMusic();
                      } else {
                        playMusic(trackName, artistName, trackImg, trackQueue, index);
                      }
                    };

                    return (
                      <React.Fragment key={track.id || `${trackName}-${index}`}>
                        {showRelatedDivider && (
                          <div className="related-tracks-divider">
                            <span>
                              <i className="fas fa-compact-disc"></i> Related Songs &amp; Similar Vibes
                            </span>
                          </div>
                        )}
                        <div className={`track-item ${isThis ? 'track-item-playing' : ''} ${track.isRelated ? 'track-item-related' : ''}`}>
                          <div
                            className="track-thumbnail-wrap"
                            onClick={handlePlayTrackResult}
                          >
                            <img
                              src={trackImg}
                              className="track-thumbnail-img"
                              alt={trackName}
                              onError={(e) => {
                                e.target.onerror = null;
                                e.target.src =
                                  'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
                              }}
                            />
                          </div>
                          <div
                            className="track-info"
                            onClick={handlePlayTrackResult}
                          >
                            <div className="track-name">
                              <span>{index + 1}. {trackName}</span>
                              {track.isRelated && (
                                <span className="track-related-badge">Related</span>
                              )}
                            </div>
                            <div className="track-stats">
                              <i className="fas fa-microphone"></i> {artistName}{' '}
                              {track.album && (
                                <>
                                  {' '}• <i className="fas fa-compact-disc"></i> {track.album}
                                </>
                              )}{' '}
                              {track.year && `(${track.year})`}
                            </div>
                          </div>
                          <div className="track-actions">
                            <i
                              className={`${liked ? 'fas' : 'far'} fa-heart`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleTrackLike(trackName, artistName, trackImg);
                              }}
                              style={{
                                color: liked ? 'var(--neon-pink)' : 'var(--text-muted)',
                                cursor: 'pointer',
                                fontSize: '17px',
                              }}
                              title="Like Track"
                            ></i>
                            <i
                              className="fas fa-plus"
                              onClick={(e) => {
                                e.stopPropagation();
                                openModal('addToPl', { track: trackName, artist: artistName, image: trackImg });
                              }}
                              style={{ color: 'var(--text-muted)', cursor: 'pointer', fontSize: '15px' }}
                              title="Add to Playlist"
                            ></i>
                            <i
                              className="fas fa-list-ol"
                              onClick={(e) => {
                                e.stopPropagation();
                                addToQueue({ track: trackName, artist: artistName, image: trackImg, id: track.id || '' });
                              }}
                              style={{ color: 'var(--text-muted)', cursor: 'pointer', fontSize: '14px' }}
                              title="Add to Queue"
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
                              onClick={handlePlayTrackResult}
                            >
                              <i className={isThis && isPlayerLoading ? 'fas fa-spinner fa-spin' : isThis && isPlaying ? 'fas fa-pause' : 'fas fa-play'}></i>
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* 3. Album Results */}
          {resultsData.type === 'album' && (
            <div className="music-section">
              <div className="section-header">
                <div className="section-title">
                  <i className="fas fa-compact-disc"></i> Albums Found ({resultsData.data.length})
                </div>
              </div>
              <div className="collection-grid">
                {resultsData.data.map((alb, idx) => {
                  const img =
                    alb.image || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=500&auto=format&fit=crop&q=60';
                  return (
                    <div
                      key={alb.id || idx}
                      className="collection-card"
                      onClick={() =>
                        openModal('collection', {
                          type: 'album',
                          id: alb.id,
                          title: alb.title,
                          artist: alb.artist,
                          image: img,
                        })
                      }
                    >
                      <div className="collection-cover-wrap">
                        <img
                          src={img}
                          className="collection-cover-img"
                          alt={alb.title}
                          onError={(e) => {
                            e.target.src = 'https://via.placeholder.com/300?text=Album';
                          }}
                        />
                        <span className="collection-type-badge">Album</span>
                        <div className="collection-hover-play">
                          <i className="fas fa-play"></i>
                        </div>
                      </div>
                      <div className="collection-card-title">{alb.title}</div>
                      <div className="collection-card-subtitle">{alb.artist}</div>
                      <div className="collection-card-footer">
                        <span>{alb.year ? alb.year : 'Album'}</span>
                        <span style={{ color: 'var(--neon-cyan)' }}>
                          <i className="fas fa-arrow-right"></i>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. Playlist Results */}
          {resultsData.type === 'playlist' && (
            <div className="music-section">
              <div className="section-header">
                <div className="section-title">
                  <i className="fas fa-list"></i> Playlists Found ({resultsData.data.length})
                </div>
              </div>
              <div className="collection-grid">
                {resultsData.data.map((pl, idx) => {
                  const img =
                    pl.image || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60';
                  return (
                    <div
                      key={pl.id || idx}
                      className="collection-card"
                      onClick={() =>
                        openModal('collection', {
                          type: 'playlist',
                          id: pl.id,
                          title: pl.title,
                          image: img,
                        })
                      }
                    >
                      <div className="collection-cover-wrap">
                        <img
                          src={img}
                          className="collection-cover-img"
                          alt={pl.title}
                          onError={(e) => {
                            e.target.src = 'https://via.placeholder.com/300?text=Playlist';
                          }}
                        />
                        <span
                          className="collection-type-badge"
                          style={{ color: 'var(--neon-pink)', borderColor: 'rgba(255,8,68,0.3)' }}
                        >
                          Playlist
                        </span>
                        <div className="collection-hover-play">
                          <i className="fas fa-play"></i>
                        </div>
                      </div>
                      <div className="collection-card-title">{pl.title}</div>
                      <div className="collection-card-subtitle">{pl.artist || 'Curated Playlist'}</div>
                      <div className="collection-card-footer">
                        <span>{pl.count ? `${pl.count} Songs` : 'Playlist'}</span>
                        <span style={{ color: 'var(--neon-pink)' }}>
                          <i className="fas fa-arrow-right"></i>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

