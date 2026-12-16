import { describe, expect, test } from "bun:test";
import { etagFor, isNotModified, matchesIfNoneMatch, notModifiedResponse } from "../src/utils/http";

function withHeaders(pairs: Record<string, string>): Request {
	return new Request("https://retlector.eu/active/csv", { headers: pairs });
}

describe("conditional GET", () => {
	test("etags are weak and derived from the timestamp", () => {
		expect(etagFor(0x1f2e3d, 100)).toBe('W/"1f2e3d-64"');
		expect(etagFor(1, 1)).toBe(etagFor(1, 1));
		expect(etagFor(1, 1)).not.toBe(etagFor(2, 1));
		expect(etagFor(1, 1)).not.toBe(etagFor(1, 2));
	});

	test("If-None-Match matches regardless of the weak prefix", () => {
		const tag = etagFor(1234, 99);

		expect(matchesIfNoneMatch(tag, tag)).toBe(true);
		expect(matchesIfNoneMatch(`"other", ${tag}`, tag)).toBe(true);
		expect(matchesIfNoneMatch(tag.replace("W/", ""), tag)).toBe(true);
		expect(matchesIfNoneMatch("*", tag)).toBe(true);
		expect(matchesIfNoneMatch('"nope"', tag)).toBe(false);
		expect(matchesIfNoneMatch(null, tag)).toBe(false);
	});

	test("If-Modified-Since is honoured at one second resolution", () => {
		const ts = Date.parse("2026-11-21T01:11:12.500Z");

		expect(isNotModified(withHeaders({ "if-modified-since": new Date(ts).toUTCString() }), "W/\"x\"", ts)).toBe(true);
		expect(isNotModified(withHeaders({ "if-modified-since": "Sat, 21 Nov 2026 01:11:12 GMT" }), "W/\"x\"", ts)).toBe(true);
		expect(isNotModified(withHeaders({ "if-modified-since": "Sat, 21 Nov 2026 01:11:11 GMT" }), "W/\"x\"", ts)).toBe(false);
	});

	test("If-None-Match wins over a stale If-Modified-Since", () => {
		const ts = Date.parse("2026-11-21T01:11:12Z");
		const tag = etagFor(ts, 10);

		const request = withHeaders({ "if-none-match": tag, "if-modified-since": "Sat, 21 Nov 2026 00:00:00 GMT" });

		expect(isNotModified(request, tag, ts)).toBe(true);
	});

	test("a request without validators is never not-modified", () => {
		expect(isNotModified(withHeaders({}), "W/\"x\"", Date.now())).toBe(false);
		expect(isNotModified(undefined, "W/\"x\"", Date.now())).toBe(false);
	});

	test("the 304 carries the validator and no body", async () => {
		const response = notModifiedResponse('W/"abc"', Date.parse("2026-11-21T01:11:12Z"), "max-age=60");

		expect(response.status).toBe(304);
		expect(response.headers.get("etag")).toBe('W/"abc"');
		expect(response.headers.get("last-modified")).toBe("Sat, 21 Nov 2026 01:11:12 GMT");
		expect(response.headers.get("cache-control")).toBe("max-age=60");
		expect(await response.text()).toBe("");
	});
});
