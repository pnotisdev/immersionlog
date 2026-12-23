// Asks Mozilla whether it already has the version in extension/manifest.json, so the workflow in
// .github/workflows/firefox-addon.yml only sends new ones. Checks the Mozilla key on the way. Sends nothing.
import { createHmac, randomUUID } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";

const { AMO_JWT_ISSUER: issuer, AMO_JWT_SECRET: secret, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
const api = process.env.AMO_BASE_URL || "https://addons.mozilla.org/api/v5/";
const manifest = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8"));
const { version } = manifest;
const SECRETS = "Settings → Secrets and variables → Actions";

const missing = [!issuer && "AMO_JWT_ISSUER", !secret && "AMO_JWT_SECRET"].filter(Boolean);
const hasKey = missing.length === 0;

/** Mozilla's sign-in: a token signed with the key, good for one minute. */
function authorization() {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: issuer, jti: randomUUID(), iat: now, exp: now + 60 })}`;
  return `JWT ${unsigned}.${createHmac("sha256", secret).update(unsigned).digest("base64url")}`;
}

function finish(send, message) {
  console.log(message);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${message}\n`);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `send=${send}\n`);
}

function fail(message) {
  console.log(`::error::${message}`);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${message}\n`);
  process.exitCode = 1;
}

const id = encodeURIComponent(manifest.browser_specific_settings.gecko.id);
let status;
let detail = "";
try {
  const res = await fetch(new URL(`addons/addon/${id}/versions/v${version}/`, api), {
    headers: hasKey ? { Authorization: authorization() } : {},
    signal: AbortSignal.timeout(30_000),
  });
  status = res.status;
  detail = ((await res.json().catch(() => null))?.detail ?? "").replace(/\.$/, "");
} catch (error) {
  detail = error.cause?.message || error.message;
}

if (status === 200) {
  finish(false, `Mozilla already has ${version}, so nothing was sent. ${hasKey ? "The Mozilla key works." : "The Mozilla key isn't set up yet."}`);
} else if (status === 401 && !hasKey) {
  // Mozilla's answer for a version that exists but isn't public yet.
  finish(false, `Mozilla already has ${version} and hasn't published it yet, so nothing was sent. The Mozilla key isn't set up yet.`);
} else if (status === 404 && hasKey) {
  finish(true, `Mozilla doesn't have ${version} yet.`);
} else if (status === 404) {
  fail(`${version} can't be sent without the Mozilla key. Add ${missing.join(" and ")} under ${SECRETS}, then run this again.`);
} else if (status === 401) {
  fail(`Mozilla didn't accept the key (${detail}). Check AMO_JWT_ISSUER and AMO_JWT_SECRET under ${SECRETS}.`);
} else if (status === 403) {
  fail(`This Mozilla account can't see ${version}. The key has to come from an account that owns the add-on.`);
} else {
  fail(`Couldn't ask Mozilla about ${version} (${[status, detail].filter(Boolean).join(": ")}). Nothing was sent. Run this again later.`);
}
