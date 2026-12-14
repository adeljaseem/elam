-- ELAM 2.5.0: durable Razorpay webhook inbox and retry leases.
-- Apply after 011. Enqueuing does not confirm a payment or change inventory.
-- Only the server service_role can use these functions or inspect the inbox.
begin;

create table public.elam_razorpay_inbox (
 event_key text primary key check(event_key ~ '^[A-Za-z0-9_:-]{1,240}$'),
 payload_hash text not null check(payload_hash ~ '^[0-9a-f]{64}$'),
 payment_id text not null check(payment_id ~ '^pay_[A-Za-z0-9]{6,80}$'),
 event_type text not null check(event_type in (
  'payment.captured','payment.authorized','payment.failed','order.paid',
  'refund.created','refund.processed','refund.failed')),
 mode text not null check(mode in ('test','live')),
 state text not null default 'pending' check(state in ('pending','processing','done')),
 attempts integer not null default 0 check(attempts>=0),
 next_attempt timestamptz not null default now(),
 lease_id uuid,
 lease_until timestamptz,
 received_at timestamptz not null default now(),
 last_error text check(last_error is null or length(last_error)<=120),
 processed_at timestamptz,
 constraint elam_inbox_lease_state check(
  (state='processing' and lease_id is not null and lease_until is not null)
  or (state<>'processing' and lease_id is null and lease_until is null)),
 constraint elam_inbox_processed_state check(
  (state='done' and processed_at is not null)
  or (state<>'done' and processed_at is null))
);
create index elam_razorpay_inbox_due on public.elam_razorpay_inbox(next_attempt,received_at)
 where state='pending';
create index elam_razorpay_inbox_leases on public.elam_razorpay_inbox(lease_until)
 where state='processing';
alter table public.elam_razorpay_inbox enable row level security;
revoke all on public.elam_razorpay_inbox from public,anon,authenticated,service_role;
grant select on public.elam_razorpay_inbox to service_role;

create function public.elam_gateway_enqueue(
 p_event_key text,p_payload_hash text,p_payment_id text,p_event_type text,p_mode text)
returns void language plpgsql security definer set search_path='' as $$
declare previous public.elam_razorpay_inbox%rowtype;
begin
 if p_event_key is null or p_event_key !~ '^[A-Za-z0-9_:-]{1,240}$'
  or p_payload_hash is null or p_payload_hash !~ '^[0-9a-f]{64}$'
  or p_payment_id is null or p_payment_id !~ '^pay_[A-Za-z0-9]{6,80}$'
  or p_event_type is null or p_event_type not in (
   'payment.captured','payment.authorized','payment.failed','order.paid',
   'refund.created','refund.processed','refund.failed')
  or p_mode is null or p_mode not in ('test','live') then
  raise exception 'Invalid payment event';
 end if;
 insert into public.elam_razorpay_inbox(event_key,payload_hash,payment_id,event_type,mode)
 values(p_event_key,p_payload_hash,p_payment_id,p_event_type,p_mode)
 on conflict(event_key) do nothing;
 if not found then
  select * into strict previous from public.elam_razorpay_inbox where event_key=p_event_key for update;
  if previous.payload_hash is distinct from p_payload_hash or previous.payment_id is distinct from p_payment_id
   or previous.event_type is distinct from p_event_type or previous.mode is distinct from p_mode then
   raise exception 'Payment event was already used for different details';
  end if;
  -- Retransmission never resets a lease, retry delay or completed result.
 end if;
end $$;

create function public.elam_gateway_inbox_claim(p_event_key text,p_lease uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job public.elam_razorpay_inbox%rowtype; at_time timestamptz:=clock_timestamp();
begin
 if p_lease is null or (p_event_key is not null and p_event_key !~ '^[A-Za-z0-9_:-]{1,240}$') then
  raise exception 'Invalid payment event lease';
 end if;
 select * into job from public.elam_razorpay_inbox
 where (p_event_key is null or event_key=p_event_key)
  and ((state='pending' and next_attempt<=at_time)
   or (state='processing' and lease_until<=at_time))
 order by received_at,event_key
 limit 1 for update skip locked;
 if not found then return null; end if;
 update public.elam_razorpay_inbox set state='processing',lease_id=p_lease,
  lease_until=at_time+interval '90 seconds',
  attempts=case when attempts<2147483647 then attempts+1 else attempts end
 where event_key=job.event_key returning * into job;
 return to_jsonb(job);
end $$;

create function public.elam_gateway_inbox_finish(p_event_key text,p_lease uuid,p_success boolean,p_error text)
returns void language plpgsql security definer set search_path='' as $$
declare job public.elam_razorpay_inbox%rowtype; at_time timestamptz:=clock_timestamp();
 delay_minutes integer; safe_error text;
begin
 if p_event_key is null or p_event_key !~ '^[A-Za-z0-9_:-]{1,240}$' or p_lease is null or p_success is null then
  raise exception 'Invalid payment event lease result';
 end if;
 select * into job from public.elam_razorpay_inbox
 where event_key=p_event_key and state='processing' and lease_id=p_lease for update;
 if not found then return; end if;
 if p_success then
  update public.elam_razorpay_inbox set state='done',lease_id=null,lease_until=null,
   last_error=null,processed_at=at_time where event_key=p_event_key;
 else
  -- Do not persist raw provider/network exceptions, customer details or keys.
  safe_error:=case when p_error in ('configuration_unavailable','mode_mismatch',
   'provider_unavailable','database_unavailable') then p_error
   else 'payment_verification_unavailable' end;
  delay_minutes:=least(60,power(2,least(greatest(job.attempts-1,0),6))::integer);
  update public.elam_razorpay_inbox set state='pending',lease_id=null,lease_until=null,
   next_attempt=at_time+make_interval(mins=>delay_minutes),last_error=safe_error,processed_at=null
  where event_key=p_event_key;
 end if;
end $$;

revoke all on function public.elam_gateway_enqueue(text,text,text,text,text),
 public.elam_gateway_inbox_claim(text,uuid),public.elam_gateway_inbox_finish(text,uuid,boolean,text)
 from public,anon,authenticated;
grant execute on function public.elam_gateway_enqueue(text,text,text,text,text),
 public.elam_gateway_inbox_claim(text,uuid),public.elam_gateway_inbox_finish(text,uuid,boolean,text)
 to service_role;

commit;
