#!/usr/bin/env python3
"""Privacy guard for this fork, implemented with only the standard library.

The repository carries the full upstream history. The guard judges only what this fork adds on
top of its upstream base (the commit named in tools/privacy/fork-base):

- lines the index or a commit adds, not lines that only moved within a file with no new line
  beside them; for a merge, only lines that are new against every parent, so content merged in
  from upstream is not judged again;
- the names of files and submodules the fork adds or renames;
- the message, author and committer of every commit not reachable from the base.

It looks for personal data (LAN addresses, home paths, emails, credentials, image-generation
metadata) and checks that commit identities use a noreply address. A finding is reported as
``location: rule_id -- why``; the matched value is never printed. Exit status: 0 clean,
1 findings, 2 usage or internal error. The guard fails closed: content it cannot read or decode
is a finding, not a pass.

With --extract-to DIR it scans nothing and writes the same scoped content to DIR instead
(lines outside the scope blanked, so line numbers hold), for the secret scanner to read.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import struct
import subprocess
import sys
import zlib
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import NamedTuple

EXIT_CLEAN, EXIT_FINDINGS, EXIT_ERROR = 0, 1, 2

HERE = Path(__file__).resolve().parent
PUBLIC_RULES = HERE / "privacy_rules.json"
BASE_FILE = "tools/privacy/fork-base"
PRIVATE_RULES_ENV = "Z3CODE_PRIVATE_RULES"
REQUIRE_PRIVATE_ENV = "Z3CODE_REQUIRE_PRIVATE"
EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"

DOCUMENT_LISTS = (
    "rules",
    "allow_literals",
    "allow_patterns",
    "allowed_emails",
    "allowed_binary_suffixes",
)
DOCUMENT_KEYS = frozenset({"version", "note", *DOCUMENT_LISTS})  # "note" is free text, ignored
RULE_REQUIRED = frozenset({"id", "pattern", "why"})
RULE_KEYS = RULE_REQUIRED | {"flags", "suffixes"}
FLAG_BITS = {"i": re.IGNORECASE}

SHORT_SHA = 12
OBJECT_ID = re.compile(r"[0-9a-f]{40}|[0-9a-f]{64}")
ZERO_ID = re.compile(r"0{40}|0{64}")
IDENT_FIELDS = ("author", "committer", "tagger")
IDENT_EMAIL = re.compile(r"<([^<>]*)>$")
HUNK = re.compile(rb"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@")
SUBMODULE_MODE = "160000"
# Runs of added lines with at most this many unchanged lines between them are one block.
NEAR = 3
SCISSORS = "# ------------------------ >8 ------------------------"

CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]")

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
PNG_TEXT_CHUNKS = (b"tEXt", b"zTXt", b"iTXt")
PNG_PIXEL_CHUNKS = (b"IDAT", b"fdAT")
ICO_SIGNATURES = (b"\0\0\1\0", b"\0\0\2\0")  # icon, cursor
WEBP_PIXEL_CHUNKS = (b"VP8 ", b"VP8L", b"ALPH")
ANMF_HEADER = 16  # frame position, size, duration and flags, before the frame's own chunks
CUT = b"\n"  # stands in for a pixel payload cut from a raw read, so its neighbours are not joined
GENERATION_KEYS = frozenset({"prompt", "workflow", "parameters", "comment", "description"})
MAX_INFLATED = 64 * 1024 * 1024

WHY_GENERATION = (
    "image carries generation metadata (prompt, workflow or parameters); "
    "strip it or keep the image out of the repository"
)
WHY_BINARY = (
    "binary file cannot be scanned; only image suffixes in allowed_binary_suffixes may be binary"
)
WHY_NOT_UTF8 = "file is not valid UTF-8, so it cannot be scanned"
WHY_UNREADABLE = "content could not be read, so it cannot be scanned"
WHY_BAD_IMAGE = "PNG chunks could not be parsed or decoded, so its metadata cannot be checked"
WHY_BASE_MOVED = (
    "a pull request cannot move the fork base: tools/privacy/fork-base must stay as the base "
    "branch has it; merge upstream in a guarded clone and push the merge from there"
)
WHY_BASE_BEHIND = (
    "the fork base of the base branch is not an ancestor of this commit; update this branch from "
    "the base branch"
)
WHY_IDENTITY = (
    "email is not on the allowed_emails list; set your GitHub noreply address (Settings > Emails): "
    "git config user.email '<id>+<name>@users.noreply.github.com'"
)


class ScanError(Exception):
    """A usage or environment problem that stops the scan (exit status 2)."""


class Hit(NamedTuple):
    """One rule firing on one line of some content."""

    line: int
    rule_id: str
    why: str


class Finding(NamedTuple):
    """A hit with the place it was found; ``str()`` is the report line."""

    where: str
    line: int
    rule_id: str
    why: str

    def __str__(self) -> str:
        # A file name may hold a newline; escape it so one finding stays one line.
        where = CONTROL_CHARS.sub(lambda match: f"\\x{ord(match.group()):02x}", self.where)
        return f"{where}:{self.line}: {self.rule_id} -- {self.why}"


@dataclass(frozen=True)
class Rule:
    """A compiled deny rule, optionally limited to some file suffixes."""

    id: str
    regex: re.Pattern[str]
    why: str
    suffixes: tuple[str, ...]


@dataclass(frozen=True)
class RuleSet:
    """Everything the scanner needs from the merged rules documents."""

    rules: tuple[Rule, ...]
    allow: tuple[re.Pattern[str], ...]
    allowed_emails: tuple[re.Pattern[str], ...]
    binary_suffixes: frozenset[str]


# --- rules -------------------------------------------------------------------------


def read_document(path: Path) -> dict:
    """Read one rules file and check that its outer shape is right."""
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ScanError(f"cannot read rules file {path}: {exc}") from exc
    if not isinstance(document, dict) or document.get("version") != 1:
        raise ScanError(f'{path}: expected a JSON object with "version": 1')
    unknown = sorted(set(document) - DOCUMENT_KEYS)
    if unknown:
        raise ScanError(f"{path}: unknown key(s): {', '.join(unknown)}")
    for key in DOCUMENT_LISTS:
        if not isinstance(document.get(key, []), list):
            raise ScanError(f"{path}: {key} must be a list")
    return document


def compile_pattern(pattern: str, flags: int, where: str) -> re.Pattern[str]:
    """Compile one regex; an error names the entry, never the pattern text."""
    try:
        return re.compile(pattern, flags)
    except re.error as exc:
        raise ScanError(f"{where}: invalid pattern ({exc.msg})") from exc


def literal_pattern(literal: str) -> re.Pattern[str]:
    """Match a literal as a whole token: never glued to a word character at an alphanumeric edge."""
    head = r"(?<!\w)" if literal[0].isalnum() else ""
    tail = r"(?!\w)" if literal[-1].isalnum() else ""
    return re.compile(head + re.escape(literal) + tail)


def compile_rule(raw: object, where: str) -> Rule:
    """Validate and compile one entry of ``rules``."""
    if not isinstance(raw, dict) or not RULE_REQUIRED <= set(raw) <= RULE_KEYS:
        raise ScanError(f"{where}: needs id, pattern and why, and may add flags and suffixes")
    flags, suffixes = raw.get("flags", ""), raw.get("suffixes", [])
    required = (raw["id"], raw["pattern"], raw["why"], flags)
    if not all(isinstance(value, str) for value in required):
        raise ScanError(f"{where}: id, pattern, why and flags must be strings")
    if set(flags) - set(FLAG_BITS) or not isinstance(suffixes, list):
        raise ScanError(f"{where}: flags allows only i, suffixes must be a list")
    bits = 0
    for letter in flags:
        bits |= FLAG_BITS[letter]
    regex = compile_pattern(raw["pattern"], bits, where)
    return Rule(raw["id"], regex, raw["why"], tuple(str(item).lower() for item in suffixes))


def compile_rules(document: dict, origin: str) -> RuleSet:
    """Validate a rules document and compile every pattern in it."""
    for key in DOCUMENT_LISTS[1:]:
        if not all(isinstance(item, str) and item for item in document.get(key, [])):
            raise ScanError(f"{origin}: {key} must be a list of non-empty strings")
    rules = [
        compile_rule(raw, f"{origin}: rules entry {number}")
        for number, raw in enumerate(document.get("rules", []), start=1)
    ]
    allow = [literal_pattern(item) for item in document.get("allow_literals", [])]
    allow += [
        compile_pattern(item, 0, f"{origin}: allow_patterns entry {number}")
        for number, item in enumerate(document.get("allow_patterns", []), start=1)
    ]
    emails = [
        compile_pattern(item, 0, f"{origin}: allowed_emails entry {number}")
        for number, item in enumerate(document.get("allowed_emails", []), start=1)
    ]
    suffixes = frozenset(item.lower() for item in document.get("allowed_binary_suffixes", []))
    return RuleSet(tuple(rules), tuple(allow), tuple(emails), suffixes)


def merge_rulesets(first: RuleSet, second: RuleSet) -> RuleSet:
    """Concatenate two rule sets, as the rules files promise."""
    return RuleSet(
        first.rules + second.rules,
        first.allow + second.allow,
        first.allowed_emails + second.allowed_emails,
        first.binary_suffixes | second.binary_suffixes,
    )


def load_ruleset(path: Path) -> RuleSet:
    """Read, validate and compile one rules file."""
    return compile_rules(read_document(path), str(path))


def private_rules_path() -> Path:
    """Where the owner's private rules live (``Z3CODE_PRIVATE_RULES`` overrides)."""
    override = os.environ.get(PRIVATE_RULES_ENV)
    if override:
        return Path(override).expanduser()
    return Path.home() / ".config" / "z3code" / "private_rules.json"


