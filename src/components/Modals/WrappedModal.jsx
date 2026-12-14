import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useUI } from '../../context/UIContext';
import { usePlayer } from '../../context/PlayerContext';
import { useLibrary } from '../../context/LibraryContext';
import { useAuth } from '../../context/AuthContext';
import { listOfflineTracks } from '../../utils/offlineCache';

const WRAPPED_PALETTES = {
  cyber: {
    label: 'Cyber Neon',
    bg1: '#070b1a',
    bg2: '#131b3d',
    bg3: '#260b2e',
    accent1: '#00f2fe',
    accent2: '#ff0844',
    cardBg: 'rgba(255, 255, 255, 0.075)',
  },
  emerald: {
    label: 'Spotify Emerald',
    bg1: '#04140d',
    bg2: '#092e1d',
    bg3: '#0f172a',
    accent1: '#1ed760',
    accent2: '#38bdf8',
    cardBg: 'rgba(255, 255, 255, 0.075)',
  },
  gold: {
    label: 'Sunset Gold',
    bg1: '#1a0a07',
    bg2: '#3b1510',
    bg3: '#270a2e',
    accent1: '#f59e0b',
    accent2: '#ec4899',
    cardBg: 'rgba(255, 255, 255, 0.08)',
  },
};

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateText(ctx, text, maxWidth) {
  const raw = String(text || '');
  if (ctx.measureText(raw).width <= maxWidth) return raw;
  let trimmed = raw;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

function detectListeningVibe(songs, likedTracks) {
  const blob = [...songs, ...likedTracks]
    .map((s) => `${s.track || s.title || ''} ${s.artist || ''}`)
    .join(' ')
    .toLowerCase();
  if (/pawan singh|khesari|shilpi raj|neelkamal|bhojpuri|lahanga/i.test(blob)) {
    return 'Desi & Bhojpuri Beats';
  }
  if (/rahat|nusrat|sufi|khuda|musht|asim azhar|qawwali|abida/i.test(blob)) {
    return 'Soulful Sufi & OST';
  }
  if (/diljit|karan aujla|sidhu|ap dhillon|punjabi/i.test(blob)) {
    return 'High-Energy Punjabi';
  }
  if (/arijit|atif|shreya|jubin|ishq|pyaar|tum hi ho/i.test(blob)) {
    return 'Hopeless Romantic';
  }
  return 'Neon Cyber Explorer';
}

export default function WrappedModal() {
  const { activeModal, closeModal, showToast } = useUI();
  const { recentlyPlayed } = usePlayer();
  const { library } = useLibrary();
  const { user } = useAuth();

  const [paletteKey, setPaletteKey] = useState('cyber');
  const [previewUrl, setPreviewUrl] = useState('');
  const canvasRef = useRef(null);

  const stats = useMemo(() => {
    const likedTracks = library.likedTracks || [];
    const likedAlbums = library.likedAlbums || [];
    const likedPlaylists = library.likedPlaylists || [];
    const customPlaylists = library.customPlaylists || [];
    const offlineList = listOfflineTracks();

    // Merge recentlyPlayed + likedTracks uniquely to build Top 5 Songs
    const combined = [];
    const seen = new Set();
    const pushUnique = (item) => {
      const t = (item?.track || item?.title || '').trim();
      const a = (item?.artist || 'Unknown Artist').trim();
      if (!t) return;
      const key = t.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      combined.push({ track: t, artist: a });
    };

    (recentlyPlayed || []).forEach(pushUnique);
    likedTracks.forEach(pushUnique);
    if (combined.length === 0) {
      [
        { track: 'Dilruba Dilnasheen', artist: 'Rito Riba, Siddhant Kaushal' },
        { track: 'Tum Hi Ho', artist: 'Arijit Singh' },
        { track: 'Khuda Aur Mohabbat (Original Score)', artist: 'Rahat Fateh Ali Khan' },
        { track: 'Lahanga Se Mahanga', artist: 'Pawan Singh, Shivani Singh' },
        { track: 'Saiyaara', artist: 'Faheem Abdullah' },
      ].forEach(pushUnique);
    }

    const topSongs = combined.slice(0, 5);

    // Count top artist frequency
    const artistCounts = new Map();
    [...(recentlyPlayed || []), ...likedTracks].forEach((item) => {
      const primary = String(item?.artist || '').split(',')[0].split('&')[0].trim();
      if (!primary || /unknown artist/i.test(primary)) return;
      artistCounts.set(primary, (artistCounts.get(primary) || 0) + 1);
    });
    let topArtist = topSongs[0]?.artist?.split(',')[0]?.trim() || 'Arijit Singh';
    let bestCount = 0;
    for (const [name, cnt] of artistCounts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        topArtist = name;
      }
    }

    const rawUser = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Music Lover';
    return {
      userName: rawUser,
      topSongs,
      topArtist,
      vibe: detectListeningVibe(topSongs, likedTracks),
      likedCount: likedTracks.length,
      collectionsCount: likedAlbums.length + likedPlaylists.length + customPlaylists.length,
      offlineCount: offlineList.length,
    };
  }, [recentlyPlayed, library, user]);

  useEffect(() => {
    if (activeModal !== 'wrapped') return;
    const canvas = canvasRef.current || document.createElement('canvas');
    canvasRef.current = canvas;
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pal = WRAPPED_PALETTES[paletteKey] || WRAPPED_PALETTES.cyber;

    // 1. Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 1080, 1920);
    bgGrad.addColorStop(0, pal.bg1);
    bgGrad.addColorStop(0.55, pal.bg2);
    bgGrad.addColorStop(1, pal.bg3);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 1080, 1920);

    // 2. Ambient glowing orbs
    const orb1 = ctx.createRadialGradient(180, 320, 20, 180, 320, 520);
    orb1.addColorStop(0, `${pal.accent1}44`);
    orb1.addColorStop(1, 'transparent');
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, 1080, 1920);

    const orb2 = ctx.createRadialGradient(900, 1480, 30, 900, 1480, 560);
    orb2.addColorStop(0, `${pal.accent2}44`);
    orb2.addColorStop(1, 'transparent');
    ctx.fillStyle = orb2;
    ctx.fillRect(0, 0, 1080, 1920);

    // 3. Top Branding Header
    ctx.textAlign = 'center';
    ctx.fillStyle = pal.accent1;
    ctx.font = '700 32px Poppins, Arial, sans-serif';
    ctx.fillText('MELODYSPHERE  •  WRAPPED 2026', 540, 130);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 66px Poppins, Arial, sans-serif';
    ctx.fillText(truncateText(ctx, `${stats.userName}'s Sound`, 920), 540, 225);

    // Vibe pill
    ctx.font = '700 32px Poppins, Arial, sans-serif';
    const vibeText = `Aura: ${stats.vibe}`;
    const vibeW = Math.min(820, ctx.measureText(vibeText).width + 90);
    drawRoundedRect(ctx, 540 - vibeW / 2, 265, vibeW, 68, 34);
    ctx.fillStyle = `${pal.accent1}22`;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `${pal.accent1}99`;
    ctx.stroke();
    ctx.fillStyle = pal.accent1;
    ctx.fillText(vibeText, 540, 311);

    // 4. Top Artist Spotlight Box
    drawRoundedRect(ctx, 84, 385, 912, 230, 36);
    ctx.fillStyle = pal.cardBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.font = '700 26px Poppins, Arial, sans-serif';
    ctx.fillText('NO. 1 TOP ARTIST', 132, 452);

    const artGrad = ctx.createLinearGradient(132, 470, 900, 560);
    artGrad.addColorStop(0, '#ffffff');
    artGrad.addColorStop(1, pal.accent1);
    ctx.fillStyle = artGrad;
    ctx.font = '800 62px Poppins, Arial, sans-serif';
    ctx.fillText(truncateText(ctx, stats.topArtist, 816), 132, 538);

    ctx.fillStyle = pal.accent2;
    ctx.font = '600 26px Poppins, Arial, sans-serif';
    ctx.fillText('Your most replayed vibe on MelodySphere', 132, 588);

    // 5. Top 5 Songs Card
    drawRoundedRect(ctx, 84, 660, 912, 820, 36);
    ctx.fillStyle = pal.cardBg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 38px Poppins, Arial, sans-serif';
    ctx.fillText('TOP 5 TRACKS ON REPEAT', 132, 738);

    stats.topSongs.forEach((song, idx) => {
      const rowY = 785 + idx * 132;
      drawRoundedRect(ctx, 124, rowY, 832, 108, 22);
      ctx.fillStyle = idx === 0 ? `${pal.accent1}1c` : 'rgba(255, 255, 255, 0.04)';
      ctx.fill();
      if (idx === 0) {
        ctx.strokeStyle = `${pal.accent1}88`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.fillStyle = idx === 0 ? pal.accent1 : pal.accent2;
      ctx.font = '800 42px Poppins, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${idx + 1}`, 178, rowY + 68);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 32px Poppins, Arial, sans-serif';
      ctx.fillText(truncateText(ctx, song.track, 690), 232, rowY + 48);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.font = '500 24px Poppins, Arial, sans-serif';
      ctx.fillText(truncateText(ctx, song.artist, 690), 232, rowY + 86);
    });

    // 6. Bottom 3 Stats Row
    const statItems = [
      { label: 'LIKED SONGS', val: String(stats.likedCount) },
      { label: 'COLLECTIONS', val: String(stats.collectionsCount) },
      { label: 'OFFLINE READY', val: String(stats.offlineCount) },
    ];
    statItems.forEach((st, i) => {
      const bx = 84 + i * 314;
      drawRoundedRect(ctx, bx, 1525, 284, 175, 28);
      ctx.fillStyle = pal.cardBg;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = pal.accent1;
      ctx.font = '800 58px Poppins, Arial, sans-serif';
      ctx.fillText(st.val, bx + 142, 1620);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
      ctx.font = '700 21px Poppins, Arial, sans-serif';
      ctx.fillText(st.label, bx + 142, 1666);
    });

    // 7. Footer Tag
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.font = '600 28px Poppins, Arial, sans-serif';
    ctx.fillText('Stream Free Ad-Free Music • MelodySphere', 540, 1795);

    ctx.fillStyle = pal.accent1;
    ctx.font = '600 24px Poppins, Arial, sans-serif';
    ctx.fillText(window.location.host || 'melodysphere.app', 540, 1840);

    setPreviewUrl(canvas.toDataURL('image/png'));
  }, [activeModal, paletteKey, stats]);

  if (activeModal !== 'wrapped') return null;

  const handleDownload = () => {
    if (!previewUrl) return;
    const link = document.createElement('a');
    link.href = previewUrl;
    link.download = 'melodysphere-wrapped-2026.png';
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast?.('Story Downloaded!', 'melodysphere-wrapped-2026.png saved', 'success');
  };

  const handleShare = async () => {
    if (!previewUrl) return;
    const shareText = `My MelodySphere 2026 Wrapped! Top Artist: ${stats.topArtist} | Aura: ${stats.vibe} — Listen free on ${window.location.origin}`;
    try {
      const res = await fetch(previewUrl);
      const blob = await res.blob();
      const file = new File([blob], 'melodysphere-wrapped-2026.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
        await navigator.share({
          title: 'My MelodySphere Wrapped 2026',
          text: shareText,
          files: [file],
        });
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: 'My MelodySphere Wrapped 2026', text: shareText, url: window.location.origin });
        return;
      }
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
    handleDownload();
    try {
      await navigator.clipboard?.writeText(shareText);
      showToast?.('Card Saved & Caption Copied!', 'Ready to post on WhatsApp/Instagram Story', 'success');
    } catch (e) {}
  };

  return (
    <div
      id="wrappedModal"
      className="modal-overlay"
      style={{ display: 'flex' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div className="modal-card wrapped-modal-card">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fas fa-trophy" style={{ color: 'var(--neon-cyan)' }}></i>
            <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#fff' }}>MelodySphere Wrapped 2026</h3>
          </div>
          <i className="fas fa-times close-modal" onClick={closeModal} title="Close"></i>
        </div>

        <div className="modal-body wrapped-modal-body">
          <div className="wrapped-theme-row">
            {Object.entries(WRAPPED_PALETTES).map(([key, pal]) => (
              <button
                key={key}
                type="button"
                className={`audio-eq-chip ${paletteKey === key ? 'active' : ''}`}
                onClick={() => setPaletteKey(key)}
              >
                {pal.label}
              </button>
            ))}
          </div>

          <div className="wrapped-preview-frame">
            {previewUrl ? (
              <img src={previewUrl} alt="MelodySphere Wrapped 2026 Story Card" className="wrapped-preview-img" />
            ) : (
              <div className="loading" style={{ display: 'block' }}>
                <div className="spinner"></div>
              </div>
            )}
          </div>

          <div className="wrapped-actions-row">
            <button type="button" className="smart-mix-play-btn" onClick={handleDownload}>
              <i className="fas fa-download"></i> Download Story PNG
            </button>
            <button type="button" className="mini-action-btn" onClick={handleShare}>
              <i className="fas fa-share-alt"></i> Share Story
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
