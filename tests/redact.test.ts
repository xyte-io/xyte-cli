import { describe, expect, it } from 'vitest';

import { redactSensitiveData, redactSensitiveText } from '../src/utils/redact';

describe('redaction utility', () => {
  it('redacts inline sensitive values in free text', () => {
    const message = 'request failed: api_key=abc123 authorization: Bearer token-value-1234';
    const redacted = redactSensitiveText(message);

    expect(redacted).toContain('api_key=[REDACTED]');
    expect(redacted).toContain('authorization: [REDACTED]');
    expect(redacted).not.toContain('authorization: [REDACTED] [REDACTED]');
    expect(redacted).not.toContain('abc123');
    expect(redacted).not.toContain('token-value-1234');
  });

  it('redacts nested object values by field name and url query params', () => {
    const payload = {
      keep: 'ok',
      apiKey: 'secret-key',
      nested: {
        authorization: 'Bearer top-secret-token',
        url: 'https://api.xyte.io/devices?token=abc123&page=1'
      },
      items: [{ token: 'abc' }, { safe: 'value' }]
    };

    const redacted = redactSensitiveData(payload);

    expect(redacted.keep).toBe('ok');
    expect(redacted.apiKey).toBe('[REDACTED]');
    expect(redacted.nested.authorization).toBe('[REDACTED]');
    expect(redacted.nested.url).toContain('token=[REDACTED]');
    expect(redacted.items[0].token).toBe('[REDACTED]');
    expect(redacted.items[1].safe).toBe('value');
  });

  it('redacts Edge custom_parameters in request bodies and option fields', () => {
    const body = { proxy_id: 'p-1', custom_parameters: { 'SNMP community': 'comm-1', 'Admin password': 'two words' } };

    expect(redactSensitiveText(JSON.stringify(body))).toBe('{"proxy_id":"p-1","custom_parameters":[REDACTED]');
    expect(redactSensitiveText(JSON.stringify(JSON.stringify(body)))).not.toMatch(/comm-1|two words/);
    expect(redactSensitiveData(body)).toEqual({ proxy_id: 'p-1', custom_parameters: '[REDACTED]' });
    expect(redactSensitiveData({ customParameters: '{"SNMP community":"comm-1"}' })).toEqual({
      customParameters: '[REDACTED]'
    });
    expect(redactSensitiveData({ setJson: '{"SNMP community":"comm-1"}' })).toEqual({ setJson: '[REDACTED]' });
  });

  it.each([
    ['custom_parameters={"SNMP community":"comm-1"}', 'custom_parameters=[REDACTED]'],
    ['set_json={"SNMP community":"comm-1"}', 'set_json=[REDACTED]'],
    ['--custom-parameters={"SNMP community":"comm-1"}', '--custom-parameters=[REDACTED]'],
    ['custom_parameters = {"SNMP community":"comm-1"}', 'custom_parameters = [REDACTED]'],
    ['{custom_parameters: {"SNMP community":"comm-1"}}', '{custom_parameters: [REDACTED]'],
    [String.raw`{\\\"custom_parameters\\\":{\\\"PIN\\\":1234}}`, String.raw`{\\\"custom_parameters\\\":[REDACTED]`]
  ])('redacts Edge parameters written as %s', (input, expected) => {
    expect(redactSensitiveText(input)).toBe(expected);
  });

  it('masks everything after the first Edge parameter key, later lines included', () => {
    expect(redactSensitiveText('custom_parameters={"a":"x-1"} request_id=r-1 set_json={"b":"y-1"}')).toBe(
      'custom_parameters=[REDACTED]'
    );
    expect(redactSensitiveText('{\n  "custom_parameters": {\n    "PIN": "x-1"\n  }\n}')).toBe(
      '{\n  "custom_parameters": [REDACTED]'
    );
  });

  it.each(['{"custom_parameters":{"SNMP community":comm-1}}', '{"PIN":comm-1}'])(
    'masks the input JSON.parse quotes for %s',
    (input) => {
      let message = '';
      try {
        JSON.parse(input);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain('comm-1');
      expect(redactSensitiveText(`Row 1: field "custom_parameters" is not valid JSON (${message}).`)).toBe(
        `Row 1: field "custom_parameters" is not valid JSON (Unexpected token 'c', [REDACTED] is not valid JSON).`
      );
    }
  );

  it('keeps fields whose name only contains an Edge parameter key', () => {
    const data = { offset_json: '1', custom_parameters_schema: 'v1' };
    expect(redactSensitiveData(data)).toEqual(data);
  });

  it.each([
    'custom_parameters must be a JSON object.',
    'set_json is required.',
    'Invalid custom_parameters: unknown key(s) for model m-1.',
    'Read "custom_parameters" labels from the model.'
  ])('keeps the message %s', (message) => {
    expect(redactSensitiveText(message)).toBe(message);
  });
});
