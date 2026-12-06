-- Shared fixed-window rate limiter for serverless (replaces per-instance memory counts).
-- Called server-side only via supabase.rpc('rate_limit_hit', ...) with the service-role key.
create table if not exists public.rate_limit (
  key          text primary key,
  window_start timestamptz not null,
  hits         integer     not null
);

-- RLS on with no policies: anon/authenticated get nothing; service_role bypasses RLS.
alter table public.rate_limit enable row level security;

create or replace function public.rate_limit_hit(p_key text, p_limit integer, p_window_ms integer)
returns table (allowed boolean, retry_after integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now   timestamptz := clock_timestamp();
  v_win   interval    := make_interval(secs => p_window_ms / 1000.0);
  v_start timestamptz;
  v_hits  integer;
begin
  insert into public.rate_limit as rl (key, window_start, hits)
  values (p_key, v_now, 1)
  on conflict (key) do update set
    window_start = case when rl.window_start + v_win <= v_now then v_now else rl.window_start end,
    hits         = case when rl.window_start + v_win <= v_now then 1 else rl.hits + 1 end
  returning rl.window_start, rl.hits into v_start, v_hits;

  -- Opportunistic cleanup of stale keys (~1% of calls).
  if random() < 0.01 then
    delete from public.rate_limit where window_start < v_now - interval '1 day';
  end if;

  allowed     := v_hits <= p_limit;
  retry_after := case when allowed then 0
                      else greatest(1, ceil(extract(epoch from (v_start + v_win - v_now)))::integer) end;
  return next;
end;
$$;

revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
