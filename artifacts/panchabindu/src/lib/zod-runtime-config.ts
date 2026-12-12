// Browser-side zod runtime configuration.
//
// This module must be evaluated before any module that builds a zod schema (it is the
// first import of src/main.tsx). zod reads the `jitless` flag while a schema is being
// constructed, so configuring it afterwards has no effect on schemas that already exist.
import { z } from 'zod';

// The production CSP omits 'unsafe-eval' from script-src, so zod's JIT fast-path
// (`new Function`) can never run in the browser. Left to itself, zod probes for eval
// support while building the first object schema; the browser reports that probe as a
// CSP violation (console error + securitypolicyviolation) even though zod catches the
// throw. Selecting the interpreter explicitly skips both the probe and the compile.
// Parse results are identical — only the code path changes.
z.config({ jitless: true });
