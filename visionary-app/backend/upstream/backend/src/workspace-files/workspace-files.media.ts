// Container checks for local, private test storage. These do not replace
// hosted inspection or guarantee playback of every contained codec.
function wave(bytes: Buffer): boolean {
  if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.toString('ascii', 8, 12) !== 'WAVE' || bytes.readUInt32LE(4) !== bytes.length - 8) return false;
  let format = false;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const kind = bytes.toString('latin1', offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    offset += 8;
    if (offset + size > bytes.length) return false;
    if (kind === 'fmt ') {
      format = size >= 16 && bytes.readUInt16LE(offset) > 0 && bytes.readUInt16LE(offset + 2) > 0
        && bytes.readUInt32LE(offset + 4) > 0 && bytes.readUInt16LE(offset + 12) > 0;
    }
    if (kind === 'data') return format && size > 0;
    offset += size + (size % 2);
  }
  return false;
}

function mp3(bytes: Buffer): boolean {
  let offset = 0;
  if (bytes.toString('latin1', 0, 3) === 'ID3') {
    if (bytes.length < 10 || ![2, 3, 4].includes(bytes[3])) return false;
    const tag = bytes.subarray(6, 10);
    if (tag.some(octet => octet > 127)) return false;
    offset = 10 + tag.reduce((size, octet) => size * 128 + octet, 0);
    if (bytes[3] === 4 && bytes[5] & 0x10) offset += 10;
  }
  if (offset + 4 > bytes.length || bytes[offset] !== 0xff || (bytes[offset + 1] & 0xe6) !== 0xe2) return false;
  const version = (bytes[offset + 1] >> 3) & 3;
  const index = bytes[offset + 2] >> 4;
  const sampleIndex = (bytes[offset + 2] >> 2) & 3;
  if (version === 1 || index === 0 || index === 15 || sampleIndex === 3) return false;
  const bitrate = (version === 3 ? [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320] :
    [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[index];
  const sampleRate = [44100,48000,32000][sampleIndex] / (version === 3 ? 1 : version === 2 ? 2 : 4);
  const padding = (bytes[offset + 2] >> 1) & 1;
  const frame = Math.floor((version === 3 ? 144000 : 72000) * bitrate / sampleRate) + padding;
  return offset + frame <= bytes.length;
}

function mp4(bytes: Buffer): boolean {
  if (bytes.length < 32 || bytes.toString('latin1', 4, 8) !== 'ftyp') return false;
  let media = false, movie = false;
  for (let offset = 0; offset < bytes.length;) {
    if (offset + 8 > bytes.length) return false;
    const kind = bytes.toString('latin1', offset + 4, offset + 8);
    let size = bytes.readUInt32BE(offset), header = 8;
    if (size === 1) {
      if (offset + 16 > bytes.length || bytes.readUInt32BE(offset + 8) !== 0) return false;
      header = 16;
      size = bytes.readUInt32BE(offset + 12);
    } else if (!size) size = bytes.length - offset;
    if (size < header || offset + size > bytes.length || (!offset && size < header + 8)) return false;
    if (kind === 'mdat' && size > header) media = true;
    if (kind === 'moov' && size > header) movie = true;
    offset += size;
  }
  return movie && media;
}

function webm(bytes: Buffer): boolean {
  if (bytes.length < 24 || bytes.readUInt32BE(0) !== 0x1a45dfa3) return false;
  const header = bytes.subarray(0, 4096);
  const type = header.indexOf(Buffer.from([0x42,0x82,0x84,0x77,0x65,0x62,0x6d]));
  const segment = header.indexOf(Buffer.from([0x18,0x53,0x80,0x67]));
  return type >= 5 && segment >= type + 7 && segment + 5 < bytes.length;
}

export function recognizedWorkspaceMedia(type: string, bytes: Buffer): boolean {
  switch (type) {
    case 'audio/mpeg': return mp3(bytes);
    case 'audio/wav': return wave(bytes);
    case 'video/mp4': return mp4(bytes);
    case 'video/webm': return webm(bytes);
    default: return false;
  }
}
