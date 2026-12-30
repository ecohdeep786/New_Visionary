// Compile a student's arithmetic into a small stack program, never JavaScript.
// Keep the student's notation editable in formula.txt. Inputs are named fields.
export function compileFormula(source) {
  if (typeof source!=='string' || source.length>180) return null;
  const assignment=source.match(/^([a-z][a-z0-9_]{0,23})\s*=\s*(.+)$/i);
  if (!assignment) return null;
  const [,result,expression]=assignment;
  const tokens=expression.match(/[a-z][a-z0-9_]{0,23}|(?:\d+(?:\.\d+)?|\.\d+)|[^\s]/gi) || [];
  if (!tokens.length || tokens.length>48) return null;
  const program=[], names=[];
  let cursor=0;
  const rank={'+':1,'-':1,'*':2,'/':2};
  function parse(minimum) {
    const value=tokens[cursor++];
    if (!value) return false;
    if (value==='(') {
      if(!parse(1) || tokens[cursor++]!==')') return false;
    } else if (value==='-') {
      if(!parse(3)) return false;
      program.push(-1,'*');
    } else if (/^[a-z]/i.test(value)) {
      if(value===result) return false;
      if(!names.includes(value)) names.push(value);
      program.push({input:names.indexOf(value)});
    } else if (Number.isFinite(Number(value))) program.push(Number(value));
    else return false;
    while (cursor<tokens.length && Object.hasOwn(rank,tokens[cursor]) && rank[tokens[cursor]]>=minimum) {
      const op=tokens[cursor++];
      if(!parse(rank[op]+1)) return false;
      program.push(op);
    }
    return true;
  }
  if (!parse(1) || cursor!==tokens.length || names.length<1 || names.length>6) return null;
  return {result,program,names};
}

export function requestedFormula(message) {
  const normalized=message.replace(/\bequals?\b/gi,'=').replace(/\b(?:multiplied by|times)\b|×/gi,'*')
    .replace(/\bdivided by\b|÷/gi,'/').replace(/\bplus\b/gi,'+').replace(/\bminus\b/gi,'-');
  const typed=normalized.match(/([a-z][a-z0-9_]{0,23}\s*=\s*.+)$/i)?.[1];
  if (typed) return typed.trim().replace(/[.!]$/,'');
  if (/fahrenheit/i.test(message) && /celsius/i.test(message))
    return /to celsius/i.test(message)?'Celsius = (Fahrenheit - 32) * 5 / 9':'Fahrenheit = Celsius * 9 / 5 + 32';
  if (/area of (?:a )?circle|circle area/i.test(message)) return 'area = 3.14159265 * radius * radius';
  if (/area of (?:a )?triangle|triangle area/i.test(message)) return 'area = base * height / 2';
  if (/area of (?:a )?rectangle|rectangle area/i.test(message)) return 'area = length * width';
  if (/simple interest/i.test(message)) return 'interest = principal * rate * years / 100';
  if (/average of (?:two|2) numbers/i.test(message)) return 'average = (first + second) / 2';
  return null;
}
