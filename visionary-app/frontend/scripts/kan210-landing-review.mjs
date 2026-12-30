import assert from 'node:assert/strict';

const sections = ['01-hero', '13-explore', '06-questions', '05-intelligence', '11-trust', '12-cta'];

export function checkHomeSections(rows) {
  assert.deepEqual(rows.map(row => row.id), sections, 'Home sections must match the current landing sequence');
  for (const [index, row] of rows.entries()) {
    assert.equal(row.heading, index === 0 ? 'H1' : 'H2', row.id + ' needs its heading');
    assert.equal(row.readable, true, row.id + ' must be visible with nonempty text');
    if (!index) assert.equal(row.inViewport, true, row.id + ' must open in view');
    if (row.inViewport) assert.equal(row.armed, false, row.id + ' cannot hide a visible heading');
  }
  return rows.length;
}

// Home uses named sections. The separate Student page still uses scroll reveals.
export async function inspectHome(page) {
  const rows = await page.locator('main > section').evaluateAll(nodes => nodes.map(node => {
    const heading = node.querySelector('h1, h2');
    const rect = heading?.getBoundingClientRect();
    let readable = Boolean(heading?.innerText.trim() && rect?.width && rect.height);
    let armed = false;
    for (let element = heading; element; element = element.parentElement) {
      const style = getComputedStyle(element);
      if (style.visibility !== 'visible' || style.opacity !== '1' || style.display === 'none') readable = false;
      if (element.classList.contains('reveal-armed')) armed = true;
    }
    return {
      id: node.dataset.section, heading: heading?.tagName, readable, armed,
      inViewport: Boolean(rect && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth),
    };
  }));
  return checkHomeSections(rows);
}
