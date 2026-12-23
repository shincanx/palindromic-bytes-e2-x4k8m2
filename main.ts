// Longest palindromic substring length, one answer per input line.
//
// The whole job is deliberately kept at the byte level. The input
// alphabet is printable ASCII, which sounds tame until you notice it
// includes the space character and every punctuation mark that
// textbook solutions like to borrow as sentinels. A caret, a hash, or
// a dollar sign can all show up as ordinary data here, so any scheme
// that rewrites the text by interleaving marker characters is one
// unlucky test line away from silently corrupting its own input.
// This program never rewrites the text at all. It reads the file as
// raw bytes and runs two separate linear scans over those bytes:
// one for palindromes with an odd length (a single centre byte) and
// one for palindromes with an even length (a centre that falls
// between two bytes). Splitting the parities is what removes the
// need for markers entirely; each scan only ever compares bytes
// that were actually present in the file.
//
// Both scans are Manacher's algorithm, and the invariant that makes
// them linear is worth stating plainly. While sweeping centres from
// left to right we remember the palindrome that reaches furthest to
// the right so far, described by its interval [l, r]. When the next
// centre i still lies inside that interval, its mirror centre j on
// the other side of the interval's middle has already been measured,
// and symmetry guarantees that i inherits at least the smaller of
// j's radius and the distance from i to the right edge r. That
// inherited radius is a proven lower bound, never a guess, so the
// expansion loop only has to test byte pairs beyond what symmetry
// already settled. Every successful comparison pushes r further
// right, r never moves backwards, and it can advance at most the
// length of the line, so the total comparison work per line is
// linear even on adversarial inputs such as five thousand copies of
// the same byte, where naive expansion around every centre would
// degrade to quadratic behaviour and blow the time limit.
//
// Radius conventions, because off-by-one errors live here. For the
// odd scan, d[i] counts how many palindromes are centred at i, which
// is the same as saying the longest one spans bytes i-d[i]+1 through
// i+d[i]-1 and has length 2*d[i]-1. A lone byte always qualifies, so
// d[i] is at least one for every position of a non-empty line. For
// the even scan, d[i] is the largest radius such that the bytes
// i-d[i] through i+d[i]-1 form a palindrome, giving length 2*d[i];
// here zero is a perfectly good value when the two bytes straddling
// the centre already differ. The answer for a line is simply the
// best length seen across both scans, and an empty line answers
// zero without entering either scan.
//
// Input and output follow the file-based contract of the grader.
// Exactly one .in file sits in the input folder; the answer file
// carries the same identifier with an .out suffix in the output
// folder. Folder locations come from the environment when the local
// harness provides them and fall back to the fixed grader paths
// otherwise. Lines are separated by line-feed bytes, every line
// including the last is terminated, and the empty remainder after
// the final terminator is not a line, so it earns no answer. Case
// is significant, spaces are ordinary bytes, and nothing is trimmed,
// folded, or dropped anywhere along the way. Each answer is a plain
// decimal integer followed by a line feed, in input order.
//
// Determinism is trivially satisfied: there is no randomness, no
// clock, no hash iteration order, and no floating point anywhere in
// the computation, so repeated runs produce byte-identical output.
// Only Node built-in modules are imported, and the import list is
// kept to the filesystem and path helpers actually used, which keeps
// interpreter startup as lean as the runtime allows. That matters
// because the time budget includes process startup, and the heaviest
// tests pack a megabyte of long, highly repetitive lines into a
// single file. Working on one buffer for the entire file, instead of
// decoding strings line by line, avoids per-line allocation churn
// and keeps the hot loops reading straight from a typed array.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// One scratch array of radii serves every line and both parities.
// The odd scan finishes before the even scan starts, and each scan
// only ever reads radii it wrote earlier in that same scan, so a
// single buffer sized for the longest legal line is enough. Reusing
// it removes two typed-array allocations from every line, which is
// the dominant overhead when a test packs twenty thousand short
// lines into one file: there the arithmetic per line is trivial and
// allocator churn, not comparisons, sets the pace. Stale values
// beyond the current line length are never read, because mirror
// indices always fall inside the interval already processed.
const radii = new Int32Array(5000);

