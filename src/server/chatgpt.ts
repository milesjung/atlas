import {
  createHash,
  createPublicKey,
  randomBytes,
  randomUUID,
  verify,
} from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Input } from "../contracts";

const issuer = "https://auth.openai.com";
const resource = "https://api.openai.com/v1";
const grant = "chatgpt.tokens.use.direct";
const dynamic = "dynamic_agent_client";
const random = () => randomBytes(32).toString("base64url");
const digest = (value: string) =>
  createHash("sha256").update(value).digest("base64url");

type Registration = { host: string; client?: string; subjectHash?: string };
type Session = {
  generation: string;
  token: string;
  expires: number;
  models: string[];
  stop: AbortController;
};
type Local = { session?: Session; pending?: AbortController; error?: string };
// Next bundles the auth and chat routes separately in the same local process.
const shared = globalThis as typeof globalThis & { atlasChatGPT?: Local };
const local = (shared.atlasChatGPT ??= {} as Local);

function registration() {
  const dir = process.env.ATLAS_DATA_DIR || join(homedir(), ".atlas");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, "chatgpt-registration.json");
  function save(record: Registration) {
    const tmp = path + "." + random();
    writeFileSync(tmp, JSON.stringify(record), { mode: 0o600, flag: "wx" });
    renameSync(tmp, path);
    return record;
  }
  const record: Registration = existsSync(path)
    ? JSON.parse(readFileSync(path, "utf8"))
    : save({ host: "urn:uuid:" + randomUUID() });
  return { record, save };
}

class PlanError extends Error {}
function clear(error?: string) {
  local.session?.stop.abort();
  local.session = undefined;
  local.error = error;
}

export function disconnect() {
  local.pending?.abort();
  local.pending = undefined;
  clear();
}

export function generation() {
  return local.session?.generation;
}
export async function status(): Promise<{
  connected: boolean;
  models: string[];
  error?: string;
}> {
  if (local.session && local.session.expires <= Date.now())
    clear("ChatGPT access expired. Sign in again.");
  return {
    connected: !!local.session,
    models: local.session?.models ?? [],
    error: local.error,
  };
}

async function identity(
  jwt: string,
  client: string,
  nonce: string,
  signal: AbortSignal,
) {
  const [header, payload, signature, ...extra] = jwt.split(".");
  const decode = (s: string) =>
    JSON.parse(Buffer.from(s, "base64url").toString());
  const { alg, kid } = decode(header);
  if (extra.length || alg !== "RS256" || typeof kid !== "string") throw Error();
  const { keys } = await requestJSON(issuer + "/.well-known/jwks.json", {
    signal,
  });
  const key = keys.find((k: { kid: string }) => k.kid === kid);
  if (
    key?.kty !== "RSA" ||
    !verify(
      "RSA-SHA256",
      Buffer.from(header + "." + payload),
      createPublicKey({ key, format: "jwk" }),
      Buffer.from(signature, "base64url"),
    )
  )
    throw Error();
  const id = decode(payload);
  const aud = Array.isArray(id.aud) ? id.aud : [id.aud];
  if (
    id.iss !== issuer ||
    !aud.includes(client) ||
    ((aud.length > 1 || id.azp !== undefined) && id.azp !== client) ||
    id.nonce !== nonce ||
    !Number.isFinite(id.exp) ||
    id.exp * 1000 <= Date.now() ||
    typeof id.sub !== "string" ||
    !id.sub
  )
    throw Error();
  return digest(id.sub);
}

async function requestJSON(url: string, options: RequestInit) {
  const res = await fetch(url, {
    ...options,
    cache: "no-store",
    redirect: "error",
  });
  if (!res.ok)
    throw new PlanError(
      "ChatGPT connection failed (" + res.status + "). Try signing in again.",
    );
  return res.json();
}

