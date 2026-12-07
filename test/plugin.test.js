"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const plugin = require("../lib/proxyUrlReplace");

const quiet = { trace() {}, debug() {}, info() {}, warn() {}, error() {} };

function logger() {
	const warnings = [];
	return { ...quiet, warn: msg => warnings.push(msg), warnings };
}

function config(replaces, extra = {}) {
	return { "pro-xy-url-replace": { replaces, ...extra } };
}

function request(url, headers = {}) {
	return { url, headers: { host: new URL(url).host, ...headers } };
}

/** Runs `handler(res)` on a real http.ServerResponse and returns the headers the client saw. */
async function responseHeaders(handler) {
	const server = http.createServer((req, res) => handler(res));
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	try {
		const { port } = server.address();
		return await new Promise((resolve, reject) => {
			http.get({ port, host: "127.0.0.1" }, res => {
				res.resume();
				res.on("end", () => resolve(res.headers));
			}).on("error", reject);
		});
	} finally {
		server.close();
	}
}

test.beforeEach(() => plugin.init(null, quiet));

test("replaces the URL, sets the host and remembers the original", () => {
	const req = request("http://localhost:3000/api/users?id=1");
	plugin.exec(config([{ pattern: "//localhost:[0-9]{4}/", replacement: "//dev.example.com:8443/" }]), req, {});
	assert.equal(req.url, "http://dev.example.com:8443/api/users?id=1");
	assert.equal(req.headers.host, "dev.example.com:8443");
	assert.equal(req.origUrl, "http://localhost:3000/api/users?id=1");
	assert.equal(req.headers["x-pro-xy-url-replace"], "http://localhost:3000/api/users?id=1");
});

test("skips disabled replaces, a disabled plugin and a missing section", () => {
	const url = "http://localhost:3000/x";
	for (const cfg of [
		config([{ pattern: "localhost", replacement: "other", disabled: true }]),
		config([{ pattern: "localhost", replacement: "other" }], { disabled: true }),
		config([]),
		{}
	]) {
		const req = request(url);
		plugin.exec(cfg, req, {});
		assert.equal(req.url, url);
		assert.equal(req.origUrl, undefined);
	}
});

test("applies matching replaces in order, keeping the first original URL", () => {
	const req = request("http://a.test/one");
	plugin.exec(config([
		{ pattern: "a\\.test", replacement: "b.test" },
		{ pattern: "/one$", replacement: "/two" }
	]), req, {});
	assert.equal(req.url, "http://b.test/two");
	assert.equal(req.headers["x-pro-xy-url-replace"], "http://a.test/one");
});

test("supports capture groups in the replacement", () => {
	const req = request("http://localhost:3000/v1/items");
	plugin.exec(config([{ pattern: "//localhost:(\\d+)/v1/", replacement: "//api.test:$1/v2/" }]), req, {});
	assert.equal(req.url, "http://api.test:3000/v2/items");
});

test("an invalid pattern is skipped and reported once, other replaces still run", () => {
	const log = logger();
	plugin.init(null, log);
	const cfg = config([
		{ pattern: "([unclosed", replacement: "x" },
		{ pattern: "a\\.test", replacement: "b.test" }
	]);
	for (let i = 0; i < 3; i++) {
		const req = request("http://a.test/");
		plugin.exec(cfg, req, {});
		assert.equal(req.url, "http://b.test/");
	}
	assert.equal(log.warnings.length, 1);
	assert.match(log.warnings[0], /invalid pattern '\(\[unclosed'/);
});

test("a replacement without a host keeps the Host header", () => {
	const log = logger();
	plugin.init(null, log);
	const req = request("http://a.test/path");
	plugin.exec(config([{ pattern: "^http://a\\.test", replacement: "" }]), req, {});
	assert.equal(req.url, "/path");
	assert.equal(req.headers.host, "a.test");
	assert.match(log.warnings[0], /has no host/);
});

test("diffStrings returns the differing middle parts", () => {
	assert.deepEqual(plugin.diffStrings("abcdef", "abxyzf"), { a: "cde", b: "xyz" });
	assert.deepEqual(plugin.diffStrings("same", "same"), { a: "", b: "" });
	assert.deepEqual(plugin.diffStrings("http://l:3000/", "http://dev.test/"), { a: "l:3000", b: "dev.test" });
});

test("replaces back headers set with setHeader, including every Link value", async () => {
	const req = request("http://localhost:3000/login");
	const headers = await responseHeaders(res => {
		plugin.exec(config([{ pattern: "localhost:3000", replacement: "dev.test" }], { replaceBackHeaders: ["location", "Link"] }), req, res);
		res.setHeader("Location", "http://dev.test/home");
		res.setHeader("Link", "<http://dev.test/a>; rel=prev, <http://dev.test/b>; rel=next");
		res.statusCode = 302;
		res.end();
	});
	assert.equal(headers.location, "http://localhost:3000/home");
	assert.equal(headers.link, "<http://localhost:3000/a>; rel=prev, <http://localhost:3000/b>; rel=next");
});

test("replaces back headers passed to writeHead", async () => {
	const req = request("http://localhost:3000/login");
	const headers = await responseHeaders(res => {
		plugin.exec(config([{ pattern: "localhost:3000", replacement: "dev.test" }], { replaceBackHeaders: ["location"] }), req, res);
		res.writeHead(302, "Found", { Location: "http://dev.test/home" });
		res.end();
	});
	assert.equal(headers.location, "http://localhost:3000/home");
});

test("a replace that only removes text leaves response headers alone", async () => {
	const req = request("http://a.test/prefix/page");
	const headers = await responseHeaders(res => {
		plugin.exec(config([{ pattern: "/prefix", replacement: "" }], { replaceBackHeaders: ["location"] }), req, res);
		res.setHeader("Location", "http://a.test/other");
		res.statusCode = 302;
		res.end();
	});
	// The old version inserted "/prefix" at the start: "/prefixhttp://a.test/other".
	assert.equal(headers.location, "http://a.test/other");
});
