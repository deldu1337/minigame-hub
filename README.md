# MiniGame Hub — Jenkins 기반 CI/CD 및 배포 복구 자동화

> GitHub PR 검증부터 Docker 이미지 게시, Rocky Linux VM 배포, 서비스 상태 검사 및 장애 시 이전 버전 복원까지 구성한 **로컬 DevOps 실습 프로젝트**입니다.

## 1. 프로젝트 개요

MiniGame Hub는 HTML·CSS·JavaScript로 만든 정적 미니게임 웹서비스를 대상으로 **코드 변경부터 배포와 검증까지의 흐름을 자동화**하기 위해 구축했습니다. 서비스 자체는 Nginx 컨테이너로 단순하게 유지하고, Jenkins·Docker·Ansible·Python을 연결하는 배포 파이프라인과 운영 복구 절차에 초점을 맞췄습니다.

- **목표:** PR에서는 CI만 수행하고, `main`에 병합되면 Docker Hub 게시 → Rocky Linux 배포 → HTTP 검증까지 자동 수행
- **배포 환경:** Windows 11의 Docker Desktop에서 Jenkins Controller·SSH Agent 운영 / 별도 Rocky Linux 9 VM에 웹서비스 배포
- **이미지 버전:** Git Commit SHA 앞 12자리로 Docker 태그 생성
- **운영 안정성:** 배포 중 HTTP·JSON·Git SHA 검증에 실패할 경우 이전 정상 이미지 복원 시도
- **검증 사례:** Dodge 게임 난이도 및 UI 변경을 PR로 반영한 후, 전체 CI/CD를 거쳐 실제 웹서비스 변경 확인

### 구현 범위

| 구분 | 구현 내용 |
| --- | --- |
| CI | Jenkins Multibranch Pipeline, 파일/JSON 검증, Docker 빌드, Nginx Smoke Test |
| CD | `main` 브랜치 한정 Docker Hub Push 및 Ansible 배포 |
| 버전 관리 | Git SHA 이미지 태그와 빌드 시 생성되는 `release.json` |
| 배포 후 검증 | Ansible HTTP·JSON 검증, Python HTTP/JSON Health Check |
| 장애 대응 | Ansible `block`/`rescue`를 통한 이전 이미지 복원, 수동 Rollback Playbook |
| 실행 환경 | Windows Docker Desktop, Jenkins SSH Agent, Rocky Linux 9 VM, Docker Engine |

## 2. 시스템 아키텍처

![MiniGame Hub DevOps Architecture](docs/images/architecture.png)

**구성요소 역할**

| 구성요소 | 역할 |
| --- | --- |
| GitHub | 소스 관리, Feature Branch 및 PR 병합 |
| Jenkins Controller | Multibranch Pipeline 관리 및 빌드 실행 제어 |
| Jenkins SSH Agent | Git Checkout, JSON 검사, Docker 빌드/게시, Ansible 및 Python 실행 |
| Docker Desktop | Jenkins 환경 및 CI 이미지 빌드를 위한 Docker Engine |
| Docker Hub | Git SHA 태그가 붙은 배포 이미지 저장소 |
| Rocky Linux 9 VM | Docker Engine으로 Nginx 웹서비스 실행, Ansible 관리 대상 |
| Ansible | 신규 이미지 배포, 서비스 검증, 이전 정상 버전 복구 |
| Python | 배포 후 웹페이지 및 JSON 응답 검사 |

> **환경 경계:** `192.168.128.129:8083`은 이 프로젝트의 Host-only 로컬 VM 주소입니다.

## 3. 기술 스택

| 영역 | 사용 기술 |
| --- | --- |
| 소스·협업 | Git, GitHub, Pull Request |
| CI/CD | Jenkins Declarative Pipeline, Multibranch Pipeline, Jenkins SSH Agent |
| 컨테이너 | Docker, Docker Hub, Nginx Alpine 이미지 |
| 배포 | Ansible, `community.docker` Collection, SSH |
| 운영 자동화 | Python 3 표준 라이브러리, Shell |
| OS·가상화 | Windows 11, Docker Desktop, Rocky Linux 9 VM |
| 웹서비스 | HTML, CSS, JavaScript, JSON |

