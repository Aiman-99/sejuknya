import type { ReactNode } from 'react';
import type { Actor } from './actor';
import { ActorProvider } from './ActorProvider';
import { ReferenceDataProvider } from './ReferenceDataProvider';
import { ToastProvider } from './ToastProvider';

export function AppProviders({ children, actor }: { children: ReactNode; actor?: Actor }) {
  return (
    <ActorProvider initial={actor}>
      <ToastProvider>
        <ReferenceDataProvider>{children}</ReferenceDataProvider>
      </ToastProvider>
    </ActorProvider>
  );
}
