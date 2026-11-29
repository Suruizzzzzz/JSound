import * as FileSystem from 'expo-file-system/legacy';

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const MAX_TAG_READ_BYTES = 256 * 1024;
const MAX_FRAME_STEPS = 128;

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  if (len === 0) return new Uint8Array(0);

  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const byteLen = Math.floor((len * 3) / 4) - padding;
  const out = new Uint8Array(Math.max(0, byteLen));

  let outIdx = 0;
  for (let i = 0; i < len; i += 4) {
    const c1 = BASE64_CHARS.indexOf(clean[i]);
    const c2 = BASE64_CHARS.indexOf(clean[i + 1]);
    const c3 = clean[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 2]);
    const c4 = clean[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 3]);
    if (c1 < 0 || c2 < 0 || c3 < 0 || c4 < 0) break;

    const triple = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (outIdx < byteLen) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < byteLen) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < byteLen) out[outIdx++] = triple & 0xff;
  }

  return out;
}

async function readFileBytes(uri: string, position: number, length: number): Promise<Uint8Array> {
  if (length <= 0) return new Uint8Array(0);
  const b64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
    position,
    length,
  });
  return base64ToBytes(b64);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function readSynchsafe32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end && i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function decodeUtf8(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  if (typeof TextDecoder !== 'undefined') {
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    } catch {
      // Fall through to pure JS decoder
    }
  }

  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b1 = bytes[i++];
    if (b1 < 0x80) {
      out += String.fromCharCode(b1);
    } else if ((b1 & 0xe0) === 0xc0 && i < bytes.length) {
      const b2 = bytes[i++];
      out += String.fromCharCode(((b1 & 0x1f) << 6) | (b2 & 0x3f));
    } else if ((b1 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      out += String.fromCharCode(((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
    } else if ((b1 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const b4 = bytes[i++];
      const cp =
        (((b1 & 0x07) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f)) - 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

function decodeLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function decodeUtf16(bytes: Uint8Array, bigEndianDefault: boolean): string {
  if (bytes.length < 2) return '';
  let offset = 0;
  let bigEndian = bigEndianDefault;
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    bigEndian = true;
    offset = 2;
  } else if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    bigEndian = false;
    offset = 2;
  }

  let out = '';
  for (let i = offset; i + 1 < bytes.length; i += 2) {
    const codeUnit = bigEndian
      ? (bytes[i] << 8) | bytes[i + 1]
      : bytes[i] | (bytes[i + 1] << 8);
    if (codeUnit === 0) continue;
    out += String.fromCharCode(codeUnit);
  }
  return out;
}

function decodeId3Text(bytes: Uint8Array, encoding: number): string {
  if (bytes.length === 0) return '';
  // Trim trailing null bytes
  let end = bytes.length;
  if (encoding === 1 || encoding === 2) {
    while (end >= 2 && bytes[end - 1] === 0 && bytes[end - 2] === 0) {
      end -= 2;
    }
  } else {
    while (end > 0 && bytes[end - 1] === 0) {
      end -= 1;
    }
  }
  const slice = bytes.subarray(0, end);
  switch (encoding) {
    case 0:
      return decodeLatin1(slice);
    case 1:
      return decodeUtf16(slice, false);
    case 2:
      return decodeUtf16(slice, true);
    case 3:
    default:
      return decodeUtf8(slice);
  }
}

function findNullTerminator(bytes: Uint8Array, start: number, encoding: number): number {
  if (encoding === 1 || encoding === 2) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) {
        return i + 2;
      }
    }
    return bytes.length;
  }
  for (let i = start; i < bytes.length; i++) {
    if (bytes[i] === 0) {
      return i + 1;
    }
  }
  return bytes.length;
}

function formatSyltTimestamp(ms: number): string {
  const safeMs = Math.max(0, ms);
  const mins = Math.floor(safeMs / 60000);
  const secs = Math.floor((safeMs % 60000) / 1000);
  const centis = Math.floor((safeMs % 1000) / 10);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}]`;
}

function parseSyltPayload(payload: Uint8Array): string | null {
  if (payload.length < 7) return null;
  const encoding = payload[0];
  const timestampFormat = payload[4]; // 2 = milliseconds
  if (timestampFormat !== 2) return null;

  let cursor = findNullTerminator(payload, 6, encoding);
  const lines: string[] = [];

  while (cursor < payload.length) {
    const textEnd = findNullTerminator(payload, cursor, encoding);
    const sepWidth = encoding === 1 || encoding === 2 ? 2 : 1;
    const textBytesEnd = Math.max(cursor, textEnd - sepWidth);
    if (textEnd + 4 > payload.length) break;

    const lineText = decodeId3Text(payload.subarray(cursor, textBytesEnd), encoding)
      .replace(/[\r\n]+/g, ' ')
      .trim();
    const ms = readUint32BE(payload, textEnd);
    cursor = textEnd + 4;

    if (lineText) {
      lines.push(`${formatSyltTimestamp(ms)}${lineText}`);
    }
  }

  return lines.length > 0 ? lines.join('\n') : null;
}

function parseUsltPayload(payload: Uint8Array): string | null {
  if (payload.length < 5) return null;
  const encoding = payload[0];
  // Bytes 1..3: language, followed by null-terminated descriptor
  const textStart = findNullTerminator(payload, 4, encoding);
  const lyrics = decodeId3Text(payload.subarray(textStart), encoding).trim();
  return lyrics || null;
}

function parseTxxxLyricsPayload(payload: Uint8Array): string | null {
  if (payload.length < 3) return null;
  const encoding = payload[0];
  const valueStart = findNullTerminator(payload, 1, encoding);
  const sepWidth = encoding === 1 || encoding === 2 ? 2 : 1;
  const descEnd = Math.max(1, valueStart - sepWidth);
  const description = decodeId3Text(payload.subarray(1, descEnd), encoding).trim().toUpperCase();

  if (
    description !== 'LYRICS' &&
    description !== 'UNSYNCEDLYRICS' &&
    description !== 'UNSYNCED LYRICS' &&
    description !== 'SYNCEDLYRICS'
  ) {
    return null;
  }

  const value = decodeId3Text(payload.subarray(valueStart), encoding).trim();
  return value || null;
}

async function readId3v2Lyrics(uri: string, fileSize: number): Promise<string | null> {
  const header = await readFileBytes(uri, 0, 10);
  if (header.length < 10) return null;
  if (header[0] !== 0x49 || header[1] !== 0x44 || header[2] !== 0x33) return null;

  const majorVersion = header[3];
  const flags = header[5];
  const tagSize = readSynchsafe32(header, 6);
  const tagEnd = Math.min(fileSize, 10 + tagSize);
  let offset = 10;

  if ((flags & 0x40) !== 0 && majorVersion >= 3 && offset + 4 <= tagEnd) {
    const extHeader = await readFileBytes(uri, offset, 4);
    if (extHeader.length === 4) {
      const extSize = majorVersion === 4 ? readSynchsafe32(extHeader, 0) : readUint32BE(extHeader, 0);
      offset += majorVersion === 4 ? extSize : extSize + 4;
    }
  }

  let fallbackUnsynced: string | null = null;
  const frameHeaderSize = majorVersion === 2 ? 6 : 10;

  for (let step = 0; step < MAX_FRAME_STEPS && offset + frameHeaderSize <= tagEnd; step++) {
    const fh = await readFileBytes(uri, offset, frameHeaderSize);
    if (fh.length < frameHeaderSize) break;
    if (fh[0] === 0) break;

    let frameId: string;
    let frameSize: number;

    if (majorVersion === 2) {
      frameId = readAscii(fh, 0, 3);
      frameSize = (fh[3] << 16) | (fh[4] << 8) | fh[5];
    } else {
      frameId = readAscii(fh, 0, 4);
      frameSize = majorVersion === 4 ? readSynchsafe32(fh, 4) : readUint32BE(fh, 4);
    }

    if (frameSize <= 0 || offset + frameHeaderSize + frameSize > tagEnd) break;

    if (
      frameSize <= MAX_TAG_READ_BYTES &&
      (frameId === 'SYLT' || frameId === 'USLT' || frameId === 'ULT' || frameId === 'TXXX')
    ) {
      const payload = await readFileBytes(uri, offset + frameHeaderSize, frameSize);
      if (frameId === 'SYLT') {
        const sylt = parseSyltPayload(payload);
        if (sylt) return sylt;
      } else if (frameId === 'USLT' || frameId === 'ULT') {
        const uslt = parseUsltPayload(payload);
        if (uslt && !fallbackUnsynced) fallbackUnsynced = uslt;
      } else if (frameId === 'TXXX') {
        const txxx = parseTxxxLyricsPayload(payload);
        if (txxx && !fallbackUnsynced) fallbackUnsynced = txxx;
      }
    }

    offset += frameHeaderSize + frameSize;
  }

  return fallbackUnsynced;
}

async function readFlacLyrics(uri: string, fileSize: number): Promise<string | null> {
  const sig = await readFileBytes(uri, 0, 4);
  if (sig.length < 4 || readAscii(sig, 0, 4) !== 'fLaC') return null;

  let offset = 4;
  for (let step = 0; step < 32 && offset + 4 <= fileSize; step++) {
    const hdr = await readFileBytes(uri, offset, 4);
    if (hdr.length < 4) break;

    const isLast = (hdr[0] & 0x80) !== 0;
    const blockType = hdr[0] & 0x7f;
    const blockSize = (hdr[1] << 16) | (hdr[2] << 8) | hdr[3];

    if (blockType === 4 && blockSize > 8 && blockSize <= MAX_TAG_READ_BYTES) {
      const block = await readFileBytes(uri, offset + 4, blockSize);
      if (block.length < 8) return null;

      let cursor = 0;
      const vendorLen = readUint32LE(block, cursor);
      cursor += 4 + vendorLen;
      if (cursor + 4 > block.length) return null;

      const commentCount = readUint32LE(block, cursor);
      cursor += 4;

      let fallbackUnsynced: string | null = null;
      for (let i = 0; i < commentCount && cursor + 4 <= block.length; i++) {
        const len = readUint32LE(block, cursor);
        cursor += 4;
        if (cursor + len > block.length) break;

        const entry = decodeUtf8(block.subarray(cursor, cursor + len));
        cursor += len;

        const eqIdx = entry.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = entry.slice(0, eqIdx).trim().toUpperCase();
        const val = entry.slice(eqIdx + 1).trim();
        if (!val) continue;

        if (key === 'SYNCEDLYRICS') return val;
        if ((key === 'LYRICS' || key === 'UNSYNCEDLYRICS') && !fallbackUnsynced) {
          fallbackUnsynced = val;
        }
      }

      if (fallbackUnsynced) return fallbackUnsynced;
    }

    offset += 4 + blockSize;
    if (isLast) break;
  }

  return null;
}

async function findMp4Box(
  uri: string,
  startOffset: number,
  endOffset: number,
  targetBytes: [number, number, number, number]
): Promise<{ contentStart: number; end: number } | null> {
  let offset = startOffset;
  for (let step = 0; step < MAX_FRAME_STEPS && offset + 8 <= endOffset; step++) {
    const hdr = await readFileBytes(uri, offset, 8);
    if (hdr.length < 8) break;

    let size = readUint32BE(hdr, 0);
    let headerSize = 8;

    if (size === 1) {
      if (offset + 16 > endOffset) break;
      const ext = await readFileBytes(uri, offset + 8, 8);
      if (ext.length < 8) break;
      const hi = readUint32BE(ext, 0);
      const lo = readUint32BE(ext, 4);
      if (hi > 0) break; // > 4GB atom unsupported
      size = lo;
      headerSize = 16;
    } else if (size === 0) {
      size = endOffset - offset;
    }

    if (size < headerSize || offset + size > endOffset) break;

    if (
      hdr[4] === targetBytes[0] &&
      hdr[5] === targetBytes[1] &&
      hdr[6] === targetBytes[2] &&
      hdr[7] === targetBytes[3]
    ) {
      return { contentStart: offset + headerSize, end: offset + size };
    }

    offset += size;
  }
  return null;
}

async function readMp4Lyrics(uri: string, fileSize: number): Promise<string | null> {
  const ftyp = await readFileBytes(uri, 4, 4);
  if (ftyp.length < 4 || readAscii(ftyp, 0, 4) !== 'ftyp') return null;

  const moov = await findMp4Box(uri, 0, fileSize, [0x6d, 0x6f, 0x6f, 0x76]); // 'moov'
  if (!moov) return null;

  const udta = await findMp4Box(uri, moov.contentStart, moov.end, [0x75, 0x64, 0x74, 0x61]); // 'udta'
  if (!udta) return null;

  const meta = await findMp4Box(uri, udta.contentStart, udta.end, [0x6d, 0x65, 0x74, 0x61]); // 'meta'
  if (!meta || meta.contentStart + 4 >= meta.end) return null;

  // 'meta' is a FullBox with 4 bytes of version/flags before child boxes
  const ilst = await findMp4Box(uri, meta.contentStart + 4, meta.end, [0x69, 0x6c, 0x73, 0x74]); // 'ilst'
  if (!ilst) return null;

  const lyr = await findMp4Box(uri, ilst.contentStart, ilst.end, [0xa9, 0x6c, 0x79, 0x72]); // '©lyr'
  if (!lyr) return null;

  const dataBox = await findMp4Box(uri, lyr.contentStart, lyr.end, [0x64, 0x61, 0x74, 0x61]); // 'data'
  if (!dataBox || dataBox.contentStart + 8 >= dataBox.end) return null;

  // 'data' box has 8 bytes (type + locale) before UTF-8 string payload
  const payloadStart = dataBox.contentStart + 8;
  const payloadLen = Math.min(MAX_TAG_READ_BYTES, dataBox.end - payloadStart);
  if (payloadLen <= 0) return null;

  const textBytes = await readFileBytes(uri, payloadStart, payloadLen);
  const lyrics = decodeUtf8(textBytes).trim();
  return lyrics || null;
}

async function findMatchingLrcFile(
  localAudioUri: string,
  title?: string,
  artist?: string
): Promise<string | null> {
  if (!localAudioUri.startsWith('file://')) return null;

  const lastSlash = localAudioUri.lastIndexOf('/');
  if (lastSlash < 0) return null;

  const dir = localAudioUri.slice(0, lastSlash + 1);
  const filename = localAudioUri.slice(lastSlash + 1);
  const stem = filename.replace(/\.[^/.]+$/, '');

  const candidates = new Set<string>();
  if (stem) {
    candidates.add(`${dir}${stem}.lrc`);
    candidates.add(`${dir}${stem}.LRC`);
  }

  const cleanTitle = (title || '').replace(/[\\/:*?"<>|]/g, '').trim();
  const cleanArtist = (artist || '').replace(/[\\/:*?"<>|]/g, '').trim();
  if (cleanTitle && cleanTitle.toLowerCase() !== 'unknown track') {
    if (cleanArtist && cleanArtist.toLowerCase() !== 'unknown artist') {
      candidates.add(`${dir}${encodeURIComponent(`${cleanArtist} - ${cleanTitle}`)}.lrc`);
      candidates.add(`${dir}${cleanArtist} - ${cleanTitle}.lrc`);
    }
    candidates.add(`${dir}${encodeURIComponent(cleanTitle)}.lrc`);
    candidates.add(`${dir}${cleanTitle}.lrc`);
  }

  for (const candidateUri of candidates) {
    try {
      const info = await FileSystem.getInfoAsync(candidateUri);
      if (info.exists && !info.isDirectory) {
        const content = await FileSystem.readAsStringAsync(candidateUri, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        if (content && content.trim().length > 0) {
          return content.trim();
        }
      }
    } catch {
      // Ignore unreadable candidate path
    }
  }

  return null;
}

/**
 * Checks disk for a matching .lrc file or embedded lyrics metadata (ID3v2, FLAC, M4A/MP4)
 * for a local audio track so offline tracks with local lyrics work without network access.
 */
export async function readLocalLyricsForAudioFile(
  localAudioUri: string | null | undefined,
  title?: string,
  artist?: string
): Promise<string | null> {
  if (!localAudioUri || !localAudioUri.startsWith('file://')) {
    return null;
  }

  try {
    // 1. Check matching .lrc sidecar file on disk first
    const sidecarLrc = await findMatchingLrcFile(localAudioUri, title, artist);
    if (sidecarLrc) {
      return sidecarLrc;
    }

    // 2. Check embedded audio metadata tags
    const info = await FileSystem.getInfoAsync(localAudioUri);
    if (!info.exists || info.isDirectory || typeof info.size !== 'number' || info.size < 16) {
      return null;
    }

    const lowerUri = localAudioUri.toLowerCase();
    if (lowerUri.endsWith('.mp3')) {
      return await readId3v2Lyrics(localAudioUri, info.size);
    }
    if (lowerUri.endsWith('.flac')) {
      return await readFlacLyrics(localAudioUri, info.size);
    }
    if (lowerUri.endsWith('.m4a') || lowerUri.endsWith('.mp4') || lowerUri.endsWith('.aac')) {
      return await readMp4Lyrics(localAudioUri, info.size);
    }

    // Probe magic header for files with unknown/missing extension
    const probe = await readFileBytes(localAudioUri, 0, 8);
    if (probe.length >= 3 && probe[0] === 0x49 && probe[1] === 0x44 && probe[2] === 0x33) {
      return await readId3v2Lyrics(localAudioUri, info.size);
    }
    if (probe.length >= 4 && readAscii(probe, 0, 4) === 'fLaC') {
      return await readFlacLyrics(localAudioUri, info.size);
    }
    if (probe.length >= 8 && readAscii(probe, 4, 8) === 'ftyp') {
      return await readMp4Lyrics(localAudioUri, info.size);
    }
  } catch (err) {
    console.warn('[LocalLyricsReader] Failed to read local lyrics:', err);
  }

  return null;
}
