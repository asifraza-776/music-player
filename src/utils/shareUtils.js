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

export async function shareOrOpenDialog({ title, text, url, image = '', openShareModal, showToast }) {
  const shareUrl = url || window.location.origin;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({ title, text, url: shareUrl });
      return;
    }
  } catch (e) {
    if (e?.name === 'AbortError') return;
  }

  if (typeof openShareModal === 'function') {
    openShareModal({ title, text, url: shareUrl, image });
    return;
  }
  showToast?.('Share Link Ready', shareUrl, 'info');
}

export async function shareTrackLink(trackObj, openShareModal, showToast) {
  if (!trackObj || !trackObj.track) return;
  const shareUrl = buildSongShareUrl(trackObj);
  const artistName = trackObj.artist || 'Unknown Artist';
  const shareText = `Listen to "${trackObj.track}" by ${artistName} on MelodySphere`;

  await shareOrOpenDialog({
    title: trackObj.track,
    text: shareText,
    url: shareUrl,
    image: trackObj.image || '',
    openShareModal,
    showToast,
  });
}
