# MiniGame Hub

**Jenkins CI/CD · Docker · Ansible · Kubernetes**

MiniGame Hub는 브라우저에서 실행하는 미니게임을 대상으로, **코드 검증부터 컨테이너 배포·상태 확인·장애 복구까지 자동화**한 DevOps 프로젝트입니다.

웹서비스는 Nginx 기반의 정적 사이트로 단순하게 유지하고, 배포 파이프라인과 운영 안정성 검증에 집중했습니다.

## 핵심 구현

- **CI/CD 자동화** — GitHub PR에서는 CI만 수행하고, `main` 병합 시 Jenkins 10개 Stage로 이미지 게시·배포·검증 자동화
- **릴리스 추적** — Git SHA 앞 12자리를 Docker 이미지 태그로 사용하고 `release.json`으로 배포 버전 검증
- **Docker 배포 및 복구** — Ansible `block/rescue`를 이용해 배포 검증 실패 시 이전 정상 이미지 복원
- **Kubernetes 운영** — k3d 단일 노드에서 Replica 2개, Readiness/Liveness/Startup Probe, Rolling Update 구성
- **Kubernetes 자동 CD** — Jenkins → SSH → `kubectl`로 배포하고, Rollout·HTTP·JSON·SHA 검사 실패 시 이전 이미지 복원 시도

## 시스템 구성

![시스템 구성](docs/images/architecture.png)

**실행 환경:** Windows 11 · Docker Desktop의 Jenkins Controller/SSH Agent + Rocky Linux 9 VM  
**배포 방식:** 동일한 이미지를 Docker와 Kubernetes에 순차 배포하며, 복구는 각 환경에서 독립적으로 처리합니다.

## 배포 파이프라인

| 구간 | 동작 |
| --- | --- |
| **Feature / PR** | Checkout → Validate → Release Metadata → Build → Smoke Test |
| **main 추가 단계** | Publish → Deploy Docker → Verify Docker → Deploy Kubernetes → Verify Kubernetes |

![Jenkins 10단계 Pipeline 실행 결과](docs/images/jenkins_k8s_pipeline.png)

## 장애 대응 검증

| 장애 상황 | 검증 결과 |
| --- | --- |
| Docker 배포 중 게임 설정 JSON `404` | Ansible `rescue`로 이전 이미지 복원 |
| Kubernetes Pod 삭제 | ReplicaSet이 새 Pod를 생성하여 2개 유지 |
| Kubernetes 잘못된 이미지 배포 | Rollout 실패 감지 후 이전 이미지 재적용, Pod `2/2` 및 HTTP `200` 확인 |
| Kubernetes Rolling Restart | Pod가 순차 교체되고 Rollout 완료 확인 |

![Kubernetes 이미지 배포 실패 및 복구](docs/images/k8s_rollback.png)

## 기술 스택

| 분류 | 기술 |
| --- | --- |
| CI/CD | Jenkins, GitHub, Git |
| 컨테이너·배포 | Docker, Docker Hub, Ansible, Nginx |
| Kubernetes | k3d, K3s, kubectl, Deployment, Service |
| 자동화·검증 | Bash, Python |
| 운영 환경 | Rocky Linux 9, Windows 11, Docker Desktop |

## 주요 코드

- [`Jenkinsfile`](Jenkinsfile) — CI 및 Docker·Kubernetes 자동 배포
- [`ansible/deploy.yml`](ansible/deploy.yml) — Docker 배포·검증·복구
- [`scripts/deploy_k8s.sh`](scripts/deploy_k8s.sh) — Kubernetes 배포·검증·복구
- [`k8s/`](k8s/) — Kubernetes 매니페스트
- [`scripts/health_check.py`](scripts/health_check.py) — HTTP 및 JSON 상태 검사

## 운영 범위 및 향후 개선

현재 Kubernetes 환경은 **로컬 VM의 단일 노드 클러스터**이므로 Pod 수준의 자동 복구를 검증했지만, 노드 장애에 대한 고가용성은 제공하지 않습니다. 서비스는 로컬 네트워크에서 운영됩니다.

향후 **ArgoCD·Helm 기반 GitOps**, **Prometheus·Grafana 모니터링**, **Alertmanager 알림**, **Terraform·Ansible 기반 IaC**로 확장할 계획입니다.

---

[Docker Hub](https://hub.docker.com/r/deldu1337/minigame-hub) · [GitHub Repository](https://github.com/deldu1337/minigame-hub)
