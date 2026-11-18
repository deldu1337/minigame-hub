pipeline {
    agent {
        label 'minigame-ci'
    }

    options {
        skipDefaultCheckout(true)
    }

    environment {
        IMAGE = 'deldu1337/minigame-hub'
        DEPLOY_HOST = 'jung@192.168.128.129'
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm

                script {
                    env.IMAGE_TAG = sh(
                        script: 'git rev-parse --short=12 HEAD',
                        returnStdout: true
                    ).trim()
                }
            }
        }

        stage('Validate') {
            steps {
                sh 'test -f web/index.html'
                sh 'python3 -m json.tool web/data/games.json > /dev/null'
                sh 'python3 -m json.tool web/games/dodge/game-config.json > /dev/null'

                // Kubernetes 매니페스트 및 스크립트 확인
                sh 'test -f k8s/namespace.yaml'
                sh 'test -f k8s/deployment.yaml'
                sh 'test -f k8s/service.yaml'
                sh 'test -f scripts/deploy_k8s.sh'
                sh 'bash -n scripts/deploy_k8s.sh'
                sh 'grep -q "__IMAGE_TAG__" k8s/deployment.yaml'
            }
        }

        stage('Release Metadata') {
            steps {
                sh '''
                    mkdir -p web/data

                    printf '{"commit":"%s","build":"%s","built_at":"%s"}\\n' \
                        "$(git rev-parse HEAD)" \
                        "$BUILD_NUMBER" \
                        "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
                        > web/data/release.json

                    cat web/data/release.json
                '''
            }
        }

        stage('Build') {
            steps {
                sh 'docker build -t $IMAGE:$IMAGE_TAG .'
            }
        }

        stage('Smoke Test') {
            steps {
                sh 'docker run --rm $IMAGE:$IMAGE_TAG nginx -t'
            }
        }

        stage('Publish') {
            when {
                branch 'main'
            }

            steps {
                withCredentials([
                    usernamePassword(
                        credentialsId: 'dockerhub-credentials',
                        usernameVariable: 'DOCKER_USER',
                        passwordVariable: 'DOCKER_TOKEN'
                    )
                ]) {
                    sh '''
                        echo "$DOCKER_TOKEN" | docker login \
                            -u "$DOCKER_USER" --password-stdin

                        docker push "$IMAGE:$IMAGE_TAG"
                    '''
                }
            }
        }

        stage('Deploy Docker') {
            when {
                branch 'main'
            }

            steps {
                sshagent(credentials: ['minigame-deploy-ssh']) {
                    sh '''
                        set -eu

                        ansible-playbook \
                            -i ansible/inventory.ini \
                            ansible/deploy.yml \
                            -e "image_tag=$IMAGE_TAG"
                    '''
                }
            }
        }

        stage('Verify Docker') {
            when {
                branch 'main'
            }

            steps {
                sh '''
                    python3 scripts/health_check.py \
                        http://192.168.128.129:8083
                '''
            }
        }

        stage('Deploy Kubernetes') {
            when {
                branch 'main'
            }

            steps {
                sshagent(credentials: ['minigame-deploy-ssh']) {
                    sh '''
                        set -eu

                        # VM의 Kubernetes 작업 디렉터리 준비
                        ssh -o BatchMode=yes "$DEPLOY_HOST" \
                            'mkdir -p ~/minigame-phase2/k8s'

                        # Kubernetes 매니페스트 전송
                        scp -o BatchMode=yes \
                            k8s/*.yaml \
                            "$DEPLOY_HOST:~/minigame-phase2/k8s/"

                        # 원격 VM에서 kubectl 배포 실행
                        ssh -o BatchMode=yes "$DEPLOY_HOST" \
                            "bash -s -- '$IMAGE_TAG'" \
                            < scripts/deploy_k8s.sh
                    '''
                }
            }
        }

        stage('Verify Kubernetes') {
            when {
                branch 'main'
            }

            steps {
                sh '''
                    python3 scripts/health_check.py \
                        http://192.168.128.129:8084
                '''
            }
        }
    }

    post {
        success {
            echo 'CI/CD Pipeline Success!'
        }

        failure {
            echo 'CI/CD Pipeline Failed!'
        }
    }
}