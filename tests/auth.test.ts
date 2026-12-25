import { sessionHeaders } from "../src/server/guard";
import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { POST, DELETE } from "../src/app/api/auth/route";
import { disconnect, status, stream } from "../src/server/chatgpt";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const issuer = "https://auth.openai.com";
const origin = "http://127.0.0.1:3000";
const send = (method = "POST", source = origin) =>
  new Request(origin + "/api/auth", {
    method,
    headers: {
      cookie: sessionHeaders()["Set-Cookie"].split(";")[0],
      host: "127.0.0.1:3000",
      origin: source,
    },
  });
const localFetch = globalThis.fetch;
const provider = vi.fn<typeof fetch>();
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atlas-auth-"));
  vi.stubEnv("ATLAS_DATA_DIR", dir);
  vi.stubGlobal("fetch", provider.mockReset());
});
afterEach(() => {
  disconnect();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

async function start() {
  const response = await POST(send());
  expect(response.status).toBe(200);
  const params = new URL((await response.json()).url).searchParams;
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  const redirect = params.get("redirect_uri")!;
  const callback = (state = params.get("state"), proof = cookie) =>
    localFetch(redirect + "?state=" + state + "&code=test&client_id=test-app", {
      redirect: "manual",
      headers: { cookie: proof },
    });
  return { params, callback };
}

function mockExchange(
  params: URLSearchParams,
  scope = "chatgpt.tokens.use.direct",
  nonce = params.get("nonce"),
) {
  const encode = (o: object) =>
    Buffer.from(JSON.stringify(o)).toString("base64url");
  const jwt =
    encode({ alg: "RS256", kid: "key" }) +
    "." +
    encode({
      iss: issuer,
      sub: "abc",
      exp: Date.now() / 1000 + 3600,
      aud: "test-app",
      nonce,
    });
  const signature = sign("sha256", Buffer.from(jwt), privateKey).toString(
    "base64url",
  );
  provider
    .mockResolvedValueOnce(
      Response.json({
        access_token: "SECRET",
        token_type: "Bearer",
        expires_in: 3600,
        id_token: jwt + "." + signature,
        scope,
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        keys: [{ ...publicKey.export({ format: "jwk" }), kid: "key" }],
      }),
    );
}
const input = [{ role: "user" as const, content: "hello" }];
const usage = vi.fn();
const run = () =>
  Array.fromAsync(stream(input, "listed", new AbortController().signal, usage));

test("rejects forged origin, callback state and browser, validates PKCE, streams usage and fails closed", async () => {
  expect((await POST(send("POST", "https://foreign.example"))).status).toBe(
    403,
  );
  const { params, callback } = await start();
  expect(params.get("client_id")).toBe("dynamic_agent_client");
  expect((await callback("forged")).status).toBe(400);
  expect((await callback(undefined, "")).status).toBe(400);
  expect(provider).not.toHaveBeenCalled();
  mockExchange(params);
  provider.mockResolvedValueOnce(
    Response.json({
      models: [
        { visibility: "list", slug: "listed" },
        { visibility: "hide", slug: "other" },
      ],
    }),
  );
  expect((await callback()).status).toBe(303);
  expect(await status()).toEqual({ connected: true, models: ["listed"] });
  const form = provider.mock.calls[0][1]!.body as URLSearchParams;
  expect(form.get("client_id")).toBe("test-app");
  expect(
    createHash("sha256").update(form.get("code_verifier")!).digest("base64url"),
  ).toBe(params.get("code_challenge"));
  expect(
    readFileSync(join(dir, "chatgpt-registration.json"), "utf8"),
  ).not.toContain("SECRET");
  const delta =
    'data: {"type":"response.output_text.delta","delta":"ok"}\r\n\r\n';
  provider.mockResolvedValueOnce(
    new Response(
      delta +
        'data: {"type":"response.completed","response":{"usage":{"input_tokens":10,"output_tokens":2,"input_tokens_details":{"cached_tokens":1}}}}\n\n',
    ),
  );
  expect(await run()).toEqual(["ok"]);
  expect(usage).toHaveBeenCalledWith({ input: 10, output: 2, cached: 1 });
  expect(JSON.parse(String(provider.mock.calls[3][1]?.body))).toEqual({
    model: "listed",
    input,
    store: false,
    stream: true,
  });
  provider.mockResolvedValueOnce(
    new Response(
      delta +
        'data: {"type":"response.failed","response":{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}}\n\n',
    ),
  );
  await expect(run()).rejects.toThrow(/usage limit/);
  provider.mockResolvedValueOnce(new Response(delta));
  await expect(run()).rejects.toThrow(/interrupted/);
  provider.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await expect(run()).rejects.toThrow(/denied/);
  vi.stubEnv("OPENAI_API_KEY", "unused-test-value");
  await expect(run()).rejects.toThrow(/Reconnect/);
  expect(provider).toHaveBeenCalledTimes(7);
  expect((await (await DELETE(send("DELETE"))).json()).connected).toBe(false);
  expect((await start()).params.get("client_id")).toBe("test-app");
});
test.each(["bad nonce", "missing grant"])(
  "blocks model discovery with %s",
  async (mode) => {
    const { params, callback } = await start();
    if (mode === "bad nonce") mockExchange(params, undefined, "wrong");
    else mockExchange(params, "openid");
    await callback();
    expect((await status()).connected).toBe(false);
    expect(provider).toHaveBeenCalledTimes(2);
  },
);
test("rejects missing session before OAuth", async () => {
  const req = send();
  req.headers.delete("cookie");
  expect((await POST(req)).status).toBe(403);
});
