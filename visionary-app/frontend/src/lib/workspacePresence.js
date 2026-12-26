// One face and one cursor per account. Keep every transport connected so a
// second tab still receives document revisions and permission changes.
export function workspacePeople({ participants, you }) {
  const people = new Map();
  for (const person of participants) {
    if (!person?.connectionId) continue;
    const key = person.uid ? 'user:' + person.uid : 'connection:' + person.connectionId;
    const previous = people.get(key);
    if (!previous || person.connectionId === you?.connectionId ||
        (previous.connectionId !== you?.connectionId && person.updatedAt > previous.updatedAt)) {
      people.set(key, person);
    }
  }
  return [...people.values()];
}