def load_rules(public_path: Path, use_private: bool) -> tuple[RuleSet, str]:
    """Load the public rules, merge the private file if present, and say what happened."""
    rules = load_ruleset(public_path)
    if not use_private:
        return rules, "private rules skipped (--no-private)"
    path = private_rules_path()
    if not path.is_file():
        if os.environ.get(REQUIRE_PRIVATE_ENV) == "1":
            raise ScanError(f"{REQUIRE_PRIVATE_ENV}=1 but there is no private rules file at {path}")
        return rules, "private rules not loaded (0 rules)"
    private = load_ruleset(path)
    return merge_rulesets(rules, private), f"private rules loaded ({len(private.rules)} rules)"


# --- matching ----------------------------------------------------------------------


def blank_allowed(line: str, rules: RuleSet) -> str:
    """Replace every allowed literal and allow-pattern match with spaces of equal length."""
    for pattern in rules.allow:
        line = pattern.sub(lambda match: " " * len(match.group()), line)
    return line


def scan_text(text: str, rules: RuleSet, suffix: str) -> list[Hit]:
    """Run every applicable rule over each line; a rule fires at most once per line."""
    applicable = [rule for rule in rules.rules if not rule.suffixes or suffix in rule.suffixes]
    hits = []
    for number, line in enumerate(text.split("\n"), start=1):
        if not line.strip():
            continue
        cleaned = blank_allowed(line, rules)
        fired = (rule for rule in applicable if rule.regex.search(cleaned))
        hits += [Hit(number, rule.id, rule.why) for rule in fired]
    return hits


def to_findings(where: str, hits: Iterable[Hit]) -> list[Finding]:
    """Attach a location to hits."""
    return [Finding(where, hit.line, hit.rule_id, hit.why) for hit in hits]


def scan_values(values: Iterable[str], rules: RuleSet, suffix: str) -> list[Hit]:
    """Scan decoded metadata strings; an image reports each rule once, on line 1."""
    found: dict[str, Hit] = {}
    for value in values:
        for hit in scan_text(value, rules, suffix):
            found.setdefault(hit.rule_id, Hit(1, hit.rule_id, hit.why))
    return list(found.values())


# --- images ------------------------------------------------------------------------


def inflate(raw: bytes) -> bytes:
    """Decompress a zlib stream, refusing truncated streams and decompression bombs."""
    inflater = zlib.decompressobj()
    out = inflater.decompress(raw, MAX_INFLATED + 1)
    if len(out) > MAX_INFLATED or not inflater.eof:
        raise ValueError("compressed text is truncated or too large")
    return out


