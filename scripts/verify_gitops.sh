#!/usr/bin/env bash
set -Eeuo pipefail

TAG="${1:?Usage: verify_gitops.sh <12-char-sha>}"
[[ "$TAG" =~ ^[0-9a-f]{12}$ ]] || { echo 'Invalid SHA tag' >&2; exit 1; }

EXPECTED_CONTEXT='k3d-minigame-phase2'
ACTUAL_CONTEXT="$(kubectl config current-context)"
[[ "$ACTUAL_CONTEXT" == "$EXPECTED_CONTEXT" ]] || {
  echo "Unexpected context:$ACTUAL_CONTEXT" >&2; exit 1;
}

EXPECTED_IMAGE="deldu1337/minigame-hub:$TAG"
NAMESPACE='minigame-hub'
APP='minigame-hub'
CONVERGED=false

# Argo CD Git refresh 주기 + rolling update를 고려해 최대 10분 대기
for i in $(seq 1 120); do
  IMAGE="$(kubectl -n "$NAMESPACE" get deployment "$APP" -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || true)"
  SYNC="$(kubectl -n argocd get application "$APP" -o jsonpath='{.status.sync.status}' 2>/dev/null || true)"
  HEALTH="$(kubectl -n argocd get application "$APP" -o jsonpath='{.status.health.status}' 2>/dev/null || true)"
  if [[ "$IMAGE" == "$EXPECTED_IMAGE" && "$SYNC" == 'Synced' && "$HEALTH" == 'Healthy' ]]; then
    CONVERGED=true
    break
  fi
  if (( i % 12 == 0 )); then
    echo "Waiting for GitOps: image=$IMAGE sync=$SYNC health=$HEALTH"
  fi
  sleep 5
done

[[ "$CONVERGED" == true ]] || {
  echo 'Argo CD did not converge to the expected version within 10 minutes' >&2
  kubectl -n argocd get application "$APP" >&2 || true
  kubectl -n "$NAMESPACE" get pods >&2 || true
  exit 1
}

kubectl -n "$NAMESPACE" rollout status deployment/"$APP" --timeout=180s

# HTTP 200만으로는 이전 버전을 새 버전으로 오판할 수 있으므로 release SHA도 검증
python3 - "$TAG" <<'PY'
import json
import sys
import time
import urllib.error
import urllib.request

expected = sys.argv[1]
base = 'http://127.0.0.1:8084'

for attempt in range(1, 16):
    try:
        for path in ('/', '/games/dodge/game-config.json'):
            with urllib.request.urlopen(base + path, timeout=5) as response:
                if response.status != 200:
                    raise RuntimeError(f'Unexpected HTTP status: {path}')
        with urllib.request.urlopen(base + '/data/release.json', timeout=5) as response:
            release = json.load(response)
        actual = str(release['commit'])[:12]
        if actual != expected:
            raise RuntimeError(f'SHA mismatch: {actual} != {expected}')
        print(f'GitOps deployment verified: {expected}')
        break
    except (urllib.error.URLError, TimeoutError, KeyError, ValueError, RuntimeError) as error:
        if attempt == 15:
            raise SystemExit(f'Verification failed: {error}')
        time.sleep(2)
PY