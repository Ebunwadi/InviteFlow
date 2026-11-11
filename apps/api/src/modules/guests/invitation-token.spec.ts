import {
  createInvitationCredential, invitationIdFromToken, invitationToken,
  verifyInvitationToken,
} from './invitation-token';

describe('private invitation credentials', () => {
  const previous = process.env.INVITATION_LINK_SECRET;
  beforeAll(() => { process.env.INVITATION_LINK_SECRET = 'test-only-strong-invitation-signing-secret-not-for-production'; });
  afterAll(() => {
    if (previous === undefined) delete process.env.INVITATION_LINK_SECRET;
    else process.env.INVITATION_LINK_SECRET = previous;
  });

  it('reconstructs a private URL token without storing the plaintext token', () => {
    const issued = createInvitationCredential();
    expect(invitationIdFromToken(issued.token)).toBe(issued.id);
    expect(invitationToken(issued.id, issued.nonce)).toBe(issued.token);
    expect(verifyInvitationToken(issued.token, issued.id, issued.nonce, issued.tokenHash)).toBe(true);
  });

  it('rejects rotation, modified tokens, and mismatched token hashes', () => {
    const issued = createInvitationCredential();
    const rotated = createInvitationCredential(issued.id);
    expect(verifyInvitationToken(issued.token, issued.id, rotated.nonce, issued.tokenHash)).toBe(false);
    expect(verifyInvitationToken(issued.token, issued.id, issued.nonce, rotated.tokenHash)).toBe(false);
    expect(verifyInvitationToken(issued.token + 'x', issued.id, issued.nonce, issued.tokenHash)).toBe(false);
  });

  it('requires a configured strong signing secret', () => {
    process.env.INVITATION_LINK_SECRET = 'weak';
    expect(() => createInvitationCredential()).toThrow(/INVITATION_LINK_SECRET/);
    process.env.INVITATION_LINK_SECRET = 'test-only-strong-invitation-signing-secret-not-for-production';
  });
});
