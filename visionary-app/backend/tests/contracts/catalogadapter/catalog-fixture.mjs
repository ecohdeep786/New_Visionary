export class InMemoryAdapterStore {
  #nodes = new Map();

  setNode(facts) { this.#nodes.set(JSON.stringify([facts.catalogId, facts.renditionLanguage ?? facts.authoredLanguage]), structuredClone(facts)); }
  addNode(facts) { this.setNode(facts); }
  removeNode(catalogId) {
    for (const [key, node] of this.#nodes) if (node.catalogId === catalogId) this.#nodes.delete(key);
  }

  async nodesForSelection(board, classLevel, subject) {
    return structuredClone([...this.#nodes.values()].filter(node =>
      node.board === board && node.classLevel === classLevel && (subject === undefined || node.subject === subject)));
  }

  async conceptLineage(catalogId) {
    const lineage = [];
    for (const language of ['en', 'hi', 'bn']) {
      let node = this.#nodes.get(JSON.stringify([catalogId,language]));
      for (let level = 0; node && level < 5; level++) {
        lineage.push(node);
        node = this.#nodes.get(JSON.stringify([node.parentId,language]));
      }
    }
    return structuredClone(lineage);
  }

  static node(input) {
    return {
      nodeKey: 'content:' + input.catalogId, kind: 'concept', parentId: null,
      board: 'Sample', classLevel: '6', status: 'official', authoredLanguage: 'en',
      releasedLocales: ['en'], sourceRelease: 'released', eligibleForRetrieval: true,
      prerequisiteIds: [], representations: [], source: { provider: 'cisce', sourceId: 'fixture-original', edition:'Fixture edition', version: '1.0.0' },
      ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)),
    };
  }

  static rep(overrides = {}) {
    return { id: 'rep1', kind: 'text', alternative: 'plain text', ...overrides };
  }
}
