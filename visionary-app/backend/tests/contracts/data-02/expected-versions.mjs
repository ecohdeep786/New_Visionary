// Keep this reviewed sequence independent of the registry used to build the plan.
// The canonical migration history omits 23 and 24.
export const expectedVersions = Object.freeze(
  Array.from({ length: 108 }, (_, index) => index + 1).filter(version => version !== 23 && version !== 24),
);
