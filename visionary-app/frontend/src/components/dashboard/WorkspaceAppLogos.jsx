import filesLogo from '@/assets/workspace-apps/visionary-files.svg';
import documentsLogo from '@/assets/workspace-apps/visionary-docs.svg';
import sheetsLogo from '@/assets/workspace-apps/visionary-sheets.svg';
import slidesLogo from '@/assets/workspace-apps/visionary-slides.svg';
import notesLogo from '@/assets/workspace-apps/visionary-notes.svg';
import calendarLogo from '@/assets/workspace-apps/visionary-calendar.svg';
import tasksLogo from '@/assets/workspace-apps/visionary-tasks.svg';
import formsLogo from '@/assets/workspace-apps/visionary-forms.svg';
import canvasLogo from '@/assets/workspace-apps/visionary-canvas.svg';
import messagesLogo from '@/assets/workspace-apps/visionary-messages.svg';
import meetingsLogo from '@/assets/workspace-apps/visionary-meetings.svg';
import projectsLogo from '@/assets/workspace-apps/visionary-projects.svg';

export const workspaceAppLogos = Object.freeze({
  files: filesLogo,
  documents: documentsLogo,
  sheets: sheetsLogo,
  slides: slidesLogo,
  notes: notesLogo,
  calendar: calendarLogo,
  tasks: tasksLogo,
  forms: formsLogo,
  canvas: canvasLogo,
  messages: messagesLogo,
  meetings: meetingsLogo,
  projects: projectsLogo,
});

export function WorkspaceAppLogo({ app, className = '', alt = '' }) {
  const source = workspaceAppLogos[app];
  if (!source) return null;
  return <img src={source} alt={alt} className={className} draggable={false} decoding="async" />;
}
