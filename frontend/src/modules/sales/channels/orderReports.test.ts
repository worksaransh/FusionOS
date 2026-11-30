import { describe, expect, it } from 'vitest';
import { ORDER_FORMATS, detectColumns, normalizeChannelName, parseAmount, parseOrderDate } from './orderReports';

const fmt = (id: string) => ORDER_FORMATS.find((f) => f.id === id)!;

describe('order report columns', () => {
  it('detects Amazon flat-file headings', () => {
    const h = ['amazon-order-id', 'merchant-order-id', 'purchase-date', 'order-status', 'sku', 'quantity-purchased', 'item-price', 'buyer-name', 'ship-state'];
    const c = detectColumns(fmt('Amazon'), h);
    expect(h[c.orderId!]).toBe('amazon-order-id');
    expect(h[c.quantity!]).toBe('quantity-purchased');
    expect(h[c.price!]).toBe('item-price');
    expect(h[c.state!]).toBe('ship-state');
  });
  it('detects Shopify line-item headings', () => {
    const h = ['Name', 'Email', 'Financial Status', 'Created at', 'Lineitem quantity', 'Lineitem name', 'Lineitem price', 'Lineitem sku', 'Shipping Name', 'Shipping Province Name'];
    const c = detectColumns(fmt('Shopify'), h);
    expect(h[c.orderId!]).toBe('Name');
    expect(h[c.sku!]).toBe('Lineitem sku');
    expect(h[c.buyer!]).toBe('Shipping Name');
  });
  it('detects the Unicommerce channel column', () => {
    const h = ['Sale Order Code', 'Display Order Code', 'Channel Name', 'Item SKU Code', 'Selling Price', 'Order Date as dd/mm/yyyy hh:MM:ss'];
    const c = detectColumns(fmt('Unicommerce'), h);
    expect(h[c.orderId!]).toBe('Display Order Code');
    expect(h[c.channel!]).toBe('Channel Name');
    expect(h[c.orderDate!]).toBe('Order Date as dd/mm/yyyy hh:MM:ss');
  });
});

describe('values', () => {
  it('parses marketplace dates as IST where no zone is given', () => {
    expect(parseOrderDate('28/11/2026 10:15:00')).toBe('2026-11-28T04:45:00.000Z');
    expect(parseOrderDate('2026-11-28 10:15:00 +0530')).toBe('2026-11-28T04:45:00.000Z');
    expect(parseOrderDate('2026-11-28T04:45:00Z')).toBe('2026-11-28T04:45:00.000Z');
    expect(parseOrderDate('')).toBeNull();
  });
  it('maps Unicommerce channel names', () => {
    expect(normalizeChannelName('AMAZON_IN_API', 'X')).toBe('Amazon');
    expect(normalizeChannelName('FLIPKART_SMART', 'X')).toBe('Flipkart');
    expect(normalizeChannelName('', 'Custom')).toBe('Custom');
  });
  it('parses amounts', () => {
    expect(parseAmount('₹1,299.00')).toBe(1299);
    expect(parseAmount('')).toBeNull();
  });
});
