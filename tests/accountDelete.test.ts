import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAccount } from '../src/store/account';

const PAT = { uid: 'u1', email: 'pat@example.test', name: 'Pat', providers: ['google.com'] };
const fake = vi.hoisted(() => ({ confirm: vi.fn(), removeAll: vi.fn(), removePicture: vi.fn(), removeRecord: vi.fn(), deleteUser: vi.fn() }));

// Firebase and the saved rockets are replaced: these tests are about the order things happen in
vi.mock('../src/store/templates', () => ({ useTemplates: { getState: () => ({ user: [] }), setState: () => {}, subscribe: () => () => {} } }));
vi.mock('../src/auth/firebase', () => ({
  watchUser: (then: (u: unknown) => void) => then({ uid: 'u1', email: 'pat@example.test', name: 'Pat', providers: ['google.com'] }),
  confirmIdentity: fake.confirm,
  rocketStore: () => ({ list: async () => [], put: async () => {}, removeAll: fake.removeAll }),
  pictureStore: () => ({ get: async () => undefined, set: async () => {}, remove: fake.removePicture }),
  recordStore: () => ({ get: async () => null, put: async () => {}, remove: fake.removeRecord }),
  deleteCurrentUser: fake.deleteUser,
}));

/** A promise answered by hand, standing in for the Google window. */
function waiting() {
  let yes!: () => void;
  let no!: (e: unknown) => void;
  const promise = new Promise<void>((a, b) => { yes = a; no = b; });
  return { promise, yes, no };
}
const state = () => useAccount.getState();

beforeEach(async () => {
  state().open();
  await vi.waitFor(() => expect(state().user).toBeTruthy());
  useAccount.setState({ view: 'account', user: PAT, busy: null, error: null, notice: null });
  for (const f of Object.values(fake)) f.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { vi.useRealTimers(); });

describe('deleting an account', () => {
  it('says it is waiting until the person confirms, then deletes', async () => {
    const google = waiting();
    fake.confirm.mockReturnValue(google.promise);
    const done = state().deleteAccount();
    expect(state().busy).toBe('confirm');
    expect(fake.removeAll).not.toHaveBeenCalled();
    google.yes();
    await done;
    expect(fake.removeAll).toHaveBeenCalled();
    expect(fake.removePicture).toHaveBeenCalled();
    expect(fake.removeRecord).toHaveBeenCalled();
    expect(fake.deleteUser).toHaveBeenCalled();
    expect(state()).toMatchObject({ busy: null, view: 'signin' });
    expect(state().notice).toContain('are deleted');
  });

  it('still works while the database keeps no records of visits, but not when one could not be removed', async () => {
    fake.removeRecord.mockRejectedValue(Object.assign(new Error('no'), { code: 'permission-denied' }));
    await state().deleteAccount();
    expect(fake.deleteUser).toHaveBeenCalled();
    fake.deleteUser.mockClear();
    useAccount.setState({ view: 'account', user: PAT, busy: null, error: null, notice: null });
    fake.removeRecord.mockRejectedValue(Object.assign(new Error('no'), { code: 'unavailable' }));
    await state().deleteAccount();
    expect(fake.deleteUser).not.toHaveBeenCalled();
    expect(state().error).toBeTruthy();
  });

  it.each([
    ['pressing "Keep it"', () => state().keepAccount()],
    ['closing the window', () => state().close()],
    ['closing and reopening the window', () => { state().close(); state().open(); }],
  ])('deletes nothing after %s, even if the confirmation arrives later', async (_, stop) => {
    const google = waiting();
    fake.confirm.mockReturnValue(google.promise);
    const done = state().deleteAccount();
    stop();
    expect(state().busy).toBeNull();
    google.yes();
    await done;
    expect(fake.removeAll).not.toHaveBeenCalled();
    expect(fake.deleteUser).not.toHaveBeenCalled();
  });

  it('says so when the Google window is closed', async () => {
    fake.confirm.mockRejectedValue({ code: 'auth/popup-closed-by-user' });
    await state().deleteAccount();
    expect(state().busy).toBeNull();
    expect(state().error).toBe('Nothing was deleted. The Google window closed before you confirmed it’s you.');
    expect(fake.removeAll).not.toHaveBeenCalled();
  });

  it('gives up on a step that never answers', async () => {
    vi.useFakeTimers();
    fake.removeAll.mockReturnValue(new Promise(() => {}));
    const done = state().deleteAccount();
    await vi.advanceTimersByTimeAsync(21_000);
    await done;
    expect(state().busy).toBeNull();
    expect(state().error).toContain('didn’t finish');
    expect(fake.deleteUser).not.toHaveBeenCalled();
  });

  it('cannot be called off once the removing has started', async () => {
    const slow = waiting();
    fake.removeAll.mockReturnValue(slow.promise);
    const done = state().deleteAccount();
    await vi.waitFor(() => expect(state().busy).toBe('delete'));
    state().keepAccount();
    state().close();
    expect(state().busy).toBe('delete');
    slow.yes();
    await done;
    expect(fake.deleteUser).toHaveBeenCalled();
  });
});
