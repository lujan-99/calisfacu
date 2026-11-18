import { Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import type { DataSource } from 'typeorm';
import { Rol } from '../../database/entities';
import type { AccesoNotasService } from '../notas/acceso.service';
import type { BoletinService } from './boletin.service';
import { ColaBoletinesService, prefijoCola } from './cola-boletines.service';

// Redis y BullMQ falsos: estas pruebas no necesitan un Redis real (el flujo completo está en boletin.e2e-spec.ts).
const redisCreado: { url?: string; conexion?: EventEmitter } = {};
jest.mock('ioredis', () => {
  const { EventEmitter: Emisor } = jest.requireActual<typeof import('node:events')>('node:events');
  return jest.fn().mockImplementation((url: string) => {
    const r = Object.assign(new Emisor(), { getBuffer: jest.fn(), disconnect: jest.fn() });
    redisCreado.url = url;
    redisCreado.conexion = r;
    return r;
  });
});
const opcionesCola: { prefix?: string }[] = [];
jest.mock('bullmq', () => ({
  Queue: jest.fn().mockImplementation((_n: string, o: { prefix?: string }) => {
    opcionesCola.push(o);
    return { getJob: jest.fn(), close: jest.fn() };
  }),
  Worker: jest.fn().mockImplementation((_n: string, _f: unknown, o: { prefix?: string }) => {
    opcionesCola.push(o);
    return { on: jest.fn(), close: jest.fn() };
  }),
}));

const secretaria = { id: 7, rol: Rol.SECRETARIA };

function trabajo(estado: string, progress: unknown, usuarioId = secretaria.id) {
  return {
    id: '15',
    progress,
    getState: () => Promise.resolve(estado),
    data: {
      cursoId: 1,
      cursoNombre: 'Primaria 6.º «C»',
      usuario: { id: usuarioId, rol: Rol.SECRETARIA },
      estudianteIds: [1, 2, 3, 4],
    },
  };
}

function servicio() {
  const s = new ColaBoletinesService(
    {} as BoletinService,
    {} as AccesoNotasService,
    {} as DataSource,
  );
  s.onModuleInit();
  const interno = s as unknown as {
    cola: { getJob: jest.Mock };
    redis: { getBuffer: jest.Mock };
  };
  return { s, cola: interno.cola, redis: interno.redis };
}

describe('prefijoCola (NC-01 de la auditoría)', () => {
  it('debe usar una cola distinta por base de datos', () => {
    expect(
      prefijoCola({ DATABASE_URL: 'postgresql://calis:calis@localhost:55432/calis_test' }),
    ).toBe('bull-calis_test');
    expect(prefijoCola({ DATABASE_URL: 'postgresql://calis:calis@localhost:55432/calis' })).toBe(
      'bull-calis',
    );
  });

  it('debe respetar COLA_PREFIJO si se define', () => {
    expect(prefijoCola({ COLA_PREFIJO: ' staging ', DATABASE_URL: 'postgresql://x@h/db' })).toBe(
      'staging',
    );
  });

  it('debe limpiar los caracteres que no sirven en una clave', () => {
    expect(prefijoCola({ DATABASE_URL: 'postgresql://x@h/ci%20calis.1' })).toBe('bull-ci_calis_1');
  });

  it('debe volver al prefijo de BullMQ si no hay base o la URL no es válida', () => {
    expect(prefijoCola({})).toBe('bull');
    expect(prefijoCola({ DATABASE_URL: 'no es una url' })).toBe('bull');
    expect(prefijoCola({ DATABASE_URL: 'postgresql://x@h/' })).toBe('bull');
  });
});

describe('ColaBoletinesService', () => {
  const url = process.env.REDIS_URL;
  afterEach(() => {
    process.env.REDIS_URL = url;
  });

  it('debe crear la cola y el worker con el prefijo de su base', () => {
    opcionesCola.length = 0;
    servicio();
    expect(opcionesCola.map((o) => o.prefix)).toEqual([prefijoCola(), prefijoCola()]);
  });

  it('debe usar el Redis local si no hay REDIS_URL', () => {
    delete process.env.REDIS_URL;
    servicio();
    expect(redisCreado.url).toBe('redis://localhost:6379');
  });

  it('debe avisar una sola vez que se perdió Redis y volver a avisar tras reconectar', () => {
    servicio();
    const errores = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const r = redisCreado.conexion!;
    r.emit('error', new Error('ECONNREFUSED'));
    r.emit('error', new Error('ECONNREFUSED'));
    expect(errores).toHaveBeenCalledTimes(1);
    r.emit('ready');
    r.emit('error', new Error('ECONNREFUSED'));
    expect(errores).toHaveBeenCalledTimes(2);
    errores.mockRestore();
  });

  it.each([
    ['waiting', 'ENCOLADO', 45, undefined],
    ['delayed', 'ENCOLADO', 45, undefined],
    ['active', 'PROCESANDO', 45, undefined],
    [
      'completed',
      'COMPLETADO',
      100,
      'Los 4 boletines de Primaria 6.º «C» están listos para descargar.',
    ],
    ['failed', 'FALLIDO', 45, 'No se pudieron generar los boletines. Intente nuevamente.'],
  ])('debe traducir el estado %s de BullMQ a %s', async (bull, estado, progreso, mensaje) => {
    const { s, cola } = servicio();
    cola.getJob.mockResolvedValue(trabajo(bull, 45));
    const r = await s.estado('15', secretaria);
    expect(r).toMatchObject({ jobId: '15', estado, progreso, total: 4 });
    expect((r as { mensaje?: string }).mensaje).toBe(mensaje);
  });

  it('debe informar progreso 0 si BullMQ todavía no lo reportó como número', async () => {
    const { s, cola } = servicio();
    cola.getJob.mockResolvedValue(trabajo('active', { paso: 1 }));
    expect(await s.estado('15', secretaria)).toMatchObject({ estado: 'PROCESANDO', progreso: 0 });
  });

  it('debe responder 404 si el trabajo no existe o es de otro usuario', async () => {
    const { s, cola } = servicio();
    cola.getJob.mockResolvedValue(undefined);
    await expect(s.estado('99', secretaria)).rejects.toBeInstanceOf(NotFoundException);
    cola.getJob.mockResolvedValue(trabajo('completed', 100, 99));
    await expect(s.pdf('15', secretaria)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('debe responder 404 si el PDF todavía no está o ya venció, y nombrarlo por el curso si está', async () => {
    const { s, cola, redis } = servicio();
    cola.getJob.mockResolvedValue(trabajo('completed', 100));
    redis.getBuffer.mockResolvedValue(null);
    await expect(s.pdf('15', secretaria)).rejects.toThrow('todavía no están listos');
    redis.getBuffer.mockResolvedValue(Buffer.from('%PDF'));
    expect(await s.pdf('15', secretaria)).toEqual({
      datos: Buffer.from('%PDF'),
      nombre: 'Boletines_Primaria_6_C_.pdf',
    });
    expect(redis.getBuffer).toHaveBeenCalledWith(`${prefijoCola()}:boletines:pdf:15`);
  });
});
