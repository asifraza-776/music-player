import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';

const LibraryContext = createContext();

export function getUserId() {
  let uid = localStorage.getItem('melodysphere_user_id');
  if (!uid) {
    uid = 'usr_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 9);
    localStorage.setItem('melodysphere_user_id', uid);
  }
  return uid;
}

export function userApiFetch(url, options = {}, accessToken = '') {
  options = { ...options };
  const headers = { ...(options.headers || {}), 'x-user-id': getUserId() };
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }
  options.headers = headers;
  return fetch(url, options);
}

function hasLibraryItems(lib) {
  if (!lib) return false;
  return (
    (lib.likedTracks && lib.likedTracks.length > 0) ||
    (lib.likedAlbums && lib.likedAlbums.length > 0) ||
    (lib.likedPlaylists && lib.likedPlaylists.length > 0) ||
    (lib.customPlaylists && lib.customPlaylists.length > 0)
  );
}

export function LibraryProvider({ children }) {
  const { user, accessToken, authReady } = useAuth();
  const accessTokenRef = useRef(accessToken);
  useEffect(() => {
    accessTokenRef.current = accessToken;
  }, [accessToken]);

  const [library, setLibrary] = useState(() => {
    try {
      const saved = localStorage.getItem('melodysphere_library');
      if (saved) return JSON.parse(saved);
      const oldFavs = localStorage.getItem('melodysphere_favorites');
      if (oldFavs) {
        return { likedTracks: JSON.parse(oldFavs), likedAlbums: [], likedPlaylists: [], customPlaylists: [] };
      }
    } catch (e) {}
    return { likedTracks: [], likedAlbums: [], likedPlaylists: [], customPlaylists: [] };
  });

  const libraryRef = useRef(library);
  useEffect(() => {
    libraryRef.current = library;
  }, [library]);

  const saveLocal = (updated) => {
    try {
      localStorage.setItem('melodysphere_library', JSON.stringify(updated));
      localStorage.setItem('melodysphere_favorites', JSON.stringify(updated.likedTracks || []));
    } catch (e) {}
  };

  const apiFetch = useCallback((url, options = {}) => {
    return userApiFetch(url, options, accessTokenRef.current);
  }, []);

  // Sync with backend on startup and whenever auth state changes (with Guest -> Cloud merge & Vercel /tmp wipe guard)
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;

    async function syncBackend() {
      try {
        const localLib = libraryRef.current;

        // If user is signed in OR local browser has saved items, merge cleanly instead of wiping local data
        if (user?.id || hasLibraryItems(localLib)) {
          const res = await userApiFetch('/api/user/library', {}, accessToken);
          const data = await res.json();
          if (cancelled) return;

          if (data.success) {
            const serverLib = {
              likedTracks: data.likedTracks || [],
              likedAlbums: data.likedAlbums || [],
              likedPlaylists: data.likedPlaylists || [],
              customPlaylists: data.customPlaylists || [],
            };

            if (user?.id && hasLibraryItems(localLib)) {
              const mergeRes = await userApiFetch(
                '/api/user/library/merge',
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(localLib),
                },
                accessToken
              );
              const mergedData = await mergeRes.json();
              if (!cancelled && mergedData.success) {
                const fresh = {
                  likedTracks: mergedData.likedTracks || [],
                  likedAlbums: mergedData.likedAlbums || [],
                  likedPlaylists: mergedData.likedPlaylists || [],
                  customPlaylists: mergedData.customPlaylists || [],
                };
                setLibrary(fresh);
                saveLocal(fresh);
                return;
              }
            }

            // Guest protection: if server /tmp reset to empty while localStorage has items, restore to server
            if (!user?.id && !hasLibraryItems(serverLib) && hasLibraryItems(localLib)) {
              await userApiFetch('/api/user/library/merge', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(localLib),
              });
              return;
            }

            setLibrary(serverLib);
            saveLocal(serverLib);
          }
          return;
        }

        const res = await userApiFetch('/api/user/library', {}, accessToken);
        const data = await res.json();
        if (!cancelled && data.success) {
          const fresh = {
            likedTracks: data.likedTracks || [],
            likedAlbums: data.likedAlbums || [],
            likedPlaylists: data.likedPlaylists || [],
            customPlaylists: data.customPlaylists || [],
          };
          setLibrary(fresh);
          saveLocal(fresh);
        }
      } catch (err) {
        console.warn('Backend sync failed, running offline:', err);
      }
    }

    syncBackend();
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.id, accessToken]);

  const isTrackLiked = useCallback((track, artist) => {
    if (!track) return false;
    const tLower = (track || '').toLowerCase().trim();
    const aLower = (artist || '').toLowerCase().trim();
    return (library.likedTracks || []).some((t) => {
      const itemTrack = (t?.track || t?.title || (typeof t === 'string' ? t : '') || '').toLowerCase().trim();
      const itemArtist = (t?.artist || t?.singers || '').toLowerCase().trim();
      return itemTrack === tLower && (!aLower || !itemArtist || itemArtist === aLower);
    });
  }, [library.likedTracks]);

  const isAlbumLiked = useCallback((id, title) => {
    return (library.likedAlbums || []).some(
      (a) => (id && a?.id && a.id === id) || (title && a?.title && a.title.toLowerCase().trim() === (title || '').toLowerCase().trim())
    );
  }, [library.likedAlbums]);

  const isPlaylistLiked = useCallback((id, title) => {
    return (library.likedPlaylists || []).some(
      (p) => (id && p?.id && p.id === id) || (title && p?.title && p.title.toLowerCase().trim() === (title || '').toLowerCase().trim())
    );
  }, [library.likedPlaylists]);

  const toggleTrackLike = useCallback(async (track, artist, image = '') => {
    if (!track) return;
    const tLower = (track || '').toLowerCase().trim();
    const aLower = (artist || '').toLowerCase().trim();

    setLibrary((prev) => {
      const list = [...(prev.likedTracks || [])];
      const idx = list.findIndex((t) => {
        const itemTrack = (t?.track || t?.title || (typeof t === 'string' ? t : '') || '').toLowerCase().trim();
        const itemArtist = (t?.artist || t?.singers || '').toLowerCase().trim();
        return itemTrack === tLower && (!aLower || !itemArtist || itemArtist === aLower);
      });
      if (idx > -1) {
        list.splice(idx, 1);
      } else {
        list.unshift({ track, artist: artist || '', image: image || '', id: '' });
      }
      const updated = { ...prev, likedTracks: list };
      saveLocal(updated);
      return updated;
    });

    try {
      await apiFetch('/api/user/library/like', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'track', item: { track, artist, image } }),
      });
    } catch (e) {}
  }, [apiFetch]);

  const toggleAlbumLike = useCallback(async (album) => {
    if (!album) return;
    setLibrary((prev) => {
      const list = [...(prev.likedAlbums || [])];
      const idx = list.findIndex(
        (a) => (album.id && a?.id && a.id === album.id) || (a?.title && album.title && a.title.toLowerCase().trim() === album.title.toLowerCase().trim())
      );
      if (idx > -1) {
        list.splice(idx, 1);
      } else {
        list.unshift(album);
      }
      const updated = { ...prev, likedAlbums: list };
      saveLocal(updated);
      return updated;
    });

    try {
      await apiFetch('/api/user/library/like', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'album', item: album }),
      });
    } catch (e) {}
  }, [apiFetch]);

  const togglePlaylistLike = useCallback(async (playlist) => {
    if (!playlist) return;
    setLibrary((prev) => {
      const list = [...(prev.likedPlaylists || [])];
      const idx = list.findIndex(
        (p) => (playlist.id && p?.id && p.id === playlist.id) || (p?.title && playlist.title && p.title.toLowerCase().trim() === playlist.title.toLowerCase().trim())
      );
      if (idx > -1) {
        list.splice(idx, 1);
      } else {
        list.unshift(playlist);
      }
      const updated = { ...prev, likedPlaylists: list };
      saveLocal(updated);
      return updated;
    });

    try {
      await apiFetch('/api/user/library/like', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'playlist', item: playlist }),
      });
    } catch (e) {}
  }, [apiFetch]);

  const createPlaylist = useCallback(async (name, description = '') => {
    try {
      const res = await apiFetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description }),
      });
      const data = await res.json();
      if (data.success && data.playlist) {
        setLibrary((prev) => {
          const updated = { ...prev, customPlaylists: data.playlists || prev.customPlaylists };
          saveLocal(updated);
          return updated;
        });
        return data.playlist;
      }
    } catch (e) {}
    return null;
  }, [apiFetch]);

  const deletePlaylist = useCallback(async (playlistId) => {
    setLibrary((prev) => {
      const updated = {
        ...prev,
        customPlaylists: (prev.customPlaylists || []).filter((p) => p.id !== playlistId),
      };
      saveLocal(updated);
      return updated;
    });

    try {
      const res = await apiFetch(`/api/playlists/${playlistId}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setLibrary((prev) => {
          const updated = { ...prev, customPlaylists: data.playlists };
          saveLocal(updated);
          return updated;
        });
      }
    } catch (e) {}
  }, [apiFetch]);

  const addTrackToPlaylist = useCallback(async (playlistId, track) => {
    try {
      const res = await apiFetch(`/api/playlists/${playlistId}/tracks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(track),
      });
      const data = await res.json();
      if (data.success) {
        setLibrary((prev) => {
          const list = [...(prev.customPlaylists || [])];
          const idx = list.findIndex((p) => p.id === playlistId);
          if (idx > -1) list[idx] = data.playlist;
          const updated = { ...prev, customPlaylists: list };
          saveLocal(updated);
          return updated;
        });
        return { success: true };
      }
      return { success: false, error: data.error || 'Failed to add track' };
    } catch (e) {
      return { success: false, error: 'Network error' };
    }
  }, [apiFetch]);

  const removeTrackFromPlaylist = useCallback(async (playlistId, trackIndex) => {
    try {
      const res = await apiFetch(`/api/playlists/${playlistId}/tracks/${trackIndex}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        setLibrary((prev) => {
          const list = [...(prev.customPlaylists || [])];
          const idx = list.findIndex((p) => p.id === playlistId);
          if (idx > -1) list[idx] = data.playlist;
          const updated = { ...prev, customPlaylists: list };
          saveLocal(updated);
          return updated;
        });
      }
    } catch (e) {}
  }, [apiFetch]);

  const sharePlaylist = useCallback(async (playlist, ownerName = '') => {
    if (!playlist?.id) return { success: false, error: 'Invalid playlist' };
    try {
      const res = await apiFetch(`/api/playlists/${encodeURIComponent(playlist.id)}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: playlist.name || playlist.title,
          description: playlist.description || '',
          image: playlist.image || '',
          ownerName,
          tracks: playlist.tracks || [],
        }),
      });
      const data = await res.json();
      if (data.success && data.shareId) {
        const shareUrl = `${window.location.origin}/?share=${encodeURIComponent(data.shareId)}#library`;
        return { success: true, shareId: data.shareId, shareUrl };
      }
      return { success: false, error: data.error || 'Could not generate share link' };
    } catch (e) {
      return { success: false, error: 'Network error' };
    }
  }, [apiFetch]);

  const saveSharedPlaylistCopy = useCallback(async (shared) => {
    if (!shared?.title) return { success: false };
    try {
      const created = await apiFetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: shared.title,
          description: shared.description || 'Saved from shared link',
        }),
      });
      const data = await created.json();
      if (!data.success || !data.playlist) {
        return { success: false, error: data.error || 'Failed to save playlist' };
      }
      const newPl = data.playlist;
      for (const t of (shared.tracks || [])) {
        await apiFetch(`/api/playlists/${newPl.id}/tracks`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            track: t.track || t.title,
            artist: t.artist || '',
            image: t.image || '',
          }),
        });
      }
      const libRes = await apiFetch('/api/user/library');
      const libData = await libRes.json();
      if (libData.success) {
        const updated = {
          likedTracks: libData.likedTracks || [],
          likedAlbums: libData.likedAlbums || [],
          likedPlaylists: libData.likedPlaylists || [],
          customPlaylists: libData.customPlaylists || [],
        };
        setLibrary(updated);
        saveLocal(updated);
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: 'Network error' };
    }
  }, [apiFetch]);

  return (
    <LibraryContext.Provider
      value={{
        library,
        isTrackLiked,
        isAlbumLiked,
        isPlaylistLiked,
        toggleTrackLike,
        toggleAlbumLike,
        togglePlaylistLike,
        createPlaylist,
        deletePlaylist,
        addTrackToPlaylist,
        removeTrackFromPlaylist,
        sharePlaylist,
        saveSharedPlaylistCopy,
      }}
    >
      {children}
    </LibraryContext.Provider>
  );
}

export function useLibrary() {
  return useContext(LibraryContext);
}
