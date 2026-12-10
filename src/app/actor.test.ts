import { describe, expect, it } from 'vitest';
import { ACTOR_STORAGE_KEY, ADMIN_ACTOR, loadActor, parseActor, saveActor, technicianActor } from './actor';

describe('mock login actor storage', () => {
  it('defaults to Admin and round-trips through localStorage', () => {
    expect(loadActor()).toEqual(ADMIN_ACTOR);
    const ali = technicianActor({ id: 't-ali', name: 'Ali' });
    saveActor(ali);
    expect(loadActor()).toEqual({ role: 'technician', name: 'Ali', technicianId: 't-ali' });
  });

  it('rejects tampered or incomplete values', () => {
    expect(parseActor('not json')).toBeNull();
    expect(parseActor(JSON.stringify({ role: 'superuser', name: 'x' }))).toBeNull();
    expect(parseActor(JSON.stringify({ role: 'technician', name: 'Ali' }))).toBeNull();
    localStorage.setItem(ACTOR_STORAGE_KEY, '{"role":"admin"}');
    expect(loadActor()).toEqual(ADMIN_ACTOR);
  });
});
