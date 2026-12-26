import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Put, Query, Req, Res, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { workspaceId } from '../workspace-files/workspace-files.contract';
import { WorkspaceAppsAuthority } from './workspace-apps.authority';
import { WorkspaceCalendarService } from './workspace-calendar.service';
import { WorkspaceMeetingsService } from './workspace-meetings.service';
import { WorkspaceMessagesService } from './workspace-messages.service';
import { WorkspaceNativeService } from './workspace-native.service';
import { WorkspaceTasksService } from './workspace-tasks.service';

@Controller('workspaces/:workspaceId/apps')
export class WorkspaceAppsController extends ProductRequestAuthority {
  constructor(
    accounts: FirebaseProductService,
    config: ConfigService,
    private readonly authority: WorkspaceAppsAuthority,
    private readonly native: WorkspaceNativeService,
    private readonly calendar: WorkspaceCalendarService,
    private readonly tasks: WorkspaceTasksService,
    private readonly messages: WorkspaceMessagesService,
    private readonly meetings: WorkspaceMeetingsService,
  ) { super(accounts, config); }

  private async actor(req: Request, workspace: string, write = false) {
    if (write) this.csrf(req);
    const { uid, sessionId } = await this.commandAccount(req, write);
    if (!this.authority.enabled()) throw new ServiceUnavailableException({ code: 'apps_unavailable', message: 'Workspace apps are not available right now.' });
    await this.service.rateLimit(write ? 'workspace-apps-write' : 'workspace-apps-read', uid, write ? 240 : 480);
    return { uid, workspaceId: workspaceId(workspace), sessionId };
  }

  @Get('activity')
  @Header('Cache-Control', 'no-store')
  async activity(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.native.activity(await this.actor(req, workspace), query);
  }

  @Get('directory')
  @Header('Cache-Control', 'no-store')
  async directory(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.native.directory(await this.actor(req, workspace), query);
  }

