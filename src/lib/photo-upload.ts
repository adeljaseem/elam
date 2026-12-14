// Browser-side preparation. Server-side authentication, limits, decoding and
// metadata stripping remain authoritative. No original photo leaves the browser
// until the selected file is small enough for the multipart request.
const MiB = 1024 * 1024;
export const PHOTO_SOURCE_LIMIT = 30 * MiB;
export const PHOTO_UPLOAD_TARGET = 3 * MiB;
export const PHOTO_MAX_PIXELS = 60_000_000;
const MAX_SIDE = 2048;
const RAW_RESUME_LIMIT = 5 * MiB;
const RAW_RESUME_PIXELS = 36_000_000;

export class PhotoPreparationError extends Error {
  constructor(message: string) { super(message); this.name = 'PhotoPreparationError'; }
}
const invalid = () => new PhotoPreparationError('Choose a valid still JPEG, PNG or WebP photograph.');
const animated = () => new PhotoPreparationError('Animated images are not supported. Choose a still photograph.');
export type PhotoHeader = { type: 'image/jpeg' | 'image/png' | 'image/webp'; width: number; height: number };

/** Read dimensions before decoding, and reject animated PNG/WebP instead of
 * accidentally flattening an animation into an apparent still photograph. */
export function readPhotoHeader(bytes: ArrayBuffer): PhotoHeader {
  const v = new DataView(bytes), n = v.byteLength;
  const tag = (p: number, s: string) => p + s.length <= n && [...s].every((c, i) => v.getUint8(p+i) === c.charCodeAt(0));
  const u24 = (p: number) => v.getUint8(p) + 256*v.getUint8(p+1) + 65536*v.getUint8(p+2);
  let info: PhotoHeader | undefined;
  if (n >= 33 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a && v.getUint32(8) === 13 && tag(12, 'IHDR')) {
    info = { type: 'image/png', width: v.getUint32(16), height: v.getUint32(20) };
    for (let p=8; p+12<=n;) {
      const size=v.getUint32(p);
      if (size>n-p-12) throw invalid();
      if (tag(p+4,'acTL') || tag(p+4,'fcTL') || tag(p+4,'fdAT')) throw animated();
      if (tag(p+4,'IEND')) break;
      p+=12+size;
    }
  } else if (n >= 20 && tag(0,'RIFF') && tag(8,'WEBP')) {
    const end=v.getUint32(4,true)+8;
    if (end>n || end<20) throw invalid();
    for (let p=12; p+8<=end;) {
      const size=v.getUint32(p+4,true), q=p+8;
      if (size>end-q) throw invalid();
      if (tag(p,'ANIM') || tag(p,'ANMF')) throw animated();
      if (tag(p,'VP8X') && size>=10) {
        if (v.getUint8(q)&2) throw animated();
        info={type:'image/webp',width:u24(q+4)+1,height:u24(q+7)+1};
      } else if (!info && tag(p,'VP8 ') && size>=10 && v.getUint8(q+3)===0x9d && v.getUint8(q+4)===1 && v.getUint8(q+5)===0x2a) {
        info={type:'image/webp',width:v.getUint16(q+6,true)&0x3fff,height:v.getUint16(q+8,true)&0x3fff};
      } else if (!info && tag(p,'VP8L') && size>=5 && v.getUint8(q)===0x2f) {
        const bits=v.getUint32(q+1,true);
        info={type:'image/webp',width:(bits&0x3fff)+1,height:((bits>>>14)&0x3fff)+1};
      }
      p=q+size+(size&1);
    }
  } else if (n>=4 && v.getUint16(0)===0xffd8) {
    for (let p=2; p+1<n;) {
      if (v.getUint8(p++)!==0xff) throw invalid();
      while (p<n && v.getUint8(p)===0xff) p++;
      if (p>=n) break;
      const marker=v.getUint8(p++);
      if (marker===0xda || marker===0xd9) break;
      if (marker===1 || (marker>=0xd0 && marker<=0xd7)) continue;
      if (p+2>n) throw invalid();
      const size=v.getUint16(p);
      if (size<2 || size>n-p) throw invalid();
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
        if (size<8) throw invalid();
        info={type:'image/jpeg',width:v.getUint16(p+5),height:v.getUint16(p+3)};
        break;
      }
      p+=size;
    }
  }
  if (!info || !info.width || !info.height) throw invalid();
  if (info.width*info.height>PHOTO_MAX_PIXELS || Math.max(info.width,info.height)>16384)
    throw new PhotoPreparationError('This image has too many pixels for safe browser processing. Choose an image up to 60 megapixels and 16,384 pixels per side.');
  return info;
}

