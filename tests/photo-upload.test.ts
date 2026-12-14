import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { preparePhotoUpload, readPhotoHeader, PHOTO_SOURCE_LIMIT } from '../src/lib/photo-upload';

// Small structural fixtures exercise the header gate without browser globals.
// Actual image decoding, orientation and compression need a browser.
function png(width: number, height: number, animation = false) {
  const buffer = new ArrayBuffer(128), v = new DataView(buffer);
  v.setUint32(0, 0x89504e47); v.setUint32(4, 0x0d0a1a0a);
  const tag = (p: number, s: string) => [...s].forEach((c,i)=>v.setUint8(p+i,c.charCodeAt(0)));
  v.setUint32(8,13);tag(12,'IHDR');v.setUint32(16,width);v.setUint32(20,height);
  if (animation) { v.setUint32(33,8);tag(37,'acTL');tag(57,'IEND'); }
  else tag(37,'IEND');
  return buffer;
}
function webp(animated=false) {
  const bytes=new ArrayBuffer(30),v=new DataView(bytes);
  for (const [offset,s] of [[0,'RIFF'],[8,'WEBP'],[12,'VP8X']] as const) [...s].forEach((c,i)=>v.setUint8(offset+i,c.charCodeAt(0)));
  v.setUint32(4,22,true);v.setUint32(16,10,true);v.setUint8(20,animated?2:0);
  v.setUint8(24,99);v.setUint8(27,49);return bytes;
}
function jpeg() {
  return Uint8Array.from([0xff,0xd8,0xff,0xe0,0,4,0,0,0xff,0xc0,0,11,8,0,60,0,80,1,1,0x11,0,0xff,0xd9]).buffer;
}
test('recognizes supported image headers and dimensions before decoding',()=>{
  assert.deepEqual(readPhotoHeader(png(320,240)),{type:'image/png',width:320,height:240});
  assert.deepEqual(readPhotoHeader(webp()),{type:'image/webp',width:100,height:50});
  assert.deepEqual(readPhotoHeader(jpeg()),{type:'image/jpeg',width:80,height:60});
});
test('rejects animated, malformed and oversized-pixel headers',()=>{
  assert.throws(()=>readPhotoHeader(png(200,200,true)),/Animated/);
  assert.throws(()=>readPhotoHeader(webp(true)),/Animated/);
  assert.throws(()=>readPhotoHeader(new ArrayBuffer(50)),/valid still/);
  assert.throws(()=>readPhotoHeader(png(10000,10000)),/too many pixels/);
  const truncated=png(320,240); new DataView(truncated).setUint32(33,99999);
  assert.throws(()=>readPhotoHeader(truncated),/valid still/);
});
test('rejects mismatched MIME, empty files and excessive source sizes',async()=>{
  await assert.rejects(preparePhotoUpload(new File([png(300,200)],'wrong.jpg',{type:'image/jpeg'})),/valid still/);
  await assert.rejects(preparePhotoUpload(new File([],'empty.png',{type:'image/png'})),/valid still/);
  await assert.rejects(preparePhotoUpload(new File([new Uint8Array(PHOTO_SOURCE_LIMIT+1)],'large.png',{type:'image/png'})),/30 MiB/);
});
test('small-file path preserves bytes; server still decodes and validates the content',async()=>{
  const bytes=png(300,200), f=new File([bytes],'small.png',{type:'image/png'});
  assert.equal(await preparePhotoUpload(f),f);
  const noMime=new File([bytes],'small.png');
  const normalized=await preparePhotoUpload(noMime);
  assert.equal(normalized.type,'image/png');
  assert.deepEqual(await normalized.arrayBuffer(),bytes);
});
test('an existing gallery draft can resume the exact legacy source without re-encoding',async()=>{
  const bytes=png(3000,2000), f=new File([bytes],'original.png',{type:'image/png'});
  const hash=createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
  assert.equal(await preparePhotoUpload(f,hash),f);
});
