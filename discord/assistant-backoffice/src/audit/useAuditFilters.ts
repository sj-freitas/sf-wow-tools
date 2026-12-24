import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Role } from '../types';
import type { AuditFilterState } from './filterRows';

/** The filter state, read from and written to the address, as the roster does it. */
export function useAuditFilters(): AuditFilterState & {
  setQuery: (value: string) => void;
  toggle: (key: 'attr' | 'role', value: string) => void;
} {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  // Joined into one string so the memo below has a primitive to compare, not a new array.
  const attributeKey = params.getAll('attr').join('\u0000');
  const roleKey = params.getAll('role').join('\u0000');
  const pickedAttributes = useMemo(
    () => (attributeKey === '' ? [] : attributeKey.split('\u0000')),
    [attributeKey],
  );
  const pickedRoles = useMemo(
    () => (roleKey === '' ? [] : (roleKey.split('\u0000') as Role[])),
    [roleKey],
  );

  const setQuery = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('q', value);
    else next.delete('q');
    setParams(next, { replace: true });
  };
  const toggle = (key: 'attr' | 'role', value: string) => {
    const current = params.getAll(key);
    const next = new URLSearchParams(params);
    next.delete(key);
    for (const kept of current.filter((one) => one !== value)) next.append(key, kept);
    if (!current.includes(value)) next.append(key, value);
    setParams(next, { replace: true });
  };

  return { query, pickedAttributes, pickedRoles, setQuery, toggle };
}
