#!/usr/bin/env bash
set -Eeuo pipefail

# Jenkins에서 전달하는 Git SHA 앞 12자리
IMAGE_TAG="${1:?Usage: deploy_k8s.sh <IMAGE_TAG>}"

# 잘못된 태그 입력 방지
if [[ ! "$IMAGE_TAG" =~ ^[0-9a-f]{12}$ ]]; then
    echo "Invalid image tag: $IMAGE_TAG" >&2
    exit 1
fi

NAMESPACE="minigame-hub"
DEPLOYMENT="minigame-hub"
IMAGE_REPO="deldu1337/minigame-hub"
NEW_IMAGE="${IMAGE_REPO}:${IMAGE_TAG}"
BASE_URL="http://127.0.0.1:8084"

# VM에서 Jenkins가 전송한 매니페스트 경로
cd "$HOME/minigame-phase2"

# 다른 클러스터에 잘못 배포되는 사고 방지
CURRENT_CONTEXT="$(kubectl config current-context)"

if [[ "$CURRENT_CONTEXT" != "k3d-minigame-phase2" ]]; then
    echo "Unexpected Kubernetes context: $CURRENT_CONTEXT" >&2
    exit 1
fi

echo "=== Kubernetes deployment ==="
echo "Image: $NEW_IMAGE"

# Namespace와 Service 준비
kubectl apply -f k8s/namespace.yaml
kubectl apply -f k8s/service.yaml

# 현재 배포 이미지 기록
PREVIOUS_IMAGE="$(
    kubectl -n "$NAMESPACE" get deployment "$DEPLOYMENT" \
      -o jsonpath='{.spec.template.spec.containers[0].image}' \
      2>/dev/null || true
)"

echo "Previous image: ${PREVIOUS_IMAGE:-none}"

rollback() {
    local failed_status="$?"

    trap - ERR
    echo "Kubernetes deployment failed." >&2

    if [[ -n "$PREVIOUS_IMAGE" ]]; then
        echo "Restoring: $PREVIOUS_IMAGE"

        if kubectl -n "$NAMESPACE" set image \
            "deployment/$DEPLOYMENT" \
            "web=$PREVIOUS_IMAGE" &&
           kubectl -n "$NAMESPACE" rollout status \
            "deployment/$DEPLOYMENT" --timeout=180s; then

            echo "Previous image rollout restored."
        else
            echo "Rollback FAILED; manual recovery required." >&2
        fi
    else
        echo "No previous image. Initial deployment failed." >&2
    fi

    exit "$failed_status"
}

trap rollback ERR

# Jenkins가 전달한 실제 Git SHA 태그로 치환
sed "s|__IMAGE_TAG__|${IMAGE_TAG}|g" \
    k8s/deployment.yaml |
    kubectl apply -f -

# 새 Pod가 준비될 때까지 대기
kubectl -n "$NAMESPACE" rollout status \
    "deployment/$DEPLOYMENT" --timeout=180s

# 실제 웹 응답 및 Git SHA 검증
python3 - "$BASE_URL" "$IMAGE_TAG" <<'PY'
import json
import sys
import urllib.request

base_url = sys.argv[1]
expected_tag = sys.argv[2]

paths = [
    "/",
    "/games/dodge/game-config.json",
    "/data/release.json",
]

for path in paths:
    url = base_url + path

    with urllib.request.urlopen(url, timeout=5) as response:
        if response.status != 200:
            raise RuntimeError(f"HTTP {response.status}: {url}")

        body = response.read()

    if path.endswith(".json"):
        data = json.loads(body)

    if path == "/data/release.json":
        actual_commit = data["commit"]
        if actual_commit[:12] != expected_tag:
            raise RuntimeError(
                f"SHA mismatch: {actual_commit[:12]} != {expected_tag}"
            )

    print(f"OK: {url}")

print("Kubernetes release verification succeeded.")
PY

trap - ERR

echo "Kubernetes deployment successful: $NEW_IMAGE"