def decode_text_chunk(kind: bytes, payload: bytes) -> list[str]:
    """Return ``[keyword, text, ...]`` of a tEXt, zTXt or iTXt chunk.

    Raises ValueError when the chunk is malformed, zlib.error when its compressed text is corrupt.
    """
    key, sep, rest = payload.partition(b"\0")
    if not sep:
        raise ValueError("text chunk has no keyword separator")
    fields = [key.decode("latin-1")]
    if kind == b"tEXt":
        fields.append(rest.decode("latin-1"))
    elif kind == b"zTXt":
        if rest[:1] != b"\0":
            raise ValueError("unknown compression method")
        fields.append(inflate(rest[1:]).decode("latin-1"))
    else:
        if len(rest) < 2:
            raise ValueError("short iTXt chunk")
        compressed, method = rest[0], rest[1]
        language, sep_a, rest = rest[2:].partition(b"\0")
        translated, sep_b, text = rest.partition(b"\0")
        if not (sep_a and sep_b) or (compressed and method != 0):
            raise ValueError("malformed iTXt chunk")
        if compressed:
            text = inflate(text)
        fields += [language.decode("latin-1"), translated.decode("utf-8"), text.decode("utf-8")]
    return fields


def raw_views(data: bytes) -> list[str]:
    """Latin-1 text of raw bytes, plus a NUL-free view so UTF-16 strings read as ASCII."""
    views = [data.decode("latin-1")]
    if b"\0" in data:
        views.append(data.replace(b"\0", b"").decode("latin-1"))
    return views


def has_class_type(text: str) -> bool:
    """True if the text holds a ComfyUI node graph (``"class_type"``)."""
    return '"class_type"' in text


def looks_generated(text: str) -> bool:
    """True if raw image bytes carry a ComfyUI graph or an A1111-style parameters block."""
    a1111 = "Steps: " in text and "Sampler: " in text
    return has_class_type(text) or a1111 or "parameters" in text


def png_chunks(data: bytes) -> Iterator[tuple[bytes, int, int]]:
    """Yield the type, payload start and payload end of each PNG chunk, up to and including IEND.

    Each payload is followed by its 4-byte CRC. Raises ValueError or struct.error when a chunk
    runs past the data or there is no IEND chunk.
    """
    pos, ended = len(PNG_SIGNATURE), False
    while pos < len(data) and not ended:
        length, kind = struct.unpack_from(">I4s", data, pos)
        start = pos + 8
        end = start + length + 4  # payload plus CRC
        if end > len(data):
            raise ValueError("truncated chunk")
        yield kind, start, start + length
        pos, ended = end, kind == b"IEND"
    if not ended:
        raise ValueError("no IEND chunk")


def read_png_text(kind: bytes, payload: bytes) -> tuple[list[str], bool]:
    """Decode a PNG text chunk; also whether its keyword or a field marks generation metadata."""
    fields = decode_text_chunk(kind, payload)
    return fields, fields[0].lower() in GENERATION_KEYS or any(map(has_class_type, fields))


def read_png(data: bytes) -> tuple[list[str], bool]:
    """Walk a PNG: decode text chunks, read other chunks (not pixels) raw.

    Returns the strings to scan and whether generation metadata was seen. Raises
    ValueError, struct.error or zlib.error when the file cannot be parsed.
    """
    values: list[str] = []
    generated = False
    leftover = bytearray()
    for kind, start, stop in png_chunks(data):
        if kind in PNG_TEXT_CHUNKS:
            fields, seen = read_png_text(kind, data[start:stop])
            values += fields
            generated |= seen
        elif kind not in PNG_PIXEL_CHUNKS:
            leftover += data[start:stop]
        after = stop + 4
    leftover += data[after:]
    views = raw_views(bytes(leftover))
    return values + views, generated or any(map(has_class_type, views))


def bitmap_end(image: bytes) -> int:
    """End of an icon bitmap entry's colour table and bitmaps, from its header; 0 if it is not one.

    The entry must open with an uncompressed BITMAPINFOHEADER whose height counts both bitmaps
    (the colour bitmap, then the 1-bit mask), and the bitmaps must fit inside the entry.
    """
    if len(image) < 40:
        return 0
    header = struct.unpack_from("<IiiHHIIiiII", image)
    size, width, height, _, bits, compression, _, _, _, used, _ = header
    if size != 40 or compression != 0 or width <= 0 or height <= 0 or height % 2:
        return 0
    if bits in (1, 4, 8) and used <= 2**bits:
        table = (used or 2**bits) * 4
    elif bits in (16, 24, 32) and used == 0:
        table = 0
    else:
        return 0
    row = (width * bits + 31) // 32 * 4 + (width + 31) // 32 * 4
    end = 40 + table + height // 2 * row
    return end if end <= len(image) else 0


def read_ico(data: bytes) -> tuple[list[str], bool]:
    """Walk an ICO or CUR: read the whole file raw, in file order, except its pixel payloads.

    An embedded PNG skips only the payloads of its IDAT and fdAT chunks; its signature, chunk
    lengths, types and CRCs, other payloads and any bytes after IEND are read raw, and its text
    chunks are also decoded. A bitmap entry skips only its colour table and bitmaps, at the range
    its header gives; its header and any bytes after the bitmaps are read raw, and an entry that
    does not lay out as a bitmap is read raw whole. Each skipped part (one IDAT or fdAT payload, or
    a bitmap entry's colour table and bitmaps together) is read as one newline, so the bytes on
    either side of it do not run together. The directory and any bytes no image covers (gaps,
    trailing data) are read raw. Raises ValueError, struct.error or zlib.error when an entry
    points outside the file, images overlap or an embedded PNG cannot be parsed.
    """
    (count,) = struct.unpack_from("<H", data, 4)
    pos = 6 + 16 * count
    images = []
    for number in range(count):
        size, offset = struct.unpack_from("<II", data, 14 + 16 * number)
        images.append((offset, size))
    values: list[str] = []
    generated = False
    leftover = bytearray(data[:pos])
    for offset, size in sorted(images):
        if offset < pos or offset + size > len(data):
            raise ValueError("image data overlaps or lies outside the file")
        leftover += data[pos:offset]
        image = data[offset : offset + size]
        if image.startswith(PNG_SIGNATURE):
            kept = 0
            for kind, start, stop in png_chunks(image):
                if kind in PNG_TEXT_CHUNKS:
                    fields, seen = read_png_text(kind, image[start:stop])
                    values += fields
                    generated |= seen
                elif kind in PNG_PIXEL_CHUNKS:
                    leftover += image[kept:start] + CUT
                    kept = stop
            leftover += image[kept:]
        else:
            end = bitmap_end(image)
            leftover += image[:40] + CUT + image[end:] if end else image
        pos = offset + size
    leftover += data[pos:]
    views = raw_views(bytes(leftover))
    return values + views, generated or any(map(looks_generated, views))


