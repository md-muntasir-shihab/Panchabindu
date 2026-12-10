// FE <-> API contract-parity guard for the admin panel.
//
// The server validates every write with (mostly strict) zod schemas, so a panel that
// sends a key the schema does not know gets a 400 and the operator only sees a generic
// failure. That is exactly how AD-01 shipped: the bulk-import tab sent `rawPayload`
// while POST /api/admin/vendors requires `content`, and the whole feature was dead.
// Types cannot catch it — these call sites are untyped `fetch(...)` bodies.
//
// This suite parses both sides with the TypeScript compiler API (no regex, no
// network) and fails on: unknown routes, unknown operations, payload keys the server
// schema does not declare (strict or not — both are client/server disagreement), and
// the same key check one level into nested objects. Call sites whose URL, operation
// or body is built dynamically are counted as "unverified", never guessed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const FE_SRC = path.join(REPO_ROOT, 'artifacts/panchabindu/src');
const API_APP = path.join(REPO_ROOT, 'artifacts/api-server/imported/app');
const FETCH_NAMES = new Set(['fetch', 'adminFetch']);
const WRAPPER_NAMES = new Set(['onPostWorkspace', 'postWorkspace']);
/** Workspace wrappers always post to this route with `operation` taken from arg 0. */
const WRAPPER_ROUTE = '/api/admin/workspace';

function walkFiles(dir, exts, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => entry.name.endsWith(ext)) && !/\.test\.[cm]?[jt]sx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function parseSource(file, text) {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, text ?? fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, kind);
}

function collectNodes(sourceFile, predicate) {
  const out = [];
  const visit = (node) => {
    if (predicate(node)) out.push(node);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return out;
}

const isZ = (node) => ts.isIdentifier(node) && node.text === 'z';
const isObjectSchemaCall = (node) =>
  ts.isCallExpression(node) &&
  ts.isPropertyAccessExpression(node.expression) &&
  isZ(node.expression.expression) &&
  node.expression.name.text === 'object' &&
  ts.isObjectLiteralExpression(node.arguments[0]);
const propName = (prop) =>
  prop.name && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) ? prop.name.text : null;
const rel = (file) => path.relative(REPO_ROOT, file).split(path.sep).join('/');
const lineOf = (sourceFile, node) => sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;

/** Top-level `const X = <expr>` initializers, for schemas referenced by name. */
function collectConsts(sourceFile) {
  const consts = new Map();
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.initializer) {
        consts.set(declaration.name.text, declaration.initializer);
      }
    }
  }
  return consts;
}

/**
 * Resolves an expression to what it declares: an object schema literal, a union of
 * alternatives, or null (scalar, external, or unresolvable). `names` collects the
 * modifiers seen on the way (`.strict()`, `.optional()`, ...).
 */
function describeSchema(expr, sourceFile, state) {
  const names = new Set();
  const seen = new Set();
  for (let guard = 0; expr && guard < 24; guard += 1) {
    if (
      ts.isParenthesizedExpression(expr) ||
      ts.isAsExpression(expr) ||
      ts.isNonNullExpression(expr) ||
      ts.isSatisfiesExpression(expr)
    ) {
      expr = expr.expression;
      continue;
    }
    if (ts.isIdentifier(expr)) {
      const initializer = state.consts.get(expr.text);
      if (!initializer || seen.has(expr.text)) return null;
      seen.add(expr.text);
      expr = initializer;
      continue;
    }
    if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression) && ts.isIdentifier(expr.expression.name)) {
      const name = expr.expression.name.text;
      if (!isZ(expr.expression.expression)) return null;
      if (name === 'object') return { literal: expr.arguments[0], names };
      if (name === 'union') return { alternatives: Array.from(expr.arguments), names };
      if (name === 'discriminatedUnion') {
        return { alternatives: Array.from(expr.arguments).slice(1), names };
      }
      names.add(name);
      expr = expr.expression.expression;
      continue;
    }
    return null;
  }
  return null;
}

