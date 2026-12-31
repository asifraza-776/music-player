const express = require("express");
const path = require("path");
const os = require("os");
const fs = require("fs");
const { createClient } = require("@supabase/supabase-js");
require("dotenv").config();

// Protect server from crashing on external network ECONNRESET / aborted fetches
process.on('uncaughtException', (err) => {
  console.error('[Process Uncaught Exception]:', err && err.message ? err.message : err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Process Unhandled Rejection]:', reason && reason.message ? reason.message : reason);
});

const app = express();

// Optional Supabase Cloud DB + Auth (falls back cleanly to local database.json when not configured)
const SUPABASE_URL = (process.env.SUPABASE_URL || "").trim();
const SUPABASE_ANON_KEY = (process.env.SUPABASE_ANON_KEY || "").trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const supabaseAdmin =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { autoRefreshToken: false, persistSession: false }
      })
    : null;

if (supabaseAdmin) {
  console.log("☁️ Supabase Cloud DB enabled");
} else {
  console.log("💾 Using local JSON database (set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY for Cloud Sync)");
}

// Public CDN Edge Cache helper (Cloudflare L2 + Vercel L3 + short browser L1)
function setEdgeCache(res, sMaxAgeSec = 300, swrSec = 600, maxAgeSec = 60) {
  res.setHeader(
    "Cache-Control",
    `public, max-age=${maxAgeSec}, s-maxage=${sMaxAgeSec}, stale-while-revalidate=${swrSec}`
  );
}

// Timeout-safe fetch wrapper to prevent Vercel 10s serverless timeouts on slow upstream APIs
async function fetchWithTimeout(url, options = {}, timeoutMs = 5500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Database initialization (supports local and Vercel serverless /tmp writable storage)
const dataDir = process.env.VERCEL
  ? path.join(os.tmpdir(), "data")
  : path.join(__dirname, "data");

if (!fs.existsSync(dataDir)) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
  } catch (err) {
    console.warn("Could not create dataDir:", err.message);
  }
}

const DB_FILE = path.join(dataDir, "database.json");
const SEED_DB_FILE = path.join(__dirname, "data", "database.json");

function readDB() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      if (fs.existsSync(SEED_DB_FILE)) {
        try {
          const seedData = fs.readFileSync(SEED_DB_FILE, "utf8");
          fs.writeFileSync(DB_FILE, seedData);
          return JSON.parse(seedData);
        } catch (copyErr) {
          try {
            const seedData = fs.readFileSync(SEED_DB_FILE, "utf8");
            return JSON.parse(seedData);
          } catch (e) {}
        }
      }
      const initial = { likedTracks: [], likedAlbums: [], likedPlaylists: [], customPlaylists: [] };
      try {
        fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2));
      } catch (e) {}
      return initial;
    }
    const raw = fs.readFileSync(DB_FILE, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    console.error("DB Read Error:", err);
    return { likedTracks: [], likedAlbums: [], likedPlaylists: [], customPlaylists: [] };
  }
}

function writeDB(data) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
    return true;
  } catch (err) {
    console.error("DB Write Error:", err);
    return false;
  }
}

// Your Last.fm API Key (legacy optional; primary search now uses JioSaavn + iTunes + Wikipedia)
const LASTFM_API_KEY = process.env.LASTFM_API_KEY;

const SAAVN_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
};

// Bounded in-memory caches for instant track playback resolution
const saavnMetaCache = new Map();      // songId -> { song, expiresAt }
const saavnResolvedCache = new Map();  // key -> { payload, expiresAt }
const ytResolveCache = new Map();      // lowerQuery -> { videoId, expiresAt }

function setBoundedCache(map, key, value, maxSize = 1200) {
  if (!key) return;
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
}

function cacheSaavnRawSongs(songs) {
  if (!Array.isArray(songs) || songs.length === 0) return;
  const expiresAt = Date.now() + 30 * 60 * 1000;
  for (const s of songs) {
    if (!s || !s.id) continue;
    const encUrl = s.encrypted_media_url || s.more_info?.encrypted_media_url;
    if (encUrl) {
      setBoundedCache(saavnMetaCache, String(s.id), { song: s, expiresAt }, 1500);
    }
  }
}

function getCachedSaavnRawSong(id) {
  if (!id) return null;
  const entry = saavnMetaCache.get(String(id));
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    saavnMetaCache.delete(String(id));
    return null;
  }
  return entry.song;
}

// Helper to clean HTML entities in titles, artists, and albums
function decodeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

// Upgrade JioSaavn thumbnail URLs to 500x500 HD
function toHdImage(imgUrl) {
  if (!imgUrl) return null;
  return String(imgUrl).replace("150x150", "500x500").replace("50x50", "500x500");
}

// Validate external audio/CDN URLs to prevent SSRF on proxy endpoints
function isAllowedMediaUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "saavncdn.com" ||
      host.endsWith(".saavncdn.com") ||
      host === "jiosaavn.com" ||
      host.endsWith(".jiosaavn.com")
    );
  } catch (e) {
    return false;
  }
}

// Fetch clean plain-text artist biography from Wikipedia REST API
async function getWikipediaBio(artistName) {
  if (!artistName) return null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(artistName.trim())}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "MelodySphere/1.0 (music-discovery-app)" }
    });
    clearTimeout(timeout);
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.type !== "disambiguation" && data.extract && data.extract.trim().length > 20) {
      return data.extract.trim();
    }
  } catch (e) {}
  return null;
}

// Parse JioSaavn artist bio array/JSON string into readable plain text
function parseSaavnBio(rawBio) {
  if (!rawBio) return "";
  try {
    const parsed = typeof rawBio === "string" ? JSON.parse(rawBio) : rawBio;
    if (Array.isArray(parsed)) {
      return parsed
        .map((section) => section && section.text ? String(section.text).replace(/<[^>]*>/g, "").trim() : "")
        .filter(Boolean)
        .slice(0, 2)
        .join("\n\n");
    }
  } catch (e) {}
  if (typeof rawBio === "string") {
    return rawBio.replace(/<[^>]*>/g, "").trim();
  }
  return "";
}

