# pro-xy-url-replace

Plugin for [pro-xy](https://github.com/adros/pro-xy) that rewrites request URLs with regular expressions, for example to send requests for `localhost:3000` to a dev server.

This is a fork of [adros/pro-xy-url-replace](https://github.com/adros/pro-xy-url-replace), modernized for current Node and [pro-xy-ui](https://github.com/Nexus-SvK/pro-xy-ui).

## Install

```bash
npm i -g github:Nexus-SvK/pro-xy-url-replace#v1.0.0
```

## Configuration

```json
{
    "port": 8000,
    "logLevel": "INFO",
    "plugins": [
        "pro-xy-url-replace"
    ],
    "pro-xy-url-replace": {
        "disabled": false,
        "replaces": [
            {
                "name": "dev-server",
                "pattern": "//localhost:[0-9]{4}/",
                "replacement": "//dev.mycompany.com/",
                "disabled": false
            },
            {
                "name": "prod-server",
                "pattern": "//localhost:3000/",
                "replacement": "//prod.mycompany.com:3000/",
                "disabled": true
            }
        ],
        "replaceBackHeaders": [
            "location",
            "link"
        ]
    }
}
```

- **`replaces`:** applied in order to every request URL. `pattern` is a JavaScript regular expression and `replacement` may use groups (`$1`). The request's `Host` header follows the new URL, and the original URL is sent in `x-pro-xy-url-replace`.
- **`replaceBackHeaders`:** response headers whose URLs are changed back to the original, so redirects and links keep pointing at the address the browser used.

## Changes in 1.0.0

- **No dependencies.** The unused `log4js` 0.6 and `diff` 3 are gone; the deprecated `url.parse` is replaced by `URL`.
- **An invalid pattern no longer breaks every request.** It used to throw, and pro-xy answered each request with a 502. Now the replace is skipped and logged once.
- **A replacement without a host keeps the `Host` header** instead of setting it to `null`.
- **Replace-back fixes:**
  - Headers passed to `writeHead(status, headers)` are replaced too.
  - Every occurrence is replaced: a `Link` header with several URLs gets all of them.
  - A replace that only removes text (`/prefix` to nothing) no longer inserts that text at the start of the header.
- Tests: `npm test`.
