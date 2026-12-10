pipeline {
    agent {
        label 'minigame-ci'
    }

    options {
        skipDefaultCheckout(true)
        disableConcurrentBuilds()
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
                sh 'test -f scripts/update_gitops.sh'
                sh 'test -f scripts/verify_gitops.sh'
                sh 'bash -n scripts/update_gitops.sh'
                sh 'bash -n scripts/verify_gitops.sh'
            }
        }

        stage('Release Metadata') {
            steps {
                sh '''
                    mkdir -p web/data

                    printf '{"commit":"%s","build":"%s","built_at":"%s"}\\n'\
                        "$(git rev-parse HEAD)"\
                        "$BUILD_NUMBER"\
                        "$(date -u +%Y-%m-%dT%H:%M:%SZ)"\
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
            when { branch 'main' }
            steps {
                withCredentials([
                    usernamePassword(
                        credentialsId: 'dockerhub-credentials',
                        usernameVariable: 'DOCKER_USER',
                        passwordVariable: 'DOCKER_TOKEN'
                    )
                ]) {
                    sh '''
                        set +x
                        echo "$DOCKER_TOKEN" | docker login\
                            -u "$DOCKER_USER" --password-stdin
                        docker push "$IMAGE:$IMAGE_TAG"
                    '''
                }
            }
        }

        stage('Deploy Docker') {
            when { branch 'main' }
            steps {
                withCredentials([
                    string(
                        credentialsId: 'minigame-vm-ip',
                        variable: 'VM_IP'
                    )
                ]) {
                    sshagent(credentials: ['minigame-deploy-ssh']) {
                        sh '''
                            set +x
                            set -eu

                            printf '[minigame]\\nminigame-vm ansible_host=%s ansible_user=jung ansible_python_interpreter=/usr/bin/python3\\n' \
                                "$VM_IP" > ansible/inventory.ini

                            ansible-playbook \
                                -i ansible/inventory.ini \
                                ansible/deploy.yml \
                                -e "image_tag=$IMAGE_TAG"
                        '''
                    }
                }
            }
        }

        stage('Verify Docker') {
            when { branch 'main' }
            steps {
                withCredentials([
                    string(
                        credentialsId: 'minigame-vm-ip',
                        variable: 'VM_IP'
                    )
                ]) {
                    sh '''
                        set +x
                        python3 scripts/health_check.py \
                            "http://${VM_IP}:8083"
                    '''
                }
            }
        }

        stage('Update GitOps') {
            when { branch 'main' }
            steps {
                withCredentials([
                    usernamePassword(
                        credentialsId: 'gitops-write-token',
                        usernameVariable: 'GITOPS_USERNAME',
                        passwordVariable: 'GITOPS_TOKEN'
                    )
                ]) {
                    sh '''
                        set +x
                        bash scripts/update_gitops.sh "$IMAGE_TAG"
                    '''
                }
            }
        }

        stage('Verify Kubernetes') {
            when { branch 'main' }
            steps {
                timeout(time: 15, unit: 'MINUTES') {
                    withCredentials([
                        string(
                            credentialsId: 'minigame-vm-ip',
                            variable: 'VM_IP'
                        )
                    ]) {
                        sshagent(credentials: ['minigame-deploy-ssh']) {
                            sh '''
                                set +x
                                set -eu

                                ssh -o BatchMode=yes "jung@${VM_IP}" \
                                    "bash -s -- '$IMAGE_TAG'" \
                                    < scripts/verify_gitops.sh
                            '''
                        }
                    }
                }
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