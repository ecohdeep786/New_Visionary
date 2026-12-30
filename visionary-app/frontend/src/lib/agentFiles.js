const plain = value => value && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype,null].includes(Object.getPrototypeOf(value));
const fileName = path => typeof path === 'string' && (path === 'index.html' || /^[a-zA-Z][\w-]{0,62}\.(css|js)$/.test(path));
const short = (text,n=160) => typeof text === 'string' && text.length <= n && !!text.trim();
export function validProjectFiles(files) {
  if (!plain(files) || Object.keys(files).length > 12) return false;
  let bytes = 0;
  return Object.entries(files).every(([name,source]) => fileName(name) && typeof source === 'string' &&
    !source.includes('\0') && source.length <= 24000 && (bytes += source.length) <= 48000);
}

export function validCheck(check) {
  return plain(check) && Object.keys(check).every(k=>['click','fill','value','expect','selector'].includes(k)) &&
    (check.click === undefined || short(check.click)) &&
    (check.fill === undefined ? check.value === undefined : short(check.fill) && typeof check.value === 'string' && check.value.length <= 300) &&
    (check.selector === undefined || short(check.selector)) && (check.expect === undefined || short(check.expect,400)) &&
    (check.selector || check.expect);
}

// A complete edit is applied to a copy. No model-selected pathname reaches a
// filesystem, and an invalid operation cannot leave a partly updated project.
export function applyProjectTool(files,tool) {
  if (!validProjectFiles(files) || !plain(tool) || !short(tool.reply,2400)) throw Error('Missing tool response.');
  if (tool.name === 'answer') return {files,reply:tool.reply};
  if (!['edit','check'].includes(tool.name)) throw Error('Unsupported project tool.');
  const {writes={},patches=[],remove=[],checks=[]} = tool;
  if (!Array.isArray(checks) || checks.length > 5 || !checks.every(validCheck)) throw Error('Use a selector or visible text assertion for each check.');
  if (tool.name === 'check') return {files,checks,reply:tool.reply};
  if (!plain(writes) || !Array.isArray(patches) || !Array.isArray(remove) || patches.length>24 || remove.length>12 ||
      !Object.keys(writes).every(fileName) || !remove.every(fileName) || !validProjectFiles(writes) ||
      !(Object.keys(writes).length + patches.length + remove.length)) throw Error('Use index.html and flat CSS or JS files, within project size limits.');
  const draft = {...files,...writes};
  for (const path of remove) {
    if (!Object.hasOwn(files,path) || Object.hasOwn(writes,path)) throw Error('Invalid file removal.');
    delete draft[path];
  }
  for (const patch of patches) {
    if (!plain(patch) || !fileName(patch.path) || !short(patch.find,24000) || typeof patch.replace !== 'string')
      throw Error('Invalid patch.');
    const before = draft[patch.path];
    const start = before?.indexOf(patch.find);
    if (start == null || start < 0 || before.lastIndexOf(patch.find) !== start) throw Error('Patch must match exactly once in '+patch.path+'.');
    draft[patch.path] = before.slice(0,start) + patch.replace + before.slice(start+patch.find.length);
  }
  if (!validProjectFiles(draft) || !draft['index.html']?.trim()) throw Error('The project needs a nonempty index.html within the file limits.');
  return {files:draft,checks,reply:tool.reply,plan:short(tool.plan,360) ? tool.plan : null};
}
