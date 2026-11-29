# MiniGame Hub

**Jenkins CI · Docker/Ansible CD · Helm/ArgoCD GitOps · Prometheus/Grafana**

MiniGame Hub는 브라우저에서 실행하는 미니게임을 대상으로, **PR 코드 검증부터 SHA 기반 이미지 릴리스, Docker·Kubernetes 배포, 모니터링 및 장애 검증까지 구현**한 DevOps 프로젝트입니다.

웹서비스는 Nginx 기반의 정적 사이트로 단순하게 유지하고, **CI/CD 자동화와 배포 추적성, 운영 안정성 검증**에 집중했습니다.

## 핵심 구현

- **CI/CD 자동화** — GitHub PR에서는 공통 CI 5개 Stage만 실행하고, `main`에서는 Jenkins 10개 Stage로 이미지 게시·Docker 배포·GitOps 설정 갱신·검증 수행
- **릴리스 추적** — Git Commit SHA 앞 12자리를 Docker 이미지 태그로 사용하고, 두 배포 환경의 `release.json`을 통해 동일 버전 검증
- **Docker 배포 및 복구** — Ansible `block/rescue`로 Docker 배포 검증 실패 시 이전 정상 이미지 복원 및 HTTP·JSON 재확인
- **Kubernetes 운영** — Rocky Linux VM의 k3d 단일 노드에 Replica 2개, Startup/Readiness/Liveness Probe, Rolling Update 구성
- **GitOps 기반 Kubernetes CD** — Jenkins가 별도 GitOps 저장소의 Helm `values.yaml` 이미지 태그를 갱신하면 ArgoCD가 Auto Sync로 배포하고, Jenkins는 배포 결과를 검증
- **모니터링 및 장애 검증** — 독립 Ansible Playbook으로 Prometheus·Grafana·Exporter를 배포하고, Docker 장애 감지·수동 복구와 Kubernetes Pod 자동 재생성 중 HTTP 가용성 관찰

## 시스템 구성

![MiniGame Hub 시스템 아키텍처](docs/images/architecture.png)

**실행 환경:** Windows 11 · Docker Desktop의 Jenkins Controller/Agent + Rocky Linux 9 VM (Docker, k3d)  
**배포 경로:** 동일한 SHA 이미지 → Docker/Ansible CD (`:8083`) 및 Helm/ArgoCD GitOps CD (`:8084`)  
**역할 분리:** Jenkins = CI·이미지 게시·Docker 배포·GitOps 갱신·검증 / ArgoCD = Kubernetes CD / Ansible = Docker 배포 및 독립 모니터링 구성

## 배포 파이프라인

| 구간 | 동작 |
| --- | --- |
| **Feature / PR — CI 5개 Stage** | Checkout → Validate → Release Metadata → Build → Smoke Test |
| **main 추가 5개 Stage** | Publish → Deploy Docker → Verify Docker → Update GitOps → Verify Kubernetes |

1. **Checkout·Validate·Build** — 소스와 JSON·배포 스크립트를 검증하고 Docker 이미지를 빌드한 뒤 `nginx -t` 수행
2. **Publish** — `main`에서만 Docker Hub에 `<Git SHA 12자리>` 태그로 이미지 게시
3. **Deploy/Verify Docker** — Jenkins가 Ansible Playbook을 실행해 `:8083`에 배포하고 HTTP·JSON·릴리스 정보를 확인
4. **Update GitOps** — `scripts/update_gitops.sh`가 별도 GitOps 저장소의 `helm/minigame-hub/values.yaml` 이미지 태그를 변경·커밋·푸시
5. **Verify Kubernetes** — ArgoCD의 `Synced`/`Healthy`, Deployment 이미지·Rollout, `:8084`의 HTTP·JSON·SHA 일치를 확인

> **배포 책임 분리:** Jenkins가 Kubernetes에 직접 `kubectl apply`로 배포하지 않습니다. Helm Chart의 선언 상태를 ArgoCD가 적용하며, Jenkins의 마지막 Stage는 GitOps 배포 결과 **검증**입니다.

## GitOps 및 Kubernetes 운영

