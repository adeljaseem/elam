import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyBusiness, readBusiness } from '../src/lib/business-model';
import {
  supportEmailHref, supportPhoneDigits, supportPhoneLabel, supportTelephoneHref,
  supportWhatsAppHref, validSupportEmail, wholesaleChatMessage,
} from '../src/lib/support';

test('public support accepts Indian local and international phone notation', () => {
  for (const input of ['6238933779', '62389 33779', '+91 (62389) 33779', '916238933779']) {
    assert.equal(supportPhoneDigits(input), '916238933779');
    assert.equal(supportTelephoneHref(input), 'tel:+916238933779');
    assert.equal(supportPhoneLabel(input), '+91 62389 33779');
  }
  assert.equal(supportPhoneDigits('+44 20 7946 0000'), '442079460000');
});

test('contact URLs reject schemes, paths, extensions, control characters and malformed numbers', () => {
  for (const input of ['', 'javascript:alert(1)', 'https://wa.me/916238933779',
    '916238933779?text=unexpected', '+91+6238933779', '6238933779;ext=12',
    '62389\n33779', '0123456789', '+123', '1'.repeat(16)]) {
    assert.equal(supportPhoneDigits(input), null, input);
    assert.equal(supportWhatsAppHref(input), null, input);
    assert.equal(supportTelephoneHref(input), null, input);
  }
});

test('WhatsApp prefilled messages are encoded without changing the destination', () => {
  const message = wholesaleChatMessage + '\nLemon & dates? 2 × 500 g #ELAM';
  const link = new URL(supportWhatsAppHref('6238933779', message)!);
  assert.equal(link.origin, 'https://wa.me');
  assert.equal(link.pathname, '/916238933779');
  assert.equal(link.searchParams.get('text'), message);
  assert.equal([...link.searchParams].length, 1);
});

test('email contact is optional and mailto values cannot inject recipients or headers', () => {
  assert.equal(supportEmailHref(''), null);
  for (const email of ['hello@example.test?bcc=other@example.test', 'hello@example.test\r\nBcc: other@example.test', '<hello@example.test>']) {
    assert.equal(validSupportEmail(email), false);
    assert.equal(supportEmailHref(email), null);
  }
  const href = supportEmailHref('help+orders@example.test', 'Wholesale & shipping')!;
  assert.equal(href, 'mailto:help%2Borders%40example.test?subject=Wholesale%20%26%20shipping');
});

test('new business contact fields preserve configured values and remain clearable', () => {
  const business = readBusiness({
    supportPhone: ' +91 99999 00000 ',
    supportWhatsApp: ' 919999900000 ',
    supportHours: ' By appointment ',
    supportEmail: '',
  });
  assert.equal(business.supportPhone, '+91 99999 00000');
  assert.equal(business.supportWhatsApp, '919999900000');
  assert.equal(business.supportHours, 'By appointment');
  assert.equal(business.supportEmail, '');
  assert.equal(readBusiness({}).supportWhatsApp, '');
  assert.equal(readBusiness({ supportWhatsApp: '' }).supportWhatsApp, '');
  assert.equal(readBusiness({ supportHours: false }).supportHours, '');
  assert.equal(emptyBusiness.supportPhone, '');
});
