import { lookup } from "node:dns/promises";
import { type IncomingMessage, get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import { BlockList, isIP } from "node:net";

export const MAX_LAYER_IMAGE_BYTES = 25 * 1024 * 1024;

const privateAddresses = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["224.0.0.0", 3],
] as const)
  privateAddresses.addSubnet(network, bits, "ipv4");
const fakeIPs = new BlockList();
fakeIPs.addSubnet("198.18.0.0", 15, "ipv4");
const globalIPv6 = new BlockList();
globalIPv6.addSubnet("2000::", 3, "ipv6");

async function openImage(url: URL, signal: AbortSignal) {
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password
  )
    throw new Error("图层下载地址无效。");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const literal = isIP(host) !== 0;
  const addresses = await lookup(host, { all: true });
  const address = addresses[0];
  const allAllowed =
    addresses.length > 0 &&
    addresses.every(({ address, family }) =>
      family === 4
        ? !privateAddresses.check(address) &&
          (!literal || !fakeIPs.check(address))
        : globalIPv6.check(address, "ipv6"),
    );
  if (!allAllowed || !address) throw new Error("图层下载地址不可访问。");
  signal.throwIfAborted();
  return new Promise<IncomingMessage>((resolve, reject) => {
    const get = url.protocol === "https:" ? httpsGet : httpGet;
    const options = {
      signal,
      // global-agent resolves proxied hosts separately and relies on proxy-side private-network ACLs.
      ...(process.env.GLOBAL_AGENT_HTTP_PROXY ? {} : { agent: false as const }),
      family: address.family,
      // Pin direct socket connections to the validated DNS result.
      lookup: (
        _hostname: string,
        _options: unknown,
        callback: (error: null, ip: string, family: number) => void,
      ) => callback(null, address.address, address.family),
    };
    get(url, options, resolve).on("error", reject);
  });
}

export async function downloadLayerImage(
  value: string,
  jobSignal?: AbortSignal,
): Promise<Buffer> {
  const timeout = AbortSignal.timeout(30_000);
  const signal = jobSignal ? AbortSignal.any([jobSignal, timeout]) : timeout;
  signal.throwIfAborted();
  let url = new URL(value);
  for (let redirects = 0; redirects < 4; redirects++) {
    const response = await openImage(url, signal);
    try {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        url = new URL(response.headers.location, url);
        continue;
      }
      if (status < 200 || status >= 300)
        throw new Error("无法下载模型返回的图层。");
      if (Number(response.headers["content-length"]) > MAX_LAYER_IMAGE_BYTES)
        throw new Error("图层文件超过大小限制。");
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of response) {
        bytes += chunk.length;
        if (bytes > MAX_LAYER_IMAGE_BYTES)
          throw new Error("图层文件超过大小限制。");
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, bytes);
    } finally {
      response.destroy();
    }
  }
  throw new Error("图层下载重定向次数过多。");
}