def read_riff_chunks(data: bytes, pos: int, end: int, leftover: bytearray, frames: bool) -> None:
    """Add every byte of the chunks in ``data[pos:end]`` to ``leftover``, except WebP pixels.

    Each VP8, VP8L or ALPH payload is added as one newline, so the bytes on either side of it do
    not run together. With ``frames`` (the top level), an ANMF chunk is an animation frame: its
    header is added and its own chunks are walked without ``frames``. Otherwise ANMF is added
    whole like any unknown chunk, so frames are walked one level deep at most.
    """
    while pos < end:
        kind, length = struct.unpack_from("<4sI", data, pos)
        start = pos + 8
        stop = start + length
        if stop + length % 2 > end:
            raise ValueError("chunk runs past its container")
        leftover += data[pos:start]
        if kind == b"ANMF" and frames:
            if length < ANMF_HEADER:
                raise ValueError("short ANMF chunk")
            leftover += data[start : start + ANMF_HEADER]
            read_riff_chunks(data, start + ANMF_HEADER, stop, leftover, frames=False)
        elif kind in WEBP_PIXEL_CHUNKS:
            leftover += CUT
        else:
            leftover += data[start:stop]
        pos = stop + length % 2
        leftover += data[stop:pos]


def read_webp(data: bytes) -> tuple[list[str], bool]:
    """Walk a WebP: skip VP8, VP8L and ALPH payloads, read every other byte raw, in file order.

    Pixel payloads are skipped at the top level and inside a top-level ANMF frame, each read as
    one newline so the bytes on either side of it do not run together. Chunk and frame headers,
    metadata and unknown chunks, an ANMF chunk inside a frame (whole), and bytes after the RIFF
    length are read raw. Raises ValueError or struct.error when the RIFF length cannot hold the
    WEBP form type or a length runs past its container.
    """
    (size,) = struct.unpack_from("<I", data, 4)
    end = 8 + size
    if size < 4 or end > len(data):
        raise ValueError("RIFF length is too short for WEBP or runs past the file")
    leftover = bytearray(data[:12])
    read_riff_chunks(data, 12, end, leftover, frames=True)
    leftover += data[end:]
    views = raw_views(bytes(leftover))
    return views, any(map(looks_generated, views))


def read_container(data: bytes) -> tuple[list[str], bool]:
    """Read an ICO, CUR or WebP by structure; anything else, or a file that will not parse, raw."""
    reader = None
    if data[:4] in ICO_SIGNATURES:
        reader = read_ico
    elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        reader = read_webp
    if reader:
        try:
            return reader(data)
        except (ValueError, struct.error, zlib.error):
            pass
    views = raw_views(data)
    return views, any(map(looks_generated, views))


def scan_image(data: bytes, rules: RuleSet, suffix: str) -> list[Hit]:
    """Scan an image with an allowed suffix, choosing the reader by signature, not by suffix.

    ICO, CUR and WebP files are read whole as raw bytes, in file order, except their pixel
    payloads, each read as one newline so the bytes on either side of it do not run together, and
    the text chunks of a PNG inside an icon are decoded as well; a container that does not parse
    is read whole. A PNG file has its text chunks decoded, and the payloads of its other chunks
    (pixel payloads aside) and any bytes after IEND read as raw bytes; its signature and each
    chunk's length, type and CRC are not read. JPEG, GIF and every other format are read whole as
    raw bytes.

    Pixel payloads are the PNG IDAT and fdAT chunks and the WebP VP8, VP8L and ALPH chunks (at
    the top level or in a top-level frame), known by chunk type alone (their compressed image data
    is not inspected), and in an icon's bitmap entry its colour table and two bitmaps as one
    payload, at the range its header gives.
    """
    if data.startswith(PNG_SIGNATURE):
        try:
            values, generated = read_png(data)
        except (ValueError, struct.error, zlib.error):
            return [Hit(1, "undecodable", WHY_BAD_IMAGE)]
    else:
        values, generated = read_container(data)
    hits = scan_values(values, rules, suffix)
    if generated:
        hits.append(Hit(1, "generation_metadata", WHY_GENERATION))
    return hits


# --- the fork's own content --------------------------------------------------------


class Change(NamedTuple):
    """One file the new side has and one old side lacks or has differently (``git diff --raw``)."""

    status: str
    path: str
    mode: str
    blob: str
    old_mode: str
    old_blob: str


class Scoped(NamedTuple):
    """A file with the part of it the fork added: chosen line numbers, or all of it (None)."""

    path: str
    blob: str
    lines: frozenset[int] | None
    new_name: bool


def git(args: list[str], cwd: Path) -> bytes:
    """Run git with an argument list and return stdout; any failure is a ScanError."""
    try:
        done = subprocess.run(
            ["git", "--no-replace-objects", *args], cwd=cwd, capture_output=True, check=False
        )
    except OSError as exc:
        raise ScanError(f"cannot run git: {exc}") from exc
    if done.returncode != 0:
        detail = done.stderr.decode("utf-8", "replace").strip()
        raise ScanError(f"git {args[0]} failed: {detail}")
    return done.stdout


def git_ok(args: list[str], cwd: Path) -> bool:
    """Run a git query whose answer is its exit status."""
    done = subprocess.run(
        ["git", "--no-replace-objects", *args], cwd=cwd, capture_output=True, check=False
    )
    return done.returncode == 0


