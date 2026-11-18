// Jenkinsfile — job Multibranch Pipeline "calisfacu" (ramas, pull requests y etiquetas).
// Flujo de ramas (docs/desarrollo/flujo-git.md, ADR-0008): develop (staging, en cada push) → main (producción).
pipeline {
  agent any
  options {
    timestamps()
    timeout(time: 45, unit: 'MINUTES')
    buildDiscarder(logRotator(numToKeepStr: '30'))         // Sección 12: últimos 30 builds
    disableConcurrentBuilds()
  }
  environment {
    PGHOST = 'postgres-ci'                                 // base de CI desechable
    PGUSER = 'calis'
    PGPASSWORD = 'calis'
    DB_NAME = "ci_${env.BUILD_TAG.replaceAll('[^A-Za-z0-9]', '_').toLowerCase()}"
    DATABASE_URL = "postgresql://calis:calis@postgres-ci:5432/${env.DB_NAME}"
    REDIS_URL = 'redis://redis-ci:6379'
  }
  stages {
    stage('Instalar') { steps { sh 'node -v && npm ci' } }
    stage('Lint') {                                        // M16
      steps { sh 'npx eslint . --max-warnings=0 && npx prettier --check .' }
    }
    stage('Pruebas') {
      failFast true                                        // Práctica 6: si falla API o Web, se detiene la otra (NC-05)
      parallel {
        stage('API') {                                     // M01, M06, M09, M15
          steps {
            sh 'createdb "$DB_NAME"'
            // Unitarias + e2e contra PostgreSQL (migraciones aplicadas en el globalSetup de Jest).
            // Incluye calculo.casos (M01), autorizacion (M09), auditoria (M15) y coverageThreshold (M06).
            // Práctica 7, barrera de cobertura: api/jest.config.ts exige líneas, ramas, funciones y sentencias ≥ 90 %
            // en cada módulo crítico y ramas ≥ 90 % en toda la API; si alguna baja, este comando falla y el build
            // se detiene aquí (NC-02 y NC-05 de la auditoría AUD-CALISFACU-2026-001).
            sh 'npm run -w api test:cov'
          }
          post {
            always {
              junit 'api/reports/*.xml'                    // build sano: informe publicado
              archiveArtifacts artifacts: 'api/coverage/coverage-summary.json', allowEmptyArchive: true
              sh 'dropdb --if-exists "$DB_NAME"'
            }
          }
        }
        stage('Web') {
          steps { sh 'npm run -w web test -- --run --coverage' }
          post { always { junit 'web/reports/*.xml' } }
        }
      }
    }
    stage('Dependencias') {                                // M08 y licencias (Sección 11)
      steps {
        // npm audit --audit-level=high: producción sin excepciones; el resto, solo con excepción vigente y con fecha de
        // vencimiento en scripts/excepciones-audit.json (SQAP, Sección 11).
        sh 'node scripts/auditar-dependencias.mjs'
        sh 'npx license-checker --production --excludePrivatePackages --onlyAllow "MIT;Apache-2.0;BSD-2-Clause;BSD-3-Clause;ISC;0BSD"'
      }
    }
    stage('Análisis estático') {                           // M05, M07, M08: Quality Gate "Sonar way"
      // Práctica 8 (NC-05): obligatorio en develop y en cada pull request, sin bandera para apagarlo. Sin la credencial
      // sonar-token el build falla. El repositorio es público: SonarQube Cloud analiza sus ramas y PR sin costo.
      when { anyOf { branch 'develop'; changeRequest() } }
      steps {
        withCredentials([string(credentialsId: 'sonar-token', variable: 'SONAR_TOKEN')]) {
          script {
            if (env.CHANGE_ID) {                           // pull request: Quality Gate sobre el código nuevo del PR
              sh '''sonar-scanner -Dsonar.qualitygate.wait=true \
                      -Dsonar.pullrequest.key="$CHANGE_ID" \
                      -Dsonar.pullrequest.branch="$CHANGE_BRANCH" \
                      -Dsonar.pullrequest.base="$CHANGE_TARGET"'''
            } else {
              sh 'sonar-scanner -Dsonar.qualitygate.wait=true'   // rama principal del proyecto (develop)
            }
          }
        }
      }
    }
    stage('Build') {
      steps {
        sh 'npm run -w api build && npm run -w web build'
        sh 'tar czf "calisfacu-${GIT_COMMIT}.tgz" api/dist web/dist'
        archiveArtifacts artifacts: 'calisfacu-*.tgz', fingerprint: true   // build sano: artefacto
      }
    }
    stage('Deploy staging') {
      when { branch 'develop' }                            // nunca antes de que pasen las pruebas
      steps {
        // Variables globales de Jenkins (jenkins/README.md, sección 3): sin ellas fallarían el smoke test y E2E.
        script {
          ['STAGING_API_URL', 'STAGING_WEB_URL'].each { v ->
            if (!env."${v}") { error "Falta la variable ${v} en jenkins/.env" }
          }
        }
        // API y web en Render (render.yaml, ADR-0009): cada Deploy Hook construye exactamente este commit.
        withCredentials([string(credentialsId: 'render-hook-staging', variable: 'HOOK_API'),
                         string(credentialsId: 'render-hook-web-staging', variable: 'HOOK_WEB')]) {
          sh '''
            for h in "$HOOK_API" "$HOOK_WEB"; do
              case "$h" in https://api.render.com/deploy/*) ;; *) echo "Deploy Hook sin configurar: ver jenkins/secretos/ (docs/desarrollo/despliegue.md)"; exit 1 ;; esac
            done
            curl -fsS -X POST "$HOOK_API&ref=$GIT_COMMIT"
            curl -fsS -X POST "$HOOK_WEB&ref=$GIT_COMMIT"
          '''
        }
      }
    }
    stage('Smoke test') {
      when { branch 'develop' }
      steps { sh './scripts/smoke.sh "$STAGING_API_URL" "$GIT_COMMIT"' }   // salud + commit desplegado
    }
    stage('E2E') {                                         // M02
      when { branch 'develop' }
      steps {
        // El espacio de trabajo se reutiliza: sin borrar, el informe junit-[hash].xml de un build anterior se sumaría a este.
        sh 'rm -rf e2e/reports e2e/cypress/screenshots e2e/cypress/videos'
        sh '''npx cypress run --project e2e --config baseUrl="$STAGING_WEB_URL" --env apiUrl="$STAGING_API_URL" \
              --reporter junit --reporter-options "mochaFile=reports/junit-[hash].xml"'''
      }
      post {
        always {
          junit 'e2e/reports/*.xml'
          archiveArtifacts artifacts: 'e2e/cypress/videos/**, e2e/cypress/screenshots/**', allowEmptyArchive: true
        }
      }
    }
    stage('Rendimiento') {                                 // M03, M04: solo etiquetas v*-rc.*
      when { tag pattern: 'v*-rc.*', comparator: 'GLOB' }
      environment {
        DATABASE_URL = "postgresql://calis:calis@postgres-ci:5432/${env.DB_NAME}_perf"
        NODE_ENV = 'perf'
        LIMITE_LOGIN_POR_MINUTO = '0'                       // CAL-003: los 100 usuarios de JMeter entran desde una IP
      }
      steps {
        sh 'createdb "${DB_NAME}_perf" && npm run -w api db:migrate && npm run -w api seed:perf'
        // JWT_SECRET aleatorio en cada corrida: no queda escrito en el repositorio ni se reutiliza (OWASP A05, R12).
        // set +x: Jenkins no imprime el comando, así el secreto tampoco aparece en la consola del build.
        sh '''npm run -w api build && (set +x
              JWT_SECRET="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')"
              export JWT_SECRET
              node api/dist/main.js > api.log 2>&1 & echo $! > api.pid)'''
        sh './scripts/esperar-salud.sh http://localhost:3000/api/salud'
        sh './scripts/verificar-datos-perf.sh http://localhost:3000/api'   // NC-04: sin seed:perf, la mitad sería 404
        sh '''
          jmeter -n -t perf/boletin.jmx  -Jusuarios=100 -Jduracion=600 -l perf/boletin.jtl  -e -o perf/boletin
          jmeter -n -t perf/planilla.jmx -Jusuarios=100 -Jduracion=600 -l perf/planilla.jtl -e -o perf/planilla
          jq -e ".Total.pct2ResTime <= 2000" perf/boletin/statistics.json
          jq -e ".Total.errorPct < 1"         perf/boletin/statistics.json
          jq -e ".Total.errorPct < 1"         perf/planilla/statistics.json
        '''
      }
      post {
        always {
          sh 'kill "$(cat api.pid)" || true; dropdb --if-exists "${DB_NAME}_perf"'
          archiveArtifacts artifacts: 'perf/**, api.log', allowEmptyArchive: true
        }
      }
    }
    stage('Aprobar producción') {
      when { tag pattern: 'v\\d+\\.\\d+\\.\\d+', comparator: 'REGEXP' }
      steps {
        script {
          // Independencia (SQAP, Sección 3): aprueba quien NO creó la etiqueta. Exige etiquetas anotadas
          // (git tag -a), porque solo esas guardan quién las creó. El usuario de Jenkins (lujan o galvan)
          // debe aparecer en el nombre o el correo de Git de esa persona.
          def autor = sh(script: "git for-each-ref --format='%(taggername) %(taggeremail)' refs/tags/${env.TAG_NAME}",
                         returnStdout: true).trim().toLowerCase()
          if (!autor) { error "La etiqueta ${env.TAG_NAME} no es anotada: créela con git tag -a" }
          def aprobador = input message: "¿Desplegar ${env.TAG_NAME} a producción? Aprueba quien NO creó la etiqueta (${autor}).",
                                ok: 'Aprobar', submitter: 'lujan,galvan', submitterParameter: 'APROBADOR'
          if (autor.contains(aprobador.toLowerCase())) {
            error "${aprobador} creó la etiqueta y no puede aprobar su propio despliegue"
          }
          echo "Aprobado por ${aprobador}; etiqueta creada por ${autor}"
        }
      }
    }
    stage('Deploy producción') {
      when { tag pattern: 'v\\d+\\.\\d+\\.\\d+', comparator: 'REGEXP' }
      steps {
        withCredentials([string(credentialsId: 'render-hook-prod', variable: 'HOOK_API'),
                         string(credentialsId: 'render-hook-web-prod', variable: 'HOOK_WEB')]) {
          sh 'curl -fsS -X POST "$HOOK_API&ref=$GIT_COMMIT"'
          sh 'curl -fsS -X POST "$HOOK_WEB&ref=$GIT_COMMIT"'
        }
      }
    }
  }
}
