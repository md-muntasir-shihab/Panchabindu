# Low-risk security baseline — 2026-12-13

## Supabase (applied live)

Migration `0013_future_public_objects_least_privilege.sql` removes automatic browser-role
privileges on **future** public tables and sequences created by `postgres`.
Existing table grants, RLS policies, data, buckets and service_role defaults are untouched.
New migrations that intentionally expose tables to browsers must explicitly grant the
required privileges and enable RLS with appropriate policies. This does not automatically
enable RLS on future tables and does not change defaults for other object owners.
Function EXECUTE defaults are unchanged; future RPCs still need explicit access review.

Verification after applying: runtime row count 1; storage object count 27;
public tables without RLS 0. The public table/sequence defaults retain only postgres
and service_role. These are metadata checks, not an end-to-end checkout test.
Existing protections confirmed: runtime table and privileged runtime RPCs are service-only;
private evidence/staging buckets remain private with upload size and MIME limits.

Rollback to the exact previously observed defaults (not recommended):

```sql
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL PRIVILEGES ON TABLES TO anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT ALL PRIVILEGES ON SEQUENCES TO anon, authenticated;
```

## Vercel / API (requires deployment of this branch)

Add `frame-ancestors 'self'` to CSP and `X-Frame-Options: SAMEORIGIN`.
This prevents foreign sites embedding the app for clickjacking while allowing same-origin
print iframes. External embedding of the production store is intentionally no longer
supported. Development API responses omit these restrictions for hosted dev previews.
Vercel-hosted previews use the edge headers too and cannot be embedded cross-origin.
Existing CSP script/connect allowances, routes, payment/courier webhooks, cron paths,
login flows and public storefront access are unchanged.

No firewall rules, bot challenges, country restrictions, preview authentication or paid
features were changed: the connected Vercel toolset does not expose those controls.
No tighter rate limits or Auth/session changes were made without flow-specific testing.

Validation: security baseline contracts, Vercel bundle contracts and hero stability tests.
These are source/configuration tests, not live browser or attack testing. After production
deployment, verify response headers and test admin/customer login, print preview, images,
checkout and webhooks. Roll back framing protection by reverting the two header changes
in vercel.json and app.ts and redeploying.
