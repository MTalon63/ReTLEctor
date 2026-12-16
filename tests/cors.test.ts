import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import app from "../src/app";
import kv from "../src/utils/kv";
import config from "../src/utils/config";
import { resetRateLimiter } from "../src/utils/ratelimiter";

const SAMPLE_CSV = `OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT
"ISS (ZARYA)","1998-067A","2026-08-15T12:00:00.000000",15.49812345,0.0001234,51.6432,123.4567,234.5678,345.6789,0,"U",25544,999,50000,0.00012345,0.00001234,0`;

const PAGE = "https://someone-elses-tracker.example";
const originalMaxRequests = config.rateLimitMaxRequests;

beforeEach(async () => {
	resetRateLimiter();
	config.rateLimitMaxRequests = originalMaxRequests;
	await kv.set("active_csv", SAMPLE_CSV);
	await kv.set("active_timestamp_csv", Date.now());
});

afterEach(() => {
	resetRateLimiter();
	config.rateLimitMaxRequests = originalMaxRequests;
});

describe("CORS", () => {
	test("a cached group response is readable from any origin and stays cacheable", async () => {
		const res = await app.handle(new Request("http://localhost/active", { headers: { Origin: PAGE } }));

		expect(res.status).toBe(200);
		expect(res.headers.get("access-control-allow-origin")).toBe("*");
		expect(res.headers.get("access-control-expose-headers")).toContain("ETag");
		expect(res.headers.get("vary")).toBeNull();
		expect(res.headers.get("cache-control")).toContain("max-age=");
	});

	test("a 304 conditional response keeps the CORS header", async () => {
		const first = await app.handle(new Request("http://localhost/active", { headers: { Origin: PAGE } }));
		const etag = first.headers.get("etag");
		expect(etag).toBeTruthy();

		const res = await app.handle(new Request("http://localhost/active", { headers: { Origin: PAGE, "If-None-Match": etag! } }));

		expect(res.status).toBe(304);
		expect(res.headers.get("access-control-allow-origin")).toBe("*");
	});

	test("preflight is answered with 204 and the headers the page asked for", async () => {
		const res = await app.handle(
			new Request("http://localhost/active", {
				method: "OPTIONS",
				headers: { Origin: PAGE, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "if-none-match" },
			}),
		);

		expect(res.status).toBe(204);
		expect(res.headers.get("access-control-allow-origin")).toBe("*");
		expect(res.headers.get("access-control-allow-methods")).toContain("GET");
		expect(res.headers.get("access-control-allow-headers")).toBe("if-none-match");
		expect(res.headers.get("access-control-max-age")).toBe("86400");
	});

	test("preflight without requested headers falls back to the revalidation headers", async () => {
		const res = await app.handle(
			new Request("http://localhost/api", {
				method: "OPTIONS",
				headers: { Origin: PAGE, "Access-Control-Request-Method": "GET" },
			}),
		);

		expect(res.status).toBe(204);
		expect(res.headers.get("access-control-allow-headers")).toContain("If-None-Match");
	});

	test("preflight does not spend the rate limit budget", async () => {
		await app.handle(
			new Request("http://localhost/active", {
				method: "OPTIONS",
				headers: { Origin: PAGE, "Access-Control-Request-Method": "GET" },
			}),
		);

		const res = await app.handle(new Request("http://localhost/api", { headers: { Origin: PAGE } }));

		expect(res.headers.get("x-ratelimit-remaining")).toBe(String(originalMaxRequests - 1));
	});

	test("errors carry the header too, including the 429 and the framework 404", async () => {
		const missing = await app.handle(new Request("http://localhost/no-such-group", { headers: { Origin: PAGE } }));
		expect(missing.status).toBe(404);
		expect(missing.headers.get("access-control-allow-origin")).toBe("*");

		const unrouted = await app.handle(new Request("http://localhost/a/b/c", { headers: { Origin: PAGE } }));
		expect(unrouted.status).toBe(404);
		expect(unrouted.headers.get("access-control-allow-origin")).toBe("*");

		config.rateLimitMaxRequests = 1;
		resetRateLimiter();
		await app.handle(new Request("http://localhost/api", { headers: { Origin: PAGE } }));
		const limited = await app.handle(new Request("http://localhost/api", { headers: { Origin: PAGE } }));

		expect(limited.status).toBe(429);
		expect(limited.headers.get("access-control-allow-origin")).toBe("*");
	});
});
