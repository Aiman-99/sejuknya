import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ReferenceDataContext, type ReferenceData } from '../../app/referenceData';
import type { LeaderboardRow } from '../../types/domain';
import type { KpiResult, SeriesResult } from './api';
import { DashboardPage } from './DashboardPage';

const LB: LeaderboardRow[] = [
  { rank: 1, technician_id: 't-bala', technician_name: 'Bala', branch_name: 'Shah Alam', jobs_completed: 9, total_amount: '1340.00', reschedules: 1, avg_duration_minutes: 80 },
  { rank: 2, technician_id: 't-ali', technician_name: 'Ali', branch_name: 'Shah Alam', jobs_completed: 3, total_amount: '450.00', reschedules: 0, avg_duration_minutes: 70 },
  { rank: 3, technician_id: 't-john', technician_name: 'John', branch_name: 'Klang', jobs_completed: 2, total_amount: '300.00', reschedules: 2, avg_duration_minutes: 60 },
];
const KPIS: KpiResult = {
  current: { jobsCompleted: 14, totalSen: 209_000, reschedules: 3, openJobs: 11, openAsOf: new Date().toISOString() },
  previous: { jobsCompleted: 10, totalSen: 150_000, reschedules: 1, openJobs: 12, openAsOf: null },
  source: 'full',
  unassignedReschedules: 0,
};
const SERIES: SeriesResult = { daily: [], weekly: [], byService: [], byBranch: [] };

vi.mock('./api', () => ({
  fetchKpis: vi.fn(async () => KPIS),
  fetchLeaderboard: vi.fn(async () => LB),
  fetchSeries: vi.fn(async () => SERIES),
}));

const REF: ReferenceData = {
  status: 'ready', error: null, branches: [], technicians: [],
  branchName: () => '', technicianName: () => '', reload: () => {},
};

beforeAll(() => {
  if (!('ResizeObserver' in globalThis)) {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  }
});

const renderPage = (url = '/manager/dashboard') =>
  render(
    <ReferenceDataContext.Provider value={REF}>
      <MemoryRouter initialEntries={[url]}><DashboardPage /></MemoryRouter>
    </ReferenceDataContext.Provider>,
  );

describe('DashboardPage', () => {
  it('shows cards with text changes, a reconciled leaderboard and sorts it', async () => {
    renderPage();
    expect(await screen.findByTestId('kpi-jobs')).toHaveTextContent('14');
    expect(screen.getByTestId('kpi-amount')).toHaveTextContent('RM 2,090.00');
    expect(screen.getByText('▲ 4 (+40%)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'This week' })).toHaveAttribute('aria-pressed', 'true');

    const bala = await screen.findByRole('link', { name: 'Bala' });
    expect(bala).toHaveAttribute('href', '/manager/orders?tech=t-bala');
    expect(screen.getByText('1st')).toBeInTheDocument();
    expect(screen.getByText(/Matches the totals above/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Postpone \/ Reschedule/ }));
    const names = within(screen.getByRole('table', { name: /leaderboard/i }))
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(names).toEqual(['John', 'Bala', 'Ali']);
  });

  it('flags a mismatch between the leaderboard and the totals', async () => {
    KPIS.current.jobsCompleted = 15;
    renderPage('/manager/dashboard?range=last_week');
    expect(await screen.findByText(/Rows sum to 14 jobs/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Last week' })).toHaveAttribute('aria-pressed', 'true');
    KPIS.current.jobsCompleted = 14;
  });
});
