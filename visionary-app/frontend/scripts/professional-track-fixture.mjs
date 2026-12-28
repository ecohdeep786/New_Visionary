// This example curriculum is only for disposable preview and browser-test databases.
const source = (medium, revision) => ({
  provider: 'Visionary preview fixture', officialUrl: 'https://example.test/professional-track-fixture',
  kind: 'syllabus', version: String(revision), verifiedOn: new Date().toISOString().slice(0, 10),
  sha256: 'b'.repeat(64), medium,
});
const chapter = (id, title, topic) => ({
  id, title, sortOrder: 0,
  topics: [{ id: id + '-topic', title: topic, pointNumber: '1.1', sortOrder: 0, concepts: [] }],
});

export const professionalTracksFixture = ({ revision = 1, medium = 'en', status = 'published' } = {}) => ({
  schemaVersion: 1,
  releases: [{
    id: 'qa-professional-tracks-' + medium + '-r' + revision,
    kind: 'professional', academicYear: '2026-27', revision, medium, status, current: status === 'published',
    subjects: [
      { id: 'software-engineering', name: 'Software Engineering', sortOrder: 0, source: source(medium, revision),
        books: [
          { id: 'software-quality', title: 'Software Quality', sortOrder: 0,
            chapters: [chapter('service-reliability', 'Service Reliability', 'Measuring Service Availability')] },
          { id: 'software-delivery', title: 'Software Delivery', sortOrder: 1,
            chapters: [chapter('delivery-handoffs', 'Delivery Handoffs', 'Reading a Deployment Summary')] },
        ] },
      { id: 'user-research', name: 'User Research', sortOrder: 1, source: source(medium, revision),
        books: [{ id: 'interviews', title: 'Interviews', sortOrder: 0,
          chapters: [chapter('interview-planning', 'Interview Planning', 'Writing an Interview Guide')] }] },
    ],
  }],
});