/** Modifier names applied above a node (`z.object({}).strict()` -> {strict}). */
function modifierNamesAbove(node) {
  const names = new Set();
  let parent = node.parent;
  while (parent && (ts.isPropertyAccessExpression(parent) || ts.isCallExpression(parent))) {
    if (ts.isCallExpression(parent) && ts.isPropertyAccessExpression(parent.expression)) {
      names.add(parent.expression.name.text);
    }
    parent = parent.parent;
  }
  return names;
}

/** `z.literal('x')` / `z.enum(['a', 'b'])` -> the strings it accepts. */
function literalValues(expr) {
  if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression) && isZ(expr.expression.expression)) {
    const name = expr.expression.name.text;
    const first = expr.arguments[0];
    if (name === 'literal' && first && ts.isStringLiteral(first)) return [first.text];
    if (name === 'enum' && first && ts.isArrayLiteralExpression(first)) {
      return Array.from(first.elements)
        .filter((element) => ts.isStringLiteral(element))
        .map((element) => element.text);
    }
  }
  return null;
}

/** Operations declared by one `z.object({ operation: ..., ...key })` literal. */
function operationsOf(literal, names) {
  const operationProp = literal.properties.find(
    (prop) => ts.isPropertyAssignment(prop) && propName(prop) === 'operation'
  );
  if (!operationProp) return null;
  const ops = literalValues(operationProp.initializer);
  if (!ops) return null;
  const keys = new Map();
  for (const prop of literal.properties) {
    const name = propName(prop);
    if (!name || name === 'operation') continue;
    keys.set(name, ts.isPropertyAssignment(prop) ? prop.initializer : null);
  }
  return ops.map((op) => ({ op, keys, strict: names.has('strict') }));
}

/** Every operation every `/api/admin/**` route accepts: url -> op -> { keys, strict }. */
function buildServerContract() {
  const routes = new Map();
  for (const file of walkFiles(API_APP, ['.ts'])) {
    if (path.basename(file) !== 'route.ts') continue;
    const url = '/' + path.relative(API_APP, path.dirname(file)).split(path.sep).join('/');
    if (!url.startsWith('/api/')) continue;
    const sourceFile = parseSource(file);
    const state = { consts: collectConsts(sourceFile) };
    const ops = routes.get(url) ?? new Map();
    for (const call of collectNodes(sourceFile, isObjectSchemaCall)) {
      const declared = operationsOf(call.arguments[0], modifierNamesAbove(call));
      if (!declared) continue;
      for (const entry of declared) {
        entry.file = rel(file);
        entry.line = lineOf(sourceFile, call);
        entry.sourceFile = sourceFile;
        entry.state = state;
        if (!ops.has(entry.op)) ops.set(entry.op, entry);
      }
    }
    routes.set(url, ops);
  }
  return routes;
}

/** Top-level keys of an object literal: name -> initializer (null for shorthand). */
function keysOf(literal) {
  const keys = new Map();
  for (const prop of literal.properties) {
    const name = propName(prop);
    if (name) keys.set(name, ts.isPropertyAssignment(prop) ? prop.initializer : null);
  }
  return keys;
}

/** `'/api/x?y'`, `` `/api/x?${q}` `` -> { url, exact } (exact = no substitution in the path). */
function urlPathOf(argument) {
  if (ts.isStringLiteral(argument) || ts.isNoSubstitutionTemplateLiteral(argument)) {
    return { url: argument.text.split('?')[0], exact: true };
  }
  if (ts.isTemplateExpression(argument)) {
    return { url: argument.head.text.split('?')[0], exact: argument.head.text.includes('?') };
  }
  return null;
}

const unwrap = (expr) => {
  let current = expr;
  while (current && (ts.isParenthesizedExpression(current) || ts.isAsExpression(current))) {
    current = current.expression;
  }
  return current;
};
const stringOf = (expr) => {
  const current = unwrap(expr);
  return current && (ts.isStringLiteral(current) || ts.isNoSubstitutionTemplateLiteral(current))
    ? current.text
    : null;
};
function propertyOf(object, name) {
  if (!object || !ts.isObjectLiteralExpression(object)) return undefined;
  for (const prop of object.properties) {
    if (ts.isPropertyAssignment(prop) && propName(prop) === name) return prop.initializer;
  }
  return undefined;
}

