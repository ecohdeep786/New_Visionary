import { json, type NextFunction, type Request, type Response } from 'express';

const assignmentWrite = /^\/api\/workspaces\/[^/]+\/(?:classes\/[^/]+\/assignments|assignments\/[^/]+\/draft)\/?$/i;
const classroomAssignmentJson = json({ limit: '56kb' });
const defaultJson = json({ limit: '24kb' });

export function productJson(req: Request, res: Response, next: NextFunction) {
  const parser = req.method === 'POST' && assignmentWrite.test(req.path) ? classroomAssignmentJson : defaultJson;
  return parser(req, res, next);
}
