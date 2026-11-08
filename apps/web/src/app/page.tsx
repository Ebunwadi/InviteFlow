import Link from 'next/link';
import { ArrowRight, CheckCircle2, Heart, MailOpen, Sparkles, Users } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';

const features = [
  { icon: MailOpen, title: 'Invitations that feel personal', description: 'A beautifully crafted digital invitation, addressed to every guest.' },
  { icon: Users, title: 'A guest list, simplified', description: 'Keep everyone organised, from family parties to individual guests.' },
  { icon: CheckCircle2, title: 'Every RSVP in one place', description: 'Know who is coming and keep your celebration under control.' },
];

export default function Home() {
  return (
    <main>
      <SiteHeader />
      <section className="relative overflow-hidden border-b border-[#e3e7df]">
        <div className="shell grid min-h-[690px] items-center gap-12 py-18 lg:grid-cols-[1.08fr_.92fr]">
          <div className="relative z-10 max-w-[630px]">
            <div className="eyebrow flex items-center gap-2 mb-7"><Sparkles size={15}/> Invitations reimagined</div>
            <h1 className="hero-title">A little magic for <em className="text-[#a3796d]">every</em> celebration.</h1>
            <p className="mt-8 max-w-[500px] text-lg leading-8 text-[#687a70]">Create beautifully personal digital invitations, share them effortlessly, and collect every RSVP in one lovely place.</p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link href="/register" className="btn-primary">Create your account <ArrowRight size={18}/></Link>
              <Link href="/login" className="btn-secondary">I already have an account</Link>
            </div>
            <p className="mt-6 text-sm text-[#87948a]">The first chapter of InviteFlow is here. Invitation creation arrives in Sprint 2–3.</p>
          </div>
          <div className="relative flex min-h-[470px] items-center justify-center gradient-halo">
            <div className="absolute left-[12%] top-[15%] h-24 w-24 rounded-full border border-[#9ba993]/40" aria-hidden="true" />
            <div className="absolute right-[12%] bottom-[10%] h-32 w-32 rounded-full border border-[#b4a68c]/35" aria-hidden="true" />
            <div className="invite-card relative z-10 w-[290px] rotate-[-6deg] sm:w-[355px]">
              <div className="border border-[#b5ac92] p-6 sm:p-9">
                <Heart className="mx-auto text-[#b78b7a]" size={24} strokeWidth={1.2}/>
                <p className="eyebrow mt-9 !text-[9px]">Together with their families</p>
                <h2 className="mt-6">Our<br/>Wedding<br/>Day</h2>
                <div className="mx-auto my-7 h-px w-20 bg-[#bca98b]" />
                <p className="text-[11px] uppercase tracking-[.23em] text-[#7c806d]">A celebration of love</p>
                <p className="mt-5 font-serif italic text-[#84917e]">Sample invitation preview</p>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="shell py-22">
        <div className="text-center mb-12"><div className="eyebrow mb-3">Thoughtfully made</div><h2 className="font-serif text-4xl sm:text-5xl tracking-tight">All the little details, beautifully handled.</h2></div>
        <div className="grid gap-5 md:grid-cols-3">
          {features.map(({ icon: Icon, title, description }) => (
            <div key={title} className="panel p-8"><div className="mb-7 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-[#eef2eb]"><Icon size={23} className="text-[#6d8976]"/></div><h3 className="font-serif text-2xl mb-3">{title}</h3><p className="text-[#6e7c72] leading-7">{description}</p></div>
          ))}
        </div>
      </section>
      <footer className="shell border-t border-[#dfe4db] py-7 text-sm text-[#859188] flex flex-wrap justify-between gap-2"><span>© {new Date().getFullYear()} InviteFlow</span><span>Made for meaningful moments.</span></footer>
    </main>
  );
}
