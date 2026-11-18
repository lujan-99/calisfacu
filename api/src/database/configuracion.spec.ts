import * as fs from 'node:fs';
import { cargarEnv } from './cargar-env';
import { SnakeNamingStrategy } from './naming.strategy';
import { opcionesBaseDeDatos } from './typeorm.config';

jest.mock('node:fs', () => ({
  ...jest.requireActual<typeof import('node:fs')>('node:fs'),
  existsSync: jest.fn(),
}));

/** Configuración de la base que usan la API, la CLI de migraciones, el seed y las pruebas (SQAP, Sección 5). */
describe('Configuración de la base de datos', () => {
  const entorno = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = entorno;
    jest.restoreAllMocks();
  });

  it('debe exigir DATABASE_URL', () => {
    expect(() => opcionesBaseDeDatos('')).toThrow('Falta la variable DATABASE_URL');
  });

  it('debe registrar solo los errores de SQL fuera de las pruebas y nunca sincronizar el esquema', () => {
    process.env.NODE_ENV = 'production';
    expect(opcionesBaseDeDatos('postgresql://x@h/db')).toMatchObject({
      logging: ['error'],
      synchronize: false,
    });
    process.env.NODE_ENV = 'test';
    expect(opcionesBaseDeDatos('postgresql://x@h/db')).toMatchObject({ logging: false });
  });

  it('debe nombrar en snake_case las columnas de las tablas intermedias', () => {
    const n = new SnakeNamingStrategy();
    expect(n.joinTableColumnName('solicitudEdicion', 'estudiante', 'estudianteId')).toBe(
      'solicitud_edicion_estudiante_id',
    );
    expect(n.joinTableColumnName('solicitudEdicion', 'estudianteId')).toBe(
      'solicitud_edicion_estudiante_id',
    );
  });

  it('debe cargar api/.env solo si existe', () => {
    const cargar = jest.spyOn(process, 'loadEnvFile').mockImplementation();
    jest.mocked(fs.existsSync).mockReturnValue(false);
    cargarEnv();
    expect(cargar).not.toHaveBeenCalled();
    jest.mocked(fs.existsSync).mockReturnValue(true);
    cargarEnv();
    expect(cargar).toHaveBeenCalledWith(expect.stringMatching(/api[\\/]\.env$/));
  });
});