function dimensions(width: number, height: number, bound: number) {
  const scale=Math.min(1,bound/Math.max(width,height));
  return [Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale))] as const;
}
async function decode(file: File, header: PhotoHeader) {
  // Request one resize dimension rather than forcing both. This preserves
  // aspect ratio even when EXIF rotates the image. The canvas enforces the
  // final maximum on the actual oriented dimensions.
  if (typeof createImageBitmap==='function') {
    try {
      const resize = Math.max(header.width,header.height)>MAX_SIDE
        ? (header.width>=header.height ? {resizeWidth:MAX_SIDE} : {resizeHeight:MAX_SIDE}) : {};
      const bitmap=await createImageBitmap(file,{imageOrientation:'from-image',resizeQuality:'high',...resize});
      return {image:bitmap,width:bitmap.width,height:bitmap.height,release:()=>bitmap.close()};
    } catch { /* Older mobile browsers can decode through an image element. */ }
  }
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    return {image,width:image.naturalWidth,height:image.naturalHeight,release:()=>URL.revokeObjectURL(url)};
  } catch { URL.revokeObjectURL(url); throw new PhotoPreparationError('The photograph could not be opened. Choose another JPEG, PNG or WebP image.'); }
}
function encode(canvas: HTMLCanvasElement,type:string,quality:number): Promise<Blob|null> {
  return new Promise((resolve,reject)=>{try{canvas.toBlob(resolve,type,quality);}catch(error){reject(error);}});
}
async function hash(bytes: BufferSource) {
  if (!globalThis.crypto?.subtle) throw new PhotoPreparationError('To resume this upload, open ELAM over HTTPS or localhost.');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}

/** Already-small photos are kept byte-for-byte. Existing gallery drafts can
 * resume using their original hash (including pre-compression uploads). */
export async function preparePhotoUpload(file: File, expectedHash?: string): Promise<File> {
  if (file.size<100) throw invalid();
  if (file.size>PHOTO_SOURCE_LIMIT) throw new PhotoPreparationError('Choose an original photograph up to 30 MiB.');
  const bytes=await file.arrayBuffer();
  const header=readPhotoHeader(bytes);
  if (file.type && file.type!==header.type) throw invalid();
  const source=file.type===header.type?file:new File([file],file.name,{type:header.type,lastModified:file.lastModified});
  if (expectedHash && source.size<=RAW_RESUME_LIMIT && header.width*header.height<=RAW_RESUME_PIXELS && await hash(bytes)===expectedHash) return source;
  if (!expectedHash && source.size<=PHOTO_UPLOAD_TARGET && Math.max(header.width,header.height)<=MAX_SIDE) return source;
  const decoded=await decode(source,header);
  const canvas=document.createElement('canvas');
  try {
    if (!decoded.width || !decoded.height) throw invalid();
    const ctx=canvas.getContext('2d');
    if (!ctx) throw new PhotoPreparationError('This browser cannot prepare the image. Try another browser or a smaller photograph.');
    for (const bound of [MAX_SIDE,1600,1280,1024]) {
      const [w,h]=dimensions(decoded.width,decoded.height,bound);
      canvas.width=w; canvas.height=h;
      ctx.drawImage(decoded.image,0,0,w,h);
      for (const quality of [.88,.76,.64]) {
        let blob=await encode(canvas,'image/webp',quality);
        // Some browsers silently return PNG for an unsupported WebP encoder.
        // JPEG fallback composites transparency onto white, not black.
        if (!blob || blob.type!=='image/webp') {
          ctx.globalCompositeOperation='destination-over';
          ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,h);
          ctx.globalCompositeOperation='source-over';
          blob=await encode(canvas,'image/jpeg',quality);
        }
        if (blob && ['image/webp','image/jpeg'].includes(blob.type) && blob.size>=100 && blob.size<=PHOTO_UPLOAD_TARGET) {
          const prepared=new File([blob],blob.type==='image/webp'?'photo.webp':'photo.jpg',{type:blob.type,lastModified:file.lastModified});
          if (expectedHash && await hash(await prepared.arrayBuffer())!==expectedHash)
            throw new PhotoPreparationError('This is not the exact prepared photo for this draft. Select the same original using the original browser, or remove the incomplete draft before starting a new upload.');
          return prepared;
        }
      }
    }
    throw new PhotoPreparationError('The photograph could not be compressed enough. Choose a smaller image.');
  } catch (error) {
    if (error instanceof PhotoPreparationError) throw error;
    throw new PhotoPreparationError('The photograph could not be prepared. Try a smaller image or another browser.');
  } finally { canvas.width=0;canvas.height=0;decoded.release(); }
}
