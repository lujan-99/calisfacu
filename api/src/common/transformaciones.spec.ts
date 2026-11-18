import { plainToInstance } from 'class-transformer';
import { QueryFailedError } from 'typeorm';
import { esDuplicado, escaparLike, Mayusculas, Recortar } from './transformaciones';
import { traducirRestriccion } from './validacion';

class Dto {
  @Recortar()
  nombre: unknown;

  @Mayusculas()
  codigo: unknown;
}

describe('Transformaciones comunes', () => {
  it('debe recortar y pasar a mayúsculas solo los textos', () => {
    expect(plainToInstance(Dto, { nombre: ' Ana ', codigo: ' rude01 ' })).toEqual({
      nombre: 'Ana',
      codigo: 'RUDE01',
    });
    // Un número o un objeto llega tal cual y lo rechaza la validación del DTO, no la transformación.
    expect(plainToInstance(Dto, { nombre: 12, codigo: { a: 1 } })).toEqual({
      nombre: 12,
      codigo: { a: 1 },
    });
  });

  it('debe reconocer solo la violación de UNIQUE de PostgreSQL como duplicado', () => {
    const error = (code?: string) =>
      new QueryFailedError('INSERT', [], Object.assign(new Error('x'), { code }));
    expect(esDuplicado(error('23505'))).toBe(true);
    expect(esDuplicado(error('23503'))).toBe(false);
    expect(esDuplicado(new Error('23505'))).toBe(false);
  });

  it('debe escapar los comodines de LIKE', () => {
    expect(escaparLike('50%_a\\b')).toBe('50\\%\\_a\\\\b');
  });
});

describe('Mensajes de validación en singular y plural', () => {
  it.each([
    ['minLength', 'nombre must be longer than or equal to 1 characters', 'al menos 1 carácter'],
    ['minLength', 'nombre must be longer than or equal to 3 characters', 'al menos 3 caracteres'],
    ['maxLength', 'nombre must be shorter than or equal to 1 characters', 'como máximo 1 carácter'],
    [
      'maxLength',
      'nombre must be shorter than or equal to 80 characters',
      'como máximo 80 caracteres',
    ],
    ['arrayMinSize', 'nombre must contain at least 1 elements', 'al menos 1 elemento'],
    ['arrayMinSize', 'nombre must contain at least 2 elements', 'al menos 2 elementos'],
    ['otraRegla', 'nombre is weird', 'no es válido'],
  ])('debe traducir %s («%s»)', (regla, mensaje, esperado) => {
    expect(traducirRestriccion(regla, 'nombre', 'nombre', mensaje)).toContain(esperado);
  });
});
