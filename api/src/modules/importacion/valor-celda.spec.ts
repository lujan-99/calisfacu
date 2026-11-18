import { valorCelda } from './importacion.service';

/** US-05: lo que trae cada celda de la plantilla según cómo la guardó Excel. */
describe('valorCelda (US-05)', () => {
  it('debe leer el resultado de una fórmula', () => {
    expect(valorCelda({ formula: 'A1+1', result: 75 })).toBe(75);
  });

  it('debe unir el texto enriquecido', () => {
    expect(valorCelda({ richText: [{ text: 'RUDE' }, { text: '01' }] })).toBe('RUDE01');
  });

  it('debe leer el texto de un hipervínculo', () => {
    expect(valorCelda({ text: 'Ana', hyperlink: 'mailto:ana@ue.test' })).toBe('Ana');
  });

  it('debe devolver tal cual los valores simples y los objetos que no conoce', () => {
    expect(valorCelda(80)).toBe(80);
    expect(valorCelda(null)).toBeNull();
    const fecha = new Date('2026-11-03');
    expect(valorCelda(fecha)).toBe(fecha);
  });
});
