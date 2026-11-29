import { LyricsData, SyncedLyricLine, Track } from '@/types/music';
import { getActiveUserId, getDatabase } from '@/lib/database';
import { readLocalLyricsForAudioFile } from '@/services/localLyricsReader';

const LRCLIB_BASE_URL = 'https://lrclib.net/api';
const REQUEST_TIMEOUT_MS = 8000;
const BACKGROUND_CONCURRENCY = 2; // 2-3 tracks at a time
const BACKGROUND_THROTTLE_MS = 450; // delay between requests per worker to avoid rate limits
const ONLINE_PROBE_TTL_MS = 15000;

interface LRCLIBEntry {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

type FetchOutcome =
  | { status: 'ok'; lyrics: { syncedLyrics: string | null; plainLyrics: string | null } }
  | { status: 'not_found' }
  | { status: 'error'; rateLimited?: boolean };

const AUDIO_EXT_REGEX = /\.(mp3|m4a|flac|wav|aac|ogg|wma|alac|aiff|opus|webm|mp4)$/i;
const DOWNLOADER_TAG_REGEX =
  /^\[?(y2mate(\.com)?|ytmp3(\.nu)?|ssyoutube(\.com)?)\]?\s*[-_]?\s*/i;
const DOWNLOADER_NOISE_REGEX =
  /[-_]?\d*[-_]?(ytshorts|savetube|y2mate|ytmp3|ssyoutube|snaptube|tubidy)(\.[a-z]{2,4})?/gi;
const BITRATE_TAG_REGEX = /\[?\b(128|192|256|320)\s*kbps?\b\]?/gi;
const LEADING_TRACK_NUM_REGEX =
  /^(?:\[\d{1,3}\]|\d{1,2}-\d{1,2}\s*[-.)]?|\d{1,3}\s*(?:\.|-\s+|\)))[\s_-]*/;
const TRAILING_NOISE_REGEX =
  /\s*[-–—|]\s*(?:official(?:\s+music)?\s+video|official\s+audio|official\s+lyric\s+video|lyric(?:s)?\s+video|music\s+video|lyrics?|audio|live|hd|4k|mv|m\/v).*$/i;
const STANDALONE_MEDIA_TAGS_REGEX =
  /\b(?:official\s+(?:music\s+)?video|official\s+audio|official\s+lyric\s+video|official\s+visualizer|lyric\s+video|music\s+video|m\/v)\b/gi;
const PUNCTUATION_REGEX = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~’‘“”–—…·•「」『』【】（）]/g;

function cleanRawArtist(artist: string): string {
  let clean = (artist || '').replace(AUDIO_EXT_REGEX, '').trim();
  clean = clean.replace(/\s*[-–—]\s*Topic$/i, '').trim();
  clean = clean.replace(/\s+/g, ' ').trim();
  if (/^(unknown(\s+artist)?|<unknown>|various\s+artists)$/i.test(clean)) {
    return '';
  }
  return clean;
}

