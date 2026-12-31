import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useUI } from './UIContext';
import { useAuth } from './AuthContext';
import { userApiFetch } from './LibraryContext';
import { getOfflineBlobUrl, isTrackOffline } from '../utils/offlineCache';

const PlayerContext = createContext();

const EQ_PRESETS = {
  normal: { label: 'Normal', bass: 0, mid: 0, treble: 0, reverb: 0 },
  slowedReverb: { label: 'Slowed + Reverb', bass: 4, mid: 0, treble: -2, reverb: 0.48, speed: 0.85, preservePitch: false },
  bass: { label: 'Bass Boost', bass: 7, mid: 0, treble: 1, reverb: 0 },
  vocal: { label: 'Vocal Clear', bass: -2, mid: 5, treble: 3, reverb: 0.08 },
  lofi: { label: 'Lo-Fi Warm', bass: 4, mid: 1, treble: -5, reverb: 0.22 },
  club: { label: 'Club / Party', bass: 6, mid: -1, treble: 5, reverb: 0.14 },
};

function createReverbImpulse(ctx, durationSec = 2.4, decay = 2.5) {
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.floor(sampleRate * durationSec);
  const impulse = ctx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const channelData = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const n = length - i;
      channelData[i] = (Math.random() * 2 - 1) * Math.pow(n / length, decay);
    }
  }
  return impulse;
}

