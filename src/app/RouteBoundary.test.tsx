import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { isChunkLoadError, lazyNamed } from './lazy';
import { RouteBoundary } from './RouteBoundary';

describe('lazy routes', () => {
  it('recognises chunk load failures', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/routes-x.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
  });

  it('shows the fallback, then the page', async () => {
    const Page = lazyNamed(() => Promise.resolve({ Hello: () => <h1>Hello</h1> }), 'Hello');
    render(<MemoryRouter><RouteBoundary><Page /></RouteBoundary></MemoryRouter>);
    expect(screen.getByText('Loading page…')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Hello' })).toBeInTheDocument();
  });

  it('offers a reload when a chunk fails to load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Page = lazyNamed(
      () => Promise.reject<{ X: () => null }>(new TypeError('Failed to fetch dynamically imported module')),
      'X',
    );
    render(<MemoryRouter><RouteBoundary><Page /></RouteBoundary></MemoryRouter>);
    expect(await screen.findByText('This page could not be loaded')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeInTheDocument();
  });
});
