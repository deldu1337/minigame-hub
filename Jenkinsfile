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
            }
        }

        stage('Validate') {
            steps {
                sh 'test -f web/index.html'
                sh 'python3 -m json.tool web/data/games.json > /dev/null'
                sh 'python3 -m json.tool web/games/dodge/game-config.json > /dev/null'
            }
        }

        stage('Build') {
            steps {
                sh 'docker build -t $IMAGE:$BUILD_NUMBER .'
            }
        }

        stage('Smoke Test') {
            steps {
                sh 'docker run --rm $IMAGE:$BUILD_NUMBER nginx -t'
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

                        docker push "$IMAGE:$BUILD_NUMBER"
                    '''
                }
            }
        }
    }

    post {
        success {
            echo 'CI Pipeline Success!'
        }

        failure {
            echo 'CI Pipeline Failed!'
        }
    }
}