import { authShown } from '../../auth/config';
import { useAccount } from '../../store/account';
import './auth.css';

export const initialOf = (u: { name: string; email: string }): string => (u.name || u.email || '?').trim().charAt(0).toUpperCase();

/** Their picture, or their initial if they haven't added one. */
export function Avatar({ user, photo, size }: { user: { name: string; email: string }; photo: string | null; size?: 'big' }) {
  return <span className={size ? `avatar ${size}` : 'avatar'} aria-hidden="true">{photo ? <img src={photo} alt="" /> : initialOf(user)}</span>;
}

/** "Sign in", or the person's picture or initial once they are. `bar` is the small square one in the editor's top bar. */
export function AccountButton({ variant = 'nav' }: { variant?: 'nav' | 'bar' }) {
  const user = useAccount((s) => s.user);
  const photo = useAccount((s) => s.photo);
  const open = useAccount((s) => s.open);
  if (!authShown) return null;
  const label = user ? `Your account (${user.email || user.name})` : 'Sign in';
  if (variant === 'bar') {
    return (
      <button className="btn desk icon-btn account-btn" onClick={() => open()} title={label} aria-label={label}>
        {user ? <Avatar user={user} photo={photo} /> : <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 8a2.8 2.8 0 100-5.6A2.8 2.8 0 008 8zm-5.2 5.6c.5-2.6 2.6-4 5.2-4s4.7 1.4 5.2 4" /></svg>}
      </button>
    );
  }
  return (
    <button className="btn small account-btn" onClick={() => open()} title={label} aria-label={label}>
      {user ? <><Avatar user={user} photo={photo} />Account</> : 'Sign in'}
    </button>
  );
}
