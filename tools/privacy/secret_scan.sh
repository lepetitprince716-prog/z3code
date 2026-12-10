#!/bin/sh
# Second scan, after privacy_scan.py: Betterleaks over the same fork-only content.
#
#   sh tools/privacy/secret_scan.sh staged           lines the index adds
#   sh tools/privacy/secret_scan.sh message FILE     one commit message file
#   sh tools/privacy/secret_scan.sh fork REV [BASE]  commits of REV not reachable from the fork base:
#                                                    added lines and messages
#   sh tools/privacy/secret_scan.sh net REV [BASE]   lines 'git diff <fork base> REV' adds
#   sh tools/privacy/secret_scan.sh range REV...     commits 'git rev-list REV...' lists
#
# The fork base is tools/privacy/fork-base as REV has it, or as BASE has it when given (a pull
# request's base branch, so the pull request cannot choose its own base).
#
# privacy_scan.py --extract-to writes the scoped content to a scratch directory (lines outside
# the scope blanked, so line numbers hold) and Betterleaks scans that directory. Upstream
# content is never scanned.
#
# Validation is off, so candidates are never sent to the network. Values are redacted. The rules
# are Betterleaks' defaults with the path prefilter switched off (it would skip lock files,
# vendor folders and some suffixes by name); a config named in the environment is cleared. No
# .betterleaksignore is read; a false positive takes an inline 'betterleaks:allow' comment.
# SECRET_SCAN_IGNORE_ALLOW=1 switches inline allow comments off. The one built-in exception is
# for the entry ids of the translation catalogs, in the config written below.
#
# Exit status: 0 clean, 2 usage or extraction error, 3 Betterleaks missing, anything else:
# findings or a Betterleaks failure.
set -eu

usage() {
  echo "usage: sh tools/privacy/secret_scan.sh staged | message FILE | fork REV [BASE] | net REV [BASE] | range REV..." >&2
  exit 2
}

[ "$#" -ge 1 ] || usage
mode=$1
shift
case "$mode" in
  staged) [ "$#" -eq 0 ] || usage ;;
  message) [ "$#" -eq 1 ] && [ -r "$1" ] || usage ;;
  fork | net) [ "$#" -ge 1 ] && [ "$#" -le 2 ] && [ -n "$1" ] && [ -n "${2-x}" ] || usage ;;
  range) [ "$#" -ge 1 ] || usage ;;
  *) usage ;;
esac

if ! command -v betterleaks >/dev/null 2>&1; then
  echo "secret_scan: betterleaks is not on PATH, so the secret scan cannot run (a guard that skips itself is no guard)." >&2
  echo "secret_scan: install it with 'brew install betterleaks', or from https://github.com/betterleaks/betterleaks/releases" >&2
  exit 3
fi

here=$(cd "$(dirname "$0")" && pwd)
scanner="$here/privacy_scan.py"
rules=${SECRET_SCAN_RULES:-"$here/privacy_rules.json"}

work=$(mktemp -d "${TMPDIR:-/tmp}/z3code-secret-scan.XXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 130' INT TERM HUP
mkdir "$work/content"

case "$mode" in
  staged) set -- --staged ;;
  message) set -- --message "$1" ;;
  fork) set -- --fork "$1" ${2:+--base-from "$2"} ;;
  net) set -- --net "$1" ${2:+--base-from "$2"} ;;
  range) set -- --range "$@" ;;
esac
python3 -I -B "$scanner" --rules "$rules" --extract-to "$work/content" "$@" || {
  echo "secret_scan: could not extract the content to scan; nothing was passed as clean" >&2
  exit 2
}

unset BETTERLEAKS_CONFIG GITLEAKS_CONFIG BETTERLEAKS_CONFIG_TOML GITLEAKS_CONFIG_TOML
cat >"$work/config.toml" <<'EOF'
prefilter = 'false'

[extend]
useDefault = true

# A catalog entry id is a hash of its text. On the line after a text that ends in a word such
# as "key" it reads as that key's value, and a line of generated JSON cannot carry an allow
# comment. The paths are the folders privacy_scan.py --extract-to writes; the regex is the end
# of what the rule matched: an id that opens its line.
[[allowlists]]
targetRules = ["generic-api-key"]
condition = "AND"
regexTarget = "match"
paths = ['''^(?:staged|fork-diff|commit-[0-9a-f]+/files)/apps/web/src/i18n/translations/[^/]+\.json$''']
regexes = ['''\n\s*"[0-9a-f]{16}"$''']
EOF
printf '{{ range . }}{{ .RuleID }} {{ .File }}:{{ .StartLine }}\n{{ end }}' >"$work/report.tmpl"
: >"$work/empty.ignore"

set -- --config "$work/config.toml" -i "$work/empty.ignore" --redact --validation=false \
  --no-banner --no-color --log-level warn \
  --report-format template --report-template "$work/report.tmpl" --report-path -
if [ "${SECRET_SCAN_IGNORE_ALLOW:-0}" = "1" ]; then
  set -- "$@" --ignore-gitleaks-allow
fi

rc=0
out=$(cd "$work/content" && betterleaks dir . "$@") || rc=$?
if [ "$rc" -ne 0 ]; then
  echo "secret_scan: $mode: betterleaks exited $rc" >&2
  if [ -n "$out" ]; then
    printf '%s\n' "$out" | sed 's/^/  /' >&2
  fi
  echo "secret_scan: values are redacted; see 'False positives' in PRIVACY.md." >&2
  exit "$rc"
fi
echo "secret_scan: $mode: clean" >&2
