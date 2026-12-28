// A generated ID at a reserved domain is not a contact address. Keep
// routable addresses intact, including people who use opaque aliases.
const generated = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}@[^@]+\.(?:test|invalid)$/i;

export function accountContact(email, phoneNumber) {
  return email && !generated.test(email) ? email : phoneNumber || '';
}