  // ---------- Native apps: documents, notes, sheets, slides, forms, canvas, projects ----------
  @Get(':app/items')
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('app') app: string, @Query() query: Record<string, unknown>) {
    return this.native.list(await this.actor(req, workspace), app, query);
  }

  @Post(':app/items')
  @Header('Cache-Control', 'no-store')
  async create(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('app') app: string, @Body() input: unknown) {
    return this.native.create(await this.actor(req, workspace, true), app, input);
  }

  @Post('sheets/evaluate')
  @Header('Cache-Control', 'no-store')
  async evaluate(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.native.evaluateSheets(await this.actor(req, workspace, false), input);
  }

  @Get('items/:itemId')
  @Header('Cache-Control', 'no-store')
  async detail(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string) {
    return this.native.detail(await this.actor(req, workspace), itemId);
  }

  @Put('items/:itemId')
  @Header('Cache-Control', 'no-store')
  async save(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.native.save(await this.actor(req, workspace, true), itemId, input);
  }

  @Get('items/:itemId/media/:fileId')
  async embeddedMedia(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('fileId') fileId: string, @Res() res: Response) {
    const media = await this.native.embeddedMedia(await this.actor(req, workspace), itemId, fileId);
    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('Content-Length', String(media.bytes.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(media.name)}`);
    res.end(media.bytes);
  }

  @Post('items/:itemId/rename')
  @Header('Cache-Control', 'no-store')
  async rename(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.native.rename(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/trash')
  @Header('Cache-Control', 'no-store')
  async trash(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.native.trash(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/restore')
  @Header('Cache-Control', 'no-store')
  async restore(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.native.restore(await this.actor(req, workspace, true), itemId, input);
  }

  @Delete('items/:itemId')
  @Header('Cache-Control', 'no-store')
  async deleteForever(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.native.deleteForever(await this.actor(req, workspace, true), itemId, input);
  }

  @Delete('trash')
  @Header('Cache-Control', 'no-store')
  async emptyTrash(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>, @Body() input: unknown) {
    return this.native.emptyTrash(await this.actor(req, workspace, true), query, input);
  }

  @Post('items/:itemId/collab-ticket')
  @Header('Cache-Control', 'no-store')
  async collabTicket(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string) {
    return this.native.collabTicket(await this.actor(req, workspace, true), itemId);
  }

  @Get('items/:itemId/revisions')
  @Header('Cache-Control', 'no-store')
  async revisions(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string) {
    return this.native.revisions(await this.actor(req, workspace), itemId);
  }

  @Post('items/:itemId/revisions/:revision/restore')
  @Header('Cache-Control', 'no-store')
  async restoreRevision(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('revision') revision: string, @Body() input: unknown) {
    return this.native.restoreRevision(await this.actor(req, workspace, true), itemId, revision, input);
  }

  @Get('items/:itemId/comments')
  @Header('Cache-Control', 'no-store')
  async comments(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Query() query: Record<string, unknown>) {
    return this.native.comments(await this.actor(req, workspace), itemId, query);
  }

  @Post('items/:itemId/comments')
  @Header('Cache-Control', 'no-store')
  async addComment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.native.addComment(await this.actor(req, workspace, true), itemId, input);
  }

  @Patch('comments/:commentId')
  @Header('Cache-Control', 'no-store')
  async editComment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('commentId') commentId: string, @Body() input: unknown) {
    return this.native.editComment(await this.actor(req, workspace, true), commentId, input);
  }

  @Delete('comments/:commentId')
  @Header('Cache-Control', 'no-store')
  async deleteComment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('commentId') commentId: string, @Body() input: unknown) {
    return this.native.deleteComment(await this.actor(req, workspace, true), commentId, input);
  }

  @Post('comments/:commentId/assign')
  @Header('Cache-Control', 'no-store')
  async assignComment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('commentId') commentId: string, @Body() input: unknown) {
    return this.native.assignComment(await this.actor(req, workspace, true), commentId, input);
  }

  @Post('comments/:commentId/reactions')
  @Header('Cache-Control', 'no-store')
  async reactComment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('commentId') commentId: string, @Body() input: unknown) {
    return this.native.reactComment(await this.actor(req, workspace, true), commentId, input);
  }

  @Post('comments/:commentId/resolve')
  @Header('Cache-Control', 'no-store')
  async resolveComment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('commentId') commentId: string, @Body() input: unknown) {
    return this.native.resolveComment(await this.actor(req, workspace, true), commentId, input);
  }

  @Post('comments/:commentId/accept')
  @Header('Cache-Control', 'no-store')
  async acceptSuggestion(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('commentId') commentId: string, @Body() input: unknown) {
    return this.native.acceptSuggestion(await this.actor(req, workspace, true), commentId, input);
  }

  @Post('items/:itemId/suggestions/:suggestionId/decision')
  @Header('Cache-Control', 'no-store')
  async inlineSuggestionDecision(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('suggestionId') suggestionId: string, @Body() input: unknown) {
    return this.native.decideInlineSuggestion(await this.actor(req, workspace, true), itemId, suggestionId, input);
  }

  // ---------- Forms ----------
  @Post('items/:itemId/publish')
  @Header('Cache-Control', 'no-store')
  async publishForm(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.native.publishForm(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/responder-link')
  @Header('Cache-Control', 'no-store')
  async formResponderLink(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.native.formResponderLink(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/responses')
  @Header('Cache-Control', 'no-store')
  async submitForm(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.native.submitForm(await this.actor(req, workspace, true), itemId, input);
  }

  @Get('items/:itemId/responses/mine')
  @Header('Cache-Control', 'no-store')
  async myFormResponse(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string) {
    return this.native.myFormResponse(await this.actor(req, workspace), itemId);
  }

  @Get('items/:itemId/responses')
  @Header('Cache-Control', 'no-store')
  async formResponses(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string) {
    return this.native.formResponses(await this.actor(req, workspace), itemId);
  }

  @Patch('items/:itemId/responses/:responseId')
  @Header('Cache-Control', 'no-store')
  async updateFormResponse(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('responseId') responseId: string, @Body() input: unknown) {
    return this.native.updateFormResponse(await this.actor(req, workspace, true), itemId, responseId, input);
  }

  @Delete('items/:itemId/responses/:responseId')
  @Header('Cache-Control', 'no-store')
  async deleteFormResponse(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('responseId') responseId: string, @Body() input: unknown) {
    return this.native.deleteFormResponse(await this.actor(req, workspace, true), itemId, responseId, input);
  }

  @Delete('items/:itemId/responses')
  @Header('Cache-Control', 'no-store')
  async deleteAllFormResponses(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.native.deleteAllFormResponses(await this.actor(req, workspace, true), itemId, input);
  }

  @Get('items/:itemId/export.csv')
  async exportFormCsv(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Res() res: Response) {
    const data = await this.native.exportFormCsv(await this.actor(req, workspace), itemId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(data.filename)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(data.csv);
  }

  @Get('items/:itemId/sheets/export.csv')
  async exportSheetCsv(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Res() res: Response) {
    const data = await this.native.exportSheetCsv(await this.actor(req, workspace), itemId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(data.filename)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(data.csv);
  }

  // ---------- Calendar ----------
  @Get('calendar/events')
  @Header('Cache-Control', 'no-store')
  async calendarEvents(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.calendar.listEvents(await this.actor(req, workspace), query);
  }

  @Post('calendar/events')
  @Header('Cache-Control', 'no-store')
  async createEvent(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.calendar.createEvent(await this.actor(req, workspace, true), input);
  }

  @Patch('calendar/events/:eventId')
  @Header('Cache-Control', 'no-store')
  async updateEvent(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('eventId') eventId: string, @Body() input: unknown) {
    return this.calendar.updateEvent(await this.actor(req, workspace, true), eventId, input);
  }

  @Delete('calendar/events/:eventId')
  @Header('Cache-Control', 'no-store')
  async deleteEvent(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('eventId') eventId: string, @Body() input: unknown) {
    return this.calendar.deleteEvent(await this.actor(req, workspace, true), eventId, input);
  }

  @Post('calendar/events/:eventId/rsvp')
  @Header('Cache-Control', 'no-store')
  async rsvp(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('eventId') eventId: string, @Body() input: unknown) {
    return this.calendar.rsvpEvent(await this.actor(req, workspace, true), eventId, input);
  }

  @Get('calendar/export.ics')
  async calendarIcs(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>, @Res() res: Response) {
    const ics = await this.calendar.exportIcs(await this.actor(req, workspace), query);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="visionary-calendar.ics"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(ics);
  }

  // ---------- Tasks ----------
  @Get('tasks/lists')
  @Header('Cache-Control', 'no-store')
  async taskLists(@Req() req: Request, @Param('workspaceId') workspace: string) {
    return this.tasks.lists(await this.actor(req, workspace));
  }

  @Post('tasks/lists')
  @Header('Cache-Control', 'no-store')
  async createTaskList(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.tasks.createList(await this.actor(req, workspace, true), input);
  }

  @Get('tasks')
  @Header('Cache-Control', 'no-store')
  async taskList(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.tasks.tasks(await this.actor(req, workspace), query);
  }

  @Post('tasks')
  @Header('Cache-Control', 'no-store')
  async createTask(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.tasks.createTask(await this.actor(req, workspace, true), input);
  }

  @Patch('tasks/:taskId')
  @Header('Cache-Control', 'no-store')
  async updateTask(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('taskId') taskId: string, @Body() input: unknown) {
    return this.tasks.updateTask(await this.actor(req, workspace, true), taskId, input);
  }

  @Post('tasks/:taskId/complete')
  @Header('Cache-Control', 'no-store')
  async completeTask(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('taskId') taskId: string, @Body() input: unknown) {
    return this.tasks.completeTask(await this.actor(req, workspace, true), taskId, input);
  }

  @Delete('tasks/:taskId')
  @Header('Cache-Control', 'no-store')
  async deleteTask(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('taskId') taskId: string, @Body() input: unknown) {
    return this.tasks.deleteTask(await this.actor(req, workspace, true), taskId, input);
  }

  // ---------- Messages ----------
  @Get('messages/contacts')
  @Header('Cache-Control', 'no-store')
  async messageContacts(@Req() req: Request, @Param('workspaceId') workspace: string) {
    return this.messages.contacts(await this.actor(req, workspace));
  }

  @Get('messages/search')
  @Header('Cache-Control', 'no-store')
  async messageSearch(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.messages.search(await this.actor(req, workspace), query);
  }

  @Get('messages/conversations')
  @Header('Cache-Control', 'no-store')
  async conversations(@Req() req: Request, @Param('workspaceId') workspace: string) {
    return this.messages.conversations(await this.actor(req, workspace));
  }

  @Post('messages/conversations')
  @Header('Cache-Control', 'no-store')
  async createConversation(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.messages.createConversation(await this.actor(req, workspace, true), input);
  }

  @Get('messages/conversations/:conversationId/messages')
  @Header('Cache-Control', 'no-store')
  async messageList(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('conversationId') conversationId: string, @Query() query: Record<string, unknown>) {
    return this.messages.messages(await this.actor(req, workspace), conversationId, query);
  }

  @Post('messages/conversations/:conversationId/messages')
  @Header('Cache-Control', 'no-store')
  async sendMessage(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('conversationId') conversationId: string, @Body() input: unknown) {
    return this.messages.sendMessage(await this.actor(req, workspace, true), conversationId, input);
  }

  @Patch('messages/conversations/:conversationId')
  @Header('Cache-Control', 'no-store')
  async updateConversation(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('conversationId') conversationId: string, @Body() input: unknown) {
    return this.messages.updateConversation(await this.actor(req, workspace, true), conversationId, input);
  }

  @Post('messages/conversations/:conversationId/mute')
  @Header('Cache-Control', 'no-store')
  async muteConversation(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('conversationId') conversationId: string, @Body() input: unknown) {
    return this.messages.muteConversation(await this.actor(req, workspace, true), conversationId, input);
  }

  @Post('messages/conversations/:conversationId/read')
  @Header('Cache-Control', 'no-store')
  async readConversation(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('conversationId') conversationId: string, @Body() input: unknown) {
    return this.messages.markRead(await this.actor(req, workspace, true), conversationId, input);
  }

  @Post('messages/conversations/:conversationId/leave')
  @Header('Cache-Control', 'no-store')
  async leaveConversation(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('conversationId') conversationId: string, @Body() input: unknown) {
    return this.messages.leaveConversation(await this.actor(req, workspace, true), conversationId, input);
  }

  @Patch('messages/messages/:messageId')
  @Header('Cache-Control', 'no-store')
  async editMessage(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
    return this.messages.editMessage(await this.actor(req, workspace, true), messageId, input);
  }

  @Delete('messages/messages/:messageId')
  @Header('Cache-Control', 'no-store')
  async deleteMessage(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
    return this.messages.deleteMessage(await this.actor(req, workspace, true), messageId, input);
  }

  @Post('messages/messages/:messageId/reactions')
  @Header('Cache-Control', 'no-store')
  async reaction(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
    return this.messages.toggleReaction(await this.actor(req, workspace, true), messageId, input);
  }

  @Post('messages/messages/:messageId/report')
  @Header('Cache-Control', 'no-store')
  async reportMessage(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
    return this.messages.reportMessage(await this.actor(req, workspace, true), messageId, input);
  }

  @Get('messages/mentions')
  @Header('Cache-Control', 'no-store')
  async messageMentions(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.messages.mentions(await this.actor(req, workspace), query);
  }

  @Get('messages/starred')
  @Header('Cache-Control', 'no-store')
  async starredMessages(@Req() req: Request, @Param('workspaceId') workspace: string) {
    return this.messages.starred(await this.actor(req, workspace));
  }

  @Get('messages/conversations/:conversationId/pinned')
  @Header('Cache-Control', 'no-store')
  async pinnedMessages(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('conversationId') conversationId: string) {
    return this.messages.pinnedMessages(await this.actor(req, workspace), conversationId);
  }

  @Post('messages/conversations/:conversationId/unread')
  @Header('Cache-Control', 'no-store')
  async unreadConversation(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('conversationId') conversationId: string, @Body() input: unknown) {
    return this.messages.markUnread(await this.actor(req, workspace, true), conversationId, input);
  }

  @Get('messages/messages/:messageId/thread')
  @Header('Cache-Control', 'no-store')
  async messageThread(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Query() query: Record<string, unknown>) {
    return this.messages.thread(await this.actor(req, workspace), messageId, query);
  }

  @Post('messages/messages/:messageId/thread/read')
  @Header('Cache-Control', 'no-store')
  async readMessageThread(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
    return this.messages.markThreadRead(await this.actor(req, workspace, true), messageId, input);
  }

  @Post('messages/messages/:messageId/follow')
  @Header('Cache-Control', 'no-store')
  async followMessageThread(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
    return this.messages.setThreadFollow(await this.actor(req, workspace, true), messageId, input);
  }

  @Post('messages/messages/:messageId/star')
  @Header('Cache-Control', 'no-store')
  async starMessage(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
    return this.messages.toggleMessageStar(await this.actor(req, workspace, true), messageId, input);
  }

  @Post('messages/messages/:messageId/pin')
  @Header('Cache-Control', 'no-store')
  async pinMessage(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
    return this.messages.toggleMessagePin(await this.actor(req, workspace, true), messageId, input);
  }

  @Post('messages/messages/:messageId/forward')
  @Header('Cache-Control', 'no-store')
  async forwardMessage(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('messageId') messageId: string, @Body() input: unknown) {
    return this.messages.forwardMessage(await this.actor(req, workspace, true), messageId, input);
  }

  @Post('meetings/:meetingId/messages')
  @Header('Cache-Control', 'no-store')
  async meetingChatSend(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('meetingId') meetingId: string, @Body() input: unknown) {
    return this.meetings.sendChat(await this.actor(req, workspace, true), meetingId, input);
  }

  @Post('meetings/:meetingId/hand')
  @Header('Cache-Control', 'no-store')
  async meetingHand(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('meetingId') meetingId: string, @Body() input: unknown) {
    return this.meetings.setHand(await this.actor(req, workspace, true), meetingId, input);
  }

  // ---------- Meetings ----------
  @Get('meetings')
  @Header('Cache-Control', 'no-store')
  async meetingList(@Req() req: Request, @Param('workspaceId') workspace: string) {
    return this.meetings.list(await this.actor(req, workspace));
  }

  @Post('meetings')
  @Header('Cache-Control', 'no-store')
  async createMeeting(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.meetings.create(await this.actor(req, workspace, true), input);
  }

  @Get('meetings/:meetingId')
  @Header('Cache-Control', 'no-store')
  async meetingDetail(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('meetingId') meetingId: string) {
    return this.meetings.detail(await this.actor(req, workspace), meetingId);
  }

  @Post('meetings/:meetingId/join')
  @Header('Cache-Control', 'no-store')
  async joinMeeting(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('meetingId') meetingId: string, @Body() input: unknown) {
    return this.meetings.join(await this.actor(req, workspace, true), meetingId, input);
  }

  @Post('meetings/:meetingId/admit/:participantUid')
  @Header('Cache-Control', 'no-store')
  async admitParticipant(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('meetingId') meetingId: string,
    @Param('participantUid') participantUid: string, @Body() input: unknown) {
    return this.meetings.admit(await this.actor(req, workspace, true), meetingId, participantUid, input);
  }

  @Post('meetings/:meetingId/leave')
  @Header('Cache-Control', 'no-store')
  async leaveMeeting(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('meetingId') meetingId: string, @Body() input: unknown) {
    return this.meetings.leave(await this.actor(req, workspace, true), meetingId, input);
  }

  @Post('meetings/:meetingId/end')
  @Header('Cache-Control', 'no-store')
  async endMeeting(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('meetingId') meetingId: string, @Body() input: unknown) {
    return this.meetings.end(await this.actor(req, workspace, true), meetingId, input);
  }
}
