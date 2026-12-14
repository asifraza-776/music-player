import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useUI } from '../../context/UIContext';
import { usePlayer } from '../../context/PlayerContext';

function parseSyncedLrc(rawLrc) {
  if (!rawLrc || typeof rawLrc !== 'string') return [];
  const lines = rawLrc.split(/\r?\n/);
  const parsed = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const line of lines) {
    const matches = [...line.matchAll(timeRegex)];
    if (matches.length === 0) continue;
    const text = line.replace(timeRegex, '').trim();
    if (!text) continue;

    for (const m of matches) {
      const mins = parseInt(m[1], 10) || 0;
      const secs = parseInt(m[2], 10) || 0;
      const msRaw = m[3] || '0';
      const ms = parseInt(msRaw.padEnd(3, '0').slice(0, 3), 10) || 0;
      const time = mins * 60 + secs + ms / 1000;
      parsed.push({ time, text });
    }
  }

  return parsed.sort((a, b) => a.time - b.time);
}

function getLyricsLines(raw) {
  if (!raw) return ['Lyrics not available for this song.'];
  const decoded = raw
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

  const normalized = decoded
    .replace(/\r\n/g, '\n')
    .replace(/<br\s*\/?>\n?/gi, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return normalized.split('\n');
}

export default function LyricsModal() {
  const { activeModal, modalData, closeModal } = useUI();
  const { currentTrack, currentTime, duration, seekToTime, isPlaying, togglePlay, playNext, playPrevious } = usePlayer();

  const [loading, setLoading] = useState(false);
  const [lyrics, setLyrics] = useState('');
  const [syncedRaw, setSyncedRaw] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [partyMode, setPartyMode] = useState(false);
  const [songMeta, setSongMeta] = useState({ title: '', artist: '' });

  const activeLineRef = useRef(null);
  const lyricsBodyRef = useRef(null);

  useEffect(() => {
    if (activeModal !== 'lyrics') return;

    const track = modalData?.track || modalData?.title || currentTrack?.track || '';
    const artist = modalData?.artist || currentTrack?.artist || '';
    const id = modalData?.id || currentTrack?.id || '';

    setSongMeta({ title: track, artist });
    setAutoScroll(true);
    setPartyMode(false);

    if (!track) {
      setLyrics('Please play a song first to view lyrics!');
      setSyncedRaw('');
      return;
    }

    setLoading(true);
    setLyrics('');
    setSyncedRaw('');

    const queryParams = new URLSearchParams({
      id: id || '',
      track: track || '',
      artist: artist || '',
    });

    fetch(`/api/saavn/lyrics?${queryParams.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.syncedLyrics) {
          setSyncedRaw(data.syncedLyrics);
        }
        if (data.success && data.lyrics) {
          setLyrics(data.lyrics);
        } else if (data.lyrics) {
          setLyrics(data.lyrics);
        } else if (!data.syncedLyrics) {
          setLyrics('Lyrics not available for this song.');
        }
      })
      .catch(() => {
        setLyrics('Could not load lyrics. Please try again.');
      })
      .finally(() => setLoading(false));
  }, [activeModal, modalData, currentTrack?.track, currentTrack?.artist, currentTrack?.id]);

  const exactSyncedLines = useMemo(() => parseSyncedLrc(syncedRaw), [syncedRaw]);

  const cleanPlainLines = useMemo(() => {
    if (!lyrics || /lyrics not available|please play a song first|could not load lyrics/i.test(lyrics)) {
      return [];
    }
    return getLyricsLines(lyrics).filter((line) => line.trim().length > 0);
  }, [lyrics]);

  // Smart Auto-Sync fallback when a song only has plain lyrics (tracks duration & seeks proportionally)
  const { activeSyncLines, isEstimatedSync } = useMemo(() => {
    if (exactSyncedLines.length > 0) {
      return { activeSyncLines: exactSyncedLines, isEstimatedSync: false };
    }
    if (cleanPlainLines.length >= 4) {
      const totalDur = duration && duration > 25 ? duration : Math.max(120, cleanPlainLines.length * 4.5);
      const intro = Math.min(8, totalDur * 0.05);
      const outro = Math.min(8, totalDur * 0.05);
      const usable = Math.max(20, totalDur - intro - outro);
      const step = usable / cleanPlainLines.length;
      return {
        activeSyncLines: cleanPlainLines.map((text, idx) => ({
          time: intro + idx * step,
          text,
        })),
        isEstimatedSync: true,
      };
    }
    return { activeSyncLines: [], isEstimatedSync: false };
  }, [exactSyncedLines, cleanPlainLines, duration]);

  const syncedLines = activeSyncLines;

  const isPlayingSameSong = useMemo(() => {
    if (!currentTrack?.track || !songMeta.title) return false;
    const t1 = currentTrack.track.toLowerCase().trim();
    const s1 = (currentTrack.sourceTitle || '').toLowerCase().trim();
    const t2 = songMeta.title.toLowerCase().trim();
    return t1 === t2 || s1 === t2;
  }, [currentTrack, songMeta.title]);

  const activeLineIndex = useMemo(() => {
    if (!isPlayingSameSong || syncedLines.length === 0) return -1;
    let active = 0;
    for (let i = 0; i < syncedLines.length; i++) {
      if (currentTime >= syncedLines[i].time - 0.15) {
        active = i;
      } else {
        break;
      }
    }
    return active;
  }, [isPlayingSameSong, syncedLines, currentTime]);

  const prevActiveLineRef = useRef(-1);

  useEffect(() => {
    if (activeModal !== 'lyrics' || !autoScroll || activeLineIndex < 0) return;
    const prevIdx = prevActiveLineRef.current;
    prevActiveLineRef.current = activeLineIndex;
    const jumped = Math.abs(activeLineIndex - prevIdx) >= 3 || prevIdx === -1;

    const rafId = requestAnimationFrame(() => {
      const container = lyricsBodyRef.current;
      const el = activeLineRef.current;
      if (!container || !el) return;
      const cRect = container.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      const delta = (eRect.top - cRect.top) - (container.clientHeight / 2) + (eRect.height / 2);
      const targetTop = Math.max(0, container.scrollTop + delta);
      if (typeof container.scrollTo === 'function') {
        container.scrollTo({ top: targetTop, behavior: jumped ? 'auto' : 'smooth' });
      } else {
        container.scrollTop = targetTop;
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [activeModal, activeLineIndex, autoScroll, partyMode, syncedLines.length]);

  if (activeModal !== 'lyrics') return null;

  return (
    <div
      id="lyricsModal"
      className={`modal-overlay ${partyMode ? 'lyrics-party-overlay' : ''}`}
      style={{ display: 'flex' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div
        className={`modal-card ${partyMode ? 'lyrics-party-card' : ''}`}
        style={
          partyMode && currentTrack?.image
            ? {
                backgroundImage: `linear-gradient(rgba(10, 12, 24, 0.78), rgba(8, 8, 18, 0.92)), url(${currentTrack.image})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }
            : undefined
        }
      >
        <div className="modal-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h3 id="lyricsTitle" style={{ fontSize: '18px', fontWeight: 700, color: '#fff' }}>
                {songMeta.title ? `${songMeta.title} Lyrics` : 'Song Lyrics'}
              </h3>
              {syncedLines.length > 0 && isPlayingSameSong && (
                <span className="lyrics-live-badge">
                  <i className="fas fa-wave-square"></i> {isEstimatedSync ? 'AUTO SYNC' : 'LIVE SYNC'}
                </span>
              )}
            </div>
            <p id="lyricsArtist" style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
              {songMeta.artist}
              {syncedLines.length > 0 && isPlayingSameSong ? ' • Tap any line to jump' : ''}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              id="lyricsPartyBtn"
              className={`queue-mini-btn ${partyMode ? 'active' : ''}`}
              onClick={() => setPartyMode((p) => !p)}
              title="Fullscreen Party / Karaoke Mode"
            >
              <i className={`fas ${partyMode ? 'fa-compress' : 'fa-expand'}`}></i> {partyMode ? 'Exit Party' : 'Party Mode'}
            </button>
            {syncedLines.length > 0 && isPlayingSameSong && (
              <button
                type="button"
                className={`queue-mini-btn ${autoScroll ? 'active' : ''}`}
                onClick={() => setAutoScroll((p) => !p)}
                title="Toggle auto-scroll"
              >
                <i className="fas fa-crosshairs"></i> Sync
              </button>
            )}
            <i className="fas fa-times close-modal" onClick={closeModal}></i>
          </div>
        </div>
        <div
          className="modal-body"
          id="lyricsBody"
          ref={lyricsBodyRef}
          style={{ maxHeight: partyMode ? 'calc(100vh - 165px)' : '65vh', overflowY: 'auto', padding: partyMode ? '28px 24px' : '15px 20px' }}
        >
          {loading ? (
            <div className="loading" style={{ display: 'block', padding: '30px' }}>
              <div className="spinner" style={{ width: '40px', height: '40px' }}></div>
              <p style={{ marginTop: '10px' }}>Fetching lyrics...</p>
            </div>
          ) : syncedLines.length > 0 ? (
            <div className="synced-lyrics-wrap">
              {syncedLines.map((line, idx) => {
                const isActive = idx === activeLineIndex;
                const isPast = activeLineIndex >= 0 && idx < activeLineIndex;
                return (
                  <div
                    key={`${line.time}-${idx}`}
                    ref={isActive ? activeLineRef : null}
                    className={`synced-lyric-line ${isActive ? 'active' : ''} ${isPast ? 'past' : ''}`}
                    onClick={() => {
                      if (isPlayingSameSong) {
                        seekToTime(line.time);
                        setAutoScroll(true);
                      }
                    }}
                  >
                    {line.text}
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              style={{
                fontSize: '16px',
                lineHeight: '2.2',
                color: '#fff',
                textAlign: 'center',
                padding: '10px 0',
              }}
            >
              {getLyricsLines(lyrics).map((line, idx) => (
                <React.Fragment key={idx}>
                  {line}
                  <br />
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
        {partyMode && currentTrack && (
          <div className="lyrics-party-controls">
            <button type="button" className="player-action-btn" onClick={playPrevious} title="Previous">
              <i className="fas fa-step-backward"></i>
            </button>
            <button type="button" className="now-playing-modal-play-btn" style={{ width: '44px', height: '44px', fontSize: '16px' }} onClick={togglePlay} title={isPlaying ? 'Pause' : 'Play'}>
              <i className={`fas ${isPlaying ? 'fa-pause' : 'fa-play'}`}></i>
            </button>
            <button type="button" className="player-action-btn" onClick={() => playNext(false)} title="Next">
              <i className="fas fa-step-forward"></i>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
