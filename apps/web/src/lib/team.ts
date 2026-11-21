export type TeamRole = 'OWNER' | 'CO_ORGANISER' | 'SUPERVISOR';
export type TeamMemberRole = Exclude<TeamRole, 'OWNER'>;

export interface TeamAccess {
  role: TeamRole;
  canManage: boolean;
  canInviteCoOrganiser: boolean;
  canInviteSupervisor: boolean;
}
export interface TeamMember {
  id: string;
  role: TeamMemberRole;
  status: 'PENDING' | 'ACTIVE' | 'REVOKED';
  displayName: string;
  email: string;
  needsSetup: boolean;
  emailStatus: string | null;
  invitedAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
}
export interface TeamInvitation {
  id: string;
  email: string;
  role: TeamMemberRole;
  status: 'PENDING';
  emailStatus: 'QUEUED';
  previewInvitationUrl?: string;
}
export interface TeamRosterParty {
  id: string;
  label: string;
  status: 'PENDING' | 'ATTENDING' | 'DECLINED';
  invitedNames: string[];
  acceptedNames: string[];
}
export const teamRoleLabel = (role: TeamRole) =>
  role === 'CO_ORGANISER' ? 'Co-organiser' :
    role === 'SUPERVISOR' ? 'Supervisor' : 'Organiser';
