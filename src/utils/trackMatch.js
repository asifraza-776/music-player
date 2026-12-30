/**
 * Checks whether a candidate track row matches the currently playing track
 * using exact track ID first, then normalized title + primary artist overlap
 * so duplicate-titled songs never highlight simultaneously.
 */
export function isTrackPlayingMatch(currentTrack, { id, track, artist } = {}) {
  if (!currentTrack || !track) return false;
  if (
    id &&
    ((currentTrack.id && String(currentTrack.id) === String(id)) ||
      (currentTrack.sourceId && String(currentTrack.sourceId) === String(id)))
  ) {
    return true;
  }

  const tLower = String(track).toLowerCase().trim();
  const cTrack = String(currentTrack.track || '').toLowerCase().trim();
  const cSource = String(currentTrack.sourceTitle || '').toLowerCase().trim();
  if (cTrack !== tLower && cSource !== tLower) return false;

  const firstArtistPart = (str) =>
    String(str || '')
      .split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]
      .trim()
      .toLowerCase();

  const rowArt = firstArtistPart(artist);
  const curArtAll = `${currentTrack.artist || ''} ${currentTrack.sourceArtist || ''}`.toLowerCase();
  const curArtFirst = firstArtistPart(currentTrack.artist);
  const curSourceArtFirst = firstArtistPart(currentTrack.sourceArtist);

  if (
    rowArt &&
    curArtAll.trim() &&
    rowArt !== 'unknown artist' &&
    curArtFirst !== 'unknown artist' &&
    !curArtAll.includes(rowArt) &&
    (!curArtFirst || !String(artist || '').toLowerCase().includes(curArtFirst)) &&
    (!curSourceArtFirst || !String(artist || '').toLowerCase().includes(curSourceArtFirst))
  ) {
    return false;
  }
  return true;
}
