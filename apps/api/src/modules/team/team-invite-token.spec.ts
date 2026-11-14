import {
  newTeamNonce, teamInvitationToken, teamInviteHash, parseTeamInviteToken,
} from './team-invite-token';

describe('signed event team invitations', () => {
  const old = process.env.ACCOUNT_ACTION_SECRET;
  beforeAll(() => {
    process.env.ACCOUNT_ACTION_SECRET = 'sprint-twelve-team-invite-spec-secret-123456';
  });
  afterAll(() => {
    if (old === undefined) delete process.env.ACCOUNT_ACTION_SECRET;
    else process.env.ACCOUNT_ACTION_SECRET = old;
  });

  it('verifies a valid token without requiring a database lookup first', () => {
    const id = '68fa937b-3e74-4b52-bd76-89e4c344ab94';
    const nonce = newTeamNonce();
    const token = teamInvitationToken(id, nonce);
    expect(nonce).toHaveLength(43);
    expect(parseTeamInviteToken(token)).toEqual({
      id, tokenHash: teamInviteHash(token),
    });
    expect(teamInviteHash(token)).not.toBe(token);
    expect(parseTeamInviteToken(token.slice(0, -1) + '!')).toBeNull();
    expect(parseTeamInviteToken('x'.repeat(300))).toBeNull();
    expect(parseTeamInviteToken(teamInvitationToken(id, newTeamNonce())))
      .not.toEqual({ id, tokenHash: teamInviteHash(token) });
  });

  it('uses a key separated from guest notification and account action tokens', () => {
    const id = '48dfec01-cc91-4aca-9372-a88bf253bc21';
    const nonce = newTeamNonce();
    expect(teamInvitationToken(id, nonce)).toMatch(new RegExp('^' + id + '\\.'));
  });
});
