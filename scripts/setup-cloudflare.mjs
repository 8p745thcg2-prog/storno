// Idempotent Storno Cloudflare provisioning script (runs in GitHub Actions).
// Creates strictly isolated Storno resources without touching any other project (e.g. 2uno):
//   - D1: storno-db-dev (Preview ONLY) & storno-db-prod (Production ONLY)
//   - R2: storno-contracts-dev (Preview ONLY) & storno-contracts-prod (Production ONLY)
//   - Turnstile widget: Storno (storno.pages.dev, storno.lt, www.storno.lt, 8p745thcg2-prog.github.io)
//   - Cloudflare Pages project: storno (production_branch: main)
// Never prints any secret value to stdout/stderr.
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
if (!ACCOUNT_ID || !API_TOKEN) {
  console.error('Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN');
  process.exit(1);
}

const API_ROOT = 'https://api.cloudflare.com/client/v4';
const API = `${API_ROOT}/accounts/${ACCOUNT_ID}`;

async function cfUrl(method, url, body, { allow404 = false } = {}) {
  const r = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${API_TOKEN}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (allow404 && r.status === 404) return null;
  if (!r.ok || d.success === false) {
    const errs = (d.errors || []).map((e) => `${e.code}: ${e.message}`).join('; ');
    throw new Error(`Cloudflare API ${method} ${url.replace(API_ROOT, '')} failed (${r.status}): ${errs || 'unknown error'}`);
  }
  return d.result;
}

async function cf(method, path, body, opts) {
  return cfUrl(method, `${API}${path}`, body, opts);
}

async function cfRoot(method, path, body, opts) {
  return cfUrl(method, `${API_ROOT}${path}`, body, opts);
}

async function ensureD1(name) {
  const list = (await cf('GET', `/d1/database?name=${encodeURIComponent(name)}`)) || [];
  let db = list.find((x) => x.name === name);
  if (!db) {
    db = await cf('POST', '/d1/database', { name, primary_location_hint: 'weur' });
    console.log(`Created D1 database: ${name}`);
  } else {
    console.log(`Found existing D1 database: ${name}`);
  }
  return db;
}

async function ensureR2(name) {
  const res = await cf('GET', '/r2/buckets');
  const list = (res && res.buckets) || (Array.isArray(res) ? res : []);
  let b = list.find((x) => x.name === name);
  if (!b) {
    b = await cf('POST', '/r2/buckets', { name, locationHint: 'weur' });
    console.log(`Created R2 bucket: ${name}`);
  } else {
    console.log(`Found existing R2 bucket: ${name}`);
  }
  return b;
}

async function ensureTurnstile() {
  const domains = ['storno.pages.dev', 'storno.lt', 'www.storno.lt', '8p745thcg2-prog.github.io'];
  try {
    const list = (await cf('GET', '/challenges/widgets')) || [];
    let w = list.find((x) => x.name === 'Storno');
    if (!w) {
      w = await cf('POST', '/challenges/widgets', {
        name: 'Storno',
        domains,
        mode: 'managed',
      });
      console.log(`Created Turnstile widget "Storno" -> sitekey: ${w.sitekey}`);
    } else {
      const merged = [...new Set([...(w.domains || []), ...domains])];
      w = await cf('PUT', `/challenges/widgets/${w.sitekey}`, {
        name: 'Storno',
        domains: merged,
        mode: w.mode || 'managed',
      });
      console.log(`Updated Turnstile widget "Storno" -> sitekey: ${w.sitekey}`);
    }
    // Fetch full widget details to retrieve secret if available
    const full = await cf('GET', `/challenges/widgets/${w.sitekey}`);
    return { sitekey: full.sitekey, secret: full.secret || null };
  } catch (e) {
    console.warn(`Turnstile step skipped (${e.message})`);
    return { sitekey: null, secret: null };
  }
}

async function ensurePagesProject() {
  let proj = await cf('GET', '/pages/projects/storno', undefined, { allow404: true });
  if (!proj) {
    proj = await cf('POST', '/pages/projects', {
      name: 'storno',
      production_branch: 'main',
    });
    console.log(`Created Cloudflare Pages project: storno (${proj.subdomain})`);
  } else {
    console.log(`Found existing Cloudflare Pages project: storno (${proj.subdomain})`);
  }
  return proj;
}

