import { RequireRole } from '../../app/RequireRole';
import { AskPage } from './AskPage';

export const AskAiRoute = () => (
  <RequireRole roles={['manager']}>
    <AskPage />
  </RequireRole>
);
