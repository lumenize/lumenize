#!/usr/bin/env node
/**
 * The deployed test target never reaches production: every swap `test-deploy-config.mjs` makes is
 * checked against the real `wrangler.jsonc`. A local stack's account is checked here too. Run by the package `test` script.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveLocalConfig } from './local-config.mjs';
import { deriveTestDeployConfig, parseJsonc, TEST_ACCOUNT_ID, TEST_DEBUG_ADDED, TEST_ORIGIN, TEST_PERSONA_MAIL_DOMAIN } from './test-deploy-config.mjs';

const NEBULA_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const prod = parseJsonc(readFileSync(resolve(NEBULA_DIR, 'wrangler.jsonc'), 'utf8'));
const KV_ID = 'test-kv-namespace-id';
const ZONE_ID = 'test-zone-id';
const cfg = deriveTestDeployConfig({ workerName: 'test-nebula', kvNamespaceId: KV_ID, zoneId: ZONE_ID });

// Its own Cloudflare account, and a local stack's, never production's.
assert.match(prod.account_id ?? '', /^[0-9a-f]{32}$/, 'production must name its account, or wrangler uses whichever one it remembers');
assert.notEqual(TEST_ACCOUNT_ID, prod.account_id, "the test account must not be production's");
assert.equal(cfg.account_id, TEST_ACCOUNT_ID, 'the test target must deploy to the test account');
for (const containers of [true, false]) {
  const local = parseJsonc(readFileSync(resolve(NEBULA_DIR, deriveLocalConfig({ containers })), 'utf8'));
  assert.equal(local.account_id, TEST_ACCOUNT_ID, "a local stack's model calls must be billed to the test account");
}

// The refresh records: the test target's own namespace, by an explicit id, never production's.
const prodKv = prod.kv_namespaces.find((b) => b.binding === 'REFRESH_TOKEN_KV');
const kv = cfg.kv_namespaces.find((b) => b.binding === 'REFRESH_TOKEN_KV');
assert.ok(typeof kv?.id === 'string' && kv.id.length > 0, 'REFRESH_TOKEN_KV must name an explicit id');
assert.equal(kv.id, KV_ID, "REFRESH_TOKEN_KV must be the test target's namespace");
assert.notEqual(kv.id, prodKv.id, "REFRESH_TOKEN_KV must never be production's namespace");

// Every self-referencing service binding names the worker deployed, never production's `nebula`.
assert.ok(cfg.services.length > 0, 'the instrument needs a service binding to check');
for (const s of cfg.services) assert.equal(s.service, 'test-nebula', `service binding ${s.binding} must name the test worker`);
assert.ok(!JSON.stringify(cfg.services).includes('"nebula"'), 'no service may name "nebula"');

// Its own hosts and origin.
const testHost = new URL(TEST_ORIGIN).hostname;
assert.ok(cfg.routes.length > 0 && cfg.routes.every((r) => r.pattern === testHost || r.pattern.endsWith(`.${testHost}/*`)),
  `every route must sit under ${testHost}`);
assert.equal(cfg.vars.LUMENIZE_ORIGIN, TEST_ORIGIN);

// Its own blob bucket.
assert.ok(!cfg.r2_buckets.some((b) => b.bucket_name === 'nebula-blobs'), "the blob bucket must not be production's");

// Its own certificate zone, never production's.
assert.equal(cfg.vars.CERTIFICATE_ZONE_ID, ZONE_ID, "CERTIFICATE_ZONE_ID must be the test zone's");
assert.notEqual(cfg.vars.CERTIFICATE_ZONE_ID, prod.vars.CERTIFICATE_ZONE_ID, "CERTIFICATE_ZONE_ID must never be production's");
assert.equal(cfg.vars.CERTIFICATE_AUTHORITY, 'lets_encrypt', 'the test target must order from Let\'s Encrypt');
assert.equal(prod.vars.CERTIFICATE_AUTHORITY, 'google', 'production must order from Google Trust Services');

// The Galaxy reset runs on the test target alone.
assert.equal(cfg.vars.GALAXY_RESET, 'on', 'the test target must enable the Galaxy reset');
assert.equal(prod.vars.GALAXY_RESET, 'off', 'production must refuse the Galaxy reset');

// Its own persona mail domain, never production's.
assert.equal(cfg.vars.PERSONA_MAIL_DOMAIN, TEST_PERSONA_MAIL_DOMAIN, "PERSONA_MAIL_DOMAIN must be the test target's");
assert.notEqual(cfg.vars.PERSONA_MAIL_DOMAIN, prod.vars.PERSONA_MAIL_DOMAIN, "PERSONA_MAIL_DOMAIN must never be production's");
// The mail it receives is its own domain's alone, so a test deploy never takes production's catch-all.
assert.deepEqual(cfg.addresses, [`*@${TEST_PERSONA_MAIL_DOMAIN}`], "addresses must be the test target's catch-all alone");
assert.deepEqual(prod.addresses, [`*@${prod.vars.PERSONA_MAIL_DOMAIN}`], "production's addresses must be its persona mail domain's catch-all");

// Its own container application, never one named like production's.
assert.ok(cfg.containers.length > 0, 'the instrument needs a container to check');
for (const c of cfg.containers) {
  assert.equal(c.name, `test-nebula-${c.class_name.toLowerCase()}`, `container ${c.class_name} must name the test worker`);
}

// Production's DEBUG, extended by the namespaces scenarios read through the deployed tail.
assert.equal(cfg.vars.DEBUG, `${prod.vars.DEBUG},${TEST_DEBUG_ADDED}`, "DEBUG must be production's plus the test target's additions");
assert.ok(!prod.vars.DEBUG.split(',').includes(TEST_DEBUG_ADDED), 'the addition must not already be in production');

// Production's observability, unchanged: its Workers Logs is what a deployed run's harness reads.
assert.deepEqual(cfg.observability, prod.observability, "the test target must keep production's observability");
assert.equal(cfg.observability.logs?.enabled, true, "the harness reads Workers Logs, so production's config must keep it on");

// Refuses without a namespace id or a zone id.
assert.throws(() => deriveTestDeployConfig({ workerName: 'test-nebula', kvNamespaceId: '', zoneId: ZONE_ID }), /namespace id/);
assert.throws(() => deriveTestDeployConfig({ workerName: 'test-nebula', kvNamespaceId: KV_ID, zoneId: '' }), /zone id/);

console.log('test-deploy-config selftest: every swap holds');
