/** The most a zip or gzip file may unpack to, in total: a few KB of deflate can claim gigabytes, and a map file is untrusted input. */
export const MAX_UNZIPPED = 64 * 1024 * 1024;

export const tooBig = (): never => {
  throw new Error(`this file unpacks to more than ${MAX_UNZIPPED / 1024 / 1024} MB, which Cartocortex refuses to open`);
};

/** Inflate `b`, giving up as soon as the output would pass `room` bytes. */
export async function inflate(b: Uint8Array, room: number, format: "deflate-raw" | "gzip" = "deflate-raw"): Promise<Uint8Array> {
  const reader = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((n += value.length) > room) (await reader.cancel(), tooBig());
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
}
