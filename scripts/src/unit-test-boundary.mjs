import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { syncBuiltinESMExports } from 'node:module';

const fixture = process.env.PANCHABINDU_UNIT_FIXTURE;
assert.ok(fixture, 'Tests must run through the isolated fixture runner');
assert.equal(process.cwd(), fixture);
assert.equal(fs.lstatSync(path.join(fixture, '.data')).isSymbolicLink(), false);

/**
 * Loopback is allowed on purpose: a test may stand up its own throwaway mock provider
 * (see `lib/notifications/admin-email.test.ts`, which points RESEND_API_BASE_URL at
 * 127.0.0.1). Nothing that leaves the machine is allowed.
 */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost', '0.0.0.0']);
const isLoopback = (host) => {
  if (host === undefined || host === null) return false;
  const value = String(host).trim().toLowerCase();
  const bare = value.startsWith('[') && value.endsWith(']') ? value.slice(1, -1) : value;
  return LOOPBACK_HOSTS.has(bare) || bare.endsWith('.localhost');
};
const denyNetwork = () => {
  throw new Error('External network is forbidden in isolated unit tests');
};
const guarded = (original) =>
  function (...args) {
    // http.request(url | options[, cb]) — the host lives on the options object,
    // or in the first argument when a URL/string is passed.
    const [first] = args;
    let host;
    if (typeof first === 'string') {
      try {
        host = new URL(first).hostname;
      } catch {
        host = first.replace(/^[a-z]+:\/\//i, '').split(/[/:]/)[0];
      }
    } else if (first instanceof URL) {
      host = first.hostname;
    } else if (first && typeof first === 'object') {
      host = first.hostname ?? first.host;
    }
    if (isLoopback(host)) return original.apply(this, args);
    return denyNetwork();
  };

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  let host;
  try {
    host = typeof input === 'string' ? new URL(input).hostname : input?.url ? new URL(input.url).hostname : input?.hostname;
  } catch {
    host = undefined;
  }
  if (isLoopback(host)) {
    // The mock servers are plain HTTP on loopback; delegate to the real global fetch.
    return realFetch(input, init);
  }
  return denyNetwork();
};

http.request = http.get = guarded(http.request.bind(http));
https.request = https.get = guarded(https.request.bind(https));

const guardedConnect = (original) =>
  function (...args) {
    // Node's http agent sometimes forwards the normalised argument list as a single
    // array, so flatten before reading the host.
    const flat = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
    const [first, second] = flat;
    const host =
      typeof first === 'object' && first !== null
        ? (first.host ?? first.hostname)
        : second;
    if (isLoopback(host)) return original.apply(this, flat);
    return denyNetwork();
  };
net.connect = net.createConnection = guardedConnect(net.connect.bind(net));
tls.connect = guardedConnect(tls.connect.bind(tls));
net.Socket.prototype.connect = guardedConnect(net.Socket.prototype.connect);

syncBuiltinESMExports();