## 4. GitHub Flow 및 CI/CD Pipeline

`feature/*` 브랜치에서 개발한 변경은 PR로 검증한 후 `main`에 병합합니다. Jenkinsfile은 모든 브랜치에서 CI를 수행하지만 **Publish·Deploy·Verify는 `main`에서만 실행**하도록 제한합니다.

```text
Checkout
   ↓
Validate
   ↓
Release Metadata
   ↓
Build
   ↓
Smoke Test
   ↓
Publish  (main only)
   ↓
Deploy   (main only)
   ↓
Verify   (main only)
```

| Stage | 수행 작업 | Feature/PR | main |
| --- | --- | :---: | :---: |
| Checkout | 소스 Checkout 및 Git SHA 태그 생성 | ✓ | ✓ |
| Validate | `web/index.html` 존재 및 JSON 문법 검사 | ✓ | ✓ |
| Release Metadata | `web/data/release.json` 자동 생성 | ✓ | ✓ |
| Build | Nginx 기반 웹서비스 Docker 이미지 빌드 | ✓ | ✓ |
| Smoke Test | 빌드 이미지에서 `nginx -t` 검사 | ✓ | ✓ |
| Publish | Docker Hub 로그인 및 SHA 태그 이미지 Push | — | ✓ |
| Deploy | SSH 인증 후 Ansible Playbook 실행 | — | ✓ |
| Verify | Python으로 실제 배포 서비스 HTTP·JSON 확인 | — | ✓ |

이 구성은 **PR의 검증과 운영 배포 권한을 분리**합니다. PR CI가 성공해도 운영 VM의 컨테이너는 교체되지 않으며, `main` 병합 후에만 배포됩니다.

## 5. Docker 이미지 및 릴리스 추적

### Git SHA 태그

Jenkins Checkout에서 현재 Commit SHA 앞 12자리로 `IMAGE_TAG`를 생성하고, 빌드·게시·배포에 **동일한 태그**를 사용합니다.

```bash
git rev-parse --short=12 HEAD
# 예: 0d8a43e85a36

docker build -t deldu1337/minigame-hub:$IMAGE_TAG .
docker push deldu1337/minigame-hub:$IMAGE_TAG
```

서비스 이미지의 Dockerfile은 `nginx:alpine`에 `web/` 디렉터리를 복사하여 정적 콘텐츠를 제공합니다. `release.json`은 Git에 커밋하지 않고, Jenkins 빌드 시점에 생성되어 이미지에 포함됩니다.

**실제 자동 생성 메타데이터 형식**

```json
{
  "commit": "<full-git-commit-sha>",
  "build": "<jenkins-build-number>",
  "built_at": "<utc-iso8601-time>"
}
```

배포 버전 확인:

```bash
sudo docker inspect minigame-hub --format '{{.Config.Image}}'
curl -fsS http://127.0.0.1:8083/data/release.json
```

Docker 이미지 태그와 `release.json`의 `commit` 앞 12자리가 일치하는지 확인합니다.

## 6. Ansible 자동 배포 및 Health Check

### 배포 흐름

1. 기존 컨테이너 정보를 조회하고 게임 설정 JSON으로 기존 서비스 정상 상태를 확인합니다.
2. 현재 컨테이너가 사용 중인 이미지 이름을 이전 정상 이미지로 기록합니다.
3. 지정 SHA 태그 이미지를 Docker Hub에서 필요 시 Pull하고 컨테이너를 교체합니다.
4. 웹 메인 페이지, Dodge 설정 JSON, `release.json`을 HTTP로 검사합니다.
5. `release.json`의 Git SHA와 배포 이미지 태그가 일치하는지 확인합니다.
6. Jenkins의 `Verify` Stage에서 Python Health Check를 추가로 수행합니다.

주요 파일:

- [`ansible/deploy.yml`](ansible/deploy.yml) — 자동 배포·검증·복구
- [`ansible/rollback.yml`](ansible/rollback.yml) — 명시적인 이전 이미지 지정 수동 복구
- [`ansible/inventory.ini`](ansible/inventory.ini) — 배포 대상 VM
- [`scripts/health_check.py`](scripts/health_check.py) — HTTP 및 JSON 검사