function buildEnvVars(existingEnvVars, { appEnv, turnstileSecret, testPassword }) {
  const existing = existingEnvVars || {};
  const vars = {
    APP_ENV: { type: 'plain_text', value: appEnv },
    ADMIN_EMAILS: { type: 'plain_text', value: 'info@storno.lt' },
    MAIL_FROM: { type: 'plain_text', value: 'Storno <info@storno.lt>' },
  };
  if (!existing.MASTER_KEY) {
    vars.MASTER_KEY = { type: 'secret_text', value: crypto.randomBytes(32).toString('base64') };
  }
  if (turnstileSecret) {
    vars.TURNSTILE_SECRET = { type: 'secret_text', value: turnstileSecret };
  }
  if (appEnv === 'test' && testPassword) {
    vars.TEST_ACCESS_PASSWORD = { type: 'secret_text', value: testPassword };
  }
  return vars;
}

function runWrangler(args) {
  execFileSync('npx', ['--yes', 'wrangler@3', ...args], {
    stdio: 'inherit',
    env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID, CLOUDFLARE_API_TOKEN: API_TOKEN },
  });
}

async function ensureEmailRouting({
  domain = 'storno.lt',
  fromAddress = 'info@storno.lt',
  destinationEmail = 'andrulyte.v@gmail.com',
} = {}) {
  try {
    const zones = (await cfRoot('GET', `/zones?name=${encodeURIComponent(domain)}&account.id=${encodeURIComponent(ACCOUNT_ID)}`)) || [];
    let zone = zones.find((z) => z.name === domain);
    if (!zone) {
      console.log(`Zone "${domain}" not found; attempting to create it in Cloudflare...`);
      try {
        zone = await cfRoot('POST', '/zones', {
          name: domain,
          account: { id: ACCOUNT_ID },
          type: 'full',
        });
        console.log(`Created Cloudflare zone "${domain}" (${zone.id}, status=${zone.status})`);
      } catch (createErr) {
        console.warn(`Could not create zone "${domain}" (${createErr.message})`);
        return `zone_not_found:${createErr.message}`;
      }
    } else {
      console.log(`Found Cloudflare zone "${domain}" (${zone.id}, status=${zone.status})`);
    }
    if (Array.isArray(zone.name_servers) && zone.name_servers.length) {
      console.log(`ZONE_NAMESERVERS=${zone.name_servers.join(',')}`);
    }

    // 1. Enable Email Routing & configure required MX/SPF DNS records
    const settings = await cfRoot('GET', `/zones/${zone.id}/email/routing`);
    if (!settings?.enabled) {
      await cfRoot('POST', `/zones/${zone.id}/email/routing/dns`, { name: domain });
      console.log(`Enabled Cloudflare Email Routing & DNS records for ${domain}`);
    } else {
      console.log(`Cloudflare Email Routing already enabled for ${domain}`);
    }

    // 2. Ensure destination address exists (Cloudflare sends verification email if newly created)
    const addresses = (await cf('GET', '/email/routing/addresses')) || [];
    let addr = addresses.find((a) => String(a.email || '').toLowerCase() === destinationEmail.toLowerCase());
    if (!addr) {
      addr = await cf('POST', '/email/routing/addresses', { email: destinationEmail });
      console.log(`Created Email Routing destination address: ${destinationEmail} (verification email sent)`);
    } else {
      console.log(`Found Email Routing destination address: ${destinationEmail} (verified=${Boolean(addr.verified)})`);
    }

    // 3. Ensure forwarding rule info@storno.lt -> destinationEmail
    const rules = (await cfRoot('GET', `/zones/${zone.id}/email/routing/rules`)) || [];
    const existingRule = rules.find(
      (r) =>
        Array.isArray(r.matchers) &&
        r.matchers.some((m) => m.type === 'literal' && m.field === 'to' && String(m.value || '').toLowerCase() === fromAddress.toLowerCase())
    );
    if (existingRule) {
      console.log(`Found existing Email Routing rule for ${fromAddress} (enabled=${Boolean(existingRule.enabled)})`);
      return addr?.verified ? 'configured' : 'rule_exists_awaiting_verification';
    }

    try {
      await cfRoot('POST', `/zones/${zone.id}/email/routing/rules`, {
        name: `Forward ${fromAddress}`,
        enabled: true,
        matchers: [{ type: 'literal', field: 'to', value: fromAddress }],
        actions: [{ type: 'forward', value: [destinationEmail] }],
      });
      console.log(`Created Email Routing rule: ${fromAddress} -> ${destinationEmail}`);
      return addr?.verified ? 'configured' : 'created_awaiting_verification';
    } catch (ruleErr) {
      if (!addr?.verified) {
        console.warn(`Email Routing rule deferred until ${destinationEmail} is verified (${ruleErr.message})`);
        return 'awaiting_destination_verification';
      }
      throw ruleErr;
    }
  } catch (e) {
    console.warn(`Email Routing step skipped (${e.message})`);
    return `skipped:${e.message}`;
  }
}