/** Object literal -> { keys: Map<name, initializer|null>, spread }. */
function shapeOf(object) {
  const keys = new Map();
  let spread = false;
  for (const prop of object.properties) {
    const name = propName(prop);
    if (ts.isSpreadAssignment(prop) || !name) spread = true;
    else keys.set(name, ts.isPropertyAssignment(prop) ? prop.initializer : null);
  }
  return { keys, spread };
}

/** Every `fetch(...)`/`adminFetch(...)` and workspace-wrapper call in a FE source file. */
function collectClientRequests(sourceFile) {
  const requests = [];
  for (const call of collectNodes(sourceFile, ts.isCallExpression)) {
    if (!ts.isIdentifier(call.expression)) continue;
    const isFetch = FETCH_NAMES.has(call.expression.text);
    const isWrapper = WRAPPER_NAMES.has(call.expression.text);
    if (!isFetch && !isWrapper) continue;
    const request = { file: rel(sourceFile.fileName), line: lineOf(sourceFile, call) };

    if (isWrapper) {
      const operation = stringOf(call.arguments[0]);
      const payload = unwrap(call.arguments[1]);
      Object.assign(request, {
        kind: 'wrapper',
        url: WRAPPER_ROUTE,
        exactUrl: true,
        method: 'POST',
        operation,
        body: payload && ts.isObjectLiteralExpression(payload) ? payload : null,
      });
      if (!operation) request.state = 'dynamic-operation';
      else if (!request.body) request.state = 'dynamic-body';
      requests.push(request);
      continue;
    }

    const target = urlPathOf(call.arguments[0]);
    if (!target) {
      request.state = 'dynamic-url';
      requests.push(request);
      continue;
    }
    // Scope: the admin API, plus any API an admin panel calls. Storefront/auth calls
    // are other surfaces with their own suites.
    const inScope =
      target.url.startsWith('/api/admin/') ||
      sourceFile.fileName.includes(`${path.sep}components${path.sep}admin${path.sep}`);
    if (!inScope) continue;
    Object.assign(request, { kind: 'fetch', url: target.url, exactUrl: target.exact });
    const options = call.arguments[1];
    const method = stringOf(propertyOf(options, 'method'));
    request.method = (method ?? 'GET').toUpperCase();
    if (request.method === 'GET') {
      request.state = 'no-body';
    } else {
      const bodyInitializer = unwrap(propertyOf(options, 'body'));
      const isStringify =
        bodyInitializer &&
        ts.isCallExpression(bodyInitializer) &&
        ts.isPropertyAccessExpression(bodyInitializer.expression) &&
        bodyInitializer.expression.getText(sourceFile) === 'JSON.stringify';
      const body = isStringify ? unwrap(bodyInitializer.arguments[0]) : bodyInitializer;
      if (body && ts.isObjectLiteralExpression(body)) request.body = body;
      else request.state = 'dynamic-body';
    }
    requests.push(request);
  }
  return requests;
}

/**
 * Reports every FE payload key the server schema does not declare, recursing into
 * nested object literals (two levels). Unions pass when any alternative accepts all
 * keys that were sent.
 */
function compareShapes(shape, entry, label, issues, depth) {
  if (shape.spread) return; // keys come from a variable: not statically verifiable
  for (const key of shape.keys.keys()) {
    if (key === 'operation') continue;
    if (!entry.keys.has(key)) {
      issues.push(
        `${label}: key "${key}" is not declared by the server schema (${entry.file}:${entry.line}) — ` +
          (entry.strict ? 'the strict schema answers 400' : 'the server silently drops it')
      );
      continue;
    }
    if (depth >= 2) continue;
    const initializer = shape.keys.get(key);
    const serverInitializer = entry.keys.get(key);
    if (!initializer || !serverInitializer || !ts.isObjectLiteralExpression(initializer)) continue;
    const nested = describeSchema(serverInitializer, entry.sourceFile, entry.state);
    if (!nested) continue;
    const nestedShape = shapeOf(initializer);
    const alternatives = nested.literal
      ? [nested]
      : (nested.alternatives ?? [])
          .map((alternative) => describeSchema(alternative, entry.sourceFile, entry.state))
          .filter(Boolean);
    const objectAlternatives = alternatives.filter(
      (alternative) => alternative.literal && ts.isObjectLiteralExpression(alternative.literal)
    );
    if (objectAlternatives.length === 0) continue;
    const satisfied = objectAlternatives.some((alternative) => {
      const serverKeys = keysOf(alternative.literal);
      return [...nestedShape.keys.keys()].every((name) => name === 'operation' || serverKeys.has(name));
    });
    if (satisfied) continue;
    const first = objectAlternatives[0];
    compareShapes(
      nestedShape,
      {
        keys: keysOf(first.literal),
        strict: first.names.has('strict'),
        file: entry.file,
        line: entry.line,
        sourceFile: entry.sourceFile,
        state: entry.state,
      },
      `${label}.${key}`,
      issues,
      depth + 1
    );
  }
}

