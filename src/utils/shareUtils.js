export function buildSongShareUrl(trackObj) {
  if (!trackObj || !trackObj.track) return window.location.origin;
  const params = new URLSearchParams();
  params.set('notify_type', 'song');
  if (trackObj.id) params.set('notify_id', trackObj.id);
  params.set('notify_title', trackObj.track);
  if (trackObj.artist) params.set('notify_artist', trackObj.artist);
  if (trackObj.image) params.set('notify_img', trackObj.image);
  return `${window.location.origin}/?${params.toString()}`;
}

export async function shareTrackLink(trackObj, showToast) {
  if (!trackObj || !trackObj.track) return;
  const shareUrl = buildSongShareUrl(trackObj);
  const artistName = trackObj.artist || 'Unknown Artist';
  const shareText = `Listen to "${trackObj.track}" by ${artistName} on MelodySphere`;

  try {
    if (navigator.share) {
      await navigator.share({ title: trackObj.track, text: shareText, url: shareUrl });
      return;
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(`${shareText} - ${shareUrl}`);
      showToast?.('Song link copied!', 'Share with friends to play in 1 tap', 'success');
      return;
    }
  } catch (e) {
    if (e?.name === 'AbortError') return;
  }
  showToast?.('Share Link Ready', shareUrl, 'info');
}
