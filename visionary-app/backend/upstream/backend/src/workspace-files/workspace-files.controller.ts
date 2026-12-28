import { BadRequestException, Body, ConflictException, Controller, Get, Header, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { readProjectPart } from '../projects/read-project-part';
import { fileId, workspaceFilesUnavailable, workspaceId } from './workspace-files.contract';
import { WorkspaceFilesService } from './workspace-files.service';

@Controller('workspaces/:workspaceId/files')
export class WorkspaceFilesController extends ProductRequestAuthority {
  constructor(
    accounts: FirebaseProductService,
    config: ConfigService,
    private readonly files: WorkspaceFilesService,
  ) { super(accounts, config); }

  private async actor(req: Request, workspace: string, write = false) {
    if (write) this.csrf(req);
    const { uid } = await this.commandAccount(req, write);
    if (!this.files.enabled() && !this.files.metadataEnabled()) throw workspaceFilesUnavailable();
    await this.service.rateLimit(write ? 'workspace-files-write' : 'workspace-files-read', uid, write ? 180 : 300);
    return { uid, workspaceId: workspaceId(workspace) };
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.files.list(await this.actor(req, workspace), query);
  }

  @Post('search')
  @Header('Cache-Control', 'no-store')
  async search(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.files.search(await this.actor(req, workspace, true), input);
  }

  @Get('activity')
  @Header('Cache-Control', 'no-store')
  async activity(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.files.activity(await this.actor(req, workspace), query);
  }

  @Get('folders')
  @Header('Cache-Control', 'no-store')
  async folders(@Req() req: Request, @Param('workspaceId') workspace: string, @Query() query: Record<string, unknown>) {
    return this.files.folders(await this.actor(req, workspace), query);
  }

  @Post('folders')
  @Header('Cache-Control', 'no-store')
  async createFolder(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.files.createFolder(await this.actor(req, workspace, true), input);
  }

  @Get('items/:itemId')
  @Header('Cache-Control', 'no-store')
  async detail(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string) {
    return this.files.detail(await this.actor(req, workspace), itemId);
  }

  @Post('items/:itemId/open')
  @Header('Cache-Control', 'no-store')
  async open(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.openItem(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/visibility')
  @Header('Cache-Control', 'no-store')
  async visibility(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.setVisibility(await this.actor(req, workspace, true), itemId, input);
  }

  @Get('items/:itemId/children')
  @Header('Cache-Control', 'no-store')
  async children(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Query() query: Record<string, unknown>) {
    return this.files.children(await this.actor(req, workspace), itemId, query);
  }

  @Post('items/:itemId/rename')
  @Header('Cache-Control', 'no-store')
  async rename(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.renameItem(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/description')
  @Header('Cache-Control', 'no-store')
  async description(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.setDescription(await this.actor(req, workspace, true), itemId, input);
  }

  @Get('items/:itemId/move-review')
  @Header('Cache-Control', 'no-store')
  async moveReview(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Query() query: Record<string, unknown>) {
    return this.files.moveReview(await this.actor(req, workspace), itemId, query);
  }

  @Post('items/:itemId/move')
  @Header('Cache-Control', 'no-store')
  async move(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.moveItem(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/duplicate')
  @Header('Cache-Control', 'no-store')
  async duplicate(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.duplicateItem(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/star')
  @Header('Cache-Control', 'no-store')
  async star(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.starItem(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/shortcut')
  @Header('Cache-Control', 'no-store')
  async shortcut(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.createShortcut(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/color')
  @Header('Cache-Control', 'no-store')
  async color(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.setColor(await this.actor(req, workspace, true), itemId, input);
  }

  @Get('items/:itemId/comments')
  @Header('Cache-Control', 'no-store')
  async comments(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string) {
    return this.files.comments(await this.actor(req, workspace), itemId);
  }

  @Post('items/:itemId/comments')
  @Header('Cache-Control', 'no-store')
  async addComment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.addComment(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/comments/:commentId/resolution')
  @Header('Cache-Control', 'no-store')
  async resolveComment(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('commentId') commentId: string, @Body() input: unknown) {
    return this.files.resolveComment(await this.actor(req, workspace, true), itemId, commentId, input);
  }

  @Post('items/:itemId/trash')
  @Header('Cache-Control', 'no-store')
  async trash(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.trashItem(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/restore')
  @Header('Cache-Control', 'no-store')
  async restore(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.restoreItem(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/delete')
  @Header('Cache-Control', 'no-store')
  async destroy(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.deleteItem(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('trash/empty')
  @Header('Cache-Control', 'no-store')
  async emptyBin(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.files.emptyBin(await this.actor(req, workspace, true), input);
  }

  @Get('items/:itemId/shares')
  @Header('Cache-Control', 'no-store')
  async shares(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string) {
    return this.files.shares(await this.actor(req, workspace), itemId);
  }

  @Post('items/:itemId/shares')
  @Header('Cache-Control', 'no-store')
  async addShare(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.addShare(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/shares/:shareId/revoke')
  @Header('Cache-Control', 'no-store')
  async revokeShare(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('shareId') shareId: string, @Body() input: unknown) {
    return this.files.revokeShare(await this.actor(req, workspace, true), itemId, shareId, input);
  }

  @Post('items/:itemId/requests')
  @Header('Cache-Control', 'no-store')
  async requestAccess(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.requestAccess(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/requests/:requestId/resolve')
  @Header('Cache-Control', 'no-store')
  async resolveRequest(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('requestId') requestId: string, @Body() input: unknown) {
    return this.files.resolveRequest(await this.actor(req, workspace, true), itemId, requestId, input);
  }

  @Get('items/:itemId/links')
  @Header('Cache-Control', 'no-store')
  async links(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string) {
    return this.files.links(await this.actor(req, workspace), itemId);
  }

  @Post('items/:itemId/links')
  @Header('Cache-Control', 'no-store')
  async createLink(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string, @Body() input: unknown) {
    return this.files.createLink(await this.actor(req, workspace, true), itemId, input);
  }

  @Post('items/:itemId/links/:linkId')
  @Header('Cache-Control', 'no-store')
  async updateLink(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('linkId') linkId: string, @Body() input: unknown) {
    return this.files.updateLink(await this.actor(req, workspace, true), itemId, linkId, input);
  }

  @Post('items/:itemId/links/:linkId/revoke')
  @Header('Cache-Control', 'no-store')
  async revokeLink(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('linkId') linkId: string, @Body() input: unknown) {
    return this.files.revokeLink(await this.actor(req, workspace, true), itemId, linkId, input);
  }

  @Post('links/redeem')
  @Header('Cache-Control', 'no-store')
  async redeemLink(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.files.redeemLink(await this.actor(req, workspace, true), input);
  }

  @Get('items/:itemId/versions')
  @Header('Cache-Control', 'no-store')
  async versionHistory(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Query() query: Record<string, unknown>) {
    return this.files.versionHistory(await this.actor(req, workspace), itemId, query);
  }

  @Post('items/:itemId/versions/:revision/manage')
  @Header('Cache-Control', 'no-store')
  async manageVersion(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('revision') revision: string, @Body() input: unknown) {
    return this.files.manageVersion(await this.actor(req, workspace, true), itemId, revision, input);
  }

  @Post('items/:itemId/versions/:revision/restore')
  @Header('Cache-Control', 'no-store')
  async restoreVersion(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('itemId') itemId: string,
    @Param('revision') revision: string, @Body() input: unknown) {
    return this.files.restoreVersion(await this.actor(req, workspace, true), itemId, revision, input);
  }

  @Get('items/:itemId/content')
  async content(@Req() req: Request, @Res() res: Response, @Param('workspaceId') workspace: string,
    @Param('itemId') itemId: string, @Query('version') version?: string, @Query('download') download?: string) {
    if (download !== undefined && !['0', '1'].includes(download)) throw new BadRequestException('Invalid download option.');
    const result = await this.files.content(await this.actor(req, workspace), itemId, version, download === '1');
    res.setHeader('Content-Type', result.mimeType);
    res.setHeader('Content-Length', String(result.bytes.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `${result.inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(result.name)}`);
    res.end(result.bytes);
  }

  @Post('uploads')
  @Header('Cache-Control', 'no-store')
  async beginUpload(@Req() req: Request, @Param('workspaceId') workspace: string, @Body() input: unknown) {
    return this.files.beginUpload(await this.actor(req, workspace, true), input);
  }

  @Get('uploads/:uploadId')
  @Header('Cache-Control', 'no-store')
  async uploadProgress(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('uploadId') uploadId: string) {
    return this.files.uploadProgress(await this.actor(req, workspace), uploadId);
  }

  @Put('uploads/:uploadId/parts/:offset')
  @Header('Cache-Control', 'no-store')
  async appendUpload(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('uploadId') uploadId: string,
    @Param('offset') offsetValue: string) {
    if (!/^(0|[1-9][0-9]{0,8})$/.test(offsetValue)) throw new BadRequestException('Invalid upload offset.');
    const actor = await this.actor(req, workspace, true);
    const progress = await this.files.uploadProgress(actor, fileId(uploadId));
    const offset = Number(offsetValue);
    if (progress.state !== 'uploading' || offset >= progress.declaredSize || offset % progress.chunkBytes !== 0)
      throw new ConflictException('Check the current upload progress and continue.');
    const expected = Math.min(progress.chunkBytes, progress.declaredSize - offset);
    if (offset !== progress.bytesReceived) throw new ConflictException('Check the current upload progress and continue.');
    const bytes = await readProjectPart(req, expected);
    return this.files.appendUpload(actor, uploadId, offset, bytes);
  }

  @Post('uploads/:uploadId/complete')
  @Header('Cache-Control', 'no-store')
  async completeUpload(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('uploadId') uploadId: string, @Body() input: unknown) {
    return this.files.completeUpload(await this.actor(req, workspace, true), uploadId, input);
  }

  @Post('uploads/:uploadId/cancel')
  @Header('Cache-Control', 'no-store')
  async cancelUpload(@Req() req: Request, @Param('workspaceId') workspace: string, @Param('uploadId') uploadId: string, @Body() input: unknown) {
    return this.files.cancelUpload(await this.actor(req, workspace, true), uploadId, input);
  }
}