def repo_root() -> Path:
    """The top-level directory of the repository containing the current directory."""
    return Path(os.fsdecode(git(["rev-parse", "--show-toplevel"], Path.cwd()).strip()))


def commit_id(root: Path, rev: str) -> str:
    """Resolve a revision to a commit id; a name that looks like an option is refused."""
    if rev.startswith("-"):
        raise ScanError(f"not a revision: {rev}")
    out = git(["rev-parse", "--verify", "--end-of-options", f"{rev}^{{commit}}"], root)
    return out.decode("ascii").strip()


def read_raw(root: Path, old: str, new: str | None) -> dict[str, Change]:
    """Files added or changed from ``old`` to ``new`` (the index when ``new`` is None)."""
    args = ["diff", "--raw", "-z", "-M", "--no-abbrev", "--no-ext-diff", "--no-textconv"]
    args += ["--cached", old] if new is None else [old, new]
    fields = git(args, root).split(b"\0")
    changes: dict[str, Change] = {}
    index = 0
    while index < len(fields) and fields[index]:
        meta = fields[index].decode("ascii")
        old_mode, mode, old_blob, blob, status = meta.lstrip(":").split(" ")
        names = 2 if status[0] in "RC" else 1
        path = os.fsdecode(fields[index + names])
        index += names + 1
        if status[0] == "D" or (mode == SUBMODULE_MODE and status[0] not in "ARC"):
            continue
        changes[path] = Change(status[0], path, mode, blob, old_mode, old_blob)
    return changes


def read_blob(root: Path, blob: str) -> bytes:
    """A blob's bytes."""
    return git(["cat-file", "blob", blob], root)


def line_count(data: bytes) -> int:
    """How many lines ``split("\\n")`` makes of the text."""
    return data.count(b"\n") + 1


def added_lines(root: Path, change: Change, data: bytes) -> frozenset[int]:
    """Line numbers of the new blob that the old side does not have.

    A line that moved within the file shows in the diff as removed in one place and added in
    another. Runs of added lines that lie within NEAR lines of each other are judged as one
    block, so a rule that reads across lines keeps its context: a block counts when at least one
    of its lines is not among the removed ones, and a block made only of removed lines is content
    that moved.
    """
    whole = frozenset(range(1, line_count(data) + 1))
    if change.status not in "MR" or ZERO_ID.fullmatch(change.old_blob):
        return whole
    if change.old_mode in (SUBMODULE_MODE, "120000") or change.mode == "120000":
        return whole
    # --minimal: git's faster default can report most of a large reordered file as changed.
    args = ["diff", "-U0", "--minimal", "--no-color", "--no-ext-diff", "--no-textconv", "-a"]
    patch = git(args + [change.old_blob, change.blob], root)
    removed: set[bytes] = set()
    runs: list[tuple[int, list[bytes]]] = []
    for line in patch.split(b"\n"):
        match = HUNK.match(line)
        if match:
            runs.append((int(match.group(1)), []))
        elif runs and line.startswith(b"-"):
            removed.add(line[1:])
        elif runs and line.startswith(b"+"):
            runs[-1][1].append(line[1:])
    blocks: list[list[tuple[int, list[bytes]]]] = []
    end = 0
    for start, added in runs:
        if not added:
            continue
        if not blocks or start - end > NEAR:
            blocks.append([])
        blocks[-1].append((start, added))
        end = start + len(added)
    return frozenset(
        start + offset
        for block in blocks
        if not all(removed.issuperset(added) for _, added in block)
        for start, added in block
        for offset in range(len(added))
    )


def is_binary(path: str, data: bytes, rules: RuleSet | None) -> bool:
    """Whole-file handling: NUL bytes, or an image suffix the rules let through as binary."""
    suffix = Path(path).suffix.lower()
    return b"\0" in data or (rules is not None and suffix in rules.binary_suffixes)


def fork_scope(
    root: Path, parents: list[str], new: str | None, rules: RuleSet | None
) -> list[tuple[Scoped, bytes]]:
    """What ``new`` adds against every one of ``parents``, with each file's bytes.

    For an ordinary commit there is one parent. For a merge, a line counts only when it is new
    against every parent, so what the merge brings from either side is left to the commits it
    came from.
    """
    per_parent = [read_raw(root, parent, new) for parent in parents]
    common = set(per_parent[0])
    for changes in per_parent[1:]:
        common &= set(changes)
    scoped = []
    for path in sorted(common):
        changes = [changes[path] for changes in per_parent]
        blob = changes[0].blob
        new_name = all(change.status in "ARC" for change in changes)
        if changes[0].mode == SUBMODULE_MODE:
            # A gitlink names a commit of another repository: only its path is fork content.
            if new_name:
                scoped.append((Scoped(path, blob, frozenset(), True), b""))
            continue
        if ZERO_ID.fullmatch(blob):
            scoped.append((Scoped(path, blob, frozenset(), False), b""))
            continue
        data = read_blob(root, blob)
        if is_binary(path, data, rules):
            lines = None
        else:
            lines = frozenset.intersection(*(added_lines(root, c, data) for c in changes))
            if not lines and not new_name:
                continue
        scoped.append((Scoped(path, blob, lines, new_name), data))
    return scoped


SCRIPT_SUFFIXES = {".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"}
# Only skip over text whose end is clear. A slash can start a regexp or divide
# two values: keep the whole line, and stop if it might open a multiline span.
SCRIPT_TOKEN = re.compile(
    r"""
    //[^\r\n\u2028\u2029]* | /\*.*?(?:\*/|\Z)
    | '(?:\\.|[^'\\\n])*' | "(?:\\.|[^"\\\n])*"
    | `(?:\\.|[^`\\$]|\$(?!\{)|\$\{(?:[\w$ .?:()!&|=]|"[^"\\\n]*")+\})*`
    | <(?P<tag>[\w.-]+)>[^<{}\n]*</(?P=tag)>
    | /(?:(?!/\*)[^`<\r\n])*(?<!\\)(?=\r?$)
    | (?P<uncertain>['"`/]) | (?P<angle><)
    | (?:\breturn\b|=>|[=(\[!,:])[ \t]*
      (?P<member>(?:[A-Za-z_$][\w$]*\.)+(?:local|lan|internal))
      (?=[ \t]*(?:[;,\])}]|\?\?|\?\.|&&|\|\||[!=]==))
    """,
    re.DOTALL | re.MULTILINE | re.VERBOSE,
)
# Parentheses, colons and commas are also common in prose.
SCRIPT_CODE = re.compile(r"^\s*(?:const|let|var|if|return)\b|\w\(|=>|\?\?|\?\.|&&|\|\||[!=]==|\{\s*\.\.\.")


