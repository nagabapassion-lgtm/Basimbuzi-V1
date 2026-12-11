import { test, describe } from 'node:test';
import assert from 'node:assert';
import { selectHomeFixture } from '../src/utils/fixtureSelection';
import type { ClubFixture } from '../src/types';

const fixture = (patch: Partial<ClubFixture>): ClubFixture => ({
  id: 'fix-test',
  opponent: 'Test FC',
  competition: 'League',
  date: '2026-12-12',
  time: '16:00',
  venue: 'Basimbuzi Community Ground',
  isHome: true,
  status: 'UPCOMING',
  ...patch
});

describe('Home fixture selection', () => {
  test('explicit featured fixture overrides automatic selection', () => {
    const featured = fixture({ id: 'featured', featured: true, status: 'COMPLETED' });
    const next = fixture({ id: 'next', date: '2026-12-12' });
    const selection = selectHomeFixture([next, featured], new Date('2026-12-10T12:00:00'));

    assert.strictEqual(selection.fixture?.id, 'featured');
    assert.strictEqual(selection.isUpcoming, false);
  });

  test('automatic selection falls back to next fixture then latest result', () => {
    const past = fixture({ id: 'past', date: '2026-12-09', status: 'COMPLETED' });
    const next = fixture({ id: 'next', date: '2026-12-12' });
    const latest = fixture({ id: 'latest', date: '2026-12-10', status: 'COMPLETED' });

    const upcomingSelection = selectHomeFixture([past, latest, next], new Date('2026-12-10T12:00:00'));
    assert.strictEqual(upcomingSelection.fixture?.id, 'next');
    assert.strictEqual(upcomingSelection.isUpcoming, true);

    const resultSelection = selectHomeFixture([past, latest], new Date('2026-12-10T12:00:00'));
    assert.strictEqual(resultSelection.fixture?.id, 'latest');
    assert.strictEqual(resultSelection.isUpcoming, false);
  });
});
