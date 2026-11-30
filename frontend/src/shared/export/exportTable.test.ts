import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { nodeToText, toExportCell } from './exportTable';

describe('export cell conversion', () => {
  it('turns amounts into numbers but keeps codes as text', () => {
    expect(toExportCell('2,000')).toBe(2000);
    expect(toExportCell('1,23,456.50')).toBe(123456.5);
    expect(toExportCell('₹ 450.00')).toBe(450);
    expect(toExportCell('-12.5')).toBe(-12.5);
    expect(toExportCell('000123')).toBe('000123');
    expect(toExportCell('3000006415')).toBe(3000006415);
    expect(toExportCell('PO-12')).toBe('PO-12');
    expect(toExportCell('11/30/2026')).toBe('11/30/2026');
  });
  it('reads the text of rendered cells', () => {
    expect(nodeToText(createElement('span', { className: 'badge' }, 'Approved'))).toBe('Approved');
    expect(nodeToText(['A', 1, null, createElement('b', null, 'x')])).toBe('A1x');
  });
});
