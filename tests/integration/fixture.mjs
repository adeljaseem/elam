// Isolated QA only. Loopback HTTP stand-ins backed by the actual migrations.
// No live account, credential, network call, or deployed database is used.
import http from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { createHmac, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

export const project = fileURLToPath(new URL('../../', import.meta.url));
export const fixtureConfig = {
  owner: '11111111-1111-4111-8111-111111111111',
  product: '33333333-3333-4333-8333-333333333333',
  pack: '22222222-2222-4222-8222-222222222222',
  publicKey: 'sb_publishable_isolated_fixture_only',
  serviceKey: 'sb_secret_isolated_fixture_only_not_a_real_key',
  keyId: 'rzp_test_fixture000001',
  keySecret: 'isolated-fixture-razorpay-secret-not-real',
  webhookSecret: 'isolated-fixture-webhook-secret-at-least-32-chars',
  bagSecret: 'isolated-fixture-bag-signing-secret-at-least-32-chars',
  maintenanceSecret: 'isolated-fixture-maintenance-secret-at-least-32-chars',
  providerErrorMarker: 'isolated-provider-private-error-body-must-not-be-returned',
};
const q = name => { if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw Error('Unsupported fixture identifier'); return '"' + name + '"'; };
const split = value => { let level = 0, start = 0; const items = []; for (let i = 0; i < value.length; i++) { if (value[i] === '(') level++; if (value[i] === ')') level--; if (value[i] === ',' && level === 0) { items.push(value.slice(start, i)); start = i + 1; } } items.push(value.slice(start)); return items; };
const relations = {
  elam_products: { elam_packs: ['id', 'product_id', true], elam_product_photos: ['id', 'product_id', true] },
  elam_packs: { elam_products: ['product_id', 'id', false] },
  elam_product_photos: { elam_products: ['product_id', 'id', false] },
  elam_upi_orders: { elam_upi_lines: ['id', 'order_id', true] },
  elam_notification_deliveries: { elam_notification_events: ['event_id', 'id', false] },
};
function projection(table, selection = '*', alias = 't', depth = 0) {
  const parts = split(selection), plain = parts.filter(x => !x.includes('('));
  let sql = plain.includes('*') ? 'to_jsonb(' + alias + ')' : plain.length ? 'jsonb_build_object(' + plain.flatMap(x => ["'" + q(x).slice(1, -1) + "'", alias + '.' + q(x)]).join(',') + ')' : "'{}'::jsonb";
  for (const part of parts.filter(x => x.includes('('))) {
    // The notification relationship is a required foreign key, so its !inner
    // projection has the same parent membership as this mapped scalar join.
    const match = /^([a-z_]+)(?:!inner)?\((.*)\)$/.exec(part);
    if (!match) throw Error('Unsupported fixture relation');
    const [_, related, fields] = match, relation = relations[table]?.[related];
    if (!relation || depth > 2) throw Error('Unsupported fixture relation');
    const child = 'r' + depth, doc = projection(related, fields, child, depth + 1);
    const from = ' from public.' + q(related) + ' ' + child + ' where ' + child + '.' + q(relation[1]) + '=' + alias + '.' + q(relation[0]);
    const value = relation[2] ? "coalesce((select jsonb_agg(" + doc + ')' + from + "),'[]'::jsonb)" : '(select ' + doc + from + ')';
    sql += "||jsonb_build_object('" + related + "'," + value + ')';
  }
  return sql;
}
function conditions(url, params, table, alias = 't') {
  const clauses = [];
  for (const [key, value] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset'].includes(key)) continue;
    let col;
    if (key.includes('.')) {
      const [related, column, extra] = key.split('.'), relation = relations[table]?.[related];
      if (extra || !column || !relation || relation[2]) throw Error('Unsupported fixture relation filter');
      col = '(select f.' + q(column) + ' from public.' + q(related) + ' f where f.'
        + q(relation[1]) + '=' + alias + '.' + q(relation[0]) + ')';
    } else col = alias + '.' + q(key);
    if (value === 'is.null') { clauses.push(col + ' is null'); continue; }
    if (value === 'not.is.null') { clauses.push(col + ' is not null'); continue; }
    if (value.startsWith('in.(') && value.endsWith(')')) {
      const values = value.slice(4, -1).split(',').map(v => v.replace(/^"|"$/g, ''));
      clauses.push(col + ' in (' + values.map(v => { params.push(v); return '$' + params.length; }).join(',') + ')'); continue;
    }
    const dot = value.indexOf('.'), operator = value.slice(0, dot), data = value.slice(dot + 1);
    const op = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', ilike: 'ilike', like: 'like', is: 'is' }[operator];
    if (!op || operator === 'is') throw Error('Unsupported fixture filter: ' + operator);
    params.push(data); clauses.push(col + ' ' + op + ' $' + params.length);
  }
  return clauses.length ? ' where ' + clauses.join(' and ') : '';
}
const body = async req => { const parts = []; for await (const p of req) parts.push(p); return Buffer.concat(parts); };

export async function startFixture() {
  const db = await PGlite.create();
  const cfg = fixtureConfig;
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))$$;
    grant usage on schema auth to anon,authenticated,service_role;
    create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));
    alter table storage.objects enable row level security;
    insert into auth.users values('${cfg.owner}');`);
  const migrations = (await readdir(project + 'supabase/migrations')).filter(x => /^\d+.*\.sql$/.test(x)).sort();
  for (const name of migrations) await db.exec(await readFile(project + 'supabase/migrations/' + name, 'utf8'));
  await db.query('insert into public.elam_admins(user_id) values($1)', [cfg.owner]);
  await db.exec(`update public.elam_business set details='{"open":true,"footerCredit":"ELAM from Jannath Food Products"}'::jsonb;
    update public.elam_delivery_regions set enabled=true,postage_paise=500 where state_code='KL';`);
  await db.query("insert into public.elam_products(id,handle,name,kind,description,ingredients,allergens,storage,published) values($1,'fixture-pickle','Fixture Pickle','plant','Isolated integration fixture','Fruit, spice','Mustard','Keep refrigerated',true)", [cfg.product]);
  await db.query("insert into public.elam_packs(id,product_id,name,net_grams,shipping_grams,price_paise,stock_on_hand,active) values($1,$2,'250 g',250,400,8000,30,true)", [cfg.pack, cfg.product]);
  const user = { id: cfg.owner, email: 'fixture@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, created_at: new Date().toISOString(), identities: [] };
  const tokenPart = data => Buffer.from(JSON.stringify(data)).toString('base64url');
  const unsigned = tokenPart({ alg: 'HS256', typ: 'JWT' }) + '.' + tokenPart({ sub: cfg.owner, role: 'authenticated', aud: 'authenticated', aal: 'aal1', exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000), iss: 'isolated-fixture' });
  const accessToken = unsigned + '.' + createHmac('sha256', 'isolated-auth-fixture').update(unsigned).digest('base64url');
  const providerOrders = new Map(), payments = new Map(), refunds = new Map(), providerRequests = [];
  const storageObjects = new Map(), uploadTokens = new Map(), readTokens = new Map();
  let providerCounter = 0, paymentCounter = 0, refundCounter = 0, createRequests = 0;
  const controls = { failNextCreateAfterCommit: false, failNextProviderRead: false, rejectNextProviderStatus: 0, delayNextCheckoutPlaceMs: 0, delayNextQuoteMs: 0, delayNextWebhookEnqueueReplyMs: 0 };
  const respond = (res, status, data, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(data === undefined ? '' : JSON.stringify(data)); };
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/health') return respond(res, 200, { ok: true });
      if (url.pathname.startsWith('/razorpay/v1/')) {
        const path = url.pathname.slice('/razorpay/v1/'.length);
        providerRequests.push({ method: req.method, path, query: url.searchParams.toString() });
        if (req.headers.authorization !== 'Basic ' + Buffer.from(cfg.keyId + ':' + cfg.keySecret).toString('base64')) return respond(res, 401, { error: 'fixture credentials required' });
        // Inject failure before a provider mutation. Private-looking fixture
        // values verify that real HTTP handlers discard provider error bodies.
        if (controls.rejectNextProviderStatus) {
          const status = controls.rejectNextProviderStatus;
          controls.rejectNextProviderStatus = 0;
          if (!Number.isInteger(status) || status < 400 || status > 599) throw Error('Invalid fixture provider rejection');
          return respond(res, status, { error: { code: 'FIXTURE_REJECTION', description: cfg.providerErrorMarker,
            metadata: { key_secret: cfg.keySecret, customer_details: 'Fixture private customer details' } } });
        }
        if (req.method === 'GET' && controls.failNextProviderRead) { controls.failNextProviderRead = false; return respond(res, 503, { error: 'Simulated temporary provider read failure' }); }
        if (path === 'orders' && req.method === 'POST') {
          const input = JSON.parse((await body(req)).toString());
          const order = { ...input, id: 'order_fixture' + String(++providerCounter).padStart(8, '0'), entity: 'order', status: 'created', amount_paid: 0, amount_due: input.amount, attempts: 0, created_at: Math.floor(Date.now() / 1000) };
          providerOrders.set(order.id, order); createRequests++;
          if (controls.failNextCreateAfterCommit) { controls.failNextCreateAfterCommit = false; return respond(res, 503, { error: 'Simulated response loss after provider commit' }); }
          return respond(res, 200, order);
        }
        if (path === 'orders') return respond(res, 200, { entity: 'collection', items: [...providerOrders.values()].filter(x => !url.searchParams.has('receipt') || x.receipt === url.searchParams.get('receipt')) });
        let match;
        if ((match = /^orders\/([^/]+)\/payments$/.exec(path))) return respond(res, 200, { entity: 'collection', items: [...payments.values()].filter(x => x.order_id === match[1]) });
        if ((match = /^orders\/([^/]+)$/.exec(path))) return respond(res, providerOrders.has(match[1]) ? 200 : 404, providerOrders.get(match[1]) || { error: 'Order not found' });
        if ((match = /^payments\/([^/]+)\/refunds$/.exec(path))) return respond(res, 200, { entity: 'collection', items: (refunds.get(match[1]) || []).slice(Number(url.searchParams.get('skip') || 0), Number(url.searchParams.get('skip') || 0) + Number(url.searchParams.get('count') || 100)) });
        if ((match = /^payments\/([^/]+)$/.exec(path))) return respond(res, payments.has(match[1]) ? 200 : 404, payments.get(match[1]) || { error: 'Payment not found' });
        return respond(res, 404, { error: 'Unsupported fixture provider route' });
      }
      if (url.pathname === '/auth/v1/token' && req.method === 'POST') {
        const input = JSON.parse((await body(req)).toString());
        if (input.email !== user.email || input.password !== 'fixture-password-123') return respond(res, 400, { error: 'invalid_grant', error_description: 'Invalid fixture credentials' });
        return respond(res, 200, { access_token: accessToken, refresh_token: 'fixture-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user });
      }
      if (url.pathname === '/auth/v1/user') return respond(res, req.headers.authorization === 'Bearer ' + accessToken ? 200 : 401, req.headers.authorization === 'Bearer ' + accessToken ? user : { error: 'Invalid fixture token' });
      if (url.pathname === '/auth/v1/logout') return respond(res, 200, {});
      // Minimal isolated Storage implementation for photo/video acceptance.
      // Signed upload tokens are scoped to a single immutable private object.
      if (url.pathname.startsWith('/storage/v1/')) {
        const path = url.pathname.slice('/storage/v1/'.length);
        const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,HEAD,POST,PUT,OPTIONS',
          'Access-Control-Allow-Headers': 'content-type,x-upsert,range', 'Access-Control-Expose-Headers': 'Content-Range,Accept-Ranges' };
        if (req.method === 'OPTIONS') { res.writeHead(204,cors); return res.end(); }
        const isService = req.headers.apikey === cfg.serviceKey;
        const send = (status,data) => respond(res,status,data,cors);
        const token = url.searchParams.get('token');
        const store = async (key, upsert) => {
          if (storageObjects.has(key) && !upsert) return send(409,{code:'ResourceAlreadyExists',message:'Object already exists'});
          const [bucket,...parts] = key.split('/');
          const raw = await body(req), type = req.headers['content-type'] || '';
          const file = type.startsWith('multipart/form-data')
            ? [...(await new Response(raw, {headers:{'Content-Type':type}}).formData()).values()].find(v => v instanceof File)
            : new Blob([raw],{type});
          if (!file) return send(400,{message:'File required'});
          const limits = (await db.query('select file_size_limit,allowed_mime_types from storage.buckets where id=$1',[bucket])).rows[0];
          if (!limits || file.size>Number(limits.file_size_limit) || !limits.allowed_mime_types.includes(file.type))
            return send(400,{message:'Invalid storage file'});
          storageObjects.set(key,{bytes:Buffer.from(await file.arrayBuffer()),type:file.type});
          await db.query('insert into storage.objects(bucket_id,name) values($1,$2) on conflict(bucket_id,name) do nothing',[bucket,parts.join('/')]);
          return send(200,{Key:key,Id:randomUUID()});
        };
        const serve = (key) => {
          const object = storageObjects.get(key);
          if (!object) return send(404,{code:'NoSuchKey',message:'Object missing'});
          let bytes=object.bytes, status=200;
          const headers={...cors,'Content-Type':object.type,'Accept-Ranges':'bytes','Cache-Control':'no-store'};
          const match=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
          if (match) {
            const start=Number(match[1]), end=Math.min(bytes.length-1,match[2]?Number(match[2]):bytes.length-1);
            if(start>end){res.writeHead(416,{...cors,'Content-Range':'bytes */'+bytes.length});return res.end();}
            headers['Content-Range']='bytes '+start+'-'+end+'/'+bytes.length;
            bytes=bytes.subarray(start,end+1); status=206;
          }
          res.writeHead(status,{...headers,'Content-Length':bytes.length});
          return res.end(req.method==='HEAD'?undefined:bytes);
        };
        let key;
        if (path.startsWith('object/upload/sign/')) {
          key=path.slice('object/upload/sign/'.length);
          if (req.method==='POST' && isService) {
            const t=randomUUID(); uploadTokens.set(t,key);
            return send(200,{url:'/object/upload/sign/'+key+'?token='+t});
          }
          if (req.method==='PUT' && uploadTokens.get(token)===key) return await store(key,false);
        } else if (path.startsWith('object/sign/')) {
          key=path.slice('object/sign/'.length);
          if (req.method==='POST' && isService && storageObjects.has(key)) {
            const t=randomUUID(); readTokens.set(t,key);
            return send(200,{signedURL:'/object/sign/'+key+'?token='+t});
          }
          if (['GET','HEAD'].includes(req.method) && readTokens.get(token)===key) return serve(key);
        } else if (path.startsWith('object/info/') && req.method==='GET' && isService) {
          key=path.slice('object/info/'.length);
          const object=storageObjects.get(key);
          return object?send(200,{size:object.bytes.length}):send(404,{code:'NoSuchKey',message:'Object missing'});
        } else if (path.startsWith('object/') && isService) {
          key=path.slice('object/'.length);
          if (req.method==='GET') return serve(key);
          if (req.method==='POST') return await store(key,req.headers['x-upsert']==='true');
        }
        return send(403,{message:'Private fixture object'});
      }
      const role = req.headers.apikey === cfg.serviceKey ? 'service_role' : req.headers.apikey === cfg.publicKey ? (req.headers.authorization === 'Bearer ' + accessToken ? 'authenticated' : 'anon') : null;
      if (!role) return respond(res, 401, { message: 'Fixture API key required' });
      if (!url.pathname.startsWith('/rest/v1/')) return respond(res, 404, { message: 'Unsupported fixture path' });
      const raw = ['POST', 'PATCH', 'DELETE'].includes(req.method) ? await body(req) : Buffer.alloc(0);
      const input = raw.length ? JSON.parse(raw.toString()) : {};
      const delayKey = ['/rest/v1/rpc/elam_checkout_place', '/rest/v1/rpc/elam_checkout_place_with_notifications'].includes(url.pathname) ? 'delayNextCheckoutPlaceMs' : url.pathname === '/rest/v1/rpc/elam_upi_quote' ? 'delayNextQuoteMs' : null;
      if (delayKey && controls[delayKey]) { const wait = controls[delayKey]; controls[delayKey] = 0; await new Promise(resolve => setTimeout(resolve, wait)); }
      const data = await db.transaction(async tx => {
        await tx.exec('set local role ' + role);
        await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.aal','aal1',true)", [role === 'authenticated' ? cfg.owner : '']);
        if (url.pathname.startsWith('/rest/v1/rpc/')) {
          const fn = url.pathname.slice('/rest/v1/rpc/'.length);
          if (!/^elam_[A-Za-z0-9_]+$/.test(fn)) throw Error('Unsupported fixture function');
          const keys = Object.keys(input), params = keys.map(k => typeof input[k] === 'object' && input[k] !== null ? JSON.stringify(input[k]) : input[k]);
          const call = 'public.' + q(fn) + '(' + keys.map((k, i) => q(k) + ' => $' + (i + 1)).join(',') + ')';
          if (['elam_public_gallery', 'elam_public_reviews', 'elam_public_gallery_media', 'elam_public_reviews_media'].includes(fn)) return { rpc: true, value: (await tx.query('select * from ' + call, params)).rows };
          return { rpc: true, value: (await tx.query('select ' + call + ' as value', params)).rows[0]?.value ?? null };
        }
        const table = url.pathname.slice('/rest/v1/'.length);
        if (!/^elam_[A-Za-z0-9_]+$/.test(table)) throw Error('Unsupported fixture table');
        const params = [], where = conditions(url, params, table), select = projection(table, url.searchParams.get('select') || '*');
        if (req.method === 'GET' || req.method === 'HEAD') {
          let suffix = '';
          const order = url.searchParams.get('order');
          if (order) suffix += ' order by ' + order.split(',').map(v => { const [col, direction] = v.split('.'); return 't.' + q(col) + (direction === 'desc' ? ' desc' : ' asc'); }).join(',');
          for (const k of ['limit', 'offset']) if (url.searchParams.has(k)) { const n = Number(url.searchParams.get(k)); if (!Number.isSafeInteger(n) || n < 0 || n > 10000) throw Error('Invalid fixture limit'); suffix += ' ' + k + ' ' + n; }
          const result = await tx.query('select ' + select + ' as doc from public.' + q(table) + ' t' + where + suffix, params);
          return { rows: result.rows.map(x => x.doc), count: result.rows.length };
        }
        if (req.method === 'PATCH') {
          const updates = Object.entries(input).map(([k, v]) => { params.push(typeof v === 'object' && v !== null ? JSON.stringify(v) : v); return q(k) + '=$' + params.length; });
          const result = await tx.query('update public.' + q(table) + ' t set ' + updates.join(',') + where + ' returning ' + select + ' as doc', params);
          return { rows: result.rows.map(x => x.doc), count: result.rows.length };
        }
        throw Error('Unsupported fixture REST method: ' + req.method);
      });
      // The insert has committed, but its HTTP response can still be lost or
      // arrive after the webhook's acknowledgement deadline.
      if (url.pathname === '/rest/v1/rpc/elam_gateway_enqueue' && controls.delayNextWebhookEnqueueReplyMs) {
        const delay = controls.delayNextWebhookEnqueueReplyMs;
        controls.delayNextWebhookEnqueueReplyMs = 0;
        await new Promise(resolve => setTimeout(resolve, delay));
      }
      if (data.rpc) return respond(res, 200, data.value === '' ? null : data.value);
      if (req.headers.accept?.includes('application/vnd.pgrst.object+json')) {
        if (data.rows.length !== 1) return respond(res, 406, { code: 'PGRST116', details: `The result contains ${data.rows.length} rows`, message: 'Cannot coerce result to one object' });
        return respond(res, 200, data.rows[0]);
      }
      return respond(res, 200, req.method === 'HEAD' ? undefined : data.rows, { 'Content-Range': data.count ? `0-${data.count - 1}/${data.count}` : '*/0' });
    } catch (error) {
      respond(res, 400, { code: error.code || 'FIXTURE_ERROR', message: error.message, details: null, hint: null });
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {
    db, origin, migrations, controls, providerOrders, payments, refunds, providerRequests,
    get createRequests() { return createRequests; },
    payment(orderId, status = 'captured', overrides = {}) {
      const order = providerOrders.get(orderId); if (!order) throw Error('Fixture provider order missing');
      const value = { id: 'pay_fixture' + String(++paymentCounter).padStart(8, '0'), order_id: orderId, amount: order.amount, currency: 'INR', status, captured: ['captured', 'refunded'].includes(status), amount_refunded: 0, ...overrides };
      payments.set(value.id, value);
      if (value.captured) { order.status = 'paid'; order.amount_paid = order.amount; order.amount_due = 0; }
      return value;
    },
    refund(paymentId, amount, status = 'processed') {
      const payment = payments.get(paymentId); if (!payment) throw Error('Fixture payment missing');
      const value = { id: 'rfnd_fixture' + String(++refundCounter).padStart(8, '0'), payment_id: paymentId, amount, status };
      refunds.set(paymentId, [...(refunds.get(paymentId) || []), value]);
      payment.amount_refunded = (refunds.get(paymentId) || []).filter(x => x.status === 'processed').reduce((sum, x) => sum + x.amount, 0);
      if (payment.amount_refunded === payment.amount) payment.status = 'refunded';
      return value;
    },
    async close() { await new Promise(resolve => server.close(resolve)); await db.close(); },
  };
}
