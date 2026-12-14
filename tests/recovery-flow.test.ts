import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as formError from '../src/lib/form-error';

function load<T>(path:string,dependencies:Record<string,unknown>):T {
  const compiled=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
  }).outputText;
  const module={exports:{}};
  new Function('require','module','exports',compiled)((name:string)=>{
    assert.ok(Object.hasOwn(dependencies,name),'Unexpected dependency '+name);
    return dependencies[name];
  },module,module.exports);
  return module.exports as T;
}

const origin='https://elam.example.test';
const owner='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
class NextResponse extends Response {
  static redirect(url:URL|string,status=307) {return new NextResponse(null,{status,headers:{Location:String(url)}});}
}
const http=load<typeof import('../src/lib/http')>('../src/lib/http.ts',{
  'server-only':{},'next/server':{NextResponse},'./config':{siteOrigin:()=>origin},
  './form-error':formError,
});

function fixture(options:{grant?:string|null;member?:boolean;otpError?:boolean;redirectType?:string;exchangedUser?:string}={}) {
  const calls={updates:[] as unknown[],verified:[] as unknown[],grants:[] as string[],clears:0,signouts:[] as unknown[],mail:[] as unknown[]};
  const db={auth:{
    verifyOtp:async(input:unknown)=>{calls.verified.push(input);return {error:options.otpError?new Error('invalid'):null};},
    updateUser:async(input:unknown)=>{calls.updates.push(input);return {error:null};},
    signOut:async(input:unknown)=>{calls.signouts.push(input);return {error:null};},
    resetPasswordForEmail:async(email:string,input:unknown)=>{calls.mail.push({email,...input as object});return {error:null};},
    exchangeCodeForSession:async()=>({data:{user:{id:options.exchangedUser??owner},redirectType:options.redirectType??'recovery'},error:null}),
  }};
  const dependencies={
    '@/lib/config':{siteOrigin:()=>origin},
    '@/lib/http':http,
    '@/lib/supabase':{sessionClient:async()=>db,staffIdentity:async()=>options.member===false?null:{user:{id:owner},ready:true}},
    '@/lib/recovery-context':{
      recoveryUser:async()=>options.grant??null,
      clearRecoveryGrant:async()=>{calls.clears++;},
      markRecoveryVerified:async(id:string)=>{calls.grants.push(id);},
    },
    'next/server':{NextResponse},
  };
  const post=load<{POST:(r:Request,c:{params:Promise<{intent:string}>})=>Promise<Response>}>('../src/app/api/session/[intent]/route.ts',dependencies);
  const callback=load<{GET:(r:Request)=>Promise<Response>}>('../src/app/api/session/recovery/callback/route.ts',dependencies);
  return {...post,...callback,calls};
}
function reset(fields:Record<string,string>={},requestOrigin=origin) {
  return new Request(origin+'/api/session/reset',{method:'POST',headers:{Origin:requestOrigin,Accept:'application/json'},
    body:new URLSearchParams({password:'a strong fixture password',confirm:'a strong fixture password',...fields})});
}
const resetContext={params:Promise.resolve({intent:'reset'})};

test('an ordinary administrator session cannot reset a password without recovery proof',async()=>{
  const app=fixture();
  assert.equal((await app.POST(reset(),resetContext)).status,401);
  assert.deepEqual(app.calls.updates,[]);
  const otherUser=fixture({grant:other});
  assert.equal((await otherUser.POST(reset(),resetContext)).status,403);
  assert.deepEqual(otherUser.calls.updates,[]);
});

test('verified recovery grant resets only its administrator and is cleared on completion',async()=>{
  const app=fixture({grant:owner});
  assert.equal((await app.POST(reset(),resetContext)).status,200);
  assert.deepEqual(app.calls.updates,[{password:'a strong fixture password'}]);
  assert.equal(app.calls.clears,1);
  assert.deepEqual(app.calls.signouts,[{scope:'global'}]);
});

test('legacy token hash is verified as recovery and invalid tokens cannot change passwords',async()=>{
  const token='fixture_recovery_token_hash_1234';
  const app=fixture();
  assert.equal((await app.POST(reset({token_hash:token}),resetContext)).status,200);
  assert.deepEqual(app.calls.verified,[{type:'recovery',token_hash:token}]);
  const invalid=fixture({otpError:true});
  assert.equal((await invalid.POST(reset({token_hash:token}),resetContext)).status,401);
  assert.deepEqual(invalid.calls.updates,[]);
  const foreign=fixture({grant:owner});
  assert.equal((await foreign.POST(reset({},'https://foreign.example.test'),resetContext)).status,403);
  assert.deepEqual(foreign.calls.updates,[]);
});

test('PKCE callback grants recovery only after a recovery-type exchange for an allowlisted matching user',async()=>{
  const url=origin+'/api/session/recovery/callback?code=11111111-1111-4111-8111-111111111111';
  const valid=fixture();
  const success=await valid.GET(new Request(url));
  assert.deepEqual(valid.calls.grants,[owner]);
  assert.equal(success.headers.get('Location'),origin+'/admin/recovery?verified=1');
  for(const options of [{redirectType:'signin'},{member:false},{exchangedUser:other}]) {
    const app=fixture(options);
    const response=await app.GET(new Request(url));
    assert.deepEqual(app.calls.grants,[]);
    assert.match(response.headers.get('Location')!,/notice=/);
    assert.deepEqual(app.calls.signouts,[{scope:'local'}]);
  }
});

test('recovery emails use the implemented callback and invalidate an older reset grant',async()=>{
  const app=fixture();
  const response=await app.POST(new Request(origin+'/api/session/recover',{method:'POST',headers:{Origin:origin,Accept:'application/json'},body:new URLSearchParams({email:'owner@example.test'})}),{params:Promise.resolve({intent:'recover'})});
  assert.equal(response.status,200);
  assert.deepEqual(app.calls.mail,[{email:'owner@example.test',redirectTo:origin+'/api/session/recovery/callback'}]);
  assert.equal(app.calls.clears,1);
});
