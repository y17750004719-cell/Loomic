import { createServer } from "node:http";

// The host's client falls back to port 3001 when Next cannot inline its env lookup.
createServer(async (request, response) => {
  try {
    const {
      host: _host,
      connection: _connection,
      "accept-encoding": _encoding,
      ...headers
    } = request.headers;
    const upstream = await fetch(`http://127.0.0.1:43002${request.url}`, {
      headers,
    });
    const contentType = upstream.headers.get("content-type") ?? "";
    response.writeHead(upstream.status, {
      "content-type": contentType,
      "content-security-policy":
        "connect-src 'self' http://127.0.0.1:43001 ws://127.0.0.1:43001",
      "cache-control": "no-store",
    });
    if (contentType.includes("javascript")) {
      response.end(
        (await upstream.text()).replaceAll(
          "http://localhost:3001",
          "http://127.0.0.1:43001",
        ),
      );
    } else {
      response.end(Buffer.from(await upstream.arrayBuffer()));
    }
  } catch {
    response.writeHead(502).end("Isolated Next server not available at 43002");
  }
}).listen(43000, "127.0.0.1");