- **배포 설정 SSOT** — 별도 [MiniGame Hub GitOps 저장소](https://github.com/deldu1337/minigame-hub-gitops)의 `main` 브랜치, `helm/minigame-hub/values.yaml`
- **Helm / ArgoCD** — Helm Chart를 기반으로 Kubernetes 리소스를 렌더링하고 ArgoCD Auto Sync로 배포
- **배포 상태 검증** — `Synced`·`Healthy`, Deployment 이미지 태그, Replica 2개, HTTP·JSON·SHA 비교
- **선언 상태 복구** — 수동으로 Replica를 3개로 변경해 Drift를 발생시킨 뒤 ArgoCD Self-Heal로 선언값 2개 복구 확인

**주의:** ArgoCD Self-Heal은 Git에 기록된 선언 상태와 실제 클러스터의 차이를 교정하는 기능이며, 잘못된 Git 커밋을 자동으로 이전 버전으로 롤백한다는 의미는 아닙니다.

## 모니터링

Jenkins 배포 파이프라인과 분리된 **Rocky Linux VM 로컬 Ansible Playbook**으로 Docker Compose 모니터링 스택을 구성했습니다.

| 구성 요소 | 역할 |
| --- | --- |
| **Prometheus** | 15초 간격 메트릭 수집, 7일 보관 |
| **Node Exporter** | Rocky Linux VM의 CPU·메모리·디스크 메트릭 수집 |
| **Blackbox Exporter** | Docker `:8083` / Kubernetes `:8084` 각각의 메인 URL·게임 JSON URL, 총 4개 HTTP 검사 |
| **Grafana** | `MiniGame Hub - VM Overview`, `MiniGame Hub - Service Health` 대시보드 시각화 |

**운영 확인 지표:** VM CPU·RAM·Disk, HTTP `probe_success`(UP/DOWN), HTTP 응답시간(`probe_duration_seconds`)  
**구성 관리:** [`ansible/monitoring.yml`](ansible/monitoring.yml) + [`monitoring/docker-compose.yml`](monitoring/docker-compose.yml) + Prometheus/Blackbox 설정

> Grafana의 HTTP 검사는 서비스 URL의 가용성을 보여줍니다. 개별 Kubernetes Pod 상태를 직접 수집하는 것은 아니므로 Pod 재생성 여부는 `kubectl`로 별도 확인합니다.

## 장애 대응 검증

| 장애 상황 / 실험 | 실제 검증 결과 |
| --- | --- |
| **Docker 배포 중 게임 설정 JSON `404`** | Ansible `rescue`로 이전 정상 이미지 복원 후 HTTP·JSON 재검증 |
| **Docker 웹서비스 수동 중지·재시작** | Grafana `probe_success`에서 Docker 경로 `1 → 0 → 1` 확인, Kubernetes 경로 정상 유지 |
| **Kubernetes Pod 1개 삭제** | ReplicaSet이 신규 Pod를 생성해 Deployment Ready `2/2` 복구, 검사 주기 내 Kubernetes HTTP `UP` 유지 관찰 |
| **Kubernetes Replica Drift (2 → 3)** | ArgoCD Self-Heal로 Git 선언값 Replica `2` 자동 교정 |

**복구 방식 구분:** Docker 배포 실패 시 **Ansible 자동 Rollback**과 Docker 컨테이너를 직접 중지·재시작한 **수동 장애 실험**은 서로 다릅니다. 또한 Kubernetes Pod 재생성은 Kubernetes 컨트롤러의 동작이며, Replica Drift 교정은 ArgoCD Self-Heal 검증입니다.

## 기술 스택

| 분류 | 기술 |
| --- | --- |
| **CI / 릴리스** | Jenkins, GitHub, Git, Docker Hub |
| **컨테이너·Docker CD** | Docker, Nginx, Ansible |
| **Kubernetes / GitOps CD** | k3d(K3s), Kubernetes, Helm, ArgoCD, kubectl |
| **모니터링** | Prometheus, Grafana, Node Exporter, Blackbox Exporter, Docker Compose |
| **자동화·검증** | Bash, Python, HTTP/JSON 헬스체크 |
| **운영 환경** | Rocky Linux 9, Windows 11, Docker Desktop |

## 주요 코드

- [`Jenkinsfile`](Jenkinsfile) — PR CI / main 릴리스·Docker 배포·GitOps 갱신·검증 파이프라인
- [`ansible/deploy.yml`](ansible/deploy.yml) — Docker 이미지 배포, HTTP·JSON·SHA 검증, `block/rescue` 복구
- [`scripts/update_gitops.sh`](scripts/update_gitops.sh) — GitOps 저장소의 Helm 이미지 태그 갱신·커밋·푸시
- [`scripts/verify_gitops.sh`](scripts/verify_gitops.sh) — ArgoCD 상태 및 Kubernetes 배포·HTTP·JSON·SHA 검증
- [`ansible/monitoring.yml`](ansible/monitoring.yml) — Jenkins와 독립적인 모니터링 스택 구성
- [`monitoring/docker-compose.yml`](monitoring/docker-compose.yml) — Prometheus·Grafana·Node/Blackbox Exporter 실행
- [`monitoring/prometheus/prometheus.yml`](monitoring/prometheus/prometheus.yml) — 수집 대상 및 HTTP Probe 설정
- [`monitoring/blackbox/blackbox.yml`](monitoring/blackbox/blackbox.yml) — HTTP 200 검사 모듈 설정
- [`scripts/health_check.py`](scripts/health_check.py) — HTTP 및 JSON 응답 검사

> 기존 [`scripts/deploy_k8s.sh`](scripts/deploy_k8s.sh)와 [`k8s/`](k8s/)는 Jenkins 직접 Kubernetes 배포를 실습했던 이전 단계의 파일입니다. 현재 `main` 파이프라인의 Kubernetes CD는 GitOps/ArgoCD 경로를 사용합니다.

## 운영 범위 및 향후 개선

현재 Kubernetes 환경은 **로컬 Rocky Linux VM의 k3d 단일 노드 클러스터**로, Replica 수준의 Pod 자동 재생성과 서비스 HTTP 가용성을 검증했습니다. **노드 장애에 대한 고가용성을 제공하는 다중 노드 환경은 아니며**, 서비스는 로컬 네트워크에서 운영됩니다.

Prometheus/Grafana 모니터링과 장애 관찰은 구축·검증했지만, **Alertmanager 알림 전송과 Grafana 대시보드 코드 기반 프로비저닝은 구현 범위에 포함하지 않았습니다.** 향후 알림 체계, 대시보드 자동 배포, 다중 노드 장애 검증 및 Terraform 기반 IaC 확장을 고려하고 있습니다.

---

[Docker Hub](https://hub.docker.com/r/deldu1337/minigame-hub) · [GitHub Repository](https://github.com/deldu1337/minigame-hub) · [GitOps Repository](https://github.com/deldu1337/minigame-hub-gitops)
