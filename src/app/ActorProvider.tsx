import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { ActorContext, loadActor, saveActor, type Actor } from './actor';

export function ActorProvider({ children, initial }: { children: ReactNode; initial?: Actor }) {
  const [actor, setActorState] = useState<Actor>(() => initial ?? loadActor());
  const setActor = useCallback((a: Actor) => {
    saveActor(a);
    setActorState(a);
  }, []);
  const value = useMemo(() => ({ actor, setActor }), [actor, setActor]);
  return <ActorContext.Provider value={value}>{children}</ActorContext.Provider>;
}
