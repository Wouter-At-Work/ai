#!/usr/bin/env bash
# Links this repo's AGENTS.md (as CLAUDE.md) and skills into every Claude Code config dir and ~/.agents/skills.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
backup="$HOME/.ai-backup/$(date +%Y%m%d-%H%M%S)"
dirs=("$HOME/.claude")
# The work profile (the claude-work alias) has its own config dir
[[ -d "$HOME/.claude-work" ]] && dirs+=("$HOME/.claude-work")
if [[ -n "${CLAUDE_CONFIG_DIR:-}" && "$CLAUDE_CONFIG_DIR" != "$HOME/.claude" && "$CLAUDE_CONFIG_DIR" != "$HOME/.claude-work" ]]; then
  dirs+=("$CLAUDE_CONFIG_DIR")
fi

link() {
  local src="$1" dest="$2"
  if [[ -e "$dest" && ! -L "$dest" ]]; then
    # Back up outside the skills dir so the old copy isn't loaded as a duplicate skill
    mkdir -p "$backup${dest%/*}"
    mv "$dest" "$backup$dest"
    echo "backed up $dest to $backup$dest"
  fi
  ln -sfn "$src" "$dest"
  echo "linked $dest -> $src"
}

link_skills() {
  local dir="$1"
  mkdir -p "$dir"
  for skill in "$repo"/skills/*/; do
    [[ -d "$skill" ]] || continue
    link "${skill%/}" "$dir/$(basename "$skill")"
  done
}

for dir in "${dirs[@]}"; do
  link "$repo/AGENTS.md" "$dir/CLAUDE.md"
  link_skills "$dir/skills"
done

# Shared skills dir read by other agents (Codex, skills CLI)
link_skills "$HOME/.agents/skills"

# Personal design workflow: the studio-* skills live in ~/web/design and are linked into every Claude
# config dir, because both subscriptions are used for both kinds of work. The skills themselves refuse
# to run in a repo that has its own design workflow (bin/studio-resolve in the design repo).
design="${DESIGN_REPO:-$HOME/web/design}"
if [[ -d "$design/skills" ]]; then
  for dir in "${dirs[@]}"; do
    for skill in "$design"/skills/studio-*/; do
      [[ -d "$skill" ]] || continue
      link "${skill%/}" "$dir/skills/$(basename "$skill")"
    done
  done
else
  echo "skipped studio-* skills: run \"gh repo clone Wouter-Missler/design $design\", then run this again"
fi

# Skills that are Bun apps: install their dependencies
if command -v bun >/dev/null; then
  for skill in "$repo"/skills/*/; do
    [[ -f "$skill/bun.lock" ]] || continue
    (cd "$skill" && bun install --frozen-lockfile >/dev/null)
  done
fi