def script_host_lines(text: str, rules: RuleSet, suffix: str, lines: set[int]) -> set[int]:
    """Find hosts outside member expressions, preserving quoted text and comments."""
    source = list(text)
    may_have_jsx = suffix not in {".ts", ".mts", ".cts"} or "</" in text
    for token in SCRIPT_TOKEN.finditer(text):
        if token["uncertain"] or (token["angle"] and may_have_jsx):
            break
        if token["member"]:
            start, end = token.span("member")
            source[start:end] = " " * (end - start)
    candidates = "".join(source).split("\n")
    return {
        n for n in lines
        if not SCRIPT_CODE.search(candidates[n - 1])
        or any(hit.rule_id == "lan_hostname" for hit in scan_text(candidates[n - 1], rules, suffix))
    }


def scan_scoped(prefix: str, item: Scoped, data: bytes, rules: RuleSet) -> list[Finding]:
    """Scan the added part of one file, and its name when the fork added the name."""
    where = f"{prefix}{item.path}"
    findings = []
    if item.new_name:
        findings += [
            Finding(f"{where} (file name)", 0, hit.rule_id, hit.why)
            for hit in scan_text(item.path, rules, "")
        ]
    if ZERO_ID.fullmatch(item.blob):
        return findings + [Finding(where, 1, "undecodable", WHY_UNREADABLE)]
    suffix = Path(item.path).suffix.lower()
    if item.lines is None:
        if suffix in rules.binary_suffixes:
            return findings + to_findings(where, scan_image(data, rules, suffix))
        return findings + [Finding(where, 1, "binary_not_allowed", WHY_BINARY)]
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return findings + [Finding(where, 1, "undecodable", WHY_NOT_UTF8)]
    kept = [line if number in item.lines else "" for number, line in enumerate(text.split("\n"), 1)]
    hits = scan_text("\n".join(kept), rules, suffix)
    candidates = {hit.line for hit in hits if hit.rule_id == "lan_hostname"}
    if suffix in SCRIPT_SUFFIXES and candidates:
        host_lines = script_host_lines(text, rules, suffix, candidates)
        hits = [hit for hit in hits if hit.rule_id != "lan_hostname" or hit.line in host_lines]
    return findings + to_findings(where, hits)


def safe_target(top: Path, relative: str) -> Path:
    """``top / relative``, refusing names that would leave ``top``."""
    parts = relative.split("/")
    if relative.startswith("/") or any(part in ("", ".", "..") for part in parts):
        raise ScanError(f"refusing to extract an unusual path: {relative!r}")
    return top.joinpath(*parts)


def extract_scoped(top: Path, item: Scoped, data: bytes) -> None:
    """Write the added part of one file under ``top``; other lines become empty lines."""
    target = safe_target(top, item.path)
    target.parent.mkdir(parents=True, exist_ok=True)
    if item.lines is None:
        target.write_bytes(data)
        return
    kept = [
        line if number in item.lines else b""
        for number, line in enumerate(data.split(b"\n"), start=1)
    ]
    target.write_bytes(b"\n".join(kept))


# --- commits, messages and identities ----------------------------------------------


def check_ident(where: str, ident: str, rules: RuleSet) -> list[Finding]:
    """Check a ``Name <email> ...`` identity: strict email list first, then the normal rules."""
    ident = ident[: ident.rfind(">") + 1]
    match = IDENT_EMAIL.search(ident)
    findings = []
    if match is None or not any(p.fullmatch(match.group(1)) for p in rules.allowed_emails):
        findings.append(Finding(where, 1, "email", WHY_IDENTITY))
    return findings + to_findings(where, scan_text(ident, rules, ""))


def scan_identity(rules: RuleSet) -> list[Finding]:
    """Check the author and committer identities git would use for the next commit."""
    findings = []
    for var, role in (("GIT_AUTHOR_IDENT", "author"), ("GIT_COMMITTER_IDENT", "committer")):
        ident = git(["var", var], Path.cwd()).decode("utf-8", "replace").strip()
        findings += check_ident(f"identity {role}", ident, rules)
    return findings


def split_object(data: bytes) -> tuple[str, str]:
    """A commit or tag object as (headers, message)."""
    head, _, body = data.decode("utf-8", "replace").partition("\n\n")
    return head, body


def scan_object(kind: str, oid: str, data: bytes, rules: RuleSet) -> list[Finding]:
    """Scan a commit or tag object: identities by the email list, the message by the rules."""
    head, body = split_object(data)
    where = f"{kind} {oid[:SHORT_SHA]}"
    findings = []
    for line in head.split("\n"):
        field, _, value = line.partition(" ")
        if field in IDENT_FIELDS:
            findings += check_ident(f"{where} {field}", value, rules)
    return findings + to_findings(f"{where} message", scan_text(body, rules, ""))


def message_text(path: Path) -> str:
    """The part of a commit message file git keeps: no ``#`` lines, nothing below the scissors."""
    try:
        text = path.read_bytes().decode("utf-8", "replace")
    except OSError as exc:
        raise ScanError(f"cannot read message file {path}: {exc.strerror}") from exc
    text = text.split("\n" + SCISSORS + "\n", 1)[0]
    if text.startswith(SCISSORS + "\n"):
        text = ""
    return "\n".join("" if line.startswith("#") else line for line in text.split("\n"))


# --- what to scan ------------------------------------------------------------------


class Target(NamedTuple):
    """One unit of fork content: a diff from parents to a new side, an object, or plain text."""

    label: str
    parents: tuple[str, ...] = ()
    new: str | None = None
    object_kind: str = ""
    object_id: str = ""
    text: str | None = None


