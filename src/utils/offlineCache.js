const OFFLINE_CACHE_NAME = 'melodysphere-offline-audio-v1';
const OFFLINE_META_KEY = 'melodysphere_offline_tracks';

export function makeOfflineKey(track, artist = '') {
  const t = (track || '').toString().toLowerCase().trim();
  const a = (artist || '').toString().toLowerCase().trim();
  return `${t}__${a}`;
}

function cacheRequestUrl(key) {
  return `${window.location.origin}/__offline_audio/${encodeURIComponent(key)}`;
}

export function listOfflineTracks() {
  try {
    const raw = localStorage.getItem(OFFLINE_META_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}

export function isTrackOffline(track, artist = '') {
  const key = makeOfflineKey(track, artist);
  if (!key || key === '__') return false;
  const tLow = (track || '').toString().toLowerCase().trim();
  return listOfflineTracks().some(
    (item) =>
      item.key === key ||
      (tLow &&
        ((item.track || '').toLowerCase().trim() === tLow ||
          (item.sourceTitle || '').toLowerCase().trim() === tLow))
  );
}

function notifyOfflineUpdated() {
  window.dispatchEvent(new CustomEvent('melodysphere-offline-updated'));
}

export async function saveTrackOffline(meta) {
  if (!meta || !meta.track) {
    return { success: false, error: 'Missing track metadata' };
  }
  if (!('caches' in window)) {
    return { success: false, error: 'Offline cache is not supported in this browser' };
  }

  let streamUrl = meta.streamUrl || '';
  let resolvedTrack = meta.track;
  let resolvedArtist = meta.artist || '';
  let resolvedImage = meta.image || '';
  let resolvedId = meta.id || '';

  if (!streamUrl) {
    const searchRes = await fetch(
      `/api/saavn/search?q=${encodeURIComponent(`${resolvedTrack} ${resolvedArtist}`)}`
    );
    const searchData = await searchRes.json();
    if (!searchData.success || !searchData.streamUrl) {
      return { success: false, error: 'Offline stream unavailable for this song' };
    }
    streamUrl = searchData.streamUrl;
    resolvedTrack = searchData.title || resolvedTrack;
    resolvedArtist = searchData.artist || resolvedArtist;
    resolvedImage = resolvedImage || searchData.image || '';
    resolvedId = resolvedId || searchData.id || '';
  }

  const proxyUrl = streamUrl.startsWith('/api/saavn/stream')
    ? streamUrl
    : `/api/saavn/stream?url=${encodeURIComponent(streamUrl)}`;
  const audioRes = await fetch(proxyUrl);
  if (!audioRes.ok) {
    return { success: false, error: 'Failed to download audio for offline play' };
  }

  const blob = await audioRes.blob();
  if (!blob || blob.size < 1024) {
    return { success: false, error: 'Invalid audio file received' };
  }

  const key = makeOfflineKey(meta.sourceTitle || resolvedTrack, resolvedArtist);
  const cache = await caches.open(OFFLINE_CACHE_NAME);
  const storedRes = new Response(blob, {
    status: 200,
    headers: { 'Content-Type': blob.type || 'audio/mp4' },
  });
  await cache.put(cacheRequestUrl(key), storedRes);

  const list = listOfflineTracks().filter((item) => item.key !== key);
  const entry = {
    key,
    id: resolvedId,
    track: resolvedTrack,
    sourceTitle: meta.sourceTitle || resolvedTrack,
    artist: resolvedArtist,
    image: resolvedImage,
    streamUrl,
    sizeBytes: blob.size,
    savedAt: new Date().toISOString(),
  };
  localStorage.setItem(OFFLINE_META_KEY, JSON.stringify([entry, ...list]));
  notifyOfflineUpdated();
  return { success: true, entry };
}

export async function getOfflineBlobUrl(track, artist = '') {
  if (!('caches' in window) || !track) return null;
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const exactKey = makeOfflineKey(track, artist);
    let match = await cache.match(cacheRequestUrl(exactKey));

    if (!match) {
      const tLow = track.toLowerCase().trim();
      const foundMeta = listOfflineTracks().find(
        (item) =>
          (item.track || '').toLowerCase().trim() === tLow ||
          (item.sourceTitle || '').toLowerCase().trim() === tLow
      );
      if (foundMeta) {
        match = await cache.match(cacheRequestUrl(foundMeta.key));
      }
    }

    if (!match) return null;
    const blob = await match.blob();
    return URL.createObjectURL(blob);
  } catch (e) {
    return null;
  }
}

export async function removeOfflineTrack(track, artist = '') {
  const key = makeOfflineKey(track, artist);
  try {
    if ('caches' in window) {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      await cache.delete(cacheRequestUrl(key));
    }
  } catch (e) {}

  const tLow = (track || '').toLowerCase().trim();
  const next = listOfflineTracks().filter(
    (item) => item.key !== key && (item.track || '').toLowerCase().trim() !== tLow
  );
  localStorage.setItem(OFFLINE_META_KEY, JSON.stringify(next));
  notifyOfflineUpdated();
}