Python Health Check는 `/`, `/games/dodge/game-config.json`, `/data/release.json`을 순서대로 검사합니다. 오류가 발생하면 오류 메시지를 출력하고 종료 코드 `1`을 반환합니다.

```bash
python3 scripts/health_check.py http://192.168.128.129:8083
```

### 배포 실패 시 Rollback

`deploy.yml`은 신규 컨테이너 교체 이후의 검증 작업을 `block`으로 묶고, 실패 시 `rescue`에서 기록한 이전 이미지로 컨테이너를 복원합니다. 복원 후 웹사이트와 게임 설정 JSON을 확인하며, **복원이 성공하더라도 신규 배포 Jenkins 빌드는 실패로 처리**합니다.

```text
기존 정상 이미지 기록
        ↓
신규 이미지 배포
        ↓
HTTP / JSON / SHA 검증
        ├── 성공 → 신규 이미지 유지
        └── 실패 → 이전 이미지 복원 → 복원 검증 → Jenkins FAILURE
```

**실제 검증:** 의도적으로 게임 설정이 없는 Nginx 테스트 이미지를 배포하여 설정 JSON 요청의 HTTP 404를 발생시켰습니다. Ansible `rescue`에서 이전 컨테이너를 복원했고, 복구 후 HTTP 200 응답과 Jenkins `FAILURE`를 확인했습니다.

> **범위와 제약:** 이미지를 가져오기 전 Pull 실패는 기존 컨테이너를 교체하지 않으므로 해당 `rescue` 대상이 아닙니다. SSH 연결 불가, 이전 이미지 삭제, 호스트 자체의 장애 등은 자동 복구가 보장되지 않습니다. 단일 컨테이너 교체 방식이므로 무중단 배포가 아닙니다. Jenkins의 별도 `Verify` Stage에서만 실패한 경우에는 현재 코드상 자동 Rollback을 호출하지 않습니다.

수동 복구 예시(실제 정상 태그로 교체):

```bash
ansible-playbook -i ansible/inventory.ini ansible/rollback.yml \
  -e "previous_image=deldu1337/minigame-hub:<PREVIOUS_SHA_TAG>"
```

위 명령은 **Ansible 설치·SSH 인증·VM 접근 권한이 구성된 제어 노드**에서 실행해야 합니다.

## 7. 실제 서비스 업데이트 검증 — Dodge

정적 게임 프로젝트라도 소스 변경이 배포까지 이어지는 과정을 재현할 수 있도록, Dodge 게임에서 세 가지 항목을 수정했습니다.

| 변경 항목 | 기존 | 변경 후 |
| --- | --- | --- |
| 게임 대기 화면 제목 | `회피 준비` | `살아남기` |
| 장애물 기본 이동 속도 | `180 px/s` | `240 px/s` |
| 장애물 기본 생성 간격 | `900 ms` | `750 ms` |

`feature/dodge-balance`에서 변경하고 PR CI를 통과한 뒤 `main`에 병합했습니다. Jenkins가 SHA 이미지 게시·Ansible 배포·Python Verify를 수행했고, Rocky Linux VM의 서비스에서 변경된 게임 설정과 UI를 확인했습니다. 이후 로딩 화면의 남아 있던 제목도 별도 수정했습니다.

## 8. 장애 해결 및 검증 기록

| 문제 | 확인 및 조치 |
| --- | --- |
| Jenkins SSH Agent 시작 실패 | Agent 이미지에서 초기화 스크립트 권한 문제 확인, Dockerfile 마지막에 `USER root` 적용 |
| Docker Socket 접근 오류 | Docker Desktop Socket 권한과 Agent 사용자 그룹 관계를 확인하여 권한 조정 |
| Jenkins `sshagent` Step 인식 오류 | SSH Agent 플러그인 설치 후 Credentials 연동 확인 |
| Ansible Docker Pull 모듈 의존성 오류 | Rocky Linux에서 대상 Python의 `requests` 패키지 설치 |
| 배포 후 이전 게임 문구 노출 | 브라우저 캐시를 확인하고 강력 새로고침으로 최신 JavaScript 반영 확인 |

