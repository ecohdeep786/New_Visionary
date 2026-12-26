import { mathExplorations, mathLabels } from './mathExplorations.js';
import { scienceExplorations, scienceLabels } from './scienceExplorations.js';
import { worldExplorations, worldLabels } from './worldExplorations.js';
import { chapters, chapterActivity, chapterLabels } from './chapterPanels.js';

const experiments={...mathExplorations,...scienceExplorations,...worldExplorations};
export const authoredKeys=[...Object.keys(experiments),...Object.keys(chapters)];
export const authoredLabels={...mathLabels,...scienceLabels,...worldLabels,...chapterLabels};

// A catalog title is matched in full and within its subject. Several official
// outlines have both a numbered unit and a plain version of the same chapter.
export function topicLabel(value) {
  return typeof value==='string'?value.trim()
    .replace(/^(?:(?:chapter|unit)[\s–—-]*(?:\d+(?:\.\d+)*|[ivxlcdm]+)|\d+(?:\.\d+)*)[. :–—-]+\s*/iu,'')
    .replace(/[’‘]/gu,"'").replace(/\s+/gu,' ').toLowerCase():'';
}

const titles=new Map();
for(const [key,{subject,title}] of Object.entries(chapters)) {
  titles.set(subject+'|'+topicLabel(title),key);
}
titles.set('home|human development and family','family');
titles.set('home|nutrition, food science and technology chapter','nutrition');

export function authoredFor(label,subject) {
  if(!label) return null;
  const match=titles.get(subject+'|'+label);
  if(match) return match;
  return Object.keys(experiments).find(key=>{
    const data=experiments[key];
    return data.subject===subject && data.match.test(label);
  }) ?? null;
}

export function authoredSubject(key) {
  if(Object.hasOwn(chapters,key)) return chapters[key].subject;
  if(Object.hasOwn(experiments,key)) return experiments[key].subject;
  return null;
}

export function authoredContent(key,locale) {
  if(Object.hasOwn(chapters,key)) return chapterActivity(key,locale);
  if(!Object.hasOwn(experiments,key)) return null;
  const lesson=experiments[key];
  const content=locale==='hi'?lesson.hi:locale==='bn'?lesson.bn:lesson.en;
  return {...content,project:content.project || content.name};
}
