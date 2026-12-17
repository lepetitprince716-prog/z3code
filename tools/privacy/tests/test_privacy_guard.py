"""The fork-scoped privacy guard, driven through real git repositories in temporary directories.

Each test builds an "upstream" history, forks it the way this repository is forked (a commit
that adds tools/privacy/fork-base), and checks that only what the fork adds is judged.

The secret-scan tests need Betterleaks on PATH (brew install betterleaks). Missing, they fail
instead of skipping: a skipped guard test reads as green while the guard is not running.

Run: python3 -B -m unittest discover -s tools/privacy/tests
"""

from __future__ import annotations

import importlib.util
import os
import secrets
import shutil
import string
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent
REPO = TOOLS.parent.parent
SCANNER = TOOLS / "privacy_scan.py"
NOREPLY = "1+tester@users.noreply.github.com"
LAN = "192.168." + "7.20"  # split so this file itself holds no address or home path
HOME = "/Us" + "ers/alice"
AT = "@"  # joined in at run time, for the same reason
PRERELEASE = "7.1.0-beta.tsrs7"


def random_text(length: int) -> str:
    return "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(length))


def registry_token() -> str:
    """A token shape Betterleaks knows and the privacy rules do not."""
    return "np" + "m_" + random_text(36)


LEAK = f"host {LAN}".encode()  # odd length, so RIFF chunks holding it carry a pad byte


def png_chunk(kind: bytes, payload: bytes) -> bytes:
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))


def png(*chunks: bytes) -> bytes:
    header = png_chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0))
    return b"\x89PNG\r\n\x1a\n" + header + b"".join(chunks) + png_chunk(b"IEND", b"")


def dib(
    width: int = 16,
    height: int = 16,
    bits: int = 32,
    *,
    table: bytes = b"",
    colour: bytes = b"",
    mask: bytes = b"",
    after: bytes = b"",
) -> bytes:
    """An icon bitmap entry; each section is zero-filled after the bytes given for it."""
    table_size = 2**bits * 4 if bits <= 8 else 0
    colour_size = (width * bits + 31) // 32 * 4 * height
    mask_size = (width + 31) // 32 * 4 * height
    header = struct.pack("<IiiHHIIiiII", 40, width, 2 * height, 1, bits, 0, colour_size + mask_size, 0, 0, 0, 0)
    sections = (table.ljust(table_size, b"\0"), colour.ljust(colour_size, b"\0"), mask.ljust(mask_size, b"\0"))
    return header + b"".join(sections) + after


def ico(*images: bytes, gap: bytes = b"", tail: bytes = b"") -> bytes:
    offset = 6 + 16 * len(images) + len(gap)
    entries = b""
    for image in images:
        entries += struct.pack("<BBBBHHII", 1, 1, 0, 0, 1, 32, len(image), offset)
        offset += len(image)
    return struct.pack("<HHH", 0, 1, len(images)) + entries + gap + b"".join(images) + tail


def riff_chunk(kind: bytes, payload: bytes) -> bytes:
    return kind + struct.pack("<I", len(payload)) + payload + b"\0" * (len(payload) % 2)


def webp(*chunks: bytes) -> bytes:
    body = b"WEBP" + b"".join(chunks)
    return b"RIFF" + struct.pack("<I", len(body)) + body


