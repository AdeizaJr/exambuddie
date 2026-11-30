import { User } from '../types';

// NDPA s.31 treats anyone under 18 as a child, so their consent only counts once a
// parent or guardian has agreed too.
export function hasValidConsent(user: Pick<User, 'consent_given_at'> & { age_group?: string | null; guardian_consent_at?: string | null }): boolean {
  if (!user.consent_given_at) return false;
  if (user.age_group === 'adult') return true;
  return user.age_group === 'under18' && !!user.guardian_consent_at;
}