// Measure the longest palindromic substring inside data[start..end).
// The slice is described by offsets into the shared file buffer so
// that no per-line copy of the bytes is ever made. A line that is
// itself a palindrome ends the work immediately: no later centre and
// no other parity can beat the full length, so both scans bail out
// the moment the best length reaches the line length. That shortcut
// fires constantly on the whole-line and all-same-byte tests, where
// the very first centres already settle the answer. Single-byte and
// two-byte lines are answered directly for the same reason; spinning
// up the general machinery for them would cost more than the answer.
function longestInLine(data, start, end) {
  const n = end - start;
  if (n < 2) return n;
  if (n === 2) return data[start] === data[start + 1] ? 2 : 1;

  // Very short lines take a direct expansion path. Below a couple of
  // dozen bytes the mirror bookkeeping of the linear scans costs
  // more than the handful of comparisons it could ever save, and
  // tests with tens of thousands of tiny lines are exactly where
  // that constant factor shows. Expansion is still exact here: it
  // tries every centre, odd and even, and stops expanding a centre
  // at the first mismatched pair, which on short mixed-alphabet
  // lines happens almost immediately.
  if (n <= 24) {
    let bestShort = 1;
    for (let c = 0; c < n; c++) {
      let lo = c;
      let hi = c;
      while (lo >= 0 && hi < n && data[start + lo] === data[start + hi]) {
        if (hi - lo + 1 > bestShort) bestShort = hi - lo + 1;
        lo--;
        hi++;
      }
      lo = c;
      hi = c + 1;
      while (lo >= 0 && hi < n && data[start + lo] === data[start + hi]) {
        if (hi - lo + 1 > bestShort) bestShort = hi - lo + 1;
        lo--;
        hi++;
      }
      if (bestShort === n) return n;
    }
    return bestShort;
  }

  let best = 1;
  const d = radii;

  // Odd-length palindromes: centre on a single byte. The inherited
  // radius is the smaller of the mirror radius and the distance to
  // the right edge; a plain comparison picks it without a Math.min
  // call in the hot loop.
  let l = 0;
  let r = -1;
  for (let i = 0; i < n; i++) {
    let k = 1;
    if (i <= r) {
      const mirror = d[l + r - i];
      const room = r - i + 1;
      k = mirror < room ? mirror : room;
    }
    while (
      i - k >= 0 &&
      i + k < n &&
      data[start + i - k] === data[start + i + k]
    ) {
      k++;
    }
    d[i] = k;
    const len = 2 * k - 1;
    if (len > best) {
      if (len === n) return n;
      best = len;
    }
    if (i + k - 1 > r) {
      l = i - k + 1;
      r = i + k - 1;
    }
  }

  // If the odd scan already found a palindrome covering all but one
  // byte, the even scan can only matter by finding the whole line.
  // For odd-length lines that is impossible (even lengths top out at
  // n-1 there), and for even-length lines a single two-pointer sweep
  // settles the whole-line question far cheaper than a full second
  // scan. Alternating lines land here constantly.
  if (best === n - 1) {
    if (n % 2 === 1) return best;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi && data[start + lo] === data[start + hi]) {
      lo++;
      hi--;
    }
    return lo >= hi ? n : best;
  }

  // Even-length palindromes: centre between two bytes. Same mirror
  // reasoning, with the mirror index shifted by one because even
  // centres sit on the gaps between positions rather than on them.
  l = 0;
  r = -1;
  for (let i = 0; i < n; i++) {
    let k = 0;
    if (i <= r) {
      const mirror = d[l + r - i + 1];
      const room = r - i + 1;
      k = mirror < room ? mirror : room;
    }
    while (
      i - k - 1 >= 0 &&
      i + k < n &&
      data[start + i - k - 1] === data[start + i + k]
    ) {
      k++;
    }
    d[i] = k;
    const len = 2 * k;
    if (len > best) {
      if (len === n) return n;
      best = len;
    }
    if (i + k - 1 > r) {
      l = i - k;
      r = i + k - 1;
    }
  }

  return best;
}

// Locate the single input file and read it in one go.
const names = readdirSync(process.env.MAKEFUN_INPUT_DIR ?? "/input");
let inputName = names[0];
for (const name of names) {
  if (name.endsWith(".in")) {
    inputName = name;
    break;
  }
}
const data = readFileSync(
  join(process.env.MAKEFUN_INPUT_DIR ?? "/input", inputName),
);

// Walk the buffer once, cutting a line at every line-feed byte.
// A trailing terminator ends the last real line; the scan stops at
// the end of the buffer, so no phantom empty line is emitted after
// it. A file that somehow lacks a final terminator still yields its
// last partial line rather than losing it.
// Answers accumulate as numbers and are joined into the output text
// exactly once at the end, so the per-line path does no string
// formatting at all and the file is written in a single call.
const answers = [];
let lineStart = 0;
for (let i = 0; i < data.length; i++) {
  if (data[i] === 10) {
    answers.push(longestInLine(data, lineStart, i));
    lineStart = i + 1;
  }
}
if (lineStart < data.length) {
  answers.push(longestInLine(data, lineStart, data.length));
}

const outputName = inputName.endsWith(".in")
  ? inputName.slice(0, -3) + ".out"
  : inputName + ".out";
writeFileSync(
  join(process.env.MAKEFUN_OUTPUT_DIR ?? "/output", outputName),
  answers.length === 0 ? "" : answers.join("\n") + "\n",
);