async function main() {
  const devDb = await ensureD1('storno-db-dev');
  const prodDb = await ensureD1('storno-db-prod');
  if (devDb.uuid === prodDb.uuid) throw new Error('Safety abort: dev and prod D1 UUIDs must differ');

  await ensureR2('storno-contracts-dev');
  await ensureR2('storno-contracts-prod');

  const turnstile = await ensureTurnstile();
  const proj = await ensurePagesProject();
  const emailRoutingStatus = await ensureEmailRouting();

  const existingPreviewVars = proj.deployment_configs?.preview?.env_vars || {};
  const existingProdVars = proj.deployment_configs?.production?.env_vars || {};

  const updated = await cf('PATCH', '/pages/projects/storno', {
    production_branch: 'main',
    deployment_configs: {
      preview: {
        compatibility_date: '2025-01-01',
        compatibility_flags: ['nodejs_compat'],
        d1_databases: { DB: { id: devDb.uuid } },
        r2_buckets: { CONTRACTS: { name: 'storno-contracts-dev' } },
        env_vars: buildEnvVars(existingPreviewVars, {
          appEnv: 'test',
          turnstileSecret: turnstile.secret,
          testPassword: process.env.STORNO_TEST_PASSWORD || '',
        }),
      },
      production: {
        compatibility_date: '2025-01-01',
        compatibility_flags: ['nodejs_compat'],
        d1_databases: { DB: { id: prodDb.uuid } },
        r2_buckets: { CONTRACTS: { name: 'storno-contracts-prod' } },
        env_vars: buildEnvVars(existingProdVars, {
          appEnv: 'production',
          turnstileSecret: turnstile.secret,
        }),
      },
    },
  });

  // Strict isolation assertion
  const pDev = updated.deployment_configs?.preview?.d1_databases?.DB?.id;
  const pProd = updated.deployment_configs?.production?.d1_databases?.DB?.id;
  const rDev = updated.deployment_configs?.preview?.r2_buckets?.CONTRACTS?.name;
  const rProd = updated.deployment_configs?.production?.r2_buckets?.CONTRACTS?.name;
  if (pDev !== devDb.uuid || pProd !== prodDb.uuid || pDev === pProd) {
    throw new Error('Safety assertion failed: D1 isolation mismatch');
  }
  if (rDev !== 'storno-contracts-dev' || rProd !== 'storno-contracts-prod') {
    throw new Error('Safety assertion failed: R2 isolation mismatch');
  }
  console.log('Verified strict isolation: preview -> storno-db-dev + storno-contracts-dev | production -> storno-db-prod + storno-contracts-prod');

  // Apply schema to both databases (idempotent CREATE TABLE IF NOT EXISTS)
  console.log('Applying db/schema.sql to storno-db-dev...');
  runWrangler(['d1', 'execute', 'storno-db-dev', '--remote', '--file=db/schema.sql', '--yes']);
  console.log('Applying db/schema.sql to storno-db-prod...');
  runWrangler(['d1', 'execute', 'storno-db-prod', '--remote', '--file=db/schema.sql', '--yes']);

  console.log('=== STORNO CLOUDFLARE SUMMARY ===');
  console.log(`PAGES_SUBDOMAIN=${updated.subdomain}`);
  console.log(`DEV_D1=storno-db-dev`);
  console.log(`PROD_D1=storno-db-prod`);
  console.log(`DEV_R2=storno-contracts-dev`);
  console.log(`PROD_R2=storno-contracts-prod`);
  console.log(`TURNSTILE_SITEKEY=${turnstile.sitekey || 'NOT_CREATED'}`);
  console.log(`EMAIL_ROUTING_STATUS=${emailRoutingStatus}`);
  console.log(`PREVIEW_HAS_TEST_PASSWORD=${!!updated.deployment_configs?.preview?.env_vars?.TEST_ACCESS_PASSWORD}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