function stripParentheticalNoise(value: string): string {
  const stripped = value
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/【[^】]*】/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped || value.replace(/[()[\]{}【】]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function normalizeLyricsKeyPart(value: string): string {
  return (value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(PUNCTUATION_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Sanitize track title/artist for better LRCLIB matching and cache key consistency.
 * Strips local filename artifacts (extensions, track numbers, "Artist - Title" prefixes,
 * downloader tags, and brackets/parentheses like (Official Video), (Audio), [Lyrics], (Live)).
 */
export function sanitizeForLyricsSearch(
  title: string,
  artist: string
): { title: string; artist: string } {
  let cleanArtist = cleanRawArtist(artist);
  let cleanTitle = (title || '').trim();

  // 1. Strip audio file extensions & downloader tags
  cleanTitle = cleanTitle
    .replace(AUDIO_EXT_REGEX, '')
    .replace(DOWNLOADER_TAG_REGEX, '')
    .replace(DOWNLOADER_NOISE_REGEX, '')
    .replace(BITRATE_TAG_REGEX, '')
    .trim();

  // 2. Strip leading track numbers (e.g. "01. ", "01 - ", "1) ", "[01] ")
  cleanTitle = cleanTitle.replace(LEADING_TRACK_NUM_REGEX, '').trim();

  // 3. Normalize spaced dashes (" – ", " — " -> " - ") and handle "Artist - Title" prefix
  const dashNormalized = cleanTitle.replace(/\s+[–—]\s+/g, ' - ');
  if (dashNormalized.includes(' - ')) {
    const parts = dashNormalized.split(' - ');
    if (parts.length >= 2) {
      const potentialArtist = cleanRawArtist(parts[0]);
      const potentialTitle = parts.slice(1).join(' - ').trim();

      const normPotArtist = normalizeLyricsKeyPart(potentialArtist);
      const normCleanArtist = normalizeLyricsKeyPart(cleanArtist);

      const artistMatches =
        normCleanArtist.length > 0 &&
        normPotArtist.length > 0 &&
        (normPotArtist === normCleanArtist ||
          normCleanArtist.includes(normPotArtist) ||
          normPotArtist.includes(normCleanArtist));

      if (potentialTitle) {
        if (artistMatches) {
          cleanTitle = potentialTitle;
        } else if (!cleanArtist && potentialArtist) {
          cleanArtist = potentialArtist;
          cleanTitle = potentialTitle;
        }
      }
    }
  }

  // 4. Strip brackets/parentheses like (Official Video), (Audio), [Lyrics], (Live)
  cleanTitle = stripParentheticalNoise(cleanTitle);

  // 5. Strip featuring/ft./feat. suffixes and trailing video/audio markers
  cleanTitle = cleanTitle
    .replace(/\s+(?:ft\.?|feat\.?|featuring)\s+.*$/gi, '')
    .replace(TRAILING_NOISE_REGEX, '')
    .replace(STANDALONE_MEDIA_TAGS_REGEX, '')
    .replace(/\b(?:hd|4k)\b/gi, '')
    .trim();

  // Also strip ft./feat. from artist for cleaner LRCLIB matching
  cleanArtist = cleanArtist
    .replace(/\s+(?:ft\.?|feat\.?|featuring)\s+.*$/gi, '')
    .replace(STANDALONE_MEDIA_TAGS_REGEX, '')
    .trim();

  // 6. Clean up stray dashes/whitespace
  cleanTitle = cleanTitle
    .replace(/^[-_.\s]+|[-_.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  cleanArtist = cleanArtist
    .replace(/^[-_.\s]+|[-_.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return { title: cleanTitle, artist: cleanArtist };
}

/**
 * Generates a unified normalized cache key from artist + title so tracks from
 * Search, cloud sync, and local device scans share cached lyrics.
 */
export function buildNormalizedLyricsKey(title: string, artist: string): string {
  const { title: cleanTitle, artist: cleanArtist } = sanitizeForLyricsSearch(title, artist);
  const normTitle = normalizeLyricsKeyPart(cleanTitle);
  if (!normTitle) return '';
  const normArtist = normalizeLyricsKeyPart(cleanArtist);
  return `${normArtist}::${normTitle}`;
}

// Parse LRC format into structured lines
export function parseLRC(lrcText: string): SyncedLyricLine[] {
  const lines: SyncedLyricLine[] = [];
  const timestampRegex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  const rawLines = lrcText.split(/\r?\n/);

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Skip LRC metadata tags like [ar:...], [ti:...], [al:...], [by:...], [offset:...]
    if (/^\[[a-zA-Z]{2,}:[^\]]*\]$/.test(trimmed)) {
      continue;
    }

    timestampRegex.lastIndex = 0;
    const matches: { minutes: number; seconds: number; milliseconds: number }[] = [];
    let match: RegExpExecArray | null;

    while ((match = timestampRegex.exec(trimmed)) !== null) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const msStr = match[3] || '0';
      const milliseconds = parseInt(msStr.padEnd(3, '0').slice(0, 3), 10);
      matches.push({ minutes, seconds, milliseconds });
    }

    const lastMatchIndex = trimmed.lastIndexOf(']');
    const text = lastMatchIndex >= 0 ? trimmed.slice(lastMatchIndex + 1).trim() : trimmed;

    if (matches.length > 0) {
      for (const m of matches) {
        const totalSeconds = m.minutes * 60 + m.seconds + m.milliseconds / 1000;
        lines.push({ time: totalSeconds, text });
      }
    } else if (text) {
      lines.push({ time: -1, text });
    }
  }

  lines.sort((a, b) => {
    if (a.time < 0 && b.time < 0) return 0;
    if (a.time < 0) return 1;
    if (b.time < 0) return -1;
    return a.time - b.time;
  });

  return lines;
}

export function isSyncedLyrics(lines: SyncedLyricLine[]): boolean {
  return lines.some((line) => line.time >= 0);
}

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

let lastOnlineCheckAt = 0;
let lastOnlineStatus = true;

export async function isOnlineForLyrics(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    lastOnlineStatus = false;
    lastOnlineCheckAt = Date.now();
    return false;
  }

  const now = Date.now();
  if (now - lastOnlineCheckAt < ONLINE_PROBE_TTL_MS) {
    return lastOnlineStatus;
  }

  try {
    const res = await fetchWithTimeout(`${LRCLIB_BASE_URL}/search?q=a`, {
      method: 'HEAD',
      headers: {
        'User-Agent': 'JStream/1.0',
      },
    });
    // Any HTTP response (even 400/404) confirms network connectivity
    lastOnlineStatus = res.status > 0;
  } catch {
    lastOnlineStatus = false;
  }

  lastOnlineCheckAt = Date.now();
  return lastOnlineStatus;
}

async function fetchFromLRCLIB(params: {
  track_name: string;
  artist_name: string;
  duration?: number;
}): Promise<FetchOutcome> {
  if (!params.track_name || !params.artist_name) {
    return { status: 'not_found' };
  }

  const searchParams = new URLSearchParams();
  searchParams.append('track_name', params.track_name);
  searchParams.append('artist_name', params.artist_name);
  if (params.duration && params.duration > 0) {
    searchParams.append('duration', String(Math.round(params.duration)));
  }

  try {
    const response = await fetchWithTimeout(`${LRCLIB_BASE_URL}/get?${searchParams.toString()}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'JStream/1.0',
      },
    });

    if (!response.ok) {
      if (response.status === 404) return { status: 'not_found' };
      if (response.status === 429) return { status: 'error', rateLimited: true };
      return { status: 'error' };
    }

    const data: LRCLIBEntry = await response.json();
    const syncedLyrics = data.syncedLyrics?.trim() || null;
    const plainLyrics = data.plainLyrics?.trim() || null;
    if (!syncedLyrics && !plainLyrics) {
      return { status: 'not_found' };
    }

    return {
      status: 'ok',
      lyrics: { syncedLyrics, plainLyrics },
    };
  } catch (error) {
    console.warn('[LyricsService] LRCLIB /get failed:', error);
    return { status: 'error' };
  }
}

function tokenOverlapScore(a: string, b: string): number {
  const tokensA = new Set(a.split(' ').filter(Boolean));
  const tokensB = new Set(b.split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let matches = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) matches++;
  }
  return matches / Math.max(tokensA.size, tokensB.size);
}

function scoreLRCLIBCandidate(
  candidate: LRCLIBEntry,
  targetTitle: string,
  targetArtist: string,
  targetDuration: number
): number {
  const hasSynced = Boolean(candidate.syncedLyrics && candidate.syncedLyrics.trim().length > 0);
  const hasPlain = Boolean(candidate.plainLyrics && candidate.plainLyrics.trim().length > 0);
  if (!hasSynced && !hasPlain) return -1000;

  const normTargetTitle = normalizeLyricsKeyPart(targetTitle);
  const normTargetArtist = normalizeLyricsKeyPart(targetArtist);
  const candTitle = normalizeLyricsKeyPart(candidate.trackName || '');
  const candArtist = normalizeLyricsKeyPart(candidate.artistName || '');

  let score = 0;

  // Title matching
  if (normTargetTitle && candTitle) {
    if (candTitle === normTargetTitle) {
      score += 60;
    } else if (candTitle.includes(normTargetTitle) || normTargetTitle.includes(candTitle)) {
      score += 32;
    } else {
      const overlap = tokenOverlapScore(normTargetTitle, candTitle);
      if (overlap === 0) {
        score -= 40;
      } else {
        score += Math.round(overlap * 28);
      }
    }
  }

  // Artist matching
  if (normTargetArtist && candArtist) {
    if (candArtist === normTargetArtist) {
      score += 50;
    } else if (candArtist.includes(normTargetArtist) || normTargetArtist.includes(candArtist)) {
      score += 28;
    } else {
      const overlap = tokenOverlapScore(normTargetArtist, candArtist);
      if (overlap === 0) {
        score -= 30;
      } else {
        score += Math.round(overlap * 22);
      }
    }
  }

  // Duration closeness
  if (targetDuration > 0 && typeof candidate.duration === 'number' && candidate.duration > 0) {
    const diff = Math.abs(candidate.duration - targetDuration);
    if (diff <= 3) score += 25;
    else if (diff <= 8) score += 12;
    else if (diff <= 15) score += 4;
    else if (diff > 30) score -= 20;
  }

  // Prefer synced lyrics over plain lyrics
  if (hasSynced) {
    score += 20;
  }

  return score;
}

function pickBestLRCLIBResult(
  results: LRCLIBEntry[],
  cleanTitle: string,
  cleanArtist: string,
  duration: number
): { syncedLyrics: string | null; plainLyrics: string | null } | null {
  let best: LRCLIBEntry | null = null;
  let bestScore = -Infinity;

  for (const candidate of results) {
    const score = scoreLRCLIBCandidate(candidate, cleanTitle, cleanArtist, duration);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  // Reject weak/unrelated matches when title didn't align at all
  if (!best || bestScore < 15) {
    return null;
  }

  return {
    syncedLyrics: best.syncedLyrics?.trim() || null,
    plainLyrics: best.plainLyrics?.trim() || null,
  };
}

async function searchLRCLIB(params: {
  cleanTitle: string;
  cleanArtist: string;
  duration: number;
}): Promise<FetchOutcome> {
  const q = `${params.cleanTitle} ${params.cleanArtist}`.trim();
  if (!q) return { status: 'not_found' };

  const trySearchQuery = async (qs: string): Promise<FetchOutcome> => {
    try {
      const response = await fetchWithTimeout(`${LRCLIB_BASE_URL}/search?${qs}`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'JStream/1.0',
        },
      });

      if (!response.ok) {
        if (response.status === 404) return { status: 'not_found' };
        if (response.status === 429) return { status: 'error', rateLimited: true };
        return { status: 'error' };
      }

      const results = await response.json();
      if (!Array.isArray(results) || results.length === 0) {
        return { status: 'not_found' };
      }

      const picked = pickBestLRCLIBResult(
        results,
        params.cleanTitle,
        params.cleanArtist,
        params.duration
      );
      if (!picked) return { status: 'not_found' };
      return { status: 'ok', lyrics: picked };
    } catch {
      return { status: 'error' };
    }
  };

  // 1. Primary fallback: /api/search?q=<cleaned title> <cleaned artist>
  const combinedParams = new URLSearchParams();
  combinedParams.append('q', q);
  const qRes = await trySearchQuery(combinedParams.toString());
  if (qRes.status !== 'not_found') {
    return qRes;
  }

  // 2. Secondary fallback: structured search params if both title and artist exist
  if (params.cleanTitle && params.cleanArtist) {
    const fieldParams = new URLSearchParams();
    fieldParams.append('track_name', params.cleanTitle);
    fieldParams.append('artist_name', params.cleanArtist);
    const fieldRes = await trySearchQuery(fieldParams.toString());
    if (fieldRes.status !== 'not_found') {
      return fieldRes;
    }

    // 3. Title-only search scored against artist/duration
    const titleOnlyParams = new URLSearchParams();
    titleOnlyParams.append('q', params.cleanTitle);
    return trySearchQuery(titleOnlyParams.toString());
  }

  return { status: 'not_found' };
}

let hasBackfilledCacheKeys = false;

async function backfillLyricsCacheKeys(): Promise<void> {
  if (hasBackfilledCacheKeys) return;
  hasBackfilledCacheKeys = true;

  try {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{
      track_id: string;
      user_id: string;
      title: string;
      artist: string;
    }>(
      "SELECT track_id, user_id, title, artist FROM lyrics_cache WHERE (normalized_key IS NULL OR TRIM(normalized_key) = '') AND TRIM(COALESCE(raw_lrc, '')) != ''"
    );

    if (rows.length === 0) return;

    await db.withTransactionAsync(async () => {
      for (const row of rows) {
        const key = buildNormalizedLyricsKey(row.title, row.artist);
        if (key) {
          await db.runAsync(
            'UPDATE lyrics_cache SET normalized_key = ? WHERE user_id = ? AND track_id = ?',
            [key, row.user_id, row.track_id]
          );
        }
      }
    });
  } catch (err) {
    console.warn('[LyricsService] Backfill normalized keys warning:', err);
  }
}

export async function cacheLyrics(lyrics: LyricsData): Promise<void> {
  if (!lyrics.rawLrc || !lyrics.rawLrc.trim()) {
    return;
  }

  try {
    const db = await getDatabase();
    const userId = getActiveUserId() || 'local_guest';
    const normalizedKey = buildNormalizedLyricsKey(lyrics.title, lyrics.artist);

    await db.runAsync(
      `INSERT OR REPLACE INTO lyrics_cache (
        track_id, user_id, normalized_key, title, artist, raw_lrc, parsed_json, is_synced, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        lyrics.trackId,
        userId,
        normalizedKey || null,
        lyrics.title,
        lyrics.artist,
        lyrics.rawLrc,
        JSON.stringify(lyrics.lines),
        lyrics.isSynced ? 1 : 0,
        lyrics.fetchedAt,
      ]
    );
  } catch (error) {
    console.warn('[LyricsService] Failed to cache lyrics:', error);
  }
}

export async function getCachedLyrics(
  trackId: string,
  title: string,
  artist: string
): Promise<LyricsData | null> {
  try {
    await backfillLyricsCacheKeys();
    const db = await getDatabase();
    const normalizedKey = buildNormalizedLyricsKey(title, artist);

    type CacheRow = {
      track_id: string;
      user_id: string;
      normalized_key: string | null;
      raw_lrc: string;
      parsed_json: string;
      is_synced: number;
      fetched_at: string;
    };

    let row: CacheRow | null = null;

    // 1. Unified normalized artist + title lookup across all tracks & user sessions
    if (normalizedKey) {
      row = await db.getFirstAsync<CacheRow>(
        `SELECT track_id, user_id, normalized_key, raw_lrc, parsed_json, is_synced, fetched_at
         FROM lyrics_cache
         WHERE normalized_key = ? AND TRIM(COALESCE(raw_lrc, '')) != ''
         ORDER BY is_synced DESC, fetched_at DESC
         LIMIT 1`,
        [normalizedKey]
      );
    }

    // 2. Fallback to track_id lookup (handles legacy entries or custom titles)
    if (!row && trackId) {
      row = await db.getFirstAsync<CacheRow>(
        `SELECT track_id, user_id, normalized_key, raw_lrc, parsed_json, is_synced, fetched_at
         FROM lyrics_cache
         WHERE track_id = ? AND TRIM(COALESCE(raw_lrc, '')) != ''
         ORDER BY is_synced DESC, fetched_at DESC
         LIMIT 1`,
        [trackId]
      );
    }

    if (!row || !row.raw_lrc.trim()) return null;

    // Lazily backfill normalized_key if missing on legacy hit
    if (normalizedKey && !row.normalized_key) {
      db.runAsync(
        'UPDATE lyrics_cache SET normalized_key = ? WHERE user_id = ? AND track_id = ?',
        [normalizedKey, row.user_id, row.track_id]
      ).catch(() => {});
    }

    const lines = JSON.parse(row.parsed_json) as SyncedLyricLine[];
    return {
      trackId,
      title,
      artist,
      lines,
      isSynced: row.is_synced === 1,
      rawLrc: row.raw_lrc,
      fetchedAt: row.fetched_at,
    };
  } catch (error) {
    console.warn('[LyricsService] Failed to get cached lyrics:', error);
    return null;
  }
}

async function resolveTrackAudioUri(trackId: string, providedUri?: string): Promise<string | undefined> {
  if (providedUri && providedUri.startsWith('file://')) {
    return providedUri;
  }
  if (!trackId) return undefined;
  try {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ local_audio_uri: string }>(
      "SELECT local_audio_uri FROM tracks WHERE id = ? AND local_audio_uri LIKE 'file://%' LIMIT 1",
      [trackId]
    );
    return row?.local_audio_uri || undefined;
  } catch {
    return undefined;
  }
}

function buildLyricsDataFromRaw(
  trackId: string,
  title: string,
  artist: string,
  rawLrc: string
): LyricsData {
  const lines = parseLRC(rawLrc);
  const hasTimestamps = isSyncedLyrics(lines);
  return {
    trackId,
    title,
    artist,
    lines,
    isSynced: hasTimestamps,
    rawLrc,
    fetchedAt: new Date().toISOString(),
  };
}

const sessionNotFoundKeys = new Set<string>();

type LyricsCachedListener = (lyrics: LyricsData, normalizedKey: string) => void;
const lyricsCachedListeners = new Set<LyricsCachedListener>();

export function subscribeToLyricsCached(listener: LyricsCachedListener): () => void {
  lyricsCachedListeners.add(listener);
  return () => {
    lyricsCachedListeners.delete(listener);
  };
}

function notifyLyricsCached(lyrics: LyricsData): void {
  const key = buildNormalizedLyricsKey(lyrics.title, lyrics.artist);
  for (const listener of lyricsCachedListeners) {
    try {
      listener(lyrics, key);
    } catch {
      // Ignore listener errors
    }
  }
}

async function fetchAndCacheLocalLyrics(
  trackId: string,
  title: string,
  artist: string,
  localAudioUri?: string
): Promise<LyricsData | null> {
  const resolvedUri = await resolveTrackAudioUri(trackId, localAudioUri);
  if (!resolvedUri) return null;

  const localRawLrc = await readLocalLyricsForAudioFile(resolvedUri, title, artist);
  if (!localRawLrc || !localRawLrc.trim()) return null;

  const lyricsData = buildLyricsDataFromRaw(trackId, title, artist, localRawLrc);
  if (lyricsData.lines.length === 0) return null;

  await cacheLyrics(lyricsData);
  notifyLyricsCached(lyricsData);
  return lyricsData;
}

async function fetchLyricsOnline(
  trackId: string,
  title: string,
  artist: string,
  duration: number
): Promise<{ lyrics: LyricsData | null; networkError?: boolean; rateLimited?: boolean }> {
  const { title: cleanTitle, artist: cleanArtist } = sanitizeForLyricsSearch(title, artist);
  if (!cleanTitle || /^unknown(\s+track)?$/i.test(cleanTitle)) {
    return { lyrics: null };
  }

  let outcome: FetchOutcome = { status: 'not_found' };

  // 1. Exact /api/get lookup when both cleaned title and artist are present
  if (cleanTitle && cleanArtist) {
    outcome = await fetchFromLRCLIB({
      track_name: cleanTitle,
      artist_name: cleanArtist,
      duration,
    });
  }

  // 2. Automatic fallback to /api/search?q=<cleaned title> <cleaned artist>
  if (outcome.status === 'not_found') {
    outcome = await searchLRCLIB({
      cleanTitle,
      cleanArtist,
      duration,
    });
  }

  if (outcome.status === 'error') {
    return { lyrics: null, networkError: true, rateLimited: outcome.rateLimited };
  }

  if (outcome.status === 'not_found') {
    return { lyrics: null };
  }

  const rawLrc = outcome.lyrics.syncedLyrics || outcome.lyrics.plainLyrics || '';
  if (!rawLrc.trim()) {
    return { lyrics: null };
  }

  const lines = parseLRC(rawLrc);
  const finalIsSynced = Boolean(outcome.lyrics.syncedLyrics) && isSyncedLyrics(lines);

  const lyricsData: LyricsData = {
    trackId,
    title,
    artist,
    lines,
    isSynced: finalIsSynced,
    rawLrc,
    fetchedAt: new Date().toISOString(),
  };

  await cacheLyrics(lyricsData);
  notifyLyricsCached(lyricsData);
  return { lyrics: lyricsData };
}

// Main function to fetch lyrics (cache -> local .lrc / embedded tags -> online LRCLIB)
export async function fetchLyrics(
  trackId: string,
  title: string,
  artist: string,
  duration: number,
  options?: { forceRefresh?: boolean; localAudioUri?: string }
): Promise<LyricsData | null> {
  // 1. Check persistent SQLite cache first (normalized artist + title & track_id)
  if (!options?.forceRefresh) {
    const cached = await getCachedLyrics(trackId, title, artist);
    if (cached && cached.lines.length > 0) {
      return cached;
    }
  }

  // 2. Check local .lrc sidecar file or embedded audio metadata on disk
  const localLyrics = await fetchAndCacheLocalLyrics(
    trackId,
    title,
    artist,
    options?.localAudioUri
  );
  if (localLyrics) {
    return localLyrics;
  }

  // 3. Check online connectivity before querying LRCLIB
  const online = await isOnlineForLyrics();
  if (!online) {
    return null;
  }

  // 4. Query LRCLIB online and persist if found
  const onlineResult = await fetchLyricsOnline(trackId, title, artist, duration);
  if (onlineResult.lyrics) {
    return onlineResult.lyrics;
  }

  // Confirmed not found online (do not cache empty rows in SQLite so retries work later)
  if (!onlineResult.networkError) {
    const key = buildNormalizedLyricsKey(title, artist);
    if (key) sessionNotFoundKeys.add(key);

    return {
      trackId,
      title,
      artist,
      lines: [],
      isSynced: false,
      rawLrc: '',
      fetchedAt: new Date().toISOString(),
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// Throttled Background Pre-Fetch Queue for Library & Synced Tracks
// ---------------------------------------------------------------------------

const pendingPrefetchMap = new Map<string, Track>();
let prefetchWorkerPromise: Promise<void> | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadCachedTrackAndKeySets(): Promise<{
  cachedTrackIds: Set<string>;
  cachedKeys: Set<string>;
}> {
  const cachedTrackIds = new Set<string>();
  const cachedKeys = new Set<string>();

  try {
    await backfillLyricsCacheKeys();
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ track_id: string; normalized_key: string | null }>(
      "SELECT track_id, normalized_key FROM lyrics_cache WHERE TRIM(COALESCE(raw_lrc, '')) != ''"
    );
    for (const r of rows) {
      if (r.track_id) cachedTrackIds.add(r.track_id);
      if (r.normalized_key) cachedKeys.add(r.normalized_key);
    }
  } catch (err) {
    console.warn('[LyricsService] Failed to query cached lyrics index:', err);
  }

  return { cachedTrackIds, cachedKeys };
}

async function processPrefetchQueue(): Promise<void> {
  // Small initial yield so startup UI/DB operations settle first
  await sleep(600);

  while (pendingPrefetchMap.size > 0) {
    const batchEntries = Array.from(pendingPrefetchMap.entries());
    pendingPrefetchMap.clear();

    const { cachedTrackIds, cachedKeys } = await loadCachedTrackAndKeySets();

    const missingTracks: { track: Track; key: string }[] = [];
    for (const [key, track] of batchEntries) {
      const normKey = buildNormalizedLyricsKey(track.title, track.artist);
      if (!normKey) continue;
      if (cachedTrackIds.has(track.id) || cachedKeys.has(normKey)) {
        continue;
      }
      missingTracks.push({ track, key: normKey || key });
    }

    if (missingTracks.length === 0) continue;

    // 1. Offline-safe pass: extract local .lrc / embedded audio lyrics first
    const needsOnline: { track: Track; key: string }[] = [];
    for (const item of missingTracks) {
      if (item.track.local_audio_uri && item.track.local_audio_uri.startsWith('file://')) {
        const localFound = await fetchAndCacheLocalLyrics(
          item.track.id,
          item.track.title,
          item.track.artist,
          item.track.local_audio_uri
        );
        if (localFound) {
          cachedKeys.add(item.key);
          continue;
        }
      }

      if (!sessionNotFoundKeys.has(item.key)) {
        needsOnline.push(item);
      }
    }

    if (needsOnline.length === 0) continue;

    // 2. Check connectivity before hitting LRCLIB
    const online = await isOnlineForLyrics();
    if (!online) {
      // Offline: stop online fetching gracefully; next library load/sync when online will pick up
      continue;
    }

    // 3. Throttled worker pool (2 concurrent workers + short delay between requests)
    let cursor = 0;
    let shouldStopOnline = false;

    const runWorker = async () => {
      while (!shouldStopOnline) {
        const idx = cursor++;
        if (idx >= needsOnline.length) break;

        const { track, key } = needsOnline[idx];
        if (cachedKeys.has(key) || sessionNotFoundKeys.has(key)) continue;

        const res = await fetchLyricsOnline(
          track.id,
          track.title,
          track.artist,
          track.duration || 0
        );

        if (res.lyrics) {
          cachedKeys.add(key);
        } else if (res.rateLimited) {
          // Back off immediately on rate limit
          shouldStopOnline = true;
          break;
        } else if (res.networkError) {
          const stillOnline = await isOnlineForLyrics();
          if (!stillOnline) {
            shouldStopOnline = true;
            break;
          }
        } else {
          sessionNotFoundKeys.add(key);
        }

        if (!shouldStopOnline && cursor < needsOnline.length) {
          await sleep(BACKGROUND_THROTTLE_MS);
        }
      }
    };

    const workerCount = Math.min(BACKGROUND_CONCURRENCY, needsOnline.length);
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  }
}

function ensurePrefetchWorkerRunning(): void {
  if (!prefetchWorkerPromise && pendingPrefetchMap.size > 0) {
    prefetchWorkerPromise = processPrefetchQueue()
      .catch((err) => {
        console.warn('[LyricsService] Background pre-fetch queue error:', err);
      })
      .finally(() => {
        prefetchWorkerPromise = null;
        if (pendingPrefetchMap.size > 0) {
          ensurePrefetchWorkerRunning();
        }
      });
  }
}

/**
 * Queues existing library or account-synced tracks for throttled background lyrics
 * extraction (local .lrc / embedded tags) and LRCLIB auto-caching while online.
 * Safe to call repeatedly; deduplicates by normalized artist + title and runs one queue at a time.
 */
export function queueBackgroundLyricsPreFetch(tracks: Track[]): void {
  if (!Array.isArray(tracks) || tracks.length === 0) return;

  for (const track of tracks) {
    if (!track || !track.title) continue;
    const normKey = buildNormalizedLyricsKey(track.title, track.artist);
    const dedupeKey = normKey || track.id;
    if (!dedupeKey) continue;

    const existing = pendingPrefetchMap.get(dedupeKey);
    // Prefer entry with a local_audio_uri so local .lrc/tag scanning can run if available
    if (!existing || (!existing.local_audio_uri && track.local_audio_uri)) {
      pendingPrefetchMap.set(dedupeKey, track);
    }
  }

  ensurePrefetchWorkerRunning();
}

// Get active line index based on current playback position
export function getActiveLineIndex(lines: SyncedLyricLine[], currentTime: number): number {
  if (!lines.length) return -1;

  let activeIndex = -1;

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time >= 0 && lines[i].time <= currentTime) {
      activeIndex = i;
    } else if (lines[i].time > currentTime) {
      break;
    }
  }

  return activeIndex;
}

// Format time for display (M:SS)
export function formatLyricTime(seconds: number): string {
  if (seconds < 0 || isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}
