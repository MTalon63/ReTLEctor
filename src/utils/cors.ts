import { Elysia } from "elysia";

const ALLOWED_HEADERS = "If-None-Match, If-Modified-Since, Cache-Control, Accept";
const EXPOSED_HEADERS = "ETag, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset";

// The API is public, read-only and unauthenticated, so every origin may read it.
// No Vary on Origin: the body never depends on it, and Vary: * would stop caches from reusing
// responses (@elysiajs/cors sets that unconditionally, which would defeat the Cache-Control).
export const cors = new Elysia({ name: "cors" }).onRequest(({ request, set }) => {
	set.headers["Access-Control-Allow-Origin"] = "*";
	set.headers["Access-Control-Expose-Headers"] = EXPOSED_HEADERS;

	if (request.method !== "OPTIONS") return;

	// Answered here, before the rate limiter, so a preflight costs no request budget.
	set.headers["Access-Control-Allow-Methods"] = "GET, HEAD, OPTIONS";
	set.headers["Access-Control-Allow-Headers"] = request.headers.get("access-control-request-headers") ?? ALLOWED_HEADERS;
	set.headers["Access-Control-Max-Age"] = "86400";
	return new Response(null, { status: 204 });
});

export default cors;
