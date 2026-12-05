import type { EventDetail, EventSession } from '@/lib/events';

/** Server persists only these structured fields, never executable HTML/CSS. */
export type TemplateKey = 'botanical' | 'modern' | 'evening';
export type FreeformBlock = {
  id: string;
  type: 'HEADING' | 'TEXT' | 'DATE' | 'VENUE' | 'IMAGE' | 'ORNAMENT';
  content: string;
  x: number; y: number; w: number; h: number;
  fontSize: number;
  font: 'serif' | 'sans';
  align: 'left' | 'center' | 'right';
  color: string;
  rotation: number;
};
export type InvitationDraft = {
  templateKey: TemplateKey; headline: string; message: string; accentColor: string;
  layout?: FreeformBlock[];
};
export interface DesignEditorResponse {
  design: InvitationDraft;
  isSaved: boolean;
  latestPublication: DesignPublication | null;
  needsRepublish: boolean;
}
export interface InvitationSnapshot {
  event: Pick<EventDetail, 'id' | 'title' | 'type' | 'customType' | 'description' |
    'timezone' | 'rsvpDeadline' | 'capacity' | 'contentRevision'>;
  sessions: Pick<EventSession, 'id' | 'title' | 'startsAt' | 'endsAt' | 'venueName' |
    'venueAddress' | 'capacity'>[];
  design: InvitationDraft;
}
export interface DesignPublication {
  id: string; eventId: string; version: number;
  eventContentRevision: number; publishedById: string;
  publishedAt: string; snapshot: InvitationSnapshot;
}
export interface EventRevision {
  id: string; revision: number; action: string; actorId: string; createdAt: string;
}
export const INVITATION_TEMPLATES: Array<{
  key: TemplateKey; name: string; description: string; paper: string; ink: string;
}> = [
  { key: 'botanical', name: 'Botanical Romance', description: 'Soft garden-inspired elegance',
    paper: '#fffdf6', ink: '#29473b' },
  { key: 'modern', name: 'Modern Minimal', description: 'Clean typography and generous space',
    paper: '#ffffff', ink: '#26343a' },
  { key: 'evening', name: 'Evening Soirée', description: 'A refined after-dark invitation',
    paper: '#172b32', ink: '#f4e8d2' },
];
export const ACCENT_COLOURS = ['#315c4a', '#bc887a', '#a77c4e', '#304f70', '#a76e91', '#5f7379'];
