pipeline {
    agent {
        label 'minigame-ci'
    }

    options {
        skipDefaultCheckout(true)
    }

    environment {
        IMAGE = 'deldu1337/minigame-hub'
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

        stage('Health Check Test') {
            when {
                branch 'feature/ops-automation'
            }

            steps {
                sh '''
                    set -eu

                    python3 -m http.server 18083 \
                        --bind 127.0.0.1 \
                        --directory web \
                        > /tmp/minigame-health-test.log 2>&1 &

                    SERVER_PID=$!
                    trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT

                    sleep 2

                    python3 scripts/health_check.py \
                        http://127.0.0.1:18083

                    if python3 scripts/health_check.py \
                        http://127.0.0.1:18084; then
                        echo "Unexpected health check success"
                        exit 1
                    fi

                    echo "Health Check tests passed"
                '''
            }
        }

        stage('Ansible Syntax Test') {
            when {
                branch 'feature/ops-automation'
            }

            steps {
                sh '''
                    ansible-playbook --syntax-check \
                        -i ansible/inventory.ini \
                        ansible/deploy.yml

                    ansible-playbook --syntax-check \
                        -i ansible/inventory.ini \
                        ansible/rollback.yml
                '''
            }
        }

        stage('Ansible Rollback Test') {
            when {
                branch 'feature/ops-automation'
            }

            steps {
                sshagent(credentials: ['minigame-deploy-ssh']) {
                    sh '''
                        ansible-playbook \
                            -i ansible/inventory.ini \
                            ansible/deploy.yml \
                            -e "image_tag=rollback-test"
                    '''
                }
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

        stage('Deploy') {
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

        stage('Verify') {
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