def base_file(root: Path, rev: str) -> str:
    """tools/privacy/fork-base as ``rev`` has it."""
    try:
        return git(["cat-file", "blob", f"{rev}:{BASE_FILE}"], root).decode("utf-8")
    except (ScanError, UnicodeDecodeError) as exc:
        raise ScanError(f"{rev[:SHORT_SHA]} has no readable {BASE_FILE}") from exc


def named_base(text: str) -> str:
    """The one commit id a fork-base text names."""
    ids = [line.strip() for line in text.split("\n") if line.strip() and not line.startswith("#")]
    if len(ids) != 1 or not OBJECT_ID.fullmatch(ids[0]):
        raise ScanError(f"{BASE_FILE} must name exactly one full commit id")
    return ids[0]


def read_base(root: Path, rev: str, override: str | None) -> str:
    """The fork base for ``rev``: ``override``, else tools/privacy/fork-base as ``rev`` has it."""
    base = commit_id(root, named_base(override or base_file(root, rev)))
    if git_ok(["cat-file", "-e", f"{base}:{BASE_FILE}"], root):
        raise ScanError(
            f"the fork base {base[:SHORT_SHA]} already holds {BASE_FILE}, so it is not an upstream "
            "commit; the base must be the upstream commit the fork last merged"
        )
    if not git_ok(["merge-base", "--is-ancestor", base, rev], root):
        raise ScanError(f"the fork base {base[:SHORT_SHA]} is not an ancestor of {rev[:SHORT_SHA]}")
    return base


def moved_base(root: Path, rev: str, trusted: str) -> list[Finding]:
    """Hold ``rev`` to the fork base in ``trusted``, the base branch's file.

    Naming another base is a finding; not containing the base branch's one is an error.
    """
    commit = commit_id(root, rev)
    try:
        own = named_base(base_file(root, commit))
    except ScanError:
        own = None
    base = named_base(trusted)
    if own == base:
        return []
    if not git_ok(["merge-base", "--is-ancestor", base, commit], root):
        raise ScanError(f"{commit[:SHORT_SHA]}: {WHY_BASE_BEHIND}")
    where = f"commit {commit[:SHORT_SHA]} {BASE_FILE}"
    return [Finding(where, 0, "fork_base_moved", WHY_BASE_MOVED)]


def parents_of(root: Path, oid: str) -> tuple[str, ...]:
    """A commit's parents; a root commit is compared with the empty tree."""
    ids = git(["rev-list", "--parents", "-n", "1", oid], root).decode("ascii").split()
    return tuple(ids[1:]) or (EMPTY_TREE,)


def commit_targets(root: Path, revs: list[str]) -> list[Target]:
    """Every commit ``git rev-list REVS`` lists, oldest first: its diff and its object."""
    if any(rev.startswith("-") for rev in revs):
        raise ScanError("a revision range may not start with '-'")
    if git(["rev-parse", "--is-shallow-repository"], root).strip() == b"true":
        raise ScanError("shallow clone: history is incomplete, run git fetch --unshallow")
    listing = git(["rev-list", "--reverse", "--end-of-options", *revs], root).decode("ascii")
    targets = []
    for oid in listing.split():
        short = oid[:SHORT_SHA]
        targets.append(Target(f"commit {short} ", parents_of(root, oid), oid))
        targets.append(Target(f"commit {short}", object_kind="commit", object_id=oid))
    return targets


def fork_targets(root: Path, rev: str, base: str | None) -> list[Target]:
    """Commits of ``rev`` not reachable from the fork base, plus an annotated tag's own object."""
    targets = []
    if rev.startswith("-"):
        raise ScanError(f"not a revision: {rev}")
    oid = git(["rev-parse", "--verify", "--end-of-options", f"{rev}^{{object}}"], root)
    oid_text = oid.decode("ascii").strip()
    while git(["cat-file", "-t", oid_text], root).strip() == b"tag":
        targets.append(Target(f"tag {oid_text[:SHORT_SHA]}", object_kind="tag", object_id=oid_text))
        head, _ = split_object(git(["cat-file", "tag", oid_text], root))
        oid_text = head.split("\n", 1)[0].removeprefix("object ").strip()
    commit = commit_id(root, oid_text)
    fork_base = read_base(root, commit, base)
    return targets + commit_targets(root, [commit, f"^{fork_base}"])


def net_target(root: Path, rev: str, base: str | None) -> Target:
    """The fork's net change: ``git diff <base> <rev>``."""
    commit = commit_id(root, rev)
    return Target("fork diff ", (read_base(root, commit, base),), commit)


def staged_target(root: Path) -> Target:
    """The index against HEAD, and against the other side when a merge is being committed."""
    parents = [commit_id(root, "HEAD")] if git_ok(["rev-parse", "--verify", "HEAD"], root) else []
    merge_head = Path(os.fsdecode(git(["rev-parse", "--git-path", "MERGE_HEAD"], root).strip()))
    merge_head = merge_head if merge_head.is_absolute() else root / merge_head
    if merge_head.is_file():
        parents += merge_head.read_text(encoding="ascii").split()
    return Target("", tuple(parents) or (EMPTY_TREE,))


def collect_targets(args: argparse.Namespace) -> tuple[Path | None, list[Target], list[Finding]]:
    """Turn the command line into scan targets, plus findings about the fork base itself."""
    root = None
    targets: list[Target] = []
    findings: list[Finding] = []
    if args.staged or args.range or args.fork or args.net:
        root = repo_root()
    if args.staged:
        targets.append(staged_target(root))
    if args.range:
        targets += commit_targets(root, args.range)
    base = args.base
    if args.base_from and (args.fork or args.net):
        base = base_file(root, commit_id(root, args.base_from))
        for rev in [*args.fork, *args.net]:
            findings += moved_base(root, rev, base)
    for rev in args.fork:
        targets += fork_targets(root, rev, base)
    for rev in args.net:
        targets.append(net_target(root, rev, base))
    if args.message:
        targets.append(Target(args.message.as_posix(), text=message_text(args.message)))
    for name in args.ref_name:
        targets.append(Target("pushed ref name", text=name))
    return root, targets, findings


