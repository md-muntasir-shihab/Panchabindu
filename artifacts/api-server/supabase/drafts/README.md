# Unreviewed print v2 SQL — do not deploy

These files are drafts, not runnable migrations. They are kept outside `migrations/` so
migration discovery cannot run either the forward SQL or the destructive rollback.
The forward script makes an unsupported assumption when classifying historical discounts;
the rollback lacks a COMMIT and would remove feature data. Neither is connected to the
application's runtime-state persistence. Review the design, historical data handling,
permissions, deployment and recovery procedures; then test forward and rollback on a
disposable production-like database before proposing any migration. Never execute these
scripts on production in their present form.
