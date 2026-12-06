-- Lock Chart and TutorMessage to the service role. The app only talks to Supabase
-- server-side with the service-role key, which bypasses RLS; with no policies,
-- the anon and authenticated roles can read or write nothing.
-- Rollback: alter table public."Chart" disable row level security; (same for TutorMessage)
alter table public."Chart" enable row level security;
alter table public."TutorMessage" enable row level security;