def scan_target(root: Path | None, target: Target, rules: RuleSet) -> list[Finding]:
    """Findings of one target."""
    if target.text is not None:
        return to_findings(target.label, scan_text(target.text, rules, ""))
    if target.object_kind:
        data = git(["cat-file", target.object_kind, target.object_id], root)
        return scan_object(target.object_kind, target.object_id, data, rules)
    findings = []
    for item, data in fork_scope(root, list(target.parents), target.new, rules):
        findings += scan_scoped(target.label, item, data, rules)
    return findings


def extract_target(root: Path | None, target: Target, top: Path, rules: RuleSet) -> None:
    """Write one target's scoped content under ``top`` for the secret scanner."""
    if target.text is not None:
        if target.label != "pushed ref name":
            (top / "message.txt").write_text(target.text, encoding="utf-8")
        return
    if target.object_kind:
        data = git(["cat-file", target.object_kind, target.object_id], root)
        folder = top / f"{target.object_kind}-{target.object_id[:SHORT_SHA]}"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "message.txt").write_text(split_object(data)[1], encoding="utf-8")
        return
    if target.new is None:
        folder = top / "staged"
    elif target.label.startswith("fork diff"):
        folder = top / "fork-diff"
    else:
        folder = top / f"commit-{target.new[:SHORT_SHA]}" / "files"
    for item, data in fork_scope(root, list(target.parents), target.new, rules):
        if not ZERO_ID.fullmatch(item.blob):
            extract_scoped(folder, item, data)


# --- command line ------------------------------------------------------------------


def unique(findings: Iterable[Finding]) -> list[Finding]:
    """Drop repeats of one rule at one place, keeping the first wording."""
    seen: set[tuple[str, int, str]] = set()
    kept = []
    for finding in findings:
        if finding[:3] not in seen:
            seen.add(finding[:3])
            kept.append(finding)
    return kept


def build_parser() -> argparse.ArgumentParser:
    """The command-line interface."""
    parser = argparse.ArgumentParser(
        prog="privacy_scan.py",
        description="Scan what this fork adds on top of its upstream base for personal data. "
        "Matched values are never printed; a finding is 'location: rule_id -- why'.",
        epilog="exit status: 0 clean, 1 findings, 2 usage or internal error",
        allow_abbrev=False,
    )
    parser.add_argument(
        "--staged",
        action="store_true",
        help="lines the index adds against HEAD (and against MERGE_HEAD during a merge)",
    )
    parser.add_argument(
        "--range",
        nargs="+",
        metavar="REV",
        help="every commit 'git rev-list REV...' lists: added lines, message, identities",
    )
    parser.add_argument(
        "--fork",
        action="append",
        default=[],
        metavar="REV",
        help="every commit of REV not reachable from the fork base (repeatable)",
    )
    parser.add_argument(
        "--net",
        action="append",
        default=[],
        metavar="REV",
        help="lines 'git diff <fork base> REV' adds (repeatable)",
    )
    base = parser.add_mutually_exclusive_group()
    base.add_argument(
        "--base",
        metavar="COMMIT",
        help=f"fork base to use instead of {BASE_FILE} as the scanned commit has it",
    )
    base.add_argument(
        "--base-from",
        metavar="REV",
        help=f"take the fork base from {BASE_FILE} as REV (a pull request's base branch) has it; "
        "a scanned commit that names another fork base is a finding",
    )
    parser.add_argument(
        "--identity",
        action="store_true",
        help="require allowed (noreply) author and committer emails in the git identity",
    )
    parser.add_argument(
        "--message",
        type=Path,
        metavar="FILE",
        help="a commit message file (# lines and the part below the scissors line are ignored)",
    )
    parser.add_argument(
        "--ref-name",
        action="append",
        default=[],
        metavar="NAME",
        help="a ref name about to be published (repeatable)",
    )
    parser.add_argument(
        "--extract-to",
        type=Path,
        metavar="DIR",
        help="scan nothing; write the scoped content to the empty directory DIR",
    )
    parser.add_argument(
        "--rules",
        type=Path,
        metavar="FILE",
        default=PUBLIC_RULES,
        help="use this public rules file instead of privacy_rules.json",
    )
    parser.add_argument(
        "--no-private", action="store_true", help="do not load the private rules file"
    )
    return parser


def run(args: argparse.Namespace) -> int:
    """Run the requested scans or the extraction."""
    if args.extract_to is not None:
        top = args.extract_to
        if not top.is_dir() or any(top.iterdir()):
            raise ScanError(f"--extract-to needs an existing empty directory: {top}")
        rules = load_ruleset(args.rules)
        root, targets, _ = collect_targets(args)
        for target in targets:
            extract_target(root, target, top, rules)
        return EXIT_CLEAN
    rules, note = load_rules(args.rules, use_private=not args.no_private)
    print(f"privacy_scan: {note}", file=sys.stderr)
    root, targets, findings = collect_targets(args)
    if args.identity:
        findings += scan_identity(rules)
    for target in targets:
        findings += scan_target(root, target, rules)
    findings = unique(findings)
    for finding in findings:
        print(finding)
    sys.stdout.flush()  # keep the summary after the findings when both streams share a terminal
    if findings:
        print(f"privacy_scan: {len(findings)} finding(s)", file=sys.stderr)
        return EXIT_FINDINGS
    print("privacy_scan: clean", file=sys.stderr)
    return EXIT_CLEAN


def main(argv: list[str] | None = None) -> int:
    """Parse arguments, run, print findings; return the exit status."""
    parser = build_parser()
    args = parser.parse_args(argv)
    modes = [args.staged, args.range, args.fork, args.net, args.identity, args.message]
    if not any(modes) and not args.ref_name:
        parser.error("nothing to scan: give a mode (see --help)")
    sys.stdout.reconfigure(errors="backslashreplace")
    try:
        return run(args)
    except ScanError as exc:
        print(f"privacy_scan: error: {exc}", file=sys.stderr)
        return EXIT_ERROR
    except Exception as exc:  # keep the exit-status contract: a crash is 2, never 1
        print(f"privacy_scan: internal error: {type(exc).__name__}: {exc}", file=sys.stderr)
        return EXIT_ERROR


if __name__ == "__main__":
    sys.exit(main())
