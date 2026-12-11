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

export default function LyricsModal() {
  const { activeModal, modalData, closeModal } = useUI();
  const { currentTrack, currentTime, seekToTime } = usePlayer();

  const [loading, setLoading] = useState(false);
  const [lyrics, setLyrics] = useState('');
  const [syncedRaw, setSyncedRaw] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [songMeta, setSongMeta] = useState({ title: '', artist: '' });

  const activeLineRef = useRef(null);

  useEffect(() => {
    if (activeModal !== 'lyrics') return;

    const track = modalData?.track || modalData?.title || currentTrack?.track || '';
    const artist = modalData?.artist || currentTrack?.artist || '';
    const id = modalData?.id || currentTrack?.id || '';

    setSongMeta({ title: track, artist });
    setAutoScroll(true);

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

  const syncedLines = useMemo(() => parseSyncedLrc(syncedRaw), [syncedRaw]);

  const isPlayingSameSong = useMemo(() => {
    if (!currentTrack?.track || !songMeta.title) return false;
    const t1 = currentTrack.track.toLowerCase().trim();
    const s1 = (currentTrack.sourceTitle || '').toLowerCase().trim();
    const t2 = songMeta.title.toLowerCase().trim();
    return t1 === t2 || s1 === t2;
  }, [currentTrack, songMeta.title]);

  const activeLineIndex = useMemo(() => {
    if (!isPlayingSameSong || syncedLines.length === 0) return -1;
    let active = -1;
    for (let i = 0; i < syncedLines.length; i++) {
      if (currentTime >= syncedLines[i].time - 0.15) {
        active = i;
      } else {
        break;
      }
    }
    return active;
  }, [isPlayingSameSong, syncedLines, currentTime]);

  useEffect(() => {
    if (autoScroll && activeLineIndex >= 0 && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLineIndex, autoScroll]);

  const getLyricsLines = (raw) => {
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
  };

  if (activeModal !== 'lyrics') return null;

  return (
    <div
      id="lyricsModal"
      className="modal-overlay"
      style={{ display: 'flex' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h3 id="lyricsTitle" style={{ fontSize: '18px', fontWeight: 700, color: '#fff' }}>
                {songMeta.title ? `${songMeta.title} Lyrics` : 'Song Lyrics'}
              </h3>
              {syncedLines.length > 0 && isPlayingSameSong && (
                <span className="lyrics-live-badge">
                  <i className="fas fa-wave-square"></i> LIVE SYNC
                </span>
              )}
            </div>
            <p id="lyricsArtist" style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
              {songMeta.artist}
              {syncedLines.length > 0 && isPlayingSameSong ? ' • Tap any line to jump' : ''}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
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
          style={{ maxHeight: '65vh', overflowY: 'auto', padding: '15px 20px' }}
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
      </div>
    </div>
  );
}
