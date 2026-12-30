import { describe, expect, test, vi } from 'vitest';
import { importManageBac, LINK_HELP } from '@/lib/setup-steps';

const LINK = 'webcal://school.managebac.com/calendar/abc.ics?token=Xy';

describe('connecting ManageBac in one tap', () => {
  test('fixes the link, connects, imports and counts', async () => {
    const connect = vi.fn().mockResolvedValue({ ok: true });
    const sync = vi.fn().mockResolvedValue({ ok: true, imported: 12, updated: 2 });
    expect(await importManageBac(`  ${LINK} `, { connect, sync })).toEqual({ ok: true, imported: 14, pending: false });
    expect(connect).toHaveBeenCalledWith('https://school.managebac.com/calendar/abc.ics?token=Xy');
  });

  test('a wrong paste never reaches the server', async () => {
    const connect = vi.fn();
    const sync = vi.fn();
    for (const bad of ['', 'hello', 'http://x.managebac.com/a']) {
      expect(await importManageBac(bad, { connect, sync })).toEqual({ ok: false, error: LINK_HELP });
    }
    expect(connect).not.toHaveBeenCalled();
  });

  test('shows the server’s own reason when connecting fails', async () => {
    const connect = vi.fn().mockResolvedValue({ ok: false, error: 'This link is not from ManageBac.' });
    const sync = vi.fn();
    expect(await importManageBac(LINK, { connect, sync })).toEqual({ ok: false, error: 'This link is not from ManageBac.' });
    expect(sync).not.toHaveBeenCalled();
  });

  test('connected but the first import failed: still connected, deadlines come later', async () => {
    const connect = vi.fn().mockResolvedValue({ ok: true });
    const sync = vi.fn().mockResolvedValue({ ok: false, error: 'busy' });
    expect(await importManageBac(LINK, { connect, sync })).toEqual({ ok: true, imported: 0, pending: true });
  });
});
