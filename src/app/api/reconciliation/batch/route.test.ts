import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ auth: vi.fn(), rpc: vi.fn() }));
vi.mock('../../../../server/authenticatedTenant', () => ({ authenticatedTenant: mocks.auth }));
import { POST } from './route';

const rec1 = 'a6000000-0000-0000-0000-000000000001';
const rec2 = 'a6000000-0000-0000-0000-000000000002';
const tx1 = 'a8000000-0000-0000-0000-000000000001';
const tx2 = 'a8000000-0000-0000-0000-000000000002';

const makeReq = (body: unknown) =>
  new Request('http://localhost/api/reconciliation/batch', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('reconciliation batch endpoint', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ supabase: { rpc: mocks.rpc }, ongId: 'tenant', userId: 'user' });
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
  });

  it('rejects empty, malformed, or duplicate pairs with 400', async () => {
    expect((await POST(makeReq({ pairs: [] }))).status).toBe(400);
    expect(
      (await POST(makeReq({ pairs: [{ kind: 'donation', recordId: 'bad', transactionId: tx1 }] })))
        .status,
    ).toBe(400);
    expect(
      (
        await POST(
          makeReq({
            pairs: [
              { kind: 'donation', recordId: rec1, transactionId: tx1 },
              { kind: 'donation', recordId: rec2, transactionId: tx1 },
            ],
          }),
        )
      ).status,
    ).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('reconciles valid pairs and returns partial failure details cleanly', async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: { ok: true }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'already reconciled' } });

    const res = await POST(
      makeReq({
        pairs: [
          { kind: 'donation', recordId: rec1, transactionId: tx1 },
          { kind: 'expense', recordId: rec2, transactionId: tx2 },
        ],
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.reconciled).toHaveLength(1);
    expect(json.reconciled[0].recordId).toBe(rec1);
    expect(json.failed).toHaveLength(1);
    expect(json.failed[0].recordId).toBe(rec2);
  });

  it('returns 409 when all pairs fail', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'conflict' } });
    const res = await POST(
      makeReq({ pairs: [{ kind: 'donation', recordId: rec1, transactionId: tx1 }] }),
    );
    expect(res.status).toBe(409);
  });
});
