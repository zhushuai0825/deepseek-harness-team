pipeline {
    agent none

    stages {
        stage('Checkout') {
            agent any
            steps {
                checkout scm
            }
        }

        stage('Install & Test') {
            agent {
                docker {
                    image 'node:22-bookworm'
                    reuseNode true
                }
            }
            steps {
                sh 'node --version'
                sh 'corepack enable'
                sh 'corepack prepare pnpm@11.7.0 --activate'
                sh 'pnpm --version'
                // 先跑轻量测试，熟悉流程；完整 test 较慢可后续再加
                sh 'pnpm install --frozen-lockfile'
                sh 'pnpm run test:issue-management'
            }
        }
    }

    post {
        success {
            echo '✅ 构建成功！'
        }
        failure {
            echo '❌ 构建失败，查看 Console Output'
        }
    }
}
