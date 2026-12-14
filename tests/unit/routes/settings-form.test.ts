import { describe, expect, it } from 'vite-plus/test';
import { formFromOverrides, overridesFromForm } from '../../../src/routes/settings-form';

describe('settings form', () => {
  it('maps overrides to strings', () => {
    expect(formFromOverrides({})).toEqual({ host: '', httpPort: '', wsPort: '' });
    expect(formFromOverrides({ host: 'pi', httpPort: 8080, wsPort: 9090 })).toEqual({
      host: 'pi',
      httpPort: '8080',
      wsPort: '9090',
    });
  });

  it('parses a filled form', () => {
    expect(overridesFromForm({ host: ' pi ', httpPort: '8081', wsPort: '9091' })).toEqual({
      ok: true,
      value: { host: 'pi', httpPort: 8081, wsPort: 9091 },
    });
  });

  it('omits empty fields', () => {
    expect(overridesFromForm({ host: '', httpPort: '', wsPort: '' })).toEqual({
      ok: true,
      value: {},
    });
  });

  it.each([
    [{ host: '', httpPort: 'abc', wsPort: '' }, 'httpPort'],
    [{ host: '', httpPort: '', wsPort: '70000' }, 'wsPort'],
    [{ host: '', httpPort: '0', wsPort: '' }, 'httpPort'],
    [{ host: '', httpPort: '80.5', wsPort: '' }, 'httpPort'],
  ] as const)('rejects invalid ports %j', (form, field) => {
    expect(overridesFromForm(form)).toEqual({ ok: false, field });
  });
});
