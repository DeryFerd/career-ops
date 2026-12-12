// web/src/lib/cv-studio/no-follow-read.mjs — read a data-root file without
// following a link, and say why when it refuses.
//
// The CV Studio loads three user-layer files (the tailored HTML, the report and
// cv.md) and the reference panel loads a jds/ capture. All four are the user's
// own files in the data root, and the rule for all four is the one
// readCaptureText used to spell out on its own: a link is not read, a FIFO is
// not read, and a file swapped after the containment check is not read either —
// the check happens on the open handle (fstat), not on the path.
//
// The reader returns a status instead of throwing for the four expected
// refusals, because the caller decides what a refusal means: a jds/ capture that
// is gone or a link is simply not there (the panel says so), while the studio
// refuses the document it cannot trust. Every other error (EACCES, EIO) is
// thrown, so a real read failure is never reported as "unsupported format".
//
// Plain .mjs so `node --test` can import it with no build step (web/AGENTS.md).

import fs from "node:fs";

const NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;
const NONBLOCK = fs.constants.O_NONBLOCK ?? 0;

// open() with O_NOFOLLOW refuses a link with ELOOP (EMLINK on FreeBSD).
const LINK_REFUSED = new Set(["ELOOP", "EMLINK"]);

/**
 * @typedef {{ status: "ok", text: string }
 *   | { status: "missing" | "link" | "not-file" | "refused" }} NoFollowRead
 */

/**
 * Read a text file, refusing a link, a non-regular file, or one the caller's
 * `accept` predicate rejects (a size cap, an extension rule).
 *
 * @param {string} file
 * @param {{ accept?: (stat: import("node:fs").Stats) => boolean }} [options]
 * @returns {NoFollowRead}
 * @throws {NodeJS.ErrnoException} Any error other than "gone" or "is a link".
 */
export function readTextNoFollow(file, { accept = () => true } = {}) {
  /** @type {number} */
  let fd;
  try {
    // Without O_NOFOLLOW (Windows) refuse a link before opening. A link swapped
    // in between the two calls is still caught by the fstat below.
    if (!NOFOLLOW && fs.lstatSync(file).isSymbolicLink()) return { status: "link" };
    fd = fs.openSync(file, fs.constants.O_RDONLY | NOFOLLOW | NONBLOCK);
  } catch (err) {
    const code = /** @type {NodeJS.ErrnoException} */ (err)?.code;
    if (code === "ENOENT") return { status: "missing" };
    if (code && LINK_REFUSED.has(code)) return { status: "link" };
    throw err;
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return { status: "not-file" };
    if (!accept(stat)) return { status: "refused" };
    const buf = Buffer.alloc(stat.size);
    let read = 0;
    while (read < stat.size) {
      const got = fs.readSync(fd, buf, read, stat.size - read, read);
      if (got === 0) break;
      read += got;
    }
    return { status: "ok", text: buf.subarray(0, read).toString("utf8") };
  } finally {
    fs.closeSync(fd);
  }
}