// Middleware - Increased limit for audio files (5s audio can be a few Megabytes)
app.use(express.json({ limit: "50mb", extended: true }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// Helper to fetch high-quality artist images from iTunes (fallback)
async function getArtistImage(artistName) {
  if (!artistName) return null;
  
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(artistName)}&entity=song&limit=1`;
    
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000); // 4s timeout
    
    const res = await fetch(url, { 
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36" }
    });
    clearTimeout(timeout);
    
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    
    const data = await res.json();
    if (data.results && data.results.length > 0) {
      const artwork = data.results[0].artworkUrl100;
      if (artwork) {
        return artwork.replace('100x100', '600x600');
      }
    }
  } catch (err) {
    console.log(`🎨 Image Fallback failed for ${artistName}: ${err.message}`);
  }
  return null;
}

// Helper to fetch high-quality album artwork (JioSaavn / iTunes fallback)
async function getAlbumArtwork(albumName, artistName = '') {
  if (!albumName) return null;
  try {
    const q = `${albumName} ${artistName}`.trim();
    const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getAlbumResults&q=${encodeURIComponent(q)}&_format=json&_marker=0&n=1&p=1&ctx=web6dot0`;
    const res = await fetch(searchUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
    });
    const data = await res.json();
    if (data.results && data.results.length > 0 && data.results[0].image) {
      return data.results[0].image.replace("150x150", "500x500").replace("50x50", "500x500");
    }
  } catch (e) {}

  try {
    const term = `${albumName} ${artistName}`.trim();
    const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=album&limit=1`);
    const data = await res.json();
    if (data.results && data.results.length > 0 && data.results[0].artworkUrl100) {
      return data.results[0].artworkUrl100.replace('100x100', '600x600');
    }
  } catch (e) {}
  return null;
}

// API Routes

// Get artist info with bio (JioSaavn + Wikipedia)
app.get("/api/artist/info", async (req, res) => {
  try {
    const artist = (req.query.artist || "").trim();
    if (!artist) {
      return res.status(400).json({ success: false, error: "Artist name is required" });
    }
    const [bio, image] = await Promise.all([
      getWikipediaBio(artist),
      getArtistImage(artist)
    ]);
    res.json({
      success: true,
      artist: {
        name: artist,
        bio: bio || "No bio available",
        image
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Search Artist with top tracks and albums (JioSaavn Artist API + iTunes/Wikipedia fallbacks)
app.get("/api/search", async (req, res) => {
  try {
    const query = (req.query.q || "arijit singh").trim();
    console.log(`\n🔍 Searching for artist: ${query}`);

    let artistName = query;
    let finalImage = null;
    let listeners = 0;
    let playcount = 0;
    let artistUrl = "";
    let bioText = "";
    let tags = [];
    let topTracks = [];
    let topAlbums = [];

    // 1. Search artist on JioSaavn
    try {
      const artistSearchUrl = `https://www.jiosaavn.com/api.php?__call=search.getArtistResults&_format=json&_marker=0&n=8&p=1&ctx=web6dot0&q=${encodeURIComponent(query)}`;
      const aRes = await fetch(artistSearchUrl, { headers: SAAVN_HEADERS });
      const aData = await aRes.json();
      const candidates = aData.results || [];

      if (candidates.length > 0) {
        const cleanQ = query.toLowerCase();
        // Only treat as exact JioSaavn artist profile if name matches cleanly (avoid multi-artist collab pages)
        const bestMatch = candidates.find((c) => {
          const cName = decodeHtml(c.name || "").trim().toLowerCase();
          return cName === cleanQ;
        });

        if (bestMatch) {
          artistName = decodeHtml(bestMatch.name || query);
          finalImage = toHdImage(bestMatch.image);
          artistUrl = bestMatch.perma_url || "";
          if (bestMatch.role) tags.push(bestMatch.role);

          const token = bestMatch.perma_url ? bestMatch.perma_url.split("/").pop() : "";
          if (token) {
            const detailUrl = `https://www.jiosaavn.com/api.php?__call=webapi.get&token=${encodeURIComponent(token)}&type=artist&p=0&n_song=15&n_album=10&sub_type=&category=&sort_order=&includeMetaTags=0&ctx=web6dot0&api_version=4&_format=json&_marker=0`;
            const [detailRes, wikiBio] = await Promise.all([
              fetch(detailUrl, { headers: SAAVN_HEADERS }),
              getWikipediaBio(artistName)
            ]);
            const detailData = await detailRes.json();

            if (detailData && !detailData.error) {
              if (detailData.name) artistName = decodeHtml(detailData.name);
              if (detailData.image) finalImage = toHdImage(detailData.image);
              listeners = parseInt(detailData.follower_count || detailData.fan_count || 0, 10) || 0;
              playcount = parseInt(detailData.fan_count || detailData.follower_count || 0, 10) || 0;
              artistUrl = detailData.urls?.overview || detailData.urls?.wiki || artistUrl;

              const langTag = detailData.dominantLanguage
                ? detailData.dominantLanguage.charAt(0).toUpperCase() + detailData.dominantLanguage.slice(1)
                : "";
              const rawTags = [langTag, detailData.dominantType, bestMatch.role].filter(Boolean);
              tags = [...new Set(rawTags.map((t) => String(t).trim()).filter(Boolean))].slice(0, 5);

              bioText = wikiBio || parseSaavnBio(detailData.bio);

              const rawTopSongs = Array.isArray(detailData.topSongs) ? detailData.topSongs : [];
              cacheSaavnRawSongs(rawTopSongs);
              topTracks = rawTopSongs.slice(0, 15).map((s) => {
                const primaryArtists = s.more_info?.artistMap?.primary_artists
                  ?.map((a) => decodeHtml(a.name))
                  .filter(Boolean)
                  .join(", ");
                const singers = s.more_info?.artistMap?.artists
                  ?.slice(0, 3)
                  .map((a) => decodeHtml(a.name))
                  .filter(Boolean)
                  .join(", ");
                return {
                  id: s.id || "",
                  name: decodeHtml(s.title || s.song || ""),
                  artist: primaryArtists || singers || artistName,
                  listeners: parseInt(s.play_count || 0, 10) || listeners,
                  playcount: parseInt(s.play_count || 0, 10) || 0,
                  duration: s.more_info?.duration || s.duration || "",
                  image: toHdImage(s.image),
                  has_lyrics: s.more_info?.has_lyrics === "true" || s.has_lyrics === "true",
                  url: s.perma_url || ""
                };
              }).filter((t) => t.name);

              topAlbums = (detailData.topAlbums || []).slice(0, 10).map((alb) => ({
                id: alb.id || alb.albumid || "",
                name: decodeHtml(alb.title || alb.name || ""),
                artist: artistName,
                year: alb.year || alb.more_info?.year || "",
                playcount: alb.play_count || "",
                url: alb.perma_url || "",
                image: toHdImage(alb.image)
              })).filter((a) => a.name);
            }
          }
        }
      }
    } catch (saavnArtistErr) {
      console.warn("JioSaavn artist lookup error:", saavnArtistErr.message);
    }

    // Check curated Charts metadata if available (useful for Pakistani/Desi artists restricted on JioSaavn IN)
    const curatedMatch = TOP_DESI_ARTISTS.find(
      (a) => a.name.toLowerCase() === query.toLowerCase()
    );
    if (curatedMatch) {
      artistName = curatedMatch.name;
      if (!finalImage) finalImage = curatedMatch.image;
      if (!listeners) listeners = curatedMatch.listeners || 0;
      if (!playcount) playcount = curatedMatch.playcount || 0;
      if (tags.length === 0 && curatedMatch.tag) {
        tags = curatedMatch.tag.split("/").map((t) => t.trim()).filter(Boolean);
      }
    }

    // 2. Fallback: iTunes Search API + Wikipedia (works globally for all artists, including Pakistani & International)
    if (topTracks.length === 0) {
      try {
        const [itSongsRes, itAlbumsRes, wikiBio] = await Promise.all([
          fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&limit=25`),
          fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=album&limit=10`),
          bioText ? Promise.resolve(bioText) : getWikipediaBio(artistName)
        ]);
        const itSongsData = await itSongsRes.json();
        const itAlbumsData = await itAlbumsRes.json();
        if (!bioText && wikiBio) bioText = wikiBio;

        const qLower = query.toLowerCase();
        const allItSongs = itSongsData.results || [];
        const artistMatchedSongs = allItSongs.filter((t) =>
          (t.artistName || "").toLowerCase().includes(qLower)
        );
        const chosenSongs = (artistMatchedSongs.length > 0 ? artistMatchedSongs : allItSongs).slice(0, 15);

        if (chosenSongs.length > 0) {
          if (!curatedMatch && artistMatchedSongs.length > 0) {
            const exactSingle = artistMatchedSongs.find(
              (t) => (t.artistName || "").toLowerCase() === qLower
            );
            artistName = exactSingle ? exactSingle.artistName : artistName;
          }
          topTracks = chosenSongs.map((t) => ({
            id: String(t.trackId || ""),
            name: t.trackName || "",
            artist: t.artistName || artistName,
            listeners: listeners || 0,
            playcount: 0,
            duration: t.trackTimeMillis ? String(Math.round(t.trackTimeMillis / 1000)) : "",
            image: t.artworkUrl100 ? t.artworkUrl100.replace("100x100", "600x600") : null,
            has_lyrics: false,
            url: t.artistViewUrl || ""
          })).filter((t) => t.name);
          if (!artistUrl && chosenSongs[0]?.artistViewUrl) artistUrl = chosenSongs[0].artistViewUrl;
          if (!finalImage && topTracks[0]?.image) finalImage = topTracks[0].image;
        }

        const allItAlbums = itAlbumsData.results || [];
        const artistMatchedAlbums = allItAlbums.filter((a) =>
          (a.artistName || "").toLowerCase().includes(qLower)
        );
        const chosenAlbums = (artistMatchedAlbums.length > 0 ? artistMatchedAlbums : allItAlbums).slice(0, 8);
        if (topAlbums.length === 0 && chosenAlbums.length > 0) {
          topAlbums = chosenAlbums.map((alb) => ({
            id: "",
            name: alb.collectionName || "",
            artist: alb.artistName || artistName,
            year: alb.releaseDate ? String(alb.releaseDate).slice(0, 4) : "",
            playcount: "",
            url: alb.collectionViewUrl || "",
            image: alb.artworkUrl100 ? alb.artworkUrl100.replace("100x100", "600x600") : null
          })).filter((a) => a.name);
        }
      } catch (itErr) {
        console.warn("iTunes artist fallback error:", itErr.message);
      }
    }

    // 3. Secondary fallback: JioSaavn general song & album search
    if (topTracks.length === 0) {
      try {
        const [songRes, albRes, wikiBio] = await Promise.all([
          fetch(`https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&cc=in&includeMetaTags=1&p=1&n=15&q=${encodeURIComponent(query)}`, { headers: SAAVN_HEADERS }),
          fetch(`https://www.jiosaavn.com/api.php?__call=search.getAlbumResults&_format=json&_marker=0&n=8&p=1&ctx=web6dot0&q=${encodeURIComponent(query)}`, { headers: SAAVN_HEADERS }),
          bioText ? Promise.resolve(bioText) : getWikipediaBio(query)
        ]);
        const songData = await songRes.json();
        const albData = await albRes.json();
        if (!bioText && wikiBio) bioText = wikiBio;

        const songResults = songData.results || [];
        if (songResults.length > 0) {
          topTracks = songResults.slice(0, 15).map((s) => ({
            id: s.id || "",
            name: decodeHtml(s.song || s.title || ""),
            artist: decodeHtml(s.singers || s.primary_artists || s.music || artistName),
            listeners: parseInt(s.play_count || 0, 10) || 0,
            playcount: parseInt(s.play_count || 0, 10) || 0,
            duration: s.duration || "",
            image: toHdImage(s.image),
            has_lyrics: s.has_lyrics === "true",
            url: s.perma_url || ""
          })).filter((t) => t.name);
          if (!finalImage && topTracks[0]?.image) finalImage = topTracks[0].image;
        }

        if (topAlbums.length === 0 && albData.results?.length > 0) {
          topAlbums = albData.results.slice(0, 8).map((alb) => ({
            id: alb.albumid || alb.id || "",
            name: decodeHtml(alb.title || ""),
            artist: decodeHtml(typeof alb.artist === "string" ? alb.artist : (alb.primary_artists || artistName)),
            year: alb.year || "",
            playcount: "",
            url: alb.perma_url || "",
            image: toHdImage(alb.image)
          })).filter((a) => a.name);
        }
      } catch (fallbackErr) {
        console.warn("JioSaavn artist fallback error:", fallbackErr.message);
      }
    }

    if (topTracks.length === 0 && topAlbums.length === 0) {
      return res.json({ success: false, error: "No artist found", query });
    }

    if (!finalImage) {
      finalImage = await getArtistImage(artistName);
    }

    // Build Similar Artists list ("Fans Also Like") from tag/country affinity + track collaborators
    const targetNameLow = artistName.toLowerCase().trim();
    const combinedTagText = `${tags.join(' ')} ${curatedMatch?.tag || ''} ${artistName}`.toLowerCase();
    const tagTokens = combinedTagText
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !['hindi', 'song', 'songs', 'music', 'singer', 'india', 'pakistan'].includes(w));
    const curatedPeers = TOP_DESI_ARTISTS.filter((a) => a.name.toLowerCase().trim() !== targetNameLow)
      .map((a) => {
        const peerTokens = `${a.tag || ''} ${a.country || ''}`.toLowerCase();
        let score = 0;
        for (const tw of tagTokens) {
          if (peerTokens.includes(tw)) score += 3;
        }
        if (curatedMatch && a.country === curatedMatch.country) score += 2;
        if (/bhojpuri/i.test(combinedTagText) && /bhojpuri/i.test(a.tag || '')) score += 10;
        if (/punjabi/i.test(combinedTagText) && /punjabi/i.test(a.tag || '')) score += 6;
        if (/sufi|qawwali/i.test(combinedTagText) && /sufi|qawwali/i.test(a.tag || '')) score += 6;
        return { ...a, _score: score };
      })
      .sort((a, b) => b._score - a._score || (b.listeners || 0) - (a.listeners || 0))
      .slice(0, 6)
      .map(({ name, image, tag, country }) => ({ name, image, tag, country }));

    res.json({
      success: true,
      artist: {
        name: artistName,
        listeners,
        playcount,
        url: artistUrl,
        bio: bioText || "No bio available",
        image: finalImage,
        tags
      },
      top_tracks: topTracks,
      top_albums: topAlbums,
      similar_artists: curatedPeers
    });
  } catch (err) {
    console.error("Artist Search Error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

function normTrackTitle(str) {
  return decodeHtml(str || '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/\[.*?\]/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function fuzzyTrackKey(str) {
  return normTrackTitle(str)
    .replace(/(.)\1+/g, '$1')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/sh/g, 's')
    .replace(/\s+/g, ' ')
    .trim();
}

function isTrackRelevant(trackTitle, trackAlbum, trackArtist, rawQuery) {
  const qNorm = normTrackTitle(rawQuery);
  const qWords = qNorm
    .split(' ')
    .map((w) => fuzzyTrackKey(w))
    .filter((w) => w.length >= 2);
  if (qWords.length === 0) return true;

  const titleAlbumWords = fuzzyTrackKey(`${trackTitle || ''} ${trackAlbum || ''}`)
    .split(' ')
    .filter(Boolean);
  const targetWords = fuzzyTrackKey(`${trackTitle || ''} ${trackAlbum || ''} ${trackArtist || ''}`)
    .split(' ')
    .filter(Boolean);
  if (titleAlbumWords.length === 0 || targetWords.length === 0) return false;

  const significant = qWords.filter((w) => w.length >= 3);
  const checkWords = significant.length > 0 ? significant : qWords;

  const wordMatchesList = (qw, wordList) =>
    wordList.some((tw) => tw === qw || (qw.length >= 4 && tw.length >= 4 && (tw.startsWith(qw) || qw.startsWith(tw))));

  let matchedCount = 0;
  let titleMatchedCount = 0;
  let longestTitleMatchLen = 0;
  let longestMatchedLen = 0;

  for (const qw of checkWords) {
    const inTitle = wordMatchesList(qw, titleAlbumWords);
    const inAny = inTitle || wordMatchesList(qw, targetWords);
    if (inTitle) {
      titleMatchedCount++;
      if (qw.length > longestTitleMatchLen) longestTitleMatchLen = qw.length;
    }
    if (inAny) {
      matchedCount++;
      if (qw.length > longestMatchedLen) longestMatchedLen = qw.length;
    }
  }

  // Must match at least one word in the song title/album itself (prevents matching a different song by the same artist)
  if (titleMatchedCount === 0) return false;
  if (checkWords.length <= 1) return matchedCount >= 1;
  return (matchedCount >= 2 && (titleMatchedCount >= 2 || longestTitleMatchLen >= 4)) || longestTitleMatchLen >= 5;
}

function isLowQualityVariant(songObj, rawQuery) {
  const qLow = (rawQuery || '').toLowerCase();
  const explicitRequest = /\b(lofi|lo-fi|remix|dj|flute|bansuri|instrumental|karaoke|slowed|reverb|ringtone|bgm|8d|piano|guitar|violin|cover|unplugged)\b/i.test(qLow);
  if (explicitRequest) return false;

  const title = decodeHtml(songObj?.song || songObj?.title || '');
  const album = decodeHtml(songObj?.album || '');
  const singers = decodeHtml(songObj?.singers || songObj?.primary_artists || songObj?.music || '');
  const combined = `${title} ${album} ${singers}`;
  return /\b(instrumental|karaoke|flute|bansuri|piano special|piano|guitar version|violin|ringtone|bgm|8d|slowed|reverb|lofi|lo-fi|mashup|unplugged cover|tribute|remix|dj\s+[a-z0-9]+)\b/i.test(combined);
}

function rankSaavnTracks(tracks, rawQuery) {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];
  const qNorm = normTrackTitle(rawQuery);
  const qFuzzy = fuzzyTrackKey(rawQuery);
  const qWords = qNorm.split(' ').filter((w) => w.length >= 2);
  const qFuzzyWords = qFuzzy.split(' ').filter((w) => w.length >= 2);

  return [...tracks].sort((a, b) => {
    const score = (s) => {
      const tRaw = decodeHtml(s?.song || s?.title || '');
      const tNorm = normTrackTitle(tRaw);
      const tFuzzy = fuzzyTrackKey(tRaw);
      const albumNorm = normTrackTitle(s?.album || '');
      const artistNorm = normTrackTitle(s?.primary_artists || s?.singers || s?.music || '');
      const fullNorm = `${tNorm} ${albumNorm} ${artistNorm}`;
      const fullFuzzy = fuzzyTrackKey(fullNorm);
      const plays = parseInt(s?.play_count || 0, 10) || 0;

      let pts = Math.log10(plays + 10) * 18; // ~138 for 45M plays, ~80 for 30K, ~35 for 90 plays

      if (tNorm === qNorm || (qFuzzy && tFuzzy === qFuzzy)) {
        pts += 55;
      } else if (
        (tNorm && qNorm && (tNorm.startsWith(qNorm) || qNorm.startsWith(tNorm))) ||
        (tFuzzy && qFuzzy && (tFuzzy.startsWith(qFuzzy) || qFuzzy.startsWith(tFuzzy)))
      ) {
        pts += 42;
      } else if (
        (tNorm && qNorm && (tNorm.includes(qNorm) || qNorm.includes(tNorm))) ||
        (tFuzzy && qFuzzy && (tFuzzy.includes(qFuzzy) || qFuzzy.includes(tFuzzy)))
      ) {
        pts += 26;
      }

      if (qWords.length > 0) {
        let matched = 0;
        for (let i = 0; i < qWords.length; i++) {
          if (fullNorm.includes(qWords[i]) || (qFuzzyWords[i] && fullFuzzy.includes(qFuzzyWords[i]))) {
            matched++;
          }
        }
        pts += (matched / qWords.length) * 34;
      }

      // Strongly prefer real vocal originals over DJ/flute/karaoke/lofi variants unless explicitly asked
      if (isLowQualityVariant(s, rawQuery)) {
        pts -= 95;
      }

      // Mild bonus for original soundtrack album over compilation/mix albums
      if (albumNorm && /\b(mix|beats|nonstop|non-stop|anthology|top\s+\d+|collection|compilation|hit songs|garba|dandiya)\b/i.test(albumNorm)) {
        pts -= 8;
      }

      return pts;
    };

    const sA = score(a);
    const sB = score(b);
    if (Math.abs(sA - sB) > 1.5) return sB - sA;

    const pA = parseInt(a.play_count || 0, 10) || 0;
    const pB = parseInt(b.play_count || 0, 10) || 0;
    if (pA !== pB) return pB - pA;

    const yrA = parseInt(a.year || (a.more_info && a.more_info.year) || 2099, 10);
    const yrB = parseInt(b.year || (b.more_info && b.more_info.year) || 2099, 10);
    return yrA - yrB;
  });
}

async function fetchSaavnRawTracks(q, limit = 30) {
  if (!q) return [];
  try {
    const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&cc=in&includeMetaTags=1&p=1&n=${limit}&q=${encodeURIComponent(q)}`;
    const response = await fetchWithTimeout(searchUrl, { headers: SAAVN_HEADERS }, 5000);
    const data = await response.json();
    const results = Array.isArray(data.results) ? data.results : [];
    cacheSaavnRawSongs(results);
    return results;
  } catch (e) {
    return [];
  }
}

async function searchSaavnSmart(trackQuery, artistQuery = '', limit = 30) {
  const fullQuery = `${trackQuery || ''} ${artistQuery || ''}`.trim();
  const primary = await fetchSaavnRawTracks(fullQuery, limit);

  const byId = new Map();
  const addItems = (items) => {
    for (const s of items || []) {
      if (s?.id && !byId.has(s.id)) {
        byId.set(s.id, s);
      }
    }
  };
  addItems(primary);

  const maxRealPlays = primary.reduce((max, s) => {
    if (isLowQualityVariant(s, fullQuery)) return max;
    const p = parseInt(s.play_count || 0, 10) || 0;
    return p > max ? p : max;
  }, 0);

  // Expand search when strict query yields very few tracks or only low-play covers/remixes
  if (primary.length < 8 || maxRealPlays < 250000) {
    const cleanWords = normTrackTitle(trackQuery).split(' ').filter(Boolean);
    const extraQueries = [];

    if (artistQuery && trackQuery) extraQueries.push(trackQuery.trim());
    const stripped = (trackQuery || '').replace(/\(.*?\)/g, '').replace(/\[.*?\]/g, '').replace(/['"]/g, '').replace(/\s+/g, ' ').trim();
    if (stripped && stripped.toLowerCase() !== fullQuery.toLowerCase()) extraQueries.push(stripped);

    if (cleanWords.length >= 3) {
      extraQueries.push(cleanWords.slice(0, cleanWords.length - 1).join(' '));
    }
    if (cleanWords.length >= 4) {
      extraQueries.push(cleanWords.slice(0, 2).join(' '));
    }

    const uniqueExtra = [...new Set(extraQueries.filter((q) => q && q.toLowerCase() !== fullQuery.toLowerCase()))].slice(0, 3);
    if (uniqueExtra.length > 0) {
      const batches = await Promise.all(uniqueExtra.map((q) => fetchSaavnRawTracks(q, 20)));
      for (const batch of batches) addItems(batch);
    }
  }

  return rankSaavnTracks(Array.from(byId.values()), fullQuery);
}

// Search Track with JioSaavn (relevant HD results) + smart fuzzy iTunes + YouTube OST/music fallback
async function searchYouTubeTracks(rawQuery, limit = 8) {
  if (!rawQuery) return [];
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(rawQuery + ' song')}`;
    const response = await fetchWithTimeout(searchUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
    }, 3500);
    const html = await response.text();
    const regex = /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})".*?"title":\{"runs":\[\{"text":"([^"]+)"/g;
    const seen = new Set();
    const candidates = [];
    let m;
    while ((m = regex.exec(html)) !== null && candidates.length < 20) {
      const videoId = m[1];
      const title = m[2].replace(/\\u0026/g, '&').replace(/\\"/g, '"').trim();
      if (!seen.has(videoId) && title) {
        seen.add(videoId);
        const isDramaEp = /\b(episode\s*\d+|ep\s*\d+|teaser|promo|trailer|review|reaction|making|interview|behind the scenes)\b/i.test(title);
        const isSlowed = /\b(slowed|reverb|8d)\b/i.test(title) && !/\b(slowed|reverb|8d)\b/i.test(rawQuery);
        candidates.push({ videoId, title, penalty: (isDramaEp ? 2 : 0) + (isSlowed ? 1 : 0) });
      }
    }
    candidates.sort((a, b) => a.penalty - b.penalty);
    return candidates.slice(0, limit).map((c) => {
      const cleanParts = c.title.split('|')[0].trim();
      return {
        name: cleanParts || c.title,
        artist: 'YouTube Audio',
        album: 'OST / Official Video',
        year: '',
        duration: '',
        image: `https://i.ytimg.com/vi/${c.videoId}/hqdefault.jpg`,
        has_lyrics: false,
        id: `yt_${c.videoId}`
      };
    });
  } catch (e) {
    return [];
  }
}

// Fetch high-quality related songs (same artists, OST/album vibes, or keyword matches) when exact hits are few
async function fetchRelatedTracksForResults(exactResults, rawSaavnPool, fullQuery, targetCount = 12) {
  if (!Array.isArray(exactResults) || exactResults.length === 0 || targetCount <= 0) return [];

  const seenExact = new Set();
  const seenTitleArtist = new Set();
  const trackKey = (title, album) => `${(title || '').toLowerCase().trim()}---${(album || '').toLowerCase().trim()}`;
  const firstArtistPart = (artistStr) => (artistStr || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim();

  for (const r of exactResults) {
    seenExact.add(trackKey(r.name, r.album));
    const fa = fuzzyTrackKey(firstArtistPart(r.artist));
    const ft = fuzzyTrackKey(r.name);
    if (ft) seenTitleArtist.add(`${ft}|||${fa}`);
  }

  // Extract up to 3 unique primary artists from top exact matches
  const artistCandidates = [];
  const seenArtists = new Set();
  for (const r of exactResults.slice(0, 6)) {
    const parts = String(r.artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i);
    for (const part of parts) {
      const clean = part.trim();
      const norm = normTrackTitle(clean);
      if (
        clean.length >= 3 &&
        norm &&
        !['unknown artist', 'various artists', 'youtube audio'].includes(norm) &&
        !seenArtists.has(norm)
      ) {
        seenArtists.add(norm);
        artistCandidates.push(clean);
        if (artistCandidates.length >= 3) break;
      }
    }
    if (artistCandidates.length >= 3) break;
  }

  // Query JioSaavn and iTunes in parallel for those artists
  const related = [];
  const pushIfUnique = (item) => {
    if (related.length >= targetCount) return;
    const title = decodeHtml(item?.name || '').trim();
    const artistName = decodeHtml(item?.artist || '').trim();
    const albumName = decodeHtml(item?.album || '').trim();
    if (!title) return;
    if (isLowQualityVariant({ song: title, album: albumName, singers: artistName }, fullQuery)) return;

    const k1 = trackKey(title, albumName);
    const k2 = `${fuzzyTrackKey(title)}|||${fuzzyTrackKey(firstArtistPart(artistName))}`;
    if (seenExact.has(k1) || seenTitleArtist.has(k2)) return;

    seenExact.add(k1);
    seenTitleArtist.add(k2);
    related.push({
      name: title,
      artist: artistName || 'Unknown Artist',
      album: albumName,
      year: item.year || '',
      duration: item.duration || '',
      image: item.image || null,
      has_lyrics: !!item.has_lyrics,
      id: item.id || '',
      isRelated: true
    });
  };

  if (artistCandidates.length > 0) {
    const artistBatches = await Promise.all(
      artistCandidates.map(async (art) => {
        const artNorm = fuzzyTrackKey(art);
        const [saavnRaw, itunesRaw] = await Promise.all([
          fetchSaavnRawTracks(art, 10),
          (async () => {
            try {
              const r = await fetchWithTimeout(
                `https://itunes.apple.com/search?term=${encodeURIComponent(art)}&entity=song&limit=10`,
                {},
                4000
              );
              const d = await r.json();
              return Array.isArray(d.results) ? d.results : [];
            } catch (e) {
              return [];
            }
          })()
        ]);
        return { artNorm, saavnRaw, itunesRaw };
      })
    );

    // 1. Prefer JioSaavn tracks actually sung/composed by the artist
    for (const { artNorm, saavnRaw } of artistBatches) {
      for (const s of saavnRaw) {
        const singers = decodeHtml(s.singers || s.primary_artists || s.music || '');
        if (!fuzzyTrackKey(singers).includes(artNorm)) continue;
        pushIfUnique({
          name: decodeHtml(s.song || s.title || ''),
          artist: singers,
          album: decodeHtml(s.album || ''),
          year: s.year || (s.more_info && s.more_info.year) || '',
          duration: s.duration || '',
          image: toHdImage(s.image),
          has_lyrics: s.has_lyrics === 'true',
          id: s.id
        });
      }
    }

    // 2. Supplement with iTunes tracks by the same artist (important for Pakistani/OST artists missing on JioSaavn)
    for (const { artNorm, itunesRaw } of artistBatches) {
      for (const t of itunesRaw) {
        if (!t?.trackName) continue;
        if (!fuzzyTrackKey(t.artistName || '').includes(artNorm)) continue;
        pushIfUnique({
          name: t.trackName,
          artist: t.artistName,
          album: t.collectionName || '',
          year: t.releaseDate ? String(t.releaseDate).slice(0, 4) : '',
          duration: t.trackTimeMillis ? String(Math.round(t.trackTimeMillis / 1000)) : '',
          image: t.artworkUrl100 ? t.artworkUrl100.replace('100x100', '600x600') : null,
          has_lyrics: false,
          id: String(t.trackId || '')
        });
      }
    }
  }

  // 3. Also reuse partially matching clean songs from the initial JioSaavn search pool
  if (related.length < targetCount && Array.isArray(rawSaavnPool) && rawSaavnPool.length > 0) {
    const qWords = fuzzyTrackKey(fullQuery).split(' ').filter((w) => w.length >= 4);
    for (const s of rawSaavnPool) {
      if (related.length >= targetCount) break;
      const title = decodeHtml(s.song || s.title || '');
      const singers = decodeHtml(s.singers || s.primary_artists || s.music || '');
      const album = decodeHtml(s.album || '');
      const combinedKey = fuzzyTrackKey(`${title} ${album} ${singers}`);
      const sharesWord = qWords.length === 0 || qWords.some((w) => combinedKey.includes(w));
      if (!sharesWord) continue;
      pushIfUnique({
        name: title,
        artist: singers,
        album,
        year: s.year || (s.more_info && s.more_info.year) || '',
        duration: s.duration || '',
        image: toHdImage(s.image),
        has_lyrics: s.has_lyrics === 'true',
        id: s.id
      });
    }
  }

  return dedupeSameRecordings(related).slice(0, targetCount);
}

function getVersionSignature(title) {
  const raw = decodeHtml(title || '').toLowerCase();
  const base = fuzzyTrackKey(raw);
  const versionTags = [];
  if (/\bsad\b/.test(raw)) versionTags.push('sad');
  if (/\bfemale\b/.test(raw)) versionTags.push('female');
  if (/\bmale\b/.test(raw)) versionTags.push('male');
  if (/\bunplugged\b/.test(raw)) versionTags.push('unplugged');
  if (/\breprise\b/.test(raw)) versionTags.push('reprise');
  if (/\bacoustic\b/.test(raw)) versionTags.push('acoustic');
  if (/\b(lofi|lo-fi)\b/.test(raw)) versionTags.push('lofi');
  if (/\b(slowed|reverb)\b/.test(raw)) versionTags.push('slowed');
  if (/\bremix\b/.test(raw)) versionTags.push('remix');
  return `${base}||${versionTags.sort().join(',')}`;
}

function dedupeSameRecordings(items) {
  const kept = [];
  for (const item of items || []) {
    const titleVal = item?.name || item?.title || '';
    if (!titleVal) continue;
    const sig = getVersionSignature(titleVal);
    const dur = parseInt(item.duration || 0, 10) || 0;
    const artNorm = fuzzyTrackKey(item.artist || '');
    const firstArt = fuzzyTrackKey(String(item.artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]);
    const albNorm = fuzzyTrackKey(String(item.album || '').replace(/\s*-\s*single$/i, ''));

    const isDup = kept.some((k) => {
      const kSig = getVersionSignature(k.name || k.title);
      if (sig !== kSig) return false;

      const kDur = parseInt(k.duration || 0, 10) || 0;
      const kArtNorm = fuzzyTrackKey(k.artist || '');
      const kFirstArt = fuzzyTrackKey(String(k.artist || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]);
      const kAlbNorm = fuzzyTrackKey(String(k.album || '').replace(/\s*-\s*single$/i, ''));

      // Same recording uploaded separately under singer vs composer (e.g., 487s vs 487s)
      if (dur > 0 && kDur > 0 && Math.abs(dur - kDur) <= 4) return true;
      // Same song across compilations by overlapping primary artist
      if (firstArt && kFirstArt && (kArtNorm.includes(firstArt) || artNorm.includes(kFirstArt))) return true;
      // Same version inside identical album base
      if (albNorm && kAlbNorm && albNorm === kAlbNorm) return true;
      return false;
    });

    if (!isDup) kept.push(item);
  }
  return kept;
}

app.get("/api/track/search", async (req, res) => {
  try {
    const track = (req.query.q || "Tum Hi Ho").trim();
    const artist = (req.query.artist || "").trim();
    const fullQuery = `${track} ${artist}`.trim();
    console.log(`🎶 Searching for track: ${fullQuery}`);

    const raw = await searchSaavnSmart(track, artist, 30);
    const relevantRaw = raw.filter((s) =>
      isTrackRelevant(
        decodeHtml(s.song || s.title || ''),
        decodeHtml(s.album || ''),
        decodeHtml(s.singers || s.primary_artists || s.music || ''),
        fullQuery
      )
    );

    // Deduplicate JioSaavn songs by title + album to avoid repetitive compilation rows
    const seen = new Set();
    const saavnResults = [];
    const maxSaavnPlays = relevantRaw.reduce((max, s) => {
      if (isLowQualityVariant(s, fullQuery)) return max;
      const p = parseInt(s.play_count || 0, 10) || 0;
      return p > max ? p : max;
    }, 0);

    for (const s of relevantRaw) {
      const title = decodeHtml(s.song || s.title || '').trim();
      const artistName = decodeHtml(s.singers || s.primary_artists || s.music || '').trim();
      const albumName = decodeHtml(s.album || '').trim();
      const key = (title + '---' + albumName).toLowerCase();

      if (title && !seen.has(key)) {
        seen.add(key);
        saavnResults.push({
          name: title,
          artist: artistName || artist || 'Unknown Artist',
          album: albumName,
          year: s.year || (s.more_info && s.more_info.year) || '',
          duration: s.duration,
          image: toHdImage(s.image),
          has_lyrics: s.has_lyrics === 'true',
          id: s.id,
          _plays: parseInt(s.play_count || 0, 10) || 0,
          isRelated: false
        });
      }
    }

    let results = saavnResults;

    // Query Smart iTunes Search whenever JioSaavn has no hits OR only low-play (<500k) covers/regional gaps
    if (saavnResults.length === 0 || maxSaavnPlays < 500000) {
      const wordsNoSingle = normTrackTitle(track).split(' ').filter((w) => w.length >= 2);
      const collapsedWords = wordsNoSingle.map((w) => w.replace(/(.)\1+/g, '$1'));
      const itunesTerms = [
        fullQuery,
        collapsedWords.join(' '),
        wordsNoSingle.slice(0, 2).join(' '),
        wordsNoSingle.slice(-2).join(' ')
      ].filter((q, idx, arr) => q && q.length >= 3 && arr.indexOf(q) === idx);

      const itunesSeen = new Set();
      const itTracks = [];

      try {
        const itBatches = await Promise.all(
          itunesTerms.slice(0, 3).map(async (term) => {
            try {
              const r = await fetchWithTimeout(
                `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=10`,
                {},
                4000
              );
              const d = await r.json();
              return Array.isArray(d.results) ? d.results : [];
            } catch (e) {
              return [];
            }
          })
        );

        const renownedNames = TOP_DESI_ARTISTS.map((a) => fuzzyTrackKey(a.name));
        itBatches.forEach((batch, batchIdx) => {
          batch.forEach((t, itemIdx) => {
            if (!t?.trackName) return;
            const key = `${t.trackName.toLowerCase().trim()}|${(t.artistName || '').toLowerCase().trim()}`;
            if (itunesSeen.has(key)) return;
            if (!isTrackRelevant(t.trackName, t.collectionName || '', t.artistName || '', fullQuery)) return;
            itunesSeen.add(key);

            const titleLower = fuzzyTrackKey(t.trackName);
            const artistLower = fuzzyTrackKey(t.artistName || '');
            const qFirstWord = fuzzyTrackKey(wordsNoSingle[0] || '');
            const qSecondWord = fuzzyTrackKey(wordsNoSingle[1] || '');
            let rankScore = (batchIdx === 0 ? 18 : 6) - itemIdx * 0.8;
            if (qFirstWord && titleLower.startsWith(qFirstWord)) rankScore += 10;
            if (qSecondWord && titleLower.includes(qSecondWord)) rankScore += 5;
            if (/\b(original score|ost|soundtrack|from\s+["'])/i.test(`${t.trackName} ${t.collectionName || ''}`)) {
              rankScore += 18;
            }
            if (renownedNames.some((rn) => rn && artistLower.includes(rn))) {
              rankScore += 16;
            }
            if (isLowQualityVariant({ song: t.trackName, album: t.collectionName || '', singers: t.artistName || '' }, fullQuery)) {
              rankScore -= 25;
            }
            rankScore -= titleLower.length * 0.01;

            itTracks.push({
              name: t.trackName,
              artist: t.artistName || artist || 'Unknown Artist',
              album: t.collectionName || '',
              year: t.releaseDate ? String(t.releaseDate).slice(0, 4) : '',
              duration: t.trackTimeMillis ? String(Math.round(t.trackTimeMillis / 1000)) : '',
              image: t.artworkUrl100 ? t.artworkUrl100.replace('100x100', '600x600') : null,
              has_lyrics: false,
              id: String(t.trackId || ''),
              _itScore: rankScore,
              isRelated: false
            });
          });
        });
      } catch (itErr) {
        console.warn("iTunes track fallback error:", itErr.message);
      }

      if (itTracks.length > 0) {
        itTracks.sort((a, b) => b._itScore - a._itScore);
        // Merge official iTunes hits first, then clean unique JioSaavn matches (filtering out low-play DJ/slowed clutter)
        const merged = [];
        const seenTitleArt = new Set();
        const firstArt = (str) => String(str || '').split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
        const addMerged = (item) => {
          const clean = { ...item };
          delete clean._itScore;
          delete clean._plays;
          const k = `${fuzzyTrackKey(clean.name)}|||${fuzzyTrackKey(firstArt(clean.artist))}`;
          if (seenTitleArt.has(k)) return;
          seenTitleArt.add(k);
          merged.push(clean);
        };

        for (const item of itTracks) {
          if (!isLowQualityVariant({ song: item.name, album: item.album, singers: item.artist }, fullQuery)) {
            addMerged(item);
          }
        }
        for (const item of saavnResults) {
          if (!isLowQualityVariant({ song: item.name, album: item.album, singers: item.artist }, fullQuery)) {
            addMerged(item);
          }
        }
        if (merged.length === 0) {
          for (const item of itTracks) addMerged(item);
          for (const item of saavnResults) addMerged(item);
        }
        results = merged.slice(0, 16);
      } else if (saavnResults.length === 0) {
        const ytTracks = await searchYouTubeTracks(fullQuery, 10);
        results = ytTracks.map((t) => ({ ...t, isRelated: false }));
      }
    }

    results = dedupeSameRecordings(results.map(({ _plays, _itScore, ...rest }) => rest));

    const exactCount = results.length;
    let relatedCount = 0;
    if (exactCount > 0 && exactCount < 18) {
      const relatedTracks = await fetchRelatedTracksForResults(
        results,
        raw,
        fullQuery,
        Math.min(12, 20 - exactCount)
      );
      const dedupedCombined = dedupeSameRecordings([...results, ...relatedTracks]);
      const finalRelated = dedupedCombined.slice(results.length);
      relatedCount = finalRelated.length;
      if (relatedCount > 0) {
        results = dedupedCombined;
      }
    }

    res.json({ success: true, results, exactCount, relatedCount });
  } catch (err) {
    console.error("Track search error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Curated Top Artists (India & Pakistan)
const TOP_DESI_ARTISTS = [
  { name: "Arijit Singh", country: "india", tag: "Romantic / Bollywood", listeners: 24500000, playcount: 142000000, image: "https://c.saavncdn.com/artists/Arijit_Singh_004_20241118063717_500x500.jpg" },
  { name: "Atif Aslam", country: "pakistan", tag: "Romantic / Pop", listeners: 22400000, playcount: 128000000, image: "https://c.saavncdn.com/953/club-ambition-Unknown-2024-20240628202752-500x500.jpg" },
  { name: "Nusrat Fateh Ali Khan", country: "pakistan", tag: "Sufi / Qawwali Legend", listeners: 20300000, playcount: 115000000, image: "https://c.saavncdn.com/796/Sufi-Splendors-Hindi-2014-500x500.jpg" },
  { name: "Shreya Ghoshal", country: "india", tag: "Melody Queen / Bollywood", listeners: 19800000, playcount: 110000000, image: "https://c.saavncdn.com/artists/Shreya_Ghoshal_007_20241101074144_500x500.jpg" },
  { name: "Rahat Fateh Ali Khan", country: "pakistan", tag: "Sufi / Classical", listeners: 18700000, playcount: 98000000, image: "https://c.saavncdn.com/068/Teri-Mohabbat-Unknown-2026-20260708075743-500x500.jpg" },
  { name: "Diljit Dosanjh", country: "india", tag: "Punjabi / Global Pop", listeners: 17200000, playcount: 92000000, image: "https://c.saavncdn.com/artists/Diljit_Dosanjh_005_20231025073054_500x500.jpg" },
  { name: "Sonu Nigam", country: "india", tag: "Evergreen / Bollywood", listeners: 16400000, playcount: 88000000, image: "https://c.saavncdn.com/artists/Sonu_Nigam_003_20260813182013_500x500.jpg" },
  { name: "AP Dhillon", country: "india", tag: "Punjabi Wave / Hip-Hop", listeners: 15600000, playcount: 84000000, image: "https://c.saavncdn.com/artists/AP_Dhillon_004_20251023102150_500x500.jpg" },
  { name: "Kaifi Khalil", country: "pakistan", tag: "Balochi / Soul / Pop", listeners: 13500000, playcount: 76000000, image: "https://c.saavncdn.com/371/Kahani-Suno-2-0-feat-Kaifi-Khalil-Slowed-and-Reverbed-English-2023-20230216024616-500x500.jpg" },
  { name: "Kishore Kumar", country: "india", tag: "Golden Era / Legend", listeners: 18900000, playcount: 105000000, image: "https://c.saavncdn.com/artists/Kishore_Kumar_500x500.jpg" },
  { name: "Lata Mangeshkar", country: "india", tag: "Nightingale of India", listeners: 19100000, playcount: 108000000, image: "https://c.saavncdn.com/artists/Lata_Mangeshkar_004_20230623105323_500x500.jpg" },
  { name: "Ali Zafar", country: "pakistan", tag: "Pop / Rock / Folk", listeners: 11600000, playcount: 62000000, image: "https://c.saavncdn.com/870/Aurat-A-Poem-by-Ali-Zafar-Hindi-2019-20260709163329-500x500.jpg" },
  { name: "Neha Kakkar", country: "india", tag: "Dance / Party Hits", listeners: 16200000, playcount: 86000000, image: "https://c.saavncdn.com/artists/Neha_Kakkar_007_20241212115832_500x500.jpg" },
  { name: "Talha Anjum", country: "pakistan", tag: "Urdu Rap / Hip-Hop", listeners: 11400000, playcount: 65000000, image: "https://c.saavncdn.com/594/No-Other-Place-feat-Talha-Anjum-English-2022-20220721235551-500x500.jpg" },
  { name: "KK", country: "india", tag: "Soulful / Rock Romantic", listeners: 15300000, playcount: 82000000, image: "https://c.saavncdn.com/artists/KK_500x500.jpg" },
  { name: "Asim Azhar", country: "pakistan", tag: "Youth Pop / Melodic", listeners: 10900000, playcount: 58000000, image: "https://c.saavncdn.com/988/Aarzu-Asim-Azhar-Edm-Mix-Urdu-2026-20260611145427-500x500.jpg" },
  { name: "Jubin Nautiyal", country: "india", tag: "Acoustic / Romantic", listeners: 14800000, playcount: 79000000, image: "https://c.saavncdn.com/artists/Jubin_Nautiyal_003_20231130204020_500x500.jpg" },
  { name: "Badshah", country: "india", tag: "Commercial / Rap", listeners: 13900000, playcount: 74000000, image: "https://c.saavncdn.com/artists/Badshah_006_20241118064015_500x500.jpg" },
  { name: "Abdul Hannan", country: "pakistan", tag: "Indie Pop / Lo-Fi", listeners: 9800000, playcount: 51000000, image: "https://c.saavncdn.com/382/Abdullah-Hindi-1980-20190924060933-500x500.jpg" },
  { name: "Kumar Sanu", country: "india", tag: "90s King of Romance", listeners: 14100000, playcount: 75000000, image: "https://c.saavncdn.com/artists/Kumar_Sanu_500x500.jpg" },
  { name: "Alka Yagnik", country: "india", tag: "90s Queen of Melody", listeners: 15800000, playcount: 83000000, image: "https://c.saavncdn.com/artists/Alka_Yagnik_002_20220314192930_500x500.jpg" },
  { name: "Bilal Saeed", country: "pakistan", tag: "Punjabi Pop / R&B", listeners: 10200000, playcount: 54000000, image: "https://c.saavncdn.com/476/Dhund-Ke-Dikha-Hindi-2020-20220510011352-500x500.jpg" },
  { name: "Sid Sriram", country: "india", tag: "Carnatic / Soul Fusion", listeners: 11900000, playcount: 61000000, image: "https://c.saavncdn.com/artists/Sid_Sriram_005_20240425180600_500x500.jpg" },
  { name: "Mohit Chauhan", country: "india", tag: "Silk Voice / Indie Folk", listeners: 12700000, playcount: 68000000, image: "https://c.saavncdn.com/artists/Mohit_Chauhan_500x500.jpg" },
  { name: "Shafqat Amanat Ali", country: "pakistan", tag: "Classical / Fusion", listeners: 12300000, playcount: 64000000, image: "https://c.saavncdn.com/904/Tere-Naal-Love-Ho-Gaya-Hindi-2011-20260907165855-500x500.jpg" },
  { name: "Darshan Raval", country: "india", tag: "Youth Anthem / Pop", listeners: 12400000, playcount: 66000000, image: "https://c.saavncdn.com/artists/Darshan_Raval_006_20250807060352_500x500.jpg" },
  { name: "Armaan Malik", country: "india", tag: "Pop / Romantic", listeners: 11200000, playcount: 59000000, image: "https://c.saavncdn.com/artists/Armaan_Malik_006_20260813132832_500x500.jpg" },
  { name: "Sunidhi Chauhan", country: "india", tag: "Powerhouse / Dance", listeners: 13400000, playcount: 71000000, image: "https://c.saavncdn.com/artists/Sunidhi_Chauhan_005_20250515061617_500x500.jpg" },
  { name: "Abida Parveen", country: "pakistan", tag: "Sufiana Kalam / Legend", listeners: 11800000, playcount: 63000000, image: "https://c.saavncdn.com/338/Best-Of-Abida-Parveen-Punjabi-2025-20251106053038-500x500.jpg" },
  { name: "Hasan Raheem", country: "pakistan", tag: "Indie / R&B", listeners: 8600000, playcount: 45000000, image: "https://c.saavncdn.com/436/Husn-Hindi-2023-20231129054140-500x500.jpg" },
  { name: "Anuv Jain", country: "india", tag: "Acoustic / Storyteller", listeners: 10800000, playcount: 57000000, image: "https://c.saavncdn.com/artists/Anuv_Jain_001_20231206073013_500x500.jpg" },
  { name: "King", country: "india", tag: "Pop / Hip-Hop", listeners: 12100000, playcount: 64000000, image: "https://c.saavncdn.com/734/Champagne-Talk-Hindi-2022-20221008011951-500x500.jpg" },
  { name: "Farhan Saeed", country: "pakistan", tag: "Pop / OST Romance", listeners: 9200000, playcount: 48000000, image: "https://c.saavncdn.com/089/Thodi-Der-Shreya-Ghosal-Farhan-Saeed-Vocals-Only-Hindi-2026-20260820123601-500x500.jpg" },
  { name: "Ghulam Ali", country: "pakistan", tag: "Ghazal Maestro", listeners: 10500000, playcount: 55000000, image: "https://c.saavncdn.com/337/Teri-Judai-Mein-Hindi-2018-20181018-500x500.jpg" },
  { name: "Pawan Singh", country: "india", tag: "Bhojpuri Powerstar / Desi Pop", listeners: 14600000, playcount: 78000000, image: "https://c.saavncdn.com/artists/Pawan_Singh_003_20241119074737_500x500.jpg" },
  { name: "Khesari Lal Yadav", country: "india", tag: "Bhojpuri Superstar / Trending", listeners: 14200000, playcount: 75000000, image: "https://c.saavncdn.com/artists/Khesari_Lal_Yadav_004_20241119074533_500x500.jpg" },
  { name: "Shilpi Raj", country: "india", tag: "Bhojpuri Queen / Viral Hits", listeners: 12900000, playcount: 69000000, image: "https://c.saavncdn.com/artists/Shilpi_Raj_003_20250310065400_500x500.jpg" },
  { name: "Neelkamal Singh", country: "india", tag: "Bhojpuri Melody / Romantic", listeners: 10400000, playcount: 54000000, image: "https://c.saavncdn.com/artists/Neelkamal_Singh_002_20251006060110_500x500.jpg" },
  { name: "Ritesh Pandey", country: "india", tag: "Bhojpuri Party / Folk Pop", listeners: 9800000, playcount: 51000000, image: "https://c.saavncdn.com/artists/Ritesh_Pandey_003_20230922124324_500x500.jpg" },
  { name: "Anupam Roy", country: "india", tag: "Bengali Modern / Indie", listeners: 9200000, playcount: 49000000, image: "https://c.saavncdn.com/artists/Anupam_Roy_007_20250623084828_500x500.jpg" },
  { name: "Iman Chakraborty", country: "india", tag: "Bengali Folk / Classical", listeners: 8400000, playcount: 44000000, image: "https://c.saavncdn.com/333/Praktan-Bengali-2016-500x500.jpg" },
  { name: "Lagnajita Chakraborty", country: "india", tag: "Bengali Romantic / Indie", listeners: 7900000, playcount: 41000000, image: "https://c.saavncdn.com/292/Sweater-Bengali-2025-20250118054443-500x500.jpg" }
];

// Get Charts (Top Indian, Pakistani, Bhojpuri & Bengali Artists)
app.get("/api/charts", (req, res) => {
  try {
    const country = (req.query.country || 'all').toLowerCase();
    let list = TOP_DESI_ARTISTS;
    if (country === 'india') {
      list = TOP_DESI_ARTISTS.filter(a => a.country === 'india');
    } else if (country === 'pakistan') {
      list = TOP_DESI_ARTISTS.filter(a => a.country === 'pakistan');
    } else if (country === 'bhojpuri') {
      list = TOP_DESI_ARTISTS.filter(a => /bhojpuri/i.test(a.tag || ''));
    } else if (country === 'bengali') {
      list = TOP_DESI_ARTISTS.filter(a => /bengali/i.test(a.tag || '') || /arijit singh|shreya ghoshal|kumar sanu/i.test(a.name || ''));
    }
    setEdgeCache(res, 1800, 3600, 300);
    res.json({
      success: true,
      artists: {
        artist: list
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Live Top 25 Songs Charts (iTunes India/Global RSS + JioSaavn Regional Top Charts, 15-min cache)
const chartsSongsCache = new Map();
app.get("/api/charts/songs", async (req, res) => {
  try {
    const region = (req.query.region || 'india').toLowerCase();
    const forceRefresh = req.query.refresh === '1';
    const now = Date.now();
    const cached = chartsSongsCache.get(region);
    if (!forceRefresh && cached && cached.expiresAt > now) {
      setEdgeCache(res, 600, 1800, 120);
      return res.json({ success: true, region, songs: cached.songs, updatedAt: cached.updatedAt });
    }

    let songs = [];
    const fetchSaavnChartList = async (listid, limit = 25) => {
      try {
        const url = `https://www.jiosaavn.com/api.php?__call=playlist.getDetails&listid=${encodeURIComponent(listid)}&_format=json&_marker=0&ctx=web6dot0`;
        const r = await fetchWithTimeout(url, { headers: SAAVN_HEADERS }, 5000);
        const d = await r.json();
        const raw = d.songs || d.list || [];
        cacheSaavnRawSongs(raw);
        return raw.slice(0, limit).map((s, idx) => ({
          id: s.id || '',
          rank: idx + 1,
          name: decodeHtml(s.title || s.song || ''),
          artist: decodeHtml(s.singers || s.primary_artists || s.music || 'Unknown Artist'),
          album: decodeHtml(s.album || ''),
          year: s.year || '',
          image: toHdImage(s.image)
        })).filter(s => s.name);
      } catch (e) {
        return [];
      }
    };

    if (region === 'india' || region === 'global') {
      const store = region === 'global' ? 'us' : 'in';
      try {
        const rssUrl = `https://itunes.apple.com/${store}/rss/topsongs/limit=25/json`;
        const r = await fetchWithTimeout(rssUrl, {}, 5000);
        const d = await r.json();
        const entries = d?.feed?.entry || [];
        songs = entries.map((e, idx) => {
          const imgs = Array.isArray(e['im:image']) ? e['im:image'] : [];
          const bestImg = imgs[imgs.length - 1]?.label || '';
          return {
            id: e.id?.attributes?.['im:id'] || '',
            rank: idx + 1,
            name: e['im:name']?.label || '',
            artist: e['im:artist']?.label || 'Unknown Artist',
            album: e['im:collection']?.['im:name']?.label || '',
            year: (e['im:releaseDate']?.label || '').slice(0, 4),
            image: bestImg ? bestImg.replace(/\/\d+x\d+bb\./, '/600x600bb.') : ''
          };
        }).filter(s => s.name);
      } catch (e) {}

      if (songs.length === 0) {
        songs = await fetchSaavnChartList(region === 'global' ? '47599074' : '1134543272', 25);
      }
    } else if (region === 'bhojpuri') {
      songs = await fetchSaavnChartList('1134768973', 25);
    } else if (region === 'bengali') {
      const liveBengali = await fetchSaavnChartList('216324105', 25);
      const seenBn = new Set();
      const mergedBn = [
        ...fallbackBengaliSongs.map((s) => ({
          id: s.id,
          name: s.title,
          artist: s.artist,
          album: 'Bengali Hits',
          year: '',
          image: s.image,
        })),
        ...liveBengali,
      ].filter((s) => {
        const k = (s.name || '').toLowerCase().trim();
        if (!k || seenBn.has(k)) return false;
        seenBn.add(k);
        return true;
      });
      songs = mergedBn.slice(0, 25).map((s, idx) => ({ ...s, rank: idx + 1 }));
    } else if (region === 'punjabi') {
      songs = await fetchSaavnChartList('3958470', 25);
    } else if (region === 'reels') {
      const liveReels = await fetchSaavnChartList('1269241159', 25);
      let reelsList = liveReels;
      if (reelsList.length === 0) {
        try {
          const sRes = await fetchWithTimeout(
            'https://www.jiosaavn.com/api.php?__call=search.getPlaylistResults&q=Trending+On+Reels&_format=json&_marker=0&n=3&p=1&ctx=web6dot0',
            { headers: SAAVN_HEADERS },
            5000
          );
          const sData = await sRes.json();
          const freshId = sData?.results?.[0]?.listid;
          if (freshId) reelsList = await fetchSaavnChartList(freshId, 25);
        } catch (e) {}
      }
      if (reelsList.length === 0) {
        reelsList = await fetchSaavnChartList('1297282877', 25);
      }
      const seenReels = new Set();
      const liveTop = reelsList.filter((s) => {
        const k = (s.name || '').toLowerCase().trim();
        if (!k || seenReels.has(k)) return false;
        seenReels.add(k);
        return true;
      });
      const extraBoost = curatedReelsBoostSongs
        .map((s) => ({
          id: s.id,
          name: s.title,
          artist: s.artist,
          album: 'Instagram Trending',
          year: '',
          image: s.image,
        }))
        .filter((s) => {
          const k = (s.name || '').toLowerCase().trim();
          if (!k || seenReels.has(k)) return false;
          seenReels.add(k);
          return true;
        });
      const mergedReels = [...liveTop.slice(0, 25 - extraBoost.length), ...extraBoost];
      songs = mergedReels.slice(0, 25).map((s, idx) => ({ ...s, rank: idx + 1 }));
    } else if (region === 'ost') {
      songs = curatedOstSongs.map((s, idx) => ({
        id: s.id,
        rank: idx + 1,
        name: s.title,
        artist: s.artist,
        album: s.album || '',
        year: '',
        image: s.image
      }));
    } else {
      songs = await fetchSaavnChartList('1134543272', 25);
    }

    if (songs.length > 0) {
      chartsSongsCache.set(region, { songs, updatedAt: now, expiresAt: now + 15 * 60 * 1000 });
    }
    if (forceRefresh) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    } else if (songs.length > 0) {
      setEdgeCache(res, 600, 1800, 120);
    }
    res.json({ success: true, region, songs, updatedAt: now });
  } catch (err) {
    console.error("Charts songs error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Live 24/7 Radio Stations (Radio Browser Open API + curated HTTPS fallback, 30-min cache)
let radioStationsCache = { stations: [], expiresAt: 0 };
const FALLBACK_RADIO_STATIONS = [
  { id: "rb_bolly_purane", name: "Bollywood Gaane Purane", streamUrl: "https://stream.zeno.fm/6n6ewddtad0uv", codec: "MP3", tags: "Bollywood • Classic Hindi", image: "https://c.saavncdn.com/editorial/90sRomanceHindi_20260302042658_500x500.jpg" },
  { id: "rb_goldy_evergreen", name: "Goldy Evergreen FM", streamUrl: "https://stream.zeno.fm/n2fd0edh9k8uv", codec: "AAC", tags: "Evergreen • Retro Hits", image: "https://c.saavncdn.com/editorial/DecadeOfHeroes1980s_20240826084735_500x500.jpg" },
  { id: "rb_hindi_gold", name: "Hindi Gold Radio", streamUrl: "https://azuracast.vibesounds.in:8010/radio.mp3", codec: "MP3", tags: "Hindi • Melodies 24/7", image: "https://c.saavncdn.com/editorial/RomanticHits2026Hindi_20260707083404_500x500.jpg" },
  { id: "rb_bolly_2010s", name: "Bollywood 2010s Hits", streamUrl: "https://drive.uber.radio/uber/bollywood2010s/icecast.audio", codec: "MP3", tags: "2010s • Modern Bollywood", image: "https://c.saavncdn.com/editorial/NowTrending_20260423085344_500x500.jpg" },
  { id: "rb_goldy_mukesh", name: "Goldy Mukesh Classics", streamUrl: "https://stream.zeno.fm/t39watus1p8uv", codec: "AAC", tags: "Golden Era • Acoustic", image: "https://c.saavncdn.com/editorial/charts_Hindi1990s_136920_20240408061858_500x500.jpg" },
  { id: "rb_goldy_cool", name: "Desi Chill & Cool FM", streamUrl: "https://stream.zeno.fm/3k1fb86tfm8uv", codec: "AAC", tags: "Lo-Fi • Chill Vibes", image: "https://c.saavncdn.com/editorial/ChillMaaro-LoFiMix_20260403095103_500x500.jpg" }
];

app.get("/api/radio/stations", async (req, res) => {
  try {
    const now = Date.now();
    if (radioStationsCache.expiresAt > now && radioStationsCache.stations.length > 0) {
      setEdgeCache(res, 900, 1800, 120);
      return res.json({ success: true, stations: radioStationsCache.stations });
    }

    let stations = [];
    try {
      const apiUrl = "https://de1.api.radio-browser.info/json/stations/search?countrycode=IN&limit=30&hidebroken=true&order=votes&reverse=true";
      const r = await fetchWithTimeout(apiUrl, { headers: { "User-Agent": "MelodySphere/1.0" } }, 4500);
      const data = await r.json();
      if (Array.isArray(data)) {
        const seen = new Set();
        const coverPool = FALLBACK_RADIO_STATIONS.map((f) => f.image);
        for (const st of data) {
          const url = (st.url_resolved || st.url || "").trim();
          const name = (st.name || "").trim();
          if (!url.startsWith("https://") || !name || url.endsWith(".m3u8")) continue;
          const key = name.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          stations.push({
            id: st.stationuuid || `rb_${stations.length}`,
            name,
            streamUrl: url,
            codec: (st.codec || "MP3").toUpperCase(),
            tags: st.tags ? st.tags.split(",").slice(0, 3).map((t) => t.trim()).filter(Boolean).join(" • ") : "Indian Live Radio",
            image: (st.favicon && st.favicon.startsWith("https://")) ? st.favicon : coverPool[stations.length % coverPool.length]
          });
          if (stations.length >= 8) break;
        }
      }
    } catch (e) {
      console.warn("Radio Browser fetch error:", e.message);
    }

    if (stations.length < 4) {
      stations = FALLBACK_RADIO_STATIONS;
    }
    radioStationsCache = { stations, expiresAt: now + 30 * 60 * 1000 };
    setEdgeCache(res, 900, 1800, 120);
    res.json({ success: true, stations });
  } catch (err) {
    res.json({ success: true, stations: FALLBACK_RADIO_STATIONS });
  }
});

// YouTube Search Proxy (prefers official audio/OST tracks over episodes/trailers, returns backup IDs)
async function resolveFastYouTubeCandidates(query, limit = 4) {
  const cleanQ = (query || "").trim().toLowerCase();
  if (!cleanQ) return { videoId: null, alternateIds: [] };
  const cached = ytResolveCache.get(cleanQ);
  if (cached && cached.expiresAt > Date.now()) {
    return { videoId: cached.videoId, alternateIds: cached.alternateIds || [] };
  }
  const tracks = await searchYouTubeTracks(query, limit);
  const ids = tracks
    .map((t) => (t?.id ? String(t.id).replace(/^yt_/, '') : ''))
    .filter(Boolean);
  const videoId = ids[0] || null;
  const alternateIds = ids.slice(1);
  if (videoId) {
    setBoundedCache(ytResolveCache, cleanQ, { videoId, alternateIds, expiresAt: Date.now() + 30 * 60 * 1000 }, 500);
  }
  return { videoId, alternateIds };
}

async function resolveFastYouTubeVideoId(query) {
  const res = await resolveFastYouTubeCandidates(query, 4);
  return res.videoId;
}

app.get("/api/yt/search", async (req, res) => {
  try {
    const query = (req.query.q || "").trim();
    if (!query) return res.status(400).json({ error: "Missing query" });
    const { videoId, alternateIds } = await resolveFastYouTubeCandidates(query, 4);
    if (videoId) {
      res.json({ success: true, videoId, alternateIds, url: `https://www.youtube.com/watch?v=${videoId}` });
    } else {
      res.json({ success: false, error: "No video found" });
    }
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// JioSaavn Search and Direct Ad-Free Audio Stream Routes
app.get("/api/saavn/search", async (req, res) => {
  try {
    const rawQuery = (req.query.q || "").trim();
    const requestedId = (req.query.id || "").trim();
    const requestedTitle = (req.query.title || "").trim();
    const requestedArtist = (req.query.artist || "").trim();
    if (!rawQuery && !requestedId) return res.status(400).json({ error: "Missing query or id" });

    const now = Date.now();
    const normKey = `${requestedTitle || rawQuery}::${requestedArtist}`.toLowerCase().trim();
    const idCacheKey = requestedId && !requestedId.startsWith('yt_') ? `id:${requestedId}` : '';

    // 0. Instant in-memory stream URL cache hit (0ms)
    for (const k of [idCacheKey, `q:${normKey}`]) {
      if (!k) continue;
      const hit = saavnResolvedCache.get(k);
      if (hit && hit.expiresAt > now) {
        return res.json(hit.payload);
      }
    }

    // 0.5 Instant curated YouTube fallback for OSTs with known verified embeddable IDs (0ms even on cold serverless)
    if (requestedId) {
      const curatedOstHit = curatedOstSongs.find((o) => o.id === requestedId && o.youtubeId);
      if (curatedOstHit) {
        return res.json({
          success: false,
          fallback: "youtube",
          youtubeId: curatedOstHit.youtubeId,
          alternateYoutubeIds: curatedOstHit.alternateYoutubeIds || [],
          error: "Curated YouTube OST stream"
        });
      }
    }

    let song = null;

    // 1. Check pre-cached raw song metadata from Explore / Charts / Search / Playlists (skips JioSaavn search completely)
    if (requestedId && !/^\d{7,}$/.test(requestedId) && !requestedId.startsWith('yt_')) {
      song = getCachedSaavnRawSong(requestedId);
    }

    // 2. Exact track lookup by JioSaavn song ID when not yet in meta cache
    if (!song && requestedId && !/^\d{7,}$/.test(requestedId) && !requestedId.startsWith('yt_')) {
      try {
        const detailUrl = `https://www.jiosaavn.com/api.php?__call=song.getDetails&_format=json&_marker=0&cc=in&pids=${encodeURIComponent(requestedId)}`;
        const detailRes = await fetchWithTimeout(detailUrl, { headers: SAAVN_HEADERS }, 2800);
        const detailData = await detailRes.json();
        const candidate = detailData?.[requestedId] || detailData?.songs?.[0];
        if (candidate && (candidate.encrypted_media_url || candidate.more_info?.encrypted_media_url)) {
          cacheSaavnRawSongs([candidate]);
          song = candidate;
        }
      } catch (e) {}
    }

    // 3. Fast parallel single-wave search + strict title & artist gate (eliminates multi-wave waterfall lag)
    if (!song && rawQuery && !requestedId.startsWith('yt_')) {
      const rawArtistWords = fuzzyTrackKey(requestedArtist)
        .split(' ')
        .filter((w) => w.length >= 2 && !['feat', 'featuring', 'with', 'and', 'unknown', 'various', 'artist', 'youtube', 'audio'].includes(w));
      const longArtistWords = rawArtistWords.filter((w) => w.length >= 4);
      const artistWords = longArtistWords.length > 0 ? longArtistWords : rawArtistWords;

      const reqTitleNorm = normTrackTitle(requestedTitle);
      const reqTitleWords = fuzzyTrackKey(requestedTitle).split(' ').filter((w) => w.length >= 3);

      const pickRelevantSong = (items, requireArtist = true) => {
        const ranked = rankSaavnTracks(items, rawQuery);
        const relevant = ranked.filter((s) => {
          const sTitle = decodeHtml(s.song || s.title || '');
          const singers = decodeHtml(s.singers || s.primary_artists || s.music || '');
          const album = decodeHtml(s.album || '');
          const titleOk = isTrackRelevant(sTitle, album, singers, requestedTitle || rawQuery);
          if (!titleOk) return false;

          if (reqTitleWords.length >= 2) {
            const candTitleKey = fuzzyTrackKey(`${sTitle} ${album}`);
            const matchedTitleWords = reqTitleWords.filter((tw) => candTitleKey.includes(tw)).length;
            if (matchedTitleWords < 2 && !candTitleKey.includes(fuzzyTrackKey(reqTitleNorm))) return false;
          }

          if (requireArtist && artistWords.length > 0) {
            const saavnArtistKey = fuzzyTrackKey(singers);
            const artistMatched = artistWords.some((aw) => saavnArtistKey.includes(aw));
            if (!artistMatched) return false;
          } else if (!requireArtist) {
            // Relaxed title-only rescue: still skip karaoke/instrumental/ringtone unless user asked for it
            if (/\b(karaoke|instrumental|ringtone|8d audio|bgm)\b/i.test(sTitle) && !/\b(karaoke|instrumental|ringtone|8d|bgm)\b/i.test(rawQuery)) {
              return false;
            }
          }
          return true;
        });
        const playable = relevant.filter(s => !!(s.encrypted_media_url || (s.more_info && s.more_info.encrypted_media_url)));
        return playable[0] || relevant[0] || null;
      };

      const cleanTitle = (requestedTitle || rawQuery)
        .replace(/\(.*?\)/g, '')
        .replace(/\[.*?\]/g, '')
        .replace(/['"]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      const firstArtist = requestedArtist.split(',')[0].split('&')[0].trim();
      const cleanQuery = `${cleanTitle} ${firstArtist}`.trim();
      const waveQueries = [rawQuery];
      if (cleanQuery && cleanQuery.toLowerCase() !== rawQuery.toLowerCase()) {
        waveQueries.push(cleanQuery);
      }

      const waveBatches = await Promise.all(waveQueries.map((q) => fetchSaavnRawTracks(q, 10)));
      const mergedMap = new Map();
      for (const batch of waveBatches) {
        for (const s of batch) {
          if (s?.id && !mergedMap.has(s.id)) mergedMap.set(s.id, s);
        }
      }
      song = pickRelevantSong(Array.from(mergedMap.values()));

      // Secondary title-only rescue (require strict artist match for curated Drama OSTs so covers don't hijack originals)
      const isCuratedOstRequest = requestedId && curatedOstSongs.some((o) => o.id === requestedId);
      if (!song && cleanTitle) {
        const rescue = cleanTitle.toLowerCase() !== cleanQuery.toLowerCase()
          ? await fetchSaavnRawTracks(cleanTitle, 10)
          : Array.from(mergedMap.values());
        song = pickRelevantSong(rescue, true) || (isCuratedOstRequest ? null : pickRelevantSong(rescue, false));
      }
    }

    const encUrl = song ? (song.encrypted_media_url || song.more_info?.encrypted_media_url) : null;

    if (!song || !encUrl) {
      // Resolve YouTube fallback inline with backup IDs and cache for 12h
      const ytRes = rawQuery ? await resolveFastYouTubeCandidates(rawQuery, 4) : { videoId: null, alternateIds: [] };
      const ytId = ytRes.videoId;
      const ytPayload = {
        success: false,
        fallback: "youtube",
        youtubeId: ytId || null,
        alternateYoutubeIds: ytRes.alternateIds || [],
        error: song ? "Audio stream not found" : "Song not found on JioSaavn"
      };
      if (ytId) {
        const ytCacheExp = Date.now() + 12 * 60 * 60 * 1000;
        if (idCacheKey) setBoundedCache(saavnResolvedCache, idCacheKey, { payload: ytPayload, expiresAt: ytCacheExp }, 1000);
        if (normKey) setBoundedCache(saavnResolvedCache, `q:${normKey}`, { payload: ytPayload, expiresAt: ytCacheExp }, 1000);
      }
      return res.json(ytPayload);
    }

    // Generate Auth Token for direct 320kbps CDN URL
    const tokenUrl = `https://www.jiosaavn.com/api.php?__call=song.generateAuthToken&url=${encodeURIComponent(encUrl)}&bitrate=320&api_version=4&_format=json&ctx=web6dot0&_marker=0`;
    const tokenRes = await fetchWithTimeout(tokenUrl, { headers: SAAVN_HEADERS }, 3500);
    const tokenData = await tokenRes.json();

    if (!tokenData.auth_url) {
      const ytRes = rawQuery ? await resolveFastYouTubeCandidates(rawQuery, 4) : { videoId: null, alternateIds: [] };
      return res.json({
        success: false,
        fallback: "youtube",
        youtubeId: ytRes.videoId || null,
        alternateYoutubeIds: ytRes.alternateIds || [],
        error: "Failed to generate stream URL"
      });
    }

    // High resolution album/track artwork
    let hdImage = song.image ? song.image.replace("150x150", "500x500").replace("50x50", "500x500") : null;

    const payload = {
      success: true,
      id: song.id,
      has_lyrics: song.has_lyrics === 'true',
      title: decodeHtml(song.song || song.title),
      artist: decodeHtml(song.primary_artists || song.singers || song.music),
      image: hdImage,
      duration: song.duration,
      streamUrl: `/api/saavn/stream?url=${encodeURIComponent(tokenData.auth_url)}`
    };

    const cacheExp = Date.now() + 12 * 60 * 1000;
    if (song.id) setBoundedCache(saavnResolvedCache, `id:${song.id}`, { payload, expiresAt: cacheExp }, 1000);
    if (idCacheKey) setBoundedCache(saavnResolvedCache, idCacheKey, { payload, expiresAt: cacheExp }, 1000);
    if (normKey) setBoundedCache(saavnResolvedCache, `q:${normKey}`, { payload, expiresAt: cacheExp }, 1000);

    res.json(payload);
  } catch (err) {
    console.error("JioSaavn Search Error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Background pre-warm YouTube fallback IDs for curated Drama OSTs so first play is instant
async function warmOstYoutubeCache() {
  try {
    if (!Array.isArray(curatedOstSongs) || curatedOstSongs.length === 0) return;
    const now = Date.now();
    const ytCacheExp = now + 12 * 60 * 60 * 1000;
    for (let i = 0; i < curatedOstSongs.length; i += 3) {
      const batch = curatedOstSongs.slice(i, i + 3);
      await Promise.all(batch.map(async (ost) => {
        const idKey = ost.id ? `id:${ost.id}` : '';
        const normKey = `q:${ost.title}::${ost.artist || ''}`.toLowerCase().trim();
        if ((idKey && saavnResolvedCache.get(idKey)?.expiresAt > now) || saavnResolvedCache.get(normKey)?.expiresAt > now) {
          return;
        }
        const ytRes = await resolveFastYouTubeCandidates(`${ost.title} ${ost.artist || ''}`.trim(), 4);
        if (ytRes.videoId) {
          const ytPayload = {
            success: false,
            fallback: "youtube",
            youtubeId: ytRes.videoId,
            alternateYoutubeIds: ytRes.alternateIds || [],
            error: "Song not found on JioSaavn"
          };
          if (idKey) setBoundedCache(saavnResolvedCache, idKey, { payload: ytPayload, expiresAt: ytCacheExp }, 1000);
          setBoundedCache(saavnResolvedCache, normKey, { payload: ytPayload, expiresAt: ytCacheExp }, 1000);
        }
      }));
    }
  } catch (e) {}
}
setTimeout(warmOstYoutubeCache, 2500);

// Multi-Source Lyrics Route (JioSaavn + LRCLIB Synced/Plain + Lyrics.ovh)
app.get(["/api/saavn/lyrics", "/api/lyrics"], async (req, res) => {
  try {
    let songId = req.query.id;
    const track = req.query.track || req.query.title || "";
    const artist = req.query.artist || "";

    // Auto-resolve songId from JioSaavn search if not provided
    if (!songId && track) {
      try {
        const q = `${track} ${artist}`.trim();
        const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&cc=in&includeMetaTags=1&p=1&n=2&q=${encodeURIComponent(q)}`;
        const sRes = await fetch(searchUrl, { headers: SAAVN_HEADERS });
        const sData = await sRes.json();
        if (sData?.results?.[0]?.id) {
          songId = sData.results[0].id;
        }
      } catch (searchErr) {
        console.warn("Auto-resolve songId error for lyrics:", searchErr.message);
      }
    }

    const fetchSaavnLyrics = async () => {
      if (!songId) return null;
      try {
        const lyricsUrl = `https://www.jiosaavn.com/api.php?__call=lyrics.getLyrics&_format=json&lyrics_id=${encodeURIComponent(songId)}&ctx=web6dot0&api_version=4`;
        const response = await fetch(lyricsUrl, { headers: SAAVN_HEADERS });
        const data = await response.json();
        if (data && data.lyrics && data.lyrics.trim().length > 10) {
          return { source: 'JioSaavn', lyrics: data.lyrics, snippet: data.snippet || "" };
        }
      } catch (err) {
        console.log("JioSaavn lyrics fetch error:", err.message);
      }
      return null;
    };

    const fetchLrclibLyrics = async () => {
      if (!track) return null;
      try {
        const cleanTrack = track
          .replace(/\(.*?\)/g, "")
          .replace(/\[.*?\]/g, "")
          .replace(/['"]/g, "")
          .trim();
        const cleanArtist = artist
          .split(",")[0]
          .split("&")[0]
          .split("feat")[0]
          .replace(/\(.*?\)/g, "")
          .trim();

        const formatLrcObj = (obj) => {
          if (!obj) return null;
          const syncedLyrics =
            obj.syncedLyrics && obj.syncedLyrics.trim().length > 10 ? obj.syncedLyrics.trim() : null;
          let plain = obj.plainLyrics;
          if (!plain && syncedLyrics) {
            plain = syncedLyrics.replace(/\[\d+:\d+(?:\.\d+)?\]\s*/g, "");
          }
          if (plain && plain.trim().length > 10) {
            return { source: "LRCLIB", lyrics: plain.replace(/\n/g, "<br>"), syncedLyrics };
          }
          return null;
        };

        const fetchLrcJson = async (url) => {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 3500);
          try {
            const r = await fetch(url, {
              signal: controller.signal,
              headers: { "User-Agent": "MelodySphere/1.0" }
            });
            if (!r.ok) return null;
            return await r.json();
          } finally {
            clearTimeout(timeout);
          }
        };

        // 1. Direct lookup (accept immediately if it has readable Latin synced lyrics)
        let lrcUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTrack)}`;
        if (cleanArtist) lrcUrl += `&artist_name=${encodeURIComponent(cleanArtist)}`;
        const directRes = formatLrcObj(await fetchLrcJson(lrcUrl));
        const hasLatin = (str) => /[a-zA-Z]{4,}/.test(String(str || "").replace(/\[\d+:\d+(?:\.\d+)?\]/g, ""));
        if (directRes && directRes.syncedLyrics && hasLatin(directRes.syncedLyrics)) {
          return directRes;
        }

        // 2. Search LRCLIB broadly when /api/get missed or lacked Latin synced lyrics
        const searchTerms = [
          cleanArtist ? `${cleanTrack} ${cleanArtist}` : cleanTrack,
          cleanTrack
        ].filter((q, i, arr) => q && arr.indexOf(q) === i);

        const reqTrackKey = fuzzyTrackKey(cleanTrack);
        for (const qTerm of searchTerms) {
          const list = await fetchLrcJson(`https://lrclib.net/api/search?q=${encodeURIComponent(qTerm)}`);
          if (!Array.isArray(list) || list.length === 0) continue;

          const matching = list.filter((item) => {
            const itemKey = fuzzyTrackKey(item?.trackName || "");
            return (
              itemKey &&
              reqTrackKey &&
              (itemKey === reqTrackKey || itemKey.includes(reqTrackKey) || reqTrackKey.includes(itemKey))
            );
          });
          const pool = matching.length > 0 ? matching : list;
          const latinSynced = pool.find((item) => item?.syncedLyrics && item.syncedLyrics.trim().length > 10 && hasLatin(item.syncedLyrics));
          if (latinSynced) {
            return formatLrcObj(latinSynced);
          }
          // Prefer readable Roman/English plain lyrics (frontend Smart Auto-Sync animates & seeks it cleanly) over non-Latin script
          if (directRes && hasLatin(directRes.lyrics)) {
            return { ...directRes, syncedLyrics: null };
          }
          const latinPlain = pool.find((item) => item?.plainLyrics && item.plainLyrics.trim().length > 10 && hasLatin(item.plainLyrics));
          if (latinPlain) {
            return { ...formatLrcObj(latinPlain), syncedLyrics: null };
          }
          const anySynced = pool.find((item) => item?.syncedLyrics && item.syncedLyrics.trim().length > 10);
          if (anySynced) return formatLrcObj(anySynced);
        }

        return directRes;
      } catch (err) {
        console.log("LRCLIB lyrics fetch error:", err.message);
      }
      return null;
    };

    const [saavnResult, lrcResult] = await Promise.all([fetchSaavnLyrics(), fetchLrclibLyrics()]);

    if (lrcResult && lrcResult.syncedLyrics) {
      setEdgeCache(res, 3600, 86400, 300);
      return res.json({
        success: true,
        source: lrcResult.source,
        lyrics: saavnResult ? saavnResult.lyrics : lrcResult.lyrics,
        syncedLyrics: lrcResult.syncedLyrics,
        snippet: saavnResult?.snippet || ""
      });
    }

    if (saavnResult) {
      setEdgeCache(res, 3600, 86400, 300);
      return res.json({ success: true, ...saavnResult, syncedLyrics: null });
    }

    if (lrcResult) {
      setEdgeCache(res, 3600, 86400, 300);
      return res.json({ success: true, ...lrcResult });
    }

    // Source 3: Lyrics.ovh Fallback
    if (track && artist) {
      try {
        const cleanTrack = track.replace(/\(.*?\)/g, "").replace(/\[.*?\]/g, "").trim();
        const cleanArtist = artist.split(",")[0].trim();
        const ovhUrl = `https://api.lyrics.ovh/v1/${encodeURIComponent(cleanArtist)}/${encodeURIComponent(cleanTrack)}`;
        const ovhRes = await fetch(ovhUrl);
        if (ovhRes.ok) {
          const ovhData = await ovhRes.json();
          if (ovhData && ovhData.lyrics && ovhData.lyrics.trim().length > 10) {
            setEdgeCache(res, 3600, 86400, 300);
            return res.json({ success: true, source: 'Lyrics.ovh', lyrics: ovhData.lyrics.replace(/\n/g, '<br>'), syncedLyrics: null });
          }
        }
      } catch (err) {}
    }

    res.json({ success: false, error: "Lyrics not available for this song" });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Song Radio / Similar Tracks Route
app.get("/api/saavn/radio", async (req, res) => {
  try {
    const songId = (req.query.id || "").trim();
    const track = (req.query.track || req.query.title || "").trim();
    const artist = (req.query.artist || "").trim();
    if (!songId && !track && !artist) {
      return res.status(400).json({ success: false, error: "Track or artist required" });
    }

    let candidates = [];

    // 1. Try JioSaavn official song recommendations if we have a songId
    if (songId) {
      try {
        const recoUrl = `https://www.jiosaavn.com/api.php?__call=reco.getreco&pid=${encodeURIComponent(songId)}&language=hindi&_format=json&_marker=0&api_version=4&ctx=web6dot0`;
        const rRes = await fetch(recoUrl, { headers: SAAVN_HEADERS });
        const rData = await rRes.json();
        if (Array.isArray(rData)) {
          candidates = candidates.concat(rData);
        }
      } catch (e) {}
    }

    // 2. Also fetch artist's top tracks / related tracks on JioSaavn to ensure rich 15-song radio mix
    const primaryArtist = artist.split(",")[0].split("&")[0].trim();
    const searchQuery = primaryArtist || track;
    if (candidates.length < 10 && searchQuery) {
      try {
        const qUrl = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&cc=in&includeMetaTags=1&p=1&n=30&q=${encodeURIComponent(searchQuery)}`;
        const sRes = await fetch(qUrl, { headers: SAAVN_HEADERS });
        const sData = await sRes.json();
        if (Array.isArray(sData?.results)) {
          candidates = candidates.concat(sData.results);
        }
        if (candidates.length <= 20) {
          const qUrl2 = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&cc=in&includeMetaTags=1&p=2&n=20&q=${encodeURIComponent(searchQuery)}`;
          const sRes2 = await fetch(qUrl2, { headers: SAAVN_HEADERS });
          const sData2 = await sRes2.json();
          if (Array.isArray(sData2?.results)) {
            candidates = candidates.concat(sData2.results);
          }
        }
      } catch (e) {}
    }

    cacheSaavnRawSongs(candidates);
    const seen = new Set();
    const seedLower = track.replace(/\(.*?\)/g, "").trim().toLowerCase();
    const tracks = [];

    for (const s of candidates) {
      const tTitle = decodeHtml(s.title || s.song || "").trim();
      const tArtist = decodeHtml(
        s.more_info?.artistMap?.primary_artists?.map((a) => a.name).filter(Boolean).join(", ") ||
        s.singers ||
        s.primary_artists ||
        s.music ||
        primaryArtist ||
        "Unknown Artist"
      ).trim();
      const key = tTitle.replace(/\(.*?\)/g, "").trim().toLowerCase();
      if (!tTitle || !key || key === seedLower || seen.has(key)) continue;
      seen.add(key);
      tracks.push({
        id: s.id || "",
        track: tTitle,
        artist: tArtist,
        image: toHdImage(s.image) || "",
        duration: s.more_info?.duration || s.duration || ""
      });
      if (tracks.length >= 15) break;
    }

    // 3. Supplement via iTunes Search for Pakistani OSTs / Indie artists absent on JioSaavn
    if (tracks.length < 5 && searchQuery) {
      try {
        const itRes = await fetchWithTimeout(
          `https://itunes.apple.com/search?term=${encodeURIComponent(searchQuery)}&entity=song&limit=15`,
          {},
          4000
        );
        const itData = await itRes.json();
        const itList = Array.isArray(itData?.results) ? itData.results : [];
        for (const t of itList) {
          const tTitle = (t.trackName || "").trim();
          const tArtist = (t.artistName || primaryArtist || "Unknown Artist").trim();
          const key = tTitle.replace(/\(.*?\)/g, "").trim().toLowerCase();
          if (!tTitle || !key || key === seedLower || seen.has(key)) continue;
          seen.add(key);
          tracks.push({
            id: String(t.trackId || ""),
            track: tTitle,
            artist: tArtist,
            image: t.artworkUrl100 ? t.artworkUrl100.replace("100x100", "600x600") : "",
            duration: t.trackTimeMillis ? String(Math.round(t.trackTimeMillis / 1000)) : ""
          });
          if (tracks.length >= 15) break;
        }
      } catch (e) {}
    }

    res.json({ success: true, tracks });
  } catch (err) {
    console.error("Radio route error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Stream audio proxy with Range header support and SSRF allowlist
app.get("/api/saavn/stream", async (req, res) => {
  try {
    const rawUrl = req.query.url;
    if (!rawUrl) return res.status(400).send("Missing URL");
    if (!isAllowedMediaUrl(rawUrl)) {
      return res.status(403).send("Forbidden stream URL");
    }

    const headers = {
      ...SAAVN_HEADERS,
      "Referer": "https://www.jiosaavn.com/"
    };

    if (req.headers.range) {
      headers["Range"] = req.headers.range;
    }

    const audioRes = await fetch(rawUrl, { headers });
    if (!audioRes.ok || !audioRes.body) {
      return res.status(audioRes.status || 502).send("Failed to fetch upstream audio stream");
    }

    res.status(audioRes.status);
    for (const [key, value] of audioRes.headers.entries()) {
      if (['content-type', 'content-length', 'content-range', 'accept-ranges'].includes(key.toLowerCase())) {
        res.setHeader(key, value);
      }
    }
    res.setHeader("Cache-Control", "private, max-age=600");

    const { Readable } = require("stream");
    const nodeStream = Readable.fromWeb(audioRes.body);
    nodeStream.on("error", (streamErr) => {
      console.error("Stream pipe error:", streamErr.message);
      if (!res.headersSent) res.status(500).end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    console.error("Stream Proxy Error:", err.message);
    if (!res.headersSent) res.status(500).send("Error streaming audio");
  }
});

// Direct MP3 Audio Download Proxy
app.get(["/api/saavn/download", "/api/download"], async (req, res) => {
  try {
    const rawUrl = req.query.url;
    const title = (req.query.title || req.query.track || "Song").trim();
    const artist = (req.query.artist || "").trim();

    console.log(`📥 Download request for: "${title}" by "${artist}"`);

    let cdnUrl = null;

    // 1. If direct url or /api/saavn/stream?url=... was passed
    if (rawUrl) {
      if (rawUrl.includes("url=")) {
        const parts = rawUrl.split("url=");
        cdnUrl = decodeURIComponent(parts[1]);
      } else if (rawUrl.startsWith("http")) {
        cdnUrl = rawUrl;
      }
      if (cdnUrl && !isAllowedMediaUrl(cdnUrl)) {
        return res.status(403).send("Forbidden download URL");
      }
    }

    // 2. If no CDN url yet, search JioSaavn to obtain direct 320kbps token url
    if (!cdnUrl) {
      const q = `${title} ${artist}`.trim();
      const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&cc=in&includeMetaTags=1&p=1&n=5&q=${encodeURIComponent(q)}`;
      const searchRes = await fetch(searchUrl, { headers: SAAVN_HEADERS });
      const searchData = await searchRes.json();
      if (searchData && searchData.results && searchData.results.length > 0) {
        const playable = searchData.results.find(s => !!(s.encrypted_media_url || (s.more_info && s.more_info.encrypted_media_url))) || searchData.results[0];
        const encUrl = playable.encrypted_media_url || (playable.more_info && playable.more_info.encrypted_media_url);
        if (encUrl) {
          const tokenUrl = `https://www.jiosaavn.com/api.php?__call=song.generateAuthToken&url=${encodeURIComponent(encUrl)}&bitrate=320&api_version=4&_format=json&ctx=web6dot0&_marker=0`;
          const tokenRes = await fetch(tokenUrl, { headers: SAAVN_HEADERS });
          const tokenData = await tokenRes.json();
          if (tokenData && tokenData.auth_url) {
            cdnUrl = tokenData.auth_url;
          }
        }
      }
    }

    if (!cdnUrl || !isAllowedMediaUrl(cdnUrl)) {
      return res.status(404).send("Audio stream not found for download");
    }

    const headers = {
      ...SAAVN_HEADERS,
      "Referer": "https://www.jiosaavn.com/"
    };

    const audioRes = await fetch(cdnUrl, { headers });
    if (!audioRes.ok || !audioRes.body) {
      return res.status(audioRes.status || 502).send("Failed to stream audio file");
    }

    const cleanTitle = title.replace(/[/\\?%*:|"<>]/g, "").replace(/\s+/g, " ");
    const cleanArtist = artist.replace(/[/\\?%*:|"<>]/g, "").replace(/\s+/g, " ");
    const filename = cleanArtist ? `${cleanTitle} - ${cleanArtist}.mp3` : `${cleanTitle}.mp3`;

    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.setHeader("Content-Type", "audio/mpeg");
    if (audioRes.headers.get("content-length")) {
      res.setHeader("Content-Length", audioRes.headers.get("content-length"));
    }

    const { Readable } = require("stream");
    const nodeStream = Readable.fromWeb(audioRes.body);
    nodeStream.on("error", (streamErr) => {
      console.error("Download pipe error:", streamErr.message);
      if (!res.headersSent) res.status(500).end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    console.error("Download route error:", err.message);
    if (!res.headersSent) res.status(500).send("Error downloading track");
  }
});

// ==========================================
// 💾 DATABASE & USER LIBRARY REST ROUTES
// ==========================================

// Public Supabase Auth configuration for frontend (never exposes SERVICE_ROLE_KEY)
app.get("/api/auth/config", (req, res) => {
  setEdgeCache(res, 600, 1800, 60);
  res.json({
    success: true,
    enabled: Boolean(SUPABASE_URL && SUPABASE_ANON_KEY),
    cloudDb: Boolean(supabaseAdmin),
    url: SUPABASE_URL && SUPABASE_ANON_KEY ? SUPABASE_URL : "",
    anonKey: SUPABASE_URL && SUPABASE_ANON_KEY ? SUPABASE_ANON_KEY : ""
  });
});

function getLocalUserData(userId) {
  const db = readDB();
  if (!db.users || typeof db.users !== 'object') db.users = {};

  if (!Object.prototype.hasOwnProperty.call(db.users, userId)) {
    db.users[userId] = {
      likedTracks: (userId === 'default_user' && Array.isArray(db.likedTracks)) ? [...db.likedTracks] : [],
      likedAlbums: (userId === 'default_user' && Array.isArray(db.likedAlbums)) ? [...db.likedAlbums] : [],
      likedPlaylists: (userId === 'default_user' && Array.isArray(db.likedPlaylists)) ? [...db.likedPlaylists] : [],
      customPlaylists: (userId === 'default_user' && Array.isArray(db.customPlaylists)) ? [...db.customPlaylists] : []
    };
    writeDB(db);
  }

  return { db, userLib: db.users[userId] };
}

async function resolveUserContext(req) {
  const authHeader = (req.headers['authorization'] || '').toString().trim();
  if (supabaseAdmin && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const { data, error } = await supabaseAdmin.auth.getUser(token);
        if (!error && data?.user?.id) {
          const u = data.user;
          return {
            userId: `sb_${u.id}`,
            authUser: {
              email: u.email || '',
              displayName: u.user_metadata?.full_name || u.user_metadata?.name || (u.email ? u.email.split('@')[0] : ''),
              avatarUrl: u.user_metadata?.avatar_url || u.user_metadata?.picture || ''
            }
          };
        }
      } catch (e) {}
    }
  }

  const rawId = (req.headers['x-user-id'] || req.query.userId || '').toString().trim();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const userId = safeId && safeId !== '__proto__' && safeId !== 'constructor' && safeId !== 'prototype'
    ? safeId
    : 'default_user';
  return { userId, authUser: null };
}

async function resolveUserId(req) {
  const ctx = await resolveUserContext(req);
  return ctx.userId;
}

async function loadUserLibrary(req) {
  const { userId, authUser } = await resolveUserContext(req);
  const userName = authUser?.displayName || (userId.startsWith('sb_') ? 'User' : 'Guest');
  const userEmail = authUser?.email || null;

  if (supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('user_libraries')
        .select('liked_tracks, liked_albums, liked_playlists, custom_playlists')
        .eq('user_id', userId)
        .maybeSingle();

      if (!error) {
        if (data) {
          return {
            userId,
            userName,
            userEmail,
            useCloud: true,
            userLib: {
              likedTracks: Array.isArray(data.liked_tracks) ? data.liked_tracks : [],
              likedAlbums: Array.isArray(data.liked_albums) ? data.liked_albums : [],
              likedPlaylists: Array.isArray(data.liked_playlists) ? data.liked_playlists : [],
              customPlaylists: Array.isArray(data.custom_playlists) ? data.custom_playlists : []
            }
          };
        }

        const emptyLib = { likedTracks: [], likedAlbums: [], likedPlaylists: [], customPlaylists: [] };
        await supabaseAdmin.from('user_libraries').upsert({
          user_id: userId,
          user_name: userName,
          user_email: userEmail,
          liked_tracks: emptyLib.likedTracks,
          liked_albums: emptyLib.likedAlbums,
          liked_playlists: emptyLib.likedPlaylists,
          custom_playlists: emptyLib.customPlaylists,
          updated_at: new Date().toISOString()
        });
        return { userId, userName, userEmail, useCloud: true, userLib: emptyLib };
      }
      console.warn('Supabase read fallback to local JSON:', error.message);
    } catch (e) {
      console.warn('Supabase load error, using local fallback:', e.message);
    }
  }

  const { db, userLib } = getLocalUserData(userId);
  return { userId, userName, userEmail, useCloud: false, db, userLib };
}

async function saveUserLibrary(ctx) {
  if (ctx.useCloud && supabaseAdmin) {
    const payload = {
      user_id: ctx.userId,
      liked_tracks: ctx.userLib.likedTracks || [],
      liked_albums: ctx.userLib.likedAlbums || [],
      liked_playlists: ctx.userLib.likedPlaylists || [],
      custom_playlists: ctx.userLib.customPlaylists || [],
      updated_at: new Date().toISOString()
    };
    if (ctx.userName) payload.user_name = ctx.userName;
    if (ctx.userEmail) payload.user_email = ctx.userEmail;
    const { error } = await supabaseAdmin.from('user_libraries').upsert(payload);
    if (!error) return true;
    console.warn('Supabase save error:', error.message);
  }
  if (ctx.db) {
    return writeDB(ctx.db);
  }
  const { db } = getLocalUserData(ctx.userId);
  db.users[ctx.userId] = ctx.userLib;
  return writeDB(db);
}

function mergeLibraryItems(cloudLib, guestLib) {
  const merged = {
    likedTracks: [...(cloudLib.likedTracks || [])],
    likedAlbums: [...(cloudLib.likedAlbums || [])],
    likedPlaylists: [...(cloudLib.likedPlaylists || [])],
    customPlaylists: [...(cloudLib.customPlaylists || [])]
  };

  for (const t of (guestLib.likedTracks || [])) {
    const iTrack = (t?.track || t?.title || '').toString().toLowerCase().trim();
    const iArtist = (t?.artist || t?.singers || '').toString().toLowerCase().trim();
    if (!iTrack) continue;
    const exists = merged.likedTracks.some(x => {
      const xt = (x?.track || x?.title || '').toString().toLowerCase().trim();
      const xa = (x?.artist || x?.singers || '').toString().toLowerCase().trim();
      return xt === iTrack && (!iArtist || !xa || xa === iArtist);
    });
    if (!exists) merged.likedTracks.push(t);
  }

  for (const a of (guestLib.likedAlbums || [])) {
    const iTitle = (a?.title || a?.name || '').toString().toLowerCase().trim();
    if (!iTitle && !a?.id) continue;
    const exists = merged.likedAlbums.some(x => (a?.id && x?.id && x.id === a.id) || (iTitle && (x?.title || '').toLowerCase().trim() === iTitle));
    if (!exists) merged.likedAlbums.push(a);
  }

  for (const p of (guestLib.likedPlaylists || [])) {
    const iTitle = (p?.title || p?.name || '').toString().toLowerCase().trim();
    if (!iTitle && !p?.id) continue;
    const exists = merged.likedPlaylists.some(x => (p?.id && x?.id && x.id === p.id) || (iTitle && (x?.title || '').toLowerCase().trim() === iTitle));
    if (!exists) merged.likedPlaylists.push(p);
  }

  for (const pl of (guestLib.customPlaylists || [])) {
    if (!pl?.name) continue;
    const plName = pl.name.toLowerCase().trim();
    const existingPl = merged.customPlaylists.find(x => x.id === pl.id || (x.name || '').toLowerCase().trim() === plName);
    if (!existingPl) {
      merged.customPlaylists.push(pl);
    } else if (Array.isArray(pl.tracks)) {
      if (!existingPl.tracks) existingPl.tracks = [];
      for (const tr of pl.tracks) {
        const tt = (tr?.track || tr?.title || '').toLowerCase().trim();
        if (tt && !existingPl.tracks.some(et => (et?.track || et?.title || '').toLowerCase().trim() === tt)) {
          existingPl.tracks.push(tr);
        }
      }
    }
  }

  return merged;
}

// Get entire library for this user (Liked tracks, albums, playlists & custom playlists)
app.get("/api/user/library", async (req, res) => {
  try {
    const ctx = await loadUserLibrary(req);
    res.json({ success: true, cloud: ctx.useCloud, ...ctx.userLib });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Merge local/guest library into cloud account (on login or Vercel cold recovery)
app.post("/api/user/library/merge", async (req, res) => {
  try {
    const guestLib = req.body || {};
    const ctx = await loadUserLibrary(req);
    ctx.userLib = mergeLibraryItems(ctx.userLib, guestLib);
    if (!ctx.useCloud && ctx.db) {
      ctx.db.users[ctx.userId] = ctx.userLib;
    }
    await saveUserLibrary(ctx);
    res.json({ success: true, cloud: ctx.useCloud, ...ctx.userLib });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Helper: normalize recent searches list
function normalizeRecentSearches(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const clean = [];
  for (const item of list) {
    const term = (item?.term || '').toString().trim();
    const type = (item?.type || 'track').toString().trim();
    if (!term) continue;
    const key = `${type}:${term.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      clean.push({ term, type });
    }
    if (clean.length >= 10) break;
  }
  return clean;
}

// Helper: deduplicate history items (newest first, max 15)
function dedupeHistoryItems(items, limit = 15) {
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const track = (item?.track || item?.title || '').toString().trim();
    const artist = (item?.artist || '').toString().trim();
    if (!track) continue;
    const key = `${track.toLowerCase()}|${artist.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({
        id: (item?.id || item?.track_id || '').toString(),
        track,
        artist,
        album: (item?.album || '').toString(),
        image: (item?.image || '').toString(),
        playedAt: item?.playedAt || item?.played_at || new Date().toISOString()
      });
    }
    if (out.length >= limit) break;
  }
  return out;
}

async function loadUserProfile(req) {
  const { userId, authUser } = await resolveUserContext(req);
  const nowIso = new Date().toISOString();

  if (supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('user_profiles')
        .select('user_id, email, display_name, avatar_url, eq_preset, last_track, recent_searches, created_at, last_active_at')
        .eq('user_id', userId)
        .maybeSingle();

      if (!error) {
        if (data) {
          const profile = {
            userId,
            email: data.email || authUser?.email || '',
            displayName: data.display_name || authUser?.displayName || '',
            avatarUrl: data.avatar_url || authUser?.avatarUrl || '',
            eqPreset: data.eq_preset || 'normal',
            lastTrack: data.last_track || null,
            recentSearches: normalizeRecentSearches(data.recent_searches),
            createdAt: data.created_at,
            lastActiveAt: data.last_active_at || nowIso
          };
          // Keep authenticated metadata fresh if newly available
          if (authUser && (!data.email || !data.display_name || (!data.avatar_url && authUser.avatarUrl))) {
            await supabaseAdmin.from('user_profiles').upsert({
              user_id: userId,
              email: profile.email || null,
              display_name: profile.displayName || null,
              avatar_url: profile.avatarUrl || null,
              last_active_at: nowIso
            });
          }
          return { userId, useCloud: true, profile };
        }

        const freshProfile = {
          userId,
          email: authUser?.email || '',
          displayName: authUser?.displayName || '',
          avatarUrl: authUser?.avatarUrl || '',
          eqPreset: 'normal',
          lastTrack: null,
          recentSearches: [],
          createdAt: nowIso,
          lastActiveAt: nowIso
        };
        await supabaseAdmin.from('user_profiles').upsert({
          user_id: userId,
          email: freshProfile.email || null,
          display_name: freshProfile.displayName || null,
          avatar_url: freshProfile.avatarUrl || null,
          eq_preset: freshProfile.eqPreset,
          last_track: null,
          recent_searches: [],
          created_at: nowIso,
          last_active_at: nowIso
        });
        return { userId, useCloud: true, profile: freshProfile };
      }
      console.warn('Supabase profile read fallback to local JSON:', error.message);
    } catch (e) {
      console.warn('Supabase profile load error, using local fallback:', e.message);
    }
  }

  const { db, userLib } = getLocalUserData(userId);
  if (!userLib.profile) {
    userLib.profile = {
      userId,
      email: authUser?.email || '',
      displayName: authUser?.displayName || '',
      avatarUrl: authUser?.avatarUrl || '',
      eqPreset: 'normal',
      lastTrack: null,
      recentSearches: [],
      createdAt: nowIso,
      lastActiveAt: nowIso
    };
    writeDB(db);
  }
  return { userId, useCloud: false, db, userLib, profile: userLib.profile };
}

async function saveUserProfile(ctx, updates = {}) {
  const nowIso = new Date().toISOString();
  const prev = ctx.profile || {};
  const next = {
    ...prev,
    email: updates.email !== undefined ? updates.email : prev.email,
    displayName: updates.displayName !== undefined ? updates.displayName : prev.displayName,
    avatarUrl: updates.avatarUrl !== undefined ? updates.avatarUrl : prev.avatarUrl,
    eqPreset: updates.eqPreset !== undefined ? String(updates.eqPreset || 'normal') : (prev.eqPreset || 'normal'),
    lastTrack: updates.lastTrack !== undefined ? updates.lastTrack : (prev.lastTrack || null),
    recentSearches: updates.recentSearches !== undefined
      ? normalizeRecentSearches(updates.recentSearches)
      : normalizeRecentSearches(prev.recentSearches),
    lastActiveAt: nowIso
  };

  if (ctx.useCloud && supabaseAdmin) {
    const { error } = await supabaseAdmin.from('user_profiles').upsert({
      user_id: ctx.userId,
      email: next.email || null,
      display_name: next.displayName || null,
      avatar_url: next.avatarUrl || null,
      eq_preset: next.eqPreset,
      last_track: next.lastTrack,
      recent_searches: next.recentSearches,
      last_active_at: nowIso
    });
    if (!error) return next;
    console.warn('Supabase profile save error:', error.message);
  }

  const target = ctx.db ? ctx : getLocalUserData(ctx.userId);
  target.userLib.profile = next;
  writeDB(target.db);
  return next;
}

// Get user profile & cross-device settings (EQ, last track, recent searches)
app.get("/api/user/profile", async (req, res) => {
  try {
    const ctx = await loadUserProfile(req);
    res.json({ success: true, cloud: ctx.useCloud, profile: ctx.profile });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Track user visit count & time spent on app/website
app.post("/api/user/activity", async (req, res) => {
  try {
    const { userId, authUser } = await resolveUserContext(req);
    const body = req.body || {};
    const isVisit = Boolean(body.isVisit);
    const rawDelta = parseInt(body.deltaSeconds, 10);
    const deltaSeconds = Number.isFinite(rawDelta) ? Math.max(0, Math.min(300, rawDelta)) : 0;

    if (!isVisit && deltaSeconds <= 0) {
      return res.json({ success: true, skipped: true });
    }

    const nowIso = new Date().toISOString();

    if (supabaseAdmin) {
      try {
        const { data: existing, error: selErr } = await supabaseAdmin
          .from('user_profiles')
          .select('user_id, email, display_name, avatar_url, visit_count, total_seconds_spent')
          .eq('user_id', userId)
          .maybeSingle();

        if (!selErr) {
          const nextVisits = (existing?.visit_count || 0) + (isVisit ? 1 : 0);
          const nextSeconds = (existing?.total_seconds_spent || 0) + deltaSeconds;
          const upsertRow = {
            user_id: userId,
            email: authUser?.email || existing?.email || null,
            display_name: authUser?.displayName || existing?.display_name || null,
            avatar_url: authUser?.avatarUrl || existing?.avatar_url || null,
            visit_count: nextVisits,
            total_seconds_spent: nextSeconds,
            last_active_at: nowIso,
          };
          if (isVisit) upsertRow.last_visit_at = nowIso;

          const { error: upErr } = await supabaseAdmin.from('user_profiles').upsert(upsertRow);
          if (!upErr) {
            return res.json({
              success: true,
              cloud: true,
              visitCount: nextVisits,
              totalSecondsSpent: nextSeconds,
            });
          }
        }
      } catch (e) {}
    }

    const { db, userLib } = getLocalUserData(userId);
    if (!userLib.profile) userLib.profile = { userId };
    userLib.profile.visitCount = (userLib.profile.visitCount || 0) + (isVisit ? 1 : 0);
    userLib.profile.totalSecondsSpent = (userLib.profile.totalSecondsSpent || 0) + deltaSeconds;
    userLib.profile.lastActiveAt = nowIso;
    if (isVisit) userLib.profile.lastVisitAt = nowIso;
    writeDB(db);

    res.json({
      success: true,
      cloud: false,
      visitCount: userLib.profile.visitCount,
      totalSecondsSpent: userLib.profile.totalSecondsSpent,
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Update or merge user profile & settings
app.all(["/api/user/profile"], async (req, res, next) => {
  if (req.method !== "PUT" && req.method !== "POST") return next();
  try {
    const body = req.body || {};
    const ctx = await loadUserProfile(req);
    const updates = {};

    if (typeof body.eqPreset === 'string' && body.eqPreset.trim()) {
      updates.eqPreset = body.eqPreset.trim();
    }
    if (body.lastTrack !== undefined) {
      if (body.merge && ctx.profile.lastTrack) {
        updates.lastTrack = ctx.profile.lastTrack;
      } else {
        updates.lastTrack = body.lastTrack && body.lastTrack.track ? body.lastTrack : null;
      }
    }
    if (Array.isArray(body.recentSearches)) {
      if (body.merge) {
        updates.recentSearches = normalizeRecentSearches([
          ...(ctx.profile.recentSearches || []),
          ...body.recentSearches
        ]);
      } else {
        updates.recentSearches = normalizeRecentSearches(body.recentSearches);
      }
    }
    if (typeof body.displayName === 'string' && body.displayName.trim()) {
      updates.displayName = body.displayName.trim().slice(0, 80);
    }

    const saved = await saveUserProfile(ctx, updates);
    res.json({ success: true, cloud: ctx.useCloud, profile: saved });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get synced recently played listening history
app.get("/api/user/history", async (req, res) => {
  try {
    const { userId } = await resolveUserContext(req);
    if (supabaseAdmin) {
      try {
        const { data, error } = await supabaseAdmin
          .from('listening_history')
          .select('id, track_id, title, artist, album, image, played_at')
          .eq('user_id', userId)
          .order('played_at', { ascending: false })
          .limit(60);

        if (!error) {
          return res.json({ success: true, cloud: true, history: dedupeHistoryItems(data || [], 15) });
        }
        console.warn('Supabase history read fallback to local JSON:', error.message);
      } catch (e) {
        console.warn('Supabase history load error:', e.message);
      }
    }

    const { userLib } = getLocalUserData(userId);
    res.json({
      success: true,
      cloud: false,
      history: dedupeHistoryItems(userLib.listeningHistory || [], 15)
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Record one track play or merge local history batch
app.post("/api/user/history", async (req, res) => {
  try {
    const { userId, authUser } = await resolveUserContext(req);
    const userName = authUser?.displayName || (userId.startsWith('sb_') ? 'User' : 'Guest');
    const userEmail = authUser?.email || null;
    const body = req.body || {};
    const incoming = Array.isArray(body.items) ? body.items : (body.track || body.title ? [body] : []);
    const validItems = incoming
      .map((item) => ({
        id: (item?.id || item?.track_id || '').toString(),
        track: (item?.track || item?.title || '').toString().trim(),
        artist: (item?.artist || '').toString().trim(),
        album: (item?.album || '').toString().trim(),
        image: (item?.image || '').toString().trim(),
        playedAt: item?.playedAt || item?.played_at || new Date().toISOString()
      }))
      .filter((item) => Boolean(item.track));

    if (!validItems.length) {
      return res.status(400).json({ success: false, error: "No track provided" });
    }

    if (supabaseAdmin) {
      try {
        const rows = validItems.slice(0, 15).map((item, idx) => ({
          user_id: userId,
          user_name: userName,
          user_email: userEmail,
          track_id: item.id || null,
          title: item.track,
          artist: item.artist || null,
          album: item.album || null,
          image: item.image || null,
          played_at: body.items
            ? new Date(Date.now() - idx * 1000).toISOString()
            : new Date().toISOString()
        }));

        const { error: insertErr } = await supabaseAdmin.from('listening_history').insert(rows);
        if (!insertErr) {
          const { data } = await supabaseAdmin
            .from('listening_history')
            .select('id, track_id, title, artist, album, image, played_at')
            .eq('user_id', userId)
            .order('played_at', { ascending: false })
            .limit(60);

          return res.json({ success: true, cloud: true, history: dedupeHistoryItems(data || [], 15) });
        }
        console.warn('Supabase history insert fallback:', insertErr.message);
      } catch (e) {
        console.warn('Supabase history post error:', e.message);
      }
    }

    const { db, userLib } = getLocalUserData(userId);
    const merged = dedupeHistoryItems([...validItems, ...(userLib.listeningHistory || [])], 15);
    userLib.listeningHistory = merged;
    writeDB(db);
    res.json({ success: true, cloud: false, history: merged });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Submit User Problem Report -> Supabase problem_reports (with local JSON fallback)
app.post("/api/report", async (req, res) => {
  try {
    const { userId, authUser } = await resolveUserContext(req);
    const body = req.body || {};
    const category = (body.category || "Other").toString().trim().slice(0, 60) || "Other";
    const songTitle = (body.songTitle || "").toString().trim().slice(0, 200);
    const message = (body.message || "").toString().trim().slice(0, 2000);
    const userEmail = (body.email || authUser?.email || "").toString().trim().slice(0, 160);
    const userName = (body.name || authUser?.displayName || "").toString().trim().slice(0, 120);
    const pageUrl = (body.pageUrl || "").toString().trim().slice(0, 300);
    const deviceInfo = (req.headers["user-agent"] || "").toString().slice(0, 280);

    if (message.length < 5) {
      return res.status(400).json({ success: false, error: "Please describe the problem (at least 5 characters)." });
    }

    const row = {
      user_id: userId,
      user_name: userName || (userId.startsWith("sb_") ? "User" : "Guest"),
      user_email: userEmail || null,
      category,
      song_title: songTitle || null,
      message,
      page_url: pageUrl || null,
      device_info: deviceInfo || null,
      status: "open",
    };

    if (supabaseAdmin) {
      try {
        const { data, error } = await supabaseAdmin
          .from("problem_reports")
          .insert(row)
          .select("id, created_at")
          .single();
        if (!error) {
          return res.json({ success: true, cloud: true, id: data?.id || null });
        }
        console.warn("Supabase report insert fallback:", error.message);
      } catch (e) {
        console.warn("Supabase report error:", e.message);
      }
    }

    const db = readDB();
    if (!Array.isArray(db.reports)) db.reports = [];
    const localReport = { id: `rep_${Date.now()}`, ...row, created_at: new Date().toISOString() };
    db.reports.unshift(localReport);
    db.reports = db.reports.slice(0, 200);
    writeDB(db);
    res.json({ success: true, cloud: false, id: localReport.id });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Clear listening history
app.delete("/api/user/history", async (req, res) => {
  try {
    const { userId } = await resolveUserContext(req);
    if (supabaseAdmin) {
      try {
        const { error } = await supabaseAdmin
          .from('listening_history')
          .delete()
          .eq('user_id', userId);
        if (!error) {
          return res.json({ success: true, cloud: true, history: [] });
        }
      } catch (e) {}
    }

    const { db, userLib } = getLocalUserData(userId);
    userLib.listeningHistory = [];
    writeDB(db);
    res.json({ success: true, cloud: false, history: [] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Personalized "Made For You" & Top Played aggregation
app.get("/api/user/for-you", async (req, res) => {
  try {
    const libCtx = await loadUserLibrary(req);
    const likedTracks = libCtx.userLib?.likedTracks || [];
    let rawHistory = [];

    if (supabaseAdmin) {
      try {
        const { data, error } = await supabaseAdmin
          .from('listening_history')
          .select('track_id, title, artist, album, image, played_at')
          .eq('user_id', libCtx.userId)
          .order('played_at', { ascending: false })
          .limit(120);
        if (!error && Array.isArray(data)) rawHistory = data;
      } catch (e) {}
    }

    if (!rawHistory.length) {
      const { userLib } = getLocalUserData(libCtx.userId);
      rawHistory = userLib.listeningHistory || [];
    }

    const playMap = new Map();
    const artistCounts = new Map();

    for (const h of rawHistory) {
      const track = (h?.title || h?.track || '').toString().trim();
      const artist = (h?.artist || '').toString().trim();
      if (!track) continue;
      const key = `${track.toLowerCase()}|${artist.toLowerCase()}`;
      const existing = playMap.get(key);
      if (existing) {
        existing.playCount += 1;
        if (!existing.image && h.image) existing.image = h.image;
      } else {
        playMap.set(key, {
          id: (h?.track_id || h?.id || '').toString(),
          track,
          artist,
          album: (h?.album || '').toString(),
          image: (h?.image || '').toString(),
          playCount: 1,
          lastPlayedAt: h?.played_at || h?.playedAt || null
        });
      }

      if (artist) {
        const primary = artist.split(',')[0].trim();
        if (primary) artistCounts.set(primary, (artistCounts.get(primary) || 0) + 1);
      }
    }

    for (const l of likedTracks) {
      const primary = (l?.artist || '').split(',')[0].trim();
      if (primary) artistCounts.set(primary, (artistCounts.get(primary) || 0) + 2);
    }

    const topPlayed = Array.from(playMap.values())
      .sort((a, b) => b.playCount - a.playCount)
      .slice(0, 12);

    const favoriteArtists = Array.from(artistCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, score]) => ({ name, score }));

    res.json({
      success: true,
      cloud: libCtx.useCloud,
      topPlayed,
      favoriteArtists,
      likedCount: likedTracks.length
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Toggle Like (track, album, or playlist) per user
app.post("/api/user/library/like", async (req, res) => {
  try {
    const { type, item } = req.body;
    if (!type || !item) return res.status(400).json({ success: false, error: "Missing type or item" });

    const ctx = await loadUserLibrary(req);
    const userLib = ctx.userLib;
    let liked = false;

    if (type === "track") {
      if (!userLib.likedTracks) userLib.likedTracks = [];
      const iTrack = (item.track || item.title || '').toString().toLowerCase().trim();
      const iArtist = (item.artist || item.singers || '').toString().toLowerCase().trim();
      const idx = userLib.likedTracks.findIndex(t => {
        const tTrack = (t?.track || t?.title || '').toString().toLowerCase().trim();
        const tArtist = (t?.artist || t?.singers || '').toString().toLowerCase().trim();
        return tTrack === iTrack && (!iArtist || !tArtist || tArtist === iArtist);
      });
      if (idx > -1) {
        userLib.likedTracks.splice(idx, 1);
        liked = false;
      } else {
        userLib.likedTracks.unshift({ track: item.track || item.title || "Track", artist: item.artist || item.singers || "Unknown Artist", image: item.image || "", id: item.id || "" });
        liked = true;
      }
    } else if (type === "album") {
      if (!userLib.likedAlbums) userLib.likedAlbums = [];
      const iTitle = (item.title || item.name || '').toString().toLowerCase().trim();
      const idx = userLib.likedAlbums.findIndex(a => (a?.id && item.id && a.id === item.id) || (a?.title && iTitle && a.title.toString().toLowerCase().trim() === iTitle));
      if (idx > -1) {
        userLib.likedAlbums.splice(idx, 1);
        liked = false;
      } else {
        userLib.likedAlbums.unshift({ id: item.id, title: item.title, artist: item.artist, image: item.image, songCount: item.songCount });
        liked = true;
      }
    } else if (type === "playlist") {
      if (!userLib.likedPlaylists) userLib.likedPlaylists = [];
      const iTitle = (item.title || item.name || '').toString().toLowerCase().trim();
      const idx = userLib.likedPlaylists.findIndex(p => (p?.id && item.id && p.id === item.id) || (p?.title && iTitle && p.title.toString().toLowerCase().trim() === iTitle));
      if (idx > -1) {
        userLib.likedPlaylists.splice(idx, 1);
        liked = false;
      } else {
        userLib.likedPlaylists.unshift({ id: item.id, title: item.title, image: item.image, count: item.count });
        liked = true;
      }
    }

    await saveUserLibrary(ctx);
    res.json({ success: true, liked, ...userLib });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Custom Playlists CRUD per user
app.get("/api/playlists", async (req, res) => {
  try {
    const ctx = await loadUserLibrary(req);
    res.json({ success: true, playlists: ctx.userLib.customPlaylists || [] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/playlists", async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ success: false, error: "Playlist name is required" });

    const ctx = await loadUserLibrary(req);
    const userLib = ctx.userLib;
    if (!userLib.customPlaylists) userLib.customPlaylists = [];
    const newPlaylist = {
      id: 'pl_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
      name: name.trim(),
      description: description ? description.trim() : "",
      createdAt: new Date().toISOString(),
      image: "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500&auto=format&fit=crop&q=60",
      tracks: []
    };
    userLib.customPlaylists.unshift(newPlaylist);
    await saveUserLibrary(ctx);
    res.json({ success: true, playlist: newPlaylist, playlists: userLib.customPlaylists });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/playlists/:id", async (req, res) => {
  try {
    const ctx = await loadUserLibrary(req);
    ctx.userLib.customPlaylists = (ctx.userLib.customPlaylists || []).filter(p => p.id !== req.params.id);
    await saveUserLibrary(ctx);
    res.json({ success: true, playlists: ctx.userLib.customPlaylists });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/playlists/:id/tracks", async (req, res) => {
  try {
    const { track, artist, image } = req.body;
    if (!track || !artist) return res.status(400).json({ success: false, error: "Track and artist are required" });

    const ctx = await loadUserLibrary(req);
    const playlist = (ctx.userLib.customPlaylists || []).find(p => p.id === req.params.id);
    if (!playlist) return res.status(404).json({ success: false, error: "Playlist not found" });

    if (!playlist.tracks) playlist.tracks = [];
    const iTrack = (track || '').toString().toLowerCase().trim();
    const iArtist = (artist || '').toString().toLowerCase().trim();
    const exists = playlist.tracks.some(t => {
      const tTrack = (t?.track || t?.title || '').toString().toLowerCase().trim();
      const tArtist = (t?.artist || t?.singers || '').toString().toLowerCase().trim();
      return tTrack === iTrack && (!iArtist || !tArtist || tArtist === iArtist);
    });
    if (exists) {
      return res.status(400).json({ success: false, error: "Track already in this playlist" });
    }

    playlist.tracks.push({ track, artist, image: image || "" });
    if (image && (!playlist.image || playlist.image.includes('unsplash'))) {
      playlist.image = image;
    }
    await saveUserLibrary(ctx);
    res.json({ success: true, playlist });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/playlists/:id/tracks/:trackIndex", async (req, res) => {
  try {
    const ctx = await loadUserLibrary(req);
    const playlist = (ctx.userLib.customPlaylists || []).find(p => p.id === req.params.id);
    if (!playlist) return res.status(404).json({ success: false, error: "Playlist not found" });

    const idx = parseInt(req.params.trackIndex);
    if (idx >= 0 && idx < playlist.tracks.length) {
      playlist.tracks.splice(idx, 1);
      await saveUserLibrary(ctx);
    }
    res.json({ success: true, playlist });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Shareable Playlist Snapshots (stored cleanly in Supabase 'shared_playlists' library row or local JSON)
async function loadSharedPlaylistsStore() {
  if (supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('user_libraries')
        .select('custom_playlists')
        .eq('user_id', 'shared_playlists')
        .maybeSingle();
      if (!error) {
        return { useCloud: true, list: Array.isArray(data?.custom_playlists) ? data.custom_playlists : [] };
      }
    } catch (e) {}
  }
  const db = readDB();
  return { useCloud: false, db, list: Array.isArray(db.sharedPlaylists) ? db.sharedPlaylists : [] };
}

async function saveSharedPlaylistsStore(store) {
  if (store.useCloud && supabaseAdmin) {
    const { error } = await supabaseAdmin.from('user_libraries').upsert({
      user_id: 'shared_playlists',
      liked_tracks: [],
      liked_albums: [],
      liked_playlists: [],
      custom_playlists: store.list,
      updated_at: new Date().toISOString()
    });
    if (!error) return true;
  }
  const db = store.db || readDB();
  db.sharedPlaylists = store.list;
  return writeDB(db);
}

app.post("/api/playlists/:id/share", async (req, res) => {
  try {
    const ctx = await loadUserLibrary(req);
    let playlist = (ctx.userLib.customPlaylists || []).find(p => p.id === req.params.id);
    if (!playlist && req.body && req.body.name) {
      playlist = req.body;
    }
    if (!playlist) {
      return res.status(404).json({ success: false, error: "Playlist not found" });
    }

    const shareId = playlist.shareId || `sh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const snapshot = {
      shareId,
      id: playlist.id || req.params.id,
      name: (playlist.name || 'Shared Playlist').toString(),
      description: (playlist.description || 'Shared via MelodySphere').toString(),
      image: playlist.image || "",
      ownerName: (req.body?.ownerName || 'MelodySphere Listener').toString().slice(0, 60),
      tracks: Array.isArray(playlist.tracks) ? playlist.tracks.slice(0, 100) : [],
      sharedAt: new Date().toISOString()
    };

    const store = await loadSharedPlaylistsStore();
    const filtered = store.list.filter(s => s.shareId !== shareId && s.id !== snapshot.id);
    store.list = [snapshot, ...filtered].slice(0, 500);
    await saveSharedPlaylistsStore(store);

    // Save shareId back on source custom playlist if owned
    const owned = (ctx.userLib.customPlaylists || []).find(p => p.id === req.params.id);
    if (owned && owned.shareId !== shareId) {
      owned.shareId = shareId;
      await saveUserLibrary(ctx);
    }

    res.json({ success: true, shareId, playlist: snapshot });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/playlists/share/:shareId", async (req, res) => {
  try {
    const shareId = (req.params.shareId || '').trim();
    if (!shareId) return res.status(400).json({ success: false, error: "Share ID required" });

    const store = await loadSharedPlaylistsStore();
    const found = store.list.find(s => s.shareId === shareId || s.id === shareId);
    if (!found) {
      return res.status(404).json({ success: false, error: "Shared playlist not found or expired" });
    }
    res.json({ success: true, playlist: found });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 💿 JIOSAAVN ALBUM & PLAYLIST ROUTES
// ==========================================

// JioSaavn Search Albums
app.get("/api/saavn/album/search", async (req, res) => {
  try {
    const q = req.query.q;
    if (!q) return res.status(400).json({ error: "Missing query" });
    const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getAlbumResults&q=${encodeURIComponent(q)}&_format=json&_marker=0&n=12&p=1&ctx=web6dot0`;
    const response = await fetch(searchUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
    });
    const data = await response.json();
    const rawAlbums = data.results || [];
    const cleanQ = q.trim().toLowerCase();

    // Prioritize exact title matches, maintaining JioSaavn's popularity rank
    rawAlbums.sort((a, b) => {
      const tA = (a.title || '').trim().toLowerCase();
      const tB = (b.title || '').trim().toLowerCase();
      const exactA = tA === cleanQ;
      const exactB = tB === cleanQ;
      if (exactA && !exactB) return -1;
      if (!exactA && exactB) return 1;
      return 0;
    });

    const results = rawAlbums.map(alb => ({
      id: alb.albumid,
      title: decodeHtml(alb.title),
      artist: decodeHtml(typeof alb.artist === 'string' ? alb.artist : (alb.primary_artists || alb.music || 'Various Artists')),
      year: alb.year || "",
      image: toHdImage(alb.image),
      perma_url: alb.perma_url
    }));
    if (results.length > 0) setEdgeCache(res, 600, 1800, 120);
    res.json({ success: true, results });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Shared helper to fetch JioSaavn album details with title-search fallback
async function fetchSaavnAlbumDetails(albumId, title = "", artist = "") {
  let rawSongs = [];
  let data = {};

  if (albumId) {
    try {
      const albumUrl = `https://www.jiosaavn.com/api.php?__call=content.getAlbumDetails&albumid=${encodeURIComponent(albumId)}&_format=json`;
      const response = await fetchWithTimeout(albumUrl, { headers: SAAVN_HEADERS }, 4500);
      data = await response.json();
      rawSongs = data.list || data.songs || [];
    } catch (e) {}
  }

  // Dynamic Fallback: If 0 songs and title provided, search JioSaavn for fresh album
  if (rawSongs.length === 0 && title) {
    console.log(`🔍 Album ID ${albumId} returned 0 tracks. Searching JioSaavn for "${title}"...`);
    try {
      const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getAlbumResults&q=${encodeURIComponent(title + (artist ? ' ' + artist : ''))}&_format=json&_marker=0&n=3&p=1&ctx=web6dot0`;
      const sRes = await fetchWithTimeout(searchUrl, { headers: SAAVN_HEADERS }, 4500);
      const sData = await sRes.json();
      if (sData.results && sData.results.length > 0) {
        const freshId = sData.results[0].albumid;
        const freshUrl = `https://www.jiosaavn.com/api.php?__call=content.getAlbumDetails&albumid=${encodeURIComponent(freshId)}&_format=json`;
        const fRes = await fetchWithTimeout(freshUrl, { headers: SAAVN_HEADERS }, 4500);
        data = await fRes.json();
        rawSongs = data.list || data.songs || [];
      }
    } catch (searchErr) {
      console.warn("Album fallback search failed:", searchErr.message);
    }
  }

  cacheSaavnRawSongs(rawSongs);
  const songs = rawSongs.map(s => ({
    id: s.id,
    title: decodeHtml(s.title || s.song),
    artist: decodeHtml(s.singers || s.primary_artists || s.music || "Unknown Artist"),
    duration: s.duration,
    image: toHdImage(s.image) || toHdImage(data.image),
    has_lyrics: s.has_lyrics === 'true'
  }));

  return {
    id: String(data.albumid || albumId || ""),
    title: decodeHtml(data.title || data.name || title),
    artist: decodeHtml(typeof data.artist === 'string' ? data.artist : (data.primary_artists || data.music || artist || 'Various Artists')),
    year: data.year || "",
    image: toHdImage(data.image),
    songs
  };
}

// JioSaavn Get Album Details with all tracks (with dynamic fallback by title)
app.get("/api/saavn/album", async (req, res) => {
  try {
    const albumId = req.query.id;
    const title = req.query.title || "";
    const artist = req.query.artist || "";
    if (!albumId && !title) return res.status(400).json({ error: "Missing album id or title" });

    const details = await fetchSaavnAlbumDetails(albumId, title, artist);
    if (details.songs.length > 0) setEdgeCache(res, 600, 1800, 120);
    res.json({
      success: true,
      ...details
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// JioSaavn Search Playlists
app.get("/api/saavn/playlist/search", async (req, res) => {
  try {
    const q = req.query.q;
    if (!q) return res.status(400).json({ error: "Missing query" });
    const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getPlaylistResults&q=${encodeURIComponent(q)}&_format=json&_marker=0&n=12&p=1&ctx=web6dot0`;
    const response = await fetch(searchUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
    });
    const data = await response.json();
    const results = (data.results || []).map(pl => ({
      id: pl.listid,
      title: decodeHtml(pl.listname || pl.title),
      image: toHdImage(pl.image),
      count: pl.numsongs || pl.count || 0,
      artist: decodeHtml(pl.artist_name || pl.firstname || "JioSaavn Editor")
    }));
    if (results.length > 0) setEdgeCache(res, 600, 1800, 120);
    res.json({ success: true, results });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Shared helper to fetch JioSaavn playlist details with search fallback
async function fetchSaavnPlaylistDetails(playlistId, title = "") {
  let rawSongs = [];
  let data = {};

  if (playlistId) {
    try {
      const plUrl = `https://www.jiosaavn.com/api.php?__call=playlist.getDetails&listid=${encodeURIComponent(playlistId)}&_format=json&_marker=0&ctx=web6dot0`;
      const response = await fetchWithTimeout(plUrl, { headers: SAAVN_HEADERS }, 4500);
      data = await response.json();
      rawSongs = data.songs || data.list || [];
    } catch (e) {}
  }

  // Dynamic Fallback 1: If 0 songs and title provided, search JioSaavn for fresh playlist
  if (rawSongs.length === 0 && title) {
    console.log(`🔍 Playlist ID ${playlistId} returned 0 tracks. Searching JioSaavn for "${title}"...`);
    try {
      const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getPlaylistResults&q=${encodeURIComponent(title)}&_format=json&_marker=0&n=5&p=1&ctx=web6dot0`;
      const sRes = await fetchWithTimeout(searchUrl, { headers: SAAVN_HEADERS }, 4500);
      const sData = await sRes.json();
      if (sData.results && sData.results.length > 0) {
        const freshId = sData.results[0].listid;
        const freshPlUrl = `https://www.jiosaavn.com/api.php?__call=playlist.getDetails&listid=${encodeURIComponent(freshId)}&_format=json&_marker=0&ctx=web6dot0`;
        const fRes = await fetchWithTimeout(freshPlUrl, { headers: SAAVN_HEADERS }, 4500);
        data = await fRes.json();
        rawSongs = data.songs || data.list || [];
      }
    } catch (searchErr) {
      console.warn("Playlist fallback search failed:", searchErr.message);
    }
  }

  // Dynamic Fallback 2: If still 0 songs, search tracks directly matching title/mood
  if (rawSongs.length === 0 && title) {
    try {
      const trackSearchUrl = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&cc=in&includeMetaTags=1&p=1&n=25&q=${encodeURIComponent(title)}`;
      const tRes = await fetchWithTimeout(trackSearchUrl, { headers: SAAVN_HEADERS }, 4500);
      const tData = await tRes.json();
      rawSongs = tData.results || [];
    } catch (tErr) {}
  }

  cacheSaavnRawSongs(rawSongs);
  const songs = rawSongs.map(s => ({
    id: s.id,
    title: decodeHtml(s.title || s.song),
    artist: decodeHtml(s.singers || s.primary_artists || s.music || "Unknown Artist"),
    duration: s.duration,
    image: toHdImage(s.image) || toHdImage(data.image),
    has_lyrics: s.has_lyrics === 'true'
  }));

  return {
    id: String(data.listid || playlistId || ""),
    title: decodeHtml(data.listname || data.title || title),
    image: toHdImage(data.image) || (songs[0]?.image || null),
    count: songs.length,
    songs
  };
}

// JioSaavn Get Playlist Details with all tracks (with dynamic search fallback)
app.get("/api/saavn/playlist", async (req, res) => {
  try {
    const playlistId = req.query.id;
    const title = req.query.title || "";
    if (!playlistId && !title) return res.status(400).json({ error: "Missing playlist id or title" });

    const details = await fetchSaavnPlaylistDetails(playlistId, title);
    if (details.songs.length > 0) setEdgeCache(res, 600, 1800, 120);
    res.json({
      success: true,
      ...details
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

const curatedReelsBoostSongs = [
  { id: "AZpBDVpd", title: "Sohnea", artist: "Miss Pooja", duration: "194", image: "https://c.saavncdn.com/269/Sohnea-Punjabi-2017-500x500.jpg", category: "Instagram Trending" },
  { id: "feXt1ivE", title: "Sohneya", artist: "Nirvair Pannu", duration: "188", image: "https://c.saavncdn.com/064/MAJESTIC-Punjabi-2024-20240916184341-500x500.jpg", category: "Instagram Trending" }
];

// Fallback collections for Explore Popular & Recent songs
const fallbackPopularSongs = [
  { id: "s1", title: "Tum Hi Ho", artist: "Arijit Singh, Mithoon", duration: "262", image: "https://c.saavncdn.com/430/Aashiqui-2-Hindi-2013-500x500.jpg" },
  { id: "s2", title: "Chaleya", artist: "Arijit Singh, Shilpa Rao, Anirudh", duration: "200", image: "https://c.saavncdn.com/047/Jawan-Hindi-2023-20230921190854-500x500.jpg" },
  { id: "s3", title: "Apna Bana Le", artist: "Arijit Singh, Sachin-Jigar", duration: "261", image: "https://c.saavncdn.com/000/Bhediya-Hindi-2022-20221124151008-500x500.jpg" },
  { id: "s4", title: "Satranga", artist: "Arijit Singh, Shreyas Puranik", duration: "271", image: "https://c.saavncdn.com/092/ANIMAL-Hindi-2023-20260724191152-500x500.jpg" },
  { id: "s5", title: "Kesariya", artist: "Arijit Singh, Pritam", duration: "268", image: "https://c.saavncdn.com/871/Brahmastra-Original-Motion-Picture-Soundtrack-Hindi-2022-20221006155213-500x500.jpg" },
  { id: "s6", title: "O Maahi", artist: "Arijit Singh, Pritam", duration: "233", image: "https://c.saavncdn.com/139/Dunki-Hindi-2023-20231220211003-500x500.jpg" },
  { id: "s7", title: "Pehle Bhi Main", artist: "Vishal Mishra, Raj Shekhar", duration: "250", image: "https://c.saavncdn.com/092/ANIMAL-Hindi-2023-20260724191152-500x500.jpg" },
  { id: "s8", title: "Aaj Ki Raat", artist: "Madhubanti Bagchi, Sachin-Jigar", duration: "228", image: "https://c.saavncdn.com/373/Stree-2-Hindi-2024-20240828083834-500x500.jpg" },
  { id: "s9", title: "Tauba Tauba", artist: "Karan Aujla", duration: "207", image: "https://c.saavncdn.com/464/Tauba-Tauba-From-Bad-Newz-Hindi-2024-20240702111004-500x500.jpg" },
  { id: "s10", title: "Tu Hai Kahan", artist: "AUR", duration: "263", image: "https://c.saavncdn.com/264/Tu-Hai-Kahan-Hindi-2023-20231122110515-500x500.jpg" },
  { id: "s11", title: "Raataan Lambiyan", artist: "Jubin Nautiyal, Asees Kaur", duration: "230", image: "https://c.saavncdn.com/238/Shershaah-Original-Motion-Picture-Soundtrack--Hindi-2021-20210815181610-500x500.jpg" },
  { id: "s12", title: "Jhoome Jo Pathaan", artist: "Arijit Singh, Sukriti Kakar, Vishal & Shekhar", duration: "208", image: "https://c.saavncdn.com/807/Pathaan-Hindi-2022-20221222104158-500x500.jpg" }
];

const fallbackRecentSongs = [
  { id: "r1", title: "Tera Mera Rishta", artist: "Mithoon, Pritam, Saaj Bhatt", duration: "275", image: "https://c.saavncdn.com/editorial/Hindi-IndiaSuperhitsTop50_20260911054516_500x500.jpg" },
  { id: "r2", title: "Parvati", artist: "Sadhu Tiwari", duration: "240", image: "https://c.saavncdn.com/editorial/NowTrending_20260423085344_500x500.jpg" },
  { id: "r3", title: "Vaaroon Forever", artist: "Anand Bhaskar, Shreya Ghoshal", duration: "220", image: "https://c.saavncdn.com/editorial/NowTrending_20260423085344_500x500.jpg" },
  { id: "r4", title: "Samjho Na", artist: "Tanishk Bagchi, Jubin Nautiyal", duration: "245", image: "https://c.saavncdn.com/editorial/RomanticHits2026Hindi_20260707083404_500x500.jpg" },
  { id: "r5", title: "Tu Mera Raiyyo", artist: "Sachet-Parampara", duration: "215", image: "https://c.saavncdn.com/editorial/NowTrending_20260423085344_500x500.jpg" },
  { id: "r6", title: "Waqt", artist: "Vishal Mishra, Kaushal Kishore", duration: "235", image: "https://c.saavncdn.com/editorial/artist_selects-1039520512_20220317082925_500x500.jpg" },
  { id: "r7", title: "Aayi Nai", artist: "Pawan Singh, Simran Choudhary, Sachin-Jigar", duration: "178", image: "https://c.saavncdn.com/373/Stree-2-Hindi-2024-20240828083834-500x500.jpg" },
  { id: "r8", title: "Khoobsurat", artist: "Vishal Mishra, Sachin-Jigar", duration: "244", image: "https://c.saavncdn.com/373/Stree-2-Hindi-2024-20240828083834-500x500.jpg" },
  { id: "r9", title: "Taras", artist: "Jasleen Royal, Sachin-Jigar", duration: "167", image: "https://c.saavncdn.com/545/Munjya-Hindi-2024-20240608075001-500x500.jpg" },
  { id: "r10", title: "Naina", artist: "Diljit Dosanjh, Badshah", duration: "180", image: "https://c.saavncdn.com/978/Crew-Hindi-2024-20240329061502-500x500.jpg" },
  { id: "r11", title: "Soni Soni", artist: "Darshan Raval, Jonita Gandhi", duration: "198", image: "https://c.saavncdn.com/791/Ishq-Vishk-Rebound-Hindi-2024-20240621063412-500x500.jpg" },
  { id: "r12", title: "Zaalim", artist: "Badshah, Payal Dev", duration: "195", image: "https://c.saavncdn.com/843/Ek-Tha-Raja-Hindi-2024-20240426115002-500x500.jpg" }
];

const curatedOstSongs = [
  { id: "1554984464", title: "Khuda Aur Mohabbat (Original Score)", artist: "Rahat Fateh Ali Khan & Nish Asher", album: "Khuda Aur Mohabbat (Original Score)", duration: "364", image: "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/77/7c/4d/777c4de6-df23-b412-10aa-ea9fcd79e811/859745934947_cover.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1599446744", title: "Aye Musht-E-Khaak (Original Score)", artist: "Yashal Shahid", album: "Aye Musht-E-Khaak (Original Score)", duration: "487", image: "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/73/34/aa/7334aa77-0a12-7a70-8fcc-75049247fa15/859752125697_cover.jpg/600x600bb.jpg", category: "Drama OSTs", youtubeId: "Jz1rsxPXm3Q", alternateYoutubeIds: ["L69JcOyy2Gk", "vN81PriMksw", "ZC8AmrOfA5Y"] },
  { id: "1603983149", title: "Mere Humsafar (Original Score) [Female Version]", artist: "Yashal Shahid", album: "Mere Humsafar (Original Score)", duration: "351", image: "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/41/70/19/41701920-5ce2-22ca-9ce3-5870256c6866/859752774352_cover.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1603982951", title: "Mere Humsafar (Original Score) [Male Version]", artist: "Amanat Ali & Zaheer Abbas", album: "Mere Humsafar (Original Score)", duration: "351", image: "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/9e/83/d9/9e83d980-f517-f290-bc22-e3d6b973a989/859752774284_cover.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1624015756", title: "Kaisi Teri Khudgharzi (Original Score)", artist: "Rahat Fateh Ali Khan & Sehar Gul Khan", album: "Kaisi Teri Khudgharzi (Original Score)", duration: "369", image: "https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/c2/36/9e/c2369e39-f62a-1c68-391a-b64d1dcee80b/859762171448_cover.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1854323162", title: "Tera Mera Hai Pyar Amar (From \"Ishq Murshid\")", artist: "Ahmed Jahanzeb", album: "Ishq Murshid OST", duration: "290", image: "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/39/52/37/395237e1-13d9-dc2c-5414-63662b33fcc7/859780676659.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1698821221", title: "Tere Bin (Original Score)", artist: "Shani Arshad", album: "Tere Bin (Original Score)", duration: "332", image: "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/c1/d6/f3/c1d6f3a4-39ae-5e52-c3ea-034f7f32eef2/artwork.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1762204599", title: "Chal Diye Tum Kahan (Original Motion Picture Soundtrack)", artist: "AUR", album: "Kabhi Main Kabhi Tum OST", duration: "275", image: "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/2f/f3/9e/2ff39eda-e1bc-82ce-ba50-ecf81420b511/859792403090_cover.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1660656728", title: "Mujhe Pyaar Hua tha (Original Soundtrack)", artist: "Kaifi Khalil", album: "Mujhe Pyaar Hua Tha OST", duration: "217", image: "https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/d9/ff/43/d9ff43a0-5555-9252-1bf6-f65a86d9b24a/859768632929_cover.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1700865887", title: "Meray Pass Tum Ho (Original Motion Picture Soundtrack)", artist: "Rahat Fateh Ali Khan", album: "Meray Pass Tum Ho OST", duration: "300", image: "https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/b4/c8/23/b4c823ad-b717-8a4a-5bae-6816a183def8/859776616294_cover.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1574289673", title: "Khaani (Original Score)", artist: "Rahat Fateh Ali Khan", album: "Khaani (Original Score)", duration: "408", image: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/51/1b/b2/511bb224-440c-ea26-104b-24005c324748/859748685624_cover.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1747077735", title: "Tere Bin (Hum Kahan Ke Sachay Thy OST)", artist: "Azaan Sami Khan & Yashal Shahid", album: "Hum Kahan Ke Sachay Thy OST", duration: "232", image: "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/56/d8/19/56d81950-9853-dcd8-1071-7b25ac726e94/7316470123679.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1846259973", title: "Humsafar", artist: "Quratulain Balouch", album: "Humsafar OST", duration: "225", image: "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/51/cd/3f/51cd3f42-1cca-160f-fbe4-57b09aa773e3/3614978945521.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1719465355", title: "Jaan E Jahan (Original Motion Picture Soundtrack)", artist: "Rahat Fateh Ali Khan", album: "Jaan E Jahan OST", duration: "324", image: "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/2f/3a/ed/2f3aed20-fc75-a50a-d2ae-cf351844d7a3/859781115553_cover.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1574864600", title: "Khuda Aur Mohabbat Season 2 (Original Score)", artist: "Ahmed Jahanzeb", album: "Khuda Aur Mohabbat Season 2 OST", duration: "415", image: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/1e/08/69/1e086940-d8a0-ea70-c488-bdd6fd4e9144/859748805558_cover.jpg/600x600bb.jpg", category: "Drama OSTs" },
  { id: "1533297928", title: "Ehd E Wafa Ost", artist: "Rahat Fateh Ali Khan", album: "Dhanak Kay Rang, Vol. 1 (ISPR)", duration: "300", image: "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/b4/44/26/b4442635-3786-d618-758f-517619fbcf8b/cover.jpg/600x600bb.jpg", category: "Drama OSTs" }
];

const fallbackBhojpuriSongs = [
  { id: "zSpIAYXI", title: "Gulabi Nagar", artist: "Raushan Rohi, Srishti Bharti", duration: "215", image: "https://c.saavncdn.com/850/Gulabi-Nagar-Bhojpuri-2026-20260917102605-500x500.jpg", category: "Bhojpuri" },
  { id: "wQUejr8a", title: "Gawanawa Na Jaib Re", artist: "Shilpi Raj", duration: "205", image: "https://c.saavncdn.com/735/Gawanawa-Na-Jaib-Re-Bhojpuri-2026-20261201143406-500x500.jpg", category: "Bhojpuri" },
  { id: "H0PD-hX7", title: "Lahanga Se Mahanga", artist: "Pawan Singh, Shivani Singh", duration: "225", image: "https://c.saavncdn.com/468/Lahanga-Se-Mahanga-Bhojpuri-2026-20261019141351-500x500.jpg", category: "Bhojpuri" },
  { id: "s-oKRujo", title: "Lahanga Lahake Lahake", artist: "Pawan Singh, Shilpi Raj", duration: "218", image: "https://c.saavncdn.com/118/Lahanga-Lahake-Lahake-Bhojpuri-2026-20260926184033-500x500.jpg", category: "Bhojpuri" },
  { id: "58EZHIli", title: "Raja Ji Ke Tural", artist: "Ashutosh Tiwari, Arvind Akela Kallu Ji, Priyanshu Singh, Shilpi Raj", duration: "210", image: "https://c.saavncdn.com/633/Raja-Ji-Ke-Tural-Bhojpuri-2025-20260413163558-500x500.jpg", category: "Bhojpuri" },
  { id: "5gIkV85Z", title: "Afeem", artist: "Khesari Lal Yadav, Shilpi Raj", duration: "220", image: "https://c.saavncdn.com/421/Afeem-Bhojpuri-2026-20260827185804-500x500.jpg", category: "Bhojpuri" }
];

const fallbackBengaliSongs = [
  { id: "NHnzBoDF", title: "Lal Shari Poriya Konna", artist: "Shohag Mredha", duration: "372", image: "https://c.saavncdn.com/962/Lal-Shari-Poriya-Konna-Short-Version-Bengali-2026-20260311051102-500x500.jpg", category: "Bengali" },
  { id: "-yS1dRof", title: "Bulbuli", artist: "Ritu Raj, Nandita", duration: "346", image: "https://c.saavncdn.com/533/Bulbuli-Bengali-2025-20250910134119-500x500.jpg", category: "Bengali" },
  { id: "ncfGhwzi", title: "Tumi Jake Bhalobaso", artist: "Iman Chakraborty, Anupam Roy", duration: "289", image: "https://c.saavncdn.com/333/Praktan-Bengali-2016-500x500.jpg", category: "Bengali" },
  { id: "VDjB0QMB", title: "Bojhena Shey Bojhena", artist: "Arijit Singh", duration: "429", image: "https://c.saavncdn.com/075/Bojhena-Shey-Bojhena-Original-Motion-Picture-Soundtrack-Bengali-2012-20260815020404-500x500.jpg", category: "Bengali" },
  { id: "jBK4ho_Z", title: "Preme Pora Baron", artist: "Lagnajita Chakraborty", duration: "236", image: "https://c.saavncdn.com/292/Sweater-Bengali-2025-20250118054443-500x500.jpg", category: "Bengali" },
  { id: "k7YTOJKr", title: "Mon Majhi Re", artist: "Arijit Singh", duration: "309", image: "https://c.saavncdn.com/153/Boss-Bengali-2013-500x500.jpg", category: "Bengali" },
  { id: "BYy6TOoU", title: "Boba Tunnel", artist: "Anupam Roy", duration: "247", image: "https://c.saavncdn.com/097/Chotushkone-Bengali-2014-500x500.jpg", category: "Bengali" },
  { id: "h_2beWiW", title: "Alo", artist: "Tahsan", duration: "487", image: "https://c.saavncdn.com/280/Best-of-Tahsan-English-2022-20220702234751-500x500.jpg", category: "Bengali" },
  { id: "vmtGy4hO", title: "Tumi Robe Nirobe", artist: "Debolina Nandy", duration: "260", image: "https://c.saavncdn.com/404/Tumi-Robe-Nirobe-Bengali-2020-20200702220040-500x500.jpg", category: "Bengali" },
  { id: "fk_aSXlC", title: "Oboseshe", artist: "Arijit Singh", duration: "215", image: "https://c.saavncdn.com/272/Kishmish-Bengali-2022-20220421164035-500x500.jpg", category: "Bengali" },
  { id: "EcOaN-B5", title: "Kotha Koiyo Na", artist: "Arpita Das", duration: "322", image: "https://c.saavncdn.com/088/Kotha-Koiyo-Na-Bengali-2024-20240628095005-500x500.jpg", category: "Bengali" },
  { id: "bZTAROSO", title: "Long Distance Love | Coke Studio Bangla", artist: "Ankan Kumar, Modernotaku, Shuvendu Das Shuvo", duration: "282", image: "https://c.saavncdn.com/862/Long-Distance-Love-Coke-Studio-Bangla-Bengali-2025-20250909053639-500x500.jpg", category: "Bengali" }
];

let exploreSongsCache = {
  popularSongs: [],
  recentSongs: [],
  bhojpuriSongs: [],
  bengaliSongs: [],
  expiresAt: 0
};

async function getExploreSongs(forceRefresh = false) {
  const now = Date.now();
  if (
    !forceRefresh &&
    exploreSongsCache.expiresAt > now &&
    exploreSongsCache.popularSongs.length > 0 &&
    exploreSongsCache.recentSongs.length > 0 &&
    exploreSongsCache.bhojpuriSongs.length > 0 &&
    exploreSongsCache.bengaliSongs.length > 0 &&
    exploreSongsCache.reelsSongs?.length > 0
  ) {
    return {
      popularSongs: exploreSongsCache.popularSongs,
      recentSongs: exploreSongsCache.recentSongs,
      bhojpuriSongs: exploreSongsCache.bhojpuriSongs,
      bengaliSongs: exploreSongsCache.bengaliSongs,
      reelsSongs: exploreSongsCache.reelsSongs
    };
  }

  const fetchJioPlaylist = async (listid, category = undefined) => {
    try {
      const url = `https://www.jiosaavn.com/api.php?__call=playlist.getDetails&listid=${encodeURIComponent(listid)}&_format=json&_marker=0&ctx=web6dot0`;
      const res = await fetchWithTimeout(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
      }, 4500);
      const data = await res.json();
      const rawSongs = data.songs || data.list || [];
      cacheSaavnRawSongs(rawSongs);
      return rawSongs.map(s => ({
        id: s.id,
        title: decodeHtml(s.title || s.song || ""),
        artist: decodeHtml(s.singers || s.primary_artists || s.music || "Unknown Artist"),
        duration: s.duration,
        image: s.image ? s.image.replace("150x150", "500x500").replace("50x50", "500x500") : null,
        has_lyrics: s.has_lyrics === 'true',
        ...(category ? { category } : {})
      })).filter(s => s.title && s.artist);
    } catch (err) {
      console.warn(`Failed to fetch JioSaavn playlist ${listid}:`, err.message);
      return [];
    }
  };

  try {
    const [popularResult, recentResult, bhojpuriResult, bengaliResult, reelsResult] = await Promise.all([
      fetchJioPlaylist("1134543272"), // Hindi India Superhits Top 50
      fetchJioPlaylist("1210453303"), // Latest Hindi Songs
      fetchJioPlaylist("216324302", "Bhojpuri"), // Bhojpuri Viral Hits
      fetchJioPlaylist("216324105", "Bengali"), // Bangla Viral Hits
      fetchJioPlaylist("1269241159", "Instagram Trending") // Trending On Reels
    ]);

    let finalPopular = popularResult.length > 0 ? popularResult : await fetchJioPlaylist("47599074");
    if (finalPopular.length === 0) finalPopular = fallbackPopularSongs;

    let finalRecent = recentResult.length > 0 ? recentResult : fallbackRecentSongs;
    let finalBhojpuri = bhojpuriResult.length > 0 ? bhojpuriResult : fallbackBhojpuriSongs;
    let rawReels = reelsResult.length > 0 ? reelsResult : await fetchJioPlaylist("1297282877", "Instagram Trending");
    if (rawReels.length === 0) rawReels = finalPopular;
    const seenReels = new Set();
    const finalReels = [...rawReels, ...curatedReelsBoostSongs].filter((s) => {
      const k = (s.title || '').toLowerCase().trim();
      if (!k || seenReels.has(k)) return false;
      seenReels.add(k);
      return true;
    });

    const seenBn = new Set();
    const finalBengali = [...fallbackBengaliSongs, ...bengaliResult].filter((s) => {
      const k = (s.title || '').toLowerCase().trim();
      if (!k || seenBn.has(k)) return false;
      seenBn.add(k);
      return true;
    });

    exploreSongsCache = {
      popularSongs: finalPopular,
      recentSongs: finalRecent,
      bhojpuriSongs: finalBhojpuri,
      bengaliSongs: finalBengali,
      reelsSongs: finalReels,
      expiresAt: now + 15 * 60 * 1000 // 15 min TTL
    };

    return {
      popularSongs: finalPopular,
      recentSongs: finalRecent,
      bhojpuriSongs: finalBhojpuri,
      bengaliSongs: finalBengali,
      reelsSongs: finalReels
    };
  } catch (err) {
    console.error("Error in getExploreSongs:", err);
    return {
      popularSongs: fallbackPopularSongs,
      recentSongs: fallbackRecentSongs,
      bhojpuriSongs: fallbackBhojpuriSongs,
      bengaliSongs: fallbackBengaliSongs,
      reelsSongs: fallbackPopularSongs
    };
  }
}

function rotateOrShuffleSongs(list, shouldShuffle = false, salt = 0) {
  if (!Array.isArray(list) || list.length <= 1) return list || [];
  const copy = [...list];
  if (shouldShuffle) {
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
  // Automatic 5-minute time-slot rotation so returning users always see fresh top picks
  const slotBucket = Math.floor(Date.now() / (5 * 60 * 1000));
  const offset = (slotBucket * 3 + salt) % copy.length;
  if (offset === 0) return copy;
  return [...copy.slice(offset), ...copy.slice(0, offset)];
}

let newReleaseSpotlightCache = { data: null, expiresAt: 0 };

async function getNewReleaseSpotlightFeed(rawExplore, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && newReleaseSpotlightCache.data && newReleaseSpotlightCache.expiresAt > now) {
    return newReleaseSpotlightCache.data;
  }
  try {
    const launchRes = await fetchWithTimeout(
      "https://www.jiosaavn.com/api.php?__call=webapi.getLaunchData&_format=json&_marker=0&ctx=web6dot0",
      { headers: SAAVN_HEADERS },
      4000
    )
      .then((r) => r.json())
      .catch(() => null);

    const rawNewAlbums = Array.isArray(launchRes?.new_albums) ? launchRes.new_albums : [];
    const rawTopPlaylists = Array.isArray(launchRes?.top_playlists)
      ? launchRes.top_playlists.filter((p) => String(p.listid) !== "5424")
      : [];

    const topNewAlbum = rawNewAlbums[0];
    const topPlaylist = rawTopPlaylists[0];

    const [albumDetails, playlistDetails] = await Promise.all([
      topNewAlbum && (topNewAlbum.albumid || topNewAlbum.title)
        ? fetchSaavnAlbumDetails(
            topNewAlbum.albumid || "",
            decodeHtml(topNewAlbum.title || topNewAlbum.text || topNewAlbum.query || ""),
            ""
          ).catch(() => null)
        : Promise.resolve(null),
      topPlaylist && (topPlaylist.listid || topPlaylist.listname)
        ? fetchSaavnPlaylistDetails(
            topPlaylist.listid || "",
            decodeHtml(topPlaylist.listname || "")
          ).catch(() => null)
        : Promise.resolve(null)
    ]);

    const slides = [];

    // 1. New Album Slide (e.g. KING 2026)
    if (albumDetails && albumDetails.songs?.length > 0) {
      slides.push({
        type: "album",
        badge: "NEW RELEASE ALBUM",
        tagText: "NEW",
        id: albumDetails.id,
        title: albumDetails.title,
        artist: albumDetails.artist || "Trending Artists",
        year: albumDetails.year || topNewAlbum.year || "2026",
        image: albumDetails.image || upgradeSaavnImg(topNewAlbum.image),
        category: "Trending",
        songs: albumDetails.songs
      });
    }

    // 2. Latest New Song Slide
    const latestSongsPool = Array.isArray(rawExplore?.recentSongs) ? rawExplore.recentSongs : [];
    if (latestSongsPool.length > 0) {
      const topSong = latestSongsPool[0];
      slides.push({
        type: "song",
        badge: "LATEST NEW SONG",
        tagText: "FRESH",
        id: topSong.id || "",
        title: topSong.title,
        artist: topSong.artist || "Trending Artist",
        year: "2026",
        image: upgradeSaavnImg(topSong.image),
        category: "Trending",
        songs: latestSongsPool.slice(0, 8)
      });
    }

    // 3. Trending Playlist Slide
    if (playlistDetails && playlistDetails.songs?.length > 0) {
      slides.push({
        type: "playlist",
        badge: "TRENDING PLAYLIST",
        tagText: "HOT",
        id: playlistDetails.id,
        title: playlistDetails.title,
        artist: `${playlistDetails.songs.length} Curated Tracks`,
        year: "2026",
        image: playlistDetails.image || upgradeSaavnImg(topPlaylist.image),
        category: "Trending",
        songs: playlistDetails.songs
      });
    }

    // 4. Instagram Reels Viral Drop Slide
    const reelsPool = Array.isArray(rawExplore?.reelsSongs) ? rawExplore.reelsSongs : [];
    if (reelsPool.length > 0) {
      const topReel = reelsPool[0];
      slides.push({
        type: "song",
        badge: "INSTAGRAM REELS VIRAL",
        tagText: "VIRAL",
        id: topReel.id || "",
        title: topReel.title,
        artist: topReel.artist || "Viral Hit",
        year: "2026",
        image: upgradeSaavnImg(topReel.image),
        category: "Instagram Trending",
        songs: reelsPool.slice(0, 8)
      });
    }

    const liveAlbums = rawNewAlbums.slice(0, 3).map((a) => ({
      id: String(a.albumid || ""),
      title: decodeHtml(a.title || a.text || a.query || ""),
      artist: (albumDetails && String(albumDetails.id) === String(a.albumid) ? albumDetails.artist : "") || "New Release",
      year: a.year || "2026",
      category: "Trending",
      image: upgradeSaavnImg(a.image)
    })).filter((a) => a.id && a.title);

    const livePlaylists = rawTopPlaylists.slice(0, 3).map((p) => ({
      id: String(p.listid || ""),
      title: decodeHtml(p.listname || ""),
      image: upgradeSaavnImg(p.image),
      count: Number(p.count) || 25,
      category: "Trending"
    })).filter((p) => p.id && p.title);

    const result = {
      spotlights: slides,
      liveAlbums,
      livePlaylists
    };

    if (slides.length > 0) {
      newReleaseSpotlightCache = { data: result, expiresAt: now + 30 * 60 * 1000 };
    }
    return result;
  } catch (err) {
    console.warn("Spotlight feed error:", err.message);
  }
  return newReleaseSpotlightCache.data || { spotlights: [], liveAlbums: [], livePlaylists: [] };
}

// Featured / Curated Playlists, Trending Albums, Popular & Recent Songs
app.get("/api/saavn/featured", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1';
    const shouldShuffle = req.query.shuffle === '1' || forceRefresh;
    const rawExplore = await getExploreSongs(forceRefresh);
    const spotlightFeed = await getNewReleaseSpotlightFeed(rawExplore, forceRefresh).catch(() => ({ spotlights: [], liveAlbums: [], livePlaylists: [] }));
    const spotlights = Array.isArray(spotlightFeed?.spotlights) ? spotlightFeed.spotlights : [];
    const spotlight = spotlights[0] || null;
    const popularSongs = rotateOrShuffleSongs(rawExplore.popularSongs, shouldShuffle, 0);
    const recentSongs = rotateOrShuffleSongs(rawExplore.recentSongs, shouldShuffle, 2);
    const bhojpuriSongs = rotateOrShuffleSongs(rawExplore.bhojpuriSongs, shouldShuffle, 1);
    const bengaliSongs = rotateOrShuffleSongs(rawExplore.bengaliSongs || fallbackBengaliSongs, shouldShuffle, 4);
    const reelsSongs = rotateOrShuffleSongs(rawExplore.reelsSongs || rawExplore.popularSongs || fallbackPopularSongs, shouldShuffle, 5);
    const ostSongs = rotateOrShuffleSongs(curatedOstSongs, shouldShuffle, 3);

    const featuredPlaylists = [
      { id: "1269241159", title: "Instagram Trending On Reels", image: "https://c.saavncdn.com/editorial/NowTrending_20260423085344_500x500.jpg", count: 83, category: "Instagram Trending" },
      { id: "47599074", title: "Trending Bollywood Hits", image: "https://c.saavncdn.com/editorial/NowTrending_20260423085344_500x500.jpg", count: 37, category: "Trending" },
      { id: "216324105", title: "Bangla Viral Hits", image: "https://c.saavncdn.com/editorial/BanglaViralHits_20261124120103_500x500.jpg", count: 30, category: "Bengali" },
      { id: "216324302", title: "Bhojpuri Viral Hits", image: "https://c.saavncdn.com/editorial/BhojpuriViralHits_20261214111548.jpg", count: 20, category: "Bhojpuri" },
      { id: "1134768973", title: "Bhojpuri: India Superhits Top 50", image: "https://c.saavncdn.com/editorial/Bhojpuri-IndiaSuperhitsTop50_20261211060853.jpg", count: 50, category: "Bhojpuri" },
      { id: "154546814", title: "90s Romance - Hindi", image: "https://c.saavncdn.com/editorial/90sRomanceHindi_20260302042658_500x500.jpg", count: 42, category: "90s & 2000s" },
      { id: "58057412", title: "Best of Arijit Singh", image: "https://c.saavncdn.com/editorial/Let_sPlayArijitSinghHindi_20240812070403_500x500.jpg", count: 50, category: "Romance" },
      { id: "3958470", title: "Punjabi Party Hits", image: "https://c.saavncdn.com/editorial/PunjabiPartyHits_20260617050614_500x500.jpg", count: 36, category: "Punjabi" },
      { id: "1261305376", title: "Bhojpuri Trending Songs", image: "https://c.saavncdn.com/editorial/BhojpuriTrendingSongs_20260529093910.jpg", count: 46, category: "Bhojpuri" },
      { id: "1139868403", title: "Most Streamed Love Songs - Bhojpuri", image: "https://c.saavncdn.com/editorial/MostStreamedLoveSongsBhojpuri_20261130064736.jpg", count: 30, category: "Bhojpuri" },
      { id: "1079336813", title: "Lo-Fi Midnight Chill", image: "https://c.saavncdn.com/editorial/ChillMaaro-LoFiMix_20260403095103_500x500.jpg", count: 34, category: "Lo-Fi" },
      { id: "1302033575", title: "Romantic Melodies Hindi", image: "https://c.saavncdn.com/editorial/RomanticHits2026Hindi_20260707083404_500x500.jpg", count: 20, category: "Romance" },
      { id: "1167751270", title: "2000s Bollywood Nostalgia", image: "https://c.saavncdn.com/editorial/charts_Hindi2000s_156632_20240408061838_500x500.jpg", count: 100, category: "90s & 2000s" },
      { id: "1302033253", title: "Punjabi Pop & Hip Hop", image: "https://c.saavncdn.com/editorial/HipHopHits2026Punjabi_20260707081504_500x500.jpg", count: 20, category: "Punjabi" },
      { id: "79653434", title: "Ultimate Party Mix Hindi", image: "https://c.saavncdn.com/editorial/NonStopParty_20251226043305_500x500.jpg", count: 50, category: "Party" },
      { id: "1214349427", title: "Heartbroken & Sad Melodies", image: "https://c.saavncdn.com/editorial/OldSadSongs_20240307040155_500x500.jpg", count: 22, category: "Sad Hits" },
      { id: "1296588511", title: "Spiritual & Devotional Peace", image: "https://c.saavncdn.com/editorial/HindiDevotionalSongs_20251226083602_500x500.jpg", count: 20, category: "Devotional & Sufi" },
      { id: "1262711873", title: "Sufi & Soulful Magic", image: "https://c.saavncdn.com/editorial/SufiHitsCarvaanSelect_20250718104134_500x500.jpg", count: 49, category: "Devotional & Sufi" },
      { id: "1039524952", title: "Acoustic & Unplugged Sessions", image: "https://c.saavncdn.com/editorial/artist_selects-1039520512_20220317082925_500x500.jpg", count: 18, category: "Lo-Fi" },
      { id: "1167751266", title: "Late Night Long Drive", image: "https://c.saavncdn.com/editorial/charts_Hindi1990s_136920_20240408061858_500x500.jpg", count: 100, category: "Trending" },
      { id: "111163065", title: "Workout High Energy Hits", image: "https://c.saavncdn.com/editorial/Workout1Hour_20260622051759_500x500.jpg", count: 25, category: "Party" },
      { id: "1264830656", title: "Monsoon & Rainy Chai Vibes", image: "https://c.saavncdn.com/editorial/MonsoonMoodsCarvaanSelect_20250625162244_500x500.jpg", count: 20, category: "Romance" },
      { id: "1134543272", title: "Top 50 Hindi India", image: "https://c.saavncdn.com/editorial/Hindi-IndiaSuperhitsTop50_20260911054516_500x500.jpg", count: 50, category: "Trending" },
      { id: "826644795", title: "Golden Retro 70s & 80s", image: "https://c.saavncdn.com/editorial/DecadeOfHeroes1980s_20240826084735_500x500.jpg", count: 20, category: "90s & 2000s" },
      { id: "154589446", title: "Sidhu Moose Wala Tribute", image: "https://c.saavncdn.com/editorial/Let_sPlaySidhuMooseWalaPunjabi_20240807075915_500x500.jpg", count: 35, category: "Punjabi" },
      { id: "1269193212", title: "Desi Hip-Hop & Rap Revolution", image: "https://c.saavncdn.com/editorial/ApneDesiGaaneCarvaanSelect_20251209091748_500x500.jpg", count: 27, category: "Party" }
    ];

    const trendingAlbums = [
      { id: "1139549", title: "Aashiqui 2", artist: "Jeet Gannguli, Mithoon, Ankit Tiwari", year: "2013", category: "Romance", image: "https://c.saavncdn.com/430/Aashiqui-2-Hindi-2013-500x500.jpg" },
      { id: "80704169", title: "Gulabi Nagar", artist: "Raushan Rohi, Srishti Bharti", year: "2026", category: "Bhojpuri", image: "https://c.saavncdn.com/850/Gulabi-Nagar-Bhojpuri-2026-20260917102605-500x500.jpg" },
      { id: "77116356", title: "Lahanga Se Mahanga", artist: "Pawan Singh, Shivani Singh", year: "2026", category: "Bhojpuri", image: "https://c.saavncdn.com/468/Lahanga-Se-Mahanga-Bhojpuri-2026-20261019141351-500x500.jpg" },
      { id: "81140891", title: "Lahanga Lahake Lahake", artist: "Pawan Singh, Shilpi Raj", year: "2026", category: "Bhojpuri", image: "https://c.saavncdn.com/118/Lahanga-Lahake-Lahake-Bhojpuri-2026-20260926184033-500x500.jpg" },
      { id: "79761935", title: "Afeem", artist: "Khesari Lal Yadav, Shilpi Raj", year: "2026", category: "Bhojpuri", image: "https://c.saavncdn.com/421/Afeem-Bhojpuri-2026-20260827185804-500x500.jpg" },
      { id: "1045274", title: "Rockstar", artist: "A.R. Rahman", year: "2011", category: "Trending", image: "https://c.saavncdn.com/408/Rockstar-Hindi-2011-20221212023139-500x500.jpg" },
      { id: "16188900", title: "Kabir Singh", artist: "Sachet-Parampara, Vishal Mishra, Mithoon", year: "2019", category: "Romance", image: "https://c.saavncdn.com/807/Kabir-Singh-Hindi-2019-20240131131003-500x500.jpg" },
      { id: "1139559", title: "Yeh Jawaani Hai Deewani", artist: "Pritam", year: "2013", category: "Party", image: "https://c.saavncdn.com/440/Yeh-Jawaani-Hai-Deewani-2013-500x500.jpg" },
      { id: "49986024", title: "ANIMAL", artist: "JAM8, Vishal Mishra, Manan Bhardwaj", year: "2023", category: "Trending", image: "https://c.saavncdn.com/092/ANIMAL-Hindi-2023-20260724191152-500x500.jpg" },
      { id: "48037104", title: "Jawan", artist: "Anirudh Ravichander", year: "2023", category: "Trending", image: "https://c.saavncdn.com/047/Jawan-Hindi-2023-20230921190854-500x500.jpg" },
      { id: "29060166", title: "Shershaah", artist: "Tanishk Bagchi, Jasleen Royal, B Praak", year: "2021", category: "Romance", image: "https://c.saavncdn.com/238/Shershaah-Original-Motion-Picture-Soundtrack--Hindi-2021-20210815181610-500x500.jpg" },
      { id: "1120992", title: "Dilwale Dulhania Le Jayenge", artist: "Jatin-Lalit", year: "1995", category: "90s & 2000s", image: "https://c.saavncdn.com/588/Dilwale-Dulhania-Le-Jayenge-Hindi-1995-20171114-500x500.jpg" },
      { id: "1031364", title: "Jab We Met", artist: "Pritam, Sandesh Sandilya", year: "2007", category: "90s & 2000s", image: "https://c.saavncdn.com/223/Jab-We-Met-Hindi-2007-20231016162009-500x500.jpg" },
      { id: "38845390", title: "Brahmastra", artist: "Pritam, Amitabh Bhattacharya", year: "2022", category: "Romance", image: "https://c.saavncdn.com/871/Brahmastra-Original-Motion-Picture-Soundtrack-Hindi-2022-20221006155213-500x500.jpg" },
      { id: "2597301", title: "Ae Dil Hai Mushkil", artist: "Pritam", year: "2016", category: "Sad Hits", image: "https://c.saavncdn.com/257/Ae-Dil-Hai-Mushkil-Hindi-2016-500x500.jpg" },
      { id: "12606087", title: "Kal Ho Naa Ho", artist: "Shankar-Ehsaan-Loy", year: "2003", category: "90s & 2000s", image: "https://c.saavncdn.com/587/Kal-Ho-Naa-Ho-Hindi-2003-20190516130956-500x500.jpg" },
      { id: "1129607", title: "Sanam Teri Kasam", artist: "Himesh Reshammiya", year: "2008", category: "Sad Hits", image: "https://c.saavncdn.com/689/Sanam-Teri-Kasam-Hindi-2008-20260820195719-500x500.jpg" },
      { id: "32809777", title: "Gangubai Kathiawadi", artist: "Sanjay Leela Bhansali", year: "2022", category: "Trending", image: "https://c.saavncdn.com/544/Gangubai-Kathiawadi-Hindi-2022-20220217161339-500x500.jpg" },
      { id: "41039709", title: "Pathaan", artist: "Vishal & Shekhar", year: "2022", category: "Party", image: "https://c.saavncdn.com/807/Pathaan-Hindi-2022-20221222104158-500x500.jpg" },
      { id: "50592774", title: "Dunki", artist: "Pritam", year: "2023", category: "Romance", image: "https://c.saavncdn.com/139/Dunki-Hindi-2023-20231220211003-500x500.jpg" },
      { id: "51763191", title: "Fighter", artist: "Vishal & Shekhar", year: "2024", category: "Party", image: "https://c.saavncdn.com/142/Fighter-Hindi-2024-20240701191023-500x500.jpg" },
      { id: "57019500", title: "Stree 2", artist: "Sachin-Jigar", year: "2024", category: "Trending", image: "https://c.saavncdn.com/373/Stree-2-Hindi-2024-20240828083834-500x500.jpg" },
      { id: "15233952", title: "Kesari", artist: "Tanishk Bagchi, Arko, Jasleen Royal", year: "2019", category: "Trending", image: "https://c.saavncdn.com/991/Kesari-Hindi-2019-20250617065847-500x500.jpg" },
      { id: "10601320", title: "Half Girlfriend", artist: "Mithoon, Tanishk Bagchi", year: "2017", category: "Romance", image: "https://c.saavncdn.com/441/Half-Girlfriend-Hindi-2017-20180622-500x500.jpg" },
      { id: "10660301", title: "Raabta", artist: "Pritam, JAM8", year: "2017", category: "Romance", image: "https://c.saavncdn.com/023/Raabta-Hindi-2017-500x500.jpg" }
    ];

    const liveAlbums = Array.isArray(spotlightFeed?.liveAlbums) ? spotlightFeed.liveAlbums : [];
    const livePlaylists = Array.isArray(spotlightFeed?.livePlaylists) ? spotlightFeed.livePlaylists : [];

    const existingAlbumIds = new Set(trendingAlbums.map((a) => String(a.id)));
    const freshLiveAlbums = liveAlbums.filter((a) => !existingAlbumIds.has(String(a.id)));
    const mergedAlbums = [...freshLiveAlbums, ...trendingAlbums];

    const existingPlaylistIds = new Set(featuredPlaylists.map((p) => String(p.id)));
    const freshLivePlaylists = livePlaylists.filter((p) => !existingPlaylistIds.has(String(p.id)));
    const mergedPlaylists = [...freshLivePlaylists, ...featuredPlaylists];

    if (forceRefresh || shouldShuffle) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    } else {
      setEdgeCache(res, 300, 600, 60);
    }
    res.json({
      success: true,
      spotlight,
      spotlights,
      popularSongs,
      recentSongs,
      bhojpuriSongs,
      bengaliSongs,
      reelsSongs,
      ostSongs,
      playlists: rotateOrShuffleSongs(mergedPlaylists, shouldShuffle, 2),
      albums: rotateOrShuffleSongs(mergedAlbums, shouldShuffle, 4)
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Recognize Song (Audio Fingerprinting via Shazam API)
const { execFile } = require("child_process");
const util = require("util");
const execFilePromise = util.promisify(execFile);
const { Shazam, s16LEToSamplesArray } = require("shazam-api");
const ffmpegPath = require("@ffmpeg-installer/ffmpeg").path;
const shazam = new Shazam();

app.post("/api/recognize", async (req, res) => {
  const reqId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const tempInput = path.join(os.tmpdir(), `temp_${reqId}.audio`);
  const tempPcm = path.join(os.tmpdir(), `temp_${reqId}.pcm`);

  try {
    const { audioData, pcmData: rawPcmData } = req.body;

    if ((!audioData || typeof audioData !== "string") && (!rawPcmData || typeof rawPcmData !== "string")) {
      return res.status(400).json({ success: false, error: "No audio data provided" });
    }

    console.log("🎤 Received audio for recognition... Processing with Free Shazam API");

    let pcmData = null;

    if (rawPcmData && typeof rawPcmData === "string") {
      const cleanPcmB64 = rawPcmData.includes(",") ? rawPcmData.split(",")[1] : rawPcmData;
      pcmData = Buffer.from(cleanPcmB64, "base64");
    } else {
      let base64String = audioData;
      if (base64String.includes(",")) {
        base64String = base64String.split(",")[1];
      }

      const audioBuffer = Buffer.from(base64String, "base64");
      if (!audioBuffer.length) {
        return res.status(400).json({ success: false, error: "Invalid audio data" });
      }
      fs.writeFileSync(tempInput, audioBuffer);

      // Convert recorded audio to 16kHz 16-bit mono PCM using FFmpeg
      await execFilePromise(ffmpegPath, ["-i", tempInput, "-ar", "16000", "-ac", "1", "-f", "s16le", tempPcm, "-y"]);
      pcmData = fs.readFileSync(tempPcm);
    }

    if (!pcmData || pcmData.length === 0) {
      throw new Error("PCM audio conversion resulted in an empty file. The recorded audio might be corrupted or silent.");
    }

    const samples = s16LEToSamplesArray(pcmData);
    const songData = await shazam.recognizeSong(samples);

    console.log(`Shazam recognition complete. Sent ${pcmData.length} bytes of audio.`);

    try {
      if (fs.existsSync(tempInput)) fs.unlinkSync(tempInput);
      if (fs.existsSync(tempPcm)) fs.unlinkSync(tempPcm);
    } catch (cleanErr) {}

    const recognizedTitle = songData?.title || songData?.track?.title;
    const recognizedArtist = songData?.artist || songData?.track?.subtitle || "";
    const recognizedAlbum =
      songData?.album ||
      songData?.track?.sections?.find((s) => s.type === "SONG")?.metadata?.find((m) => m.title === "Album")?.text ||
      "";

    if (recognizedTitle) {
      console.log(`🎶 Recognized: ${recognizedTitle} by ${recognizedArtist}`);
      res.json({
        success: true,
        title: recognizedTitle,
        artist: recognizedArtist,
        album: recognizedAlbum
      });
    } else {
      console.error("Shazam API No Result. PCM Size:", pcmData.length);
      res.status(404).json({
        success: false,
        error: `Song not recognized. (Audio received: ${Math.round(pcmData.length / 1024)} KB). Make sure you are playing the ORIGINAL song from a speaker.`
      });
    }
  } catch (err) {
    console.error("Recognize Route Error:", err.message);

    try {
      if (fs.existsSync(tempInput)) fs.unlinkSync(tempInput);
      if (fs.existsSync(tempPcm)) fs.unlinkSync(tempPcm);
    } catch (cleanErr) {}

    res.status(500).json({ success: false, error: "Server error during recognition" });
  }
});

// ============================================================================
// 🔔 REAL-TIME NOTIFICATIONS & WEB PUSH (In-App Bell + Browser/PWA Push)
// ============================================================================
const nodeCrypto = require("crypto");

const VAPID_PUBLIC_KEY = (process.env.VAPID_PUBLIC_KEY || "").trim();
const VAPID_PRIVATE_KEY = (process.env.VAPID_PRIVATE_KEY || "").trim();
const VAPID_SUBJECT = (process.env.VAPID_SUBJECT || "mailto:support@melodysphere.online").trim();
const ADMIN_NOTIFY_KEY = (process.env.ADMIN_NOTIFY_KEY || "").trim();

const vapidKeysConfigured = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
let webpushInstance = null;
let webPushReady = vapidKeysConfigured;

async function getWebPush() {
  if (!vapidKeysConfigured) return null;
  if (webpushInstance) return webpushInstance;
  let mod = null;
  try {
    mod = require("web-push");
  } catch (err) {
    const imported = await import("web-push");
    mod = imported?.default || imported;
  }
  if (!mod || typeof mod.sendNotification !== "function") {
    throw new Error("web-push module unavailable");
  }
  mod.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  webpushInstance = mod;
  webPushReady = true;
  return webpushInstance;
}

function upgradeSaavnImg(url) {
  if (!url) return "";
  return String(url).replace(/150x150/g, "500x500").replace(/50x50/g, "500x500");
}

function buildNotificationOpenUrl(n) {
  if (!n || !n.target_type || n.target_type === "none") return "/";
  const qs = new URLSearchParams();
  qs.set("notify_type", n.target_type);
  if (n.target_id) qs.set("notify_id", n.target_id);
  if (n.target_title) qs.set("notify_title", n.target_title);
  if (n.target_artist) qs.set("notify_artist", n.target_artist);
  if (n.image) qs.set("notify_img", n.image);
  return `/?${qs.toString()}`;
}

async function loadNotificationsFromStore(limit = 25) {
  if (supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from("app_notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (!error && Array.isArray(data)) {
        return data;
      }
    } catch (err) {
      console.warn("[Notify] Supabase load failed:", err.message);
    }
  }
  const db = readDB();
  const list = Array.isArray(db.appNotifications) ? db.appNotifications : [];
  return [...list]
    .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
    .slice(0, limit);
}

async function insertNewNotifications(candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  const ids = candidates.map((c) => c.id).filter(Boolean);
  if (ids.length === 0) return [];

  if (supabaseAdmin) {
    try {
      const { data: existingRows } = await supabaseAdmin
        .from("app_notifications")
        .select("id")
        .in("id", ids);
      const existingSet = new Set((existingRows || []).map((r) => r.id));
      const fresh = candidates.filter((c) => c.id && !existingSet.has(c.id));
      if (fresh.length === 0) return [];

      const { data: inserted, error } = await supabaseAdmin
        .from("app_notifications")
        .upsert(fresh, { onConflict: "id", ignoreDuplicates: true })
        .select("*");
      if (error) {
        console.warn("[Notify] Supabase insert failed:", error.message);
        return [];
      }
      return Array.isArray(inserted) && inserted.length > 0 ? inserted : fresh;
    } catch (err) {
      console.warn("[Notify] Supabase upsert error:", err.message);
      return [];
    }
  }

  const db = readDB();
  if (!Array.isArray(db.appNotifications)) db.appNotifications = [];
  const existingSet = new Set(db.appNotifications.map((r) => r.id));
  const fresh = candidates.filter((c) => c.id && !existingSet.has(c.id));
  if (fresh.length > 0) {
    db.appNotifications = [...fresh, ...db.appNotifications].slice(0, 60);
    writeDB(db);
  }
  return fresh;
}

async function savePushSubscription(sub, userId = "default_user", ua = "") {
  const row = {
    endpoint: sub.endpoint,
    subscription_json: sub,
    user_id: userId || "default_user",
    user_agent: String(ua || "").slice(0, 220),
    updated_at: new Date().toISOString()
  };

  if (supabaseAdmin) {
    const { error } = await supabaseAdmin
      .from("push_subscriptions")
      .upsert(row, { onConflict: "endpoint" });
    if (!error) return true;
    console.warn("[Push] Supabase save subscription error:", error.message);
  }

  const db = readDB();
  if (!Array.isArray(db.pushSubscriptions)) db.pushSubscriptions = [];
  const idx = db.pushSubscriptions.findIndex((s) => s.endpoint === row.endpoint);
  if (idx >= 0) db.pushSubscriptions[idx] = row;
  else db.pushSubscriptions.push({ ...row, created_at: row.updated_at });
  writeDB(db);
  return true;
}

async function deletePushSubscription(endpoint) {
  if (!endpoint) return;
  if (supabaseAdmin) {
    try {
      await supabaseAdmin.from("push_subscriptions").delete().eq("endpoint", endpoint);
    } catch (e) {}
  }
  const db = readDB();
  if (Array.isArray(db.pushSubscriptions)) {
    const next = db.pushSubscriptions.filter((s) => s.endpoint !== endpoint);
    if (next.length !== db.pushSubscriptions.length) {
      db.pushSubscriptions = next;
      writeDB(db);
    }
  }
}

async function loadPushSubscriptions() {
  if (supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from("push_subscriptions")
        .select("endpoint, subscription_json")
        .order("updated_at", { ascending: false })
        .limit(1000);
      if (!error && Array.isArray(data)) {
        return data.map((r) => r.subscription_json).filter(Boolean);
      }
    } catch (err) {
      console.warn("[Push] Supabase load subscriptions error:", err.message);
    }
  }
  const db = readDB();
  return (Array.isArray(db.pushSubscriptions) ? db.pushSubscriptions : [])
    .map((r) => r.subscription_json)
    .filter(Boolean);
}

function buildPushPayload(notif) {
  return JSON.stringify({
    title: notif.title || "MelodySphere Update",
    body: notif.body || "Tap to listen on MelodySphere",
    icon: notif.image || "https://www.melodysphere.online/icon-192.png",
    badge: "https://www.melodysphere.online/icon-192.png",
    image: notif.image || "",
    tag: `ms-${notif.id || Date.now()}`,
    data: {
      id: notif.id || "",
      kind: notif.kind || "release",
      targetType: notif.target_type || "none",
      targetId: notif.target_id || "",
      targetTitle: notif.target_title || "",
      targetArtist: notif.target_artist || "",
      image: notif.image || "",
      url: buildNotificationOpenUrl(notif)
    }
  });
}

async function sendWebPushToAll(notif) {
  const wp = await getWebPush().catch((err) => {
    console.warn("[Push] Failed to load web-push:", err.message);
    return null;
  });
  if (!wp) {
    return { total: 0, sent: 0, removed: 0, failed: 0, skipped: "VAPID not configured" };
  }
  const subs = await loadPushSubscriptions();
  if (subs.length === 0) {
    return { total: 0, sent: 0, removed: 0, failed: 0 };
  }

  const payload = buildPushPayload(notif);
  let sent = 0;
  let removed = 0;
  let failed = 0;

  for (let i = 0; i < subs.length; i += 10) {
    const batch = subs.slice(i, i + 10);
    await Promise.all(
      batch.map(async (sub) => {
        try {
          await wp.sendNotification(sub, payload, { TTL: 86400 });
          sent += 1;
        } catch (err) {
          if (err && (err.statusCode === 404 || err.statusCode === 410)) {
            removed += 1;
            await deletePushSubscription(sub.endpoint);
          } else {
            failed += 1;
          }
        }
      })
    );
  }
  return { total: subs.length, sent, removed, failed };
}

let lastAutoReleaseSyncAt = 0;
let autoSyncInFlight = null;

async function syncAutoReleaseNotifications(forceCheck = false) {
  const now = Date.now();
  if (!forceCheck && now - lastAutoReleaseSyncAt < 15 * 60 * 1000) {
    return;
  }
  if (autoSyncInFlight) return autoSyncInFlight;

  autoSyncInFlight = (async () => {
    try {
      const existing = await loadNotificationsFromStore(10);
      const isInitialSeed = existing.length === 0;

      const [launchRes, exploreData] = await Promise.all([
        fetchWithTimeout(
          "https://www.jiosaavn.com/api.php?__call=webapi.getLaunchData&_format=json&_marker=0&ctx=web6dot0",
          { headers: SAAVN_HEADERS },
          4500
        )
          .then((r) => r.json())
          .catch(() => null),
        getExploreSongs(false).catch(() => null)
      ]);

      const candidates = [];
      const baseTs = Date.now();
      let orderIdx = 0;

      const rawNewAlbums = Array.isArray(launchRes?.new_albums) ? launchRes.new_albums : [];
      const albumLimit = isInitialSeed ? 2 : 1;
      for (const alb of rawNewAlbums.slice(0, albumLimit)) {
        const albumId = String(alb.albumid || alb.id || "").trim();
        const title = decodeHtml(alb.title || alb.text || alb.query || "").trim();
        if (!albumId || !title) continue;
        const img = upgradeSaavnImg(alb.image);
        const yearTxt = alb.year ? ` (${alb.year})` : "";
        candidates.push({
          id: `auto_album_${albumId}`,
          kind: "album",
          title: `New Album: ${title}${yearTxt}`,
          body: "Fresh release now streaming ad-free — tap to open album",
          image: img,
          target_type: "album",
          target_id: albumId,
          target_title: title,
          target_artist: alb.language ? alb.language.toUpperCase() : "New Release",
          created_at: new Date(baseTs - orderIdx++ * 60000).toISOString()
        });
      }

      const rawTopPlaylists = Array.isArray(launchRes?.top_playlists)
        ? launchRes.top_playlists.filter((p) => String(p.listid) !== "5424")
        : [];
      const playlistLimit = isInitialSeed ? 2 : 1;
      for (const pl of rawTopPlaylists.slice(0, playlistLimit)) {
        const listId = String(pl.listid || "").trim();
        const title = decodeHtml(pl.listname || "").trim();
        if (!listId || !title) continue;
        candidates.push({
          id: `auto_playlist_${listId}`,
          kind: "playlist",
          title: `Trending Playlist: ${title}`,
          body: `${pl.count ? `${pl.count} Tracks • ` : ""}Curated hits ready to stream`,
          image: upgradeSaavnImg(pl.image),
          target_type: "playlist",
          target_id: listId,
          target_title: title,
          target_artist: "Featured Playlist",
          created_at: new Date(baseTs - orderIdx++ * 60000).toISOString()
        });
      }

      const recentTracks = Array.isArray(exploreData?.recentSongs) ? exploreData.recentSongs : [];
      const songLimit = isInitialSeed ? 2 : 1;
      for (const s of recentTracks.slice(0, songLimit)) {
        const sid = String(s.id || "").trim();
        if (!sid || !s.title) continue;
        candidates.push({
          id: `auto_song_${sid}`,
          kind: "song",
          title: `New Song: ${s.title}`,
          body: `By ${s.artist || "Trending Artist"} — tap to play now`,
          image: upgradeSaavnImg(s.image),
          target_type: "song",
          target_id: sid,
          target_title: s.title,
          target_artist: s.artist || "Trending Artist",
          created_at: new Date(baseTs - orderIdx++ * 60000).toISOString()
        });
      }

      if (candidates.length > 0) {
        const inserted = await insertNewNotifications(candidates);
        if (!isInitialSeed && inserted.length > 0) {
          // Notify subscribers about the top newest drop without flooding
          await sendWebPushToAll(inserted[0]).catch(() => {});
        }
      }

      lastAutoReleaseSyncAt = Date.now();
    } catch (err) {
      console.warn("[Notify] Auto release sync warning:", err.message);
    } finally {
      autoSyncInFlight = null;
    }
  })();

  return autoSyncInFlight;
}

function verifyAdminNotifyKey(providedKey) {
  if (!ADMIN_NOTIFY_KEY || !providedKey) return false;
  const a = Buffer.from(String(ADMIN_NOTIFY_KEY), "utf8");
  const b = Buffer.from(String(providedKey), "utf8");
  if (a.length !== b.length) return false;
  return nodeCrypto.timingSafeEqual(a, b);
}

app.get("/api/push/public-key", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({
    success: true,
    configured: webPushReady,
    publicKey: webPushReady ? VAPID_PUBLIC_KEY : ""
  });
});

app.post("/api/push/subscribe", async (req, res) => {
  try {
    const sub = req.body?.subscription || req.body;
    if (
      !sub ||
      typeof sub.endpoint !== "string" ||
      !sub.endpoint.startsWith("https://") ||
      !sub.keys?.p256dh ||
      !sub.keys?.auth
    ) {
      return res.status(400).json({ success: false, error: "Invalid push subscription payload" });
    }
    const userId = await resolveUserId(req);
    await savePushSubscription(sub, userId, req.headers["user-agent"] || "");
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/push/unsubscribe", async (req, res) => {
  try {
    const endpoint = req.body?.endpoint;
    if (endpoint && typeof endpoint === "string") {
      await deletePushSubscription(endpoint);
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/notifications", async (req, res) => {
  try {
    const force = req.query.refresh === "1";
    await syncAutoReleaseNotifications(force);
    const notifications = await loadNotificationsFromStore(25);
    res.setHeader("Cache-Control", "no-store");
    res.json({
      success: true,
      notifications,
      pushConfigured: webPushReady
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/notifications/test-self", async (req, res) => {
  try {
    const wp = await getWebPush().catch(() => null);
    if (!wp) {
      return res.status(503).json({ success: false, error: "Web Push keys not configured on server" });
    }
    const sub = req.body?.subscription;
    if (!sub || !sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
      return res.status(400).json({ success: false, error: "Valid subscription required" });
    }
    const latest = (await loadNotificationsFromStore(1))[0];
    const sampleNotif = latest || {
      id: `test_${Date.now()}`,
      kind: "announcement",
      title: "MelodySphere Alerts Active!",
      body: "You will now receive alerts for new songs, albums & playlists.",
      image: "https://www.melodysphere.online/icon-192.png",
      target_type: "none"
    };
    await wp.sendNotification(sub, buildPushPayload(sampleNotif), { TTL: 300 });
    res.json({ success: true });
  } catch (err) {
    if (err && (err.statusCode === 404 || err.statusCode === 410) && req.body?.subscription?.endpoint) {
      await deletePushSubscription(req.body.subscription.endpoint);
    }
    res.status(500).json({ success: false, error: err.message || "Push test failed" });
  }
});

app.post("/api/notifications/broadcast", async (req, res) => {
  try {
    const providedKey = req.headers["x-admin-key"] || req.body?.adminKey || "";
    if (!verifyAdminNotifyKey(providedKey)) {
      return res.status(401).json({ success: false, error: "Invalid Admin Notification Key" });
    }

    const title = String(req.body?.title || "").trim().slice(0, 140);
    const body = String(req.body?.body || "").trim().slice(0, 260);
    if (!title) {
      return res.status(400).json({ success: false, error: "Notification title is required" });
    }

    const allowedKinds = new Set(["album", "playlist", "song", "announcement"]);
    const kind = allowedKinds.has(req.body?.kind) ? req.body.kind : "announcement";
    const allowedTargets = new Set(["album", "playlist", "song", "none"]);
    const targetType = allowedTargets.has(req.body?.targetType) ? req.body.targetType : "none";

    const notif = {
      id: `bc_${Date.now()}_${nodeCrypto.randomBytes(3).toString("hex")}`,
      kind,
      title,
      body: body || "Tap to listen on MelodySphere",
      image: upgradeSaavnImg(String(req.body?.image || "").trim()),
      target_type: targetType,
      target_id: String(req.body?.targetId || "").trim().slice(0, 100),
      target_title: String(req.body?.targetTitle || title).trim().slice(0, 140),
      target_artist: String(req.body?.targetArtist || "").trim().slice(0, 140),
      created_at: new Date().toISOString()
    };

    await insertNewNotifications([notif]);
    const pushResult = await sendWebPushToAll(notif);

    res.json({
      success: true,
      notification: notif,
      pushResult
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Party Mode Hybrid Canvas: Fetch official MP4 music video preview clip (iTunes Music Video API)
const canvasVideoCache = new Map();
const CANVAS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function cleanCanvasTerm(str) {
  return String(str || '')
    .replace(/\((?:from|feat|ft|with|lofi|slowed|reverb|unplugged)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(?:lofi\s*mix|slowed\s*\+?\s*reverb|remix|acoustic|by artist \w+)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function queryItunesMusicVideo(term, country = '') {
  if (!term) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const countryParam = country ? `&country=${encodeURIComponent(country)}` : '';
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=musicVideo&entity=musicVideo${countryParam}&limit=8`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.results) ? data.results : [];
  } catch (e) {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function pickBestMusicVideoMatch(results, cleanTitle, cleanArtist) {
  if (!Array.isArray(results) || results.length === 0) return null;
  const titleWords = cleanTitle.toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
  const artistWords = cleanArtist.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);

  let best = null;
  let bestScore = -1;
  for (const item of results) {
    const previewUrl = item?.previewUrl;
    if (!previewUrl || !/^https?:\/\//i.test(previewUrl)) continue;
    const itemTitle = cleanCanvasTerm(item.trackName || item.trackCensoredName || '').toLowerCase();
    const itemArtist = cleanCanvasTerm(item.artistName || '').toLowerCase();
    if (!itemTitle) continue;

    let titleHits = 0;
    for (const w of titleWords) {
      if (itemTitle.includes(w)) titleHits += 1;
    }
    if (titleWords.length > 0 && titleHits === 0) continue;

    let artistHits = 0;
    for (const w of artistWords) {
      if (itemArtist.includes(w)) artistHits += 1;
    }

    let score = (titleHits / Math.max(1, titleWords.length)) * 10 + artistHits * 3;
    if (itemTitle === cleanTitle.toLowerCase()) score += 6;
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}

app.get("/api/saavn/canvas", async (req, res) => {
  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=21600, stale-while-revalidate=43200");
  const rawTitle = String(req.query.title || '').trim();
  const rawArtist = String(req.query.artist || '').trim();
  if (!rawTitle) {
    return res.json({ success: true, videoUrl: null });
  }

  const cleanTitle = cleanCanvasTerm(rawTitle);
  const firstArtist = cleanCanvasTerm(rawArtist.split(',')[0] || '');
  const cacheKey = `${cleanTitle.toLowerCase()}::${firstArtist.toLowerCase()}`;

  const cached = canvasVideoCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CANVAS_CACHE_TTL_MS) {
    return res.json(cached.payload);
  }

  try {
    const searchTerm = [cleanTitle, firstArtist].filter(Boolean).join(' ').trim();
    let results = await queryItunesMusicVideo(searchTerm, 'IN');
    let match = pickBestMusicVideoMatch(results, cleanTitle, firstArtist);

    if (!match) {
      results = await queryItunesMusicVideo(searchTerm, '');
      match = pickBestMusicVideoMatch(results, cleanTitle, firstArtist);
    }

    if (!match && firstArtist) {
      results = await queryItunesMusicVideo(cleanTitle, 'IN');
      match = pickBestMusicVideoMatch(results, cleanTitle, firstArtist);
    }

    const payload = {
      success: true,
      videoUrl: match?.previewUrl || null,
      trackName: match?.trackName || null,
      artistName: match?.artistName || null,
      source: match ? 'itunes-music-video' : 'motion-fallback',
    };

    if (canvasVideoCache.size >= 500) {
      const oldestKey = canvasVideoCache.keys().next().value;
      if (oldestKey) canvasVideoCache.delete(oldestKey);
    }
    canvasVideoCache.set(cacheKey, { ts: Date.now(), payload });
    return res.json(payload);
  } catch (err) {
    return res.json({ success: true, videoUrl: null, source: 'motion-fallback' });
  }
});

// Lightweight 20-byte ping endpoint for real-time network latency meter
app.get("/api/ping", (req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.json({ ok: true, ts: Date.now() });
});

// Real 48 KB uncompressible random payload for genuine KB/s download speed measurement
const SPEEDTEST_BUF = require("crypto").randomBytes(48 * 1024);
app.get("/api/speedtest", (req, res) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, no-transform");
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader("Content-Length", String(SPEEDTEST_BUF.length));
  res.send(SPEEDTEST_BUF);
});

// Serve static files AFTER API routes (prefer Vite dist build, fallback to public)
const staticDir = fs.existsSync(path.join(__dirname, "dist"))
  ? path.join(__dirname, "dist")
  : path.join(__dirname, "public");

app.use(express.static(staticDir, {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith("index.html") || filePath.endsWith("service-worker.js")) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    }
  }
}));

// Catch-all: serve index.html for all non-API/non-asset GET requests
app.use((req, res, next) => {
  if (req.method === "GET" && !req.path.startsWith("/api") && !req.path.startsWith("/assets/")) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.sendFile(path.join(staticDir, "index.html"));
  }
  next();
});

if (!process.env.VERCEL) {
  const PORT = process.env.PORT || 3001;
  app.listen(PORT, () => {
    console.log(`\n🚀 MelodySphere Backend Running at http://localhost:${PORT}`);
    setTimeout(() => {
      getExploreSongs().catch(() => {});
    }, 800);
  });
}

module.exports = app;