function loadSavedHistory() {
  try {
    const raw = localStorage.getItem('melodysphere_recently_played');
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function loadSavedLastTrack() {
  try {
    const raw = localStorage.getItem('melodysphere_last_track');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.track ? parsed : null;
  } catch (e) {
    return null;
  }
}

export { EQ_PRESETS };

export function PlayerProvider({ children }) {
  const { showToast } = useUI();
  const { user, accessToken, authReady } = useAuth();
  const initialLastTrack = useRef(loadSavedLastTrack());
  const [currentTrack, setCurrentTrack] = useState(() => initialLastTrack.current); // { track, artist, image, id }
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(() => Number(initialLastTrack.current?.savedTime) || 0);
  const [duration, setDuration] = useState(() => Number(initialLastTrack.current?.savedDuration) || 0);
  const [volume, setVolume] = useState(100);
  const [isMuted, setIsMuted] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState('off'); // 'off' | 'all' | 'one'
  const [isLoading, setIsLoading] = useState(false);
  const [playlistQueue, setPlaylistQueue] = useState(() => (initialLastTrack.current ? [initialLastTrack.current] : []));
  const [currentTrackIndex, setCurrentTrackIndex] = useState(() => (initialLastTrack.current ? 0 : -1));
  const [isPlayerVisible, setIsPlayerVisible] = useState(() => !!initialLastTrack.current);
  const [playbackSource, setPlaybackSource] = useState(null); // 'jiosaavn' | 'youtube'
  const [activeQueueContext, setActiveQueueContext] = useState(null); // 'smartMix' | 'radio' | null
  const [ambientGlow, setAmbientGlow] = useState('rgba(0, 242, 254, 0.4)');
  const [sleepTimer, setSleepTimerState] = useState(null); // { mode: 'minutes', endTime } | { mode: 'end-of-song' }
  const [recentlyPlayed, setRecentlyPlayed] = useState(loadSavedHistory);
  const [eqPreset, setEqPresetState] = useState(() => localStorage.getItem('melodysphere_eq') || 'normal');
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [is8DAudio, setIs8DAudioState] = useState(() => localStorage.getItem('melodysphere_8d') === '1');

  const audioRef = useRef(null);
  const audioCtxRef = useRef(null);
  const eqFiltersRef = useRef(null);
  const analyserRef = useRef(null);
  const analyserBufRef = useRef(null);
  const radioAudioRef = useRef(null);
  const offlineBlobUrlRef = useRef(null);
  const eqSourceInitRef = useRef(false);
  const eqPresetRef = useRef(eqPreset);
  const playbackRateRef = useRef(1);
  const is8DAudioRef = useRef(is8DAudio);
  const ytPlayerRef = useRef(null);
  const ytReadyRef = useRef(false);
  const ytFallbackQueueRef = useRef([]);
  const ytWatchdogRef = useRef(null);
  const pendingYtLoadRef = useRef(null);
  const isChangingSongRef = useRef(false);
  const playRequestIdRef = useRef(0);
  const lastPrevTapRef = useRef(0);
  const volumeRef = useRef(100);
  const lastVolumeRef = useRef(100);
  const isMutedRef = useRef(false);
  const accessTokenRef = useRef(accessToken);
  const isPlayingRef = useRef(false);
  const isLoadingRef = useRef(false);
  const playbackSourceRef = useRef(null);
  const activeQueueContextRef = useRef(null);
  const currentTimeRef = useRef(Number(initialLastTrack.current?.savedTime) || 0);
  const durationRef = useRef(Number(initialLastTrack.current?.savedDuration) || 0);
  const pendingResumeSeekRef = useRef(Number(initialLastTrack.current?.savedTime) || 0);
  const pendingResumeTrackRef = useRef(initialLastTrack.current?.track || '');
  const resolvedTrackCacheRef = useRef(new Map());
  const inFlightResolveRef = useRef(new Map());
  const prefetchTimerRef = useRef(null);
  const recentlyPlayedRef = useRef(recentlyPlayed);

  // Sync refs to prevent stale closures in event listeners
  const playlistQueueRef = useRef([]);
  const currentTrackIndexRef = useRef(-1);
  const repeatModeRef = useRef('off');
  const isShuffleRef = useRef(false);
  const sleepTimerRef = useRef(null);
  const currentTrackRef = useRef(null);
  const unplayedShuffleIndicesRef = useRef([]);
  const handleTrackEndedRef = useRef();

  useEffect(() => {
    playlistQueueRef.current = playlistQueue;
  }, [playlistQueue]);
  useEffect(() => {
    currentTrackIndexRef.current = currentTrackIndex;
  }, [currentTrackIndex]);
  useEffect(() => {
    repeatModeRef.current = repeatMode;
  }, [repeatMode]);
  useEffect(() => {
    isShuffleRef.current = isShuffle;
  }, [isShuffle]);
  const setIsPlayingSync = useCallback((val) => {
    const next = Boolean(val);
    isPlayingRef.current = next;
    setIsPlaying(next);
  }, []);

  const setIsLoadingSync = useCallback((val) => {
    const next = Boolean(val);
    isLoadingRef.current = next;
    setIsLoading(next);
  }, []);

  const setPlaybackSourceSync = useCallback((src) => {
    playbackSourceRef.current = src || null;
    setPlaybackSource(src || null);
  }, []);

  const setQueueContextSync = useCallback((ctx) => {
    activeQueueContextRef.current = ctx || null;
    setActiveQueueContext(ctx || null);
  }, []);

  useEffect(() => {
    playbackSourceRef.current = playbackSource;
  }, [playbackSource]);
  useEffect(() => {
    activeQueueContextRef.current = activeQueueContext;
  }, [activeQueueContext]);
  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);
  useEffect(() => {
    sleepTimerRef.current = sleepTimer;
  }, [sleepTimer]);
  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);
  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);
  useEffect(() => {
    accessTokenRef.current = accessToken;
  }, [accessToken]);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);
  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);
  useEffect(() => {
    recentlyPlayedRef.current = recentlyPlayed;
  }, [recentlyPlayed]);

  const setEqPreset = useCallback((preset) => {
    const clean = EQ_PRESETS[preset] ? preset : 'normal';
    const prevPreset = eqPresetRef.current;
    setEqPresetState(clean);
    if (clean === 'slowedReverb') {
      setPlaybackRateState(EQ_PRESETS.slowedReverb.speed || 0.85);
    } else if (prevPreset === 'slowedReverb' && playbackRateRef.current === (EQ_PRESETS.slowedReverb.speed || 0.85)) {
      setPlaybackRateState(1);
    }
    userApiFetch(
      '/api/user/profile',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eqPreset: clean }),
      },
      accessTokenRef.current
    ).catch(() => {});
  }, []);

  // Sync user profile (EQ preset, last track) & listening history across Guest/Supabase accounts
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;

    async function syncPlayerState() {
      try {
        const [profRes, histRes] = await Promise.all([
          userApiFetch('/api/user/profile', {}, accessToken),
          userApiFetch('/api/user/history', {}, accessToken),
        ]);
        if (cancelled) return;

        const profData = await profRes.json().catch(() => ({}));
        if (!cancelled && profData.success && profData.profile) {
          const p = profData.profile;
          if (p.eqPreset && EQ_PRESETS[p.eqPreset]) {
            if (user?.id || p.eqPreset !== 'normal') {
              setEqPresetState(p.eqPreset);
            } else if (eqPresetRef.current && eqPresetRef.current !== 'normal') {
              userApiFetch(
                '/api/user/profile',
                {
                  method: 'PUT',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ eqPreset: eqPresetRef.current }),
                },
                accessToken
              ).catch(() => {});
            }
          }

          if (p.lastTrack && p.lastTrack.track) {
            if (user?.id && !isPlayingRef.current) {
              setCurrentTrack(p.lastTrack);
              setPlaylistQueue((prev) => (prev && prev.length > 0 ? prev : [p.lastTrack]));
              setCurrentTrackIndex((prev) => (prev >= 0 ? prev : 0));
              setIsPlayerVisible(true);
              try {
                localStorage.setItem('melodysphere_last_track', JSON.stringify(p.lastTrack));
              } catch (e) {}
            }
          } else if (initialLastTrack.current && initialLastTrack.current.track) {
            userApiFetch(
              '/api/user/profile',
              {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ lastTrack: initialLastTrack.current, merge: true }),
              },
              accessToken
            ).catch(() => {});
          }
        }

        const histData = await histRes.json().catch(() => ({}));
        if (!cancelled && histData.success && Array.isArray(histData.history)) {
          const serverHist = histData.history;
          const localHist = recentlyPlayedRef.current || [];

          const missingLocal = localHist.filter((l) => {
            const lt = (l?.track || '').toLowerCase().trim();
            const la = (l?.artist || '').toLowerCase().trim();
            return lt && !serverHist.some((s) => (s?.track || '').toLowerCase().trim() === lt && (s?.artist || '').toLowerCase().trim() === la);
          });

          if ((user?.id && missingLocal.length > 0) || (!user?.id && serverHist.length === 0 && localHist.length > 0)) {
            const toUpload = user?.id ? missingLocal : localHist;
            const mergeRes = await userApiFetch(
              '/api/user/history',
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items: toUpload }),
              },
              accessToken
            );
            const mergeData = await mergeRes.json().catch(() => ({}));
            if (!cancelled && mergeData.success && Array.isArray(mergeData.history)) {
              setRecentlyPlayed(mergeData.history);
              try {
                localStorage.setItem('melodysphere_recently_played', JSON.stringify(mergeData.history));
              } catch (e) {}
            }
          } else if (serverHist.length > 0 || user?.id) {
            setRecentlyPlayed(serverHist);
            try {
              localStorage.setItem('melodysphere_recently_played', JSON.stringify(serverHist));
            } catch (e) {}
          }
        }
      } catch (e) {}
    }

    syncPlayerState();
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.id, accessToken]);
  useEffect(() => {
    eqPresetRef.current = eqPreset;
    localStorage.setItem('melodysphere_eq', eqPreset);
    const cfg = EQ_PRESETS[eqPreset] || EQ_PRESETS.normal;
    if (audioRef.current) {
      const shouldPreserve = cfg.preservePitch !== false;
      try {
        audioRef.current.preservesPitch = shouldPreserve;
        audioRef.current.mozPreservesPitch = shouldPreserve;
        audioRef.current.webkitPreservesPitch = shouldPreserve;
      } catch (e) {}
    }
    if (eqFiltersRef.current) {
      eqFiltersRef.current.bass.gain.value = cfg.bass;
      eqFiltersRef.current.mid.gain.value = cfg.mid;
      eqFiltersRef.current.treble.gain.value = cfg.treble;
      const rev = Math.max(0, Math.min(0.8, cfg.reverb || 0));
      if (eqFiltersRef.current.dryGain && eqFiltersRef.current.wetGain) {
        eqFiltersRef.current.dryGain.gain.value = 1 - rev * 0.45;
        eqFiltersRef.current.wetGain.gain.value = rev;
      }
    }
  }, [eqPreset]);
  useEffect(() => {
    is8DAudioRef.current = is8DAudio;
    try {
      localStorage.setItem('melodysphere_8d', is8DAudio ? '1' : '0');
    } catch (e) {}
    const filters = eqFiltersRef.current;
    const ctx = audioCtxRef.current;
    if (filters?.panner && filters?.lfoDepth && ctx) {
      try {
        filters.lfoDepth.gain.setTargetAtTime(is8DAudio ? 0.88 : 0, ctx.currentTime, 0.08);
        if (!is8DAudio) {
          filters.panner.pan.setTargetAtTime(0, ctx.currentTime, 0.08);
        }
      } catch (e) {}
    }
  }, [is8DAudio]);

  const toggle8DAudio = useCallback(() => {
    setIs8DAudioState((prev) => !prev);
  }, []);

  useEffect(() => {
    playbackRateRef.current = playbackRate;
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
    if (playbackSourceRef.current === 'youtube' && ytPlayerRef.current?.setPlaybackRate) {
      try {
        ytPlayerRef.current.setPlaybackRate(playbackRate);
      } catch (e) {}
    }
  }, [playbackRate]);

  // Initialize Web Audio API Equalizer lazily on HTML5 audio element
  const ensureAudioEqualizer = useCallback(() => {
    try {
      if (!audioRef.current) return;
      // In Android WebView / Capacitor APK, routing <audio> through Web Audio API causes buffer stuttering
      if (window.MelodyAndroidMedia || window.Capacitor?.isNativePlatform?.()) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      if (!eqSourceInitRef.current) {
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(audioRef.current);
        const bass = ctx.createBiquadFilter();
        bass.type = 'lowshelf';
        bass.frequency.value = 120;

        const mid = ctx.createBiquadFilter();
        mid.type = 'peaking';
        mid.frequency.value = 1000;
        mid.Q.value = 1;

        const treble = ctx.createBiquadFilter();
        treble.type = 'highshelf';
        treble.frequency.value = 8000;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.78;

        const cfg = EQ_PRESETS[eqPresetRef.current] || EQ_PRESETS.normal;
        bass.gain.value = cfg.bass;
        mid.gain.value = cfg.mid;
        treble.gain.value = cfg.treble;

        const convolver = ctx.createConvolver();
        convolver.buffer = createReverbImpulse(ctx, 2.4, 2.5);
        const dryGain = ctx.createGain();
        const wetGain = ctx.createGain();
        const rev = Math.max(0, Math.min(0.8, cfg.reverb || 0));
        dryGain.gain.value = 1 - rev * 0.45;
        wetGain.gain.value = rev;

        // 8D Spatial Panning Node + Smooth LFO Oscillator (runs on hardware audio thread)
        const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
        let lfoDepth = null;
        if (panner) {
          const lfo = ctx.createOscillator();
          lfo.type = 'sine';
          lfo.frequency.value = 0.15;
          lfoDepth = ctx.createGain();
          lfoDepth.gain.value = is8DAudioRef.current ? 0.88 : 0;
          lfo.connect(lfoDepth);
          lfoDepth.connect(panner.pan);
          lfo.start();
        }

        source.connect(bass);
        bass.connect(mid);
        mid.connect(treble);
        treble.connect(dryGain);
        treble.connect(convolver);
        convolver.connect(wetGain);
        if (panner) {
          dryGain.connect(panner);
          wetGain.connect(panner);
          panner.connect(analyser);
        } else {
          dryGain.connect(analyser);
          wetGain.connect(analyser);
        }
        analyser.connect(ctx.destination);

        if (audioRef.current) {
          const shouldPreserve = cfg.preservePitch !== false;
          try {
            audioRef.current.preservesPitch = shouldPreserve;
            audioRef.current.mozPreservesPitch = shouldPreserve;
            audioRef.current.webkitPreservesPitch = shouldPreserve;
          } catch (e) {}
        }

        audioCtxRef.current = ctx;
        eqFiltersRef.current = { bass, mid, treble, dryGain, wetGain, convolver, panner, lfoDepth };
        analyserRef.current = analyser;
        analyserBufRef.current = new Uint8Array(analyser.frequencyBinCount);
        eqSourceInitRef.current = true;
      }

      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
    } catch (e) {
      console.warn('Web Audio EQ skipped:', e.message);
    }
  }, []);

  // Read live FFT spectrum data (falls back to rhythmic waveform when CORS/YouTube prevents raw FFT)
  const getVisualizerData = useCallback((barCount = 24) => {
    const out = new Array(barCount).fill(0.08);
    if (!isPlayingRef.current) return out;

    const analyser = analyserRef.current;
    const buf = analyserBufRef.current;
    if (analyser && buf && playbackSourceRef.current !== 'youtube') {
      try {
        analyser.getByteFrequencyData(buf);
        let maxVal = 0;
        for (let i = 0; i < buf.length; i++) {
          if (buf[i] > maxVal) maxVal = buf[i];
        }
        if (maxVal > 4) {
          for (let i = 0; i < barCount; i++) {
            const bin = Math.min(buf.length - 1, Math.floor((i / barCount) * buf.length * 0.75));
            out[i] = Math.max(0.08, Math.min(1, buf[bin] / 235));
          }
          return out;
        }
      } catch (e) {}
    }

    // Organic beat fallback when cross-origin audio blocks WebAudio FFT sampling
    const t = Date.now() / 180;
    for (let i = 0; i < barCount; i++) {
      const wave1 = Math.sin(t + i * 0.45) * 0.35;
      const wave2 = Math.cos(t * 1.6 - i * 0.28) * 0.25;
      const centerBoost = 1 - Math.abs(i - barCount / 2) / (barCount * 0.75);
      out[i] = Math.max(0.12, Math.min(0.95, 0.36 + (wave1 + wave2) * centerBoost));
    }
    return out;
  }, []);

  const recordPlayHistory = useCallback((meta) => {
    if (!meta || !meta.track) return;
    const item = {
      track: meta.track,
      artist: meta.artist || '',
      album: meta.album || '',
      image: meta.image || '',
      id: meta.id || '',
    };
    try {
      localStorage.setItem('melodysphere_last_track', JSON.stringify(item));
    } catch (e) {}

    userApiFetch(
      '/api/user/history',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item),
      },
      accessTokenRef.current
    ).catch(() => {});

    userApiFetch(
      '/api/user/profile',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lastTrack: item }),
      },
      accessTokenRef.current
    ).catch(() => {});

    setRecentlyPlayed((prev) => {
      const tLow = item.track.toLowerCase().trim();
      const aLow = item.artist.toLowerCase().trim();
      const filtered = (prev || []).filter((x) => {
        const xt = (x.track || '').toLowerCase().trim();
        const xa = (x.artist || '').toLowerCase().trim();
        return !(xt === tLow && (!aLow || !xa || xa === aLow));
      });
      const updated = [item, ...filtered].slice(0, 15);
      try {
        localStorage.setItem('melodysphere_recently_played', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
  }, []);

  const clearRecentlyPlayed = useCallback(() => {
    setRecentlyPlayed([]);
    try {
      localStorage.removeItem('melodysphere_recently_played');
    } catch (e) {}
    userApiFetch('/api/user/history', { method: 'DELETE' }, accessTokenRef.current).catch(() => {});
  }, []);

  // Keep body class synced with player visibility so modals and bottom-sheets adapt
  useEffect(() => {
    if (isPlayerVisible) {
      document.body.classList.add('player-active');
    } else {
      document.body.classList.remove('player-active');
    }
    return () => {
      document.body.classList.remove('player-active');
    };
  }, [isPlayerVisible]);

  // Initialize HTML5 Audio & YouTube IFrame
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audioRef.current = audio;

    const handleTimeUpdate = () => {
      if (!isChangingSongRef.current) {
        setCurrentTime(audio.currentTime);
        if (audio.duration && !isNaN(audio.duration)) {
          setDuration(audio.duration);
        }
      }
    };

    const handlePlay = () => {
      if (playbackSourceRef.current !== 'jiosaavn' && playbackSourceRef.current !== 'offline') {
        audio.pause();
        return;
      }
      setIsPlayingSync(true);
      setIsLoadingSync(false);
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
    };
    const handlePause = () => {
      if (isChangingSongRef.current) return;
      if (playbackSourceRef.current !== 'jiosaavn' && playbackSourceRef.current !== 'offline') return;
      setIsPlayingSync(false);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'paused';
      }
    };

    let stallTimer = null;
    const clearStallTimer = () => {
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };
    const handleBuffering = () => {
      if (isChangingSongRef.current || audio.paused) return;
      clearStallTimer();
      stallTimer = setTimeout(() => {
        if (!isChangingSongRef.current && !audio.paused && audio.readyState < 3) {
          window.dispatchEvent(new CustomEvent('melodysphere-network-stall'));
        }
      }, 2200);
    };
    const handlePlayingSmooth = () => {
      clearStallTimer();
    };

    const handleEnded = () => {
      if (isChangingSongRef.current) return;
      if (playbackSourceRef.current !== 'jiosaavn' && playbackSourceRef.current !== 'offline') return;
      if (handleTrackEndedRef.current) handleTrackEndedRef.current();
    };

    const handleError = () => {
      if (isChangingSongRef.current) return;
      console.warn('HTML5 Audio error, falling back to YouTube if active track exists');
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('play', handlePlay);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('waiting', handleBuffering);
    audio.addEventListener('stalled', handleBuffering);
    audio.addEventListener('playing', handlePlayingSmooth);
    audio.addEventListener('canplay', handlePlayingSmooth);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    // Initialize YouTube IFrame API
    window.onYouTubeIframeAPIReady = () => {
      ytPlayerRef.current = new window.YT.Player('youtubePlayer', {
        height: '2',
        width: '2',
        host: 'https://www.youtube.com',
        playerVars: {
          autoplay: 1,
          playsinline: 1,
          enablejsapi: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          rel: 0,
          origin: typeof window !== 'undefined' ? window.location.origin : undefined,
        },
        events: {
          onReady: (event) => {
            ytReadyRef.current = true;
            try {
              const targetVol = isMutedRef.current ? 0 : volumeRef.current;
              event.target.setVolume(targetVol);
              if (pendingYtLoadRef.current) {
                const { videoId, startSec } = pendingYtLoadRef.current;
                pendingYtLoadRef.current = null;
                event.target.loadVideoById(videoId, startSec);
                event.target.playVideo?.();
              }
            } catch (e) {}
          },
          onStateChange: (event) => {
            if (event.data === window.YT.PlayerState.PLAYING) {
              if (playbackSourceRef.current !== 'youtube') {
                try {
                  event.target.pauseVideo?.();
                  event.target.stopVideo?.();
                } catch (e) {}
                return;
              }
              const cur = ytPlayerRef.current?.getCurrentTime?.() || 0;
              if (cur > 0.5 && ytWatchdogRef.current) {
                clearTimeout(ytWatchdogRef.current);
                ytWatchdogRef.current = null;
              }
              isChangingSongRef.current = false;
              setIsPlayingSync(true);
              setIsLoadingSync(false);
              try {
                const dur = ytPlayerRef.current?.getDuration?.();
                if (dur && !isNaN(dur)) setDuration(dur);
              } catch (e) {}
            } else if (event.data === window.YT.PlayerState.CUED) {
              if (playbackSourceRef.current !== 'youtube') return;
              try {
                event.target.playVideo();
              } catch (e) {}
            } else if (event.data === window.YT.PlayerState.PAUSED) {
              if (playbackSourceRef.current !== 'youtube' || isChangingSongRef.current) return;
              setIsPlayingSync(false);
            } else if (event.data === window.YT.PlayerState.ENDED) {
              if (playbackSourceRef.current !== 'youtube' || isChangingSongRef.current) return;
              if (handleTrackEndedRef.current) handleTrackEndedRef.current();
            }
          },
          onError: () => {
            if (playbackSourceRef.current !== 'youtube') return;
            const nextAltId = ytFallbackQueueRef.current.shift();
            if (nextAltId && ytPlayerRef.current?.loadVideoById) {
              try {
                ytPlayerRef.current.loadVideoById(nextAltId, 0);
                setCurrentTrack((prev) => (prev ? { ...prev, youtubeId: nextAltId } : prev));
                return;
              } catch (e) {}
            }
            isChangingSongRef.current = false;
            setIsLoadingSync(false);
            setIsPlayingSync(false);
          },
        },
      });
    };

    // If YT API already loaded
    if (window.YT && window.YT.Player) {
      window.onYouTubeIframeAPIReady();
    }

    return () => {
      clearStallTimer();
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('waiting', handleBuffering);
      audio.removeEventListener('stalled', handleBuffering);
      audio.removeEventListener('playing', handlePlayingSmooth);
      audio.removeEventListener('canplay', handlePlayingSmooth);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
      audio.pause();
    };
  }, []);

  // Poll YouTube player progress & duration while playing via YouTube fallback
  useEffect(() => {
    if (playbackSource !== 'youtube' || !isPlaying) return;
    const interval = setInterval(() => {
      if (isChangingSongRef.current || !ytPlayerRef.current) return;
      try {
        const cur = ytPlayerRef.current.getCurrentTime?.();
        const dur = ytPlayerRef.current.getDuration?.();
        if (typeof cur === 'number' && !isNaN(cur)) setCurrentTime(cur);
        if (typeof dur === 'number' && !isNaN(dur) && dur > 0) setDuration(dur);
      } catch (e) {}
    }, 500);
    return () => clearInterval(interval);
  }, [playbackSource, isPlaying]);

  // Extract Ambient Glow from Image
  const computeAmbientGlow = (imgUrl) => {
    if (!imgUrl) {
      setAmbientGlow('rgba(0, 242, 254, 0.4)');
      return;
    }
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.src = imgUrl;
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let r = 0, g = 0, b = 0, count = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] + data[i + 1] + data[i + 2] > 60) {
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            count++;
          }
        }
        if (count > 0) {
          setAmbientGlow(`rgba(${Math.round(r / count)}, ${Math.round(g / count)}, ${Math.round(b / count)}, 0.5)`);
        }
      } catch (e) {
        setAmbientGlow('rgba(0, 242, 254, 0.4)');
      }
    };
  };

  // Persist last active track + timestamp so reopening after OS close resumes cleanly
  const persistLastTrackSnapshot = useCallback(() => {
    const t = currentTrackRef.current;
    if (!t || !t.track || playbackSourceRef.current === 'radio') return;
    try {
      const snapshot = {
        track: t.track,
        artist: t.artist || '',
        album: t.album || '',
        image: t.image || '',
        id: t.id || '',
        savedTime: Math.max(0, Math.floor(currentTimeRef.current || 0)),
        savedDuration: Math.max(0, Math.floor(durationRef.current || 0)),
      };
      localStorage.setItem('melodysphere_last_track', JSON.stringify(snapshot));
    } catch (e) {}
  }, []);

  // Cached + deduplicated stream lookup so repeat plays and prefetched next tracks start in 0ms
  const resolveTrackStream = useCallback(async (trackName, artistName = '', trackId = '') => {
    const cleanArtist = artistName && !/unknown artist/i.test(artistName) ? artistName : '';
    const cacheKey = trackId && !String(trackId).startsWith('yt_')
      ? `id:${trackId}`
      : `q:${String(trackName || '').toLowerCase().trim()}::${cleanArtist.toLowerCase().trim()}`;

    const cached = resolvedTrackCacheRef.current.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    if (inFlightResolveRef.current.has(cacheKey)) {
      return inFlightResolveRef.current.get(cacheKey);
    }

    const saavnQuery = `${trackName} ${cleanArtist}`.trim();
    const saavnParams = new URLSearchParams({ q: saavnQuery, title: trackName });
    if (trackId) saavnParams.set('id', trackId);
    if (cleanArtist) saavnParams.set('artist', cleanArtist);

    const reqPromise = fetch(`/api/saavn/search?${saavnParams.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (data && (data.success || data.youtubeId)) {
          const entry = { data, expiresAt: Date.now() + 12 * 60 * 1000 };
          resolvedTrackCacheRef.current.set(cacheKey, entry);
          if (data.id) {
            resolvedTrackCacheRef.current.set(`id:${data.id}`, entry);
          }
          if (resolvedTrackCacheRef.current.size > 200) {
            const firstKey = resolvedTrackCacheRef.current.keys().next().value;
            if (firstKey !== undefined) resolvedTrackCacheRef.current.delete(firstKey);
          }
        }
        return data;
      })
      .finally(() => {
        inFlightResolveRef.current.delete(cacheKey);
      });

    inFlightResolveRef.current.set(cacheKey, reqPromise);
    return reqPromise;
  }, []);

  const prefetchTracks = useCallback((items = [], limit = 6) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const queue = items
      .slice(0, limit)
      .map((s) => ({
        track: s?.title || s?.name || s?.track || '',
        artist: s?.artist || '',
        id: s?.id || '',
      }))
      .filter((s) => s.track);
    if (queue.length === 0) return;

    setTimeout(async () => {
      for (let i = 0; i < queue.length; i += 2) {
        const batch = queue.slice(i, i + 2);
        await Promise.all(
          batch.map((item) => resolveTrackStream(item.track, item.artist, item.id).catch(() => null))
        );
      }
    }, 900);
  }, [resolveTrackStream]);

  const scheduleNextTrackPrefetch = useCallback((queue, index) => {
    if (prefetchTimerRef.current) {
      clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
    if (!Array.isArray(queue) || queue.length <= 1) return;
    const nextIdx = (index + 1) % queue.length;
    if (nextIdx === index) return;
    const nextItem = queue[nextIdx];
    if (!nextItem || !nextItem.track || (nextItem.id && String(nextItem.id).startsWith('yt_'))) return;

    prefetchTimerRef.current = setTimeout(() => {
      resolveTrackStream(nextItem.track, nextItem.artist || '', nextItem.id || '').catch(() => {});
    }, 900);
  }, [resolveTrackStream]);

  // Play a song by track and artist
  const playMusic = useCallback(async (track, artist, image = '', queue = null, index = -1, contextId = null) => {
    if (!track) return;
    const reqId = ++playRequestIdRef.current;
    const shouldRestoreSeek =
      pendingResumeSeekRef.current > 2 &&
      pendingResumeTrackRef.current &&
      pendingResumeTrackRef.current.toLowerCase() === String(track).toLowerCase();
    const resumeAt = shouldRestoreSeek ? pendingResumeSeekRef.current : 0;
    pendingResumeSeekRef.current = 0;
    pendingResumeTrackRef.current = '';

    isChangingSongRef.current = true;
    setIsLoadingSync(true);
    setIsPlayerVisible(true);
    setQueueContextSync(contextId);
    setCurrentTime(resumeAt);
    if (!resumeAt) setDuration(0);

    const targetIdx = index >= 0 ? index : 0;
    const queueId = (queue && queue[targetIdx]?.id) ? queue[targetIdx].id : null;
    const newMeta = {
      track,
      sourceTitle: track,
      sourceId: queueId,
      sourceArtist: artist,
      artist,
      image,
      id: queueId,
    };
    setCurrentTrack(newMeta);
    computeAmbientGlow(image);
    recordPlayHistory(newMeta);

    if (queue && queue.length > 0) {
      setPlaylistQueue(queue);
      setCurrentTrackIndex(targetIdx);
      if (isShuffleRef.current) {
        unplayedShuffleIndicesRef.current = queue
          .map((_, i) => i)
          .filter((i) => i !== targetIdx);
      }
    } else {
      setPlaylistQueue([newMeta]);
      setCurrentTrackIndex(0);
    }

    // Stop existing audio sources cleanly and cancel pending YouTube loads
    setIsPlayingSync(false);
    setPlaybackSourceSync(null);
    pendingYtLoadRef.current = null;
    ytFallbackQueueRef.current = [];
    if (ytWatchdogRef.current) {
      clearTimeout(ytWatchdogRef.current);
      ytWatchdogRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    if (radioAudioRef.current) {
      radioAudioRef.current.pause();
    }
    if (offlineBlobUrlRef.current) {
      try { URL.revokeObjectURL(offlineBlobUrlRef.current); } catch (e) {}
      offlineBlobUrlRef.current = null;
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.pauseVideo?.();
        ytPlayerRef.current.stopVideo?.();
      } catch (e) {}
    }

    try {
      // 0. True Offline Cache playback (0ms skip when not stored offline)
      const offlineUrl = isTrackOffline(track, artist)
        ? await getOfflineBlobUrl(track, artist)
        : null;
      if (playRequestIdRef.current !== reqId) {
        if (offlineUrl) try { URL.revokeObjectURL(offlineUrl); } catch (e) {}
        return;
      }
      if (offlineUrl && audioRef.current) {
        try {
          offlineBlobUrlRef.current = offlineUrl;
          setPlaybackSourceSync('offline');
          ensureAudioEqualizer();
          audioRef.current.volume = isMutedRef.current ? 0 : volumeRef.current / 100;
          audioRef.current.playbackRate = playbackRateRef.current || 1;
          audioRef.current.src = offlineUrl;
          audioRef.current.currentTime = 0;
          await audioRef.current.play();
          if (playRequestIdRef.current !== reqId) {
            if (audioRef.current?.src === offlineUrl) {
              audioRef.current.pause();
            }
            return;
          }
          if (resumeAt > 2) {
            const dur = audioRef.current.duration;
            if (!dur || Number.isNaN(dur) || resumeAt < dur - 2) {
              audioRef.current.currentTime = resumeAt;
              setCurrentTime(resumeAt);
            }
          }
          setIsPlayingSync(true);
          setIsLoadingSync(false);
          isChangingSongRef.current = false;
          scheduleNextTrackPrefetch(queue || playlistQueueRef.current, targetIdx);
          return;
        } catch (offErr) {
          console.warn('Offline cached play fallback to network:', offErr.message);
        }
      }

      // 0.5 Direct YouTube ID playback when track came from YouTube fallback search
      if (queueId && typeof queueId === 'string' && queueId.startsWith('yt_')) {
        const directYtId = queueId.slice(3);
        if (directYtId && ytPlayerRef.current) {
          setPlaybackSourceSync('youtube');
          const startSec = resumeAt > 2 ? Math.floor(resumeAt) : 0;
          if (ytReadyRef.current && ytPlayerRef.current.loadVideoById) {
            try { ytPlayerRef.current.setVolume?.(isMutedRef.current ? 0 : volumeRef.current); } catch (e) {}
            ytPlayerRef.current.loadVideoById(directYtId, startSec);
            try { ytPlayerRef.current.playVideo?.(); } catch (e) {}
          } else {
            pendingYtLoadRef.current = { videoId: directYtId, startSec };
          }
          setCurrentTrack((prev) => ({ ...prev, streamUrl: null, youtubeId: directYtId }));
          ytWatchdogRef.current = setTimeout(() => {
            if (playRequestIdRef.current !== reqId) return;
            const st = ytPlayerRef.current?.getPlayerState?.();
            if (st !== 1) {
              isChangingSongRef.current = false;
              setIsLoadingSync(false);
              setIsPlayingSync(false);
            }
          }, 5000);
          return;
        }
      }

      // 1. Try JioSaavn direct high quality stream (uses fast cache & deduplicated resolve)
      const searchData = await resolveTrackStream(track, artist, queueId);
      if (playRequestIdRef.current !== reqId) return;

      let streamUrl = null;
      let finalImg = image;
      let songId = queueId;
      let hasLyrics = false;

      if (searchData.success && searchData.streamUrl) {
        streamUrl = searchData.streamUrl;
        songId = searchData.id || songId;
        hasLyrics = !!searchData.has_lyrics;
        if (!finalImg && searchData.image) finalImg = searchData.image;
        const resolvedMeta = {
          track: searchData.title || track,
          sourceTitle: track,
          sourceId: queueId,
          sourceArtist: artist,
          artist: searchData.artist || artist,
          image: finalImg,
          id: songId,
          streamUrl: searchData.streamUrl,
          hasLyrics,
        };
        setCurrentTrack(resolvedMeta);
        recordPlayHistory(resolvedMeta);
      }

      if (finalImg && finalImg !== image) {
        computeAmbientGlow(finalImg);
      }

      if (streamUrl && audioRef.current) {
        try {
          setPlaybackSourceSync('jiosaavn');
          ensureAudioEqualizer();
          audioRef.current.volume = isMutedRef.current ? 0 : volumeRef.current / 100;
          audioRef.current.playbackRate = playbackRateRef.current || 1;
          audioRef.current.src = streamUrl;
          audioRef.current.currentTime = 0;
          await audioRef.current.play();
          if (playRequestIdRef.current !== reqId) {
            if (audioRef.current?.src === streamUrl) {
              audioRef.current.pause();
            }
            return;
          }
          if (resumeAt > 2) {
            const dur = audioRef.current.duration;
            if (!dur || Number.isNaN(dur) || resumeAt < dur - 2) {
              audioRef.current.currentTime = resumeAt;
              setCurrentTime(resumeAt);
            }
          }
          setIsPlayingSync(true);
          setIsLoadingSync(false);
          isChangingSongRef.current = false;
          scheduleNextTrackPrefetch(queue || playlistQueueRef.current, targetIdx);
          return;
        } catch (audioErr) {
          console.warn('JioSaavn HTML5 audio play failed, trying YouTube fallback:', audioErr.message);
          if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.removeAttribute('src');
            audioRef.current.load();
          }
        }
      }

      // 2. Fallback to YouTube (reuse inline youtubeId + alternate backup IDs from /api/saavn/search)
      if (playRequestIdRef.current !== reqId) return;
      let ytVideoId = searchData?.youtubeId || null;
      let altYtIds = Array.isArray(searchData?.alternateYoutubeIds) ? [...searchData.alternateYoutubeIds] : [];
      if (!ytVideoId) {
        const ytRes = await fetch(`/api/yt/search?q=${encodeURIComponent(track + ' ' + artist)}`);
        if (playRequestIdRef.current !== reqId) return;
        const ytData = await ytRes.json();
        ytVideoId = ytData.videoId || null;
        if (Array.isArray(ytData.alternateIds)) {
          altYtIds = [...ytData.alternateIds];
        }
      }

      if (ytVideoId && ytPlayerRef.current) {
        if (ytWatchdogRef.current) {
          clearTimeout(ytWatchdogRef.current);
          ytWatchdogRef.current = null;
        }
        ytFallbackQueueRef.current = altYtIds;
        setPlaybackSourceSync('youtube');
        const startSec = resumeAt > 2 ? Math.floor(resumeAt) : 0;
        if (ytReadyRef.current && ytPlayerRef.current.loadVideoById) {
          try {
            ytPlayerRef.current.setVolume?.(isMutedRef.current ? 0 : volumeRef.current);
          } catch (e) {}
          ytPlayerRef.current.loadVideoById(ytVideoId, startSec);
          try {
            ytPlayerRef.current.playVideo?.();
          } catch (e) {}
        } else {
          pendingYtLoadRef.current = { videoId: ytVideoId, startSec };
        }
        setCurrentTrack((prev) => ({
          ...prev,
          track,
          sourceTitle: track,
          sourceId: queueId,
          sourceArtist: artist,
          artist,
          image: finalImg,
          streamUrl: null,
          youtubeId: ytVideoId,
        }));
        const tryNextYtOnStall = () => {
          if (playRequestIdRef.current !== reqId) return;
          const st = ytPlayerRef.current?.getPlayerState?.();
          const cur = ytPlayerRef.current?.getCurrentTime?.() || 0;
          if (st === 1 && cur > 0.5) return; // Truly playing and advancing past 0:00
          const nextAlt = ytFallbackQueueRef.current.shift();
          if (nextAlt && ytPlayerRef.current?.loadVideoById) {
            try {
              ytPlayerRef.current.loadVideoById(nextAlt, 0);
              ytPlayerRef.current.playVideo?.();
              setCurrentTrack((prev) => (prev ? { ...prev, youtubeId: nextAlt } : prev));
              ytWatchdogRef.current = setTimeout(tryNextYtOnStall, 4500);
              return;
            } catch (e) {}
          }
          isChangingSongRef.current = false;
          setIsLoadingSync(false);
          setIsPlayingSync(false);
        };
        ytWatchdogRef.current = setTimeout(tryNextYtOnStall, 4500);
        scheduleNextTrackPrefetch(queue || playlistQueueRef.current, targetIdx);
      } else {
        console.warn('Could not play track from either JioSaavn or YouTube');
        showToast('Playback unavailable', `Could not stream "${track}"`, 'error');
        isChangingSongRef.current = false;
        setIsLoadingSync(false);
        setIsPlayingSync(false);
      }
    } catch (err) {
      console.error('Play music error:', err);
      if (playRequestIdRef.current === reqId) {
        isChangingSongRef.current = false;
        setIsLoadingSync(false);
        setIsPlayingSync(false);
      }
    } finally {
      if (playRequestIdRef.current === reqId && playbackSourceRef.current !== 'youtube') {
        setIsLoadingSync(false);
        isChangingSongRef.current = false;
      }
    }
  }, [showToast, ensureAudioEqualizer, recordPlayHistory, resolveTrackStream, scheduleNextTrackPrefetch, setIsLoadingSync, setIsPlayingSync, setPlaybackSourceSync, setQueueContextSync]);

  const playTrackByIndex = useCallback(
    (index) => {
      const queue = playlistQueueRef.current;
      if (index >= 0 && index < queue.length) {
        const item = queue[index];
        playMusic(item.track, item.artist, item.image || '', queue, index, activeQueueContextRef.current);
      }
    },
    [playMusic]
  );

  const pauseMusic = useCallback(() => {
    if (isLoadingRef.current || isChangingSongRef.current) {
      playRequestIdRef.current++;
    }
    if (ytWatchdogRef.current) {
      clearTimeout(ytWatchdogRef.current);
      ytWatchdogRef.current = null;
    }
    isChangingSongRef.current = false;
    setIsLoadingSync(false);
    setIsPlayingSync(false);
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    if (radioAudioRef.current && !radioAudioRef.current.paused) {
      radioAudioRef.current.pause();
    }
    if (ytPlayerRef.current && ytPlayerRef.current.pauseVideo) {
      try {
        ytPlayerRef.current.pauseVideo();
      } catch (e) {}
    }
    persistLastTrackSnapshot();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
  }, [persistLastTrackSnapshot, setIsLoadingSync, setIsPlayingSync]);

  const resumeMusic = useCallback(() => {
    if (isLoadingRef.current) return;
    if (playbackSourceRef.current === 'radio' && radioAudioRef.current && radioAudioRef.current.src) {
      setIsPlayingSync(true);
      radioAudioRef.current.play().catch((err) => {
        console.warn('Resume radio failed:', err);
        setIsPlayingSync(false);
      });
    } else if (
      (playbackSourceRef.current === 'jiosaavn' || playbackSourceRef.current === 'offline') &&
      audioRef.current &&
      audioRef.current.src
    ) {
      if (audioRef.current.paused) {
        setIsPlayingSync(true);
        ensureAudioEqualizer();
        audioRef.current.play().catch((err) => {
          console.warn('Resume audio play failed:', err);
          setIsPlayingSync(false);
        });
      } else {
        setIsPlayingSync(true);
      }
    } else if (playbackSourceRef.current === 'youtube' && ytPlayerRef.current && ytPlayerRef.current.playVideo) {
      try {
        setIsPlayingSync(true);
        ytPlayerRef.current.playVideo();
      } catch (e) {
        setIsPlayingSync(false);
      }
    } else if (!isPlayingRef.current && currentTrackRef.current) {
      const idx = currentTrackIndexRef.current;
      const queue = playlistQueueRef.current;
      if (queue.length > 0 && idx >= 0 && idx < queue.length) {
        playTrackByIndex(idx);
      } else {
        const t = currentTrackRef.current;
        playMusic(t.track, t.artist, t.image || '', null, -1, activeQueueContextRef.current);
      }
    } else if (!isPlayingRef.current && playlistQueueRef.current.length > 0) {
      const idx = currentTrackIndexRef.current >= 0 ? currentTrackIndexRef.current : 0;
      playTrackByIndex(idx);
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'playing';
    }
  }, [playTrackByIndex, playMusic, ensureAudioEqualizer, setIsPlayingSync]);

  const togglePlay = useCallback(() => {
    if (isPlayingRef.current || isLoadingRef.current) {
      pauseMusic();
    } else {
      resumeMusic();
    }
  }, [pauseMusic, resumeMusic]);

  const playNext = useCallback(
    (autoEnded = false) => {
      const queue = playlistQueueRef.current;
      const currentIdx = currentTrackIndexRef.current;
      const shuffle = isShuffleRef.current;
      const repeat = repeatModeRef.current;

      if (!queue || queue.length === 0) {
        if (audioRef.current) audioRef.current.currentTime = 0;
        return;
      }

      if (shuffle && queue.length > 1) {
        if (!unplayedShuffleIndicesRef.current || unplayedShuffleIndicesRef.current.length === 0) {
          unplayedShuffleIndicesRef.current = queue
            .map((_, i) => i)
            .filter((i) => i !== currentIdx);
        }
        if (unplayedShuffleIndicesRef.current.length === 0) {
          unplayedShuffleIndicesRef.current = queue.map((_, i) => i);
        }
        const randomPick = Math.floor(Math.random() * unplayedShuffleIndicesRef.current.length);
        const nextIndex = unplayedShuffleIndicesRef.current.splice(randomPick, 1)[0];
        playTrackByIndex(nextIndex);
        return;
      }

      let nextIndex = currentIdx + 1;
      if (nextIndex >= queue.length) {
        if (autoEnded && repeat === 'off') {
          // End of queue reached and repeat is off: stop playback
          if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.currentTime = 0;
          }
          setIsPlaying(false);
          return;
        }
        nextIndex = 0; // Wrap back to first track
      }
      playTrackByIndex(nextIndex);
    },
    [playTrackByIndex]
  );

  const playPrevious = useCallback(() => {
    const now = Date.now();
    // If audio has played for more than 3 seconds and not tapped twice quickly, rewind to start
    if (audioRef.current && audioRef.current.currentTime > 3 && now - lastPrevTapRef.current > 2000) {
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      lastPrevTapRef.current = now;
      return;
    }
    if (playbackSourceRef.current === 'youtube' && ytPlayerRef.current && ytPlayerRef.current.getCurrentTime) {
      try {
        const ytTime = ytPlayerRef.current.getCurrentTime();
        if (ytTime > 3 && now - lastPrevTapRef.current > 2000) {
          ytPlayerRef.current.seekTo(0, true);
          setCurrentTime(0);
          lastPrevTapRef.current = now;
          return;
        }
      } catch (e) {}
    }
    lastPrevTapRef.current = now;

    const queue = playlistQueueRef.current;
    const currentIdx = currentTrackIndexRef.current;

    if (!queue || queue.length === 0) {
      if (audioRef.current) audioRef.current.currentTime = 0;
      return;
    }

    let prevIndex = currentIdx - 1;
    if (prevIndex < 0) {
      if (repeatModeRef.current === 'all') {
        prevIndex = queue.length - 1;
      } else {
        if (audioRef.current) {
          audioRef.current.currentTime = 0;
        }
        if (playbackSourceRef.current === 'youtube' && ytPlayerRef.current?.seekTo) {
          try { ytPlayerRef.current.seekTo(0, true); } catch (e) {}
        }
        setCurrentTime(0);
        return;
      }
    }
    playTrackByIndex(prevIndex);
  }, [playTrackByIndex]);

  const closePlayer = useCallback(() => {
    playRequestIdRef.current++;
    isChangingSongRef.current = true;
    setIsLoadingSync(false);
    setIsPlayingSync(false);
    setIsPlayerVisible(false);
    setPlaybackSourceSync(null);
    setQueueContextSync(null);
    setCurrentTrack(null);
    setSleepTimerState(null);
    try {
      localStorage.removeItem('melodysphere_last_track');
    } catch (e) {}

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    if (radioAudioRef.current) {
      radioAudioRef.current.pause();
      radioAudioRef.current.removeAttribute('src');
      radioAudioRef.current.load();
    }
    if (ytPlayerRef.current && ytPlayerRef.current.stopVideo) {
      try {
        ytPlayerRef.current.stopVideo();
        ytPlayerRef.current.pauseVideo();
      } catch (e) {}
    }

    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
      navigator.mediaSession.metadata = null;
    }
    try {
      window.MelodyAndroidMedia?.stopService?.();
    } catch (e) {}
  }, []);

  const handleTrackEnded = useCallback(() => {
    const timer = sleepTimerRef.current;
    if (timer?.mode === 'end-of-song') {
      setSleepTimerState(null);
      if (audioRef.current) {
        audioRef.current.pause();
      }
      if (ytPlayerRef.current && ytPlayerRef.current.pauseVideo) {
        try { ytPlayerRef.current.pauseVideo(); } catch (e) {}
      }
      setIsPlaying(false);
      if (showToast) showToast('Song ended. Sleep timer stopped playback! 🌙', '', 'info');
      return;
    }

    const repeat = repeatModeRef.current;
    const source = playbackSourceRef.current;

    if (repeat === 'one') {
      if (source === 'jiosaavn' && audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(() => {});
      } else if (source === 'youtube' && ytPlayerRef.current) {
        ytPlayerRef.current.seekTo(0);
        ytPlayerRef.current.playVideo();
      }
    } else {
      playNext(true);
    }
  }, [playNext, showToast]);

  // Keep ref up to date
  handleTrackEndedRef.current = handleTrackEnded;

  const seek = useCallback(
    (percentage) => {
      const targetTime = (percentage / 100) * (duration || 0);
      if ((playbackSource === 'jiosaavn' || playbackSource === 'offline') && audioRef.current) {
        audioRef.current.currentTime = targetTime;
        setCurrentTime(targetTime);
      } else if (playbackSource === 'youtube' && ytPlayerRef.current) {
        try {
          ytPlayerRef.current.seekTo(targetTime, true);
          setCurrentTime(targetTime);
        } catch (e) {}
      }
    },
    [duration, playbackSource]
  );

  const seekToTime = useCallback(
    (seconds) => {
      const target = Math.max(0, Number(seconds) || 0);
      if ((playbackSource === 'jiosaavn' || playbackSource === 'offline') && audioRef.current) {
        audioRef.current.currentTime = target;
        setCurrentTime(target);
      } else if (playbackSource === 'youtube' && ytPlayerRef.current) {
        try {
          ytPlayerRef.current.seekTo(target, true);
          setCurrentTime(target);
        } catch (e) {}
      }
    },
    [playbackSource]
  );

  const addToQueue = useCallback(
    (trackItem) => {
      if (!trackItem || !trackItem.track) return;
      const item = {
        track: trackItem.track,
        artist: trackItem.artist || '',
        image: trackItem.image || '',
        id: trackItem.id || '',
      };
      if (!currentTrackRef.current) {
        playMusic(item.track, item.artist, item.image, [item], 0);
        return;
      }
      setPlaylistQueue((prev) => [...prev, item]);
      showToast?.('Added to Queue', item.track, 'success');
    },
    [playMusic, showToast]
  );

  const playNextInQueue = useCallback(
    (trackItem) => {
      if (!trackItem || !trackItem.track) return;
      const item = {
        track: trackItem.track,
        artist: trackItem.artist || '',
        image: trackItem.image || '',
        id: trackItem.id || '',
      };
      if (!currentTrackRef.current) {
        playMusic(item.track, item.artist, item.image, [item], 0);
        return;
      }
      setPlaylistQueue((prev) => {
        const insertAt = Math.max(0, currentTrackIndexRef.current + 1);
        const next = [...prev];
        next.splice(insertAt, 0, item);
        return next;
      });
      showToast?.('Playing Next', item.track, 'success');
    },
    [playMusic, showToast]
  );

  const removeFromQueue = useCallback((indexToRemove) => {
    setPlaylistQueue((prev) => prev.filter((_, i) => i !== indexToRemove));
    setCurrentTrackIndex((prevIdx) => (indexToRemove < prevIdx ? prevIdx - 1 : prevIdx));
  }, []);

  const clearQueue = useCallback(() => {
    const cur = currentTrackRef.current;
    if (cur) {
      setPlaylistQueue([cur]);
      setCurrentTrackIndex(0);
    } else {
      setPlaylistQueue([]);
      setCurrentTrackIndex(-1);
    }
    showToast?.('Queue cleared', '', 'info');
  }, [showToast]);

  const startRadio = useCallback(
    async (seedTrack, seedArtist, seedImage = '', seedId = '') => {
      const tName = seedTrack || currentTrackRef.current?.track;
      const aName = seedArtist || currentTrackRef.current?.artist || '';
      const img = seedImage || currentTrackRef.current?.image || '';
      const id = seedId || currentTrackRef.current?.id || '';
      if (!tName) return;

      showToast?.('Starting Song Radio...', `Finding tracks similar to ${tName}`, 'info');
      try {
        const params = new URLSearchParams({
          track: tName,
          artist: aName,
          id: id || '',
        });
        const res = await fetch(`/api/saavn/radio?${params.toString()}`);
        const data = await res.json();
        const radioTracks = data.success && Array.isArray(data.tracks) ? data.tracks : [];
        if (radioTracks.length === 0) {
          showToast?.('Radio unavailable', 'Could not find similar tracks right now', 'warning');
          return;
        }
        const seedObj = { track: tName, artist: aName, image: img, id };
        const isAlreadyPlayingSeed =
          currentTrackRef.current &&
          (currentTrackRef.current.track || '').toLowerCase().trim() === tName.toLowerCase().trim();

        if (isAlreadyPlayingSeed) {
          setPlaylistQueue([seedObj, ...radioTracks]);
          setCurrentTrackIndex(0);
          showToast?.('Radio Ready!', `Added ${radioTracks.length} similar songs to Up Next`, 'success');
        } else {
          const fullQueue = [seedObj, ...radioTracks];
          playMusic(tName, aName, img, fullQueue, 0);
        }
      } catch (e) {
        showToast?.('Radio Error', 'Failed to start song radio', 'error');
      }
    },
    [playMusic, showToast]
  );

  const changeVolume = useCallback((val) => {
    setVolume(val);
    if (val > 0) lastVolumeRef.current = val;
    setIsMuted(val === 0);
    if (audioRef.current) audioRef.current.volume = val / 100;
    if (radioAudioRef.current) radioAudioRef.current.volume = val / 100;
    if (ytPlayerRef.current && ytPlayerRef.current.setVolume) {
      try {
        ytPlayerRef.current.setVolume(val);
      } catch (e) {}
    }
  }, []);

  const playRadioStation = useCallback(async (station) => {
    if (!station?.streamUrl) return;
    playRequestIdRef.current++;
    const reqId = playRequestIdRef.current;

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    if (ytPlayerRef.current && ytPlayerRef.current.stopVideo) {
      try {
        ytPlayerRef.current.stopVideo();
      } catch (e) {}
    }
    if (!radioAudioRef.current) {
      const ra = new Audio();
      ra.preload = 'none';
      ra.addEventListener('play', () => setIsPlaying(true));
      ra.addEventListener('pause', () => {
        if (playbackSourceRef.current === 'radio') setIsPlaying(false);
      });
      ra.addEventListener('error', () => {
        if (playbackSourceRef.current === 'radio') {
          setIsPlaying(false);
          setIsLoading(false);
        }
      });
      radioAudioRef.current = ra;
    }

    const radioMeta = {
      track: station.name,
      sourceTitle: station.name,
      artist: station.tags || 'Live 24/7 FM Radio',
      image: station.image || '',
      id: station.id || '',
      streamUrl: station.streamUrl,
      isLiveRadio: true,
    };

    setIsPlayerVisible(true);
    setIsLoadingSync(true);
    setCurrentTime(0);
    setDuration(0);
    setPlaybackSourceSync('radio');
    setQueueContextSync('radio');
    setCurrentTrack(radioMeta);
    setPlaylistQueue([radioMeta]);
    setCurrentTrackIndex(0);
    computeAmbientGlow(station.image);

    try {
      const rAudio = radioAudioRef.current;
      rAudio.pause();
      rAudio.src = station.streamUrl;
      rAudio.volume = isMutedRef.current ? 0 : volumeRef.current / 100;
      await rAudio.play();
      if (playRequestIdRef.current !== reqId) return;
      setIsPlayingSync(true);
      setIsLoadingSync(false);
      showToast?.(`Live Radio: ${station.name}`, 'Streaming 24/7 FM audio', 'success');
    } catch (err) {
      if (playRequestIdRef.current !== reqId) return;
      setIsPlayingSync(false);
      setIsLoadingSync(false);
      showToast?.('Radio stream unavailable', 'Try another live station', 'warning');
    }
  }, [computeAmbientGlow, showToast]);

  const toggleMute = useCallback(() => {
    if (isMuted) {
      changeVolume(lastVolumeRef.current > 0 ? lastVolumeRef.current : 50);
    } else {
      changeVolume(0);
    }
  }, [isMuted, changeVolume]);

  const setShuffleEnabled = useCallback((enabled) => {
    const next = Boolean(enabled);
    setIsShuffle(next);
    const queue = playlistQueueRef.current;
    const currentIdx = currentTrackIndexRef.current;
    if (next && queue.length > 0) {
      unplayedShuffleIndicesRef.current = queue
        .map((_, i) => i)
        .filter((i) => i !== currentIdx);
    } else {
      unplayedShuffleIndicesRef.current = [];
    }
  }, []);

  const toggleShuffle = useCallback(() => {
    setIsShuffle((prev) => {
      const next = !prev;
      const queue = playlistQueueRef.current;
      const currentIdx = currentTrackIndexRef.current;
      if (next && queue.length > 0) {
        unplayedShuffleIndicesRef.current = queue
          .map((_, i) => i)
          .filter((i) => i !== currentIdx);
      } else {
        unplayedShuffleIndicesRef.current = [];
      }
      return next;
    });
  }, []);

  const toggleRepeat = useCallback(() => {
    setRepeatMode((prev) => {
      if (prev === 'off') return 'all';
      if (prev === 'all') return 'one';
      return 'off';
    });
  }, []);

  // Sleep Timer countdown listener
  useEffect(() => {
    if (!sleepTimer || sleepTimer.mode !== 'minutes' || !sleepTimer.endTime) return;

    const timer = setInterval(() => {
      const remaining = sleepTimer.endTime - Date.now();
      if (remaining <= 0) {
        clearInterval(timer);
        setSleepTimerState(null);
        if (audioRef.current) {
          audioRef.current.pause();
        }
        if (ytPlayerRef.current && ytPlayerRef.current.pauseVideo) {
          try { ytPlayerRef.current.pauseVideo(); } catch (e) {}
        }
        setIsPlaying(false);
        if (showToast) showToast('Sleep timer ended. Goodnight! 🌙', '', 'info');
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [sleepTimer, showToast]);

  const startSleepTimer = useCallback((minsOrMode) => {
    if (minsOrMode === 'end-of-song') {
      setSleepTimerState({ mode: 'end-of-song' });
    } else {
      const mins = parseInt(minsOrMode);
      if (mins > 0) {
        setSleepTimerState({ mode: 'minutes', endTime: Date.now() + mins * 60 * 1000 });
      }
    }
  }, []);

  const cancelSleepTimer = useCallback(() => {
    setSleepTimerState(null);
  }, []);

  // Sync OS MediaSession with latest action callbacks (Spotify-style lockscreen & notification controls)
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;
    try {
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: currentTrack.track,
        artist: currentTrack.artist || 'Unknown Artist',
        album: currentTrack.album || 'MelodySphere',
        artwork: currentTrack.image ? [{ src: currentTrack.image, sizes: '512x512', type: 'image/jpeg' }] : [],
      });
    } catch (e) {}

    const safeSetHandler = (action, handler) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch (e) {}
    };

    safeSetHandler('play', () => resumeMusic());
    safeSetHandler('pause', () => pauseMusic());
    safeSetHandler('stop', () => pauseMusic());
    safeSetHandler('previoustrack', () => playPrevious());
    safeSetHandler('nexttrack', () => playNext(false));
    safeSetHandler('seekto', (details) => {
      if (details && typeof details.seekTime === 'number') {
        seekToTime(details.seekTime);
      }
    });
    safeSetHandler('seekbackward', (details) => {
      const offset = details?.seekOffset || 10;
      seekToTime(Math.max(0, (currentTimeRef.current || 0) - offset));
    });
    safeSetHandler('seekforward', (details) => {
      const offset = details?.seekOffset || 10;
      const maxDur = durationRef.current > 0 ? durationRef.current : Infinity;
      seekToTime(Math.min(maxDur, (currentTimeRef.current || 0) + offset));
    });

    // Native Android APK lock-screen, notification & Bluetooth headphone control bridge
    window.__melodyNativeMediaAction = (action) => {
      if (action === 'play') resumeMusic();
      else if (action === 'pause' || action === 'stop') pauseMusic();
      else if (action === 'next') playNext(false);
      else if (action === 'prev') playPrevious();
      else if (typeof action === 'string' && action.startsWith('seek:')) {
        const ms = Number(action.slice(5));
        if (Number.isFinite(ms) && ms >= 0) {
          seekToTime(ms / 1000);
        }
      } else if (action === 'duck') {
        if (audioRef.current) {
          const baseVol = isMutedRef.current ? 0 : (volumeRef.current ?? 100) / 100;
          audioRef.current.volume = Math.max(0, Math.min(1, baseVol * 0.25));
        }
      } else if (action === 'unduck') {
        if (audioRef.current) {
          const baseVol = isMutedRef.current ? 0 : (volumeRef.current ?? 100) / 100;
          audioRef.current.volume = Math.max(0, Math.min(1, baseVol));
        }
      }
    };
  }, [currentTrack, resumeMusic, pauseMusic, playPrevious, playNext, seekToTime]);

  // Keep OS MediaSession & Native Android Notification / Lock Screen synced
  const currentWholeSecond = Math.floor(currentTime || 0);
  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = !currentTrack ? 'none' : isPlaying ? 'playing' : 'paused';
      if (
        currentTrack &&
        playbackSource !== 'radio' &&
        duration > 0 &&
        Number.isFinite(duration) &&
        typeof navigator.mediaSession.setPositionState === 'function'
      ) {
        try {
          navigator.mediaSession.setPositionState({
            duration,
            playbackRate: playbackRate > 0 ? playbackRate : 1,
            position: Math.min(Math.max(0, currentWholeSecond), duration),
          });
        } catch (e) {}
      }
    }
    if (window.MelodyAndroidMedia && currentTrack) {
      try {
        window.MelodyAndroidMedia.updateProgress?.(
          Math.max(0, Math.floor((currentWholeSecond || 0) * 1000)),
          Math.max(0, Math.floor((duration || 0) * 1000)),
          Boolean(isPlaying)
        );
      } catch (e) {}
    }
  }, [currentTrack, isPlaying, playbackSource, duration, playbackRate, currentWholeSecond]);

  // Sync Native Android Foreground Notification only on track or play/pause changes (not every second)
  useEffect(() => {
    if (window.MelodyAndroidMedia) {
      try {
        if (!currentTrack) {
          window.MelodyAndroidMedia.stopService?.();
        } else {
          window.MelodyAndroidMedia.updateMetadata?.(
            String(currentTrack.track || 'MelodySphere'),
            String(currentTrack.artist || 'MelodySphere'),
            String(currentTrack.image || ''),
            Boolean(isPlaying)
          );
        }
      } catch (e) {}
    }
  }, [currentTrack, isPlaying]);

  // Background recovery & automatic position checkpointing on screen lock / app switch / pagehide
  useEffect(() => {
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        persistLastTrackSnapshot();
        if (isPlayingRef.current && audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
      } else if (document.visibilityState === 'visible') {
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
        if (
          isPlayingRef.current &&
          (playbackSourceRef.current === 'jiosaavn' || playbackSourceRef.current === 'offline') &&
          audioRef.current?.src &&
          audioRef.current.paused
        ) {
          audioRef.current.play().catch(() => {});
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', persistLastTrackSnapshot);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', persistLastTrackSnapshot);
    };
  }, [persistLastTrackSnapshot]);

  // Periodic 5s progress checkpoint so force-closing/swiping app restores exact timestamp
  useEffect(() => {
    if (!isPlaying || playbackSource === 'radio') return;
    const id = setInterval(() => {
      persistLastTrackSnapshot();
    }, 5000);
    return () => clearInterval(id);
  }, [isPlaying, playbackSource, persistLastTrackSnapshot]);

  // Global keyboard shortcuts matching player tooltips
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!isPlayerVisible) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.shiftKey && e.key === 'ArrowRight') {
        e.preventDefault();
        playNext(false);
      } else if (e.shiftKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        playPrevious();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 's') toggleShuffle();
        else if (key === 'r') toggleRepeat();
        else if (key === 'm') toggleMute();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPlayerVisible, togglePlay, playNext, playPrevious, toggleShuffle, toggleRepeat, toggleMute]);

  return (
    <PlayerContext.Provider
      value={{
        currentTrack,
        isPlaying,
        currentTime,
        duration,
        volume,
        isMuted,
        isShuffle,
        repeatMode,
        isLoading,
        playlistQueue,
        currentTrackIndex,
        isPlayerVisible,
        playbackSource,
        activeQueueContext,
        ambientGlow,
        sleepTimer,
        recentlyPlayed,
        clearRecentlyPlayed,
        eqPreset,
        setEqPreset,
        playbackRate,
        setPlaybackRate: setPlaybackRateState,
        is8DAudio,
        set8DAudioEnabled: setIs8DAudioState,
        toggle8DAudio,
        startSleepTimer,
        cancelSleepTimer,
        getVisualizerData,
        playMusic,
        playTrackByIndex,
        prefetchTracks,
        pauseMusic,
        resumeMusic,
        togglePlay,
        playNext,
        playPrevious,
        seek,
        seekToTime,
        addToQueue,
        playNextInQueue,
        removeFromQueue,
        clearQueue,
        startRadio,
        playRadioStation,
        changeVolume,
        toggleMute,
        toggleShuffle,
        setShuffleEnabled,
        toggleRepeat,
        closePlayer,
      }}
    >
      {children}
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  return useContext(PlayerContext);
}
