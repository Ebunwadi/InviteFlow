import Link from 'next/link';
import { ArrowUpRight, Flower2 } from 'lucide-react';

export function SiteHeader() {
  return (
    <header className="border-b border-[#e2e6dd] bg-[#f7f4ef]/90">
      <div className="shell flex h-20 items-center justify-between gap-4">
        <Link href="/" className="brand flex items-center gap-2" aria-label="InviteFlow home">
          <Flower2 size={24} strokeWidth={1.7} className="text-[#64836c]" /> InviteFlow<span className="text-[#c18f80]">.</span>
        </Link>
        <nav className="flex items-center gap-3 sm:gap-7 text-sm font-medium">
          <Link href="/login" className="hover:underline underline-offset-4">Sign in</Link>
          <Link href="/register" className="btn-primary !px-3 sm:!px-5 !py-2.5">Get started <ArrowUpRight size={16}/></Link>
        </nav>
      </div>
    </header>
  );
}
