/**
 * Checks whether a candidate track row matches the currently playing track
 * using exact track ID first, then normalized title + primary artist overlap
 * so duplicate-titled songs never highlight simultaneously.
 */
export function isTrackPlayingMatch(currentTrack, { id, track, artist } = {}) {
  if (!currentTrack || !track) return false;
  if (currentTrack.id && id && String(currentTrack.id) === String(id)) {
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
  const curArtAll = String(currentTrack.artist || '').toLowerCase();
  const curArtFirst = firstArtistPart(currentTrack.artist);

  if (
    rowArt &&
    curArtAll &&
    rowArt !== 'unknown artist' &&
    curArtFirst !== 'unknown artist' &&
    !curArtAll.includes(rowArt) &&
    !String(artist || '').toLowerCase().includes(curArtFirst)
  ) {
    return false;
  }
  return true;
}
