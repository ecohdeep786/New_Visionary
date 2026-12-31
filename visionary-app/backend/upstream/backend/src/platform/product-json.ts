import { json, type NextFunction, type Request, type Response } from 'express';

const assignmentWrite = /^\/api\/workspaces\/[^/]+\/(?:classes\/[^/]+\/assignments|assignments\/[^/]+\/draft)\/?$/i;
const classroomAssignmentJson = json({ limit: '56kb' });
const projectDraftTransfer = /^\/api\/account\/migration\/local\/[a-f0-9-]{36}\/batches\/?$/i;
const deviceTransferJson = json({ limit: '208kb' });
const classroomStudioJson = json({ limit: '1440kb' });
const agentJson = json({ limit: '256kb' });
const defaultJson = json({ limit: '24kb' });

export function productJson(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'POST' && /^\/api\/workspaces\/[^/]+\/guide\/(?:agent|lesson-history)\/?$/i.test(req.path)) return agentJson(req,res,next);
  if (req.method === 'POST' && /^\/api\/workspaces\/[^/]+\/classes\/[^/]+\/studio\/?$/i.test(req.path)) return classroomStudioJson(req,res,next);
  if (req.method === 'POST' && projectDraftTransfer.test(req.path)) return deviceTransferJson(req, res, next);
  if (req.method === 'POST' && assignmentWrite.test(req.path)) return classroomAssignmentJson(req, res, next);
  return defaultJson(req, res, next);
}
