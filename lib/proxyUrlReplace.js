"use strict";

const PLUGIN = "pro-xy-url-replace";

let logger = console;
// Compiled patterns by source, and the invalid ones already reported, so a bad
// pattern is logged once instead of on every request.
const patterns = new Map();
const reported = new Set();

function init(_proxy, _logger) {
	logger = _logger || console;
}

function compile(source) {
	if (patterns.has(source)) {
		return patterns.get(source);
	}
	let pattern = null;
	try {
		pattern = new RegExp(source);
	} catch (e) {
		if (!reported.has(source)) {
			reported.add(source);
			logger.warn(`Ignoring replace with invalid pattern '${source}': ${e.message}`);
		}
	}
	patterns.set(source, pattern);
	return pattern;
}

/** Host (with port) of an absolute URL, or null when the URL can't be parsed. */
function hostOf(url) {
	try {
		return new URL(url).host || null;
	} catch {
		return null;
	}
}

function exec(config, req, res) {
	const urlReplConfig = config[PLUGIN];
	if (!urlReplConfig || urlReplConfig.disabled) {
		logger.trace(`Url replace not enabled (${req.url})`);
		return;
	}

	const replaces = urlReplConfig.replaces;
	if (!Array.isArray(replaces) || !replaces.length) {
		logger.trace(`No replaces defined (${req.url})`);
		return;
	}

	for (const replace of replaces) {
		if (!replace || replace.disabled || typeof replace.pattern != "string") {
			continue;
		}
		const pattern = compile(replace.pattern);
		if (!pattern || !pattern.test(req.url)) {
			continue;
		}
		req.origUrl = req.origUrl || req.url;
		req.headers["x-pro-xy-url-replace"] = req.origUrl;
		req.url = req.url.replace(pattern, replace.replacement ?? "");
		const host = hostOf(req.url);
		if (host) {
			req.headers.host = host;
		} else {
			logger.warn(`Replaced URL '${req.url}' has no host; keeping the Host header '${req.headers.host}'`);
		}
		logger.debug(`Replaced '${req.origUrl}' for '${req.url}'`);
	}
	if (!req.origUrl) {
		logger.trace(`No replace for ${req.url}`);
		return;
	}

	const headerNames = urlReplConfig.replaceBackHeaders;
	if (Array.isArray(headerNames) && headerNames.length) {
		// Some response headers carry URLs (location, link): replace the change made
		// to the request URL back, so the browser keeps talking to the original host.
		replaceBackOnWriteHead(res, headerNames, diffStrings(req.origUrl, req.url));
	}
}

function replaceBackOnWriteHead(res, headerNames, diff) {
	if (!diff.b) {
		// The replace only removed text: there is nothing to find in the headers.
		return;
	}
	const origWriteHead = res.writeHead;
	res.writeHead = function(statusCode, ...rest) {
		// writeHead(status, [message], [headers]): headers given here win over setHeader.
		const headersArg = rest.find(arg => arg && typeof arg == "object");
		for (const headerName of headerNames) {
			const name = String(headerName).toLowerCase();
			const argKey = headersArg && Object.keys(headersArg).find(k => k.toLowerCase() == name);
			const current = argKey ? headersArg[argKey] : this.getHeader(name);
			if (current == null) {
				continue;
			}
			const replaced = [].concat(current).map(value => {
				const newValue = String(value).split(diff.b).join(diff.a);
				logger.trace(`Replacing back header ${name} value '${value}' for '${newValue}'`);
				return newValue;
			});
			const result = Array.isArray(current) ? replaced : replaced[0];
			if (argKey) {
				headersArg[argKey] = result;
			} else {
				this.setHeader(name, result);
			}
		}
		return origWriteHead.call(this, statusCode, ...rest);
	};
}

/** The differing middle parts: diffStrings("abcdef", "abxyzf") is {a: "cde", b: "xyz"}. */
function diffStrings(a, b) {
	let start = 0;
	while (start < a.length && start < b.length && a[start] == b[start]) {
		start++;
	}
	let endA = a.length;
	let endB = b.length;
	while (endA > start && endB > start && a[endA - 1] == b[endB - 1]) {
		endA--;
		endB--;
	}
	return { a: a.slice(start, endA), b: b.slice(start, endB) };
}

module.exports = {
	init,
	exec,
	diffStrings
};