/** Parses both sides and returns { issues, stats }. `mutate(file, text)` is for self-tests. */
function scan({ mutate } = {}) {
  const routes = buildServerContract();
  const stats = { callSites: 0, checkedBodies: 0, unverified: {}, serverOperations: 0, serverRoutes: routes.size };
  for (const ops of routes.values()) stats.serverOperations += ops.size;
  const issues = [];
  const bump = (state) => {
    stats.unverified[state] = (stats.unverified[state] ?? 0) + 1;
  };
  for (const file of walkFiles(FE_SRC, ['.ts', '.tsx'])) {
    const text = fs.readFileSync(file, 'utf8');
    const sourceFile = parseSource(file, mutate ? mutate(rel(file), text) : text);
    for (const request of collectClientRequests(sourceFile)) {
      stats.callSites += 1;
      if (request.state) {
        bump(request.state);
        continue;
      }
      const label = `${request.file}:${request.line} ${request.method} ${request.url}`;
      const ops = routes.get(request.url);
      if (!ops) {
        if (request.exactUrl) issues.push(`${label}: no server route handles this URL`);
        else bump('partial-url');
        continue;
      }
      const bodyShape = shapeOf(request.body);
      const operation = request.operation ?? stringOf(bodyShape.keys.get('operation'));
      if (!operation) {
        bump('dynamic-operation');
        continue;
      }
      const entry = ops.get(operation);
      if (!entry) {
        // Workspace wrappers take a UI action key that the central dispatcher maps onto
        // the real operation, so only keys that are server operations can be checked.
        if (request.kind === 'wrapper') {
          bump('wrapper-dispatch');
          continue;
        }
        issues.push(`${label} {operation:"${operation}"}: unknown operation`);
        continue;
      }
      stats.checkedBodies += 1;
      compareShapes(bodyShape, entry, `${label} {${operation}}`, issues, 0);
    }
  }
  return { issues, stats };
}

let cached = null;
const run = () => (cached ??= scan());

test('every admin panel request matches a server route, operation and payload schema', () => {
  const { issues, stats } = run();
  console.log(
    `[contract-parity] call sites: ${stats.callSites}; operation bodies verified: ${stats.checkedBodies}; ` +
      `server operations: ${stats.serverOperations} across ${stats.serverRoutes} admin routes; ` +
      `unverified: ${JSON.stringify(stats.unverified)}`
  );
  assert.deepEqual(issues, [], `\n - ${issues.join('\n - ')}`);
});

test('the scan is not silently empty', () => {
  const { stats } = run();
  assert.ok(stats.serverRoutes >= 10, `only ${stats.serverRoutes} admin routes parsed`);
  assert.ok(stats.serverOperations >= 60, `only ${stats.serverOperations} server operations parsed`);
  assert.ok(stats.checkedBodies >= 60, `only ${stats.checkedBodies} request bodies verified`);
});

test('the guard catches the AD-01 class of defect (built-in mutation)', () => {
  const panel = 'artifacts/panchabindu/src/components/admin/vendors-bulk-sla-tab.tsx';
  const { issues } = scan({
    mutate: (file, text) => (file === panel ? text.replace('content: rawPayload,', 'rawPayload,') : text),
  });
  const hits = issues.filter((issue) => /\{bulk_import\}/.test(issue) && /"rawPayload"/.test(issue));
  assert.equal(hits.length, 1, `expected exactly one finding for the mutant, got:\n${issues.join('\n')}`);
});
