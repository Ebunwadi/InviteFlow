'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { OrganiserShell } from '@/components/organiser-shell';
import { EventForm } from '@/components/event-form';
import { api } from '@/lib/api';
import type { EventDetail, EventWrite } from '@/lib/events';

export default function NewEventPage() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function create(payload: EventWrite) {
    setSaving(true); setError('');
    try {
      const event = await api<EventDetail>('/events', { method: 'POST', body: JSON.stringify(payload) });
      router.push(`/dashboard/events/${event.id}`);
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Could not create event'); }
    finally { setSaving(false); }
  }
  return <OrganiserShell>{() => <div className="shell py-10 max-w-[880px]">
    <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm text-[#637a6b] hover:underline"><ArrowLeft size={16}/> Back to dashboard</Link>
    <div className="eyebrow mt-10 mb-3">Create event</div>
    <h1 className="font-serif text-4xl mb-3">Plan something meaningful</h1>
    <p className="text-[#758579] mb-8">Start with the basic details; ceremonies and sessions come next.</p>
    {error && <p role="alert" className="text-red-700 mb-4">{error}</p>}
    <EventForm saving={saving} onSave={create}/>
  </div>}</OrganiserShell>;
}
