#!/usr/bin/env bash
set -Eeuo pipefail
set +x

IMAGE_TAG="${1:?Usage: update_gitops.sh <12-char-sha>}"
[[ "$IMAGE_TAG" =~ ^[0-9a-f]{12}$ ]] || { echo 'Invalid IMAGE_TAG' >&2; exit 1; }
: "${GITOPS_USERNAME:?Missing GITOPS_USERNAME}"
: "${GITOPS_TOKEN:?Missing GITOPS_TOKEN}"

REPO_URL='https://github.com/deldu1337/minigame-hub-gitops.git'
WORKDIR="$(mktemp -d)"
trap 'rm -rf "$WORKDIR"' EXIT

# 토큰이 command history, URL, 파일에 직접 기록되지 않도록 askpass 사용
cat > "$WORKDIR/askpass.sh" <<'SH'
#!/bin/sh
case "$1" in
  *Username*) printf '%s\n' "$GITOPS_USERNAME" ;;
  *Password*) printf '%s\n' "$GITOPS_TOKEN" ;;
  *) exit 1 ;;
esac
SH
chmod 700 "$WORKDIR/askpass.sh"
export GIT_ASKPASS="$WORKDIR/askpass.sh"
export GIT_TERMINAL_PROMPT=0

git clone --quiet --depth=1 --branch main "$REPO_URL" "$WORKDIR/repo"
VALUES="$WORKDIR/repo/helm/minigame-hub/values.yaml"

python3 - "$VALUES" "$IMAGE_TAG" <<'PY'
from pathlib import Path
import re
import sys

path = Path(sys.argv[1])
new_tag = sys.argv[2]
source = path.read_text(encoding='utf-8')
updated, n = re.subn(
    r'(?m)^  tag: "[0-9a-f]{12}"[ \t]*$',
    f'  tag: "{new_tag}"',
    source,
)
if n != 1:
    raise RuntimeError('Expected exactly one 12-character image tag in values.yaml')
path.write_text(updated, encoding='utf-8')
PY

cd "$WORKDIR/repo"
if git diff --quiet -- helm/minigame-hub/values.yaml; then
  echo "GitOps tag already current:$IMAGE_TAG"
  exit 0
fi

git config user.name 'deldu1337'
git config user.email '77719450+deldu1337@users.noreply.github.com'
git add helm/minigame-hub/values.yaml
git commit -m "ci: update deployment image to$IMAGE_TAG"

# 충돌 시 강제 push하지 않고 실패 처리한다.
git push origin main
echo "GitOps image tag pushed:$IMAGE_TAG"