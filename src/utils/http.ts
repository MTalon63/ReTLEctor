// Validators and conditional GET. Caddy handles compression and Vary on the way out, so this is
// only about letting clients revalidate instead of pulling the whole body again.
export function etagFor(stamp: number, length: number): string {
	return `W/"${stamp.toString(16)}-${length.toString(16)}"`;
}

function normalize(tag: string): string {
	return tag.trim().replace(/^W\//, "");
}

export function matchesIfNoneMatch(header: string | null | undefined, etag: string): boolean {
	if (!header) return false;

	return header.split(",").some((candidate) => {
		const value = candidate.trim();
		return value === "*" || normalize(value) === normalize(etag);
	});
}

// If-None-Match wins over If-Modified-Since; dates compare at one-second resolution.
export function isNotModified(request: Request | undefined, etag: string, lastModified: number): boolean {
	if (!request) return false;
	if (matchesIfNoneMatch(request.headers.get("if-none-match"), etag)) return true;

	const since = request.headers.get("if-modified-since");
	if (!since) return false;

	const sinceMs = Date.parse(since);
	if (!Number.isFinite(sinceMs)) return false;

	return Math.floor(lastModified / 1000) * 1000 <= sinceMs;
}

export function notModifiedResponse(etag: string, lastModified: number, cacheControl: string): Response {
	return new Response(null, {
		status: 304,
		headers: {
			ETag: etag,
			"Last-Modified": new Date(lastModified).toUTCString(),
			"Cache-Control": cacheControl,
		},
	});
}
