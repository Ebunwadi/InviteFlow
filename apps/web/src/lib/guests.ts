export type GuestParty = {
  id: string;
  eventId: string;
  label: string;
  contactPhone: string | null;
  contactEmail: string | null;
  allowedSeats: number;
  guests: Array<{ id: string; fullName: string }>;
  eligibility: Array<{ sessionId: string }>;
  invitation: {
    id: string;
    revokedAt: string | null;
    publication: { version: number };
  } | null;
};

export type GuestPartyWrite = {
  label: string;
  guestNames: string[];
  allowedSeats: number;
  contactPhone?: string | null;
  contactEmail?: string | null;
  sessionIds: string[];
};

export type InvitationIssueResult = { token: string; version: number };

export type PublicInvitation = {
  event: { title: string; timezone: string };
  design: {
    templateKey: 'botanical' | 'modern' | 'evening';
    headline: string;
    message: string;
    accentColor: string;
  };
  sessions: Array<{
    id: string; title: string; startsAt: string; endsAt: string | null;
    venueName: string | null; venueAddress: string | null;
  }>;
  guestParty: {
    label: string;
    guestNames: string[];
    members: Array<{ id: string; fullName: string }>;
    allowedSeats: number;
  };
  publicationVersion: number;
};

/** Strip formatting for a manual WhatsApp hand-off; never auto-send messages. */
export function whatsappShareUrl(phone: string | null, message: string): string {
  const digits = phone?.replace(/\D/g, '') ?? '';
  return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(message);
}

/** A party has one current RSVP, and every submitted change increments revision. */
export type RsvpResponse = {
  status: 'ATTENDING' | 'DECLINED';
  revision: number;
  attendees: Array<{ guestId: string | null; name: string; sessionIds: string[] }>;
};
export type RsvpState = { response: RsvpResponse | null; closed: boolean };
export type RsvpSummary = {
  invitedParties: number; respondedParties: number; pendingParties: number;
  attendingParties: number; declinedParties: number; confirmedGuests: number;
  capacity: number | null;
  sessions: Array<{ id: string; title: string; confirmed: number; capacity: number | null }>;
  parties: Array<{
    id: string; label: string; allowedSeats: number; status: 'PENDING' | 'ATTENDING' | 'DECLINED';
    revision: number; confirmedGuests: number;
  }>;
};
