// Pruebas de la API (SQAP, Sección 7).
//  - unit: *.spec.ts junto al código; no necesitan base de datos (pre-push y `npm test`).
//  - e2e:  test/*.e2e-spec.ts contra PostgreSQL real (DATABASE_URL).
// `npm run test:cov` ejecuta ambos proyectos y exige la cobertura de M06 sobre el resultado combinado.
import type { Config } from 'jest';

const comun = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '.',
  moduleFileExtensions: ['ts', 'js', 'json'],
};

const MODULO_CRITICO = { lines: 90, branches: 90, functions: 90, statements: 90 };

const config: Config = {
  projects: [
    {
      ...comun,
      displayName: 'unit',
      testMatch: ['<rootDir>/src/**/*.spec.ts'],
      setupFiles: ['<rootDir>/test/env.ts'],
    },
    {
      ...comun,
      displayName: 'e2e',
      testMatch: ['<rootDir>/test/**/*.e2e-spec.ts'],
      globalSetup: '<rootDir>/test/global-setup.ts',
      setupFiles: ['<rootDir>/test/env.ts'],
    },
  ],
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.module.ts',
    '!src/main.ts',
    '!src/**/*.spec.ts',
    '!src/**/*.dto.ts',
    '!src/database/migrations/**',
    '!src/database/seed.ts',
    '!src/database/data-source.ts',
    '!src/database/reiniciar.ts',
  ],
  // Las suites e2e comparten una sola base de datos: se ejecutan de a una.
  maxWorkers: 1,
  // json-summary: coverage/coverage-summary.json, que Jenkins archiva con el informe de cobertura.
  coverageReporters: ['lcov', 'text-summary', 'cobertura', 'json-summary'],
  // M06 (SQAP, Sección 5): líneas, ramas, funciones y sentencias ≥ 90 % en cada módulo crítico, y ramas ≥ 90 % en
  // toda la API (auditoría AUD-CALISFACU-2026-001, NC-02). Si alguna baja, `test:cov` termina con error y el build
  // de Jenkins se detiene. El 80 % en código nuevo (M05) lo exige el Quality Gate de SonarQube Cloud.
  coverageThreshold: {
    global: { branches: 90 },
    './src/modules/notas/': MODULO_CRITICO,
    './src/modules/calculo/': MODULO_CRITICO,
    './src/modules/auditoria/': MODULO_CRITICO,
    './src/modules/auth/': MODULO_CRITICO,
    './src/modules/familias/': MODULO_CRITICO,
  },
  reporters: [
    'default',
    ['jest-junit', { outputDirectory: 'reports', outputName: 'junit-api.xml' }],
  ],
};

export default config;
