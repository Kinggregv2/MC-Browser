/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * MCOS signatures on extensions, next to Mozilla's own.
 *
 * An MCOS-signed .xpi ends with a signature block in the zip's comment field:
 *
 *   code signing certificate (DER) | RSA signature | uint32 certificate size |
 *   uint32 signature size | "MCOSSIG1"             (both sizes big endian)
 *
 * The signature (RSASSA-PKCS1-v1_5, SHA-256) covers PREFIX and every byte of the file before
 * the block, so nothing in a signed file can change. The certificate has to be issued by the
 * MCOS root certificate this browser was built with, and be meant for code signing.
 * extension-kit/ in the MCOS-store repository makes these signatures.
 *
 * Certificates aren't refused for being expired: extensions are checked again every day, and an
 * expired one would switch off everything people have installed. A leaked key is blocked by
 * adding its certificate's SHA-256 to BLOCKED.
 */

import { MCOS_ROOT } from "resource://gre/modules/addons/McosRoot.sys.mjs";

const MAGIC = "MCOSSIG1";
const PREFIX = "MCOS extension signature v1\0";
const BLOCKED = new Set([]);

const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const SHA256_WITH_RSA = "300d06092a864886f70d01010b0500";
const RSA_KEY = "300d06092a864886f70d0101010500";
const CODE_SIGNING = "06082b06010505070303";
const EXTENDED_KEY_USAGE = "0603551d25";
const END_OF_ZIP = "504b0506";

const hex = bytes =>
  Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");

/** One DER value at `at`: {tag, all, value, end}. Throws when it doesn't fit in `bytes`. */
function der(bytes, at = 0) {
  let tag = bytes[at];
  let size = bytes[at + 1];
  let start = at + 2;
  if (size > 0x80 && size <= 0x83) {
    let count = size & 0x7f;
    size = 0;
    for (let i = 0; i < count; i++) {
      size = size * 256 + bytes[start++];
    }
  } else if (size >= 0x80) {
    throw new Error("unreadable certificate");
  }
  let end = start + size;
  if (!(end <= bytes.length)) {
    throw new Error("unreadable certificate");
  }
  return {
    tag,
    all: bytes.subarray(at, end),
    value: bytes.subarray(start, end),
    end,
  };
}

function children(value) {
  let out = [];
  for (let at = 0; at < value.length; ) {
    let child = der(value, at);
    out.push(child);
    at = child.end;
  }
  return out;
}

function readCertificate(bytes) {
  let outer = der(bytes);
  if (outer.tag != 0x30 || outer.end != bytes.length) {
    throw new Error("unreadable certificate");
  }
  let parts = children(outer.value);
  let [body, algorithm, signature] = parts;
  if (
    parts.length != 3 ||
    hex(algorithm.all) != SHA256_WITH_RSA ||
    signature.tag != 0x03 ||
    signature.value[0] != 0
  ) {
    throw new Error("unsupported certificate");
  }
  // version, serial, algorithm, issuer, validity, subject, public key, ..., [3] extensions
  let fields = children(body.value);
  if (fields[0].tag != 0xa0 || fields.length < 8) {
    throw new Error("unsupported certificate");
  }
  let publicKey = fields[6];
  if (hex(children(publicKey.value)[0].all) != RSA_KEY) {
    throw new Error("unsupported certificate");
  }
  let codeSigning = false;
  let extensions = fields.find(f => f.tag == 0xa3);
  for (let extension of extensions ? children(der(extensions.value).value) : []) {
    let inside = children(extension.value);
    if (hex(inside[0].all) == EXTENDED_KEY_USAGE) {
      let usages = children(der(inside.at(-1).value).value);
      codeSigning = usages.some(u => hex(u.all) == CODE_SIGNING);
    }
  }
  return {
    signed: body.all,
    signature: signature.value.subarray(1),
    publicKey: publicKey.all,
    codeSigning,
  };
}

async function rsaVerify(publicKey, signature, data) {
  let key = await crypto.subtle.importKey("spki", publicKey, RSA, false, [
    "verify",
  ]);
  return crypto.subtle.verify(RSA, key, signature, data);
}

/** {signature, certificate, data} of a file with a signature block, or null without one. */
function split(file) {
  let size = file.length;
  let text = (from, to) => String.fromCharCode(...file.subarray(from, to));
  if (size < 38 || text(size - 8, size) != MAGIC) {
    return null;
  }
  let view = new DataView(file.buffer, file.byteOffset, size);
  let certificateSize = view.getUint32(size - 16);
  let signatureSize = view.getUint32(size - 12);
  let block = certificateSize + signatureSize + 16;
  let start = size - block;
  // the block is exactly the zip's comment, so no other program can read a different zip here
  if (
    start < 22 ||
    hex(file.subarray(start - 22, start - 18)) != END_OF_ZIP ||
    view.getUint16(start - 2, true) != block
  ) {
    throw new Error("damaged signature");
  }
  return {
    data: file.subarray(0, start),
    certificate: file.subarray(start, start + certificateSize),
    signature: file.subarray(start + certificateSize, size - 16),
  };
}

export const McosSignature = {
  /** Whether this browser was built with the MCOS root certificate. */
  get available() {
    return !!MCOS_ROOT;
  },

  /**
   * Checks a file's MCOS signature.
   *
   * @param {string} path
   * @returns {Promise<"signed"|"none"|"broken">}
   *          "none": it has no MCOS signature (it may still have Mozilla's).
   */
  async check(path) {
    if (!MCOS_ROOT) {
      return "none";
    }
    try {
      // (most extensions have no block: don't read those whole)
      let { size } = await IOUtils.stat(path);
      if (size < 38) {
        return "none";
      }
      let tail = await IOUtils.read(path, { offset: size - 8, maxBytes: 8 });
      if (String.fromCharCode(...tail) != MAGIC) {
        return "none";
      }
      let parts = split(await IOUtils.read(path));
      if (!parts) {
        return "none";
      }
      let digest = await crypto.subtle.digest("SHA-256", parts.certificate);
      if (BLOCKED.has(hex(new Uint8Array(digest)))) {
        return "broken";
      }
      let root = readCertificate(
        Uint8Array.from(atob(MCOS_ROOT), c => c.charCodeAt(0))
      );
      let signer = readCertificate(parts.certificate);
      if (
        !signer.codeSigning ||
        !(await rsaVerify(root.publicKey, signer.signature, signer.signed))
      ) {
        return "broken";
      }
      let prefix = new TextEncoder().encode(PREFIX);
      let data = new Uint8Array(prefix.length + parts.data.length);
      data.set(prefix);
      data.set(parts.data, prefix.length);
      return (await rsaVerify(signer.publicKey, parts.signature, data))
        ? "signed"
        : "broken";
    } catch (e) {
      console.error(`MCOS signature of ${path}: ${e}`);
      return "broken";
    }
  },
};
