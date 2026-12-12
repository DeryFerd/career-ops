// Run:  node --test tests/lib/no-follow-read.test.mjs
//
// The CV Studio's document loader and the jds/ reference reader share one rule:
// a link is not read, a non-regular file is not read, and a file swapped after
// the containment check is not read. These cases pin the reader's answers so the
// caller can decide what a refusal means (an absent cv.md is valid, a linked one
// is not).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readTextNoFollow } from "../../../src/lib/cv-studio/no-follow-read.mjs";

function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "no-follow-read-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("reads a regular file", (t) => {
  const dir = sandbox(t);
  const file = path.join(dir, "cv.md");
  fs.writeFileSync(file, "# Jane Doe\n");
  assert.deepEqual(readTextNoFollow(file), { status: "ok", text: "# Jane Doe\n" });
});

test("reports a missing file as missing", (t) => {
  const dir = sandbox(t);
  assert.deepEqual(readTextNoFollow(path.join(dir, "absent.md")), { status: "missing" });
});

test("refuses a directory", (t) => {
  const dir = sandbox(t);
  fs.mkdirSync(path.join(dir, "sub"));
  assert.deepEqual(readTextNoFollow(path.join(dir, "sub")), { status: "not-file" });
});

test("refuses a link, even one pointing at a readable file", (t) => {
  const dir = sandbox(t);
  const target = path.join(dir, "cv.md");
  const link = path.join(dir, "linked.md");
  fs.writeFileSync(target, "# Jane Doe\n");
  try {
    fs.symlinkSync(target, link);
  } catch (err) {
    if (err.code === "EPERM" || err.code === "EACCES") {
      t.skip("this account cannot create a symlink (Windows without Developer Mode)");
      return;
    }
    throw err;
  }
  assert.deepEqual(readTextNoFollow(link), { status: "link" });
});

test("refuses a link that leaves the folder", (t) => {
  const dir = sandbox(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "no-follow-read-outside-"));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const secret = path.join(outside, "secret.md");
  const link = path.join(dir, "cv.md");
  fs.writeFileSync(secret, "not yours\n");
  try {
    fs.symlinkSync(secret, link);
  } catch (err) {
    if (err.code === "EPERM" || err.code === "EACCES") {
      t.skip("this account cannot create a symlink (Windows without Developer Mode)");
      return;
    }
    throw err;
  }
  assert.deepEqual(readTextNoFollow(link), { status: "link" });
});

test("a caller's accept predicate can refuse by size, with the real stat", (t) => {
  const dir = sandbox(t);
  const file = path.join(dir, "capture.txt");
  const body = "x".repeat(64);
  fs.writeFileSync(file, body);

  const seen = [];
  const refused = readTextNoFollow(file, { accept: (stat) => { seen.push(stat.size); return false; } });
  assert.deepEqual(refused, { status: "refused" });
  assert.deepEqual(seen, [64], "accept is called with the size from fstat, not a path stat");

  assert.deepEqual(readTextNoFollow(file, { accept: (stat) => stat.size <= 64 }), { status: "ok", text: body });
});

test("a name that is a directory after the swap is not-file, not a read", (t) => {
  const dir = sandbox(t);
  const file = path.join(dir, "cv.md");
  fs.writeFileSync(file, "# Jane Doe\n");
  // The interesting half of the fstat: the open succeeds, and the handle says
  // directory. A path stat taken before the open could have said file.
  fs.rmSync(file);
  fs.mkdirSync(file);
  assert.deepEqual(readTextNoFollow(file), { status: "not-file" });
});