class Repo:
    """A throwaway repository with an upstream history and a fork on top of it."""

    def __init__(self, top: Path):
        self.top = top
        empty = top.parent / "empty-rules.json"
        empty.write_text('{"version": 1}\n', encoding="utf-8")
        self.env = {
            **os.environ,
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_AUTHOR_NAME": "Tester",
            "GIT_AUTHOR_EMAIL": NOREPLY,
            "GIT_COMMITTER_NAME": "Tester",
            "GIT_COMMITTER_EMAIL": NOREPLY,
            "Z3CODE_PRIVATE_RULES": str(empty),
        }
        top.mkdir()
        self.git("init", "-q", "-b", "main")
        self.git("config", "core.hooksPath", ".no-hooks")

    def git(self, *args: str, check: bool = True, stdin: str | None = None) -> subprocess.CompletedProcess:
        return subprocess.run(
            ["git", *args],
            cwd=self.top,
            env=self.env,
            input=stdin,
            capture_output=True,
            text=True,
            check=check,
        )

    def write(self, path: str, text: str) -> None:
        target = self.top / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")

    def commit(self, message: str, *paths: str) -> str:
        self.git("add", "--", *(paths or (".",)))
        self.git("commit", "-q", "-m", message)
        return self.head()

    def head(self) -> str:
        return self.git("rev-parse", "HEAD").stdout.strip()

    def fork(self, base: str) -> None:
        """Add the fork-base file, as the fork's first commit does."""
        self.write("tools/privacy/fork-base", f"# fork base\n{base}\n")
        self.commit("Add the fork base", "tools/privacy/fork-base")

    def scan(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run(
            [sys.executable, "-I", "-B", str(SCANNER), "--no-private", *args],
            cwd=self.top,
            env=self.env,
            capture_output=True,
            text=True,
            check=False,
        )

    def secret_scan(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run(
            ["sh", str(TOOLS / "secret_scan.sh"), *args],
            cwd=self.top,
            env=self.env,
            capture_output=True,
            text=True,
            check=False,
        )


class GuardTest(unittest.TestCase):
    def setUp(self) -> None:
        holder = tempfile.TemporaryDirectory(prefix="z3code-guard-test-")
        self.addCleanup(holder.cleanup)
        self.tmp = Path(holder.name)
        self.repo = Repo(self.tmp / "repo")
        self.repo.write("app.txt", f"one\nupstream host {LAN}\nthree\n")
        self.base = self.repo.commit("Upstream start")

    def assertFindings(self, result: subprocess.CompletedProcess, *expected: str) -> None:
        self.assertEqual(result.returncode, 1 if expected else 0, result.stderr + result.stdout)
        self.assertEqual(sorted(result.stdout.splitlines()), sorted(expected))


class ScopeTest(GuardTest):
    def test_script_text_can_look_like_member_access(self) -> None:
        host = "device." + "lan"
        other = "device.home." + "internal"
        opening = "const device = settings;\nconst help = (\n  <p>\n"
        closing = "  </p>\n);\n"
        self.repo.write("help.tsx", opening + closing)
        self.repo.fork(self.repo.commit("Add a help paragraph"))
        self.repo.write(
            "help.tsx",
            opening
            + f"    Connect to: {host}\n    {host}\n    Don't use ({host})\n    return {host};\n"
            + closing,
        )
        self.repo.write(
            "status.jsx",
            f"const a = <p>Server ({host}) is up</p>;\n"
            f"const b = <p>Try this, {other} now</p>;\n",
        )
        self.repo.write(
            "patterns.js",
            f"const a = /[=({host})]/;\n"
            f"const b = /({host})/;\n"
            f"const text = 'Connect to: {host}\n",
        )
        self.repo.write("fragment.js", f"Server ({host})\nConnect to: {host};\nTry this, {host}, next\n")
        self.repo.write(
            "labels.ts",
            f"const label = `Try:\nreturn {host};\n`;\n"
            f"const nested = `label: ${{`use ({host})`}}`;\n",
        )
        self.repo.write(
            "members.tsx",
            "const x = settings." + "local;\nreturn config.env." + "local;\n",
        )
        self.repo.git("add", ".")
        result = self.repo.scan("--staged")
        self.assertEqual(result.returncode, 1, result.stderr)
        expected = {
            "fragment.js": (1, 2, 3),
            "help.tsx": (4, 5, 6, 7),
            "status.jsx": (1, 2),
            "patterns.js": (1, 2, 3),
            "labels.ts": (2, 4),
        }
        self.assertEqual(
            sorted(line.split(" -- ")[0] for line in result.stdout.splitlines()),
            sorted(f"{path}:{n}: lan_hostname" for path, lines in expected.items() for n in lines),
        )

    def test_script_members_are_not_hosts_but_strings_and_comments_are(self) -> None:
        member = "normalizedFlags." + "lan"
        local = "entry." + "local"
        internal = "config." + "internal"
        self.repo.write("flags.ts", "/* settings\n*/\n")
        self.repo.fork(self.repo.commit("Add a comment"))
        self.repo.write(
            "flags.ts",
            f"/* settings\n{local}\n*/\n"
            f"if ({member}) use({internal});\n"
            f'const value = {local} || "{member}";\n'
            f"// {internal}\n"
            f"const label = `status\n{member}`;\n",
        )
        self.repo.write(
            "app.jsx",
            f"const flag = {member}; // {local}\nreturn {internal};\n"
            f'const quote = /"/; const host = "{local}";\n'
            f"const label = <span> {member} </span>;\n"
            f"const names = entries.map(x=>{internal});\n",
        )
        self.repo.write("readme.txt", f"{member}\n")
        self.repo.write(
            "url.js",
            f'const remote = "git{AT}forge.example.org:team/project.git";\n'
            f'const contact = "git{AT}forge.example.org";\n'
            f"// dev{AT}mail.org\n",
        )
        self.repo.commit("Add accessors and documentation", "flags.ts", "app.jsx", "readme.txt", "url.js")
        result = self.repo.scan("--net", "HEAD")
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(
            sorted(line.split(" -- ")[0] for line in result.stdout.splitlines()),
            [
                "fork diff app.jsx:1: lan_hostname",
                "fork diff app.jsx:3: lan_hostname",
                "fork diff app.jsx:4: lan_hostname",
                "fork diff flags.ts:2: lan_hostname",
                "fork diff flags.ts:5: lan_hostname",
                "fork diff flags.ts:6: lan_hostname",
                "fork diff flags.ts:8: lan_hostname",
                "fork diff readme.txt:1: lan_hostname",
                "fork diff url.js:2: email",
                "fork diff url.js:3: email",
            ],
        )

    def test_upstream_content_is_out_of_scope(self) -> None:
        self.repo.fork(self.base)
        self.repo.write("app.txt", f"one\nupstream host {LAN}\nthree\nfour\n")
        self.repo.commit("Add a line")
        self.assertFindings(self.repo.scan("--fork", "HEAD", "--net", "HEAD"))
        # The upstream commit itself, scanned on purpose, shows what the fork scope leaves out.
        self.assertEqual(self.repo.scan("--range", self.base).returncode, 1)

    def test_added_line_is_found_at_its_line(self) -> None:
        self.repo.fork(self.base)
        self.repo.write("app.txt", f"one\nupstream host {LAN}\nthree\nfork host {LAN}\n")
        commit = self.repo.commit("Add a host")[:12]
        why = "private, CGNAT or link-local IPv4 address; it points at a home or fleet network"
        self.assertFindings(
            self.repo.scan("--fork", "HEAD", "--net", "HEAD"),
            f"commit {commit} app.txt:4: lan_ip -- {why}",
            f"fork diff app.txt:4: lan_ip -- {why}",
        )

    def test_moved_lines_are_judged_only_in_a_block_with_a_new_line(self) -> None:
        self.repo.write("list.txt", f"a\nhost {LAN}\nb\nc\nd\ne\n")
        self.repo.fork(self.repo.commit("Upstream list"))
        self.repo.write("list.txt", f"mine\na\nb\nc\nd\ne\nhost {LAN}\n")
        self.repo.commit("Move a line and add one far from it")
        self.assertFindings(self.repo.scan("--fork", "HEAD", "--net", "HEAD"))
        self.repo.write("list.txt", f"mine\na\nb\nc\nd\ne\nalso mine\nhost {LAN}\n")
        self.repo.commit("Add a line above it")
        why = "private, CGNAT or link-local IPv4 address; it points at a home or fleet network"
        self.assertFindings(
            self.repo.scan("--fork", "HEAD", "--net", "HEAD"),
            f"fork diff list.txt:8: lan_ip -- {why}",
        )

    def test_staged_lines_only(self) -> None:
        self.repo.fork(self.base)
        self.repo.write("app.txt", f"one\nupstream host {LAN}\nthree\nmine {HOME}/notes\n")
        self.repo.git("add", "app.txt")
        result = self.repo.scan("--staged")
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual([line.split(":")[0:2] for line in result.stdout.splitlines()], [["app.txt", "4"]])
        self.repo.write("app.txt", f"one\nupstream host {LAN}\nthree\nfine\n")
        self.repo.git("add", "app.txt")
        self.assertFindings(self.repo.scan("--staged"))

    def test_merge_from_upstream_judges_only_its_own_lines(self) -> None:
        self.repo.fork(self.base)
        self.repo.write("fork.txt", "fork work\n")
        self.repo.commit("Fork work")
        self.repo.git("switch", "-q", "-c", "upstream", self.base)
        self.repo.write("up.txt", f"new upstream file with {LAN}\n")
        upstream = self.repo.commit("Upstream moves on")
        self.repo.git("switch", "-q", "main")
        self.repo.git("merge", "-q", "--no-commit", "--no-ff", "upstream")
        self.repo.write("tools/privacy/fork-base", f"{upstream}\n")
        self.repo.write("fork.txt", f"fork work\nresolved by hand at {HOME}\n")
        self.repo.git("add", "tools/privacy/fork-base", "fork.txt")
        staged = self.repo.scan("--staged")
        self.assertEqual(staged.returncode, 1, staged.stderr)
        self.assertEqual([line.split(":")[0:2] for line in staged.stdout.splitlines()], [["fork.txt", "2"]])
        self.repo.git("commit", "-q", "-m", "Merge upstream")
        merge = self.repo.head()[:12]
        result = self.repo.scan("--fork", "HEAD")
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(
            [line.split(":")[0] for line in result.stdout.splitlines()], [f"commit {merge} fork.txt"]
        )

    def test_new_file_name_is_scanned(self) -> None:
        self.repo.fork(self.base)
        self.repo.write(f"notes-{LAN}.txt", "hello\n")
        self.repo.commit("Add notes")
        result = self.repo.scan("--net", "HEAD")
        self.assertEqual(result.returncode, 1)
        self.assertIn("(file name):0: lan_ip", result.stdout)

    def test_new_gitlink_name_is_scanned_and_its_target_is_not(self) -> None:
        self.repo.fork(self.base)
        name = f"vendor/lib-{LAN}"
        absent = "1" * 40  # a gitlink's commit lives in another repository
        self.repo.git("update-index", "--add", "--cacheinfo", f"160000,{absent},{name}")
        self.repo.git("commit", "-q", "-m", "Add a submodule")
        commit = self.repo.head()[:12]
        why = "private, CGNAT or link-local IPv4 address; it points at a home or fleet network"
        self.assertFindings(
            self.repo.scan("--fork", "HEAD", "--net", "HEAD"),
            f"commit {commit} {name} (file name):0: lan_ip -- {why}",
            f"fork diff {name} (file name):0: lan_ip -- {why}",
        )
        self.repo.git("update-index", "--force-remove", name)
        self.repo.git("commit", "-q", "-m", "Drop the submodule")
        self.assertFindings(self.repo.scan("--range", "HEAD^!"))

    def test_binary_outside_images_is_refused(self) -> None:
        self.repo.fork(self.base)
        (self.repo.top / "blob.bin").write_bytes(b"\0\1\2")
        self.repo.commit("Add a binary")
        self.assertIn("binary_not_allowed", self.repo.scan("--net", "HEAD").stdout)

    def test_commit_message_and_identity(self) -> None:
        self.repo.fork(self.base)
        self.repo.write("a.txt", "a\n")
        self.repo.env["GIT_AUTHOR_EMAIL"] = "someone@" + "example-mail.org"
        self.repo.commit(f"Point at {LAN}", "a.txt")
        result = self.repo.scan("--fork", "HEAD")
        rules = {line.split(" -- ")[0].rsplit(" ", 1)[1] for line in result.stdout.splitlines()}
        self.assertEqual(rules, {"email", "lan_ip"}, result.stdout)

    def test_message_file_ignores_comments_and_scissors(self) -> None:
        message = self.tmp / "MSG"
        message.write_text(
            f"Fix the thing\n# a comment with {HOME}\n"
            "# ------------------------ >8 ------------------------\n"
            f"diff below {LAN}\n",
            encoding="utf-8",
        )
        self.assertFindings(self.repo.scan("--message", str(message)))
        message.write_text(f"Fix the thing on {LAN}\n", encoding="utf-8")
        self.assertEqual(self.repo.scan("--message", str(message)).returncode, 1)

    def test_base_must_be_an_upstream_ancestor(self) -> None:
        self.repo.fork(self.base)
        self.repo.write("tools/privacy/fork-base", f"{self.repo.head()}\n")
        self.repo.commit("Move the base onto the fork")
        self.assertEqual(self.repo.scan("--fork", "HEAD").returncode, 2)
        self.repo.git("switch", "-q", "--orphan", "other")
        self.repo.write("x.txt", "x\n")
        other = self.repo.commit("Unrelated root", "x.txt")
        self.repo.git("switch", "-q", "main")
        self.assertEqual(self.repo.scan("--fork", "HEAD", "--base", other).returncode, 2)

    def test_extract_keeps_line_numbers(self) -> None:
        self.repo.fork(self.base)
        self.repo.write("app.txt", f"one\nupstream host {LAN}\nthree\nadded\n")
        self.repo.commit("Add a line", "app.txt")
        out = self.tmp / "out"
        out.mkdir()
        result = self.repo.scan("--net", "HEAD", "--extract-to", str(out))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((out / "fork-diff" / "app.txt").read_text(), "\n\n\nadded\n")


class PackageVersionTest(GuardTest):
    """A package name, an at sign and a version is not an email address."""

    def rules_by_line(self, *lines: str) -> dict[int, set[str]]:
        self.repo.fork(self.base)
        self.repo.write("pnpm-lock.yaml", "".join(f"{line}\n" for line in lines))
        self.repo.commit("Add a lockfile", "pnpm-lock.yaml")
        result = self.repo.scan("--net", "HEAD")
        self.assertIn(result.returncode, (0, 1), result.stderr)
        found: dict[int, set[str]] = {}
        for finding in result.stdout.splitlines():
            where, rule = finding.split(" -- ")[0].rsplit(" ", 1)
            found.setdefault(int(where.rstrip(":").rsplit(":", 1)[1]), set()).add(rule)
        return found

    def test_prerelease_versions_are_not_addresses(self) -> None:
        self.assertEqual(
            self.rules_by_line(
                f"  tsrs{AT}{PRERELEASE}:",
                f"  '{AT}tsrs/linux-x64-gnu{AT}{PRERELEASE}':",
                f"      nitrogen: nitrogen{AT}1.0.0-alpha.nightly.137.gd4793c40b8b8",
                f"  vite-plus{AT}0.2.0(tsrs{AT}{PRERELEASE})(yaml{AT}2.8.0):",
            ),
            {},
        )

    def test_git_remotes_do_not_hide_mailboxes_or_local_hosts(self) -> None:
        remote = f"git{AT}forge.example.org"
        self.assertEqual(
            self.rules_by_line(
                f"origin: {remote}:team/project.git",
                f"origin: ssh://{remote}:2222/team/project.git",
                f"origin: {remote}:team/project.git # dev{AT}mail.org",
                f"author: '{remote}'",
                f"# {remote}: ask the maintainer",
                f"origin: git{AT}forge." + "lan:team/project.git",
                f"origin: legit{AT}forge.example.org:team/project.git",
            ),
            {3: {"email"}, 4: {"email"}, 5: {"email"}, 6: {"lan_hostname"}, 7: {"email"}},
        )

    def test_git_mailboxes_need_a_complete_remote(self) -> None:
        address = f"git{AT}forge.example.org"
        lines = (
            f"mailto:{address}:team/repo.git",
            f"dev!{address}:team/repo.git",
            f"contact: {address}:work/home",
            f"contact: {address}:notes/",
            f"contact: {address}:notes.git.example",
            f"contact: {address}:team/repo.git{AT}example.org",
            f'"{address}:team/repo.git"{AT}example.org',
            f"notssh://{address}:22/team/repo.git",
        )
        self.assertEqual(
            self.rules_by_line(*lines),
            {number: {"email"} for number in range(1, len(lines) + 1)},
        )

    def test_patch_file_names_are_not_addresses(self) -> None:
        self.assertEqual(
            self.rules_by_line(
                f"  left-pad{AT}1.3.0: patches/left-pad{AT}1.3.0.patch",
                f"    path: patches/{AT}scope__left-pad{AT}1.3.0.patch",
                f"  patches/left-pad{AT}{PRERELEASE}.patch",
                f"See patches/left-pad{AT}1.3.0.patch.",
                f"  patches/left-pad{AT}1.3.0-beta.patch",
                f"  patches/left-pad{AT}1.3.0-rc.1.patch",
                f'  "left-pad{AT}1.3.0": "patches/left-pad{AT}1.3.0.patch",',
                f"  (patches/left-pad{AT}1.3.0.patch) and `patches/left-pad{AT}1.3.0.patch`",
                f"  patches/left-pad{AT}1.3.0.patch: patches/left-pad{AT}1.3.0.patch\r",
            ),
            {},
        )

    def test_a_patch_name_ends_where_a_file_name_can_end(self) -> None:
        lines = (
            f"dev{AT}1.2.3.patch。example-mail.org",
            f"dev{AT}1.2.3.patch．example-mail.org",
            f"dev{AT}1.2.3.patché.example-mail.org",
            f"dev{AT}1.2.3.patch.éxample-mail.org",
            f"dev{AT}1.2.3.patch​.example-mail.org",
            f"dev{AT}1.2.3.patch%2Eexample-mail.org",
            f'"dev{AT}1.2.3.patch"{AT}example-mail.org',
            f'"dev{AT}1.2.3.patch x"{AT}example-mail.org',
        )
        self.assertEqual(
            self.rules_by_line(*lines),
            {number: {"email"} for number in range(1, len(lines) + 1)},
        )

    def test_addresses_and_hosts_are_still_found(self) -> None:
        self.assertEqual(
            self.rules_by_line(
                f"tsrs{AT}{PRERELEASE} is kept by someone{AT}example-mail.org",
                f"dev{AT}1.2.3-rc.example-mail.org",
                f"dev{AT}1.2.3-rc.dev",
                f"dev{AT}1.2.3-rc.xn--p1ai",
                f"pkg{AT}1.2.3-rc.{LAN}",
                f"dev{AT}1.2.3.patch.example-mail.org",
                f"dev{AT}1.2.3-rc.patch.example-mail.org",
                f"dev{AT}1.2.3.patches",
                f"dev{AT}example-mail.org.patch",
                f"dev{AT}1.2.3-rc.example-mail.org.patch",
                f"dev{AT}1.2.3-rc.dev.patch",
                f"dev{AT}1.2.3-rc.xn--p1ai.patch",
                f"dev{AT}1.2.3-example-mail.org.patch",
            ),
            {
                1: {"email"},
                2: {"email"},
                3: {"email"},
                4: {"email"},
                5: {"lan_ip"},
                6: {"email"},
                7: {"email"},
                8: {"email"},
                9: {"email"},
                10: {"email"},
                11: {"email"},
                12: {"email"},
                13: {"email"},
            },
        )


class ImageTest(GuardTest):
    """Icons and WebP images: pixel payloads are skipped, every other byte is scanned."""

    def setUp(self) -> None:
        super().setUp()
        self.repo.fork(self.base)

    def rules_in(self, suffix: str, data: bytes) -> set[str]:
        name = f"image{suffix}"
        (self.repo.top / name).write_bytes(data)
        self.repo.git("add", name)
        result = self.repo.scan("--staged")
        self.repo.git("reset", "-q")
        rules = {line.split(" -- ")[0].rsplit(" ", 1)[1] for line in result.stdout.splitlines()}
        self.assertEqual(result.returncode, 1 if rules else 0, result.stderr + result.stdout)
        return rules

    def test_icon_bitmap_pixels_are_not_scanned(self) -> None:
        self.assertEqual(self.rules_in(".ico", ico(dib(colour=LEAK))), set())

    def test_icon_bitmap_mask_is_not_scanned(self) -> None:
        self.assertEqual(self.rules_in(".ico", ico(dib(mask=LEAK))), set())

    def test_icon_bitmap_colour_table_is_not_scanned(self) -> None:
        table = LEAK.rjust(256 * 4, b"\0")  # last bytes, so a table read too short leaves it scanned
        self.assertEqual(self.rules_in(".ico", ico(dib(bits=8, table=table))), set())

    def test_icon_bytes_after_a_bitmap_within_its_entry_are_scanned(self) -> None:
        self.assertEqual(self.rules_in(".ico", ico(dib(after=LEAK))), {"lan_ip"})

    def test_icon_entry_of_plain_text_is_scanned(self) -> None:
        self.assertEqual(self.rules_in(".ico", ico(LEAK)), {"lan_ip"})

    def test_icon_compressed_bitmap_is_scanned(self) -> None:
        entry = bytearray(dib(colour=LEAK))
        struct.pack_into("<I", entry, 16, 3)  # biCompression: BI_BITFIELDS
        self.assertEqual(self.rules_in(".ico", ico(bytes(entry))), {"lan_ip"})

    def test_icon_bitmap_taller_than_its_entry_is_scanned(self) -> None:
        entry = bytearray(dib(colour=LEAK))
        struct.pack_into("<i", entry, 8, 2 * 16 + 2)  # one more row than the entry holds
        self.assertEqual(self.rules_in(".ico", ico(bytes(entry))), {"lan_ip"})

    def test_icon_bitmap_of_odd_height_is_scanned(self) -> None:
        entry = bytearray(dib(colour=LEAK))
        struct.pack_into("<i", entry, 8, 2 * 16 - 1)  # cannot count a colour bitmap and a mask
        self.assertEqual(self.rules_in(".ico", ico(bytes(entry))), {"lan_ip"})

    def test_icon_colour_table_longer_than_its_bit_depth_allows_is_scanned(self) -> None:
        entry = bytearray(dib(bits=8, table=LEAK, after=bytes(4)))
        struct.pack_into("<I", entry, 32, 257)  # biClrUsed; the entry still holds 257 entries
        self.assertEqual(self.rules_in(".ico", ico(bytes(entry))), {"lan_ip"})

    def test_icon_png_text_is_scanned(self) -> None:
        image = ico(png(png_chunk(b"tEXt", b"Source\0" + LEAK)))
        self.assertEqual(self.rules_in(".ico", image), {"lan_ip"})

    def test_icon_png_generation_metadata_is_found(self) -> None:
        image = ico(dib(), png(png_chunk(b"tEXt", b"parameters\0Steps: 20")))
        self.assertEqual(self.rules_in(".ico", image), {"generation_metadata"})

    def test_icon_png_chunk_type_is_scanned_with_its_payload(self) -> None:
        address = f" {LAN} ".encode()
        image = ico(png(png_chunk(address[:4], address[4:])))
        self.assertEqual(self.rules_in(".ico", image), {"lan_ip"})

    def test_icon_png_chunk_crc_is_scanned_with_its_payload(self) -> None:
        address = f" {LAN} ".encode()
        payload, crc = address[:-4], address[-4:]
        chunk = struct.pack(">I", len(payload)) + b"teXx" + payload + crc
        self.assertEqual(self.rules_in(".ico", ico(png(chunk))), {"lan_ip"})

    def test_icon_png_utf16_text_is_scanned(self) -> None:
        value = f"{LEAK.decode()} ".encode("utf-16-le")
        image = ico(png(png_chunk(b"tEXt", b"Title\0" + value)))
        self.assertEqual(self.rules_in(".ico", image), {"lan_ip"})

    def test_icon_png_bytes_after_iend_run_on_into_the_next_bytes(self) -> None:
        image = ico(png() + LEAK[:9], tail=LEAK[9:])
        self.assertEqual(self.rules_in(".ico", image), {"lan_ip"})

    def test_icon_png_pixel_payloads_are_not_scanned(self) -> None:
        for kind in (b"IDAT", b"fdAT"):
            with self.subTest(kind=kind):
                image = ico(png(png_chunk(kind, LEAK)))
                self.assertEqual(self.rules_in(".ico", image), set())

    def test_icon_png_compressed_text_is_decoded(self) -> None:
        image = ico(png(png_chunk(b"zTXt", b"Source\0\0" + zlib.compress(LEAK))))
        self.assertEqual(self.rules_in(".ico", image), {"lan_ip"})

    def test_icon_bytes_after_the_images_are_scanned(self) -> None:
        self.assertEqual(self.rules_in(".ico", ico(dib(), tail=LEAK)), {"lan_ip"})

    def test_icon_bytes_between_directory_and_image_are_scanned(self) -> None:
        self.assertEqual(self.rules_in(".ico", ico(dib(), gap=LEAK)), {"lan_ip"})

    def test_icon_entry_pointing_outside_the_file_is_read_whole(self) -> None:
        image = bytearray(ico(dib(colour=LEAK)))
        image[18:22] = struct.pack("<I", len(image))
        self.assertEqual(self.rules_in(".ico", bytes(image)), {"lan_ip"})

    def test_webp_pixel_payloads_are_not_scanned(self) -> None:
        image = webp(riff_chunk(b"VP8X", bytes(10)), riff_chunk(b"ALPH", LEAK), riff_chunk(b"VP8 ", LEAK))
        self.assertEqual(self.rules_in(".webp", image), set())

    def test_webp_metadata_chunks_are_scanned(self) -> None:
        for kind in (b"EXIF", b"XMP "):
            with self.subTest(kind=kind):
                image = webp(riff_chunk(b"VP8X", bytes(10)), riff_chunk(b"VP8 ", b"frame"), riff_chunk(kind, LEAK))
                self.assertEqual(self.rules_in(".webp", image), {"lan_ip"})

    def test_webp_unknown_chunk_is_scanned(self) -> None:
        image = webp(riff_chunk(b"VP8 ", b"frame"), riff_chunk(b"XTRA", LEAK))
        self.assertEqual(self.rules_in(".webp", image), {"lan_ip"})

    def test_webp_animation_frames_skip_only_their_pixels(self) -> None:
        header = riff_chunk(b"VP8X", bytes(10)) + riff_chunk(b"ANIM", bytes(6))
        pixels = webp(header, riff_chunk(b"ANMF", bytes(16) + riff_chunk(b"VP8L", LEAK)))
        self.assertEqual(self.rules_in(".webp", pixels), set())
        frame = bytes(16) + riff_chunk(b"VP8L", b"frame") + riff_chunk(b"XTRA", LEAK)
        self.assertEqual(self.rules_in(".webp", webp(header, riff_chunk(b"ANMF", frame))), {"lan_ip"})

    def test_webp_frame_inside_a_frame_is_scanned(self) -> None:
        inner = riff_chunk(b"ANMF", bytes(16) + riff_chunk(b"VP8L", LEAK))
        image = webp(riff_chunk(b"VP8X", bytes(10)), riff_chunk(b"ANMF", bytes(16) + inner))
        self.assertEqual(self.rules_in(".webp", image), {"lan_ip"})

    def test_webp_deeply_nested_frames_are_scanned(self) -> None:
        nested = riff_chunk(b"VP8L", bytes(4))
        for _ in range(2000):
            nested = riff_chunk(b"ANMF", bytes(16) + nested)
        image = webp(nested, riff_chunk(b"EXIF", LEAK))
        self.assertEqual(self.rules_in(".webp", image), {"lan_ip"})

    def test_webp_chunk_past_the_end_is_read_whole(self) -> None:
        image = bytearray(webp(riff_chunk(b"VP8 ", LEAK)))
        image[16:20] = struct.pack("<I", len(image))
        self.assertEqual(self.rules_in(".webp", bytes(image)), {"lan_ip"})

    def test_icon_bitmap_header_does_not_run_on_into_the_bytes_after_the_bitmaps(self) -> None:
        entry = bytearray(dib(after=LAN.encode()))
        entry[39:40] = b"9"  # last byte of biClrImportant
        self.assertEqual(self.rules_in(".ico", ico(bytes(entry))), {"lan_ip"})

    def test_icon_png_chunk_type_does_not_run_on_into_the_crc_after_a_pixel_payload(self) -> None:
        crc = b"fd" + b"12"
        idat = struct.pack(">I", 4) + b"IDAT" + bytes(4) + crc
        after = png_chunk(b"teXx", bytes(0x3A3A))  # its length field reads "\0\0::"
        self.assertEqual(self.rules_in(".ico", ico(png(idat + after))), {"lan_ip"})

    def test_webp_chunk_length_does_not_run_on_into_the_bytes_after_a_pixel_payload(self) -> None:
        image = webp(riff_chunk(b"VP8L", bytes(57)))  # length 57: its first byte reads "9"
        self.assertEqual(self.rules_in(".webp", image + LAN.encode("utf-16-le")), {"lan_ip"})

    def test_webp_riff_length_too_short_for_webp_is_read_whole(self) -> None:
        spec = importlib.util.spec_from_file_location("privacy_scan", SCANNER)
        scanner = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = scanner  # dataclasses look up their module here
        self.addCleanup(sys.modules.pop, spec.name)
        spec.loader.exec_module(scanner)
        image = b"RIFF" + struct.pack("<I", 0) + b"WEBP" + riff_chunk(b"VP8 ", b"frame")
        views, _ = scanner.read_container(image)
        self.assertEqual(views[0], image.decode("latin-1"))


class SecretScanTest(GuardTest):
    def test_token_added_by_the_fork_is_found(self) -> None:
        self.repo.fork(self.base)
        self.repo.write("config.txt", f"registry = {registry_token()}\n")
        self.repo.commit("Add config", "config.txt")
        result = self.repo.secret_scan("fork", "HEAD")
        self.assertNotEqual(result.returncode, 0, result.stderr)
        self.assertIn("config.txt:1", result.stderr)
        self.assertNotIn("registry =", result.stderr + result.stdout)

    def test_token_in_upstream_is_out_of_scope(self) -> None:
        self.repo.write("vendored.txt", f"registry = {registry_token()}\n")
        base = self.repo.commit("Upstream carries a token")
        self.repo.fork(base)
        self.repo.write("a.txt", "clean\n")
        self.repo.commit("Clean work", "a.txt")
        for mode in ("fork", "net"):
            result = self.repo.secret_scan(mode, "HEAD")
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_key_under_a_header_that_only_moved_is_found(self) -> None:
        begin, end = "-----BEGIN " + "PRIVATE KEY-----", "-----END " + "PRIVATE KEY-----"
        notes = [f"line {number}" for number in range(8)]
        self.repo.write("keys.md", "\n".join(["", *notes, begin, "PLACEHOLDER", end]) + "\n")
        self.repo.fork(self.repo.commit("Upstream doc with a placeholder key"))
        body = [random_text(64) for _ in range(12)]
        self.repo.write("keys.md", "\n".join([begin, "", *body, end, *notes]) + "\n")
        self.repo.commit("A key under the header, one unchanged line below it")
        self.assertIn("keys.md:1: credential_shape", self.repo.scan("--net", "HEAD").stdout)
        report = self.repo.secret_scan("net", "HEAD").stderr
        self.assertIn("private-key fork-diff/keys.md:1", report)

    def test_catalog_entry_ids_are_not_keys(self) -> None:
        self.repo.fork(self.base)
        catalog = "apps/web/src/i18n/translations/en.json"
        entries = '{\n  "0f3a9c1d2b4e5f60": "API key",\n  "7b1e4d9a0c3f2e58": "Save"\n}\n'
        for path in (catalog, f"vendor/{catalog}", "notes.json"):
            self.repo.write(path, entries)
        self.repo.git("add", ".")
        scans = [("staged/", self.repo.secret_scan("staged"))]
        self.repo.commit("Add strings")
        scans.append(("/files/", self.repo.secret_scan("fork", "HEAD")))
        scans.append(("fork-diff/", self.repo.secret_scan("net", "HEAD")))
        for folder, result in scans:
            self.assertIn(f"{folder}notes.json:2", result.stderr)
            self.assertIn(f"{folder}vendor/{catalog}:2", result.stderr)
            self.assertNotIn(f"{folder}{catalog}", result.stderr)
        text = "export API_" + "KEY=" + "f145e7a8" + "3d60b29c"
        digits = "40718529" + "63041587"
        more = (
            f'"{text}",\n  "9c2d5e8f1a3b4c6d": "{registry_token()}",\n'
            f'  "5d6e7f8091a2b3c4": "Asana",\n  "{digits}": "Save"'
        )
        self.repo.write(catalog, entries.replace('"Save"', more))
        head = self.repo.commit("Add a key, a token and a client id to the texts", catalog)
        folder = f"commit-{head[:12]}/files/"
        report = self.repo.secret_scan("fork", "HEAD").stderr
        self.assertIn(f"generic-api-key {folder}{catalog}:3", report)
        self.assertIn(f"npm-access-token {folder}{catalog}:4", report)
        self.assertIn(f"asana-client-id {folder}{catalog}:5", report)

    def test_staged_and_message(self) -> None:
        self.repo.fork(self.base)
        self.repo.write("a.txt", f"token {registry_token()}\n")
        self.repo.git("add", "a.txt")
        self.assertNotEqual(self.repo.secret_scan("staged").returncode, 0)
        message = self.tmp / "MSG"
        message.write_text(f"Rotate {registry_token()}\n", encoding="utf-8")
        self.assertNotEqual(self.repo.secret_scan("message", str(message)).returncode, 0)

    def test_missing_betterleaks_fails(self) -> None:
        self.repo.env["PATH"] = "/nonexistent"
        result = subprocess.run(
            ["/bin/sh", str(TOOLS / "secret_scan.sh"), "staged"],
            cwd=self.repo.top,
            env=self.repo.env,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 3, result.stderr)


class PullRequestTest(GuardTest):
    """A pull request from branch pr into main, scanned the way CI does: base taken from main."""

    def setUp(self) -> None:
        super().setUp()
        self.repo.fork(self.base)
        self.repo.write("work.txt", "fork work\n")
        self.repo.commit("Fork work", "work.txt")
        self.repo.git("switch", "-q", "-c", "pr")

    def scans(self) -> list[subprocess.CompletedProcess]:
        return [
            self.repo.scan("--base-from", "main", "--fork", "HEAD", "--net", "HEAD"),
            self.repo.secret_scan("fork", "HEAD", "main"),
            self.repo.secret_scan("net", "HEAD", "main"),
        ]

    def test_clean_pull_request_passes(self) -> None:
        self.repo.write("work.txt", "fork work\nmore work\n")
        self.repo.commit("More work", "work.txt")
        for result in self.scans():
            self.assertEqual(result.returncode, 0, result.stderr + result.stdout)

    def test_pull_request_cannot_move_the_fork_base(self) -> None:
        # An upstream-based commit with a leak, merged in while fork-base is moved onto it, so
        # that fork-base as the pull request has it puts the leak out of scope.
        self.repo.git("switch", "-q", "-c", "helper", self.base)
        leak_text = f"host {LAN}\nnotes {HOME}/notes\nregistry = {registry_token()}\n"
        self.repo.write("leak.txt", leak_text)
        self.repo.env["GIT_AUTHOR_EMAIL"] = "alice@" + "example-mail.org"
        leak = self.repo.commit("Helper", "leak.txt")
        self.repo.env["GIT_AUTHOR_EMAIL"] = NOREPLY
        self.repo.git("switch", "-q", "pr")
        self.repo.git("merge", "-q", "--no-commit", "--no-ff", "helper")
        self.repo.write("tools/privacy/fork-base", f"# fork base\n{leak}\n")
        self.repo.git("add", "tools/privacy/fork-base")
        self.repo.git("commit", "-q", "-m", "Merge helper branch")
        merge = self.repo.head()[:12]

        privacy, secret_fork, secret_net = self.scans()
        self.assertEqual(privacy.returncode, 1, privacy.stderr)
        self.assertIn(
            f"commit {merge} tools/privacy/fork-base:0: fork_base_moved -- "
            "a pull request cannot move the fork base",
            privacy.stdout,
        )
        found = {
            (line.split(":")[0], line.split(" -- ")[0].rsplit(" ", 1)[1])
            for line in privacy.stdout.splitlines()
        }
        leak_short = leak[:12]
        self.assertLessEqual(
            {
                (f"commit {leak_short} leak.txt", "lan_ip"),
                (f"commit {leak_short} leak.txt", "home_path"),
                (f"commit {leak_short} author", "email"),
                ("fork diff leak.txt", "lan_ip"),
            },
            found,
            privacy.stdout,
        )
        for result in (secret_fork, secret_net):
            self.assertNotEqual(result.returncode, 0, result.stderr)
            self.assertIn("leak.txt:3", result.stderr)

    def test_branch_behind_a_moved_base_is_told_to_update(self) -> None:
        self.repo.git("switch", "-q", "-c", "upstream", self.base)
        self.repo.write("up.txt", "upstream moves on\n")
        upstream = self.repo.commit("Upstream moves on", "up.txt")
        self.repo.git("switch", "-q", "main")
        self.repo.git("merge", "-q", "--no-commit", "--no-ff", "upstream")
        self.repo.write("tools/privacy/fork-base", f"{upstream}\n")
        self.repo.git("add", "tools/privacy/fork-base")
        self.repo.git("commit", "-q", "-m", "Merge upstream")
        self.repo.git("switch", "-q", "pr")
        result = self.repo.scan("--base-from", "main", "--fork", "HEAD")
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertIn("update this branch from the base branch", result.stderr)
        self.assertNotIn("cannot move the fork base", result.stderr)
        self.repo.git("merge", "-q", "--no-edit", "main")
        result = self.repo.scan("--base-from", "main", "--fork", "HEAD", "--net", "HEAD")
        self.assertFindings(result)


class HookTest(GuardTest):
    """The hooks as git runs them, with this checkout's guard files copied in."""

    def setUp(self) -> None:
        super().setUp()
        shutil.copytree(REPO / ".githooks", self.repo.top / ".githooks")
        shutil.copytree(TOOLS, self.repo.top / "tools" / "privacy", ignore=shutil.ignore_patterns("tests", "__pycache__"))
        self.repo.fork(self.base)
        self.repo.commit("Add the guard", ".githooks", "tools")
        self.repo.git("config", "core.hooksPath", ".githooks")

    def test_git_remote_hosts_reach_private_rules(self) -> None:
        Path(self.repo.env["Z3CODE_PRIVATE_RULES"]).write_text(
            '{"version":1,"rules":[{"id":"private_host","pattern":"example[.]org","why":"test host"}]}',
            encoding="utf-8",
        )
        self.repo.write(
            "remotes.txt",
            f"git{AT}forge.example.org:team/repo.git\n"
            f"ssh://git{AT}example.org:2222/team/repo.git\n",
        )
        self.repo.git("add", "remotes.txt")
        result = self.repo.git("commit", "-m", "Add remotes", check=False)
        self.assertNotEqual(result.returncode, 0)
        for number in (1, 2):
            self.assertIn(f"remotes.txt:{number}: private_host", result.stderr)

    def test_commits(self) -> None:
        self.repo.write("ok.txt", "fine\n")
        self.repo.git("add", "ok.txt")
        self.assertEqual(self.repo.git("commit", "-q", "-m", "Clean", check=False).returncode, 0)
        self.repo.write("bad.txt", f"host {LAN}\n")
        self.repo.git("add", "bad.txt")
        self.assertNotEqual(self.repo.git("commit", "-q", "-m", "Dirty", check=False).returncode, 0)
        self.repo.git("reset", "-q")
        self.repo.write("ok2.txt", "fine\n")
        self.repo.git("add", "ok2.txt")
        result = self.repo.git("commit", "-q", "-m", f"Mention {LAN}", check=False)
        self.assertNotEqual(result.returncode, 0)

    def test_plain_upstream_merge_is_refused(self) -> None:
        fork = self.repo.git("branch", "--show-current").stdout.strip()
        self.repo.git("switch", "-q", "-c", "upstream", self.base)
        self.repo.write("up.txt", f"upstream host {LAN}\n")
        self.repo.git("add", "up.txt")
        self.repo.git("commit", "-q", "--no-verify", "-m", "Upstream moves on")
        self.repo.git("switch", "-q", fork)
        result = self.repo.git("merge", "-q", "--no-edit", "upstream", check=False)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("git merge --no-commit", result.stderr)

    def test_pre_push_reads_the_pushed_objects(self) -> None:
        hook = str(self.repo.top / ".githooks" / "pre-push")

        def push(stdin: str) -> subprocess.CompletedProcess:
            return subprocess.run(
                ["sh", hook, "origin", "https://example.com/r.git"],
                cwd=self.repo.top,
                env=self.repo.env,
                input=stdin,
                capture_output=True,
                text=True,
                check=False,
            )

        clean = self.repo.head()
        result = push(f"refs/heads/main {clean} refs/heads/main {'0' * 40}\n")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.repo.write("bad.txt", f"host {LAN}\n")
        self.repo.git("add", "bad.txt")
        self.repo.git("commit", "-q", "--no-verify", "-m", "Made without hooks")
        dirty = self.repo.head()
        self.assertEqual(push(f"refs/heads/main {dirty} refs/heads/main {clean}\n").returncode, 1)
        self.assertEqual(push(f"(delete) {'0' * 40} refs/heads/old {clean}\n").returncode, 0)


if __name__ == "__main__":
    unittest.main()
