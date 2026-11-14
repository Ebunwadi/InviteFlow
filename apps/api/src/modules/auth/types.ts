export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}

export interface AuthenticatedRequest {
  user: PublicUser;
}
