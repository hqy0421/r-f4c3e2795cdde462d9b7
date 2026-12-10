import { randomUUID } from "node:crypto";
import { link, open, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

export async function boundedText(filename, maximum) {
  const handle = await open(filename, "r");
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) {
      throw new Error("Expected a regular local file");
    }
    if (stats.size > maximum) {
      throw new Error("File is larger than the receiving limit");
    }
    const buffer = Buffer.alloc(maximum + 1);
    let length = 0;
    while (length < buffer.length) {
      const result = await handle.read(buffer, length, buffer.length - length);
      if (!result.bytesRead) {
        break;
      }
      length += result.bytesRead;
    }
    if (length > maximum) {
      throw new Error("File is larger than the receiving limit");
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length));
  } finally {
    await handle.close();
  }
}

export async function writeDelivery(filename, text) {
  const destination = resolve(filename);
  const temporary = join(dirname(destination), ".assetgate-" + randomUUID() + ".tmp");
  const handle = await open(temporary, "wx");
  try {
    try {
      await handle.writeFile(text, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await link(temporary, destination);
  } finally {
    await unlink(temporary);
  }
}
