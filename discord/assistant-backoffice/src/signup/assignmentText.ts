import { SCOPE_LABELS } from './labels';
import type { Assignment } from './signupApi';

/** "Boss · Patchwerk", "Raid · Naxxramas", "Everyone". */
export const scopeHeading = (assignment: Pick<Assignment, 'scope' | 'scopeLabel'>): string =>
  assignment.scopeLabel
    ? `${SCOPE_LABELS[assignment.scope]} · ${assignment.scopeLabel}`
    : SCOPE_LABELS[assignment.scope];
