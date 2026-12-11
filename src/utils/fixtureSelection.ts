import type { ClubFixture } from '../types';

export interface HomeFixtureSelection {
  fixture: ClubFixture | null;
  isUpcoming: boolean;
}

export const selectHomeFixture = (
  fixtures: ClubFixture[],
  now: Date = new Date()
): HomeFixtureSelection => {
  const featured = fixtures.find(fixture => fixture.featured);
  if (featured) {
    return {
      fixture: featured,
      isUpcoming: featured.status === 'UPCOMING' || featured.status === 'POSTPONED'
    };
  }

  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  const upcoming = fixtures
    .filter(fixture => fixture.status === 'UPCOMING' || fixture.status === 'POSTPONED')
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const next = upcoming.find(fixture => {
    const date = new Date(`${fixture.date}T00:00:00`);
    return !Number.isNaN(date.getTime()) && date >= today;
  }) || null;

  const latestResult = fixtures
    .filter(fixture => fixture.status === 'COMPLETED')
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0] || null;

  return {
    fixture: next || latestResult,
    isUpcoming: Boolean(next)
  };
};
