// Shared output contract: ordinary, progressive MP4 with one H.264 track
// and at most one AAC track. This is structural validation, not full decoding.
export const videoSourceLimit = 150 * 1024 * 1024;
export const videoDurationLimit = 120;
export const videoEdgeLimit = 1280;

type Box = { type: string; start: number; end: number; offset: number };
export function inspectOptimizedVideo(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let count = 0;
  const fail = (): never => { throw Error('Video must be an optimized, metadata-free H.264/AAC MP4.'); };
  const u32 = (p: number) => view.getUint32(p);
  const word = (p: number) => String.fromCharCode(...bytes.subarray(p, p + 4));
  function boxes(start: number, end: number, allowed: string[]): Box[] {
    const result: Box[] = [];
    for (let p = start; p < end;) {
      if (end - p < 8 || ++count > 10000) fail();
      let size = u32(p), header = 8;
      if (size === 1) {
        if (end - p < 16) fail();
        const big = view.getBigUint64(p + 8);
        if (big > BigInt(end - p)) fail();
        size = Number(big); header = 16;
      } else if (size === 0) size = end - p;
      const type = word(p + 4);
      if (size < header || size > end - p || !allowed.includes(type)) fail();
      // Padding must not conceal arbitrary payloads.
      if (type === 'free' && bytes.subarray(p + header, p + size).some(b => b !== 0)) fail();
      result.push({ type, start: p + header, end: p + size, offset: p });
      p += size;
    }
    return result;
  }
  const one = (list: Box[], type: string): Box => {
    const found = list.filter(b => b.type === type);
    if (found.length !== 1) return fail();
    return found[0];
  };
  function timestamps(box: Box, needsDuration: boolean) {
    const p = box.start, version = bytes[p], wide = version === 1;
    if (version !== 0 && version !== 1) fail();
    const timeOffset = wide ? 20 : 12;
    if (box.end - p < timeOffset + (needsDuration ? (wide ? 12 : 8) : 0)) fail();
    // Creation and modification timestamps must both be zero.
    if (bytes.subarray(p + 4, p + timeOffset).some(b => b !== 0)) fail();
    if (needsDuration) {
      const scale = u32(p + timeOffset);
      const duration = wide ? Number(view.getBigUint64(p + timeOffset + 4)) : u32(p + timeOffset + 4);
      if (!scale || !duration || duration / scale > videoDurationLimit + 1) fail();
    }
  }
  const top = boxes(0, bytes.length, ['ftyp', 'moov', 'free', 'mdat']);
  const brand = one(top, 'ftyp'), movie = one(top, 'moov'), data = one(top, 'mdat');
  if (brand.offset !== 0 || brand.end - brand.start < 8 || movie.offset >= data.offset || data.end <= data.start) fail();
  const movieBoxes = boxes(movie.start, movie.end, ['mvhd', 'trak', 'udta']);
  // FFmpeg may emit an empty iTunes metadata directory even in bitexact mode.
  // Accept only the exact empty directory, never arbitrary metadata tags.
  const emptyDirectory = '000000356d657461000000000000002168646c7200000000000000006d6469726170706c00000000000000000000000008696c7374';
  for (const b of movieBoxes.filter(b => b.type === 'udta')) {
    if (b.end - b.start !== emptyDirectory.length / 2 || Array.from(bytes.subarray(b.start, b.end), n => n.toString(16).padStart(2, '0')).join('') !== emptyDirectory) fail();
  }
  timestamps(one(movieBoxes, 'mvhd'), true);
  const tracks = movieBoxes.filter(b => b.type === 'trak');
  if (tracks.length < 1 || tracks.length > 2) fail();
  let width = 0, height = 0, audio = false;
  for (const track of tracks) {
    const children = boxes(track.start, track.end, ['tkhd', 'edts', 'mdia']);
    timestamps(one(children, 'tkhd'), false);
    for (const edit of children.filter(b => b.type === 'edts')) boxes(edit.start, edit.end, ['elst']);
    const media = one(children, 'mdia');
    const fields = boxes(media.start, media.end, ['mdhd', 'hdlr', 'minf']);
    timestamps(one(fields, 'mdhd'), true);
    const handler = one(fields, 'hdlr');
    if (handler.end - handler.start < 24) fail();
    const kind = word(handler.start + 8);
    // Do not accept arbitrary stream handler names (which could contain PII).
    const name = new TextDecoder().decode(bytes.subarray(handler.start + 24, handler.end)).replace(/\0+$/, '');
    if (kind === 'vide' ? name !== 'VideoHandler' && name !== '' : kind === 'soun' ? name !== 'SoundHandler' && name !== '' : true) fail();
    const minf = one(fields, 'minf');
    const minFields = boxes(minf.start, minf.end, ['vmhd', 'smhd', 'dinf', 'stbl']);
    const dinf = one(minFields, 'dinf');
    const dref = one(boxes(dinf.start, dinf.end, ['dref']), 'dref');
    if (dref.end - dref.start < 8 || u32(dref.start + 4) !== 1) fail();
    const ref = one(boxes(dref.start + 8, dref.end, ['url ']), 'url ');
    if (ref.end - ref.start !== 4 || u32(ref.start) !== 1) fail();
    const stbl = one(minFields, 'stbl');
    const tables = boxes(stbl.start, stbl.end, ['stsd', 'stts', 'stsc', 'stsz', 'stco', 'co64', 'ctts', 'stss', 'sgpd', 'sbgp', 'sdtp']);
    const stsd = one(tables, 'stsd');
    if (stsd.end - stsd.start < 8 || u32(stsd.start + 4) !== 1) fail();
    const sample = one(boxes(stsd.start + 8, stsd.end, [kind === 'vide' ? 'avc1' : 'mp4a']), kind === 'vide' ? 'avc1' : 'mp4a');
    if (kind === 'vide') {
      if (width || sample.end - sample.start < 78) fail();
      width = view.getUint16(sample.start + 24);
      height = view.getUint16(sample.start + 26);
      if (!width || !height || width % 2 || height % 2 || Math.max(width, height) > videoEdgeLimit) fail();
      one(boxes(sample.start + 78, sample.end, ['avcC', 'pasp', 'colr', 'btrt', 'clap']), 'avcC');
    } else {
      if (audio || sample.end - sample.start < 28) fail();
      audio = true;
      one(boxes(sample.start + 28, sample.end, ['esds', 'btrt']), 'esds');
    }
  }
  if (!width) fail();
  return { width, height, audio };
}