실제 장애 대응 과정은 Jenkins Console Output, Docker 로그, Ansible 실행 결과를 통해 확인했습니다. README의 검증 결과는 로컬 실습에서 관찰한 사례이며 상용 환경의 가용성 지표를 뜻하지 않습니다.

## 9. Repository 구조

```text
minigame-hub/
├── .dockerignore
├── .gitignore
├── Dockerfile
├── Jenkinsfile
├── README.md
├── ansible/
│   ├── deploy.yml
│   ├── inventory.ini
│   └── rollback.yml
├── infra/
│   └── jenkins-agent/
│       └── Dockerfile
├── scripts/
│   └── health_check.py
└── web/
    ├── index.html
    ├── assets/
    ├── data/
    │   ├── games.json
    │   └── release.example.json
    └── games/
        └── dodge/
            ├── index.html
            ├── game.js
            ├── game-config.json
            └── style.css
```

> `web/data/release.json`은 Jenkins가 빌드할 때 생성하며 `.gitignore`에 의해 소스 저장소에 포함되지 않습니다.

## 10. 로컬 실행 및 재현

### 웹서비스 단독 실행

Windows에서 Docker Desktop이 실행 중인 상태로 프로젝트 루트에서 다음을 수행합니다.

```bash
docker build -t minigame-hub:local .
docker run -d --name minigame-local -p 8084:80 minigame-hub:local
```

- 브라우저: `http://localhost:8084`
- Dodge 게임 설정: `http://localhost:8084/games/dodge/game-config.json`
- 컨테이너 정리: `docker rm -f minigame-local`

**주의:** 로컬 `docker build`에서는 Jenkins의 Release Metadata Stage를 실행하지 않으므로 `/data/release.json`이 없을 수 있습니다. 전체 Health Check는 `release.json`이 포함된 CI/CD 배포 이미지에서 검사합니다.

### Jenkins 기반 전체 CI/CD 재현 조건

1. Jenkins Controller와 `minigame-ci` 라벨의 SSH Agent를 연결합니다.
2. Agent에 Git·Python·Docker CLI·Ansible·OpenSSH 및 `community.docker` Collection을 준비합니다. 실제 Agent 이미지 정의는 [`infra/jenkins-agent/Dockerfile`](infra/jenkins-agent/Dockerfile)을 참조합니다.
3. Agent에서 Docker Engine에 접근할 수 있도록 Docker Socket 접근 권한을 별도로 구성합니다.
4. Jenkins Multibranch Pipeline에 GitHub 레포지토리를 등록하고 PR 탐색을 활성화합니다.
5. Jenkins Credentials `github-credentials`, `dockerhub-credentials`, `minigame-deploy-ssh`를 각 목적에 맞게 등록합니다. **실제 비밀키·토큰은 레포지토리에 커밋하지 않습니다.**
6. Rocky Linux VM에 Docker Engine과 SSH 접속, Ansible 대상 Python 의존성을 준비하고 `ansible/inventory.ini`의 주소를 환경에 맞게 수정합니다.
7. Feature Branch에서 CI를 검증한 후 `main`에 병합하면 게시·배포·검증 Stage가 실행됩니다.

이 레포지토리는 **Jenkinsfile, Dockerfile, Agent 이미지 정의, Ansible Playbook, Python 스크립트 등 자동화의 핵심 구성**을 포함합니다. Jenkins 서버 자체의 UI 설정·Credentials·VM 설치 및 Docker Socket 바인드 설정은 이 레포지토리만으로 자동 복원되지 않으며 별도 환경 구성이 필요합니다.

## 11. 추가 개선 과제

- 배포 이미지 Digest 기반 검증 및 버전 보존 정책 강화
- Nginx 정적 자산 캐시 정책 정리
- 이미지 교체 중 중단을 최소화하는 Blue/Green 방식 검토
- Prometheus·Grafana를 통한 서비스 가용성 및 리소스 모니터링
- Jenkins의 별도 Verify 실패까지 포함하는 Rollback 동작 확장

---

**Repository:** [deldu1337/minigame-hub](https://github.com/deldu1337/minigame-hub)  
**Docker Hub:** [deldu1337/minigame-hub](https://hub.docker.com/r/deldu1337/minigame-hub)