export async function begin(origin: string, fresh = false) {
  local.pending?.abort();
  const pending = (local.pending = new AbortController());
  const { record, save } = registration();
  const previous = fresh ? undefined : record.client;
  const state = random(),
    nonce = random(),
    verifier = random(),
    cookie = random();
  let redirect = "";
  let used = false;

  async function exchange(params: URLSearchParams) {
    if (params.has("error"))
      throw new PlanError("ChatGPT authorization was declined or unavailable.");
    const client = params.get("client_id") ?? previous;
    const code = params.get("code");
    if (
      !client ||
      client === dynamic ||
      (previous && previous !== client) ||
      !code ||
      (params.has("iss") && params.get("iss") !== issuer)
    )
      throw Error();
    const signal = AbortSignal.any([
      pending.signal,
      AbortSignal.timeout(30000),
    ]);
    const token = await requestJSON(issuer + "/api/accounts/oauth/token", {
      method: "POST",
      signal,
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: client,
        code_verifier: verifier,
        redirect_uri: redirect,
        resource,
      }),
    });
    const expires = Date.now() + token.expires_in * 1000;
    const subjectHash = await identity(token.id_token, client, nonce, signal);
    if (previous && record.subjectHash !== subjectHash) throw Error();
    if (!token.scope?.split(/\s+/).includes(grant))
      throw new PlanError("ChatGPT plan usage was not granted.");
    if (
      token.token_type?.toLowerCase() !== "bearer" ||
      typeof token.access_token !== "string" ||
      !token.access_token ||
      !Number.isFinite(expires) ||
      expires <= Date.now()
    )
      throw Error();
    const catalog = await requestJSON(resource + "/models", {
      headers: { Authorization: "Bearer " + token.access_token },
      signal,
    });
    const models: string[] = [];
    for (const m of catalog.models) {
      if (m.visibility === "list" && typeof m.slug === "string" && m.slug)
        models.push(m.slug);
    }
    if (!models.length)
      throw new PlanError("No ChatGPT models are available to this account.");
    signal.throwIfAborted();
    save({ host: record.host, client, subjectHash });
    clear();
    local.session = {
      generation: randomUUID(),
      token: token.access_token,
      expires,
      models,
      stop: new AbortController(),
    };
  }

  // Use a short-lived listener outside Next's access logs for OAuth code delivery.
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const url = URL.parse(req.url || "/", origin);
    if (
      used ||
      pending.signal.aborted ||
      req.method !== "GET" ||
      req.headers.host !== new URL(redirect).host ||
      url?.pathname !== "/auth/callback" ||
      url.searchParams.get("state") !== state ||
      !req.headers.cookie?.split(/;\s*/).includes("atlas_oauth=" + cookie)
    ) {
      res.writeHead(400).end("Invalid sign-in attempt.");
      return;
    }
    used = true;
    server.close();
    try {
      await exchange(url.searchParams);
    } catch (error) {
      if (!pending.signal.aborted)
        local.error =
          error instanceof PlanError
            ? error.message
            : "Could not verify ChatGPT access. Sign in again.";
    } finally {
      if (local.pending === pending) local.pending = undefined;
      clearTimeout(timer);
      res
        .writeHead(303, {
          Location: origin + "/",
          "Set-Cookie":
            "atlas_oauth=; HttpOnly; SameSite=Lax; Path=/auth/callback; Max-Age=0",
        })
        .end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const addr = server.address();
  if (!addr || typeof addr === "string" || pending.signal.aborted) {
    server.close();
    throw Error();
  }
  redirect = "http://127.0.0.1:" + addr.port + "/auth/callback";
  const timer = setTimeout(() => pending.abort(), 600000);
  timer.unref();
  pending.signal.addEventListener(
    "abort",
    () => {
      clearTimeout(timer);
      server.close();
    },
    { once: true },
  );
  const query = new URLSearchParams({
    client_id: previous ?? dynamic,
    ext_agent_host_id: record.host,
    response_type: "code",
    redirect_uri: redirect,
    scope: "openid profile email offline_access resource.invoke " + grant,
    resource,
    state,
    nonce,
    code_challenge_method: "S256",
    code_challenge: digest(verifier),
  });
  if (!previous) query.set("agent_name_hint", "Atlas");
  return { url: issuer + "/api/accounts/authorize?" + query, cookie };
}

async function* events(body: ReadableStream<Uint8Array>) {
  let pending = "";
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      pending += decoder.decode(value, { stream: true });
      let split;
      while ((split = /\r?\n\r?\n/.exec(pending))) {
        const frame = pending.slice(0, split.index);
        pending = pending.slice(split.index + split[0].length);
        const data = frame
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5))
          .join("\n")
          .trim();
        if (data && data !== "[DONE]") yield JSON.parse(data);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function* stream(
  input: Input[],
  model: string,
  signal: AbortSignal,
  usage: (u: { input: number; output: number; cached: number }) => void,
): AsyncGenerator<string> {
  const session = local.session;
  await status();
  if (session !== local.session)
    throw new PlanError("ChatGPT connection changed.");
  if (!session || !session.models.includes(model))
    throw new PlanError("Reconnect ChatGPT and check model access.");
  const combined = AbortSignal.any([
    signal,
    session.stop.signal,
    AbortSignal.timeout(600000),
  ]);
  combined.throwIfAborted();
  try {
    const res = await fetch(resource + "/responses", {
      method: "POST",
      signal: combined,
      cache: "no-store",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + session.token,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ model, input, stream: true, store: false }),
    });
    if (res.status === 401 || res.status === 403) {
      if (local.session === session)
        clear("ChatGPT access denied. Sign in again.");
      throw new PlanError("ChatGPT access denied. Sign in again.");
    }
    if (res.status === 429)
      throw new PlanError("ChatGPT usage limit reached. Try again later.");
    if (!res.ok || !res.body)
      throw new PlanError("ChatGPT request failed (" + res.status + ").");
    for await (const e of events(res.body)) {
      combined.throwIfAborted();
      if (
        (e.type === "response.output_text.delta" ||
          e.type === "response.refusal.delta") &&
        typeof e.delta === "string"
      )
        yield e.delta;
      if (e.type === "response.completed") {
        const u = e.response?.usage;
        if (
          Number.isSafeInteger(u?.input_tokens) &&
          Number.isSafeInteger(u.output_tokens)
        )
          usage({
            input: u.input_tokens,
            output: u.output_tokens,
            cached: u.input_tokens_details?.cached_tokens ?? 0,
          });
        return;
      }
      if (
        [
          "response.failed",
          "response.incomplete",
          "response.cancelled",
          "error",
        ].includes(e.type)
      ) {
        const code = e.response?.error?.code ?? e.error?.code ?? e.code;
        if (code === "subscription_sharing_usage_limit_exceeded")
          throw new PlanError("ChatGPT usage limit reached. Try again later.");
        if (code === "subscription_sharing_usage_unavailable")
          throw new PlanError("ChatGPT plan usage is unavailable.");
        throw new PlanError("ChatGPT did not complete the response.");
      }
    }
  } catch (error) {
    if (error instanceof PlanError) throw error;
    signal.throwIfAborted();
  }
  throw new PlanError("ChatGPT stream interrupted.");
}
