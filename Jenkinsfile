pipeline {
    agent none

    stages {
        stage('Checkout') {
            agent any
            steps {
                checkout scm
            }
        }

        stage('Test') {
            agent {
                docker {
                    image 'node:22-bookworm'
                    reuseNode true
                }
            }
            steps {
                sh 'node --version'
                // 轻量测试，无需 pnpm install（完整 install 约 935 包，本地网络容易超时）
                sh 'node .github/issue-management/policy.test.mjs'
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
