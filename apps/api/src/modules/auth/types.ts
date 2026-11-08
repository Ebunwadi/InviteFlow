export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
}

export interface AuthenticatedRequest {
  user: PublicUser;
}
