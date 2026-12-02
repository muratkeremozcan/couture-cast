#!/usr/bin/env bash
# The one place CI installs Ubuntu packages (PR #205). On 2026-11-11 the hosted runners could not
# resolve security.ubuntu.com for about five minutes and three PR jobs failed installing Playwright's
# system packages. Two layers of retry ride out a blip that long:
#
# - apt's own: each failed fetch is retried 5 times, and a fetch that hangs gives up after 30 s;
# - this script: a failed install runs again after 15, 30, 60 and 120 s.
#
# Learning path Step 118: GitHub Actions cache budget.
# See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
# With APT_INSTALL_BUDGET_SECONDS set (10 to 599; setup-playwright-browsers sets 300), the whole
# run holds itself to that budget. The runner's mirror gets the first half: each attempt is
# bounded by `timeout -s TERM` (when the host has it), so apt and dpkg stop on SIGTERM and release
# their locks, with SIGKILL only a few seconds later, and apt waits for a dpkg lock a root child
# still holds (DPkg::Lock::Timeout, a tenth of the budget). An attempt cut by the bound is not
# repeated, since a mirror serving 10 MB a minute (9a12fced8 spent its whole 600 s here) will not
# finish the next one either; a quick failure is retried after the pauses that still fit. Then one
# attempt runs against the fallback mirrors, APT_INSTALL_FALLBACK_MIRROR (one URL, or several
# separated by spaces; default archive.ubuntu.com, then mirrors.edge.kernel.org, which apt's
# mirror method fails over between), from a copy of the runner's Ubuntu sources with the mirror
# swapped, inside the rest of the budget. On failure one ::error:: names the mirrors, the bytes of
# package files held and the cache key the restore missed (APT_INSTALL_CACHE_KEY). The calling step
# keeps a `timeout` above the budget as a backstop. Without the variable the script keeps its
# retries only, and the calling step's own timeout bounds it.
#
# With APT_INSTALL_ARCHIVES set to an absolute directory, apt keeps the package files it downloads
# there, so a workflow can cache them and a later run downloads none of them again. Before the
# first install every file there is checked against the SHA256 in the package index apt holds after
# a refresh (a partial refresh included) and dropped when it differs (apt itself checks only the
# size), and a failed install drops every package file before the retry, so a corrupt, altered or
# stale cache falls back to a download.
#
#   bash scripts/ci/apt-install.sh --playwright <browser>...   Playwright's system packages
#   bash scripts/ci/apt-install.sh <package>...                Ubuntu packages
#
# scripts/ci/apt-install.test.mjs fails when an apt call appears anywhere else under .github or
# scripts, or in a package.json script.
set -u -o pipefail

