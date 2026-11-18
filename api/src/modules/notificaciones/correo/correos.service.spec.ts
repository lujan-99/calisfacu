import type { DataSource } from 'typeorm';
import { CorreosService, urlWeb } from './correos.service';

/** T-061: dirección de los enlaces y revisión periódica de la bandeja de salida. */
describe('CorreosService (T-061)', () => {
  const intervalo = process.env.CORREO_INTERVALO_MS;
  afterEach(() => {
    process.env.CORREO_INTERVALO_MS = intervalo;
    jest.useRealTimers();
  });

  it('debe tomar la dirección de la web de WEB_URL, del primer origen de CORS o la local', () => {
    expect(urlWeb({ WEB_URL: 'https://web.test/' })).toBe('https://web.test');
    expect(urlWeb({ CORS_ORIGINS: 'https://a.test,https://b.test' })).toBe('https://a.test');
    expect(urlWeb({})).toBe('http://localhost:5173');
  });

  it('debe revisar los pendientes cada CORREO_INTERVALO_MS y dejar de hacerlo al cerrar', async () => {
    jest.useFakeTimers();
    process.env.CORREO_INTERVALO_MS = '1000';
    const s = new CorreosService({} as DataSource);
    const enviar = jest.spyOn(s, 'enviarPendientes').mockResolvedValue();
    s.onModuleInit();
    jest.advanceTimersByTime(2500);
    expect(enviar).toHaveBeenCalledTimes(2);
    await s.onModuleDestroy();
    jest.advanceTimersByTime(5000);
    expect(enviar).toHaveBeenCalledTimes(2);
  });

  it('debe revisar cada 30 segundos si no se indica CORREO_INTERVALO_MS', async () => {
    jest.useFakeTimers();
    delete process.env.CORREO_INTERVALO_MS;
    const s = new CorreosService({} as DataSource);
    const enviar = jest.spyOn(s, 'enviarPendientes').mockResolvedValue();
    s.onModuleInit();
    jest.advanceTimersByTime(29_999);
    expect(enviar).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(enviar).toHaveBeenCalledTimes(1);
    await s.onModuleDestroy();
  });

  it('no debe programar revisiones con CORREO_INTERVALO_MS=0', async () => {
    process.env.CORREO_INTERVALO_MS = '0';
    const s = new CorreosService({} as DataSource);
    s.onModuleInit();
    expect((s as unknown as { temporizador?: unknown }).temporizador).toBeUndefined();
    await s.onModuleDestroy();
  });
});
