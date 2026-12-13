-- Existing tables, sequences, RLS and storage objects are intentionally unchanged.
-- Newly created public objects owned by postgres require explicit browser grants.
-- Backend service_role grants remain unchanged.
BEGIN;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON SEQUENCES FROM PUBLIC, anon, authenticated;
COMMIT;
