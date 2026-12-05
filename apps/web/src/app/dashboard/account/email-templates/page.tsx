import { redirect } from 'next/navigation';

/**
 * Account verification and password recovery are platform security flows,
 * not event-level email designs. The organiser template editor is retired.
 */
export default function RetiredAccountEmailEditor() {
  redirect('/dashboard');
}