usage() {
  echo "usage: apt-install.sh --playwright <browser>... | <package>..." >&2
  exit 2
}
(( $# > 0 )) || usage

read -r -a pauses <<< "${APT_INSTALL_PAUSES:-15 30 60 120}"
for pause in "${pauses[@]}"; do
  [[ "$pause" =~ ^[0-9]{1,3}$ ]] || { echo "APT_INSTALL_PAUSES must be whole seconds." >&2; exit 2; }
done

budgeted=false
budget=0
if [[ -n "${APT_INSTALL_BUDGET_SECONDS:-}" ]]; then
  budget=$APT_INSTALL_BUDGET_SECONDS
  # At least 10 s, so each half leaves an attempt time once the SIGKILL grace is taken.
  [[ "$budget" =~ ^[0-9]{1,3}$ ]] && (( 10#$budget >= 10 && 10#$budget < 600 )) ||
    { echo "APT_INSTALL_BUDGET_SECONDS must be whole seconds from 10 to 599." >&2; exit 2; }
  budget=$((10#$budget))
  budgeted=true
fi
# Two mirrors by default: share-card-browser-deps.mjs recorded archive.ubuntu.com itself timing
# out, so the fallback must not be one host. apt's mirror+file method moves to the next listed
# mirror when one fails.
read -r -a fallback_mirrors <<< "${APT_INSTALL_FALLBACK_MIRROR:-http://archive.ubuntu.com/ubuntu http://mirrors.edge.kernel.org/ubuntu}"
(( ${#fallback_mirrors[@]} > 0 )) ||
  { echo "APT_INSTALL_FALLBACK_MIRROR must name at least one mirror." >&2; exit 2; }
for i in "${!fallback_mirrors[@]}"; do
  [[ "${fallback_mirrors[i]}" =~ ^https?://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._~/-]*)?$ ]] ||
    { echo "APT_INSTALL_FALLBACK_MIRROR must be http(s) URLs of a host and a plain path." >&2; exit 2; }
  fallback_mirrors[i]=${fallback_mirrors[i]%/}
done
# The runner's Ubuntu sources, which the fallback attempt copies with the mirror swapped.
ubuntu_sources=${APT_INSTALL_UBUNTU_SOURCES:-/etc/apt/sources.list.d/ubuntu.sources}
[[ "$ubuntu_sources" =~ ^/[A-Za-z0-9._/-]+$ ]] ||
  { echo "APT_INSTALL_UBUNTU_SOURCES must be an absolute path of letters, digits and ._/-" >&2; exit 2; }
cache_key=${APT_INSTALL_CACHE_KEY:-}

# The runner's mirror gets the first half of the budget, the fallback attempt the rest. `grace` is
# how long an attempt has to exit after SIGTERM before SIGKILL; it comes out of each bound.
started=$SECONDS
primary_deadline=$(( started + budget - budget / 2 ))
final_deadline=$(( started + budget ))
deadline=$primary_deadline
grace=1
(( budget < 60 )) || grace=5
lock_wait=$(( budget / 10 ))
(( lock_wait > 0 )) || lock_wait=1
have_timeout=false
if command -v timeout >/dev/null 2>&1; then have_timeout=true; fi

# Runs a command inside what is left of the current phase: SIGTERM at the bound, SIGKILL `grace`
# seconds later. 124 (timeout's own status) when the phase has no time left. Without a budget it
# runs the command as it is.
bounded() {
  $budgeted || { "$@"; return; }
  local left=$(( deadline - SECONDS - grace ))
  (( left > 0 )) || return 124
  if $have_timeout; then timeout -s TERM -k "$grace" "$left" "$@"; else "$@"; fi
}

retries=$'Acquire::Retries "5";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\n'
# A root apt or dpkg child that outlived a cut attempt's SIGKILL grace still holds the lock; the
# next apt waits for it, inside the bound of its own attempt.
if $budgeted; then retries+="DPkg::Lock::Timeout \"$lock_wait\";"$'\n'; fi
config=$retries
archives=${APT_INSTALL_ARCHIVES:-}
if [[ -n "$archives" ]]; then
  # apt's configuration quotes the path, so it holds only plain path characters.
  [[ "$archives" =~ ^/[A-Za-z0-9._/-]+$ ]] ||
    { echo "APT_INSTALL_ARCHIVES must be an absolute path of letters, digits and ._/-" >&2; exit 2; }
  archives=${archives%/}
  mkdir -p "$archives/partial" ||
    { echo "::error::Could not create the package directory $archives." >&2; exit 1; }
  config+="Dir::Cache::Archives \"$archives/\";"$'\n'
fi

write_apt_config() {
  printf '%s' "$1" |
    sudo -n tee /etc/apt/apt.conf.d/80-couture-ci-retries >/dev/null ||
    { echo "::error::Could not write apt's retry settings." >&2; exit 1; }
}

playwright_sources=''
if [[ "$1" == "--playwright" && "${GITHUB_ACTIONS:-}" == true ]]; then
  # The runner's Ubuntu source retains its mirrors, security suites and signing key.
  # Playwright only needs Ubuntu packages. A Microsoft repository on an Ubuntu 26.04
  # runner failed the entire index refresh with HTTP 403 (PR 298, job 140332297872).
  playwright_sources=$'Dir::Etc::sourcelist "/etc/apt/sources.list.d/ubuntu.sources";\nDir::Etc::sourceparts "/dev/null";\n'
  # Playwright spawns its own privileged package installer, so it reads this config too.
  trap 'write_apt_config "$config"' EXIT
fi

write_apt_config "$config$playwright_sources"

drop_archives() {
  find "$archives" -maxdepth 1 \( -type f -o -type l \) -name '*.deb' -delete
}

# Removes one restored file and succeeds only when it is gone.
discard() {
  rm -f -- "$1" 2>/dev/null
  [[ ! -e "$1" && ! -L "$1" ]]
}

# The restored files could not all be checked, or a rejected one could not be removed: apt goes
# back to its own archive directory, so nothing restored is read, and the install downloads.
abandon_archives() {
  echo "::warning::$1 The install uses apt's own archive directory and downloads every package."
  config=$retries
  write_apt_config "$config$playwright_sources"
  archives=
}

# The name apt gives a package file it downloads (QuoteString in apt's acquire-item.cc): package,
# version and architecture joined by '_', with '%', '_' and ':' percent-encoded, and '.' too in
# the architecture. apt finds a cached file by this name and checks only its size. The
# architecture in the name is the index stanza's Architecture-Variant, or its Architecture when it
# has none (apt 3.2's acquire-item.cc and deblistparser.cc): on Ubuntu 26.04 an x86-64-v3 runner
# installs the amd64v3 builds, Architecture amd64 and Architecture-Variant amd64v3, which apt saves
# as libsndfile1_1.2.2-4_amd64v3.deb. The pool path plays no part, so neither does it here.
apt_cache_name() {
  local package=$1 version=$2 arch=$3
  quote() {
    local value=$1 dots=${2:-}
    value=${value//%/%25}
    value=${value//_/%5f}
    value=${value//:/%3a}
    [[ -z "$dots" ]] || value=${value//./%2e}
    printf '%s' "$value"
  }
  printf '%s_%s_%s.deb' "$(quote "$package")" "$(quote "$version")" "$(quote "$arch" dots)"
}

# apt reuses a file in its archive directory when the name and size match the index, without
# checking its hash, so a restored file with the same size and different bytes would install.
# Every restored file is checked against the SHA256 the current package index gives for its
# package, version and architecture, and must sit at the name apt builds from those fields; a file
# the index does not list, whose hash differs, or whose name says another version is dropped, as
# is any symlink, and apt downloads it again.
verify_archives() {
  # Plain indexed arrays and a lookup file, so the script runs on macOS's Bash 3.2, where the
  # harness that tests it also runs.
  local debs=() ids=() specs=() deb fields package version arch
  # Every restored file is accounted for in one summary line, so a restore reconciles with what
  # stays: kept plus each reason it was dropped.
  # A file counts as dropped only once it is gone; one that stays is counted apart, and the
  # caller then keeps apt away from the whole directory.
  local kept=0 links=0 unreadable=0 misnamed=0 unvouched=0 stuck=0
  report() {
    (( kept + links + unreadable + misnamed + unvouched + stuck > 0 )) || return 0
    local unremoved=''
    (( stuck == 0 )) || unremoved=" $stuck rejected files could not be removed."
    echo "Checked the restored package files against the package index: kept $kept, dropped $((links + unreadable + misnamed + unvouched)) ($links symlinks, $unreadable unreadable, $misnamed under a name apt would not give them, $unvouched the index does not vouch for).$unremoved"
    (( stuck == 0 ))
  }
  # drop <counter> <file>: removes a rejected file and counts it under its reason.
  drop() {
    if discard "$2"; then eval "$1=\$(( $1 + 1 ))"; else stuck=$((stuck + 1)); fi
  }
  # The listings and the index extract live here. Each is written to a file and its producer's
  # status checked: a listing that failed part way (a directory that cannot be read) would look
  # like an empty restore and leave unchecked files for apt.
  local work
  if ! work=$(mktemp -d); then
    echo "::warning::Could not create a working directory; the restored package files are not checked."
    return 1
  fi
  if ! find "$archives" -maxdepth 1 -type l -name '*.deb' -print0 > "$work/links" ||
    ! find "$archives" -maxdepth 1 -type f -name '*.deb' -print0 > "$work/listed" ||
    ! sort -z "$work/listed" > "$work/files"; then
    echo "::warning::Could not list the restored package files in $archives."
    rm -rf "$work"
    return 1
  fi
  # A symlink is not a file this script downloaded, and apt would follow it past the hash check
  # below, which reads regular files only. Listed NUL-delimited, so any name counts once.
  while IFS= read -r -d '' deb; do drop links "$deb"; done < "$work/links"
  while IFS= read -r -d '' deb; do debs+=("$deb"); done < "$work/files"
  (( ${#debs[@]} > 0 )) || { rm -rf "$work"; report; return; }
  local kept_debs=() packages=() versions=()
  for deb in "${debs[@]}"; do
    if ! fields=$(dpkg-deb --field "$deb" Package Version Architecture 2>/dev/null); then
      drop unreadable "$deb"
      continue
    fi
    package=$(sed -n 's/^Package: //p' <<<"$fields")
    version=$(sed -n 's/^Version: //p' <<<"$fields")
    arch=$(sed -n 's/^Architecture: //p' <<<"$fields")
    if [[ -z "$package" || -z "$version" || -z "$arch" ]]; then
      drop unreadable "$deb"
      continue
    fi
    kept_debs+=("$deb")
    packages+=("$package")
    versions+=("$version")
    ids+=("$package|$arch|$version")
    specs+=("$package=$version")
  done
  (( ${#specs[@]} > 0 )) || { rm -rf "$work"; report; return; }
  # Error-Mode any makes a partial refresh visible. A failed refresh still leaves apt the signed
  # indexes it held before, and the install that follows (Playwright's install-deps runs its own
  # update and tolerates the same failure) installs from those or from fresher ones. So each
  # restored file is checked against the indexes apt holds either way: a file whose hash one of
  # them vouches for is a genuine archive package, apt uses it only when the index it installs
  # from names that version, and dropping it buys nothing. PR 256 run 44523768936: security.ubuntu.com
  # refused one refresh, the old rule dropped the whole WebKit cache, and the re-download from a
  # slow mirror ran into the step's 600 s bound while install-deps' own update, 15 s later, worked.
  if ! bounded sudo -n apt-get -o APT::Update::Error-Mode=any update; then
    echo "::warning::The package index refresh was partial; checking the restored package files against the indexes apt holds."
  fi
  local index=$work/index
  # One line per package, architecture and version the index knows, from one signed stanza: its
  # SHA256 and the architecture apt names the file by (Architecture-Variant, else Architecture).
  # Versions it no longer lists print nothing and are dropped below.
  apt-cache show "${specs[@]}" 2>/dev/null | awk '
    function emit() {
      if (p && v && a && h) print p "|" a "|" v " " h " " (w ? w : a)
      p = v = a = w = h = ""
    }
    /^Package: / { p = $2 } /^Version: / { v = $2 } /^Architecture: / { a = $2 }
    /^Architecture-Variant: / { w = $2 } /^SHA256: / { h = $2 }
    /^$/ { emit() }
    END { emit() }' > "$index"
  local i record hash label
  for (( i = 0; i < ${#kept_debs[@]}; i++ )); do
    deb=${kept_debs[i]}
    record=$(awk -v id="${ids[i]}" '$1 == id { print $2 " " $3; exit }' "$index")
    hash=${record%% *}
    label=${record#* }
    if [[ -z "$record" ]]; then
      drop unvouched "$deb"
    # apt would hand this file to dpkg as whatever version its name says, so an authentic older
    # archive stored under a newer version's name must not pass the hash check for its own version.
    elif [[ "$(basename "$deb")" != "$(apt_cache_name "${packages[i]}" "${versions[i]}" "$label")" ]]; then
      drop misnamed "$deb"
    elif [[ "$(sha256sum "$deb" | cut -d ' ' -f 1)" == "$hash" ]]; then
      kept=$((kept + 1))
    else
      drop unvouched "$deb"
    fi
  done
  rm -rf "$work"
  report
}

if [[ -n "$archives" ]] && ! verify_archives; then
  abandon_archives "The restored package files in $archives could not all be checked and cleaned up."
fi

if [[ "$1" == "--playwright" ]]; then
  shift
  (( $# > 0 )) || usage
  # The lockfile's Playwright, so the packages match the browsers it downloads.
  install() { bounded npx --no-install playwright install-deps "$@"; }
else
  install() {
    bounded sudo -n apt-get update &&
      bounded sudo -n DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$@"
  }
fi

# The first URI the runner's Ubuntu sources name, deb822 or one-line, any scheme: http://...,
# mirror+file:/etc/apt/apt-mirrors.txt (the hosted Ubuntu 24.04 image), mirror+http://...
first_source_uri() {
  sed -n -E \
    -e 's/^URIs:[[:space:]]*([^[:space:]]+).*/\1/p' \
    -e 's/^deb(-src)?([[:space:]]+\[[^]]*\])?[[:space:]]+([a-z][a-z0-9+.-]*:[^[:space:]]+).*/\3/p' \
    "$ubuntu_sources" 2>/dev/null | head -n 1
}

# The host of a source URI. A mirror list (mirror+file:<file>, or mirror:/mirror+... naming a
# file) names the host of its first listed mirror.
uri_host() {
  local uri=$1 list
  case "$uri" in
    mirror+file:* | mirror:/*)
      list=${uri#mirror+file:}
      list=${list#mirror:}
      uri=$(grep -v '^[[:space:]]*#' "$list" 2>/dev/null | awk 'NF { print $1; exit }')
      ;;
  esac
  uri=${uri#*://}
  uri=${uri%%/*}
  printf '%s' "$uri"
}

mirror_host() {
  local host
  host=$(uri_host "$(first_source_uri)")
  if [[ -n "$host" ]]; then printf '%s' "$host"; else printf "the runner's configured mirror"; fi
}

# Bytes of package files apt holds for this install: finished files and partial downloads,
# restored cache files included. apt keeps partial/ at 0700 for its _apt user, so the count reads
# through sudo, and without it (a host with no sudo) counts what it can.
held_bytes() {
  local dir=${archives:-/var/cache/apt/archives} bytes
  [[ -d "$dir" ]] || { echo 0; return; }
  local list=(find "$dir" -maxdepth 2 -type f \( -name '*.deb' -o -path "$dir/partial/*" \) -exec cat {} +)
  bytes=$(sudo -n "${list[@]}" 2>/dev/null | wc -c) || bytes=$("${list[@]}" 2>/dev/null | wc -c)
  echo "${bytes//[[:space:]]/}"
}

primary=$(mirror_host)
attempt=1
status=0
cut=false
while true; do
  install "$@" && exit 0
  status=$?
  if $budgeted && (( status == 124 || status == 137 )); then
    echo "::warning::Package install attempt $attempt on $primary hit its bound ($(( primary_deadline - started ))s for this mirror, status $status); a mirror that slow will not finish another attempt."
    cut=true
    break
  fi
  (( attempt <= ${#pauses[@]} )) || break
  pause=${pauses[attempt - 1]}
  if $budgeted && (( SECONDS + pause + grace >= primary_deadline )); then
    echo "::warning::Package install failed (attempt $attempt, status $status); no time is left on $primary for a pause of ${pause}s and another attempt."
    break
  fi
  echo "::warning::Package install failed (attempt $attempt, status $status); retrying in ${pause}s in case an Ubuntu mirror or the runner's resolver is briefly unavailable."
  if [[ -n "$archives" ]]; then
    # A restored package file may be what failed, so the retry downloads every package.
    echo "Dropping the package files in $archives before the retry."
    drop_archives
  fi
  sleep "$pause"
  attempt=$((attempt + 1))
done

if ! $budgeted; then
  echo "::error::Package install failed $attempt times; the last exit status was $status." >&2
  exit "$status"
fi

# One attempt against the fallback mirrors, from a copy of the runner's Ubuntu sources with every
# source URI swapped; apt's configuration points at the copy and is put back on exit. Several
# mirrors go in a mirror list beside the copy, which apt's mirror method fails over between.
fallback_hosts=''
for mirror in "${fallback_mirrors[@]}"; do
  fallback_hosts+="${fallback_hosts:+, }$(uri_host "$mirror")"
done
fallback=''
fallback_dir=''
if [[ -r "$ubuntu_sources" ]] && fallback_dir=$(mktemp -d); then
  trap 'write_apt_config "$config"; rm -rf -- "$fallback_dir"' EXIT
  # apt's mirror method reads the list as its _apt user.
  chmod 755 "$fallback_dir"
  fallback_uri=${fallback_mirrors[0]}
  if (( ${#fallback_mirrors[@]} > 1 )); then
    printf '%s\n' "${fallback_mirrors[@]}" > "$fallback_dir/mirrors.txt"
    fallback_uri="mirror+file:$fallback_dir/mirrors.txt"
  fi
  fallback_file=$fallback_dir/$(basename "$ubuntu_sources")
  if sed -E \
    -e "s#^(URIs:[[:space:]]*).*#\\1$fallback_uri#" \
    -e "s#^(deb(-src)?([[:space:]]+\\[[^]]*\\])?[[:space:]]+)[a-z][a-z0-9+.-]*:[^[:space:]]+#\\1$fallback_uri#" \
    "$ubuntu_sources" > "$fallback_file" && grep -qF "$fallback_uri" "$fallback_file"; then
    fallback=$fallback_file
  fi
fi
if [[ -n "$fallback" ]]; then
  deadline=$final_deadline
  echo "::warning::Switching from $primary to the fallback mirror $fallback_hosts for one last attempt ($(( deadline - SECONDS ))s left of the ${budget}s budget)."
  # A slow download's finished files are kept, since apt checked each one it fetched; after a
  # quick failure a restored file may be the cause, so the attempt downloads every package.
  if [[ -n "$archives" ]] && ! $cut; then drop_archives; fi
  # A SIGTERM during dpkg's unpack leaves dpkg interrupted, and every later install refuses to
  # run until it is configured; on a clean system this does nothing. dpkg itself does not wait for
  # its lock, so a root child that outlived the cut gets lock_wait seconds to let go. Inside the
  # same budget.
  if $cut; then
    repair_until=$(( SECONDS + lock_wait ))
    until bounded sudo -n dpkg --configure -a; do
      if (( SECONDS + 2 >= repair_until )); then
        echo "::warning::dpkg --configure -a did not finish after the cut attempt; the fallback attempt runs anyway."
        break
      fi
      sleep 2
    done
  fi
  write_apt_config "$config"$'Dir::Etc::sourcelist "'"$fallback"$'";\nDir::Etc::sourceparts "/dev/null";\n'
  attempt=$((attempt + 1))
  install "$@" && exit 0
  status=$?
  mirrors="$primary, then the fallback $fallback_hosts"
else
  echo "::warning::No fallback mirror attempt: $ubuntu_sources could not be read or rewritten."
  mirrors="$primary (no fallback attempt)"
fi
echo "::error::Package install failed $attempt times; the last exit status was $status. Mirrors: $mirrors. Package files held: $(held_bytes) bytes in ${archives:-/var/cache/apt/archives}, restored files included. Missed cache key: ${cache_key:-none}." >&2
exit "$status"
