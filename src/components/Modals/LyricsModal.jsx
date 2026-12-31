import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useUI } from '../../context/UIContext';
import { usePlayer } from '../../context/PlayerContext';

const QUOTE_PALETTES = {
  cyber: { label: 'Neon Cyber', bg1: '#0b0d24', bg2: '#1f164d', bg3: '#100c28', accent1: '#00f2fe', accent2: '#ff2e63' },
  gold: { label: 'Sunset Gold', bg1: '#1a0d16', bg2: '#3f1828', bg3: '#160c10', accent1: '#fbbf24', accent2: '#ec4899' },
  emerald: { label: 'Emerald Night', bg1: '#071c16', bg2: '#0f382b', bg3: '#07120e', accent1: '#1ed760', accent2: '#00f2fe' },
  amoled: { label: 'AMOLED Ink', bg1: '#05070e', bg2: '#10182b', bg3: '#05070e', accent1: '#38bdf8', accent2: '#a855f7' },
};

function drawRoundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapTextLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const out = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      out.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) out.push(line);
  return out;
}

async function renderLyricQuoteDataUrl({ lines, title, artist, image, paletteKey }) {
  const pal = QUOTE_PALETTES[paletteKey] || QUOTE_PALETTES.cyber;
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, pal.bg1);
  bg.addColorStop(0.5, pal.bg2);
  bg.addColorStop(1, pal.bg3);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Ambient glow blobs
  const glow1 = ctx.createRadialGradient(220, 220, 20, 220, 220, 440);
  glow1.addColorStop(0, `${pal.accent1}44`);
  glow1.addColorStop(1, 'transparent');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, W, H);

  const glow2 = ctx.createRadialGradient(W - 180, H - 220, 20, W - 180, H - 220, 480);
  glow2.addColorStop(0, `${pal.accent2}44`);
  glow2.addColorStop(1, 'transparent');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  // Inner glass card
  const cx = 74;
  const cy = 96;
  const cw = W - 148;
  const ch = H - 192;
  drawRoundRectPath(ctx, cx, cy, cw, ch, 48);
  ctx.fillStyle = 'rgba(10, 12, 26, 0.72)';
  ctx.fill();
  ctx.lineWidth = 3;
  const borderGrad = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
  borderGrad.addColorStop(0, `${pal.accent1}99`);
  borderGrad.addColorStop(1, `${pal.accent2}99`);
  ctx.strokeStyle = borderGrad;
  ctx.stroke();

  // Song Cover + Title Header
  let coverLoaded = null;
  if (image) {
    coverLoaded = await new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = image;
    });
  }

  const artSize = 132;
  const artX = cx + 64;
  const artY = cy + 68;
  ctx.save();
  drawRoundRectPath(ctx, artX, artY, artSize, artSize, 26);
  ctx.clip();
  if (coverLoaded) {
    ctx.drawImage(coverLoaded, artX, artY, artSize, artSize);
  } else {
    const fallbackBg = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
    fallbackBg.addColorStop(0, pal.accent1);
    fallbackBg.addColorStop(1, pal.accent2);
    ctx.fillStyle = fallbackBg;
    ctx.fillRect(artX, artY, artSize, artSize);
    ctx.fillStyle = '#090b16';
    ctx.font = 'bold 58px Poppins, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('♫', artX + artSize / 2, artY + artSize / 2 + 2);
  }
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = pal.accent1;
  ctx.font = '700 22px Poppins, sans-serif';
  ctx.fillText('LYRIC QUOTE', artX + artSize + 34, artY + 12);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 38px Poppins, sans-serif';
  let displayTitle = String(title || 'MelodySphere');
  while (ctx.measureText(displayTitle).width > cw - artSize - 170 && displayTitle.length > 4) {
    displayTitle = displayTitle.slice(0, -2) + '…';
  }
  ctx.fillText(displayTitle, artX + artSize + 34, artY + 46);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.font = '500 27px Poppins, sans-serif';
  let displayArtist = String(artist || 'Now Streaming');
  while (ctx.measureText(displayArtist).width > cw - artSize - 170 && displayArtist.length > 4) {
    displayArtist = displayArtist.slice(0, -2) + '…';
  }
  ctx.fillText(displayArtist, artX + artSize + 34, artY + 96);

  // Accent divider
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(cx + 64, artY + artSize + 44, cw - 128, 2);

  // Quote Mark + Wrapped Lyric Lines
  const quoteTop = artY + artSize + 96;
  ctx.fillStyle = pal.accent2;
  ctx.font = '800 96px Georgia, serif';
  ctx.fillText('“', cx + 56, quoteTop - 20);

  const fontSize = lines.length >= 3 ? 46 : 54;
  const lineHeight = Math.round(fontSize * 1.42);
  ctx.font = `700 ${fontSize}px Poppins, sans-serif`;
  ctx.fillStyle = '#ffffff';

  const wrappedAll = [];
  for (const rawLine of lines) {
    const wrapped = wrapTextLines(ctx, rawLine, cw - 148);
    wrappedAll.push(...wrapped);
  }
  const maxLines = 9;
  const finalLines = wrappedAll.slice(0, maxLines);
  const blockH = finalLines.length * lineHeight;
  const availableH = cy + ch - 190 - (quoteTop + 50);
  let textY = quoteTop + 42 + Math.max(0, Math.floor((availableH - blockH) / 2));

  // Accent bar left of quote
  const barGrad = ctx.createLinearGradient(cx + 64, textY, cx + 64, textY + Math.max(60, blockH));
  barGrad.addColorStop(0, pal.accent1);
  barGrad.addColorStop(1, pal.accent2);
  ctx.fillStyle = barGrad;
  drawRoundRectPath(ctx, cx + 64, textY + 6, 8, Math.max(54, blockH - 12), 4);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  for (const ln of finalLines) {
    ctx.fillText(ln, cx + 96, textY);
    textY += lineHeight;
  }

  // Footer Brand Watermark (melodysphere.online)
  const footY = cy + ch - 118;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(cx + 64, footY - 28, cw - 128, 2);

  // Sharp neon ring emblem
  const emX = cx + 90;
  const emY = footY + 26;
  ctx.beginPath();
  ctx.arc(emX, emY, 24, 0, Math.PI * 2);
  ctx.lineWidth = 5;
  ctx.strokeStyle = pal.accent1;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px Poppins, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('♫', emX, emY + 1);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 30px Poppins, sans-serif';
  ctx.fillText('MelodySphere', emX + 40, footY + 2);

  ctx.fillStyle = pal.accent1;
  ctx.font = '600 22px Poppins, sans-serif';
  ctx.fillText('melodysphere.online • Ad-Free Music', emX + 40, footY + 38);

  return canvas.toDataURL('image/png');
}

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
  const { activeModal, modalData, closeModal, openShareModal, showToast } = useUI();
  const { currentTrack, currentTime, duration, seekToTime, isPlaying, togglePlay, playNext, playPrevious, getVisualizerData } = usePlayer();

  const [loading, setLoading] = useState(false);
  const [lyrics, setLyrics] = useState('');
  const [syncedRaw, setSyncedRaw] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [partyMode, setPartyMode] = useState(false);
  const [partyVisualMode, setPartyVisualMode] = useState(() => {
    try {
      return localStorage.getItem('melodysphere_party_bg_mode') === 'motion' ? 'motion' : 'auto';
    } catch (e) {
      return 'auto';
    }
  });
  const [canvasVideoUrl, setCanvasVideoUrl] = useState(null);
  const [canvasVideoReady, setCanvasVideoReady] = useState(false);
  const [quoteMode, setQuoteMode] = useState(false);
  const [selectedQuoteIndices, setSelectedQuoteIndices] = useState([]);
  const [quotePalette, setQuotePalette] = useState('cyber');
  const [quoteCardUrl, setQuoteCardUrl] = useState('');
  const [songMeta, setSongMeta] = useState({ title: '', artist: '', image: '' });

  const activeLineRef = useRef(null);
  const lyricsBodyRef = useRef(null);
  const partyCanvasRef = useRef(null);

  useEffect(() => {
    if (activeModal !== 'lyrics') {
      setPartyMode(false);
      setQuoteMode(false);
      setCanvasVideoUrl(null);
      setCanvasVideoReady(false);
      return;
    }

    const track = modalData?.track || modalData?.title || currentTrack?.track || '';
    const artist = modalData?.artist || currentTrack?.artist || '';
    const id = modalData?.id || currentTrack?.id || '';
    const image = modalData?.image || currentTrack?.image || '';

    setSongMeta({ title: track, artist, image });
    setAutoScroll(true);
    setQuoteMode(false);
    setSelectedQuoteIndices([]);
    setQuoteCardUrl('');
    setCanvasVideoUrl(null);
    setCanvasVideoReady(false);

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

  const quoteSourceLines = useMemo(() => {
    if (syncedLines.length > 0) return syncedLines.map((l) => l.text);
    return cleanPlainLines;
  }, [syncedLines, cleanPlainLines]);

  const handleOpenQuoteCard = () => {
    if (quoteMode) {
      setQuoteMode(false);
      return;
    }
    if (quoteSourceLines.length === 0) {
      showToast?.('No lyrics to share', 'Play a song with lyrics first', 'info');
      return;
    }
    const startIdx = activeLineIndex >= 0 ? activeLineIndex : 0;
    const picked = [];
    for (let i = startIdx; i < Math.min(quoteSourceLines.length, startIdx + 3); i++) {
      picked.push(i);
    }
    setSelectedQuoteIndices(picked);
    setPartyMode(false);
    setQuoteMode(true);
  };

  const toggleQuoteLineSelect = (idx) => {
    setSelectedQuoteIndices((prev) => {
      if (prev.includes(idx)) {
        return prev.length > 1 ? prev.filter((i) => i !== idx) : prev;
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), idx].sort((a, b) => a - b);
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  useEffect(() => {
    if (!quoteMode || quoteSourceLines.length === 0) return;
    let cancelled = false;
    const chosenLines = (selectedQuoteIndices.length > 0 ? selectedQuoteIndices : [0])
      .map((i) => quoteSourceLines[i])
      .filter(Boolean);
    if (chosenLines.length === 0) return;

    renderLyricQuoteDataUrl({
      lines: chosenLines,
      title: songMeta.title,
      artist: songMeta.artist,
      image: songMeta.image || currentTrack?.image || '',
      paletteKey: quotePalette,
    })
      .then((url) => {
        if (!cancelled) setQuoteCardUrl(url);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [quoteMode, quoteSourceLines, selectedQuoteIndices, quotePalette, songMeta, currentTrack?.image]);

  const handleDownloadQuoteCard = () => {
    if (!quoteCardUrl) return;
    const link = document.createElement('a');
    link.href = quoteCardUrl;
    const safeName = (songMeta.title || 'melodysphere').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    link.download = `${safeName}-lyric-card.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast?.('Lyric Card Saved!', 'Ready for WhatsApp Status & Insta Story', 'success');
  };

  const handleShareQuoteCard = async () => {
    if (!quoteCardUrl) return;
    const shareText = `"${selectedQuoteIndices.map((i) => quoteSourceLines[i]).filter(Boolean).join(' / ')}" — ${songMeta.title} (${window.location.origin})`;
    try {
      const res = await fetch(quoteCardUrl);
      const blob = await res.blob();
      const file = new File([blob], 'melodysphere-lyric-card.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
        await navigator.share({ title: `${songMeta.title} Lyric Card`, text: shareText, files: [file] });
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: `${songMeta.title} Lyric Card`, text: shareText, url: window.location.origin });
        return;
      }
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
    openShareModal?.({
      title: `${songMeta.title} Lyric Quote`,
      text: shareText,
      url: window.location.origin,
      image: songMeta.image || '',
    });
  };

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

  // Hybrid Party Mode: Fetch looping MP4 music video clip when in auto mode
  useEffect(() => {
    if (activeModal !== 'lyrics' || !partyMode || partyVisualMode !== 'auto' || !songMeta.title) {
      setCanvasVideoUrl(null);
      setCanvasVideoReady(false);
      return;
    }

    let cancelled = false;
    setCanvasVideoReady(false);
    const params = new URLSearchParams({
      title: songMeta.title,
      artist: songMeta.artist || '',
    });

    fetch(`/api/saavn/canvas?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data?.success && data?.videoUrl) {
          setCanvasVideoUrl(data.videoUrl);
        } else if (!cancelled) {
          setCanvasVideoUrl(null);
        }
      })
      .catch(() => {
        if (!cancelled) setCanvasVideoUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeModal, partyMode, partyVisualMode, songMeta.title, songMeta.artist]);

  // Live Motion Canvas Fallback (Beat-synced ambient bokeh particles + pulse glow)
  useEffect(() => {
    if (activeModal !== 'lyrics' || !partyMode) return;
    const canvas = partyCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = null;
    const cs = getComputedStyle(document.documentElement);
    const c1 = cs.getPropertyValue('--neon-cyan').trim() || '#00f2fe';
    const c2 = cs.getPropertyValue('--neon-pink').trim() || '#ff0844';

    const particles = Array.from({ length: 18 }, (_, i) => ({
      x: (i * 0.17 + 0.08) % 1,
      y: (i * 0.29 + 0.11) % 1,
      vx: ((i % 2 === 0 ? 1 : -1) * (0.00025 + (i % 5) * 0.00008)),
      vy: -(0.0003 + (i % 4) * 0.0001),
      r: 18 + (i % 5) * 14,
      color: i % 2 === 0 ? c1 : c2,
      alpha: 0.12 + (i % 3) * 0.06,
    }));

    const renderFrame = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      let energy = 0.15;
      if (isPlaying && getVisualizerData) {
        const bands = getVisualizerData(12);
        const bass = ((bands[0] || 0) + (bands[1] || 0) + (bands[2] || 0)) / 3;
        energy = Math.max(0.15, Math.min(1, bass));
      }

      // Subtle beat glow behind active center line
      const centerGlow = ctx.createRadialGradient(w * 0.5, h * 0.48, 12, w * 0.5, h * 0.48, Math.max(w, h) * (0.28 + energy * 0.22));
      centerGlow.addColorStop(0, `rgba(0, 242, 254, ${(0.08 + energy * 0.16).toFixed(3)})`);
      centerGlow.addColorStop(0.55, `rgba(255, 8, 68, ${(0.05 + energy * 0.11).toFixed(3)})`);
      centerGlow.addColorStop(1, 'transparent');
      ctx.fillStyle = centerGlow;
      ctx.fillRect(0, 0, w, h);

      const speedBoost = isPlaying ? 0.8 + energy * 1.4 : 0.35;
      for (const p of particles) {
        p.x = (p.x + p.vx * speedBoost + 1) % 1;
        p.y += p.vy * speedBoost;
        if (p.y < -0.15) p.y = 1.15;

        const px = p.x * w;
        const py = p.y * h;
        const pr = p.r * (0.85 + energy * 0.45);
        const grad = ctx.createRadialGradient(px, py, 0, px, py, pr);
        grad.addColorStop(0, p.color);
        grad.addColorStop(1, 'transparent');
        ctx.save();
        ctx.globalAlpha = p.alpha * (0.7 + energy * 0.7);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [activeModal, partyMode, isPlaying, getVisualizerData]);

  const togglePartyVisualMode = () => {
    const next = partyVisualMode === 'auto' ? 'motion' : 'auto';
    setPartyVisualMode(next);
    try {
      localStorage.setItem('melodysphere_party_bg_mode', next);
    } catch (e) {}
    showToast?.(
      next === 'auto' ? 'Party Video Loop ON' : 'Live Motion Canvas ON',
      next === 'auto' ? 'Plays looping clip when available' : 'Data-saver animated artwork + beats',
      'info'
    );
  };

  if (activeModal !== 'lyrics') return null;

  const partyArtUrl = songMeta.image || currentTrack?.image || '';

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
        className={`modal-card lyrics-modal-card ${quoteMode ? 'lyrics-quote-modal-card' : ''} ${partyMode ? 'lyrics-party-card' : ''}`}
      >
        {partyMode && (
          <div className="lyrics-party-bg-stage" aria-hidden="true">
            {partyArtUrl && (
              <div
                className={`lyrics-party-motion-bg ${isPlaying ? 'playing' : ''}`}
                style={{ backgroundImage: `url(${partyArtUrl})` }}
              />
            )}
            <canvas
              ref={partyCanvasRef}
              id="lyricsPartyParticles"
              className="lyrics-party-particles"
              width={480}
              height={360}
            />
            {partyVisualMode === 'auto' && canvasVideoUrl && (
              <video
                key={canvasVideoUrl}
                id="lyricsPartyVideo"
                className={`lyrics-party-video ${canvasVideoReady ? 'ready' : ''}`}
                src={canvasVideoUrl}
                autoPlay
                loop
                muted
                playsInline
                preload="auto"
                onCanPlay={() => setCanvasVideoReady(true)}
                onError={() => {
                  setCanvasVideoReady(false);
                  setCanvasVideoUrl(null);
                }}
              />
            )}
            <div className="lyrics-party-scrim" />
          </div>
        )}
        <div className="modal-header lyrics-modal-header">
          <div className="lyrics-modal-heading">
            <div className="lyrics-modal-title-row">
              <h3 id="lyricsTitle" style={{ fontSize: '18px', fontWeight: 700, color: '#fff' }}>
                {songMeta.title ? `${songMeta.title} Lyrics` : 'Song Lyrics'}
              </h3>
              {syncedLines.length > 0 && isPlayingSameSong && (
                <span className="lyrics-live-badge">
                  <i className="fas fa-wave-square"></i> {isEstimatedSync ? 'AUTO SYNC' : 'LIVE SYNC'}
                </span>
              )}
            </div>
            <p id="lyricsArtist" className="lyrics-modal-artist">
              {songMeta.artist}
              {syncedLines.length > 0 && isPlayingSameSong ? ' • Tap any line to jump' : ''}
            </p>
          </div>
          <div className="lyrics-header-actions">
            {quoteSourceLines.length > 0 && (
              <button
                type="button"
                id="lyricsQuoteModeBtn"
                className={`queue-mini-btn lyrics-hdr-pill ${quoteMode ? 'active' : ''}`}
                onClick={handleOpenQuoteCard}
                title="Create Shareable Lyric Quote Card for WhatsApp/Instagram"
              >
                <i className="fas fa-camera-retro"></i> {quoteMode ? 'Back to Lyrics' : 'Quote Card'}
              </button>
            )}
            <button
              type="button"
              id="lyricsPartyBtn"
              className={`queue-mini-btn lyrics-hdr-pill ${partyMode ? 'active' : ''}`}
              onClick={() => {
                setQuoteMode(false);
                setPartyMode((p) => !p);
              }}
              title="Fullscreen Party / Karaoke Mode"
            >
              <i className={`fas ${partyMode ? 'fa-compress' : 'fa-expand'}`}></i> {partyMode ? 'Exit Party' : 'Party Mode'}
            </button>
            {partyMode && (
              <button
                type="button"
                id="lyricsPartyBgBtn"
                className={`queue-mini-btn lyrics-hdr-pill ${partyVisualMode === 'auto' && canvasVideoReady ? 'active' : ''}`}
                onClick={togglePartyVisualMode}
                title={partyVisualMode === 'auto' ? 'Switch to Motion Only (Data Saver)' : 'Enable Video Loop (when available)'}
              >
                <i className={`fas ${partyVisualMode === 'auto' && canvasVideoReady ? 'fa-film' : 'fa-magic'}`}></i>{' '}
                {partyVisualMode === 'motion' ? 'Motion' : canvasVideoReady ? 'Video Loop' : 'Motion'}
              </button>
            )}
            {syncedLines.length > 0 && isPlayingSameSong && !quoteMode && (
              <button
                type="button"
                className={`queue-mini-btn lyrics-hdr-pill ${autoScroll ? 'active' : ''}`}
                onClick={() => setAutoScroll((p) => !p)}
                title="Toggle auto-scroll"
              >
                <i className="fas fa-crosshairs"></i> Sync
              </button>
            )}
          </div>
          <button
            type="button"
            className="lyrics-close-btn"
            onClick={closeModal}
            title="Close Lyrics"
            aria-label="Close Lyrics"
          >
            <i className="fas fa-times"></i>
          </button>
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
          ) : quoteMode ? (
            <div className="lyric-quote-studio" id="lyricQuoteStudio">
              <div className="lyric-quote-preview-col">
                {quoteCardUrl ? (
                  <img
                    src={quoteCardUrl}
                    alt="Lyric Quote Card Preview"
                    className="lyric-quote-preview-img"
                  />
                ) : (
                  <div className="lyric-quote-loading">Generating Card...</div>
                )}
                <div className="lyric-quote-theme-row">
                  {Object.entries(QUOTE_PALETTES).map(([k, p]) => (
                    <button
                      key={k}
                      type="button"
                      className={`audio-eq-chip ${quotePalette === k ? 'active' : ''}`}
                      onClick={() => setQuotePalette(k)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="lyric-quote-actions">
                  <button
                    type="button"
                    id="lyricCardDownloadBtn"
                    className="spotlight-play-btn lyric-card-btn"
                    onClick={handleDownloadQuoteCard}
                  >
                    <i className="fas fa-download"></i> Save Card
                  </button>
                  <button
                    type="button"
                    id="lyricCardShareBtn"
                    className="mini-action-btn lyric-card-share-btn"
                    onClick={handleShareQuoteCard}
                  >
                    <i className="fas fa-share-alt"></i> Share Story
                  </button>
                </div>
              </div>
              <div className="lyric-quote-picker-col">
                <div className="lyric-quote-picker-title">
                  Tap 1–4 lines to customize your quote card:
                </div>
                <div className="lyric-quote-lines-list">
                  {quoteSourceLines.map((txt, idx) => {
                    const isPicked = selectedQuoteIndices.includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`lyric-quote-line-btn ${isPicked ? 'selected' : ''}`}
                        onClick={() => toggleQuoteLineSelect(idx)}
                      >
                        <i className={`fas ${isPicked ? 'fa-check-circle' : 'fa-circle'}`}></i>
                        <span>{txt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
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
