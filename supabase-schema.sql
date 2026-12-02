-- RancangRAB Persistent Storage Schema for Supabase
-- Run this SQL once in your Supabase SQL Editor to enable permanent persistence
-- for user accounts, projects, RAB/WBS, accounting, loan ledger, dual control, and audit logs.

CREATE TABLE IF NOT EXISTS public.rancangrab_app_state (
  store_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_rancangrab_app_state_store_key_unique
  ON public.rancangrab_app_state (store_key);

CREATE INDEX IF NOT EXISTS idx_rancangrab_app_state_updated_at
  ON public.rancangrab_app_state (updated_at DESC);

ALTER TABLE public.rancangrab_app_state ENABLE ROW LEVEL SECURITY;

-- Allow backend / configured client access using project anon/publishable key.
-- Note: For stricter production setups, use a server-side service role key and restrict anon access.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'rancangrab_app_state'
      AND policyname = 'rancangrab_app_state_rw'
  ) THEN
    CREATE POLICY rancangrab_app_state_rw
      ON public.rancangrab_app_state
      FOR ALL
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
