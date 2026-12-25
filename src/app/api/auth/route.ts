import { allowed as sessionAllowed } from "../../../server/guard";
import { begin, disconnect, status, generation } from "../../../server/chatgpt";

const headers = { "Cache-Control": "no-store" };
function allowed(req: Request) {
  const host = req.headers.get("host");
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  return (
    !!host &&
    sessionAllowed(req) &&
    /^127\.0\.0\.1(:\d{1,5})?$/.test(host) &&
    (!site || site === "same-origin") &&
    (origin === "http://" + host || (req.method === "GET" && !origin))
  );
}
function denied() {
  return Response.json(
    { error: "Open Atlas on 127.0.0.1." },
    { status: 403, headers },
  );
}
export async function GET(req: Request) {
  if (!allowed(req)) return denied();
  return Response.json(
    { ...(await status()), generation: generation() },
    { headers },
  );
}
export async function DELETE(req: Request) {
  if (!allowed(req)) return denied();
  disconnect();
  return GET(req);
}
export async function POST(req: Request) {
  if (!allowed(req)) return denied();
  try {
    const { url, cookie } = await begin(
      "http://" + req.headers.get("host"),
      new URL(req.url).searchParams.get("new") === "1",
    );
    return Response.json(
      { url },
      {
        headers: {
          ...headers,
          "Set-Cookie":
            "atlas_oauth=" +
            cookie +
            "; HttpOnly; SameSite=Lax; Path=/auth/callback; Max-Age=600",
        },
      },
    );
  } catch {
    return Response.json(
      { error: "Could not start local ChatGPT sign-in." },
      { status: 503, headers },
    );
  }
}
