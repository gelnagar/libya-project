#!/usr/bin/env bash
# Backs up the source texts that are kept out of the public repository (see .gitignore): one encrypted file in a folder you
# choose, checked by opening it again, and a dated marker (archive/backup.json) that the owner's health card reads.
#   bash scripts/backup-sources.sh "/path/to/a/folder"  ["where it is, in your words"]
# The folder should be somewhere other than this computer's disk alone: an external drive, or a folder that syncs to
# iCloud Drive, Google Drive or Dropbox. You are asked for a passphrase; the file cannot be opened without it, so keep it
# somewhere safe (not in this repository). The marker holds a date, a count and a checksum. No file names, no text, no path.
# Restore:  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in <file>.tar.gz.enc | tar -xz -C <the project folder>
set -euo pipefail
cd "$(dirname "$0")/.."
DEST="${1:-}"; WHERE="${2:-a folder chosen by the owner}"
[ -n "$DEST" ] || { echo "Say where to put the backup:  bash scripts/backup-sources.sh \"/path/to/a/folder\""; exit 2; }
[ -d "$DEST" ] || { echo "That folder does not exist: $DEST"; exit 2; }
command -v openssl >/dev/null || { echo "openssl is needed and was not found."; exit 2; }

# everything .gitignore keeps on this computer only, if it is here
LIST=()
for p in archive/fbis archive/fulltext archive/countrystudy archive/wikipedia archive/gov archive/cited-cache archive/crest/test \
         archive/cables/docs.jsonl.gz archive/review/candidates.json archive/review/speeches.json archive/review/agents public/data/docs; do
  [ -e "$p" ] && LIST+=("$p")
done
for f in archive/crest/docs*.jsonl.gz; do [ -e "$f" ] && LIST+=("$f"); done
[ ${#LIST[@]} -gt 0 ] || { echo "None of the source folders are on this computer, so there is nothing to back up here."; exit 1; }
FILES=$(find "${LIST[@]}" -type f | wc -l | tr -d ' ')
[ "$FILES" -ge "${BK_MIN_FILES:-50}" ] || { echo "Only $FILES files found. That looks like a copy without the source texts; run this on the computer that holds them."; exit 1; }

if [ -z "${BK_PASS:-}" ]; then
  read -r -s -p "Passphrase for the backup: " BK_PASS; echo; read -r -s -p "Again: " BK_PASS2; echo
  [ "$BK_PASS" = "$BK_PASS2" ] || { echo "The two did not match."; exit 2; }
fi
[ ${#BK_PASS} -ge 12 ] || { echo "Use a passphrase of at least 12 characters."; exit 2; }
export BK_PASS

OUT="$DEST/tripoli-sources-$(date +%Y-%m-%d).tar.gz.enc"; TMP="$OUT.part"
echo "Packing $FILES files…"
tar -cz "${LIST[@]}" | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BK_PASS -out "$TMP"
echo "Checking the backup opens…"
BACK=$(openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BK_PASS -in "$TMP" | tar -tz | grep -vc '/$' || true)
[ "$BACK" = "$FILES" ] || { rm -f "$TMP"; echo "The check failed: $FILES files went in, $BACK came back. Nothing was recorded."; exit 1; }
mv "$TMP" "$OUT"
BYTES=$(wc -c < "$OUT" | tr -d ' ')
SUM=$( (command -v sha256sum >/dev/null && sha256sum "$OUT" || shasum -a 256 "$OUT") | cut -c1-32)
WHERE_JSON=$(printf '%s' "$WHERE" | sed 's/\\/\\\\/g; s/"/\\"/g')
printf '{\n "at": "%s",\n "files": %s,\n "bytes": %s,\n "sha256": "%s",\n "where": "%s",\n "checked": "opened again after writing; every file was there"\n}\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$FILES" "$BYTES" "$SUM" "$WHERE_JSON" > archive/backup.json
echo "Done: $OUT ($FILES files, $((BYTES / 1048576)) MB)."
echo "Now record it so the health card shows it:"
echo "  git add archive/backup.json && git commit -m \"Backup of the source texts recorded\" && git push"
