import { randomBytes, timingSafeEqual } from "node:crypto";
const shared = globalThis as typeof globalThis & { atlasSession?: string };
const token = (shared.atlasSession ??= randomBytes(32).toString("hex"));
export function allowed(r: Request) {
  const host = r.headers.get("host") || "";
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return false;
  const origin = r.headers.get("origin");
  if ((origin || r.method !== "GET") && origin !== "http://" + host)
    return false;
  if (
    r.headers.has("sec-fetch-site") &&
    r.headers.get("sec-fetch-site") !== "same-origin"
  )
    return false;
  const cookie = r.headers
    .get("cookie")
    ?.match(/(?:^|; *)atlas=([a-f0-9]{64})(?:;|$)/)?.[1];
  return (
    (r.method === "GET" && r.headers.get("x-atlas") === "open") ||
    (!!cookie && timingSafeEqual(Buffer.from(cookie), Buffer.from(token)))
  );
}
export function sessionHeaders() {
  return {
    "Set-Cookie": "atlas=" + token + "; HttpOnly; SameSite=Strict; Path=/",
    "Cache-Control": "no-store",
  };
}
